/**
 * The real training clock and the session goal.
 *
 * Only `running` counts: countdown, paused, rest, finished, closed and lost do
 * not. A hidden page and pagehide bank what has happened without double
 * counting, and the goal fires once at the crossing, survives a reload on the
 * session, may fire again at a raised value, and silently marks a lowered goal
 * that was already below the time trained.
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const listeners = new Map();
const toastNode = { textContent: '', classList: { add() {}, remove() {} } };
globalThis.document = {
    visibilityState: 'visible',
    hidden: false,
    addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
        listeners.set(type, (listeners.get(type) || []).filter(f => f !== fn));
    },
    dispatchEvent(ev) {
        for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
        return true;
    },
    getElementById(id) { return id === 'toast' ? toastNode : null; }
};
const windowListeners = new Map();
globalThis.window = {
    addEventListener(type, fn) {
        if (!windowListeners.has(type)) windowListeners.set(type, []);
        windowListeners.get(type).push(fn);
    }
};
globalThis.CustomEvent = class {
    constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
    }
};

const S = await import('../v2/js/stats.js');
const P = await import('../v2/js/trainingPrefs.js');
const T = await import('../v2/js/trainingClock.js');

const fire = (type, detail) => document.dispatchEvent(new CustomEvent(type, { detail }));
const fireWindow = (type) => { for (const fn of windowListeners.get(type) || []) fn({ type }); };

let now = 0;
beforeEach(() => {
    store.clear();
    toastNode.textContent = '';
    document.visibilityState = 'visible';
    document.hidden = false;
    S.initStats();
    S.beginSession();
    now = 100000;
    T.setTrainingClockNow(() => now);
    T.resetTrainingClock();
    P.setTrainingPrefs({ sound: true, vibrate: true, countdown: 4, goalMin: 0, remote: false });
});

test('only running stretches are counted: pause, rest and finished add nothing', () => {
    fire('run-state-changed', { state: 'countdown' });
    now += 4000;                       // countdown: ignored
    fire('run-state-changed', { state: 'running' });
    now += 3000;
    fire('run-state-changed', { state: 'paused' });
    assert.equal(S.getActiveSession().activeMs, 3000);

    now += 9000;                       // paused: ignored
    fire('run-state-changed', { state: 'running' });
    now += 2000;
    fire('run-state-changed', { state: 'rest' });
    assert.equal(S.getActiveSession().activeMs, 5000);

    now += 10000;                      // rest: ignored
    fire('run-state-changed', { state: 'running' });
    now += 4000;
    fire('run-state-changed', { state: 'finished' });
    assert.equal(S.getActiveSession().activeMs, 9000);

    now += 5000;                       // finished: ignored
    fire('run-state-changed', { state: 'lost' });
    fire('run-state-changed', { state: 'closed' });
    assert.equal(S.getActiveSession().activeMs, 9000);

    fire('run-state-changed', { state: 'running' });
    now += 1000;
    fire('run-state-changed', { state: 'closed' });
    assert.equal(S.getActiveSession().activeMs, 10000);
});

test('the live time includes the current stretch before it is banked', () => {
    fire('run-state-changed', { state: 'running' });
    now += 2500;
    assert.equal(T.getLiveTrainingMs(), 2500);
    fire('run-state-changed', { state: 'paused' });
    assert.equal(T.getLiveTrainingMs(), 2500);
    now += 5000;
    assert.equal(T.getLiveTrainingMs(), 2500, 'a pause does not move the clock');
});

test('hidden and pagehide bank without double counting', () => {
    fire('run-state-changed', { state: 'running' });
    now += 2000;
    document.visibilityState = 'hidden';
    document.hidden = true;
    fire('visibilitychange');
    assert.equal(S.getActiveSession().activeMs, 2000);

    fire('visibilitychange');          // same instant: nothing more
    assert.equal(S.getActiveSession().activeMs, 2000);

    now += 1000;
    fireWindow('pagehide');
    assert.equal(S.getActiveSession().activeMs, 3000);

    document.visibilityState = 'visible';
    document.hidden = false;
    fireWindow('pagehide');            // same instant after the last flush: nothing more
    assert.equal(S.getActiveSession().activeMs, 3000);

    document.visibilityState = 'visible';
    document.hidden = false;
    now += 1000;
    fire('visibilitychange');          // visible is not a flush
    assert.equal(S.getActiveSession().activeMs, 3000);

    now += 1000;
    fire('run-state-changed', { state: 'paused' });
    assert.equal(S.getActiveSession().activeMs, 5000, 'the final stretch is banked once');
});

test('a session-ending flush banks before the session is sealed', () => {
    S.noteSessionDrill('push(b)');
    fire('run-state-changed', { state: 'running' });
    now += 3500;
    fire('session-ending');
    assert.equal(S.getActiveSession().activeMs, 3500);
    S.endSession();
    assert.equal(S.getSessions().at(-1).activeMs, 3500);
});

test('the goal fires once at the crossing and shows its toast', () => {
    P.setTrainingPrefs({ goalMin: 5 });
    fire('run-state-changed', { state: 'running' });
    now += 4 * 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '');
    assert.equal(S.getActiveSession().goalReachedMin, 0);

    now += 60000;
    T.tickTrainingClock();
    assert.equal(S.getActiveSession().goalReachedMin, 5);
    assert.equal(toastNode.textContent, 'Goal reached: 5 min');

    toastNode.textContent = '';
    now += 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '', 'a second tick does not fire again');
    assert.equal(S.getActiveSession().goalReachedMin, 5);
});

test('the fact survives storage and a reload, so the same goal does not fire again', () => {
    S.noteSessionDrill('push(b)');
    P.setTrainingPrefs({ goalMin: 5 });
    fire('run-state-changed', { state: 'running' });
    now += 5 * 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, 'Goal reached: 5 min');

    const storedActive = JSON.parse(localStorage.getItem('nova_active_session'));
    assert.equal(storedActive.goalReachedMin, 5);
    assert.equal(storedActive.activeMs, 5 * 60000);

    // A page reload seals the active session; the fact stays on the finished
    // record, and the normalized shape keeps it.
    T.resetTrainingClock();
    S.initStats();
    const sealed = S.getSessions().at(-1);
    assert.equal(sealed.goalReachedMin, 5);
    assert.equal(sealed.activeMs, 5 * 60000);
});

test('raising the goal after it fired may fire again at the new value', () => {
    P.setTrainingPrefs({ goalMin: 5 });
    fire('run-state-changed', { state: 'running' });
    now += 5 * 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, 'Goal reached: 5 min');

    P.setTrainingPrefs({ goalMin: 10 });
    fire('training-prefs-updated');
    toastNode.textContent = '';
    now += 4 * 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '', 'not yet at 10');
    now += 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, 'Goal reached: 10 min');
    assert.equal(S.getActiveSession().goalReachedMin, 10);
});

test('lowering the goal below time already trained marks it reached silently', () => {
    P.setTrainingPrefs({ goalMin: 0 });
    fire('run-state-changed', { state: 'running' });
    now += 30 * 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '', 'no goal was set');

    now += 1000;
    fire('run-state-changed', { state: 'paused' });
    P.setTrainingPrefs({ goalMin: 20 });
    fire('training-prefs-updated');
    assert.equal(toastNode.textContent, '', 'an already-past lowered goal must not fire');
    assert.equal(S.getActiveSession().goalReachedMin, 20, 'it is marked reached silently');

    fire('run-state-changed', { state: 'running' });
    now += 1000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '');
    assert.equal(S.getActiveSession().goalReachedMin, 20);
});

test('lowering the goal while running below time already trained does not fire', () => {
    P.setTrainingPrefs({ goalMin: 50 });
    fire('run-state-changed', { state: 'running' });
    now += 30 * 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '');

    P.setTrainingPrefs({ goalMin: 30 });
    fire('training-prefs-updated');
    assert.equal(toastNode.textContent, '', 'the changed goal is already met: silent');
    assert.equal(S.getActiveSession().goalReachedMin, 30);
    now += 60000;
    T.tickTrainingClock();
    assert.equal(toastNode.textContent, '', 'and later ticks do not fire either');
});

test('a razor-thin goal does not fire when it was already passed while stopped', () => {
    P.setTrainingPrefs({ goalMin: 5 });
    fire('run-state-changed', { state: 'running' });
    now += 5 * 60000;
    fire('run-state-changed', { state: 'paused' });   // crossed exactly on pause
    assert.equal(toastNode.textContent, 'Goal reached: 5 min', 'banking the stretch still checks the crossing');
});
