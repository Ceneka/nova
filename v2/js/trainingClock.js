/**
 * The real training clock: time only counts while the run state is `running`.
 *
 * A session in the history has always measured "connected duration" - from the
 * handshake to the link drop - which includes standing around, counting down,
 * resting and the finished card sitting on screen. This module adds the other
 * number: milliseconds spent actually with the robot feeding.
 *
 * It listens to `run-state-changed` and banks the elapsed stretch:
 *   - when leaving `running` (pause, rest, finish, stop, lost), and
 *   - on `visibilitychange` to hidden and on `pagehide`, so a phone that kills
 *     the tab does not lose the stretch that has already happened.
 * A flush moves the anchor to "now" instead of closing it, so two flushes (or a
 * flush followed by a pause) never count the same milliseconds twice.
 *
 * Time is stored on the open session by `noteSessionTime()` in js/stats.js.
 * Nothing here counts while the state is countdown, paused, rest, finished,
 * lost or closed.
 *
 * The clock function is injectable so node tests need no real time and the
 * integration suite can stand on a crossing without waiting five minutes.
 */

import { getActiveSession, noteSessionTime, noteSessionGoal } from './stats.js';
import { getTrainingPrefs } from './trainingPrefs.js';
import { goalReached } from './cue.js';
import { showToast } from './utils.js';
import { t } from './i18n.js';

export const TICK_MS = 1000;

let nowFn = () => Date.now();
let state = 'closed';
let anchor = null;        // timestamp of the start of the current stretch (or last flush)
let lastSampleMs = null;  // live time at the previous goal check
let ticker = null;

/** Replace the clock. Pass null/undefined to go back to Date.now(). */
export function setTrainingClockNow(fn) {
    nowFn = typeof fn === 'function' ? fn : () => Date.now();
}

/** Test seam: forget every in-flight stretch without touching storage. */
export function resetTrainingClock() {
    stopTicker();
    state = 'closed';
    anchor = null;
    lastSampleMs = null;
}

function storedActiveMs() {
    const session = getActiveSession();
    if (!session) return 0;
    const ms = Number(session.activeMs);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function liveAt(now) {
    const session = getActiveSession();
    if (!session) return 0;
    const base = storedActiveMs();
    if (state !== 'running' || anchor === null) return base;
    return base + Math.max(0, now - anchor);
}

/** The live training time of the open session, including the current stretch. */
export function getLiveTrainingMs() {
    return liveAt(nowFn());
}

function startTicker() {
    if (ticker !== null || typeof setInterval !== 'function') return;
    ticker = setInterval(tickTrainingClock, TICK_MS);
    // Node tests must not hang on a live interval if an assertion throws.
    if (ticker && typeof ticker === 'object' && typeof ticker.unref === 'function') ticker.unref();
}

function stopTicker() {
    if (ticker === null || typeof clearInterval !== 'function') { ticker = null; return; }
    clearInterval(ticker);
    ticker = null;
}

function bankAt(now) {
    if (anchor === null) return 0;
    const delta = Math.max(0, now - anchor);
    anchor = now;
    if (delta > 0) noteSessionTime(delta);
    return delta;
}

/**
 * Check the goal against the live time. Returns true when a toast/cue fired.
 * `lastSampleMs` is what makes "crossed during a run" different from "was
 * already past when the goal was set/lowered": only a real crossing (or a goal
 * raised after an earlier fire) announces; an already-past goal is marked
 * reached silently so it never fires spuriously.
 */
function evaluateGoal(liveMs) {
    const prefs = getTrainingPrefs();
    const goal = prefs.goalMin;
    if (!goal) return false;
    const session = getActiveSession();
    if (!session) return false;

    const goalMs = goal * 60000;
    const handledRaw = Number(session.goalReachedMin);
    const handled = Number.isFinite(handledRaw) && handledRaw > 0 ? handledRaw : 0;
    if (liveMs < goalMs) return false;
    if (handled >= goal) return false;

    const crossed = lastSampleMs !== null && lastSampleMs < goalMs;
    const raisedAfterFire = handled > 0 && goal > handled;
    if (crossed || raisedAfterFire) {
        // Bank the current stretch before recording the goal, so a reload or
        // crash right after the toast still carries the time that reached it.
        if (state === 'running' && anchor !== null) bankAt(nowFn());
        noteSessionGoal(goal);
        goalReached();
        showToast(t('toast.goalReached', { n: goal }));
        return true;
    }

    // Lowered below time already trained, or met before it was checked. Mark
    // it reached silently; the next crossing at a new value can still fire.
    noteSessionGoal(goal);
    return false;
}

/** One live tick: check the goal and tell the statistics screen to repaint. */
export function tickTrainingClock() {
    if (state !== 'running' || anchor === null) return null;
    const now = nowFn();
    const live = liveAt(now);
    evaluateGoal(live);
    lastSampleMs = live;
    dispatchTick(live);
    return live;
}

function dispatchTick(ms) {
    if (typeof document === 'undefined' || typeof document.dispatchEvent !== 'function') return;
    try {
        document.dispatchEvent(new CustomEvent('training-time-tick', { detail: { activeMs: ms } }));
    } catch { /* a listener failing must never break the clock */ }
}

/** Start/stop counting when the runner changes state. */
export function handleTrainingRunState(next) {
    if (!next || typeof next !== 'string' || next === state) return;
    const prev = state;
    state = next;

    if (next === 'running') {
        const now = nowFn();
        anchor = now;
        lastSampleMs = liveAt(now);
        startTicker();
        return;
    }

    if (prev === 'running') {
        const now = nowFn();
        bankAt(now);
        const live = liveAt(now);
        evaluateGoal(live);
        lastSampleMs = null;
        anchor = null;
    }
    stopTicker();
}

/**
 * Bank the current stretch without ending it (hidden tab, pagehide). The anchor
 * moves to now, so a second flush counts only the new milliseconds.
 */
export function flushTrainingClock() {
    if (state !== 'running' || anchor === null) return 0;
    const now = nowFn();
    const delta = bankAt(now);
    const live = liveAt(now);
    evaluateGoal(live);
    lastSampleMs = live;
    if (delta > 0) dispatchTick(live);
    return delta;
}

/* ==========================================================================
   The browser wiring. Guarded so node tests can import the module without a
   `document`; the tests drive handleTrainingRunState/flush themselves.
   ========================================================================== */

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('run-state-changed', (e) => {
        handleTrainingRunState(e && e.detail && e.detail.state);
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' || document.hidden === true) {
            flushTrainingClock();
        }
    });

    // bluetooth.js fires this just before sealing a finished session, so a
    // running stretch is banked while the session still exists to receive it.
    document.addEventListener('session-ending', () => {
        flushTrainingClock();
    });

    document.addEventListener('training-prefs-updated', () => {
        const session = getActiveSession();
        if (!session) return;
        const now = nowFn();
        const live = liveAt(now);
        const goal = getTrainingPrefs().goalMin;
        const handledRaw = Number(session.goalReachedMin);
        const handled = Number.isFinite(handledRaw) && handledRaw > 0 ? handledRaw : 0;
        if (state === 'running') {
            // A goal set or lowered to a value the session has already passed
            // is marked reached silently. Do not call evaluateGoal here with
            // the previous tick's sample: lowering 50 -> 30 while trained 30
            // would look like a fresh crossing. Raising a goal that already
            // fired is left to the next tick's raisedAfterFire branch.
            if (goal && handled === 0 && live >= goal * 60000) noteSessionGoal(goal);
            lastSampleMs = live;
            dispatchTick(live);
            return;
        }
        // While not running, a goal set below time already trained is marked
        // reached silently; raising it after a fire waits for the next running
        // tick, where `raisedAfterFire` decides.
        if (!goal) return;
        if (handled === 0 && live >= goal * 60000) noteSessionGoal(goal);
    });
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => flushTrainingClock());
}
