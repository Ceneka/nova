/**
 * The local training preferences: `nova_training_prefs`.
 *
 * Everything stored here is a fact about THIS phone, not about the training:
 * whether its cues make a sound, whether it vibrates, how long the countdown
 * is, the per-session goal and whether a media remote key is captured. It is
 * deliberately NOT in `SYNC_KEYS` - restoring somebody else's backup onto this
 * phone must not turn its sound on or change a countdown.
 *
 * Storage is hostile input. A hand-edited, truncated or non-object value reads
 * as the defaults, every field is normalised into its declared range, and no
 * function here throws. Older values only carried `{ sound, vibrate }`; the
 * missing fields pick up their defaults while the stored booleans are kept.
 */

export const PREFS_KEY = 'nova_training_prefs';

/** What a phone that has never been asked should do. */
export const TRAINING_PREFS_DEFAULTS = Object.freeze({
    sound: true,
    vibrate: true,
    countdown: 4,
    goalMin: 0,
    remote: false
});

export const COUNTDOWN_MIN = 0;
export const COUNTDOWN_MAX = 5;
export const GOAL_MIN = 5;
export const GOAL_MAX = 120;
export const GOAL_STEP = 5;

function normalizeBool(value, fallback) {
    return value === undefined ? fallback : !!value;
}

/** Countdown length in whole seconds, 0..5. Junk is the default (4). */
export function normalizeCountdown(value) {
    if (value === undefined || value === null || value === '') return TRAINING_PREFS_DEFAULTS.countdown;
    if (typeof value === 'boolean' || Array.isArray(value)) return TRAINING_PREFS_DEFAULTS.countdown;
    const n = Number(value);
    if (!Number.isFinite(n)) return TRAINING_PREFS_DEFAULTS.countdown;
    return Math.max(COUNTDOWN_MIN, Math.min(COUNTDOWN_MAX, Math.round(n)));
}

/**
 * Per-session goal in minutes: 0 means off, otherwise 5..120 in steps of 5.
 * Anything non-finite or non-positive reads as off; values above the ceiling
 * clamp, and an in-range value snaps to the nearest step.
 */
export function normalizeGoalMin(value) {
    if (value === undefined || value === null || value === '') return 0;
    if (typeof value === 'boolean' || Array.isArray(value)) return 0;
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const snapped = Math.round(n / GOAL_STEP) * GOAL_STEP;
    return Math.max(GOAL_MIN, Math.min(GOAL_MAX, snapped));
}

/** Whatever storage holds, normalised into a complete preference object. */
export function normalizeTrainingPrefs(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
        sound: normalizeBool(source.sound, TRAINING_PREFS_DEFAULTS.sound),
        vibrate: normalizeBool(source.vibrate, TRAINING_PREFS_DEFAULTS.vibrate),
        countdown: normalizeCountdown(source.countdown),
        goalMin: normalizeGoalMin(source.goalMin),
        remote: normalizeBool(source.remote, TRAINING_PREFS_DEFAULTS.remote)
    };
}

/**
 * The stored preferences, read on every call rather than cached: the Settings
 * rows and the runner live in different modules, and a cached copy is how a
 * toggle that says "On" stops taking effect until a reload.
 */
export function getTrainingPrefs() {
    try {
        if (typeof localStorage === 'undefined' || !localStorage) {
            return { ...TRAINING_PREFS_DEFAULTS };
        }
        const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        return normalizeTrainingPrefs(raw);
    } catch {
        return { ...TRAINING_PREFS_DEFAULTS };
    }
}

/** Merge a patch into the stored preferences. Never throws. */
export function setTrainingPrefs(patch) {
    const current = getTrainingPrefs();
    const next = normalizeTrainingPrefs({
        ...current,
        ...(patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {})
    });
    try {
        if (typeof localStorage !== 'undefined' && localStorage) {
            localStorage.setItem(PREFS_KEY, JSON.stringify(next));
        }
    } catch { /* full or blocked storage: keep the in-memory answer */ }
    return next;
}
