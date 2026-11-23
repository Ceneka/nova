/**
 * The drill's ears: short synthesised cues for a phone that is two metres away.
 *
 * Your eyes are on the ball and the phone is face-down on a chair. Sound is the
 * only channel that does not make you stop playing, which is why the countdown
 * ticks, the go is higher, and the end is a two-tone you can recognise without
 * looking.
 *
 * ## No files, no build, no network
 *
 * Every cue is a Web Audio oscillator with a gain envelope, so there is nothing
 * to download and nothing to keep in the precache. The envelope matters: a
 * bare `start()`/`stop()` on a sine clicks at both ends, and a click on a phone
 * speaker reads as a fault.
 *
 * ## The AudioContext is created on the play tap
 *
 * Browsers create it suspended until a user gesture, and the countdown beats
 * happen seconds later - too late to unlock it if the context is only built
 * then. `primeCues()` is called from `startSequence()`, which runs
 * synchronously inside the click, so the context is unlocked before the first
 * tick.
 *
 * ## It never throws
 *
 * A missing AudioContext, a refused vibrate, a broken localStorage value and a
 * suspended context are all normal. A cue is the least important thing the app
 * does, so every path here fails silently - the suite runs headless with no
 * audio at all and that has to be fine.
 *
 * ## It does not talk over the assistant
 *
 * A cue that lands on top of `speechSynthesis` is two sounds at once, and the
 * spoken sentence loses. While the assistant is speaking every cue is skipped;
 * voice is the more deliberate channel and it wins.
 *
 * ## Preferences are local
 *
 * `nova_training_prefs` is `{ sound, vibrate }` and nothing else. It is
 * deliberately NOT in `SYNC_KEYS`: it describes this phone (whether its ringer
 * is on, whether it has a motor), not the user, and a backup restored onto a
 * different device should not turn somebody's sound on.
 */

const PREFS_KEY = 'nova_training_prefs';

/** What a phone that has never been asked should do. */
export const CUE_DEFAULTS = { sound: true, vibrate: true };

/**
 * The stored preferences, with anything missing or malformed filled in.
 *
 * Read on every call rather than cached: the Settings toggles and the runner
 * live in different modules, and a cached copy is how a toggle that says "On"
 * stops making a noise until a reload.
 */
export function getTrainingPrefs() {
    try {
        if (typeof localStorage === 'undefined' || !localStorage) return { ...CUE_DEFAULTS };
        const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        if (!raw || typeof raw !== 'object') return { ...CUE_DEFAULTS };
        return {
            sound: raw.sound === undefined ? CUE_DEFAULTS.sound : !!raw.sound,
            vibrate: raw.vibrate === undefined ? CUE_DEFAULTS.vibrate : !!raw.vibrate
        };
    } catch {
        return { ...CUE_DEFAULTS };
    }
}

/** Merge a patch into the stored preferences. Never throws. */
export function setTrainingPrefs(patch) {
    const next = { ...getTrainingPrefs(), ...(patch && typeof patch === 'object' ? patch : {}) };
    try {
        if (typeof localStorage !== 'undefined' && localStorage) {
            localStorage.setItem(PREFS_KEY, JSON.stringify({
                sound: !!next.sound,
                vibrate: !!next.vibrate
            }));
        }
    } catch { /* full or blocked storage: keep the in-memory answer */ }
    return { sound: !!next.sound, vibrate: !!next.vibrate };
}

/** Whether this device can buzz at all (Android; iOS has no Vibration API). */
export function isVibrationSupported() {
    return typeof navigator !== 'undefined' && !!navigator && typeof navigator.vibrate === 'function';
}

// --- the audio context ------------------------------------------------------

/** The one shared context. One per beep leaks on Android. */
let ctx = null;

/**
 * Create or resume the shared AudioContext. Call from a user gesture.
 * @returns {boolean} whether audio is available at all
 */
export function primeCues() {
    try {
        if (typeof window === 'undefined') return false;
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return false;
        if (!ctx) ctx = new Ctor();
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            // Not awaited: a refused resume is not worth a rejection anybody sees.
            const resuming = ctx.resume();
            resuming?.catch?.(() => {});
        }
        return true;
    } catch {
        ctx = null;
        return false;
    }
}

/** True while the assistant is talking. A cue never lands on top of it. */
function assistantSpeaking() {
    try {
        return typeof window !== 'undefined'
            && 'speechSynthesis' in window
            && !!window.speechSynthesis?.speaking;
    } catch {
        return false;
    }
}

/** One enveloped sine. Silent when there is no context. */
function tone(freq, { at = 0, dur = 0.09, gain = 0.2, type = 'sine' } = {}) {
    try {
        if (!ctx) return;
        const start = (ctx.currentTime || 0) + at;
        const osc = ctx.createOscillator();
        const amp = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        // A ramp in and out, not a hard switch: a square edge on a phone
        // speaker is a click, and a click reads as a bug.
        amp.gain.setValueAtTime(0.0001, start);
        amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
        amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(amp);
        amp.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.03);
    } catch { /* a cue that cannot be played is not an error */ }
}

/** The optional buzz. Android only, and never an error elsewhere. */
function buzz(pattern) {
    try {
        if (!isVibrationSupported()) return;
        navigator.vibrate(pattern);
    } catch { /* refused without a gesture, or no motor */ }
}

/**
 * Whether a cue may play at all right now. The assistant wins the speaker.
 * Both channels are gated together: a silent buzz over speech is as confusing
 * as a beep, and this is the one place the two are decided.
 */
function cueAllowed() {
    if (assistantSpeaking()) return false;
    const prefs = getTrainingPrefs();
    return !!(prefs.sound || prefs.vibrate);
}

function play({ freq, second = 0, dur = 0.09, gain = 0.2, pattern = 25 }) {
    if (!cueAllowed()) return false;
    const prefs = getTrainingPrefs();
    if (prefs.sound) {
        tone(freq, { dur, gain });
        if (second) tone(second, { at: 0.16, dur, gain });
    }
    if (prefs.vibrate) buzz(pattern);
    return true;
}

// --- the cues ---------------------------------------------------------------

/** A countdown beat: 3, 2, 1. `n` is the seconds-left number, 3..1. */
export function countdownTick(n = 1) {
    // The first beat is a touch lower, so 3-2-1 is not three identical clicks.
    const base = 560 + Math.max(0, Math.min(3, Number(n) || 1)) * 20;
    return play({ freq: base, dur: 0.07, gain: 0.18, pattern: 25 });
}

/** The go: clearly higher than every tick before it. */
export function countdownGo() {
    return play({ freq: 1040, dur: 0.14, gain: 0.22, pattern: 70 });
}

/** Two rising tones, so a finished drill is recognisable through a wall. */
export function finishCue() {
    return play({ freq: 880, second: 1320, dur: 0.16, gain: 0.22, pattern: [70, 90, 70] });
}

/**
 * Rest start. A rest that begins silently is a rest nobody notices, and one
 * that ends silently is a rest you overrun. The rest countdown reuses
 * `countdownTick()` for its last three seconds and `countdownGo()` for the next
 * set; this is the sound that says the set is over and the clock has started.
 */
export function restStart() {
    return play({ freq: 620, second: 470, dur: 0.14, gain: 0.18, pattern: [40, 120, 40] });
}

/**
 * The rest's own end pair. Kept as the single "rest is over" sound for anything
 * that is not followed by a set; the runner starts the next set with
 * `countdownGo()`, which is the same cue a drill starts with.
 */
export function restEnd() {
    return play({ freq: 660, second: 990, dur: 0.12, gain: 0.2, pattern: [60, 60, 60] });
}
