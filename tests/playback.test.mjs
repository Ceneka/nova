/**
 * The playback funnel: stars -> mirror -> robot square -> calibration.
 *
 * This is the one place where "the ball you saved" becomes "the ball that is
 * sent", so it is also the one place where an off-by-one or a crossed sign is
 * expensive: the runner and the editor's Test both go through it, and a bug
 * here is a ball fired at the wrong part of the table with nobody watching.
 *
 * Run with:  node --test tests/*.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

// playback.js -> state.js reads localStorage at module scope, so the stub has
// to exist before the first import (same shape as tests/presets.test.mjs).
const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const { B, makeBall, normalizeBall, calculateRPMs, maxSpinFor, maxScatterFor, applyStarLevel } =
    await import('../v2/js/ball.js');
const PB = await import('../v2/js/playback.js');
const R = await import('../v2/js/robotPosition.js');
const S = await import('../v2/js/state.js');
const { DEFAULT_DRILLS } = await import('../v2/js/constants.js');
const { LOCAL_ONLY_KEYS, collectBundle } = await import('../v2/js/sync.js');

// --- the sweep --------------------------------------------------------------

/** Every DISTINCT ball in the factory library (the drills reuse eighteen of them). */
function factoryBalls() {
    const seen = new Map();
    for (const levels of Object.values(DEFAULT_DRILLS)) {
        for (const level of [1, 2, 3]) {
            for (const step of levels[level] || []) {
                for (const ball of step) {
                    if (!seen.has(ball.join('|'))) seen.set(ball.join('|'), ball);
                }
            }
        }
    }
    return [...seen.values()];
}

/** Balls nobody authored but the app can still be holding. */
function extremeBalls() {
    const balls = [];
    for (const height of [-50, -1, 0, 1, 100]) {
        for (const drop of [-10, -9, 0, 9, 10]) {
            for (const speed of [0, 4.5, 10]) {
                const spin = Math.min(4, maxSpinFor(speed));
                balls.push(makeBall({
                    speed, spin, type: spin % 2 ? 'back' : 'top',
                    height, drop,
                    bpm: 30 + ((Math.abs(height) + Math.abs(drop)) % 60),
                    reps: 1, scatter: Math.min(1, maxScatterFor(drop))
                }));
            }
        }
    }
    // A hand-built array with index 6 missing: undefined means ACTIVE.
    const noFlag = makeBall({ speed: 5, spin: 2, type: 'top', height: 50, drop: -5, bpm: 60, reps: 1 });
    delete noFlag[B.ACTIVE];
    balls.push(noFlag);
    // A legacy raw-RPM array with none of the editor fields at all.
    balls.push([400, 4283, -43, -5, 10, 1]);
    return balls;
}

const SQUARES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const CALIBRATION_CORNERS = [-3, 0, 3].flatMap(lateral =>
    [-3, 0, 3].map(depth => ({ lateral, depth })));

const isOrigin = (ctx) => ctx.stars === 1 && !ctx.mirror
    && ctx.position === R.DEFAULT_POSITION
    && !ctx.calibration.lateral && !ctx.calibration.depth;

/**
 * What a rebuilt ball must satisfy, against the STORED ball's own values.
 * `expected` comes from `normalizeBall()`, which is the definition of the
 * editor-facing fields a legacy raw array had to be reverse-calculated into.
 */
function assertLegal(result, expected, label) {
    const where = `${label} -> ${result.join('|')}`;
    assert.ok(Array.isArray(result), `${label}: still an array`);
    assert.equal(result.length, 11, `${label}: a rebuilt ball carries every field`);

    for (const idx of [B.TOP, B.BOT, B.HEIGHT, B.DROP, B.FREQ, B.REPS, B.SPEED, B.SPIN]) {
        assert.ok(Number.isFinite(result[idx]), `${label}: index ${idx} is a number (${result[idx]})`);
    }

    assert.ok(result[B.HEIGHT] >= -50 && result[B.HEIGHT] <= 100, `${where}: height ${result[B.HEIGHT]}`);
    assert.ok(result[B.DROP] >= -10 && result[B.DROP] <= 10, `${where}: drop ${result[B.DROP]}`);
    assert.ok(result[B.SPEED] >= 0 && result[B.SPEED] <= 10, `${where}: speed ${result[B.SPEED]}`);
    assert.ok(result[B.SPIN] <= maxSpinFor(result[B.SPEED]),
        `${where}: spin ${result[B.SPIN]} at speed ${result[B.SPEED]}`);
    assert.ok(result[B.FREQ] >= 0 && result[B.FREQ] <= 100, `${where}: freq ${result[B.FREQ]}`);
    assert.ok(result[B.SCATTER] >= 0
        && result[B.SCATTER] <= maxScatterFor(result[B.DROP])
        && Math.abs(result[B.DROP]) + result[B.SCATTER] <= 10,
        `${where}: scatter ${result[B.SCATTER]} against drop ${result[B.DROP]}`);

    const rpm = calculateRPMs(result[B.SPEED], result[B.SPIN], result[B.TYPE]);
    assert.deepEqual([result[B.TOP], result[B.BOT]], [rpm.top, rpm.bot], `${where}: RPMs agree`);

    assert.equal(result[B.REPS], expected.reps, `${where}: repetitions unchanged`);
    assert.equal(result[B.TYPE], expected.type, `${where}: rotation unchanged`);

    // The sign is the shot: a two-bounce serve must never become a lofted
    // ball, and a lofted ball must never become a serve. Zero stays zero.
    assert.equal(Math.sign(result[B.HEIGHT]), expected.sign, `${where}: height sign`);

    // A missing flag means "play this ball".
    assert.notEqual(result[B.ACTIVE], 0, `${where}: the ball is still active`);
}

function expectedOf(ball) {
    const copy = normalizeBall(Array.from(ball));
    return { reps: copy[B.REPS], type: copy[B.TYPE], sign: Math.sign(copy[B.HEIGHT]) };
}

test('every factory ball survives every square x stars x mirror x trim corner', () => {
    const balls = factoryBalls();
    assert.ok(balls.length >= 18, `the library has distinct balls (${balls.length})`);

    let cases = 0;
    for (const original of balls) {
        const frozen = Object.freeze(original.slice());
        const before = frozen.join('|');
        const expected = expectedOf(frozen);

        for (const position of SQUARES) {
            for (const stars of [1, 2, 3]) {
                for (const mirror of [false, true]) {
                    for (const calibration of CALIBRATION_CORNERS) {
                        const ctx = { stars, mirror, position, calibration };
                        const label = `${before} @ pos ${position} ★${stars} mirror ${mirror} ${calibration.lateral}/${calibration.depth}`;
                        const result = PB.playbackBall(frozen, ctx);

                        assert.notEqual(result, frozen, `${label}: a copy, not the stored array`);
                        assert.equal(frozen.join('|'), before, `${label}: the stored ball is never mutated`);

                        if (isOrigin(ctx)) {
                            // Byte-for-byte the stored ball, even a raw-RPM one.
                            assert.equal(result.join('|'), before, `${label}: identity at the origin`);
                        } else {
                            assertLegal(result, expected, label);
                        }
                        cases++;
                    }
                }
            }
        }
    }
    assert.equal(cases, balls.length * 9 * 3 * 2 * 9);
});

test('extreme and legacy balls stay legal, and index 6 undefined stays active', () => {
    const balls = extremeBalls();
    for (const original of balls) {
        const frozen = Object.freeze(original.slice());
        const expected = expectedOf(frozen);
        for (const stars of [1, 3]) {
            for (const mirror of [false, true]) {
                for (const calibration of CALIBRATION_CORNERS) {
                    const ctx = { stars, mirror, position: 2, calibration };
                    const result = PB.playbackBall(frozen, ctx);
                    assertLegal(result, expected, `extreme ${frozen.join('|')} ★${stars} mirror ${mirror} ${calibration.lateral}/${calibration.depth}`);
                }
            }
        }
    }

    const noFlag = balls.find(b => b[B.ACTIVE] === undefined);
    assert.ok(noFlag, 'the fixtures include a ball with no active flag');
    const played = PB.playbackBall(noFlag, { stars: 3, mirror: true, position: 3, calibration: { lateral: 1, depth: -1 } });
    assert.notEqual(played[B.ACTIVE], 0, 'a missing flag is still a ball that plays');
});

test('with defaults the result is the stored ball, byte for byte', () => {
    const defaults = { stars: 1, mirror: false, position: 8, calibration: { lateral: 0, depth: 0 } };
    for (const original of [...factoryBalls(), ...extremeBalls()]) {
        const frozen = Object.freeze(original.slice());
        const result = PB.playbackBall(frozen, defaults);
        assert.equal(result.join('|'), frozen.join('|'), `identity for ${frozen.join('|')}`);
        assert.notEqual(result, frozen, 'and a different array');
    }

    // No context at all is the same calibrated origin.
    const ball = makeBall({ speed: 4, spin: 2, type: 'top', height: 40, drop: -5, bpm: 60, reps: 2 });
    assert.equal(PB.playbackBall(ball).join('|'), ball.join('|'));
    assert.equal(PB.playbackBall(ball, {}).join('|'), ball.join('|'));
});

// --- the mirror -------------------------------------------------------------

test('the mirror negates the drop and touches nothing else', () => {
    const ball = makeBall({ speed: 4, spin: 2, type: 'top', height: 40, drop: -5, bpm: 60, reps: 3, scatter: 2 });
    const mirrored = PB.applyMirror(ball);

    assert.equal(mirrored[B.DROP], 5);
    for (const idx of [B.HEIGHT, B.SPEED, B.SPIN, B.TYPE, B.FREQ, B.REPS]) {
        assert.equal(mirrored[idx], ball[idx], `index ${idx} is symmetric`);
    }
    assert.equal(mirrored[B.SCATTER], 2, 'the same scatter still fits on the other side');
    assert.equal(ball[B.DROP], -5, 'the input is untouched');

    // Twice is the identity, which is what makes the switch safe to toggle.
    assert.equal(PB.applyMirror(mirrored).join('|'), ball.join('|'));
    assert.equal(PB.applyMirror(PB.applyMirror(ball)).join('|'), ball.join('|'));
});

test('a centred ball is left exactly as it was', () => {
    const ball = makeBall({ speed: 5, spin: 1, type: 'top', height: 50, drop: 0, bpm: 60, reps: 1 });
    assert.equal(PB.applyMirror(ball).join('|'), ball.join('|'));
});

test('the mirror keeps the scatter inside the table', () => {
    // |drop| + scatter <= 10 is symmetric, so a legal ball stays legal, and an
    // illegal one is repaired by the same clamp that built it.
    const edge = makeBall({ speed: 4, spin: 1, type: 'top', height: 40, drop: 8, bpm: 60, reps: 1, scatter: 2 });
    const mirrored = PB.applyMirror(edge);
    assert.equal(mirrored[B.DROP], -8);
    assert.equal(mirrored[B.SCATTER], 2);
    assert.equal(Math.abs(mirrored[B.DROP]) + mirrored[B.SCATTER], 10);
});

// --- the calibration trim ---------------------------------------------------

test('a depth notch moves the height AWAY from the table line', () => {
    // Longer = higher for a rally ball, and LOWER for a two-bounce serve: the
    // same rule the serve band follows (short -35, long -45).
    assert.equal(PB.trimHeight(50, 1), 53);
    assert.equal(PB.trimHeight(50, 3), 59);
    assert.equal(PB.trimHeight(50, -1), 47);
    assert.equal(PB.trimHeight(-35, 1), -38);
    assert.equal(PB.trimHeight(-35, 3), -44, 'a long serve is a low serve');
    assert.equal(PB.trimHeight(-35, -3), -26, 'a shorter serve comes up');
});

test('a trim never crosses the table line, and height 0 stays flat', () => {
    for (const depth of [-3, -2, 3]) {
        assert.equal(PB.trimHeight(0, depth), 0, 'a horizontal ball stays horizontal');
        assert.ok(PB.trimHeight(-1, depth) < 0, 'a serve stays a serve');
        assert.ok(PB.trimHeight(1, depth) > 0, 'a lofted ball stays above the line');
        assert.ok(PB.trimHeight(-50, depth) >= -50);
        assert.ok(PB.trimHeight(100, depth) <= 100);
    }
    assert.equal(PB.trimHeight(2, -3), 1, 'clamped to the smallest positive ball, not through zero');
    assert.equal(PB.trimHeight(98, 3), 100);
    assert.equal(PB.trimHeight(-48, 3), -50);
});

test('the lateral trim shifts the drop and re-clamps the scatter', () => {
    const ball = makeBall({ speed: 4, spin: 1, type: 'top', height: 40, drop: 8, bpm: 60, reps: 1, scatter: 2 });
    const right = PB.applyCalibration(ball, { lateral: 3, depth: 0 });
    assert.equal(right[B.DROP], 10, 'clamped to the table edge');
    assert.equal(right[B.SCATTER], 0, 'there is nowhere left to scatter');

    const left = PB.applyCalibration(ball, { lateral: -1.5, depth: 0 });
    assert.equal(left[B.DROP], 6.5);
    assert.equal(left[B.HEIGHT], ball[B.HEIGHT]);
    assert.equal(left[B.FREQ], ball[B.FREQ], 'the pace is not the trim’s business');
});

test('a zero trim is the calibrated origin', () => {
    const ball = makeBall({ speed: 4, spin: 1, type: 'top', height: -35, drop: -5, bpm: 60, reps: 1 });
    assert.equal(PB.applyCalibration(ball, { lateral: 0, depth: 0 }).join('|'), ball.join('|'));
    assert.equal(PB.applyCalibration(ball).join('|'), ball.join('|'));
});

test('hostile calibration input is repaired, not trusted', () => {
    assert.deepEqual(PB.normalizeCalibration(null), { lateral: 0, depth: 0 });
    assert.deepEqual(PB.normalizeCalibration('nope'), { lateral: 0, depth: 0 });
    assert.deepEqual(PB.normalizeCalibration([]), { lateral: 0, depth: 0 });
    assert.deepEqual(PB.normalizeCalibration({ lateral: 'junk', depth: NaN }), { lateral: 0, depth: 0 });
    // Snapped to the stepper's own grid, clamped to its own range.
    assert.deepEqual(PB.normalizeCalibration({ lateral: 0.3, depth: 2.6 }), { lateral: 0.5, depth: 3 });
    assert.deepEqual(PB.normalizeCalibration({ lateral: 99, depth: -99 }), { lateral: 3, depth: -3 });
    assert.deepEqual(PB.normalizeCalibration({ lateral: '-1', depth: '2' }), { lateral: -1, depth: 2 });
});

test('the trim is stored, read back and reset', () => {
    store.clear();
    PB.forgetCalibration();
    assert.deepEqual(PB.getCalibration(), { lateral: 0, depth: 0 });
    assert.equal(PB.isCalibrated(), false);

    assert.deepEqual(PB.setCalibration({ depth: 2 }), { lateral: 0, depth: 2 });
    assert.deepEqual(JSON.parse(store.get('nova_calibration')), { lateral: 0, depth: 2 });
    assert.deepEqual(PB.setCalibration({ lateral: -1.5 }), { lateral: -1.5, depth: 2 }, 'a patch merges');
    assert.equal(PB.isCalibrated(), true);

    // A reload reads the stored value.
    PB.forgetCalibration();
    assert.deepEqual(PB.getCalibration(), { lateral: -1.5, depth: 2 });

    assert.deepEqual(PB.resetCalibration(), { lateral: 0, depth: 0 });
    assert.deepEqual(JSON.parse(store.get('nova_calibration')), { lateral: 0, depth: 0 });
    assert.equal(PB.isCalibrated(), false);

    // Junk in storage is the defaults, never an exception.
    store.set('nova_calibration', 'not json at all');
    PB.forgetCalibration();
    assert.deepEqual(PB.getCalibration(), { lateral: 0, depth: 0 });
    store.set('nova_calibration', JSON.stringify({ lateral: 'x', depth: {} }));
    PB.forgetCalibration();
    assert.deepEqual(PB.getCalibration(), { lateral: 0, depth: 0 });

    store.clear();
    PB.forgetCalibration();
});

test('a refused write still leaves the trim the player dialled in', () => {
    store.clear();
    PB.forgetCalibration();
    const realSetItem = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
        assert.deepEqual(PB.setCalibration({ lateral: 2 }), { lateral: 2, depth: 0 });
        assert.deepEqual(PB.getCalibration(), { lateral: 2, depth: 0 }, 'the session keeps it');
    } finally {
        globalThis.localStorage.setItem = realSetItem;
        PB.forgetCalibration();
        store.clear();
    }
});

// --- the context ------------------------------------------------------------

test('the context reads the mirror, the square and the trim', () => {
    store.clear();
    PB.forgetCalibration();
    R.forgetRobotPosition();

    const defaults = PB.getPlaybackContext({ stars: 2 });
    assert.deepEqual(defaults, {
        stars: 2, mirror: false, position: R.DEFAULT_POSITION, calibration: { lateral: 0, depth: 0 }
    });

    S.saveRunSetup({ mirror: true });
    store.set('nova_robot_square', '3');
    PB.setCalibration({ lateral: 1, depth: -2 });

    const live = PB.getPlaybackContext({ stars: 9 });
    assert.deepEqual(live, {
        stars: 3, mirror: true, position: 3, calibration: { lateral: 1, depth: -2 }
    });

    // What the caller already resolved wins over a second read.
    assert.deepEqual(PB.getPlaybackContext({ position: 5 }), {
        stars: 1, mirror: true, position: 5, calibration: { lateral: 1, depth: -2 }
    });

    // A hand-edited mirror is only on when it is really on.
    store.set('nova_run_setup', JSON.stringify({ mirror: 'false' }));
    assert.equal(PB.getPlaybackContext({}).mirror, false);
    store.set('nova_run_setup', JSON.stringify({ mirror: 'true' }));
    assert.equal(PB.getPlaybackContext({}).mirror, false, 'a string is not a switch');

    store.clear();
    PB.forgetCalibration();
    R.forgetRobotPosition();
});

test('the order is stars, then mirror, then square, then trim', () => {
    store.clear();
    PB.forgetCalibration();
    R.forgetRobotPosition();

    const ball = makeBall({ speed: 4, spin: 1.5, type: 'top', height: 50, drop: -2, bpm: 60, reps: 1 });
    const ctx = { stars: 3, mirror: true, position: 7, calibration: { lateral: 1, depth: 1 } };
    const result = PB.playbackBall(ball, ctx);

    // Mirror first: -2 becomes +2, then square 7 (standing on the player's
    // right, aiming left) subtracts 4, then the trim adds 1.
    assert.equal(result[B.DROP], 2 - 4 + 1);
    // Stars before the square's height scale: speed 4 -> 5, the back row leaves
    // it alone, and height 50 -> 53 for one notch of depth.
    assert.equal(result[B.SPEED], 5);
    assert.equal(result[B.SPIN], 2.5);
    assert.equal(result[B.HEIGHT], 53);

    // Same inputs, applied by hand in the documented order.
    const byHand = PB.applyCalibration(
        R.applyRobotPosition(PB.applyMirror(applyStarLevel(ball, 3)), 7),
        ctx.calibration
    );
    assert.equal(byHand.join('|'), result.join('|'));
});

// --- what the backup does with it -------------------------------------------

test('the trim is local-only, like the square it corrects', () => {
    store.clear();
    PB.forgetCalibration();
    PB.setCalibration({ lateral: 2, depth: -1 });

    const bundle = collectBundle();
    assert.equal(bundle.nova_calibration, undefined, 'never travels');
    assert.ok(LOCAL_ONLY_KEYS.includes('nova_calibration'));

    store.clear();
    PB.forgetCalibration();
});
