/**
 * The optional media-remote key: off means untouched, one press drives the
 * run state, a bounce is ignored and a second quick press stops the run.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

const R = await import('../v2/js/remote.js');

function makeEvent(overrides = {}) {
    let prevented = false;
    let stopped = false;
    return {
        key: 'F9',
        keyCode: 0,
        repeat: false,
        ...overrides,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        get prevented() { return prevented; },
        get stopped() { return stopped; }
    };
}

function setup(initial = {}) {
    let now = 1000;
    const prefs = { remote: true };
    const counts = {
        skipCountdown: 0, togglePause: 0, skipRest: 0, repeatRun: 0, stopRun: 0, detected: 0
    };
    let state = 'running';
    let overlay = true;
    let settings = false;
    const c = R.createRemoteController({
        now: () => now,
        getPrefs: () => prefs,
        isOverlayOpen: () => overlay,
        isSettingsOpen: () => settings,
        getRunState: () => state,
        actions: {
            skipCountdown: () => { counts.skipCountdown++; state = 'running'; },
            togglePause: () => {
                counts.togglePause++;
                state = state === 'paused' ? 'running' : 'paused';
            },
            skipRest: () => { counts.skipRest++; state = 'running'; },
            repeatRun: () => { counts.repeatRun++; state = 'countdown'; },
            stopRun: () => { counts.stopRun++; state = 'closed'; overlay = false; }
        },
        onDetected: () => { counts.detected++; }
    });
    return {
        c, counts, prefs, now, setNow(v) { now = v; },
        setState(v) { state = v; }, setOverlay(v) { overlay = v; }, setSettings(v) { settings = v; }
    };
}

test('key matching: F9, MediaPlayPause, and keyCode fallback only for unidentified keys', () => {
    assert.equal(R.isRemoteKey({ key: 'F9' }), true);
    assert.equal(R.isRemoteKey({ key: 'MediaPlayPause' }), true);
    assert.equal(R.isRemoteKey({ key: '', keyCode: 120 }), true);
    assert.equal(R.isRemoteKey({ key: '', keyCode: 179 }), true);
    assert.equal(R.isRemoteKey({ key: 'Unidentified', keyCode: 120 }), true);
    assert.equal(R.isRemoteKey({ key: 'Unidentified', keyCode: 179 }), true);
    assert.equal(R.isRemoteKey({ key: 'F10', keyCode: 120 }), false);
    assert.equal(R.isRemoteKey({ key: 'a', keyCode: 179 }), false);
    assert.equal(R.isRemoteKey({ key: '', keyCode: 13 }), false);
    assert.equal(R.isRemoteKey(null), false);
});

test('off means the key passes through completely untouched', () => {
    const t = setup();
    t.prefs.remote = false;
    const e = makeEvent();
    assert.equal(t.c.handleKeydown(e), false);
    assert.equal(e.prevented, false);
    assert.equal(e.stopped, false);
    assert.deepEqual(t.counts, {
        skipCountdown: 0, togglePause: 0, skipRest: 0, repeatRun: 0, stopRun: 0, detected: 0
    });
});

test('on but with no run overlay and no Settings open: untouched', () => {
    const t = setup();
    t.setOverlay(false);
    t.setSettings(false);
    const e = makeEvent();
    assert.equal(t.c.handleKeydown(e), false);
    assert.equal(e.prevented, false);
    assert.equal(e.stopped, false);
    assert.equal(t.counts.togglePause, 0);
});

test('each run state maps to its runner action', () => {
    const cases = [
        ['countdown', 'skipCountdown', true],
        ['running', 'togglePause', true],
        ['paused', 'togglePause', true],
        ['rest', 'skipRest', true],
        ['finished', 'repeatRun', true],
        ['lost', null, false]
    ];
    for (const [state, action, acts] of cases) {
        const t = setup();
        t.setState(state);
        const e = makeEvent();
        assert.equal(t.c.handleKeydown(e), true, state);
        assert.equal(e.prevented, true, `${state} prevents default`);
        assert.equal(e.stopped, true, `${state} stops propagation`);
        if (action) assert.equal(t.counts[action], 1, `${state} -> ${action}`);
        else {
            assert.equal(t.counts.skipCountdown + t.counts.togglePause + t.counts.skipRest
                + t.counts.repeatRun + t.counts.stopRun, 0, 'lost does nothing on one press');
        }
    }
});

test('a repeat event is ignored', () => {
    const t = setup();
    const e = makeEvent({ repeat: true });
    assert.equal(t.c.handleKeydown(e), true);
    assert.equal(t.counts.togglePause, 0);
});

test('a second event within 150 ms is a bounce, not a press', () => {
    const t = setup();
    t.setState('running');
    assert.equal(t.c.handleKeydown(makeEvent()), true);
    assert.equal(t.counts.togglePause, 1);
    assert.equal(t.setState('running'), undefined);

    t.setNow(1100);                     // 100 ms later: ignore without stopping
    assert.equal(t.c.handleKeydown(makeEvent()), true);
    assert.equal(t.counts.stopRun, 0);
    assert.equal(t.counts.togglePause, 1);

    t.setNow(1200);                     // 200 ms after the real press: a real second press
    assert.equal(t.c.handleKeydown(makeEvent()), true);
    assert.equal(t.counts.stopRun, 1);
});

test('a second press within 600 ms stops the run, whatever the first did', () => {
    const t = setup();
    t.setState('running');
    t.setNow(1000);
    t.c.handleKeydown(makeEvent());
    assert.equal(t.counts.togglePause, 1);
    t.setNow(1500);                     // 500 ms: double press
    t.c.handleKeydown(makeEvent());
    assert.equal(t.counts.stopRun, 1);

    const f = setup();
    f.setState('finished');
    f.setNow(2000);
    f.c.handleKeydown(makeEvent());
    assert.equal(f.counts.repeatRun, 1);
    f.setNow(2300);
    f.c.handleKeydown(makeEvent());
    assert.equal(f.counts.stopRun, 1, 'the second press stops even after repeat');
});

test('presses more than 600 ms apart are separate actions', () => {
    const t = setup();
    t.setState('running');
    t.setNow(1000);
    t.c.handleKeydown(makeEvent());
    assert.equal(t.counts.togglePause, 1);
    assert.equal(t.setState('paused'), undefined);
    t.setNow(1601);                     // 601 ms
    t.c.handleKeydown(makeEvent());
    assert.equal(t.counts.togglePause, 2);
    assert.equal(t.counts.stopRun, 0);
});

test('Settings open + setting on shows the detection toast and does not drive a run', () => {
    const t = setup();
    t.setOverlay(false);
    t.setSettings(true);
    const e = makeEvent();
    assert.equal(t.c.handleKeydown(e), true);
    assert.equal(t.counts.detected, 1);
    assert.equal(t.counts.stopRun, 0);
    assert.equal(t.counts.togglePause, 0);
    assert.equal(e.prevented, true);

    t.prefs.remote = false;
    const off = makeEvent();
    assert.equal(t.c.handleKeydown(off), false);
    assert.equal(t.counts.detected, 1, 'off still passes through');
    assert.equal(off.prevented, false);
});

test('the keyCode fallback works through the controller', () => {
    const t = setup();
    t.setState('running');
    const e = makeEvent({ key: 'Unidentified', keyCode: 179 });
    assert.equal(t.c.handleKeydown(e), true);
    assert.equal(t.counts.togglePause, 1);
});
