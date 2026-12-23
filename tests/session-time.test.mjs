/**
 * The session training time: activeMs is stored on the open session, survives
 * reloads, and older sessions without it read as unknown - never as "0 min".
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

const S = await import('../v2/js/stats.js');

const at = (hour, minute = 0) => {
    const d = new Date();
    d.setHours(hour, minute, 0, 0);
    return d.getTime();
};

test('a new session starts with a known zero and the goal fields', () => {
    store.clear();
    S.initStats();
    S.beginSession();
    const live = S.getActiveSession();
    assert.equal(live.activeMs, 0);
    assert.equal(live.goalReachedMin, 0);
});

test('noteSessionTime adds valid time, ignores junk, and persists it', () => {
    store.clear();
    S.initStats();
    S.beginSession();
    assert.equal(S.noteSessionTime(1500), true);
    assert.equal(S.noteSessionTime(500), true);
    assert.equal(S.getActiveSession().activeMs, 2000);
    assert.equal(JSON.parse(localStorage.getItem('nova_active_session')).activeMs, 2000);

    for (const junk of [-10, 0, NaN, Infinity, 'soon', null]) {
        assert.equal(S.noteSessionTime(junk), false, String(junk));
    }
    assert.equal(S.getActiveSession().activeMs, 2000);

    S.noteSessionDrill('push(b)');
    S.endSession();
    assert.equal(S.getSessions()[0].activeMs, 2000);
});

test('activeMs is normalised: finite numbers kept, negatives clamped, junk omitted', () => {
    store.clear();
    const now = Date.now();
    localStorage.setItem('nova_sessions', JSON.stringify([
        { id: 1, startedAt: now - 4000, drills: 1, balls: 5, byDrill: {} },                 // old: unknown
        { id: 2, startedAt: now - 3000, drills: 1, balls: 5, byDrill: {}, activeMs: 120000 },
        { id: 3, startedAt: now - 2000, drills: 1, balls: 5, byDrill: {}, activeMs: -50 },
        { id: 4, startedAt: now - 1000, drills: 1, balls: 5, byDrill: {}, activeMs: 'soon' },
        { id: 5, startedAt: now - 500, drills: 1, balls: 5, byDrill: {}, activeMs: null }
    ]));
    S.initStats();
    const list = S.getSessions();
    assert.equal(Object.prototype.hasOwnProperty.call(list[0], 'activeMs'), false, 'old session stays unknown');
    assert.equal(list[1].activeMs, 120000);
    assert.equal(list[2].activeMs, 0, 'a negative finite value clamps to zero');
    assert.equal(Object.prototype.hasOwnProperty.call(list[3], 'activeMs'), false, 'a string is unknown');
    assert.equal(Object.prototype.hasOwnProperty.call(list[4], 'activeMs'), false, 'null is unknown');
    assert.equal(Object.prototype.hasOwnProperty.call(list[0], 'goalReachedMin'), false);
});

test('noteSessionGoal stores a positive minute value and ignores junk', () => {
    store.clear();
    S.initStats();
    S.beginSession();
    assert.equal(S.noteSessionGoal(30), true);
    assert.equal(S.getActiveSession().goalReachedMin, 30);
    assert.equal(JSON.parse(localStorage.getItem('nova_active_session')).goalReachedMin, 30);
    for (const junk of [0, -5, NaN, 'x', null]) {
        assert.equal(S.noteSessionGoal(junk), false, String(junk));
    }
    assert.equal(S.getActiveSession().goalReachedMin, 30);
});

test('the week training time is derived and skips unknown sessions', () => {
    store.clear();
    const today = at(10);
    localStorage.setItem('nova_sessions', JSON.stringify([
        { id: 1, startedAt: today, endedAt: today + 1000, drills: 1, balls: 1, byDrill: {} },
        { id: 2, startedAt: today + 1, endedAt: today + 1001, drills: 1, balls: 1, byDrill: {}, activeMs: 60000 },
        { id: 3, startedAt: today + 2, endedAt: today + 1002, drills: 1, balls: 1, byDrill: {}, activeMs: 120000 }
    ]));
    S.initStats();
    const week = S.getWeekTotals(7, today + 5000);
    assert.equal(week.sessions, 3);
    assert.equal(week.activeMs, 180000);
    assert.equal(week.activeMsKnown, 2);
    assert.equal(S.getTotals().durationMs >= 0, true, 'connected duration stays its own derived figure');
});
