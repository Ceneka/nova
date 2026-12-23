import {
    getSessions, getTotals, getDrillRanking, getDailySeries, getWeekTotals, getStreak,
    getActiveSession, deleteSession, clearSessions, MAX_SESSIONS
} from './stats.js';
import { userCustomDrills } from './state.js';
import { getAiDrills } from './aiStore.js';
import { showToast, formatDuration, trainingMinutes } from './utils.js';
import { t, getLang, drillDisplayName } from './i18n.js';
import { getTrainingPrefs } from './trainingPrefs.js';
import { getLiveTrainingMs } from './trainingClock.js';

/**
 * The statistics screen: a full screen above Settings, mirroring how Settings
 * itself sits above the drill list. Per AGENTS.md this is reached deliberately
 * rather than mid-session, which is why it hangs off a Settings row instead of
 * the hamburger menu.
 *
 * Everything here is derived from the stored session log on every render, so
 * deleting an entry immediately and visibly changes the totals, the chart and
 * the drill ranking - there is no second copy of the numbers to fall out of
 * step with the list.
 */

const CHART_DAYS = 14;
const LIST_LIMIT = 50; // the log holds 500; showing every row is not a screen

const ICON_TRASH = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="3 6 5 6 21 6"></polyline>
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
    <path d="M10 11v6M14 11v6"></path>
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
</svg>`;

const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

let open = false;

/**
 * Where the screen was opened from: 'settings' (the Settings row) or 'drills'
 * (the running totals in the footer). It changes nothing about what closing
 * does - closing uncovers whatever is underneath either way - but the back
 * button has to *name* what is underneath, and those are not the same screen.
 */
let origin = 'settings';

export function isStatsOpen() {
    return open;
}

/**
 * Point the back button at whatever is actually underneath this screen.
 *
 * Both the text and the data-i18n attributes are set, not just the text:
 * applyI18n() re-walks `data-i18n` / `data-i18n-attr` on every language
 * change, so an attribute left pointing at the other key would put "Settings"
 * back the moment somebody switched to Spanish.
 */
function applyBackLabel() {
    const back = document.querySelector('#stats-view .settings-back');
    if (!back) return;
    const toDrills = origin === 'drills';
    const labelKey = toDrills ? 'menu.drill' : 'menu.settings';
    const ariaKey = toDrills ? 'a11y.backToDrills' : 'a11y.backToSettings';
    const label = back.querySelector('span');
    if (label) {
        label.setAttribute('data-i18n', labelKey);
        label.textContent = t(labelKey);
    }
    back.setAttribute('data-i18n-attr', `aria-label:${ariaKey}`);
    back.setAttribute('aria-label', t(ariaKey));
}

export function openStatsView(from = 'settings') {
    open = true;
    origin = from;
    renderStats();
    const view = document.getElementById('stats-view');
    view?.removeAttribute('hidden');
    // Whatever opened it stays underneath, as the preset sheet stays over
    // Settings. From the footer that is the drill list.
    view?.classList.add('active');
    view?.scrollTo(0, 0);
    applyBackLabel();
}

export function closeStatsView() {
    if (!open) return;
    open = false;
    const view = document.getElementById('stats-view');
    view?.classList.remove('active');
    // Symmetric with openStatsView(): without putting `hidden` back the view
    // falls back to display:block and keeps covering the screen beneath it.
    view?.setAttribute('hidden', '');
}

const DAY_MS = 86400000;

/**
 * "Today 18:40" / "Tue 3 Sep", in the app's own language.
 *
 * The app language, not the browser's: the statistics screen is read in
 * Spanish by an Argentine player even when the phone is set to English, and a
 * date in the wrong language on a screen full of Spanish is the kind of bug
 * that looks like a broken translation.
 */
function formatWhen(ts) {
    const d = new Date(ts);
    const lang = getLang();
    const time = d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    if (ts >= startOfToday) return t('stats.today', { time });
    if (ts >= startOfToday - DAY_MS) return t('stats.yesterday', { time });
    return `${d.toLocaleDateString(lang, { day: 'numeric', month: 'short' })} ${time}`;
}

function renderFacts(totals) {
    const week = getWeekTotals(7);
    const streak = getStreak();
    const lang = getLang();
    const rows = [];
    if (totals.lastAt) rows.push(t('stats.lastTrained', { when: formatWhen(totals.lastAt) }));
    rows.push(t('stats.thisWeek', {
        n: week.sessions,
        balls: Number(week.balls).toLocaleString(lang)
    }));
    // Training time is a separate measure from connected duration, and an old
    // week whose sessions never recorded activeMs is unknown - not "0 min".
    if (week.activeMsKnown > 0) {
        rows.push(t('stats.trainingThisWeek', {
            time: t('unit.minutes', { n: trainingMinutes(week.activeMs) })
        }));
    }
    // A zero streak is not news, and a row that says "0 days" every Monday
    // morning is a row a player stops reading.
    if (streak > 0) rows.push(t('stats.streak', { n: streak }));
    return `<div class="stats-facts">${rows.map(row => `<div class="stats-fact">${esc(row)}</div>`).join('')}</div>`;
}

/**
 * The live "Training now" card. Its time and goal progress are separate nodes
 * so the training clock's tick can update them in place without rebuilding the
 * whole statistics screen (and losing the scroll position) once a second.
 */
function renderLiveCard(live) {
    const goal = getTrainingPrefs().goalMin;
    const ms = getLiveTrainingMs();
    const time = t('unit.minutes', { n: trainingMinutes(ms) });
    const goalLine = goal > 0
        ? `<div class="stats-live-goal" id="stats-live-goal">${esc(t('stats.goalProgress', {
            done: trainingMinutes(ms), goal
        }))}</div>`
        : '';
    return `<div class="stats-live" id="stats-live-card">
        <div class="stats-live-row">
            <span class="stats-live-text">${esc(t('stats.live', {
                n: live.drills,
                balls: Number(live.balls).toLocaleString(getLang())
            }))}</span>
            <span class="stats-live-time" id="stats-live-time">${esc(time)}</span>
        </div>
        ${goalLine}
    </div>`;
}

/** The in-place update for one live tick (never a full render). */
function updateLiveCard(ms) {
    const timeNode = document.getElementById('stats-live-time');
    if (timeNode) timeNode.textContent = t('unit.minutes', { n: trainingMinutes(ms) });
    const goal = getTrainingPrefs().goalMin;
    const card = document.getElementById('stats-live-card');
    if (!card) return;
    let goalNode = document.getElementById('stats-live-goal');
    if (goal > 0) {
        if (!goalNode) {
            goalNode = document.createElement('div');
            goalNode.className = 'stats-live-goal';
            goalNode.id = 'stats-live-goal';
            card.appendChild(goalNode);
        }
        goalNode.textContent = t('stats.goalProgress', {
            done: trainingMinutes(ms), goal
        });
    } else if (goalNode) {
        goalNode.remove();
    }
}

function renderChart(series) {
    const lang = getLang();
    const max = Math.max(1, ...series.map(d => d.drills));
    const fmtDate = (ts) => new Date(ts).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
    const bars = series.map((d, i) => {
        const isToday = i === series.length - 1;
        // A day with no training still gets a stub, so a gap in the record
        // reads as a gap rather than as a rendering failure.
        const h = d.drills > 0 ? Math.max(8, Math.round((d.drills / max) * 78)) : 2;
        const date = fmtDate(d.dayStart);
        const label = t('stats.chartLabel', { date, n: d.drills });
        // The count used to live in a `title`, which a thumb cannot hover. It
        // is drawn on the bar now: 14 days of shape with no magnitude is a
        // chart you can only read on a desktop.
        const value = d.drills
            ? `<span class="chart-value" style="bottom:calc(${h}% + 2px)">${esc(Number(d.drills).toLocaleString(lang))}</span>`
            : '';
        return `<div class="chart-col${isToday ? ' today' : ''}" title="${esc(label)}"
                     aria-label="${esc(label)}"${isToday ? ' aria-current="date"' : ''}>
                    ${value}
                    <div class="chart-bar${d.drills ? '' : ' empty'}" style="height:${h}%"></div>
                </div>`;
    }).join('');
    // The day numbers, every other one so they do not collide on a phone. Today
    // is always labelled and accented; the word "today" lives in the range line
    // below, because a 16px-wide column cannot hold a word without clipping.
    const labels = series.map((d, i) => {
        const isToday = i === series.length - 1;
        const show = isToday || i % 2 === 0;
        const day = new Date(d.dayStart).getDate();
        return `<span class="chart-label${isToday ? ' today' : ''}">${show ? day : ''}</span>`;
    }).join('');
    // The axis says the months too: fourteen bare day numbers from "10" to "23"
    // do not say whether that is this month or the turn of one.
    const range = `${t('stats.chartRange', {
        from: fmtDate(series[0].dayStart),
        to: fmtDate(series[series.length - 1].dayStart)
    })} · ${t('stats.todayShort')}`;

    return `<div class="chart">${bars}</div>
            <div class="chart-labels">${labels}</div>
            <div class="chart-range">${esc(range)}</div>`;
}

/**
 * A stored drill key as the player knows it.
 *
 * The keys in `nova_sessions` are the join key for the ranking and must never
 * be renamed or translated - a custom key is `cust_...` and an AI one
 * `ai_...`, neither of which is a name. Resolve them against the lists that own
 * them; a drill that has since been deleted falls back to the key, which is
 * what this screen used to show for every custom drill.
 */
export function drillNameFor(key) {
    if (!key) return '';
    const raw = String(key);
    if (raw.startsWith('cust_')) {
        for (const list of Object.values(userCustomDrills)) {
            const found = Array.isArray(list) ? list.find(d => d && d.key === raw) : null;
            if (found && found.name) return String(found.name);
        }
        return raw;
    }
    if (raw.startsWith('ai_')) {
        const found = getAiDrills().find(d => d && d.key === raw);
        return found && found.name ? String(found.name) : raw;
    }
    return drillDisplayName(raw);
}

function renderRanking(ranking) {
    if (!ranking.length) return '';
    const max = Math.max(...ranking.map(r => r.count));
    const rows = ranking.map((r, i) => `
        <div class="rank-row">
            <span class="rank-pos">${i + 1}</span>
            <span class="rank-name" title="${esc(r.key)}">${esc(drillNameFor(r.key))}</span>
            <span class="rank-bar"><span style="width:${Math.max(6, Math.round((r.count / max) * 100))}%"></span></span>
            <span class="rank-count">${Number(r.count).toLocaleString(getLang())}</span>
        </div>`).join('');
    return `<section class="stats-section">
                <div class="settings-section-title">${t('stats.mostPlayed')}</div>
                <div class="rank-list">${rows}</div>
            </section>`;
}

function renderSessions(sessions) {
    if (!sessions.length) {
        return `<div class="stats-empty">
                    ${t('stats.emptySessions')}
                </div>`;
    }
    // Newest first, capped: the log can hold 500 entries and a list of 500
    // rows is a scroll trap rather than a history.
    const rows = sessions.slice().reverse().slice(0, LIST_LIMIT).map(s => {
        const end = s.endedAt ?? s.lastActivity;
        const dur = end > s.startedAt ? end - s.startedAt : 0;
        const hasTraining = typeof s.activeMs === 'number' && Number.isFinite(s.activeMs);
        const training = hasTraining
            ? `<span class="dot">&middot;</span>
               <span>${esc(t('stats.trainingTime', {
                   time: t('unit.minutes', { n: trainingMinutes(s.activeMs) })
               }))}</span>`
            : '';
        return `<div class="session-row" data-session="${s.id}">
                    <div class="session-main">
                        <div class="session-when">${esc(formatWhen(s.startedAt))}</div>
                        <div class="session-meta">
                            <span>${t('unit.countDrills', { n: s.drills })}</span>
                            <span class="dot">&middot;</span>
                            <span>${t('unit.countBalls', { n: s.balls })}</span>
                            <span class="dot">&middot;</span>
                            <span>${esc(t('stats.connectedTime', { time: formatDuration(dur) }))}</span>
                            ${training}
                        </div>
                    </div>
                    <button class="session-del" data-del="${s.id}"
                            aria-label="${esc(t('a11y.deleteSessionFrom', { when: formatWhen(s.startedAt) }))}"
                            title="${t('a11y.deleteSessionTitle')}">${ICON_TRASH}</button>
                </div>`;
    }).join('');
    return rows;
}

export function renderStats() {
    const body = document.getElementById('stats-body');
    if (!body) return;

    const sessions = getSessions();
    const totals = getTotals();
    // Read the live session BEFORE the empty branch: a first-time user who is
    // connected and training has zero finished sessions, and telling them there
    // is no training while the robot is throwing balls is the one answer this
    // screen must never give.
    const live = getActiveSession();
    const liveHtml = live ? renderLiveCard(live) : '';

    if (!totals.sessions) {
        body.innerHTML = `${liveHtml}
            <div class="stats-empty">
                ${t(live ? 'stats.emptyLive' : 'stats.empty')}
            </div>`;
        return;
    }

    const series = getDailySeries(CHART_DAYS);
    const lang = getLang();
    const tiles = [
        { label: t('unit.sessions'), value: Number(totals.sessions).toLocaleString(lang) },
        { label: t('unit.drills'), value: Number(totals.drills).toLocaleString(lang) },
        { label: t('unit.balls'), value: Number(totals.balls).toLocaleString(lang) },
        { label: t('unit.connected'), value: formatDuration(totals.durationMs) }
    // The callback parameter must not be called `t`: that is the translation
    // function imported above, and shadowing it here would break the moment
    // anyone added a t() call inside this map.
    ].map(tile => `<div class="stat-tile">
                    <div class="stat-value">${tile.value}</div>
                    <div class="stat-label">${tile.label}</div>
                </div>`).join('');
    // The list holds 500 and shows 50; saying only "keeping 500" over a list
    // that stops at 50 reads as 450 missing rows.
    const footNote = sessions.length > LIST_LIMIT
        ? `${t('stats.showingLast', { n: LIST_LIMIT })} ${t('stats.keepingLast', { n: MAX_SESSIONS })}`
        : t('stats.keepingLast', { n: MAX_SESSIONS });

    body.innerHTML = `
        ${liveHtml}

        ${renderFacts(totals)}

        <div class="stat-tiles">${tiles}</div>

        <section class="stats-section">
            <div class="settings-section-title">${t('stats.lastDays', { n: CHART_DAYS })}</div>
            ${renderChart(series)}
        </section>

        ${renderRanking(getDrillRanking())}

        <section class="stats-section">
            <div class="settings-section-title">${t('unit.sessions')}</div>
            <div class="session-list">${renderSessions(sessions)}</div>
            <button class="stats-clear" onclick="window.deleteAllSessions()">${t('stats.deleteAll')}</button>
            <div class="stats-foot-note">${esc(footNote)}</div>
        </section>`;
}

// --- handlers ---

export function deleteStatsSession(id) {
    const sid = Number(id);
    // One session is a whole sitting of training, not a row in a list. The
    // delete-all button has always asked; deleting exactly one used to be a
    // single unguarded tap on a trash icon.
    if (!confirm(t('confirm.deleteSession'))) return;
    if (deleteSession(sid)) {
        showToast(t('toast.sessionDeleted'));
    } else {
        showToast(t('toast.sessionNotFound'));
    }
    renderStats();
}

export function deleteAllSessions() {
    if (!confirm(t('confirm.deleteAllSessions'))) return;
    clearSessions();
    showToast(t('toast.historyDeleted'));
    renderStats();
}

export function openStatsFromSettings() {
    // Settings is deliberately left open underneath, exactly as the preset
    // sheet is opened over it.
    openStatsView('settings');
}

/** From the running totals in the footer. Settings was never opened. */
export function openStatsFromDrills() {
    openStatsView('drills');
}

// Escape is handled in one place, in settingsUi.js: it owns the stack of
// full screens and closes the topmost one. A listener here would run *before*
// Settings' own, because Settings imports this module and a module's
// dependencies are evaluated first - so by the time Settings checked whether
// Statistics was open, this handler would already have closed it and Settings
// would close too. One Escape, one screen closed.

// The log grows while the screen is open (a session is live), so redraw on
// every change. settingsUi.js listens for the same event and is a no-op here.
document.addEventListener('stats-updated', () => { if (open) renderStats(); });

// One live tick repaints only the two numbers on the live card. Rebuilding the
// whole screen once a second would reset the scroll position under the reader.
document.addEventListener('training-time-tick', (e) => {
    if (!open) return;
    const ms = e && e.detail && e.detail.activeMs;
    if (typeof ms === 'number' && Number.isFinite(ms)) updateLiveCard(ms);
});

// Switching language redraws this screen and re-points the back button, whose
// label depends on where it was opened from. Every other full screen listens
// for this; this one did not, so a stats screen left open across a switch kept
// showing the previous language.
document.addEventListener('locale-changed', () => {
    if (!open) return;
    renderStats();
    applyBackLabel();
});

// One delegated handler for every delete button, so re-rendering the list does
// not mean re-binding one listener per row.
document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-del]');
    if (!btn) return;
    deleteStatsSession(btn.dataset.del);
});

window.openStatsView = openStatsView;
window.closeStatsView = closeStatsView;
window.openStatsFromSettings = openStatsFromSettings;
window.openStatsFromDrills = openStatsFromDrills;
window.deleteStatsSession = deleteStatsSession;
window.deleteAllSessions = deleteAllSessions;
window.renderStats = renderStats;
