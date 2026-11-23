/**
 * Favourites: the list, and the fact that it cannot cost anybody their drills.
 *
 * Favourites are the smallest piece of user data this app keeps, and that is
 * exactly why they need a test: the failure mode is not a crash on screen, it
 * is a hand-edited `localStorage` entry that takes the drill list down with it,
 * or a key that survives a deleted drill and throws on the next render.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

// state.js reads `nova_last_played` at module scope, so storage has to exist
// before the import - the same stub shape the other node tests use.
const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};

const F = await import('../v2/js/favourites.js');

const reset = (value) => {
    localStorage.clear();
    if (value !== undefined) localStorage.setItem('nova_favourites', value);
};

test('the module loads and works under bare Node', () => {
    reset();
    assert.deepEqual(F.getFavourites(), []);
    assert.equal(F.countFavourites(), 0);
});

test('a favourite round-trips through its own storage key', () => {
    reset();
    assert.equal(F.toggleFavourite('push(b)'), true);
    assert.deepEqual(F.getFavourites(), ['push(b)']);
    assert.equal(F.isFavourite('push(b)'), true);
    assert.equal(JSON.parse(localStorage.getItem('nova_favourites'))[0], 'push(b)');

    assert.equal(F.toggleFavourite('push(b)'), false);
    assert.deepEqual(F.getFavourites(), []);
    assert.equal(F.isFavourite('push(b)'), false);
});

test('the order is the order they were starred in', () => {
    reset();
    F.toggleFavourite('loop(f)');
    F.toggleFavourite('push(b)');
    assert.deepEqual(F.getFavourites(), ['loop(f)', 'push(b)']);
});

test('a key is trimmed, and an empty one is refused rather than stored', () => {
    reset();
    F.toggleFavourite('  drive(f)  ');
    assert.deepEqual(F.getFavourites(), ['drive(f)']);
    assert.equal(F.toggleFavourite(''), null);
    assert.equal(F.toggleFavourite('   '), null);
    assert.equal(F.toggleFavourite(null), null);
    assert.equal(F.toggleFavourite(42), null);
    assert.deepEqual(F.getFavourites(), ['drive(f)']);
});

test('duplicates and junk entries are dropped on read', () => {
    reset(JSON.stringify(['push(b)', 'push(b)', 42, null, '', '  ', { key: 'x' }, 'loop(f)']));
    assert.deepEqual(F.getFavourites(), ['push(b)', 'loop(f)']);
});

test('a value that is not a list of keys reads as no favourites', () => {
    for (const junk of ['not json at all', '{"a":1}', '"push(b)"', 'null', '42', '[[']) {
        reset(junk);
        assert.deepEqual(F.getFavourites(), [], junk);
        assert.equal(F.isFavourite('push(b)'), false, junk);
    }
});

test('nothing throws, whatever storage holds or refuses to do', () => {
    reset();
    const real = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
        // A full storage costs the favourite and nothing else.
        assert.equal(F.toggleFavourite('push(b)'), true);
        assert.deepEqual(F.getFavourites(), []);
    } finally {
        localStorage.setItem = real;
    }

    // A storage that cannot even be read is still not a crash.
    const realGet = localStorage.getItem;
    localStorage.getItem = () => { throw new Error('blocked'); };
    try {
        assert.deepEqual(F.getFavourites(), []);
        assert.equal(F.isFavourite('push(b)'), false);
        assert.equal(F.countFavourites(), 0);
    } finally {
        localStorage.getItem = realGet;
    }
});

test('removeFavourite is idempotent and reports what it did', () => {
    reset();
    F.toggleFavourite('push(b)');
    assert.equal(F.removeFavourite('push(b)'), true);
    assert.equal(F.removeFavourite('push(b)'), false);
    assert.deepEqual(F.getFavourites(), []);
});

test('a favourite is a key, never a copy of the drill', () => {
    // The whole point of storing keys: editing the drill changes what the
    // favourite plays, deleting it leaves a key that resolves to nothing and
    // is skipped at render time rather than a stale copy firing old balls.
    reset();
    F.toggleFavourite('push(b)');
    localStorage.setItem('nova_favourites', JSON.stringify(['push(b)', 'deleted-drill']));
    assert.deepEqual(F.getFavourites(), ['push(b)', 'deleted-drill'],
        'a key with no drill behind it is kept, not deleted on read');
});

test('the 201st favourite is refused, not accepted and dropped on reload', () => {
    // `read()` truncates at MAX in insertion order, so a key pushed past the
    // limit was the one that vanished on the next load - after a toast had said
    // it was added and a star had filled in.
    reset();
    const full = Array.from({ length: 200 }, (_, i) => `cust_A_Drill_${i}`);
    localStorage.setItem('nova_favourites', JSON.stringify(full));
    assert.equal(F.countFavourites(), 200);
    assert.equal(F.isFavouritesFull(), true);

    assert.equal(F.toggleFavourite('cust_A_One_Too_Many'), null, 'refused at the door');
    assert.equal(F.getFavourites().length, 200);
    assert.equal(F.isFavourite('cust_A_One_Too_Many'), false);

    // Removing one makes room again; the limit is a cap, not a lock.
    assert.equal(F.removeFavourite('cust_A_Drill_0'), true);
    assert.equal(F.isFavouritesFull(), false);
    assert.equal(F.toggleFavourite('cust_A_One_Too_Many'), true);
    assert.deepEqual(F.getFavourites().slice(-1), ['cust_A_One_Too_Many']);
});
