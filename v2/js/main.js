import {
    initData, 
    setLevel, 
    setMode, 
    resetStats, 
    importCustomDrills, 
    exportCustomDrills, 
    saveAsDefault, 
    resetToDefault, 
    factoryReset,
    appStats,
    userCustomDrills,
    currentDrills,
    saveDrillsToStorage,
    selectedLevel,
    runMode,
    loadRunSetup,
    saveRunSetup,
    normalizeRunSetup
} from './state.js';

import { normalizeSets } from './sets.js';

import { initStats } from './stats.js';

import { 
    connectDevice, 
    disconnectDevice, 
    bleState 
} from './bluetooth.js';

import { 
    openEditor, 
    closeEditor, 
    saveDrillChanges 
} from './editor.js';

import { 
    renderDrillButtons, 
    updateDrillButtonStates, 
    setTheme, 
    toggleMenu, 
    switchTab, 
    updateStatsUI,
    showSessionSummary,
    handleDrillClick
} from './ui.js';

import { showToast, drillKeyName } from './utils.js';
import { getRobotPosition, setRobotPosition as persistRobotPosition } from './robotPosition.js';
import { getCalibration, setCalibration, resetCalibration, isCalibrated, CALIBRATION_STEP } from './playback.js';

// Registers the service worker and the install prompt
import { registerServiceWorker } from './pwa.js';
// Registers the window.* preset handlers used by index.html
import './presetUi.js';

// Registers the window.* settings-screen handlers
import { isSettingsOpen } from './settingsUi.js';
// Registers the window.* handlers of the What's new screen
import './changelogUi.js';
// The real training clock: listens to run-state-changed and counts only while
// the drill is actually running, banking into the open session.
import './trainingClock.js';

// Registers the window.* statistics-screen handlers
import './statsUi.js';

// The assistant panel. Imported for its side effects (the window.* handlers and
// the 'locale-changed' listener) like every other screen module, and with a
// relative specifier on purpose: the integration suite's import-graph walker
// only follows specifiers matching ["'](\.[^'"]+)['"], so a bare 'aiUi.js'
// would escape the precache check and then 404 the first time the phone loses
// signal. See AGENTS.md, Installing.
import './aiUi.js';

import { 
    startDrillSequence, 
    stopRun, 
    togglePause,
    skipCountdown,
    skipRest,
    repeatRun,
    getRunState,
    isRunOverlayOpen
} from './runner.js';
import { initRemote } from './remote.js';

import { downloadDrill } from './cloud.js';

import { initI18n, applyI18n, t } from './i18n.js';

// The optional media-remote key. Off by default; initRemote installs the
// capture listener and wires the runner's own exported functions. Top-level so
// the integration harness (which imports this module for the setup renderers)
// gets the same listener as the app.
initRemote({
    actions: { stopRun, skipCountdown, togglePause, skipRest, repeatRun },
    getRunState,
    isRunOverlayOpen,
    isSettingsOpen
});

// --- Initialization ---

document.addEventListener('DOMContentLoaded', () => {
    // `main.js` is also imported by tests/integration.html for the
    // session-setup renderers. Booting there would register the service worker
    // - a real precache into whatever profile ran the suite - and call
    // initData() over the fixtures the checks just built, so one marker from
    // the app's own document is the guard. That marker is the manifest link,
    // not `#view-basic`: the suite has a drill list of its own because ui.js
    // renders into one, and a marker a test page reproduces is not a marker.
    if (!document.querySelector('link[rel="manifest"]')) return;
    // First, and before anything renders: the drill list, the connection card
    // and every Settings row all label themselves with t(), so a language
    // decided here has to be decided before the first draw.
    initI18n();
    applyI18n();
    initData();
    initStats(); // seals any session a previous page left open
    renderDrillButtons();
    // First paint has no connection event to wait for. Without this every play
    // disc rendered as ready while the row above it said Disconnected, and the
    // truth only arrived as a toast after a tap. renderDrillButtons() re-applies
    // it too, for rows built after a tab switch.
    updateDrillButtonStates();
    updateStatsUI();
    // The remembered setup goes into the form before the first paint, so the
    // collapsed row never shows the defaults and then jumps to the real values.
    applyRunSetupToForm();
    renderRobotPosition();
    renderPlaybackSetup();
    updateSetupSummary();
    setupEventListeners();
    // Last, and deliberately so: the precache competes for the same connection
    // as the app's own modules, and the app has to boot first either way.
    registerServiceWorker();
    console.log("Nova Drill | Tenisdemesa.ar: Modules Loaded");
});

// --- Event Listeners Setup ---

function setupEventListeners() {
    const btnConnect = document.getElementById('btn-connect');
    if (btnConnect) {
        btnConnect.onclick = () => {
            if (bleState.isConnected) {
                disconnectDevice();
                showSessionSummary();
            }
            // connectDevice() also guards this, but the button is disabled
            // during a connect attempt so a double tap cannot start two.
            else connectDevice();
        };
    }

    const inputPause = document.getElementById('input-pause');
    if (inputPause) {
        inputPause.onchange = (e) => {
            // Updated Logic: Seconds (0.0 - 5.0) with 0.1 step
            let val = parseFloat(e.target.value);
            if(isNaN(val)) val = 1.0;
            
            // Allow down to 0, max 5
            if(val < 0) val = 0; 
            if(val > 5.0) val = 5.0;
            
            e.target.value = val.toFixed(1);
        };
    }

    // The countdown is skipped with the visible EMPEZAR YA / START NOW button
    // in the run overlay (`window.skipCountdown`, bound by runner.js). There is
    // deliberately no tap handler on #run-display: an invisible tap on the big
    // number was the old way, and it is a tap somebody can only discover by
    // accident - see AGENTS.md, "The run screen".

    document.addEventListener('click', (e) => {
        const menu = document.getElementById('theme-menu');
        if (menu && menu.classList.contains('open') && 
            !menu.contains(e.target) && 
            !e.target.closest('.menu-btn')) {
            menu.classList.remove('open');
        }
    });

    document.addEventListener('drills-updated', () => {
        renderDrillButtons();
        updateDrillButtonStates();
    });
    
    // --- ADDED: Listen for stats reset ---
    document.addEventListener('stats-updated', () => {
        updateStatsUI();
    });

    // Switching language has to redraw everything that is currently on screen.
    // applyI18n() handles the static markup that index.html ships; the rest is
    // built at render time and is rebuilt here. Settings, Statistics, the
    // editor and the preset sheet listen for the same event themselves - each
    // module owns the drawing of its own screen, and only the drill list and
    // the connection card are this module's business.
    document.addEventListener('locale-changed', () => {
        applyI18n();
        renderDrillButtons();
        updateDrillButtonStates();
        updateStatsUI();
        renderRobotPosition();
        renderPlaybackSetup();
        updateSetupSummary();
    });

    // The collapsed setup line and the three number fields it summarises. The
    // clamping lives in `initRunSetupInputs()` so the suite can drive the real
    // fields without booting the whole app.
    initRunSetupInputs();

    document.addEventListener('connection-changed', () => {
        updateDrillButtonStates();
        const editorModal = document.getElementById('editor-modal');
        if(editorModal && editorModal.classList.contains('open')) {
            const testBtns = document.querySelectorAll('.btn-act-test');
            testBtns.forEach(b => b.disabled = !bleState.isConnected);
        }
    });
}

// --- Window Binding for HTML Compatibility ---

window.toggleMenu = toggleMenu;
window.setTheme = setTheme;
window.switchTab = switchTab;

// --- The session setup: stars, mode, square, reps/time/pause ---------------
//
// Everything here paints from the model and writes to it; the DOM never decides
// what the next run is. Stars and mode are live bindings from state.js, and the
// three numbers are read through the same clamp that `initRunSetupInputs()`
// writes back, so the field, the collapsed line and the runner cannot disagree.

const NUMBER_FIELDS = {
    'input-reps': 'reps',
    'input-time': 'time',
    'input-pause': 'pause',
    'input-sets': 'sets',
    'input-rest': 'rest'
};

/** The numbers the next run will use, whatever the fields currently say. */
function readFormNumbers() {
    const setup = normalizeRunSetup({
        reps: document.getElementById('input-reps')?.value,
        time: document.getElementById('input-time')?.value,
        pause: document.getElementById('input-pause')?.value,
        sets: document.getElementById('input-sets')?.value,
        rest: document.getElementById('input-rest')?.value
    });
    // Only the numbers: the stars and the mode are the model's, and a full
    // setup object here would overwrite them with its defaults.
    return {
        reps: setup.reps,
        time: setup.time,
        pause: setup.pause,
        sets: setup.sets,
        rest: setup.rest
    };
}

/** Move the star control to `stars`, in the class AND in the accessibility tree. */
function paintLevel(stars) {
    document.querySelectorAll('#session-setup .lvl-dot').forEach(btn => {
        const on = Number(btn.dataset.stars) === stars;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
}

/** The same for the reps/time switch, including which field is on screen. */
function paintMode(mode) {
    document.querySelectorAll('#session-setup .mode-switch .mode-option').forEach(btn => {
        const on = btn.dataset.mode === mode;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    document.getElementById('ui-reps')?.classList.toggle('hidden', mode !== 'reps');
    document.getElementById('ui-time')?.classList.toggle('hidden', mode !== 'time');
}

/**
 * Put the remembered setup into the form. Called once, on boot: the numbers are
 * copied into the inputs because those are what the runner reads, and the two
 * switches are painted from the model.
 */
export function applyRunSetupToForm() {
    const setup = loadRunSetup();
    const reps = document.getElementById('input-reps');
    if (reps) reps.value = String(setup.reps);
    const time = document.getElementById('input-time');
    if (time) time.value = String(setup.time);
    const pause = document.getElementById('input-pause');
    if (pause) pause.value = setup.pause.toFixed(1);
    const sets = document.getElementById('input-sets');
    if (sets) sets.value = String(setup.sets);
    const rest = document.getElementById('input-rest');
    if (rest) rest.value = String(setup.rest);
    paintSets(setup.sets);
    paintLevel(selectedLevel);
    paintMode(runMode);
}

/**
 * Show the rest field only when there is more than one set.
 *
 * A rest after the only set is not a rest. The field is hidden rather than
 * disabled: a disabled input still reads as a thing you are failing to set,
 * and on a phone the row has one thumb-sized target per number, so an unused
 * one costs half a row of vertical space for nothing.
 */
function paintSets(sets) {
    const show = normalizeSets(sets) > 1;
    document.getElementById('ui-rest')?.classList.toggle('hidden', !show);
    document.getElementById('sets-hint')?.classList.toggle('hidden', !show);
}

/**
 * Wire the number fields.
 *
 * `input` keeps the collapsed line live while the field is being edited;
 * `change` is where the value is clamped and written back, and it has to redraw
 * the line too. Before this the summary kept whatever was typed - 9s - while the
 * blur rewrote the field to 5.0 and the run used 5, so the collapsed row
 * promised something the run would not do.
 */
export function initRunSetupInputs() {
    for (const [id, field] of Object.entries(NUMBER_FIELDS)) {
        const el = document.getElementById(id);
        // Bound once: the suite calls this directly on its own stub, and the
        // app calls it from setupEventListeners().
        if (!el || el.dataset.runSetupBound) continue;
        el.dataset.runSetupBound = '1';
        el.addEventListener('input', () => {
            if (field === 'sets') paintSets(el.value);
            updateSetupSummary();
        });
        el.addEventListener('change', () => {
            const setup = readFormNumbers();
            el.value = field === 'pause' ? setup.pause.toFixed(1) : String(setup[field]);
            if (field === 'sets') paintSets(setup.sets);
            saveRunSetup({ stars: selectedLevel, mode: runMode, ...setup });
            updateSetupSummary();
        });
    }
}

/**
 * The one line inside the collapsed "Session setup".
 *
 * It states the next run in the player's words: the square, the stars, reps or
 * time, and the pause - or, with more than one set, how the sets multiply and
 * how long the rest is. The numbers are read through `normalizeRunSetup`, so a
 * field that is mid-edit or holding junk shows what the run will actually use
 * rather than what was typed.
 *
 * The pause gives up its slot to the rest when sets are on. Both cannot fit on
 * one line at 375px (the long form is ~55 characters in the monospace face the
 * values use), and of the two the rest is the one that changes the shape of the
 * session; the panel still shows both.
 *
 * Each label is glued to its number with a non-breaking space. Below 500px the
 * line is allowed to wrap rather than ellipsise, and without the glue it broke
 * between "Pausa" and "0.0s" - a value on its own line with its label on the
 * one above it.
 */
export function updateSetupSummary() {
    const el = document.getElementById('setup-values');
    if (!el) return;

    const setup = readFormNumbers();
    const glued = (text) => String(text).replace(/ /g, '\u00a0');

    const bits = [
        glued(t('label.positionShort', { n: getRobotPosition() })),
        glued('★'.repeat(selectedLevel))
    ];

    if (setup.sets > 1) {
        bits.push(glued(runMode === 'time'
            ? t('label.timeSets', { sets: setup.sets, n: setup.time })
            : t('label.repsSets', { sets: setup.sets, n: setup.reps })));
        bits.push(glued(t('label.restShort', { n: setup.rest })));
    } else {
        bits.push(glued(runMode === 'time'
            ? t('label.timeShort', { n: setup.time })
            : t('label.repsShort', { n: setup.reps })));
        bits.push(glued(t('label.pauseShort', { n: setup.pause.toFixed(1) })));
    }

    // The two playback modifiers appear only while they are doing something. A
    // marker that is always there is a marker nobody reads - and a trim the
    // player forgot about is the whole reason the marker exists.
    if (loadRunSetup().mirror) bits.push(glued(t('label.mirrorShort')));
    if (isCalibrated()) bits.push(glued(t('label.calibrationShort')));

    // Separator: a non-breaking space BEFORE the dot and a normal one after, so
    // a wrap can only ever fall between two values. `join(' · ')` let the line
    // break before "· Cal", and the screenshot read as an orphan leading a
    // line with punctuation: "… Desc. 45s" / "· Zurdo · Cal". The glue inside
    // each bit (above) is what keeps a value with its own label; this is the
    // same rule between them.
    el.textContent = bits.join('\u00a0· ');
}

/**
 * Paint the robot's square. The numbers are the model; this only moves the
 * `active` class, the name underneath and each square's accessible name, so the
 * DOM is never the source of truth for where the robot is standing.
 */
export function renderRobotPosition() {
    const position = getRobotPosition();

    document.querySelectorAll('#position-grid .pos-cell').forEach(cell => {
        const square = Number(cell.dataset.pos);
        const isActive = square === position;
        cell.classList.toggle('active', isActive);
        cell.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        // The number AND the name. The visible label is the number, so a
        // voice-control user says "9" (WCAG 2.5.3 Label in Name), and the name
        // is what tells a screen reader where that square is. Built here rather
        // than with data-i18n-attr because it needs both halves at once.
        cell.setAttribute('aria-label', `${square} · ${t(`position.${square}`)}`);
    });

    const name = document.getElementById('position-name');
    if (name) name.textContent = t(`position.${position}`);
}

/**
 * The two playback modifiers: the left-handed mirror and the table trim.
 *
 * Painted from the model like the grid - `loadRunSetup()` for the mirror,
 * `getCalibration()` for the numbers - so a programmatic change and a tapped
 * one cannot disagree, and the switch is a `role="switch"` with `aria-checked`
 * rather than a colour.
 */
export function renderPlaybackSetup() {
    const setup = loadRunSetup();
    const mirror = document.getElementById('btn-mirror');
    if (mirror) mirror.setAttribute('aria-checked', setup.mirror ? 'true' : 'false');
    const mirrorState = document.getElementById('mirror-state');
    // No data-i18n on this node: it is state, and applyI18n() would put "Off"
    // back over an armed switch on every language change.
    if (mirrorState) mirrorState.textContent = setup.mirror ? t('action.on') : t('action.off');

    const calibration = getCalibration();
    const depth = document.getElementById('calib-depth');
    if (depth) depth.textContent = formatCalibration(calibration.depth, 0);
    const lateral = document.getElementById('calib-lateral');
    if (lateral) lateral.textContent = formatCalibration(calibration.lateral, 1);
    // Reset only exists when there is something to reset; a permanent button
    // that mostly does nothing is a button that teaches nothing.
    const reset = document.getElementById('calib-reset');
    if (reset) reset.hidden = !isCalibrated(calibration);
}

/** "+1", "−0.5", "0": the sign is the whole reading. */
function formatCalibration(value, decimals) {
    if (!value) return '0';
    const magnitude = decimals > 0
        ? String(Math.abs(Number(value.toFixed(decimals))))
        : String(Math.abs(value));
    return `${value > 0 ? '+' : '\u2212'}${magnitude}`;
}

window.setLevel = (lvl) => {
    const stars = setLevel(lvl);
    paintLevel(stars);
    updateSetupSummary();
};

window.setMode = (mode) => {
    const next = setMode(mode);
    paintMode(next);
    updateSetupSummary();
};

window.setRobotPosition = (value) => {
    // The store keeps a copy in module state, so a refused localStorage write
    // still leaves the grid, the summary and the next run on the tapped square.
    const position = persistRobotPosition(value);
    renderRobotPosition();
    updateSetupSummary();
    return position;
};

// --- the playback modifiers ------------------------------------------------
//
// Both are applied at playback and never rewrite a drill, so both handlers
// persist the setting, repaint the row and redraw the collapsed summary - the
// one place a forgotten modifier is visible from.

window.toggleMirror = () => {
    const next = saveRunSetup({ mirror: !loadRunSetup().mirror });
    renderPlaybackSetup();
    updateSetupSummary();
    return next.mirror;
};

window.stepCalibration = (axis, dir) => {
    if (axis !== 'lateral' && axis !== 'depth') return getCalibration();
    const calibration = getCalibration();
    const step = axis === 'lateral' ? CALIBRATION_STEP.lateral : CALIBRATION_STEP.depth;
    const next = setCalibration({ [axis]: calibration[axis] + (Number(dir) < 0 ? -step : step) });
    renderPlaybackSetup();
    updateSetupSummary();
    return next;
};

window.resetCalibration = () => {
    const next = resetCalibration();
    renderPlaybackSetup();
    updateSetupSummary();
    return next;
};

window.resetStats = resetStats;
window.saveAsDefault = saveAsDefault;
window.resetToDefault = resetToDefault;
window.factoryReset = factoryReset;
window.exportCustomDrills = exportCustomDrills;

window.handleCSVUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) { 
        const success = importCustomDrills(e.target.result);
        if(success) {
            renderDrillButtons();
            toggleMenu(); 
        }
    };
    reader.readAsText(file);
    event.target.value = '';
};

window.openEditor = openEditor;
window.closeEditor = closeEditor;
window.saveDrillChanges = saveDrillChanges;
window.togglePause = togglePause;
window.stopRun = stopRun;
// The rest of the run API is on window, and the thing that STARTS a run was
// not: it was reachable only through handleDrillClick, which refuses without
// a robot connected. That made the countdown unreachable for anything driving
// the real page - including tools/screenshots.mjs.
window.startDrillSequence = startDrillSequence;

window.handleDrillClick = handleDrillClick;

// --- DOWNLOAD MODAL LOGIC (New) ---

let selectedDownloadCat = 'custom-a';

// 1. Open the Modal
window.handleDownloadDialog = () => {
    // Close main menu if open
    const menu = document.getElementById('theme-menu');
    if(menu) menu.classList.remove('open');

    // Reset State
    selectedDownloadCat = 'custom-a';
    const codeInput = document.getElementById('dl-code');
    if (codeInput) codeInput.value = '';
    
    // Reset Switch UI to default (A)
    const switchEl = document.getElementById('dl-cat-switch');
    if(switchEl) {
        Array.from(switchEl.children).forEach(c => c.classList.remove('active'));
        if(switchEl.children[0]) switchEl.children[0].classList.add('active'); 
    }

    const modal = document.getElementById('download-modal');
    if(modal) {
        modal.classList.add('open');
        setTimeout(() => { if(codeInput) codeInput.focus(); }, 100);
    }
};

// 2. Close the Modal
window.closeDownloadModal = () => {
    const modal = document.getElementById('download-modal');
    if(modal) modal.classList.remove('open');
};

// 3. Handle Tab Switching inside Modal
window.selectDlCategory = (val, btn) => {
    selectedDownloadCat = val;
    if(btn && btn.parentElement) {
        Array.from(btn.parentElement.children).forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
    }
};

// 4. Perform Download
window.performDownload = async () => {
    const codeInput = document.getElementById('dl-code');
    if(!codeInput) return;
    
    const code = codeInput.value.trim().toUpperCase();

    if (code.length !== 6) {
        showToast(t('toast.invalidCode'));
        return;
    }

    // Check capacity before calling server
    // UPDATED LIMIT: 100
    if (userCustomDrills[selectedDownloadCat].length >= 100) {
        const catChar = selectedDownloadCat.split('-')[1].toUpperCase();
        showToast(t('toast.bankFull', { bank: catChar }));
        return;
    }

    showToast(t('toast.searching'));

    try {
        const data = await downloadDrill(code);
        if (!data) {
            showToast(t('toast.codeNotFound'));
            return;
        }

        let name = data.name;
        // Check for duplicates in the specific target category
        const existingNames = userCustomDrills[selectedDownloadCat].map(d => d.name);
        if (existingNames.includes(name)) {
            name = `${name} (Imp)`;
        }

        // Unique Key Generation
        const catChar = selectedDownloadCat.split('-')[1].toUpperCase();
        const newKey = `cust_${catChar}_${drillKeyName(name)}_${Date.now()}`;

        // Save Data
        userCustomDrills[selectedDownloadCat].push({ name: name, key: newKey });
        
        // A downloaded drill lands in a custom bank, and a custom drill's base
        // is level 1. Writing it to the currently selected factory level made
        // an imported drill that looked empty at every other level.
        currentDrills[newKey] = { 1: data.params, 2: [], 3: [], random: data.random };

        localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));
        saveDrillsToStorage();

        // UI Refresh
        renderDrillButtons();
        window.closeDownloadModal();
        
        // Auto-switch to the target tab
        const tabBtn = document.querySelector(`.tab-btn[data-tab="${selectedDownloadCat}"]`);
        if (tabBtn) switchTab(selectedDownloadCat, tabBtn);

        showToast(t('toast.importedTo', { bank: catChar }));
        toggleMenu(); // Close main menu if it was open behind modal

    } catch (e) {
        console.error(e);
        showToast(t('toast.downloadError'));
    }
};