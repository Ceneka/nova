/**
 * The one funnel between a STORED ball and the packet that is sent.
 *
 * ## Why this module exists
 *
 * Four things change a ball on its way to the robot, and none of them is
 * allowed to rewrite the drill: the difficulty stars, the left-handed mirror,
 * where the robot stands, and the trim that corrects this table. They used to
 * be applied inline twice - once in `runner.js` and once in the editor's
 * `ballForRobot()` - so "Test" and "run" were two implementations of the same
 * promise, and the promise is that they cannot disagree.
 *
 * `playbackBall()` is now the only implementation, and the ORDER is the point:
 *
 *     stars -> mirror -> robot square -> calibration
 *
 * - Stars first, because they are a property of the shot: "the same ball,
 *   harder". They move speed, spin and pace, which the later steps read.
 * - Mirror next, because it is a property of the PLAYER: it negates the
 *   lateral target before the table geometry moves it, so a mirrored drill
 *   aims at the mirrored point from wherever the robot is standing, rather
 *   than mirroring where the compensation happened to land.
 * - Then the square, which is geometry: the robot is standing off-centre, so
 *   every ball is re-aimed and re-scaled for that square.
 * - Calibration last, because it is the only step that describes a MISMATCH
 *   between this app's model and this table rather than the ball, and the
 *   mismatch is measured on the shot that was actually requested - after
 *   everything else has been decided.
 *
 * Every step returns a copy through `makeBall()`/`normalizeBall()`, so
 * `SPIN_LIMITS`, `maxScatterFor()` and the `active === 1` default hold at every
 * hop and the stored drill is never mutated. Square 8 with one star, no mirror
 * and a zero trim is the calibrated origin: the result is byte-for-byte the
 * stored ball (a different array, same `join('|')`), which is why the common
 * case costs nothing.
 *
 * ## The trim is a property of the TABLE
 *
 * `nova_calibration` is `{ lateral, depth }`, both local-only: a trim copied
 * onto somebody else's phone would silently re-aim and re-scale every drill
 * against a table that is not the one it was measured on. `lateral` is in drop
 * units; `depth` moves the height AWAY from zero (longer) or toward it
 * (shorter) in fixed steps, and never across the table line - a two-bounce
 * serve has to stay a serve.
 *
 * These numbers are a first pass. The most common complaint about a robot is
 * "it lands long", and the honest fix is a number the player can turn, not a
 * better guess inside this file: tune `DEPTH_HEIGHT_UNITS` on a real table.
 *
 * Node-safe: `localStorage` is touched only inside the accessors, and only
 * inside a try/catch.
 */

import { B, LIMITS, applyStarLevel, freqToBpm, makeBall, normalizeBall } from './ball.js';
import { clamp } from './utils.js';
import { applyRobotPosition, getRobotPosition, normalizePosition, DEFAULT_POSITION } from './robotPosition.js';
import { loadRunSetup } from './state.js';

/** Where the table trim lives. Local-only, like the robot square. */
export const CALIBRATION_KEY = 'nova_calibration';

export const DEFAULT_CALIBRATION = Object.freeze({ lateral: 0, depth: 0 });

/** `lateral` is in drop units, `depth` in notches. Both are symmetric. */
export const CALIBRATION_LIMITS = Object.freeze({ lateral: 3, depth: 3 });

/** One notch of `lateral` is half a drop unit; one notch of `depth` is a whole step. */
export const CALIBRATION_STEP = Object.freeze({ lateral: 0.5, depth: 1 });

/**
 * How far one `depth` notch moves the height. Big enough to be felt on a real
 * table and small enough that the first press is not the last: this is the
 * number to re-tune after a session, not the call sites.
 */
export const DEPTH_HEIGHT_UNITS = 3;

function finiteOr(value, fallback) {
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

/**
 * Coerce anything into a trim. Hostile by default: it is read from
 * `localStorage` and written by two steppers, and neither is trusted.
 */
export function normalizeCalibration(value) {
    const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const limit = CALIBRATION_LIMITS;
    return {
        // Snapped to the stepper's own grid, so a hand-edited 0.3 is a value
        // the UI can reach rather than one it can only display.
        lateral: clamp(Math.round(finiteOr(raw.lateral, 0) * 2) / 2, -limit.lateral, limit.lateral),
        depth: clamp(Math.round(finiteOr(raw.depth, 0)), -limit.depth, limit.depth)
    };
}

/**
 * The trim tapped in this session, kept even when the store refuses the write.
 * Same rule as the robot square: a full store costs the remembered trim, not
 * the correction the player just dialled in.
 */
let chosen = null;

function readStoredCalibration() {
    try {
        if (typeof localStorage === 'undefined' || !localStorage) return { ...DEFAULT_CALIBRATION };
        const raw = localStorage.getItem(CALIBRATION_KEY);
        if (raw === null) return { ...DEFAULT_CALIBRATION };
        return normalizeCalibration(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_CALIBRATION };
    }
}

export function getCalibration() {
    return chosen ? { ...chosen } : readStoredCalibration();
}

/**
 * Merge a patch into the trim and persist it. Returns the stored result, which
 * is what the caller paints - never what it asked for.
 */
export function setCalibration(patch = {}) {
    const merged = { ...getCalibration(), ...(patch && typeof patch === 'object' ? patch : {}) };
    const next = normalizeCalibration(merged);
    chosen = next;
    try {
        if (typeof localStorage !== 'undefined' && localStorage) {
            localStorage.setItem(CALIBRATION_KEY, JSON.stringify(next));
        }
    } catch {
        /* see above */
    }
    return { ...next };
}

export function resetCalibration() {
    return setCalibration(DEFAULT_CALIBRATION);
}

/** True when the trim would move at least one ball. */
export function isCalibrated(calibration = getCalibration()) {
    const cal = normalizeCalibration(calibration);
    return cal.lateral !== 0 || cal.depth !== 0;
}

/**
 * Forget this session's trim so the next read comes from storage again. The app
 * never needs it - a restore reloads the page - but the tests do.
 */
export function forgetCalibration() {
    chosen = null;
}

/**
 * One ball rebuilt from a normalized copy with a new target, keeping every
 * editor-facing value the step does not touch.
 *
 * `makeBall()` takes a bpm and converts it back to a frequency, which is exact
 * for the values the editor writes and up to 0.3 off for a legacy raw array's
 * frequency. Neither the mirror nor the trim is allowed to move the pace, so
 * the stored frequency is put back verbatim after the rebuild.
 */
function rebuild(copy, { height, drop }) {
    const ball = makeBall({
        speed: copy[B.SPEED],
        spin: copy[B.SPIN],
        type: copy[B.TYPE],
        height,
        drop,
        bpm: freqToBpm(copy[B.FREQ]),
        reps: copy[B.REPS],
        scatter: copy[B.SCATTER] ?? 0,
        active: copy[B.ACTIVE]
    });
    ball[B.FREQ] = copy[B.FREQ];
    return ball;
}

/**
 * The left-handed mirror: negate the lateral target.
 *
 * Only `drop` moves. Height, speed, spin, pace and the type are symmetric, and
 * scatter needs no work: it is clamped against `maxScatterFor(drop)`, and
 * negating the drop leaves `|drop|` alone, so the same scatter still fits.
 * Mirroring twice is the identity, and a ball already on the centre line is
 * returned untouched rather than rebuilt for nothing.
 *
 * Drill NAMES and preset axis labels are stored data and stay right-handed on
 * purpose - a mirrored drill is still called "Push(B)", and renaming stored
 * data would mean a file exported in one mode and read in the other disagreed
 * with itself. See AGENTS.md, Translations.
 */
export function applyMirror(ball) {
    if (!Array.isArray(ball)) return ball;
    if (ball.length < 2) return ball.slice();

    const copy = normalizeBall(ball.slice());
    if (!copy[B.DROP]) return copy;

    return rebuild(copy, { height: copy[B.HEIGHT], drop: -copy[B.DROP] });
}

/**
 * How far a depth notch moves this height, sign-aware.
 *
 * "Longer" is further from the table line, which is a higher launch for a
 * rally ball and a LOWER one for a two-bounce serve - the same rule the serve
 * band follows (short -35, long -45). The result never crosses zero: a serve
 * shortened to the point of becoming a lofted ball would not be a serve any
 * more, and height 0 is a horizontal ball that must stay one.
 */
export function trimHeight(height, depth) {
    const h = clamp(finiteOr(height, 0), ...LIMITS.height);
    const notches = clamp(Math.round(finiteOr(depth, 0)), -CALIBRATION_LIMITS.depth, CALIBRATION_LIMITS.depth);
    if (!h || !notches) return h;

    const moved = h + Math.sign(h) * DEPTH_HEIGHT_UNITS * notches;
    return h > 0
        ? clamp(Math.max(1, moved), 1, LIMITS.height[1])
        : clamp(Math.min(-1, moved), LIMITS.height[0], -1);
}

/**
 * The table trim: shift every landing sideways, and push it shorter or longer.
 *
 * Lateral is applied to the drop and re-clamped, and `makeBall()` re-clamps the
 * scatter through `maxScatterFor()`: at the edge of the table the shift can eat
 * the scatter, which is the table rather than a lost setting.
 */
export function applyCalibration(ball, calibration = DEFAULT_CALIBRATION) {
    if (!Array.isArray(ball)) return ball;
    if (ball.length < 2) return ball.slice();

    const cal = normalizeCalibration(calibration);
    if (!cal.lateral && !cal.depth) return ball.slice();

    const copy = normalizeBall(ball.slice());
    return rebuild(copy, {
        height: trimHeight(copy[B.HEIGHT], cal.depth),
        drop: clamp(copy[B.DROP] + cal.lateral, ...LIMITS.drop)
    });
}

/**
 * Everything a run needs to turn stored balls into packets, read once.
 *
 * Read once per run, like the stars and the square: changing the mirror or the
 * trim mid-drill must not change the ball that is already in flight. The
 * overrides exist so a caller (and the tests) can hand in what it already
 * resolved instead of reading the same value twice.
 */
export function getPlaybackContext({
    stars = 1,
    mirror = undefined,
    position = undefined,
    calibration = undefined
} = {}) {
    const setup = loadRunSetup();
    return {
        stars: clamp(Math.round(finiteOr(stars, 1)), 1, 3),
        mirror: mirror === undefined ? setup.mirror === true : !!mirror,
        position: position === undefined ? getRobotPosition() : normalizePosition(position),
        calibration: calibration === undefined ? getCalibration() : normalizeCalibration(calibration)
    };
}

/**
 * A stored ball as it will actually be sent, for a context from
 * `getPlaybackContext()`. Pure: with no context argument it is the calibrated
 * origin (one star, right-handed, square 8, no trim) and the result is a copy
 * of the stored ball.
 */
export function playbackBall(storedBall, ctx = {}) {
    if (!Array.isArray(storedBall)) return storedBall;

    const context = ctx && typeof ctx === 'object' ? ctx : {};
    let ball = applyStarLevel(storedBall, context.stars ?? 1);

    if (context.mirror) ball = applyMirror(ball);

    ball = applyRobotPosition(ball, context.position ?? DEFAULT_POSITION);

    const calibration = context.calibration
        ? normalizeCalibration(context.calibration)
        : DEFAULT_CALIBRATION;
    ball = applyCalibration(ball, calibration);

    return ball;
}
