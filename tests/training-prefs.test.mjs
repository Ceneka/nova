/**
 * The training preferences: hostile input reads as defaults, every field has a
 * declared range, and a patch never throws even when storage refuses.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const P = await import('../v2/js/trainingPrefs.js');

test('the defaults are the shipped behaviour: cues on, countdown 4, no goal, no remote', () => {
    store.clear();
    assert.deepEqual(P.getTrainingPrefs(), {
        sound: true, vibrate: true, countdown: 4, goalMin: 0, remote: false
    });
});

test('junk, truncated or non-object storage falls back to the defaults', () => {
    for (const junk of ['{not json', '[]', '"text"', '42', 'null', 'true']) {
        store.clear();
        localStorage.setItem(P.PREFS_KEY, junk);
        assert.deepEqual(P.getTrainingPrefs(), P.TRAINING_PREFS_DEFAULTS, junk);
    }
});

test('an old { sound, vibrate } object keeps its flags and fills the new fields', () => {
    store.clear();
    localStorage.setItem(P.PREFS_KEY, JSON.stringify({ sound: false, vibrate: true }));
    assert.deepEqual(P.getTrainingPrefs(), {
        sound: false, vibrate: true, countdown: 4, goalMin: 0, remote: false
    });
});

test('countdown is whole seconds 0..5 and junk is the default 4', () => {
    for (const junk of [undefined, null, '', 'lots', true, [], {}, NaN, Infinity]) {
        assert.equal(P.normalizeCountdown(junk), 4, String(junk));
    }
    assert.equal(P.normalizeCountdown(0), 0);
    assert.equal(P.normalizeCountdown('2'), 2);
    assert.equal(P.normalizeCountdown(2.6), 3);
    assert.equal(P.normalizeCountdown(-5), 0);
    assert.equal(P.normalizeCountdown(99), 5);
});

test('goal is off (0) or 5..120 in steps of 5', () => {
    for (const junk of [undefined, null, '', 'soon', true, [], NaN, Infinity, -5, 0]) {
        assert.equal(P.normalizeGoalMin(junk), 0, String(junk));
    }
    assert.equal(P.normalizeGoalMin(1), 5);
    assert.equal(P.normalizeGoalMin(7), 5);
    assert.equal(P.normalizeGoalMin(8), 10);
    assert.equal(P.normalizeGoalMin('30'), 30);
    assert.equal(P.normalizeGoalMin(120), 120);
    assert.equal(P.normalizeGoalMin(999), 120);
});

test('booleans are coerced but undefined keeps the default', () => {
    assert.deepEqual(P.normalizeTrainingPrefs({ sound: 0, vibrate: undefined, remote: 1 }), {
        sound: false, vibrate: true, countdown: 4, goalMin: 0, remote: true
    });
});

test('setting a patch merges, normalises and writes the full object', () => {
    store.clear();
    const result = P.setTrainingPrefs({ countdown: 2, goalMin: 30 });
    assert.deepEqual(result, {
        sound: true, vibrate: true, countdown: 2, goalMin: 30, remote: false
    });
    assert.deepEqual(JSON.parse(localStorage.getItem(P.PREFS_KEY)), result);
    assert.deepEqual(P.getTrainingPrefs(), result);

    const next = P.setTrainingPrefs({ remote: true, goalMin: 999 });
    assert.equal(next.countdown, 2, 'an untouched field survives the patch');
    assert.equal(next.remote, true);
    assert.equal(next.goalMin, 120);
});

test('nothing throws when storage is missing, full or refuses reads', () => {
    const saved = globalThis.localStorage;
    try {
        delete globalThis.localStorage;
        assert.deepEqual(P.getTrainingPrefs(), P.TRAINING_PREFS_DEFAULTS);
        assert.deepEqual(P.setTrainingPrefs({ sound: false }).sound, false);
    } finally {
        globalThis.localStorage = saved;
    }

    store.clear();
    const set = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
        assert.equal(P.setTrainingPrefs({ countdown: 1 }).countdown, 1);
    } finally {
        localStorage.setItem = set;
    }

    const get = localStorage.getItem;
    localStorage.getItem = () => { throw new Error('blocked'); };
    try {
        assert.deepEqual(P.getTrainingPrefs(), P.TRAINING_PREFS_DEFAULTS);
    } finally {
        localStorage.getItem = get;
    }
});
