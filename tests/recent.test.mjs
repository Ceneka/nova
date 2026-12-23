/**
 * Recently played drills: the list, and the fact that it cannot cost anybody
 * their drills or record a run that never started.
 *
 * The storage half is the same promise as favourites: hostile input reads as
 * empty, nothing throws when storage refuses to work, and a key with no drill
 * behind it is kept until an explicit delete. The run half is the rule that
 * makes the list honest: a countdown cancelled with STOP, or an in-memory draft
 * with no key, must not appear.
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

// recent.js attaches its run hook to document at import time. A tiny fake
// document lets the state machine run here under bare Node.
const listeners = new Map();
globalThis.document = {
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
    }
};
globalThis.CustomEvent = class {
    constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
    }
};
const fire = (type, detail) => document.dispatchEvent(new CustomEvent(type, { detail }));

const R = await import('../v2/js/recent.js');

const reset = (value) => {
    localStorage.clear();
    if (value !== undefined) localStorage.setItem('nova_recent_drills', value);
};

test('the module loads and works under bare Node', () => {
    reset();
    assert.deepEqual(R.getRecentDrills(), []);
    assert.equal(R.countRecentDrills(), 0);
});

test('a drill round-trips through its own storage key, newest first', () => {
    reset();
    assert.equal(R.recordRecent('push(b)'), true);
    assert.equal(R.recordRecent('drive(f)'), true);
    assert.deepEqual(R.getRecentDrills(), ['drive(f)', 'push(b)']);
    assert.equal(R.isRecent('push(b)'), true);
    assert.equal(R.isRecent('loop(f)'), false);
    assert.deepEqual(JSON.parse(localStorage.getItem('nova_recent_drills')),
        ['drive(f)', 'push(b)']);
});

test('recording the same drill again moves it to the front, without duplicates', () => {
    reset();
    R.recordRecent('push(b)');
    R.recordRecent('drive(f)');
    R.recordRecent('push(b)');
    assert.deepEqual(R.getRecentDrills(), ['push(b)', 'drive(f)']);
});

test('a key is trimmed, and an empty one is refused rather than stored', () => {
    reset();
    R.recordRecent('  drive(f)  ');
    assert.deepEqual(R.getRecentDrills(), ['drive(f)']);
    assert.equal(R.recordRecent(''), false);
    assert.equal(R.recordRecent('   '), false);
    assert.equal(R.recordRecent(null), false);
    assert.equal(R.recordRecent(42), false);
    assert.deepEqual(R.getRecentDrills(), ['drive(f)']);
});

test('duplicates and junk entries are dropped on read', () => {
    reset(JSON.stringify(['push(b)', 'push(b)', 42, null, '', '  ', { key: 'x' }, 'loop(f)']));
    assert.deepEqual(R.getRecentDrills(), ['push(b)', 'loop(f)']);
});

test('a value that is not a list of keys reads as empty', () => {
    for (const junk of ['not json at all', '{"a":1}', '"push(b)"', 'null', '42', '[[']) {
        reset(junk);
        assert.deepEqual(R.getRecentDrills(), [], junk);
        assert.equal(R.isRecent('push(b)'), false, junk);
    }
});

test('nothing throws, whatever storage holds or refuses to do', () => {
    reset();
    const real = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
        // A full storage costs the recent entry and nothing else.
        assert.equal(R.recordRecent('push(b)'), false);
        assert.deepEqual(R.getRecentDrills(), []);
    } finally {
        localStorage.setItem = real;
    }

    // A storage that cannot even be read is still not a crash.
    const realGet = localStorage.getItem;
    localStorage.getItem = () => { throw new Error('blocked'); };
    try {
        assert.deepEqual(R.getRecentDrills(), []);
        assert.equal(R.isRecent('push(b)'), false);
        assert.equal(R.countRecentDrills(), 0);
    } finally {
        localStorage.getItem = realGet;
    }
});

test('the list holds at most twenty, dropping the oldest', () => {
    reset();
    for (let i = 1; i <= 21; i++) R.recordRecent(`drill_${i}`);
    const list = R.getRecentDrills();
    assert.equal(list.length, 20);
    assert.equal(list[0], 'drill_21', 'newest first');
    assert.equal(list[19], 'drill_2', 'the oldest fell off');
    assert.equal(list.includes('drill_1'), false);

    // A stored list longer than the cap is truncated on read, newest first.
    reset(JSON.stringify(Array.from({ length: 25 }, (_, i) => `d${i}`)));
    assert.equal(R.getRecentDrills().length, 20);
    assert.deepEqual(R.getRecentDrills().slice(0, 2), ['d0', 'd1']);
});

test('removeRecent is idempotent and reports what it did', () => {
    reset();
    R.recordRecent('push(b)');
    R.recordRecent('drive(f)');
    assert.equal(R.removeRecent('push(b)'), true);
    assert.equal(R.removeRecent('push(b)'), false);
    assert.deepEqual(R.getRecentDrills(), ['drive(f)']);
    assert.equal(R.removeRecent(''), false);
});

test('a rename moves the key in place and does not duplicate it', () => {
    reset();
    R.recordRecent('push(b)');
    R.recordRecent('cust_A_Old');
    R.recordRecent('drive(f)');
    // newest first: drive(f), cust_A_Old, push(b)
    assert.equal(R.renameRecent('cust_A_Old', 'cust_A_New'), true);
    assert.deepEqual(R.getRecentDrills(), ['drive(f)', 'cust_A_New', 'push(b)']);
    assert.equal(R.renameRecent('cust_A_Old', 'cust_A_Other'), false);
    assert.equal(R.renameRecent('push(b)', 'push(b)'), false);

    // If the new key somehow already exists, the entry appears once.
    reset(JSON.stringify(['a', 'b', 'c']));
    assert.equal(R.renameRecent('c', 'a'), true);
    assert.deepEqual(R.getRecentDrills(), ['a', 'b']);
});

test('a key is never pruned on read, only on an explicit delete', () => {
    reset(JSON.stringify(['push(b)', 'deleted-drill']));
    assert.deepEqual(R.getRecentDrills(), ['push(b)', 'deleted-drill'],
        'a key with no drill behind it is kept, not deleted on read');
    fire('drills-updated', { removed: 'push(b)' });
    assert.deepEqual(R.getRecentDrills(), ['deleted-drill']);
    // ...and an array from clearing a category retires all of them at once.
    reset(JSON.stringify(['a', 'b', 'c']));
    fire('drills-updated', { removed: ['a', 'c'] });
    assert.deepEqual(R.getRecentDrills(), ['b']);
});

test('a run that really starts playing records its key', () => {
    reset();
    fire('last-played-set', { key: 'push(b)' });
    fire('run-state-changed', { state: 'countdown' });
    assert.deepEqual(R.getRecentDrills(), [], 'not during the countdown');
    fire('run-state-changed', { state: 'running' });
    assert.deepEqual(R.getRecentDrills(), ['push(b)']);
    fire('run-state-changed', { state: 'finished' });
    fire('run-state-changed', { state: 'closed' });
});

test('a cancelled countdown records nothing', () => {
    reset();
    fire('last-played-set', { key: 'push(b)' });
    fire('run-state-changed', { state: 'countdown' });
    fire('run-state-changed', { state: 'closed' });
    assert.deepEqual(R.getRecentDrills(), []);

    // The key from a failed start is not carried into the next countdown.
    fire('last-played-set', { key: 'push(b)' });
    fire('run-state-changed', { state: 'countdown' });
    fire('run-state-changed', { state: 'lost' });
    fire('run-state-changed', { state: 'countdown' });
    fire('run-state-changed', { state: 'running' });
    assert.deepEqual(R.getRecentDrills(), [], 'a draft has no last-played-set');
});

test('a draft with no key records nothing, even right after a saved drill', async () => {
    reset();
    // A saved run records its key.
    fire('last-played-set', { key: 'push(b)' });
    fire('run-state-changed', { state: 'countdown' });
    fire('run-state-changed', { state: 'running' });
    fire('run-state-changed', { state: 'finished' });
    fire('run-state-changed', { state: 'closed' });
    assert.deepEqual(R.getRecentDrills(), ['push(b)']);

    // An unsaved draft starts with no last-played-set at all: its countdown
    // must not fall back to the previous drill's key.
    fire('run-state-changed', { state: 'countdown' });
    fire('run-state-changed', { state: 'running' });
    fire('run-state-changed', { state: 'closed' });
    assert.deepEqual(R.getRecentDrills(), ['push(b)']);

    // ...and nor does a key announced for a start that never reached countdown.
    fire('last-played-set', { key: 'drive(f)' });
    await Promise.resolve();
    fire('run-state-changed', { state: 'countdown' });
    fire('run-state-changed', { state: 'running' });
    fire('run-state-changed', { state: 'closed' });
    assert.deepEqual(R.getRecentDrills(), ['push(b)']);
});

test('pausing, resuming and resting do not record the drill again', () => {
    reset();
    let updates = 0;
    const count = () => { updates++; };
    document.addEventListener('recent-updated', count);
    try {
        fire('last-played-set', { key: 'push(b)' });
        fire('run-state-changed', { state: 'countdown' });
        fire('run-state-changed', { state: 'running' });
        assert.equal(updates, 1);
        fire('run-state-changed', { state: 'paused' });
        fire('run-state-changed', { state: 'running' });
        fire('run-state-changed', { state: 'rest' });
        fire('run-state-changed', { state: 'running' });
        assert.equal(updates, 1, 'only the first running after countdown counts');
        fire('run-state-changed', { state: 'finished' });
        fire('run-state-changed', { state: 'closed' });
        assert.deepEqual(R.getRecentDrills(), ['push(b)']);
    } finally {
        document.removeEventListener('recent-updated', count);
    }
});

test('the rename event moves the key, the same as favourites', () => {
    reset();
    R.recordRecent('cust_A_Old');
    fire('drill-renamed', { from: 'cust_A_Old', to: 'cust_A_New' });
    assert.deepEqual(R.getRecentDrills(), ['cust_A_New']);
});
