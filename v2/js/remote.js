/**
 * The optional Bluetooth remote key: a media remote's play/pause button, or a
 * selfie remote mapped to F9 on Android (Key Mapper).
 *
 * OFF by default. A headphone's play/pause button must keep controlling the
 * music unless the user deliberately asked this app to own it. When the setting
 * is off, or when neither the run overlay nor Settings is on screen, the key
 * passes through completely untouched (no preventDefault, no stopPropagation).
 *
 * When it does act:
 *   - a single press drives the current run state - countdown -> start now,
 *     running/paused -> toggle pause, rest -> skip rest, finished -> repeat,
 *     lost -> nothing;
 *   - a second press within 600 ms stops the run, whatever the first did;
 *   - repeated events and two events within 150 ms are ignored (one physical
 *     press can arrive twice);
 *   - while Settings is open and the toggle is on, a press shows
 *     "Remote detected" so the user can check a remote without a drill.
 *
 * The keydown listener is installed by initRemote() from main.js, which passes
 * the runner's own exported functions; createRemoteController() is the pure
 * state machine used by node tests and needs no DOM at all.
 */

import { getTrainingPrefs } from './trainingPrefs.js';
import { showToast } from './utils.js';
import { t } from './i18n.js';

export const REMOTE_BOUNCE_MS = 150;
export const REMOTE_DOUBLE_MS = 600;

/** F9 or MediaPlayPause, with the keyCode fallback for unidentified keys. */
export function isRemoteKey(e) {
    if (!e) return false;
    const key = typeof e.key === 'string' ? e.key : '';
    if (key === 'F9' || key === 'MediaPlayPause') return true;
    if (key === '' || key === 'Unidentified') {
        return e.keyCode === 120 || e.keyCode === 179;
    }
    return false;
}

function suppress(e) {
    try {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
    } catch { /* an event object that refuses is still not a crash */ }
}

/**
 * Build the press state machine. `actions` are the runner's exported
 * functions: skipCountdown, togglePause, skipRest, repeatRun, stopRun.
 */
export function createRemoteController({
    now = () => Date.now(),
    getPrefs = getTrainingPrefs,
    isOverlayOpen = () => false,
    isSettingsOpen = () => false,
    getRunState = () => 'closed',
    actions = {},
    onDetected = null
} = {}) {
    let lastEventAt = null;
    let lastPressAt = null;

    function handleKeydown(e) {
        if (!e || !isRemoteKey(e)) return false;
        if (!getPrefs().remote) return false;

        const overlay = !!isOverlayOpen();
        const settings = !overlay && !!isSettingsOpen();
        if (!overlay && !settings) return false;

        // The app owns the key only in these two screens; suppress the browser
        // / media action even for the duplicate/repeat events we ignore.
        suppress(e);

        if (e.repeat) return true;

        const at = now();
        if (lastEventAt !== null && at - lastEventAt < REMOTE_BOUNCE_MS) return true;
        lastEventAt = at;

        if (!overlay) {
            if (typeof onDetected === 'function') onDetected();
            return true;
        }

        if (lastPressAt !== null && at - lastPressAt <= REMOTE_DOUBLE_MS) {
            lastPressAt = null;
            if (typeof actions.stopRun === 'function') actions.stopRun();
            return true;
        }
        lastPressAt = at;

        const state = getRunState();
        switch (state) {
            case 'countdown':
                if (typeof actions.skipCountdown === 'function') actions.skipCountdown();
                break;
            case 'running':
            case 'paused':
                if (typeof actions.togglePause === 'function') actions.togglePause();
                break;
            case 'rest':
                if (typeof actions.skipRest === 'function') actions.skipRest();
                break;
            case 'finished':
                if (typeof actions.repeatRun === 'function') actions.repeatRun();
                break;
            case 'lost':
            default:
                break; // nothing, and in particular no accidental stop
        }
        return true;
    }

    function reset() {
        lastEventAt = null;
        lastPressAt = null;
    }

    return { handleKeydown, reset };
}

function settingsScreenOpen(doc) {
    try {
        const view = doc.getElementById('settings-view');
        return !!view && !view.hasAttribute('hidden') && view.classList.contains('active');
    } catch {
        return false;
    }
}

let activeController = null;
let remoteNowFn = () => Date.now();

/** Test seam for the integration suite: override the clock used by initRemote. */
export function setRemoteNowFactory(fn) {
    remoteNowFn = typeof fn === 'function' ? fn : () => Date.now();
    if (activeController) activeController.reset();
}

/**
 * Install the document-level capture listener. Called once from main.js with
 * the runner's exported functions and its own state/overlay readers.
 */
export function initRemote({
    actions = {},
    getRunState,
    isRunOverlayOpen,
    isSettingsOpen,
    now,
    doc = typeof document !== 'undefined' ? document : null,
    onDetected = null
} = {}) {
    if (!doc || typeof doc.addEventListener !== 'function') return null;
    const controller = createRemoteController({
        now: now || (() => remoteNowFn()),
        isOverlayOpen: isRunOverlayOpen,
        isSettingsOpen: isSettingsOpen || (() => settingsScreenOpen(doc)),
        getRunState,
        actions,
        onDetected: onDetected || (() => showToast(t('toast.remoteDetected')))
    });
    activeController = controller;
    doc.addEventListener('keydown', controller.handleKeydown, true);
    doc.addEventListener('run-state-changed', (e) => {
        if (e && e.detail && e.detail.state === 'closed') controller.reset();
    });
    return controller;
}
