/**
 * Recently played drills: the ones you used last, without hunting through
 * seven tabs.
 *
 * The sibling of `favourites.js`, and it follows the same rules for its own
 * storage key, `nova_recent_drills`: a JSON array of drill keys, newest first,
 * no duplicates, at most MAX. It is local-only (see LOCAL_ONLY_KEYS in sync.js)
 * because it records what happened on THIS phone, not content worth carrying.
 *
 * Nothing here goes into the shared drill CSV, and nothing here is a copy of a
 * drill: a record is just the key, so an edited drill shows its latest self and
 * a deleted one stops resolving.
 *
 * Rules that bite:
 *
 *  - **storage is hostile input.** A hand-edited, truncated or non-array value
 *    reads as "nothing played yet", and no function here throws. A recent list
 *    is a convenience, and a convenience must never cost somebody their drill
 *    list or break a run.
 *  - **a key with no drill behind it is skipped when rendering, never removed
 *    on read.** The drill may come back (a restore, a re-import), and only an
 *    explicit delete retires the entry.
 *  - **the key is never interpolated into a selector.** Drill keys are storage
 *    and a custom one can hold a quote or a bracket; see AGENTS.md, "Drill
 *    names are free text".
 *  - **a drill is recorded when the run really starts playing**, not when the
 *    play tap fires and not during the countdown. A countdown cancelled by
 *    STOP must leave no trace.
 */

const KEY = 'nova_recent_drills';

/** Newest first, and bounded: twenty is already more than a table session. */
const MAX = 20;

const hasStorage = () => {
    try {
        return typeof localStorage !== 'undefined' && !!localStorage;
    } catch {
        return false;
    }
};

const hasDocument = () => typeof document !== 'undefined';

function cleanKey(value) {
    return typeof value === 'string' ? value.trim() : '';
}

/** Whatever storage holds, as an array of unique non-empty keys, newest first. */
function read() {
    if (!hasStorage()) return [];
    let raw;
    try {
        raw = localStorage.getItem(KEY);
    } catch {
        return [];
    }
    if (!raw) return [];

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];

    const seen = new Set();
    for (const entry of parsed) {
        const key = cleanKey(entry);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (seen.size >= MAX) break;
    }
    return [...seen];
}

function write(list) {
    if (!hasStorage()) return false;
    try {
        localStorage.setItem(KEY, JSON.stringify(list));
        return true;
    } catch {
        // Full or blocked. Losing this list is the smallest thing this app can
        // lose, so it is a no-op rather than a crash.
        return false;
    }
}

function announce() {
    if (!hasDocument()) return;
    document.dispatchEvent(new CustomEvent('recent-updated', { detail: { keys: read() } }));
}

/** Every recent key, newest first. */
export function getRecentDrills() {
    return read();
}

export function countRecentDrills() {
    return read().length;
}

export function isRecent(key) {
    const clean = cleanKey(key);
    return !!clean && read().includes(clean);
}

/**
 * Put a drill at the front of the list. Recording the same drill again moves
 * it to the front instead of duplicating it; the list is capped at MAX.
 * Returns true when the write succeeded (or, with no storage, false).
 */
export function recordRecent(key) {
    const clean = cleanKey(key);
    if (!clean) return false;
    const list = read().filter(k => k !== clean);
    list.unshift(clean);
    if (list.length > MAX) list.length = MAX;
    const saved = write(list);
    announce();
    return saved;
}

/** Drop one key. Idempotent, and reports whether the list changed. */
export function removeRecent(key) {
    const clean = cleanKey(key);
    if (!clean) return false;
    const list = read();
    const at = list.indexOf(clean);
    if (at === -1) return false;
    list.splice(at, 1);
    write(list);
    announce();
    return true;
}

/**
 * Follow a rename. A rename mints a new key and the old one no longer resolves,
 * so the entry moves in place (newest-first order is preserved) rather than
 * being dropped or duplicated.
 */
export function renameRecent(from, to) {
    const cleanFrom = cleanKey(from);
    const cleanTo = cleanKey(to);
    if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return false;
    const list = read();
    if (!list.includes(cleanFrom)) return false;

    const seen = new Set();
    const next = [];
    for (const key of list) {
        const mapped = key === cleanFrom ? cleanTo : key;
        if (seen.has(mapped)) continue;
        seen.add(mapped);
        next.push(mapped);
    }
    write(next);
    announce();
    return true;
}

/* ==========================================================================
   The run hook and the list events.
   Guarded, because tests/recent.test.mjs imports this module under bare Node,
   where there is no document - everything above is pure.
   ========================================================================== */

let pendingKey = null;
let armedKey = null;
let lastState = 'closed';

if (hasDocument()) {
    // `setLastPlayed(key)` runs at the start of a keyed run's countdown
    // (runner.js -> startSequence -> setRunState('countdown')), and a draft
    // with no key never calls it. state.js announces the call so this module
    // can tell the two apart without the runner knowing it exists. The key is
    // only valid for the synchronous countdown that follows; a microtask clears
    // it so a run that failed before reaching 'countdown' (no active balls)
    // cannot be attributed to a later draft run.
    document.addEventListener('last-played-set', (e) => {
        const key = cleanKey(e && e.detail && e.detail.key);
        pendingKey = key || null;
        if (typeof queueMicrotask === 'function') {
            queueMicrotask(() => { pendingKey = null; });
        } else {
            Promise.resolve().then(() => { pendingKey = null; });
        }
    });

    // Record on the first 'running' after 'countdown': skipping the countdown,
    // resuming from pause and starting a set after a rest are not new drills.
    // A countdown that ends in 'closed' or 'lost' never records.
    document.addEventListener('run-state-changed', (e) => {
        const next = e && e.detail && e.detail.state;
        if (!next) return;
        if (next === 'countdown') {
            armedKey = pendingKey;
            pendingKey = null;
        } else if (next === 'running') {
            if (lastState === 'countdown') {
                const key = armedKey;
                armedKey = null;
                if (key) recordRecent(key);
            }
        } else if (next === 'closed' || next === 'lost') {
            armedKey = null;
        }
        lastState = next;
    });

    // A rename mints a new key; a recent key has to follow it or it points at
    // nothing. `drills-updated` with `removed` is an explicit delete (a key or
    // an array of them); a key with no drill behind it is NOT pruned on read.
    document.addEventListener('drill-renamed', (e) => {
        const from = e.detail && e.detail.from;
        const to = e.detail && e.detail.to;
        if (!from || !to || from === to) return;
        renameRecent(from, to);
    });

    document.addEventListener('drills-updated', (e) => {
        const removed = e.detail && e.detail.removed;
        for (const key of Array.isArray(removed) ? removed : removed ? [removed] : []) {
            removeRecent(key);
        }
    });
}
