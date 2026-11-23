/**
 * The sets-with-rest schedule, as arithmetic.
 *
 * `runner.js` reaches `document` at module scope, so the part of the feature
 * that decides when a rest happens is tested here as a pure function and the
 * runner is left to do what it is told. Two rules carry the feature:
 *
 *   - a rest only exists BETWEEN sets (after the last one it is not a rest, it
 *     is a drill that will not end), and
 *   - the clamps are the same ones the setup panel, the stored setup and the
 *     runner use, so "sets = 99" cannot mean three different things.
 *
 * Run with:  node --test tests/
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
    buildSchedule,
    formatRest,
    normalizeSets,
    normalizeRest,
    SETS_MIN, SETS_MAX, REST_MIN, REST_MAX, DEFAULT_SETS, DEFAULT_REST
} = await import('../v2/js/sets.js');

test('a single set is one work segment and no rest at all', () => {
    assert.deepEqual(buildSchedule({ sets: 1, rest: 45 }), [{ kind: 'work', set: 1 }]);
    assert.deepEqual(buildSchedule({}), [{ kind: 'work', set: 1 }], 'the defaults have no rest either');
    assert.equal(DEFAULT_SETS, 1);
});

test('rest sits between sets, never after the last one', () => {
    assert.deepEqual(buildSchedule({ sets: 3, rest: 45 }), [
        { kind: 'work', set: 1 },
        { kind: 'rest', seconds: 45, nextSet: 2 },
        { kind: 'work', set: 2 },
        { kind: 'rest', seconds: 45, nextSet: 3 },
        { kind: 'work', set: 3 }
    ]);
});

test('the segment after a work segment is a rest only while a set remains', () => {
    for (let sets = 1; sets <= SETS_MAX; sets++) {
        const plan = buildSchedule({ sets, rest: 20 });
        assert.equal(plan.length, sets * 2 - 1, `${sets} sets`);
        assert.equal(plan[plan.length - 1].kind, 'work', `sets=${sets} ends on work`);
        const rests = plan.filter(s => s.kind === 'rest');
        assert.equal(rests.length, sets - 1, `sets=${sets} rest count`);
        // Every rest is followed by the set it announces.
        plan.forEach((segment, i) => {
            if (segment.kind === 'rest') assert.equal(plan[i + 1].set, segment.nextSet);
        });
    }
});

test('sets are whole numbers inside 1..10, and junk means one set', () => {
    assert.equal(normalizeSets(undefined), 1);
    assert.equal(normalizeSets(null), 1);
    assert.equal(normalizeSets(''), 1);
    assert.equal(normalizeSets('3'), 3);
    assert.equal(normalizeSets(2.6), 3);
    assert.equal(normalizeSets(0), SETS_MIN);
    assert.equal(normalizeSets(-4), SETS_MIN);
    assert.equal(normalizeSets(99), SETS_MAX);
    assert.equal(normalizeSets('lots'), 1);
    assert.equal(normalizeSets(true), 1, 'a boolean is not a choice');
    assert.equal(normalizeSets([3]), 1, 'nor is an array');
    assert.equal(normalizeSets({ n: 3 }), 1);
});

test('rest is whole seconds inside 5..300, and only junk is the default', () => {
    assert.equal(normalizeRest(undefined), DEFAULT_REST);
    assert.equal(normalizeRest('x'), DEFAULT_REST);
    assert.equal(normalizeRest('45'), 45);
    assert.equal(normalizeRest(0), REST_MIN, 'zero is clamped to the shortest real rest');
    assert.equal(normalizeRest(-1), REST_MIN);
    assert.equal(normalizeRest(9999), REST_MAX);
    assert.equal(normalizeRest(false), DEFAULT_REST);
});

test('the schedule applies the same clamps', () => {
    assert.deepEqual(buildSchedule({ sets: 2, rest: 0 }).filter(s => s.kind === 'rest'),
        [{ kind: 'rest', seconds: REST_MIN, nextSet: 2 }]);
    assert.equal(buildSchedule({ sets: 99, rest: 5 }).filter(s => s.kind === 'work').length, SETS_MAX);
});

test('the rest clock reads as seconds below a minute and mm:ss from there', () => {
    assert.equal(formatRest(5), '5');
    assert.equal(formatRest(45), '45');
    assert.equal(formatRest(59), '59');
    assert.equal(formatRest(60), '1:00');
    assert.equal(formatRest(90), '1:30');
    assert.equal(formatRest(300), '5:00');
    // Hostile input is a number, not an exception.
    assert.equal(formatRest(-5), '0');
    assert.equal(formatRest('nope'), '0');
    assert.equal(formatRest(null), '0');
    assert.equal(formatRest(12.7), '12');
});
