/**
 * Where the robot stands on its half of the table, and what that does to a
 * ball.
 *
 * ## The numbering is the manufacturer's
 *
 * The nine squares are the original Pongbot app's idea, and this is the way its
 * "Select Robot Position" screen draws and numbers them: the robot's half of
 * the table seen from above, the robot on the BACK edge at the top, the net at
 * the bottom, and the player under the net.
 *
 *      9  8  7      back edge (8 = standard, the calibrated origin)
 *      6  5  4      middle
 *      3  2  1      near the net
 *     ─────────      the net
 *        vos
 *
 * Left and right are the PLAYER's, looking across the net: 9 is back-left, 7
 * is back-right, 3 is near-net left, 1 is near-net right. That is the same
 * convention `drop` uses (negative is the receiver's backhand).
 *
 * This app used to number the same picture the other way up, like a phone
 * keypad with the back edge at the bottom, so its square `n` was the
 * manufacturer's `10 - n`. The physical square a number names is unchanged by
 * the renumbering - only the name is - and `getRobotPosition()` migrates a
 * stored value once (see STORAGE_KEY below).
 *
 * ## Why a position is not just a label
 *
 * The robot has no position sensor and the packet (packBall in bluetooth.js)
 * carries no board coordinates: the app sends a head angle, a lateral angle,
 * wheel speeds and a frequency. Moving the robot changes where those numbers
 * land the ball, so a drill calibrated at square 8 does not mean the same
 * thing at square 2. This module compensates for that before the packet is
 * built, so switching the grid changes how an existing drill plays without
 * rewriting the drill.
 *
 * The lateral term is geometry: if the robot is standing a column to the
 * player's left, every ball lands a column to the left, so aiming the same
 * drill back at its original target means adding the opposite drop.
 *
 * The depth term is a first-pass approximation, not a measured projectile
 * model. Standing closer to the net means the same launch angle and wheel
 * speed carry the ball further, so the compensation lowers the angle (scaling
 * its magnitude, which preserves the sign of a two-bounce serve) and trims the
 * speed. The exact numbers need a real table: they live in ROW_PROFILE so a
 * calibration pass changes one table rather than three call sites.
 *
 * The ball's stored numbers are never edited. `applyRobotPosition()` returns a
 * copy, used by the runner and the editor's Test button, so the same drill can
 * be played from every square in the grid.
 *
 * Node-safe: localStorage is touched only inside the accessors, and only
 * inside a try/catch.
 */

import { B, LIMITS, freqToBpm, makeBall, normalizeBall } from './ball.js';
import { clamp } from './utils.js';

/**
 * The square is stored under a NEW key so the migration is unambiguous: the old
 * key's numbers mean the opposite corner of the grid, and a value cannot be
 * read correctly without knowing which numbering wrote it.
 */
export const STORAGE_KEY = 'nova_robot_square';

/** The pre-renumbering key. Read once, converted, then removed. */
export const LEGACY_STORAGE_KEY = 'nova_robot_position';

/** Back-centre: the manual's "standard position", and the calibrated origin. */
export const DEFAULT_POSITION = 8;

export const POSITION_COUNT = 9;

/**
 * The grid exactly as it is drawn and numbered, top row first. Reading a
 * position's row and column out of this table is the whole model, and it
 * cannot silently disagree with the picture the way arithmetic can.
 */
const GRID = [
    [9, 8, 7], // back edge, where the robot stands
    [6, 5, 4], // middle
    [3, 2, 1]  // near the net
];

/**
 * Lateral offset of each column, in drop units, from the PLAYER's view.
 * Negative is the player's left. The grid is 3 columns wide, so the centre
 * column is always the calibrated origin.
 */
const COLUMN_DROP = [-4, 0, 4];

/**
 * Longitudinal compensation, indexed by row: 0 = back, 1 = middle, 2 = near
 * net. `heightScale` multiplies the ball's height (keeping its sign, because a
 * negative height is a two-bounce serve and must stay one), and `speedDelta`
 * is added to the editor-facing 0-10 speed.
 *
 * These are the numbers to re-tune after testing on a real table. They are
 * deliberately gentle: an unverified model that overshoots is worse than one
 * that nudges.
 */
const ROW_PROFILE = [
    { heightScale: 1.0, speedDelta: 0 },
    { heightScale: 0.85, speedDelta: -0.5 },
    { heightScale: 0.7, speedDelta: -1.0 }
];

/**
 * Coerce anything into a real grid square.
 *
 * Out-of-range is NOT clamped: `0` and `10` are not the nearest square, they
 * are "not a square", and the honest answer is the standard position. The
 * guard also has to be a type check, because `Number(null)`, `Number([])` and
 * `Number(true)` are all a perfectly valid-looking number.
 */
export function normalizePosition(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return DEFAULT_POSITION;
    if (value === '') return DEFAULT_POSITION;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n < 1 || n > POSITION_COUNT) return DEFAULT_POSITION;
    return n;
}

/**
 * The old numbering is the new one rotated 180 degrees, so the square it named
 * is `10 - n`. Anything that is not a square returns null rather than a
 * default, so junk in the old key is not migrated into a real position.
 */
export function migrateLegacyPosition(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n < 1 || n > POSITION_COUNT) return null;
    return POSITION_COUNT + 1 - n;
}

/** 0 (back) .. 2 (near net). */
export function positionRow(value) {
    const n = normalizePosition(value);
    return GRID.findIndex(row => row.includes(n));
}

/** 0 (player's left) .. 2 (player's right). */
export function positionCol(value) {
    const n = normalizePosition(value);
    const row = GRID.findIndex(cells => cells.includes(n));
    return GRID[row].indexOf(n);
}

/**
 * The square the user tapped in this session, kept even when the store refuses
 * the write. Without it the grid, the summary and the run all fall back to
 * storage and a refused write makes the tap look like it did nothing.
 */
let chosen = null;

/**
 * Read the stored square, migrating the pre-renumbering key exactly once.
 *
 * The old key is removed only AFTER the new value landed. A store that refuses
 * the write therefore keeps the old key, and the next read migrates the same
 * value again to the same square - which is why the migration cannot be
 * half-applied.
 */
function readStoredPosition() {
    try {
        if (typeof localStorage === 'undefined' || !localStorage) return DEFAULT_POSITION;

        const fresh = localStorage.getItem(STORAGE_KEY);
        if (fresh !== null) return normalizePosition(fresh);

        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy === null) return DEFAULT_POSITION;

        const migrated = migrateLegacyPosition(legacy);
        if (migrated === null) {
            // Not a square. It is dead data; do not migrate it into a real one.
            try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* stays dead */ }
            return DEFAULT_POSITION;
        }

        try {
            localStorage.setItem(STORAGE_KEY, String(migrated));
        } catch {
            return migrated;
        }
        try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* the new key wins anyway */ }
        return migrated;
    } catch {
        return DEFAULT_POSITION;
    }
}

export function getRobotPosition() {
    if (chosen !== null) return chosen;
    return readStoredPosition();
}

export function setRobotPosition(value) {
    const n = normalizePosition(value);
    // Before the write: a full store costs the remembered square, not the
    // session, and the caller paints and plays from what this returns.
    chosen = n;
    try {
        if (typeof localStorage !== 'undefined' && localStorage) {
            localStorage.setItem(STORAGE_KEY, String(n));
        }
    } catch {
        /* see above */
    }
    return n;
}

/**
 * Forget this session's tap so the next read comes from storage again. The app
 * never needs it - a restore reloads the page - but the migration tests do,
 * and they are the ones that have to prove it happens exactly once.
 */
export function forgetRobotPosition() {
    chosen = null;
}

/** The raw compensation for a square, exposed so the UI can describe it. */
export function positionAdjustment(value) {
    const row = positionRow(value);
    const col = positionCol(value);
    return {
        drop: -COLUMN_DROP[col],
        heightScale: ROW_PROFILE[row].heightScale,
        speedDelta: ROW_PROFILE[row].speedDelta
    };
}

/**
 * A compensated copy of a ball. The standard square is the calibrated origin
 * and is returned as a plain clone, so the common case is byte-for-byte the
 * ball that was stored - including a legacy raw-RPM array.
 *
 * The lateral shift can consume the scatter when it reaches the edge of the
 * table (`makeBall()` clamps it through `maxScatterFor()`): there is nowhere
 * left to scatter, and that is the table rather than a lost setting.
 */
export function applyRobotPosition(ball, position = DEFAULT_POSITION) {
    if (!Array.isArray(ball)) return ball;
    if (ball.length < 2) return ball.slice();
    const n = normalizePosition(position);
    if (n === DEFAULT_POSITION) return ball.slice();

    const copy = normalizeBall(ball.slice());
    const { drop, heightScale, speedDelta } = positionAdjustment(n);

    return makeBall({
        speed: clamp(copy[B.SPEED] + speedDelta, ...LIMITS.speed),
        spin: copy[B.SPIN],
        type: copy[B.TYPE],
        height: clamp(copy[B.HEIGHT] * heightScale, ...LIMITS.height),
        drop: clamp(copy[B.DROP] + drop, ...LIMITS.drop),
        bpm: freqToBpm(copy[B.FREQ]),
        reps: copy[B.REPS],
        scatter: copy[B.SCATTER] ?? 0,
        active: copy[B.ACTIVE]
    });
}
