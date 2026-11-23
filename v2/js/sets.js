/**
 * Series with rest ("series con descanso").
 *
 * A solo player does not need 150 balls in a stream; they need 3 x 10 rounds
 * with 45 seconds to breathe, or 3 x 40 s on / 20 s off. The robot has no idea
 * what a set is, so this is entirely the app's: a run is a list of segments -
 * work, rest, work, ... - and the runner walks it. The rest is the app
 * *waiting*, on a packet boundary, and sending nothing (see `runner.js`).
 *
 * ## Why this is a separate, dependency-free module
 *
 * `runner.js` touches `document` at module scope, so the schedule cannot be
 * unit-tested there. Everything here is pure arithmetic on numbers, which is
 * also what makes the two rules that matter testable without a robot:
 *
 *   - the LAST set has no rest after it (resting after the final ball is not
 *     rest, it is a drill that will not end), and
 *   - a single set is exactly one work segment, with no rest segment to walk
 *     into by accident.
 *
 * The clamps live here and `state.js` calls them too, so the field, the stored
 * setup, the collapsed summary and the runner cannot disagree about what
 * "sets = 99" means.
 */

export const SETS_MIN = 1;
export const SETS_MAX = 10;
export const REST_MIN = 5;
export const REST_MAX = 300;
export const DEFAULT_SETS = 1;
export const DEFAULT_REST = 30;

/**
 * `Number(null)` is 0 and `Number(true)` is 1, and both used to read as a
 * deliberate choice. Only a number or a numeric string is an answer.
 */
function finiteOr(value, fallback) {
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

/** A whole number of sets, 1..10. Junk, blanks, booleans and arrays are 1. */
export function normalizeSets(value) {
    return Math.min(SETS_MAX, Math.max(SETS_MIN, Math.round(finiteOr(value, DEFAULT_SETS))));
}

/** Whole seconds of rest, 5..300. Rest is only offered between sets. */
export function normalizeRest(value) {
    return Math.min(REST_MAX, Math.max(REST_MIN, Math.round(finiteOr(value, DEFAULT_REST))));
}

/**
 * The ordered segments one run plays.
 *
 * `[{kind:'work', set:1}, {kind:'rest', seconds, nextSet:2}, {kind:'work', set:2}]`
 *
 * The runner keeps an index into this list rather than a counter plus an "is
 * this the last set?" test, because the plan is where "no rest after the last
 * set" is decided - once, and testably.
 *
 * @param {{sets?: number, rest?: number}} [options]
 * @returns {Array<{kind: 'work', set: number}|{kind: 'rest', seconds: number, nextSet: number}>}
 */
export function buildSchedule({ sets = DEFAULT_SETS, rest = DEFAULT_REST } = {}) {
    const count = normalizeSets(sets);
    const seconds = normalizeRest(rest);
    const segments = [];
    for (let i = 1; i <= count; i++) {
        segments.push({ kind: 'work', set: i });
        if (i < count) segments.push({ kind: 'rest', seconds, nextSet: i + 1 });
    }
    return segments;
}

/**
 * The rest clock: plain seconds below a minute, mm:ss from a minute up.
 *
 * "45" is one glance from two metres; "0:45" spends a character on a zero and
 * reads like a work clock. From 60 s the mm:ss form is shorter than "300", so
 * the two forms do not disagree with each other - they are both the shortest
 * honest one.
 */
export function formatRest(seconds) {
    const total = Math.max(0, Math.floor(finiteOr(seconds, 0)));
    if (total < 60) return String(total);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
