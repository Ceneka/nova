/**
 * The training history.
 *
 * `nova_stats` has always been two lifetime counters and nothing else, so there
 * was no history to look at and no way to undo a bad number. This module adds a
 * log of *sessions*.
 *
 * A session is one robot connection: from the moment the handshake completes to
 * the moment the link drops. Every drill started during that sitting is folded
 * into the same entry, so the history reads as "Tuesday evening, 14 drills"
 * rather than 14 near-identical rows.
 *
 * Two storage keys:
 *   nova_sessions       finished sessions, oldest first
 *   nova_active_session the one in progress, written as it happens
 *
 * The in-progress session is persisted rather than held in memory so a reload,
 * a crash or a phone locking mid-session does not silently lose the training
 * that actually happened. Anything left open when the app next starts is sealed
 * on load.
 *
 * Nothing here throws. Stats are the least important data the app holds, so a
 * full or hostile localStorage costs you the history and nothing else - it must
 * never break a drill run.
 */

const SESSIONS_KEY = 'nova_sessions';
const ACTIVE_KEY = 'nova_active_session';

/**
 * How many sessions to keep. A session with ~10 drills is roughly 200 bytes of
 * JSON, so the cap is around 100 KB - a rounding error against the ~5 MB
 * localStorage budget, which has to stay free for drills and presets.
 */
export const MAX_SESSIONS = 500;

let sessions = [];
let active = null;

/**
 * Session ids only have to be unique, but they are derived from the clock for
 * readability. Date.now() alone is not unique: disconnecting and reconnecting
 * inside the same millisecond produces two sessions with the same id, and
 * deleting either one then deletes both. Nudging the id forward keeps it
 * readable, ordered, and unique.
 */
let lastId = 0;

function nextId(now) {
    lastId = Math.max(now, lastId + 1);
    return lastId;
}

// --- storage plumbing ---

function readJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        // Junk in the key, or JSON the app cannot parse. Either way the
        // history is not worth failing startup over.
        return fallback;
    }
}

/**
 * localStorage is user-writable and survives across app versions, so every
 * entry is treated as hostile input: a half-written or hand-edited record is
 * dropped, never trusted.
 */
function normalize(s) {
    if (!s || typeof s !== 'object' || !Number.isFinite(s.startedAt)) return null;
    const byDrill = (s.byDrill && typeof s.byDrill === 'object' && !Array.isArray(s.byDrill)) ? s.byDrill : {};
    const out = {
        id: Number.isFinite(s.id) ? s.id : s.startedAt,
        startedAt: s.startedAt,
        // null means "still open". Left null on a finished session by an older
        // build, it is repaired when the session is sealed.
        endedAt: Number.isFinite(s.endedAt) ? s.endedAt : null,
        lastActivity: Number.isFinite(s.lastActivity) ? s.lastActivity : s.startedAt,
        drills: Math.max(0, Number(s.drills) || 0),
        balls: Math.max(0, Number(s.balls) || 0),
        byDrill
    };
    // Training time and goal state arrived after older sessions were stored.
    // Their absence means UNKNOWN, not zero: a session that predates the clock
    // must not render as "0 min". Only a real finite number is kept; a
    // negative one clamps to zero, anything else is omitted.
    if (typeof s.activeMs === 'number' && Number.isFinite(s.activeMs)) {
        out.activeMs = Math.max(0, s.activeMs);
    }
    if (typeof s.goalReachedMin === 'number' && Number.isFinite(s.goalReachedMin) && s.goalReachedMin > 0) {
        out.goalReachedMin = s.goalReachedMin;
    }
    return out;
}

function persistSessions() {
    try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
        return true;
    } catch (e) {
        // Most likely QuotaExceededError. Give up the oldest sessions until it
        // fits rather than dropping the history entirely.
        while (sessions.length > 1) {
            sessions.shift();
            try {
                localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
                return true;
            } catch { /* still too big: keep shedding */ }
        }
        return false;
    }
}

function persistActive() {
    if (!active) {
        try { localStorage.removeItem(ACTIVE_KEY); } catch { /* nothing to do */ }
        return;
    }
    try {
        localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
    } catch {
        // The open session is the only thing in the key; if it will not fit,
        // drop it and carry on. The next drill start recreates it.
        active = null;
        try { localStorage.removeItem(ACTIVE_KEY); } catch { /* nothing to do */ }
    }
}

function trim() {
    if (sessions.length > MAX_SESSIONS) {
        sessions = sessions.slice(sessions.length - MAX_SESSIONS);
    }
}

/** Load the history, and seal anything a previous page left open. */
export function initStats() {
    const raw = readJSON(SESSIONS_KEY, []);
    sessions = (Array.isArray(raw) ? raw : []).map(normalize).filter(Boolean);
    sessions.sort((a, b) => a.startedAt - b.startedAt);
    // Resume the id sequence above anything already stored, so a new session
    // can never be handed an id a restored one is already using.
    for (const s of sessions) lastId = Math.max(lastId, s.id);

    active = normalize(readJSON(ACTIVE_KEY, null));
    if (active) sealActive();

    trim();
    persistSessions();
}

/** Move the in-progress session into the log, if there is one worth keeping. */
function sealActive() {
    if (!active) return;
    // Connecting and disconnecting without playing a drill is not a training
    // session: it has no drills, no balls and nothing to celebrate. Storing it
    // would put an empty row in the history and a 0/0/0:00 "session complete"
    // on screen, which reads as a bug rather than as a fact.
    if (active.drills <= 0) {
        active = null;
        persistActive();
        return;
    }
    const finished = {
        ...active,
        // A session still open when the app next runs never got a clean
        // disconnect. End it at the last thing it actually did, not at load
        // time - otherwise a tab left shut overnight reads as an all-nighter.
        endedAt: active.endedAt ?? active.lastActivity
    };
    sessions.push(finished);
    active = null;
    trim();
    persistSessions();
    persistActive();
}

// --- the session lifecycle ---

export function beginSession() {
    const now = Date.now();
    active = {
        id: nextId(now), startedAt: now, endedAt: null, lastActivity: now,
        drills: 0, balls: 0, byDrill: {},
        // A new session starts with a KNOWN zero training time. Older stored
        // sessions have no activeMs at all, which stays unknown.
        activeMs: 0, goalReachedMin: 0
    };
    persistActive();
}

export function endSession() {
    sealActive();
}

export function isSessionOpen() {
    return active !== null;
}

/**
 * One drill started. `drillKey` is the same key the drill list uses
 * ("push(b)"), which is what the per-drill ranking groups on.
 */
export function noteSessionDrill(drillKey) {
    if (!active || !drillKey) return;
    active.drills += 1;
    const key = String(drillKey);
    active.byDrill[key] = (active.byDrill[key] || 0) + 1;
    touch();
}

export function noteSessionBalls(count) {
    if (!active) return;
    const n = Number(count) || 0;
    if (n <= 0) return;
    active.balls += n;
    touch();
}

/**
 * Add real training time (only running stretches, from js/trainingClock.js) to
 * the open session. Non-finite and non-positive values are ignored. An older
 * open session without activeMs starts from zero rather than becoming NaN.
 */
export function noteSessionTime(ms) {
    if (!active) return false;
    const delta = Number(ms);
    if (!Number.isFinite(delta) || delta <= 0) return false;
    const base = typeof active.activeMs === 'number' && Number.isFinite(active.activeMs)
        ? Math.max(0, active.activeMs) : 0;
    active.activeMs = base + delta;
    touch();
    return true;
}

/**
 * Record the minute goal value whose crossing has been reported (or silently
 * marked reached). Persisted on the session so a reload, a pause or another
 * tick cannot fire the same goal twice.
 */
export function noteSessionGoal(minutes) {
    if (!active) return false;
    const n = Number(minutes);
    if (!Number.isFinite(n) || n <= 0) return false;
    active.goalReachedMin = n;
    persistActive();
    return true;
}

function touch() {
    active.lastActivity = Date.now();
    persistActive();
    if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function') {
        document.dispatchEvent(new CustomEvent('stats-updated'));
    }
}

// --- editing the history ---

export function deleteSession(id) {
    const before = sessions.length;
    sessions = sessions.filter(s => s.id !== id);
    if (sessions.length === before) return false;
    persistSessions();
    document.dispatchEvent(new CustomEvent('stats-updated'));
    return true;
}

export function clearSessions() {
    sessions = [];
    persistSessions();
    document.dispatchEvent(new CustomEvent('stats-updated'));
}

// --- selectors, all derived so the totals cannot disagree with the list ---

/** Finished sessions, oldest first. */
export function getSessions() {
    return sessions.slice();
}

export function getTotals() {
    let drills = 0, balls = 0, durationMs = 0;
    for (const s of sessions) {
        drills += s.drills;
        balls += s.balls;
        // A session that never ended cleanly is counted up to its last
        // activity, matching how its duration is displayed.
        const end = s.endedAt ?? s.lastActivity;
        if (end > s.startedAt) durationMs += end - s.startedAt;
    }
    const last = sessions.length ? sessions[sessions.length - 1] : null;
    return {
        sessions: sessions.length,
        drills,
        balls,
        durationMs,
        firstAt: sessions.length ? sessions[0].startedAt : null,
        // Same fallback as the duration: an older build could leave `endedAt`
        // null on a finished session, and "last trained" must not be null
        // while the list below it shows a date.
        lastAt: last ? (last.endedAt ?? last.lastActivity) : null
    };
}

/**
 * The session in progress, or null. Deliberately separate from getTotals():
 * the lifetime counters are what Settings and the reset copy talk about, and a
 * session that has not been sealed yet must not move them.
 */
export function getActiveSession() {
    if (!active) return null;
    return { ...active, byDrill: { ...active.byDrill } };
}

/**
 * Most-played drills across the whole history, derived by summing every
 * session. Deleting a session therefore updates the ranking with no second copy
 * of the data to keep in step.
 */
export function getDrillRanking(limit = 8) {
    const counts = new Map();
    for (const s of sessions) {
        for (const [key, n] of Object.entries(s.byDrill)) {
            counts.set(key, (counts.get(key) || 0) + (Number(n) || 0));
        }
    }
    return [...counts.entries()]
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
        .slice(0, limit);
}

/** Local midnight for a timestamp - the app reports times in local time. */
function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

/**
 * One bucket per day for the last `days` days, oldest first, ending today.
 * Days with no training are present with zeroes: gaps are information, and a
 * sparse chart hides the streak you were trying to notice.
 *
 * `now` is injectable so the DST behaviour is testable without moving the
 * system clock.
 */
export function getDailySeries(days = 14, now = Date.now()) {
    const buckets = [];
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) {
        // Calendar arithmetic on the LOCAL date, not `today - i * 86400000`.
        // A local day is 23 or 25 hours long across a DST change, so
        // subtracting fixed milliseconds from local midnight lands at 23:00
        // the day before (which skipped 14 March entirely in spring) or at
        // 01:00 (which dropped a session in the first hour of the oldest day
        // in autumn, costing a day of streak).
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        buckets.push({
            dayStart: d.getTime(), drills: 0, balls: 0, sessions: 0,
            activeMs: 0, activeMsKnown: 0
        });
    }
    const first = buckets.length ? buckets[0].dayStart : 0;
    for (const s of sessions) {
        // Compare on the local day, not raw ms, or every session lands in the
        // wrong bucket across a DST boundary.
        if (s.startedAt < first) continue;
        const b = buckets[dailyIndex(s.startedAt, first, buckets.length)];
        if (!b) continue;
        b.drills += s.drills;
        b.balls += s.balls;
        b.sessions += 1;
        if (typeof s.activeMs === 'number' && Number.isFinite(s.activeMs)) {
            b.activeMs += Math.max(0, s.activeMs);
            b.activeMsKnown += 1;
        }
    }
    return buckets;
}

function dailyIndex(ts, first, count) {
    // Buckets are consecutive local midnights; recomputing the offset from
    // start-of-day keeps this correct across a 23- or 25-hour DST day.
    const diff = startOfDay(ts) - first;
    if (diff < 0) return -1;
    const perDay = 86400000;
    const idx = Math.round(diff / perDay);
    return idx < count ? idx : -1;
}

/**
 * Sessions, drills and balls over the last `days` local days, ending today.
 * Derived from the same series the chart draws, so "this week" can never
 * disagree with the bars beside it.
 */
export function getWeekTotals(days = 7, now = Date.now()) {
    return getDailySeries(days, now).reduce((acc, d) => {
        acc.sessions += d.sessions;
        acc.drills += d.drills;
        acc.balls += d.balls;
        acc.activeMs += d.activeMs;
        acc.activeMsKnown += d.activeMsKnown;
        return acc;
    }, { sessions: 0, drills: 0, balls: 0, activeMs: 0, activeMsKnown: 0 });
}

/**
 * Consecutive training days, counting back from today.
 *
 * Built on getDailySeries() and its local-midnight buckets rather than on
 * `Date.now() - n * 86400000`, so a 23- or 25-hour DST day neither creates a
 * gap nor counts a day twice. Today without training does not break yesterday's
 * run - the streak is only lost once a full day has gone by - and the series is
 * as long as the history cap, because a streak cannot be longer than the log.
 */
export function getStreak(days = MAX_SESSIONS, now = Date.now()) {
    const series = getDailySeries(days, now);
    let i = series.length - 1;
    if (i >= 0 && series[i].sessions === 0) i -= 1;
    let streak = 0;
    while (i >= 0 && series[i].sessions > 0) {
        streak += 1;
        i -= 1;
    }
    return streak;
}
