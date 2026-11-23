import { currentDrills, runMode, appStats, setLastPlayed, resolveDrillLevel, userCustomDrills } from './state.js';
import { noteSessionDrill, noteSessionBalls } from './stats.js';
import { sendPacket, packBall, bleState } from './bluetooth.js';
import { log, showToast, clamp, toggleBodyScroll } from './utils.js';
import { t, drillDisplayName } from './i18n.js';
import { updateStatsUI, updateLastPlayedHighlight } from './ui.js';
import { B } from './ball.js';
import { getRobotPosition, DEFAULT_POSITION } from './robotPosition.js';
import { playbackBall, getPlaybackContext } from './playback.js';
import { holdScreenLock } from './screenLock.js';
import { primeCues, countdownTick, countdownGo, finishCue, restStart } from './cue.js';
import { buildSchedule, formatRest, normalizeRest, normalizeSets } from './sets.js';

/**
 * The run overlay is a small state machine, and the state is what the CSS
 * reads. It used to be three booleans (`isRunning`, `isPaused`, an `open`
 * class) that could disagree, so a paused drill and a running one were
 * distinguishable only by a 12px button caption.
 *
 *   countdown -> running <-> paused -> [rest -> running ...] -> finished
 *          \         \          \            \                   \
 *           `---------`----------`------------`-------------------`-> lost
 *   anything ---------------------------------------------------> closed
 *
 * `rest` is a state of its own and not a flavour of `running`: the robot is
 * not feeding, PAUSE has nothing to pause, and the only two things that make
 * sense are "skip it" and STOP.
 */
const RUN_STATES = ['countdown', 'running', 'paused', 'rest', 'finished', 'lost'];
let runState = 'closed';

let isRunning = false;
let isPaused = false;
let currentCount = 0;
let targetCount = 0;
let remainingTime = 0;
let ballsPlayed = 0;

// Timers
let pauseTimer = null;
let countdownTimer = null;
let runTimer = null;
let startTimeout = null; // the 800ms between "GO!" and the first packet
let finishTimer = null;  // lets "0:00" be painted before the finished state
let restTimer = null;    // the rest clock, between sets

/**
 * The run's schedule: work, rest, work, ... built once by `buildSchedule()`.
 *
 * `planIndex` points at the segment being played, so "what happens next" is
 * `plan[planIndex + 1]` rather than a set counter plus a separate
 * "is this the last set?" test. That is where the two rules live: a rest only
 * exists between sets, and a single set has no rest segment at all.
 */
let runPlan = [];
let planIndex = -1;
let currentSet = 1;
let totalSets = 1;
let restRemaining = 0;

/**
 * True when the `lost` card is a FINISHED run whose link just dropped, so it
 * keeps the ball total and the "N sets" line it was showing. See `loseRun()`.
 */
let lostKeptTotal = false;

let activeDrillParams = null;
let activeDrillRandom = false;

/**
 * What this run was started with, read ONCE at the start.
 *
 * It used to be read from the inputs on every iteration and from the global
 * `runMode`, which meant a run had no identity of its own: changing a star or
 * a count could not happen while the overlay covered the screen, but a REPEAT
 * after the overlay was closed would play whatever the inputs said *then*, not
 * what the user had just done. The snapshot is what makes REPEAT honest, and
 * it is deliberately not cleared by `stopRun()` - that is the call that has to
 * leave it intact.
 *
 * `steps` is a copy, so a later edit to the drill cannot mutate a rehearsal.
 */
let runSnapshot = null;

/**
 * The difficulty and robot square are read once per run, not per ball. Moving
 * the robot or tapping a star while a drill is playing should not change the
 * ball that is already in flight; the next run picks it up.
 */
let activeStars = 1;
/**
 * What the header shows as stars, which is not always `activeStars`.
 *
 * A factory drill plays a hand-tuned stored level, so `stars` is 1 for it by
 * contract (see resolveDrillLevel) - and the header then said "★" for a run the
 * user had started at ★★, which reads as the app quietly downgrading the drill.
 * A custom or AI drill is the opposite: its level IS the star modifier, so the
 * two agree. One of the two numbers is always the level the user picked: the
 * stored one that played, or the star modifier.
 */
let activeLevel = 1;
let activePosition = DEFAULT_POSITION;
/**
 * The stars, mirror, square and table trim, resolved together ONCE per run by
 * `js/playback.js`. Read here and not per ball for the same reason as the
 * stars: a ball already in flight must not change because a switch moved.
 */
let activePlayback = null;
let activeConfig = { mode: 'reps', reps: 10, time: 60, pause: 0, sets: 1, rest: 30 };

/**
 * The name the training history files this run under, and the key the "last
 * played" highlight matches on. They are set together by startSequence() and
 * read by beginDrillExecution(), which is not given a drill name and cannot
 * see one - it used to reference a parameter that was not in its scope, which
 * is a ReferenceError in a module, on every single drill start.
 *
 * `label` may be a name that is not in `currentDrills` at all: the assistant
 * builds a drill in memory, and playing it is still training, so it is still
 * counted. `key` is only set for a drill the list can point at.
 */
let activeDrillName = null;
let activeDrillKey = null;

/** The last unit word written under the number, so a language change can redo it. */
let currentUnit = null;

// UI Elements (Cached for performance)
const ui = {
    overlay: document.getElementById('run-overlay'),
    root: document.getElementById('run-ui'),
    display: document.getElementById('run-display'),
    label: document.getElementById('run-label'),
    unit: document.getElementById('run-unit'),
    note: document.getElementById('run-note'),
    drill: document.getElementById('run-drill'),
    meta: document.getElementById('run-meta'),
    live: document.getElementById('run-live'),
    progress: document.getElementById('run-progress'),
    btnPause: document.getElementById('btn-pause'),
    btnStartNow: document.getElementById('btn-start-now')
};

/** True while a sequence is playing or counting down. */
export function isDrillRunning() {
    return isRunning || !!activeDrillParams;
}

/** Whether the overlay is on screen, whatever state it is in. */
export function isRunOverlayOpen() {
    return !!ui.overlay && ui.overlay.classList.contains('open');
}

/** The state the overlay is showing: countdown|running|paused|finished|lost|closed. */
export function getRunState() {
    return runState;
}

// --- state and labels -------------------------------------------------------

function setRunState(next) {
    runState = next;
    // Every transition funnels through here, which makes this the one place the
    // rest of the app can learn that a run started, paused or ended without
    // importing the runner - `aiUi.js` disables its Play button on "is a drill
    // running", and had no way to hear that it stopped. Fired before the DOM
    // guard: a page without the overlay still has state to report.
    document.dispatchEvent(new CustomEvent('run-state-changed', { detail: { state: next } }));
    if (!ui.root) return;
    for (const state of RUN_STATES) ui.root.classList.toggle(`run-${state}`, state === next);
    if (ui.overlay) ui.overlay.classList.toggle('open', next !== 'closed');
}

function setDisplay(value, mode) {
    if (!ui.display) return;
    ui.display.textContent = value;
    // mm:ss is wider than a count and needs a smaller type size; the class is
    // the only thing that knows which one is on screen.
    ui.display.classList.toggle('is-time', mode === 'time');
}

function setUnit(key, n) {
    currentUnit = key ? { key, n } : null;
    paintUnit();
}

function paintUnit() {
    if (!ui.unit) return;
    ui.unit.textContent = currentUnit
        ? t(currentUnit.key, currentUnit.n === undefined ? {} : { n: currentUnit.n })
        : '';
}

/**
 * The buttons and the state line for whatever the overlay is doing.
 *
 * Kept in one place because three things call it: a transition, a language
 * change, and the delayed pass after `applyI18n()` has rewritten the static
 * `data-i18n` captions that this screen overrides while it is open.
 */
function applyStateLabels() {
    if (ui.btnPause) ui.btnPause.textContent = runState === 'paused' ? t('run.resume') : t('run.pause');
    if (ui.btnPause) ui.btnPause.classList.toggle('pulse-anim', runState === 'paused');

    let label = '';
    switch (runState) {
        case 'countdown': label = t('run.getReady'); break;
        case 'running': label = activeConfig.mode === 'time' ? t('run.time') : t('run.remaining'); break;
        case 'paused': label = t('run.paused'); break;
        case 'rest': label = t('run.rest'); break;
        case 'finished': label = t('run.done'); break;
        case 'lost': label = t('run.linkLost'); break;
        default: label = '';
    }
    if (ui.label) ui.label.textContent = label;
    paintUnit();
    paintRunNote();
}

/**
 * The sentence under the state line: what is coming next, or what just
 * happened.
 *
 * Derived from the state and the plan every time rather than written at each
 * transition, so a language change repaints it and a state it does not
 * describe is simply blank. `currentSet` is the set being played, so during a
 * rest it is the one that just ended and the rest is for the next one.
 */
function paintRunNote() {
    if (!ui.note) return;
    let text = '';
    // The "N sets" line belongs to a finished run, including one whose card
    // turned into `lost` after the last ball: the series really were played.
    const seriesDone = runState === 'finished' || (runState === 'lost' && lostKeptTotal);
    if (runState === 'rest' && totalSets > 1) {
        text = t('run.nextSet', { n: currentSet + 1, total: totalSets });
    } else if (seriesDone && totalSets > 1) {
        text = t('run.setsDone', { n: totalSets });
    }
    ui.note.textContent = text;
}

/** The small aria-live line. It speaks the cue the beep just made. */
function announce(key) {
    if (!ui.live) return;
    ui.live.textContent = key ? t(key) : '';
}

/**
 * The line above the ring: what is playing, how hard, and from where.
 *
 * The drill name is stored data and is not translated: a factory key is
 * composed through `drillDisplayName()`, a custom or AI name is whatever the
 * user or the model called it. It is written with `textContent`, never
 * `innerHTML` - an AI name is model output.
 */
function renderRunHead() {
    if (!ui.drill) return;
    const name = runDisplayName();
    ui.drill.textContent = name;
    ui.drill.title = name;
    if (ui.meta) {
        const bits = [];
        if (activeLevel > 0) bits.push('\u2605'.repeat(activeLevel));
        bits.push(t('label.positionShort', { n: activePosition }));
        // "Set 1/3" while a drill made of sets is playing. During a rest this
        // is the set that just finished, which is what the rest is for.
        if (totalSets > 1 && runState !== 'finished' && runState !== 'lost' && runState !== 'closed') {
            bits.push(t('run.setsLabel', { n: currentSet, total: totalSets }));
        }
        ui.meta.textContent = bits.join(' \u00b7 ');
    }
}

/** Best name available: a factory label, a custom drill's own name, or a draft's. */
function runDisplayName() {
    const key = activeDrillKey;
    const label = activeDrillName;
    if (key && key.startsWith('cust_')) {
        for (const category of Object.keys(userCustomDrills)) {
            const hit = (userCustomDrills[category] || []).find(d => d && d.key === key);
            if (hit && hit.name) return String(hit.name);
        }
    }
    // An AI drill (or a draft with no key) files under its own name.
    if (label && label !== key) return String(label);
    if (key) return drillDisplayName(key);
    return label ? String(label) : '';
}

/** Read the three setup inputs once, with defaults matching index.html. */
function readRunConfig() {
    const number = (id, fallback) => {
        const el = document.getElementById(id);
        if (!el) return fallback;
        const n = parseFloat(el.value);
        return Number.isFinite(n) ? n : fallback;
    };
    return {
        mode: runMode === 'time' ? 'time' : 'reps',
        reps: Math.max(1, Math.round(number('input-reps', 10))),
        time: Math.max(1, Math.round(number('input-time', 60))),
        pause: Math.max(0, number('input-pause', 0)),
        // Clamped through the same functions the setup panel and the stored
        // setup use, so the field, the summary, the stored value and the run
        // cannot each mean something different by "sets".
        sets: normalizeSets(number('input-sets', 1)),
        rest: normalizeRest(number('input-rest', 30))
    };
}

function cloneSteps(steps) {
    return (Array.isArray(steps) ? steps : []).map(step => step.map(ball => Array.isArray(ball) ? ball.slice() : ball));
}

/**
 * Play a sequence of steps that is not necessarily in `currentDrills` at all.
 *
 * The AI assistant composes a drill in memory and hands the steps straight
 * here, so this is the entry point it uses; `startDrillSequence` below is the
 * thin wrapper that looks a name up in the list and calls this. Everything
 * after the countdown - the packet builder, pause, stop, the counters - is
 * shared, so a draft behaves exactly like a saved drill.
 *
 * @param {Array<step>} steps        a drill level: an array of steps
 * @param {object}      [options]
 * @param {string|null} [options.label]  what to file this run under in the history
 * @param {string|null} [options.key]    a `currentDrills` key, for the last-played mark
 * @param {boolean}     [options.random] shuffle the step order every repetition
 * @param {number}      [options.stars]  1..3, applied to every ball (custom and AI drills)
 * @param {number}      [options.level]  what the header shows as stars; defaults
 *                                       to `stars`. A factory drill passes the
 *                                       stored level it played, because `stars`
 *                                       is always 1 for those.
 * @param {string}      [options.mode]   'reps' | 'time'; defaults to the setup
 * @param {number}      [options.reps]   defaults to the setup
 * @param {number}      [options.time]   defaults to the setup
 * @param {number}      [options.pause]  seconds between repetitions, defaults to the setup
 * @param {number}      [options.sets]   1..10 series; defaults to the setup
 * @param {number}      [options.rest]   seconds between sets; defaults to the setup
 */
export function startSequence(steps, {
    label = null, key = null, random = false, stars = 1, level = null,
    mode = null, reps = null, time = null, pause = null,
    sets = null, rest = null
} = {}) {
    // --- FILTER INACTIVE STEPS ---
    // Index 6 being undefined means "active", not "inactive" - see ball.js and
    // AGENTS.md. A step plays on the strength of its first ball, which is the
    // rule the drill list has always used.
    const executableSteps = (Array.isArray(steps) ? steps : []).filter(step => {
        if (!Array.isArray(step) || step.length === 0) return false;
        const isActive = step[0][B.ACTIVE];
        return isActive === undefined || isActive === 1;
    });

    if (executableSteps.length === 0) {
        showToast(t('toast.noActiveBallsToPlay'));
        document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
        return false;
    }

    const setup = readRunConfig();
    activeConfig = {
        mode: mode === 'time' || mode === 'reps' ? mode : setup.mode,
        reps: Number.isFinite(Number(reps)) && reps !== null ? Math.max(1, Math.round(Number(reps))) : setup.reps,
        time: Number.isFinite(Number(time)) && time !== null ? Math.max(1, Math.round(Number(time))) : setup.time,
        pause: Number.isFinite(Number(pause)) && pause !== null ? Math.max(0, Number(pause)) : setup.pause,
        sets: sets === null || sets === undefined ? setup.sets : normalizeSets(sets),
        rest: rest === null || rest === undefined ? setup.rest : normalizeRest(rest)
    };

    clearRunTimers();
    isRunning = false;
    isPaused = false;
    ballsPlayed = 0;
    currentCount = 0;
    targetCount = 0;
    remainingTime = 0;
    restRemaining = 0;
    lostKeptTotal = false;
    runPlan = buildSchedule({ sets: activeConfig.sets, rest: activeConfig.rest });
    planIndex = -1;
    currentSet = 1;
    totalSets = activeConfig.sets;

    activeDrillParams = executableSteps;
    activeDrillRandom = !!random;
    activeDrillName = label;
    activeDrillKey = key;
    activeStars = clamp(Math.round(Number(stars) || 1), 1, 3);
    activeLevel = clamp(Math.round(Number(level ?? activeStars) || 1), 1, 3);
    activePosition = getRobotPosition();
    // The whole playback context, so the run and the editor's Test cannot
    // disagree about stars, mirror, square or trim - see js/playback.js.
    activePlayback = getPlaybackContext({ stars: activeStars, position: activePosition });

    // The snapshot REPEAT replays. Taken here, not in beginDrillExecution(),
    // so a run stopped during the countdown can still be repeated.
    runSnapshot = {
        steps: cloneSteps(executableSteps),
        label, key,
        random: !!random,
        stars: activeStars,
        level: activeLevel,
        ...activeConfig
    };

    // --- NEW: SAVE LAST PLAYED STATE ---
    // Only a drill the list can point at gets the highlight. An in-memory draft
    // has no row to light up, and writing its name here would leave a key in
    // localStorage that resolves to nothing on the next load.
    if (key) {
        setLastPlayed(key);
        updateLastPlayedHighlight();
    }

    // --- LOCK SCROLL AND THE SCREEN ON START ---
    toggleBodyScroll(true);
    setRunState('countdown');
    // The play tap is a user gesture: this is the only moment an AudioContext
    // can be unlocked before the first beat, four seconds later.
    primeCues();
    // Until the overlay closes, however it closes. See js/screenLock.js.
    holdScreenLock('run', true);

    renderRunHead();
    setDisplay('4', 'reps');
    setUnit('');
    applyStateLabels();
    announce('cue.getReady');

    // The countdown ring, full on the first frame.
    //
    // It USED to be a transition started from the next animation frame, and it
    // never ran: the overlay was `display: none` one task earlier, and a
    // transition does not start on an element that was not rendered in the
    // before-change style. The ring jumped to empty and sat there for the whole
    // four seconds, then snapped full when the work clock began. It is a CSS
    // animation now (`.run-countdown .progress`, style.css), which starts with
    // the state rather than with a frame the browser may never paint.
    ui.progress.style.transition = 'none';
    ui.progress.style.strokeDashoffset = '0';

    let count = 4;
    countdownTimer = setInterval(() => {
        count--;
        if (count > 0) {
            setDisplay(String(count), 'reps');
            countdownTick(count);
        } else {
            clearInterval(countdownTimer);
            countdownTimer = null;
            setDisplay(t('run.go'), 'reps');
            countdownGo();
            startTimeout = setTimeout(beginDrillExecution, 800);
        }
    }, 1000);

    return true;
}

/** Look a named drill up in the list and play the current level. */
export function startDrillSequence(drillName) {
    const resolved = resolveDrillLevel(drillName);
    if (!resolved.steps) {
        log("Drill data not found: " + drillName);
        // The instruction to the player matters more than the key: a drill
        // whose balls are all switched off is a drill with nothing to play.
        showToast(t('toast.noActiveBallsToPlay'));
        document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
        return false;
    }

    return startSequence(resolved.steps, {
        label: drillName,
        key: drillName,
        random: !!currentDrills[drillName].random,
        // Factory levels are already hand-tuned, so stars is 1 for them. A
        // custom drill resolves to its level-1 balls with the selected level
        // as the star modifier.
        stars: resolved.stars,
        // ...and the header shows the level the user picked either way: the
        // stored factory level that played, or the star modifier. Whichever is
        // above 1 is the one that names the difficulty.
        level: resolved.stars > 1 ? resolved.stars : resolved.level
    });
}

/**
 * Replay the last run: same steps, stars and setup.
 *
 * This is the only "one tap to go again" the app has. It goes through
 * `startSequence()`, not `startDrillSequence()`, because an AI draft has no
 * key and would otherwise be unrepeatable. The snapshot survives `stopRun()`
 * on purpose - closing the overlay and repeating is the common case.
 *
 * `stars` and the series ARE the snapshot: they are properties of the
 * rehearsal. The robot square, the mirror and the table trim are not, and
 * deliberately so - they describe the table the phone is standing at now, and
 * a tap on a square changes the next run rather than the ball in flight (see
 * AGENTS.md, "Robot position"). REPEAT is a next run, so it re-reads them, and
 * the header's `Pos N` re-reads them too: the badge and the balls cannot
 * disagree.
 */
export function repeatRun() {
    if (!runSnapshot) return false;
    return startSequence(cloneSteps(runSnapshot.steps), {
        label: runSnapshot.label,
        key: runSnapshot.key,
        random: runSnapshot.random,
        stars: runSnapshot.stars,
        level: runSnapshot.level,
        mode: runSnapshot.mode,
        reps: runSnapshot.reps,
        time: runSnapshot.time,
        pause: runSnapshot.pause,
        sets: runSnapshot.sets,
        rest: runSnapshot.rest
    });
}

export function beginDrillExecution() {
    // --- FIX: Increment Drill Count ONCE per session, not per rep ---
    // ...and once per RUN, not per set: three series of the same drill are one
    // drill in the history, with every ball counted below.
    appStats.drills += 1;
    localStorage.setItem('nova_stats', JSON.stringify(appStats));
    // ...and record it in the training history. `activeDrillName` is the
    // module-level name startSequence() set: this function is not passed one
    // and, being a module, cannot see a parameter of its caller's scope.
    noteSessionDrill(activeDrillName);
    updateStatsUI();
    // ---------------------------------------------------------------

    enterSegment(0);
}

/**
 * Start whatever is at `index` in the run's schedule.
 *
 * The schedule alternates work and rest, so this is the only place that turns
 * a segment into a state. A rest segment is entered from `endWorkSet()`, and
 * the next work segment from the rest clock or a skip.
 */
function enterSegment(index) {
    const segment = runPlan[index];
    if (!segment) {
        finishRun();
        return;
    }
    planIndex = index;
    if (segment.kind === 'rest') beginRest(segment);
    else startWorkSet(segment.set);
}

/**
 * One set of work: `reps` rounds, or `time` seconds.
 *
 * The counters it resets are per set (`currentCount`, `remainingTime`,
 * `targetCount`); `ballsPlayed` is not, because the finished card says how
 * many balls the whole run sent.
 */
function startWorkSet(setNumber) {
    currentSet = setNumber;
    isRunning = true;
    isPaused = false;

    setRunState('running');
    applyStateLabels();
    renderRunHead();
    announce(setNumber === 1 ? 'cue.started' : 'cue.nextSet');

    ui.progress.style.transition = 'none';
    ui.progress.style.strokeDashoffset = '0';

    if (activeConfig.mode === 'time') {
        remainingTime = activeConfig.time;
        setDisplay(formatTime(remainingTime), 'time');
        setUnit('run.unitTime');

        requestAnimationFrame(() => {
             if (isRunning && !isPaused && runState === 'running') {
                 ui.progress.style.transition = `stroke-dashoffset ${remainingTime}s linear`;
                 ui.progress.style.strokeDashoffset = '565';
             }
        });

        runTimer = setInterval(() => {
            if (isPaused || runState !== 'running') return;
            remainingTime--;
            if (remainingTime < 0) remainingTime = 0;
            setDisplay(formatTime(remainingTime), 'time');
            if (remainingTime <= 0) {
                // Let "0:00" be painted before the state changes: it was
                // written but never seen when the overlay closed on the same
                // tick, which read as the clock jumping from 0:01 to gone.
                clearInterval(runTimer);
                runTimer = null;
                finishTimer = setTimeout(endWorkSet, 400);
            }
        }, 1000);
    } else {
        targetCount = activeConfig.reps;
        currentCount = 0;
        setDisplay(String(targetCount), 'reps');
        setUnit('run.unitSeries', targetCount);
        ui.progress.style.transition = 'stroke-dashoffset 0.5s ease';
    }

    runIteration();
}

/**
 * The set is over. Rest if the schedule says so, otherwise the run is done.
 *
 * A reps set ends on the robot's "done", so the robot owns the repetitions
 * inside one packet and a rest is the app simply *not sending the next one*:
 * that is why a rest can only fall on a packet boundary - "rest after 20 balls"
 * is really "rest after the rounds in `Count`". A time set ends on the clock,
 * which can land inside a packet, and is the one case where a stop packet is
 * sent - at the boundary, never during the rest itself.
 */
function endWorkSet() {
    if (runState !== 'running' && runState !== 'paused') return;

    clearInterval(runTimer); runTimer = null;
    clearTimeout(finishTimer); finishTimer = null;
    clearTimeout(pauseTimer); pauseTimer = null;

    const next = runPlan[planIndex + 1];
    if (!next) {
        finishRun();
        return;
    }

    // A reps set ends when the robot answers "done", so it is already quiet.
    // A time set ends on the clock, which can land in the middle of a packet;
    // stopping the robot here is the one packet a rest is allowed to follow,
    // and it is sent at the boundary - nothing at all is sent while the rest
    // itself runs.
    if (activeConfig.mode === 'time' && bleState.writeChar) {
        sendPacket([0x80,1,0,1]).catch(e => log('Set stop packet not sent: ' + e));
    }

    enterSegment(planIndex + 1);
}

/**
 * The rest between two sets: a countdown, no packets, and two ways out.
 *
 * `isRunning` is false here on purpose. Every path that would send a packet
 * (the next iteration, a pending `pauseTimer`, a robot's late "done") checks
 * it, so a rest cannot quietly keep feeding. PAUSE is not offered - there is
 * nothing to pause - and STOP ends the whole run, not just the rest, which is
 * the one mis-tap that would otherwise resume feeding after the player walked
 * away.
 */
function beginRest(segment) {
    isRunning = false;
    isPaused = false;
    clearInterval(runTimer); runTimer = null;
    clearTimeout(pauseTimer); pauseTimer = null;

    restRemaining = Math.max(1, Math.round(Number(segment.seconds) || 1));
    setRunState('rest');
    setUnit('');
    applyStateLabels();
    paintRest();
    announce('cue.rested');
    restStart();

    // The progress ring is the work clock, not the rest clock. A ring draining
    // over a rest is exactly what a drill finishing looks like, so it stays
    // where the last set left it.
    ui.progress.style.transition = 'none';
    ui.progress.style.strokeDashoffset = '565';

    restTimer = setInterval(() => {
        if (runState !== 'rest') return;
        restRemaining--;
        if (restRemaining > 0) {
            paintRest();
            // The last three seconds count down out loud, the same 3-2-1 the
            // start of a drill uses - a rest that ends silently is a rest you
            // overrun.
            if (restRemaining <= 3) countdownTick(restRemaining);
            return;
        }
        clearInterval(restTimer);
        restTimer = null;
        beginNextSet();
    }, 1000);
}

/** The rest clock: the number in the ring and nothing else changes. */
function paintRest() {
    setDisplay(formatRest(restRemaining), restRemaining >= 60 ? 'time' : 'reps');
    setUnit('');
}

/** Leave the rest and play the next set: `go`, then its first packet. */
function beginNextSet() {
    const next = runPlan[planIndex + 1];
    if (!next) {
        finishRun();
        return;
    }
    countdownGo();
    enterSegment(planIndex + 1);
}

async function runIteration() {
    if(!isRunning || isPaused) return;
    if (!activeDrillParams) return;

    if (activeConfig.mode === 'reps') {
        const remaining = Math.max(0, targetCount - currentCount);
        setDisplay(String(remaining), 'reps');
        setUnit('run.unitSeries', remaining);

        const fractionCompleted = currentCount / targetCount;
        ui.progress.style.strokeDashoffset = 565 * fractionCompleted;
        currentCount++;
    }

    let sequence = activeDrillParams; 
    if (activeDrillRandom) {
        sequence = [...activeDrillParams]; 
        for (let i = sequence.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
        }
    }

    const balls = [];
    sequence.forEach((stepOptions, i) => {
        const chosenOption = stepOptions[Math.floor(Math.random() * stepOptions.length)];
        // Difficulty, mirror, square, trim - in that order, through the one
        // funnel the editor's Test also uses. Every step returns a copy, so the
        // stored drill is never rewritten.
        let tempBall = playbackBall(chosenOption, activePlayback);

        const scatter = tempBall[10] || 0;
        if (scatter > 0) {
            const currentDrop = tempBall[3];
            const minDrop = currentDrop - scatter;
            const maxDrop = currentDrop + scatter;
            const span = maxDrop - minDrop;
            const steps = Math.floor(span / 0.5);
            
            if (steps > 0) {
                const randomStep = Math.floor(Math.random() * (steps + 1));
                let newDrop = minDrop + (randomStep * 0.5);
                newDrop = clamp(newDrop, -10, 10);
                tempBall[3] = newDrop;
                log(`Scatter Active: Base ${currentDrop} ±${scatter} -> ${newDrop}`);
            }
        }

        log(`TX Ball ${i+1}: ${tempBall.join(' ')}`);
        balls.push(packBall(...tempBall));
    });

    // --- FIX: Only increment BALLS here ---
    appStats.balls += balls.length;
    ballsPlayed += balls.length;
    localStorage.setItem('nova_stats', JSON.stringify(appStats));
    noteSessionBalls(balls.length); // ...and in the training history
    updateStatsUI();
    // --------------------------------------

    const packet = buildPacket(balls);
    // A dropped link rejects here. The `robot-link-lost` event is what turns
    // that into a terminal state; this await must not become an unhandled
    // rejection on the way there.
    try {
        await sendPacket(packet);
    } catch (e) {
        log('TX skipped: ' + e);
    }
}

// Callback from bluetooth.js when robot finishes
export function handleDone() {
    if(!isRunning) return;
    
    if (activeConfig.mode === 'reps' && currentCount >= targetCount) {
        // The set is over, not necessarily the run: `endWorkSet()` consults
        // the schedule and either rests or finishes.
        endWorkSet();
        return;
    }
    
    const pauseMs = Math.max(0, Number(activeConfig.pause) || 0) * 1000;

    if (!isPaused) {
         pauseTimer = setTimeout(() => { 
             if(isRunning && !isPaused) runIteration(); 
         }, pauseMs);
    }
}

export function togglePause() {
    if (runState !== 'running' && runState !== 'paused') return;

    if (isPaused) {
        isPaused = false;
        setRunState('running');
        applyStateLabels();
        announce('cue.resumed');

        if(activeConfig.mode === 'time') {
             ui.progress.style.transition = `stroke-dashoffset ${remainingTime}s linear`;
             ui.progress.style.strokeDashoffset = '565';
        }
        runIteration(); 
    } else {
        isPaused = true;
        setRunState('paused');
        applyStateLabels();
        announce('cue.paused');
        clearTimeout(pauseTimer);
        pauseTimer = null;
        
        const computedStyle = window.getComputedStyle(ui.progress);
        const currentOffset = computedStyle.getPropertyValue('stroke-dashoffset');
        ui.progress.style.transition = 'none';
        ui.progress.style.strokeDashoffset = currentOffset;
        
        if (bleState.writeChar) sendPacket([0x80,1,0,1]).catch(e => log('Pause packet not sent: ' + e));
    }
}

/**
 * The last ball is played: hold a finished card instead of vanishing.
 *
 * `activeDrillParams` is cleared here, not in stopRun(), because
 * `isDrillRunning()` has to be honest the moment the drill is over -
 * `aiUi.js` disables its Play button on it. The overlay stays open (and the
 * screen lock too) until the user repeats or closes it.
 */
function finishRun() {
    if (runState !== 'running' && runState !== 'paused' && runState !== 'rest') return;

    clearRunTimers();
    isRunning = false;
    isPaused = false;
    activeDrillParams = null;
    activeDrillRandom = false;
    activeDrillName = null;
    activeDrillKey = null;
    activeStars = 1;
    activeLevel = 1;

    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));

    setDisplay(String(ballsPlayed), 'reps');
    setUnit('run.unitBalls', ballsPlayed);
    if (ui.progress) {
        ui.progress.style.transition = 'none';
        ui.progress.style.strokeDashoffset = '0';
    }

    setRunState('finished');
    applyStateLabels();
    announce('cue.done');
    finishCue();

    // Time mode ran out while the robot may still be throwing; reps mode was
    // already done. One packet, and a dead link is not an error.
    if (bleState.writeChar) sendPacket([0x80,1,0,1]).catch(e => log('Stop packet not sent: ' + e));
    log("Drill finished: " + ballsPlayed + " balls");
}

export function stopRun() {
    const wasOpen = isRunOverlayOpen();

    clearRunTimers();
    isRunning = false;
    isPaused = false;
    lostKeptTotal = false;

    activeDrillParams = null;
    activeDrillRandom = false;
    activeDrillName = null;
    activeDrillKey = null;
    activeStars = 1;
    activeLevel = 1;

    // NOT runSnapshot: repeating a drill you just stopped is the whole point
    // of the finished card and of `repeatRun()` afterwards.

    // --- UNLOCK SCROLL, THE SCREEN, AND CLOSE ---
    holdScreenLock('run', false);
    setRunState('closed');
    paintRunNote();
    toggleBodyScroll(false);
    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
    announce('');

    // The stop command needs a link. After a drop the write channel is gone,
    // and calling sendPacket() anyway rejected - which surfaced as an uncaught
    // promise on every stop.
    if (bleState.writeChar) {
        sendPacket([0x80,1,0,1]).catch(e => log('Stop packet not sent: ' + e));
    }
    if (wasOpen) log("Drill Stopped");
}

/**
 * The robot link dropped while the overlay was open. Terminal, honest, and it
 * sends nothing: there is nothing to send to.
 *
 * A FINISHED card keeps its numbers. The run did send those balls, and the
 * total (and the "N sets" line) is the one thing that card is for; replacing it
 * with a dash was the app forgetting a drill that had just happened.
 *
 * REPEAT stays hidden, and that is the other half of the same promise: a
 * REPEAT here would count down, send nothing into a dead link and sit in
 * `running` forever. The card is terminal - CLOSE is the only control - but it
 * is terminal WITH the result on it.
 */
function loseRun() {
    if (!isRunOverlayOpen()) return;
    if (runState !== 'countdown' && runState !== 'running' && runState !== 'rest'
        && runState !== 'paused' && runState !== 'finished') return;

    const wasFinished = runState === 'finished';

    clearRunTimers();
    isRunning = false;
    isPaused = false;
    activeDrillParams = null;
    activeDrillRandom = false;
    activeDrillName = null;
    activeDrillKey = null;
    activeStars = 1;
    activeLevel = 1;

    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));

    lostKeptTotal = wasFinished;
    if (wasFinished) {
        setDisplay(String(ballsPlayed), 'reps');
        setUnit('run.unitBalls', ballsPlayed);
    } else {
        setDisplay('\u2014', 'reps');
        setUnit('');
    }
    setRunState('lost');
    applyStateLabels();
    announce('cue.linkLost');
    log("Run abandoned: the robot link was lost");
}

// --- NEW FUNCTION: Skip Countdown ---
export function skipCountdown() {
    // Only the countdown skips. This used to check `isRunning`, which cannot
    // tell a countdown from a finished card, and the invisible tap on the old
    // number could start the robot from either.
    if (runState !== 'countdown') return;

    clearInterval(countdownTimer);
    countdownTimer = null;
    clearTimeout(startTimeout);
    startTimeout = null;

    // Visual feedback
    setDisplay(t('run.go'), 'reps');
    countdownGo();

    // Start immediately
    beginDrillExecution();
}

/**
 * Skip the rest and play the next set now.
 *
 * Only from the rest state, so it cannot restart a finished card or cut a set
 * short. It sends nothing itself - the next set's first packet is the packet.
 */
export function skipRest() {
    if (runState !== 'rest') return false;
    clearInterval(restTimer);
    restTimer = null;
    beginNextSet();
    return true;
}

function clearRunTimers() {
    clearInterval(countdownTimer); countdownTimer = null;
    clearInterval(runTimer); runTimer = null;
    clearInterval(restTimer); restTimer = null;
    clearTimeout(pauseTimer); pauseTimer = null;
    clearTimeout(startTimeout); startTimeout = null;
    clearTimeout(finishTimer); finishTimer = null;
}

function formatTime(s) {
    const total = Math.max(0, Math.floor(Number(s) || 0));
    return `${Math.floor(total/60)}:${(total%60).toString().padStart(2,'0')}`;
}

function buildPacket(balls) {
    const b = new ArrayBuffer(7 + balls.length*24);
    const v = new DataView(b);
    v.setUint8(0, 0x81); v.setUint16(1, 4+balls.length*24, true);
    v.setUint8(3, 1); v.setUint16(4, 1, true); v.setUint8(6, 0);
    const u = new Uint8Array(b);
    let off = 7;
    balls.forEach(ba => { u.set(ba, off); off+=24; });
    return u;
}

// --- cross-module events ----------------------------------------------------
//
// Both are events rather than imports: `bluetooth.js` already imports
// `handleDone` from this module, so importing it back is a cycle, and the
// language switch is the app's own broadcast.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('robot-link-lost', () => loseRun());

    document.addEventListener('locale-changed', () => {
        if (!isRunOverlayOpen()) return;
        // `applyI18n()` rewrites the static `data-i18n` captions this screen
        // overrides (PAUSE -> RESUME, GET READY -> ...). It runs in another
        // listener on the same event, so this has to wait one tick for all of
        // them to finish rather than racing their order.
        setTimeout(() => {
            if (!isRunOverlayOpen()) return;
            renderRunHead();
            applyStateLabels();
        }, 0);
    });
}

// `index.html` uses inline onclick, so the handlers have to be reachable from
// there. The two that already existed are bound in main.js; these two are this
// screen's own, and repeatRun() is what the finished card's REPEAT calls.
if (typeof window !== 'undefined') {
    window.repeatRun = repeatRun;
    window.skipCountdown = skipCountdown;
    window.skipRest = skipRest;
}
