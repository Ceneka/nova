/**
 * The screen wake lock, with owner-keyed holds.
 *
 * Two things in this app need the phone awake, and they overlap in time:
 *
 *  - **the assistant**, because Chrome suspends `SpeechRecognition` when the
 *    page is hidden or the screen locks, so an "always listening" wake word
 *    dies about fifteen seconds after you stop touching the phone;
 *  - **a running drill**, because the phone is on a chair two metres away and
 *    the overlay is the only stop control. A hidden page also throttles the
 *    one-second timer that runs Time mode, so the drill would overrun its own
 *    clock while nobody is looking.
 *
 * ## Why owners and not one boolean
 *
 * The original lock lived in `aiVoice.js` and was a single `wants` flag. Each
 * caller set it to its own truth, which means the assistant closing its panel
 * released the lock held by a drill that was still playing - the phone sleeps
 * mid-drill and the assistant looks innocent. So the lock is held while ANY
 * owner wants it, and released only when the last one lets go.
 *
 * Both lifetimes are bounded: the panel releases on close, the run releases
 * when the overlay closes. The app never leaves a phone awake by itself, which
 * is the rule this exists to keep.
 *
 * Node-safe: every browser API is reached through a guard and the
 * `visibilitychange` listener only attaches when there is a document.
 */

/** Owners that currently want the screen awake ('ai', 'run', ...). */
const owners = new Set();

/** The live WakeLockSentinel, or null. */
let lock = null;

/** The in-flight request, so two owners asking at once share one request. */
let pending = null;

/**
 * Whether this browser offers the API at all.
 *
 * Read live rather than cached: the suite installs and removes a fake
 * `navigator.wakeLock` around its checks, and a cached boolean would make the
 * feature untestable (and a permission change unobservable).
 */
export function isScreenLockSupported() {
    return typeof navigator !== 'undefined' && !!navigator && 'wakeLock' in navigator;
}

/** Whether the lock is actually held right now. */
export function isScreenLockHeld() {
    return !!lock;
}

/** Which owners want it, in insertion order. For the suite, and for debugging. */
export function screenLockOwners() {
    return [...owners];
}

function releaseUnderlying() {
    const held = lock;
    lock = null;
    if (held) { try { held.release?.(); } catch { /* already gone */ } }
}

/**
 * Ask for the lock once, shared by every owner.
 *
 * Safe to call when one is already held or already being asked for. This is a
 * raw acquire: it holds for one caller that will release, whether or not that
 * caller is in the owner set (`holdScreenLock` is the owner-keyed version).
 * @returns {Promise<boolean>} whether the lock is now held
 */
export function acquireScreenLock({ request = null } = {}) {
    if (lock) return Promise.resolve(true);
    if (pending) return pending;

    const ask = request
        || (isScreenLockSupported() && navigator.wakeLock
            ? navigator.wakeLock.request.bind(navigator.wakeLock)
            : null);
    if (!ask) return Promise.resolve(false);

    pending = (async () => {
        try {
            lock = await ask('screen');
            // The browser takes it away on its own schedule, and `release` is
            // the only notification we get - it is how we learn to re-acquire.
            const held = lock;
            try {
                held.addEventListener?.('release', () => {
                    if (lock === held) lock = null;
                });
            } catch { /* a handle without addEventListener is still usable */ }
            return true;
        } catch {
            // Denied, or the document is not visible. Not worth showing
            // anything: the screen will simply sleep, which is what would have
            // happened anyway.
            lock = null;
            return false;
        } finally {
            pending = null;
        }
    })();

    return pending;
}

/**
 * Keep the screen awake for as long as `owner` wants it, and no longer.
 *
 * The lock is held while ANY owner wants it. `wants = false` only releases the
 * sentinel when the last owner lets go, which is what makes a drill and the
 * assistant able to overlap without releasing each other's hold.
 *
 * @param {string}  owner  'ai', 'run', ...
 * @param {boolean} wants
 * @returns {boolean} whether `owner` now counts as wanting it
 */
export function holdScreenLock(owner, wants = true) {
    // The old single-argument form was "hold it for the assistant". Keeping it
    // means a call site that has not been updated degrades to the old
    // behaviour instead of silently holding under an owner named `true`.
    if (typeof owner === 'boolean') { wants = owner; owner = 'ai'; }

    const name = String(owner || 'ai');
    if (wants) {
        owners.add(name);
        if (!isScreenLockSupported()) return false;
        // Every owner may let go while the request is in flight; the lock is
        // then handed straight back rather than left on for nobody.
        acquireScreenLock().then(() => { if (!owners.size) releaseUnderlying(); }).catch(() => {});
        return true;
    }

    owners.delete(name);
    if (!owners.size) releaseUnderlying();
    return false;
}

/**
 * Let the screen sleep again regardless of who wants it. This is the blunt
 * "everything is over" version the suite uses between checks.
 */
export function releaseScreenLock() {
    owners.clear();
    releaseUnderlying();
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    // The browser releases the lock itself whenever the page is hidden, and it
    // does not give it back when the page returns - so holding it is not a
    // one-shot, it has to be re-acquired on every `visibilitychange` or it
    // works exactly once.
    document.addEventListener('visibilitychange', () => {
        if (!owners.size) return;
        if (document.visibilityState !== 'visible') {
            // The browser is about to take it; let it, and remember we still
            // want it, so the handler below re-acquires on the way back.
            releaseUnderlying();
            return;
        }
        if (!lock) acquireScreenLock();
    });
}
