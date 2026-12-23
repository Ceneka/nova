import { currentDrills, userCustomDrills, saveDrillsToStorage, resolveDrillLevel } from './state.js';
import {
    B, LIMITS, calculateRPMs, reverseCalculate, makeBall, normalizeBall,
    bpmToFreq, freqToBpm, maxSpinFor, maxScatterFor, isMultiVariant
} from './ball.js';
import { MAX_STEPS_PER_DRILL, getPresetById, buildVariantStep, buildSequenceSteps, buildSingleBall, presetDisplayName } from './presets.js';
import { sendPacket, packBall, bleState } from './bluetooth.js';
import { MAX_BALLS_PER_PACKET, buildPacket, splitPackets } from './packets.js';
import { showToast, clamp, toggleBodyScroll, drillKeyName } from './utils.js';
import { t, drillDisplayName } from './i18n.js';
import { uploadDrill } from './cloud.js';
import { updateAiDrillSteps, getAiDrill } from './aiStore.js';
import { getRobotPosition } from './robotPosition.js';
import { playbackBall, getPlaybackContext } from './playback.js';

// --- Local State ---
let tempDrillData = null;
let editingDrillKey = null;
// The level being edited and the star modifier are resolved once on open. A
// custom drill has only level 1, so opening it at "level 3" edits level 1 and
// plays it with three stars; a factory drill opens the hand-tuned level.
let editingLevel = 1;
let editingStars = 1;
let selectedSaveCat = 'custom-a'; 

// True from the first edit until the drill is saved or the editor is closed.
// The × used to throw a 20-step drill away with no warning, and there is no
// autosave: `tempDrillData` is the only copy of everything typed here.
let editorDirty = false;

/**
 * The editor's Test queue. A test is one or more packets (a >9-ball drill is
 * split evenly like the runner splits it) sent one per robot DONE; it never
 * touches the run state or the statistics, and is abandoned on a new test, a
 * run starting, or a link change.
 */
let editorTest = null;

/** Drop the Test in progress (if any) and tell the runner reports are normal again. */
function cancelEditorTest() {
    if (!editorTest) return;
    editorTest = null;
    document.dispatchEvent(new CustomEvent('robot-test-ended'));
}

/** Send one test packet, then the next on each robot DONE. */
async function startEditorTest(packets, successToast) {
    cancelEditorTest();
    if (!Array.isArray(packets) || packets.length === 0) return;
    const test = { packets, index: 0 };
    editorTest = test;
    document.dispatchEvent(new CustomEvent('robot-test-started'));
    try {
        await sendPacket(packets[0]);
        showToast(successToast);
    } catch (e) {
        console.error(e);
        if (editorTest === test) cancelEditorTest();
        showToast(t('toast.testFailed'));
    }
}

document.addEventListener('robot-done', () => {
    if (!editorTest) return;
    const test = editorTest;
    test.index += 1;
    if (test.index >= test.packets.length) {
        cancelEditorTest();
        return;
    }
    sendPacket(test.packets[test.index]).catch((e) => {
        console.error(e);
        if (editorTest === test) cancelEditorTest();
        showToast(t('toast.testFailed'));
    });
});

// A run starting, a dropped/changed link, or leaving the editor abandons a
// test: its later DONE must not feed packets into whatever is on screen then.
document.addEventListener('run-state-changed', (e) => {
    const state = e.detail && e.detail.state;
    if (state && state !== 'closed' && state !== 'finished' && state !== 'lost') cancelEditorTest();
});
document.addEventListener('robot-link-lost', () => cancelEditorTest());
document.addEventListener('connection-changed', (e) => {
    if (!e.detail || e.detail.phase !== 'ready') cancelEditorTest();
});

// --- Public Module Functions ---

/** Remember that `tempDrillData` no longer matches what is stored. */
function markDirty() { editorDirty = true; }

export function openEditor(key) {
    cancelEditorTest();
    editingDrillKey = key;
    updateTitleDisplay(key);

    const chk = document.getElementById('chk-drill-random');
    if (chk) chk.checked = !!(currentDrills[key] && currentDrills[key].random);
    bindRandomToggle();

    const resolved = resolveDrillLevel(key);
    editingLevel = resolved.level;
    editingStars = resolved.stars;

    if (resolved.steps) {
        tempDrillData = JSON.parse(JSON.stringify(resolved.steps));
    } else {
        tempDrillData = [[makeBall({ speed: 5, spin: 2, type: 'top', height: 50, drop: 0, bpm: 60, reps: 1 })]];
    }

    editorDirty = false;
    renderEditor();

    const btnDel = document.querySelector('.btn-delete-drill');
    if(btnDel) {
        btnDel.disabled = !key.startsWith('cust_');
        btnDel.style.opacity = key.startsWith('cust_') ? '1' : '0.5';
    }

    document.getElementById('editor-modal').classList.add('open');
    toggleBodyScroll(true);
}

/**
 * The × in the header. Every other way out of the editor is explicit about
 * what it does (Save writes, Save As copies, Delete deletes the drill), so the
 * one silent exit is the one that asks.
 */
window.requestCloseEditor = () => {
    if (editorDirty && !confirm(t('confirm.discardChanges'))) return;
    closeEditor();
};

export function closeEditor() {
    cancelEditorTest();
    document.getElementById('editor-modal').classList.remove('open');
    // The deleted-ball toast outlives the editor by design, but its Undo does
    // not: closing throws away `tempDrillData`, and a stale action could only
    // splice into whatever drill is open later - or into a factory one.
    dismissUndoToast();
    // An AI drill is owned by the IA store. While it was open the editor
    // borrowed a scratch copy under an `ai_` key so openEditor() - which is
    // driven entirely by currentDrills - could find it at all. That copy never
    // outlives the editor: leaving it would put a key in custom_drills that no
    // list points at, which no import or reset would ever clean up.
    if (editingDrillKey && editingDrillKey.startsWith('ai_')) {
        delete currentDrills[editingDrillKey];
    }
    editingDrillKey = null;
    tempDrillData = null;
    editingLevel = 1;
    editingStars = 1;
    editorDirty = false;
    syncDrillContext();
    toggleBodyScroll(false);
}

/** Drop the Undo action from the one toast. The text stays: the ball was deleted. */
function dismissUndoToast() {
    const toast = document.getElementById('toast');
    const action = toast && toast.querySelector('.toast-action');
    if (action) action.remove();
}

export function saveDrillChanges() {
    if (!editingDrillKey || !tempDrillData) return;

    // The editor is driven entirely by `currentDrills`, so a key that is not
    // there is a drill that no longer exists - an AI drill whose scratch copy
    // was cleared, or a record deleted from another path. It used to throw on
    // `currentDrills[key].random` with no toast and the editor left open, which
    // reads as "Save does nothing".
    const record = currentDrills[editingDrillKey];
    if (!record) {
        showToast(t('toast.drillMissing'));
        closeEditor();
        return;
    }

    const chk = document.getElementById('chk-drill-random');
    if (chk) record.random = chk.checked;

    tempDrillData.forEach(step => {
        step.forEach(ball => normalizeBall(ball));
    });

    if (editingDrillKey.startsWith('ai_')) {
        // Write back to the record that owns it, not to custom_drills.
        updateAiDrillSteps(editingDrillKey, tempDrillData);
        document.dispatchEvent(new CustomEvent('ai-drills-updated'));
    } else {
        // `editingLevel`, not `selectedLevel`: a custom drill opened while the
        // star control said 3 still edits its base level-1 balls. Writing to
        // level 3 would create a drill that vanishes when the control moves.
        record[editingLevel] = tempDrillData;
        saveDrillsToStorage();
    }

    closeEditor();
    showToast(t('toast.configSaved'));
    document.dispatchEvent(new CustomEvent('drills-updated'));
}

// --- CORE PHYSICS LOGIC ---
// calculateRPMs / reverseCalculate now live in js/ball.js so the preset engine
// and the CSV exporter all use one implementation.

/** Active balls in the edited drill: one per step that plays (undefined = active). */
function activeStepCount(steps) {
    if (!Array.isArray(steps)) return 0;
    return steps.filter(step =>
        Array.isArray(step) && step.length > 0 &&
        ((step[0][B.ACTIVE] === undefined ? 1 : step[0][B.ACTIVE]) !== 0)
    ).length;
}

function syncDrillContext() {
    document.dispatchEvent(new CustomEvent('drill-editor-state', {
        detail: {
            open: !!tempDrillData,
            steps: tempDrillData ? tempDrillData.length : 0,
            max: MAX_STEPS_PER_DRILL
        }
    }));
}

document.addEventListener('preset-insert', (e) => {
    const { presetId, mode } = e.detail || {};
    const added = insertPresetIntoDrill(presetId, mode);
    // Close the picker on success: the sheet sits over the editor, so leaving
    // it open hid the balls that were just added and made the insert look like
    // it had done nothing.
    if (added > 0 && typeof window.closePresetSheet === 'function') window.closePresetSheet();
});

/**
 * Append a preset to the drill being edited.
 * mode: 'single'   one ball, exactly as stored in the preset
 *       'variants' one step holding every placement x depth combination,
 *                  so the runner picks one at random on each repetition
 *       'sequence' one step per combination, in order
 * Returns the number of steps added, or -1 if nothing was added.
 */
export function insertPresetIntoDrill(presetId, mode = 'single') {
    if (!tempDrillData) { showToast(t('toast.openDrillFirst')); return -1; }

    const preset = getPresetById(presetId);
    if (!preset) { showToast(t('toast.presetNotFound')); return -1; }

    let steps;
    if (mode === 'variants') steps = [buildVariantStep(preset)];
    else if (mode === 'sequence') steps = buildSequenceSteps(preset);
    else steps = [[buildSingleBall(preset)]];

    const room = MAX_STEPS_PER_DRILL - tempDrillData.length;
    if (steps.length > room) {
        showToast(room <= 0
            ? t('toast.drillFull', { max: MAX_STEPS_PER_DRILL })
            : t('toast.onlyLeft', { n: room }));
        return -1;
    }

    steps.forEach(step => tempDrillData.push(step));

    markDirty();
    renderEditor();
    // Three modes, three different shapes, so one "+N balls" line described
    // two of them wrongly: variants is ONE step holding N variants (the runner
    // picks one at random per repetition), not N balls in a row.
    const name = presetDisplayName(preset);
    if (mode === 'variants') showToast(t('toast.variantsAdded', { n: steps[0].length, name }));
    else if (mode === 'sequence') showToast(t('toast.stepsAdded', { n: steps.length, name }));
    else showToast(t('toast.ballsAdded', { n: steps.length, name }));
    return steps.length;
}

// --- RENDER EDITOR ---

/* Stroke icons for the ball card. Explicit paint on every one: an <svg> with
   no fill/stroke defaults to solid black, which is how a glyph turns into a
   blob. The suite checks this. */
const ICON_MORE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"></circle><circle cx="12" cy="12" r="1.6"></circle><circle cx="19" cy="12" r="1.6"></circle></svg>';
const ICON_TEST = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"></path></svg>';
const ICON_PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
const ICON_STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5L2.6 9.4l6.5-.9L12 2.6z"></path></svg>';
const ICON_TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6h17"></path><path d="M8.7 6V4.3A1.3 1.3 0 0 1 10 3h4a1.3 1.3 0 0 1 1.3 1.3V6"></path><path d="M18.4 6l-.85 13.1a2 2 0 0 1-2 1.9H8.45a2 2 0 0 1-2-1.9L5.6 6"></path><path d="M10 10.5v6"></path><path d="M14 10.5v6"></path></svg>';
const ICON_VARIANT = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';

/**
 * One number with its label, its range hint and a − / + pair.
 *
 * The card is a <label>, so a tap anywhere on it focuses the field natively -
 * it used to be a div[onclick], which meant the same tap was invisible to the
 * keyboard and to a screen reader. The card is not a second tab stop: the
 * number is the control, and that is where the focus goes.
 *
 * The input carries an explicit aria-label because the card's text also holds
 * the range hint and two glyph buttons, none of which belong in the field's
 * name.
 *
 * The steppers are <button>s, never extra <input>s: the suite indexes
 * `.editor-field input` by position (2 = height, 3 = drop), and that order is
 * the order coaches read. They clamp through min/max on the input itself, so
 * they cannot walk past what the field allows; and they are the only way to
 * reach a negative height on a phone, whose decimal keypad has no minus.
 */
function editorField(o) {
    const id = `inp-${o.key}-${o.stepIndex}-${o.optIndex}`;
    const hint = o.hint === undefined ? '' :
        `<span class="range-hint${o.hintWrap ? ' wrap' : ''}"${o.hintId ? ` id="${o.hintId}"` : ''}>${o.hint}</span>`;
    // The card's tooltip words also go into the field's accessible name: a
    // `title` alone is nothing on a phone, and "BPM" is the one abbreviation in
    // the form that says nothing to somebody who has never used one.
    const name = o.title ? `${o.label} (${o.title})` : o.label;
    return `
        <label class="editor-field" for="${id}"${o.title ? ` title="${o.title}"` : ''}>
            <span class="field-header">
                <span class="field-label">${o.label}</span>
                ${hint}
            </span>
            <span class="field-line">
                <input type="number" inputmode="decimal" id="${id}" value="${o.value}"
                       aria-label="${name}"
                       step="${o.step}" min="${o.min}" max="${o.max}"
                       ${o.event}="window.handleEditorInput(${o.stepIndex}, ${o.optIndex}, ${o.param}, this.value, this)">
            </span>
            <span class="field-steps">
                <button type="button" class="field-step" data-dir="-1"
                        aria-label="${t('a11y.decrease', { name })}"
                        onclick="window.handleFieldStep(${o.stepIndex}, ${o.optIndex}, ${o.param}, -1)">&minus;</button>
                <button type="button" class="field-step" data-dir="1"
                        aria-label="${t('a11y.increase', { name })}"
                        onclick="window.handleFieldStep(${o.stepIndex}, ${o.optIndex}, ${o.param}, 1)">+</button>
            </span>
        </label>`;
}

// Which DOM id key belongs to which ball-array slot. Used by the stepper to
// find its input, so the buttons never have to carry a second copy of the
// number they are stepping.
const FIELD_KEYS = {
    [B.SPEED]: 'speed',
    [B.SPIN]: 'spin',
    [B.HEIGHT]: 'height',
    [B.DROP]: 'drop',
    [B.FREQ]: 'bpm',
    [B.REPS]: 'reps'
};

function renderEditor(focusStep = null) {
    const modalBody = document.getElementById('editor-body');

    // Where the focus was, remembered before the body is replaced. Any action
    // behind the ⋯ menu rebuilds everything, and a keyboard or switch-access
    // user was then dropped on <body>, outside the modal.
    const activeGroup = document.activeElement && document.activeElement.closest
        ? document.activeElement.closest('#editor-body .ball-group') : null;
    const activeIndex = activeGroup
        ? [...document.querySelectorAll('#editor-body .ball-group')].indexOf(activeGroup) : -1;

    modalBody.innerHTML = '';
    
    // Hide "Shuffle balls" toggle if drill has only 1 step
    const shuffleContainer = document.querySelector('.random-toggle-container');
    if (shuffleContainer) {
        shuffleContainer.style.display = (tempDrillData && tempDrillData.length > 1) ? 'flex' : 'none';
    }

    const isConnected = bleState.isConnected;
    syncDrillContext();

    // The first thing in the editor, so the preset route is unmissable. The
    // "+" at the bottom of the list only duplicates the previous ball - which
    // is exactly what someone reaches for when they want to add a ball. The
    // same button is repeated at the end of the list, not instead of this one.
    const entry = document.createElement('button');
    entry.className = 'preset-entry';
    entry.onclick = () => window.openPresetSheet();
    entry.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5L2.6 9.4l6.5-.9L12 2.6z"></path>
        </svg>
        <span>${t('editor.addFromPreset')}</span>`;
    modalBody.appendChild(entry);

    // The editor shows the stored ball, but playback applies the star level and
    // the robot's square. Say so where the balls are, or Test looks like it is
    // firing something other than the drill on screen. The two difficulty
    // words mean different things and used to share one line: a factory drill
    // opens one of the three hand-tuned stored levels, while a custom or AI
    // drill is one saved drill and the stars are a playback modifier.
    const context = document.createElement('div');
    context.className = 'editor-context';
    const contextBits = [];
    const userDrill = !!editingDrillKey && (editingDrillKey.startsWith('cust_') || editingDrillKey.startsWith('ai_'));
    if (userDrill) {
        if (editingStars > 1) contextBits.push(t('editor.starsModifier', { stars: '\u2605'.repeat(editingStars) }));
    } else {
        contextBits.push(t('editor.levelStored', { n: editingLevel }));
    }
    // The same context Test fires with, so the line names the square the balls
    // are aimed at and, when it is on, that they are mirrored.
    const playback = getPlaybackContext({ stars: editingStars });
    contextBits.push(t('editor.robot', { position: t(`position.${playback.position}`) }));
    if (playback.mirror) contextBits.push(t('label.mirrorShort'));
    context.textContent = contextBits.join(' \u00b7 ');
    modalBody.appendChild(context);

    // One quiet line, only when the round is longer than one packet: the
    // robot takes 9 balls at a time, so a longer drill has a very short break.
    // Rebuilt with the card list, which is what every add/remove/toggle does;
    // field edits leave it untouched.
    const tooLong = activeStepCount(tempDrillData) > MAX_BALLS_PER_PACKET;
    const packetNote = document.createElement('p');
    packetNote.id = 'editor-ball-limit-note';
    packetNote.className = 'editor-ball-limit-note';
    if (tooLong) packetNote.textContent = t('editor.packetLimit', { n: MAX_BALLS_PER_PACKET });
    else packetNote.hidden = true;
    modalBody.appendChild(packetNote);

    tempDrillData.forEach((stepOptions, stepIndex) => {
        const isActive = stepOptions[0][6] === undefined ? 1 : stepOptions[0][6];

        if (stepIndex > 0) {
            const swapDiv = document.createElement('div');
            swapDiv.className = 'swap-zone';
            swapDiv.innerHTML = `<button class="btn-swap" onclick="window.handleSwapSteps(${stepIndex - 1}, ${stepIndex})" title="${t('a11y.swapBalls')}" aria-label="${t('a11y.swapBalls')}">⇅</button>`;
            modalBody.appendChild(swapDiv);
        }

        const groupDiv = document.createElement('div');
        groupDiv.className = `ball-group ${isActive ? '' : 'inactive'}`;
        
        const isSingle = stepOptions.length === 1;
        
        // --- SCATTER LOGIC ---
        const currentDrop = stepOptions[0][3];
        const currentScatter = stepOptions[0][10] || 0;
        const maxScatter = maxScatterFor(currentDrop);

        // One quiet number, not a boxed field competing with the ball itself.
        const scatterHtml = isSingle ? `
            <label class="scatter-field" title="${t('field.scatter')}">
                <span>${t('field.scatter')}</span>
                <input type="number" inputmode="decimal" id="inp-scatter-${stepIndex}"
                       value="${currentScatter}"
                       step="0.5" min="0" max="${maxScatter}"
                       onchange="window.handleScatterChange(${stepIndex}, this.value, this)">
            </label>` : '';

        groupDiv.innerHTML = `
            <div class="group-title">
                <div class="group-id">
                    <span class="ball-index">${t('editor.ballOfMax', { n: stepIndex + 1, max: MAX_STEPS_PER_DRILL })}</span>
                    <button type="button" class="ball-toggle ${isActive ? 'active' : ''}"
                            role="switch" aria-checked="${isActive ? 'true' : 'false'}"
                            aria-label="${t('editor.ball', { n: stepIndex + 1 })}"
                            onclick="window.handleToggleBallActive(${stepIndex})">
                        <span class="toggle-switch"></span>
                    </button>
                </div>
                ${scatterHtml}
            </div>
            ${stepOptions.length > 1 ? `<p class="variant-hint">${t('editor.variantHint')}</p>` : ''}`;

        stepOptions.forEach((ballParams, optIndex) => {
            if (ballParams[B.SPEED] === undefined) {
                const rev = reverseCalculate(ballParams[B.TOP], ballParams[B.BOT]);
                ballParams[B.SPEED] = clamp(rev.speed, 0, 10);
                ballParams[B.SPIN] = clamp(rev.spin, 0, 10);
                ballParams[B.TYPE] = rev.type;
            }

            const speed = ballParams[B.SPEED];
            const spin = ballParams[B.SPIN];
            const type = ballParams[B.TYPE];
            const currentMaxSpin = maxSpinFor(speed);

            const bpmValue = freqToBpm(ballParams[B.FREQ]);

            const optDiv = document.createElement('div');
            optDiv.className = 'option-card';

            // Top and back spin are coloured by the stylesheet
            // (.sc-opt:first-child / :last-child) off the --spin-top and
            // --spin-back tokens. This used to also write an inline background
            // per option, and the two copies disagreed: the inline colours were
            // left over from an older palette and won, so topspin rendered
            // blue. One definition, in css/style.css, is the only way this
            // stays true across a theme change.
            //
            // Buttons, not divs: this is the only control that changes the
            // rotation, and a div is unreachable by keyboard and invisible to
            // a screen reader (which saw "generic, name empty").
            const toggleHtml = `
                <div class="spin-row">
                    <span class="spin-label">${t('editor.rotation')}</span>
                    <div class="spin-capsule">
                        <button type="button" class="sc-opt ${type === 'top' ? 'active' : ''}"
                             aria-pressed="${type === 'top'}"
                             onclick="window.handleTypeToggle(${stepIndex}, ${optIndex}, 'top')">${t('unit.top')}</button>
                        <button type="button" class="sc-opt ${type === 'back' ? 'active' : ''}"
                             aria-pressed="${type === 'back'}"
                             onclick="window.handleTypeToggle(${stepIndex}, ${optIndex}, 'back')">${t('unit.back')}</button>
                    </div>
                </div>`;

            // NOTE: 'Drop' and 'Speed' use onchange to prevent re-rendering while typing negative numbers or clearing input
            const f = (opts) => editorField(Object.assign({ stepIndex, optIndex }, opts));
            const inputsHtml = `
                <div class="editor-grid">
                    ${f({ key: 'speed', label: t('field.speed'), value: speed, step: 0.5, min: 0, max: 10,
                         param: B.SPEED, event: 'onchange' })}
                    ${f({ key: 'spin', label: t('field.spin'), value: spin, step: 0.5, min: 0, max: currentMaxSpin,
                         hint: t('unit.max', { n: currentMaxSpin }), hintId: `lbl-spin-${stepIndex}-${optIndex}`,
                         param: B.SPIN, event: 'oninput' })}
                    ${f({ key: 'height', label: t('field.height'), value: ballParams[B.HEIGHT], step: 1, min: -50, max: 100,
                         param: B.HEIGHT, event: 'oninput' })}
                    ${f({ key: 'drop', label: t('field.drop'), value: ballParams[B.DROP], step: 0.5, min: -10, max: 10,
                         hint: t('field.dropHint'), param: B.DROP, event: 'onchange' })}
                    ${f({ key: 'bpm', label: t('field.bpm'), hint: t('field.bpmHint'), title: t('field.bpmHint'),
                         hintWrap: true, value: bpmValue, step: 1, min: 30, max: 90,
                         param: B.FREQ, event: 'oninput' })}
                    ${f({ key: 'reps', label: t('field.reps'), value: ballParams[B.REPS], step: 1, min: 1, max: 200,
                         param: B.REPS, event: 'oninput' })}
                </div>
                ${optIndex === 0 ? `<p class="field-note">${t('field.heightHint')}</p>` : ''}`;

            const isLastBall = tempDrillData.length === 1 && stepOptions.length === 1;

            // Two controls, not five coloured ones. Everything that is not
            // "try this ball" lives behind the same overflow, in one list, so a
            // ball card reads as one object instead of a toolbar with a form
            // attached. Delete keeps its danger ink; nothing is a filled red
            // button any more, and there is no second blue.
            const actionsHtml = `
                <div class="card-actions">
                     <button class="btn-action btn-act-test"
                             onclick="window.handleTestBall(${stepIndex}, ${optIndex})"
                             ${isConnected && isActive ? '' : 'disabled'}>${ICON_TEST}<span>${t('action.test')}</span></button>
                     <details class="ball-more">
                         <summary class="btn-action btn-more" title="${t('editor.more')}" aria-label="${t('editor.more')}">${ICON_MORE}</summary>
                         <div class="ball-more-list">
                             <button class="ball-more-item" onclick="window.handleAddVariant(${stepIndex}, ${optIndex})">${ICON_VARIANT}<span>${t('editor.addVariant')}</span></button>
                             <button class="ball-more-item" onclick="window.handleAddSequenceStep(${stepIndex})">${ICON_PLUS}<span>${t('editor.duplicateBall')}</span></button>
                             <button class="ball-more-item" onclick="window.handleSaveBallAsPreset(${stepIndex}, ${optIndex})">${ICON_STAR}<span>${t('editor.saveBallAsPreset')}</span></button>
                             <button class="ball-more-item danger" onclick="window.handleDeleteBall(${stepIndex}, ${optIndex})"
                                     ${isLastBall ? 'disabled' : ''}>${ICON_TRASH}<span>${t('action.delete')}</span></button>
                         </div>
                     </details>
                </div>
            `;
            
            const label = stepOptions.length > 1 ? `<span class="option-label">${t('editor.variant', { n: optIndex + 1 })}</span>` : '';
            optDiv.innerHTML = label + toggleHtml + inputsHtml + actionsHtml;
            groupDiv.appendChild(optDiv);
        });
        modalBody.appendChild(groupDiv);

        // The menu decides which way to open when it opens, not in CSS: the
        // toolbar sits at the bottom of the card, and a card near the top of
        // the scrollport had its whole 186px menu above the visible area with
        // nothing hit-testable in it.
        groupDiv.querySelectorAll('details.ball-more').forEach((details) => {
            details.addEventListener('toggle', () => onBallMenuToggle(details));
        });
    });

    // --- NEW: Add Button at Bottom of Sequence ---
    const addZone = document.createElement('div');
    addZone.className = 'swap-zone';
    addZone.style.margin = "-10px 0 6px 0";
    addZone.innerHTML = `
        <button class="btn-swap"
                style="color:var(--primary); border-color:var(--primary);"
                onclick="window.handleAddSequenceStep(${tempDrillData.length - 1})"
                title="${t('editor.duplicateLastBall')}"
                aria-label="${t('editor.duplicateLastBall')}">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
        </button>`;
    modalBody.appendChild(addZone);

    // Sitting right under the "+", so "I want another ball" leads here too.
    // The "+" only duplicates the previous ball, which is not what people
    // reaching for it usually want. Same .preset-entry class as the top one:
    // identical action, identical styling.
    const bottomEntry = document.createElement('button');
    bottomEntry.className = 'preset-entry';
    bottomEntry.onclick = () => window.openPresetSheet();
    bottomEntry.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5L2.6 9.4l6.5-.9L12 2.6z"></path>
        </svg>
        <span>${t('editor.addFromPreset')}</span>`;
    modalBody.appendChild(bottomEntry);

    updateEditorConnection();

    // Put the focus back where it was, on the same step. `focusStep` wins when
    // a handler knows the answer (a new card, a duplicated one); otherwise the
    // step the user was working in does. Out of range (a deleted step) falls
    // back to the last card rather than to <body>.
    const wanted = focusStep === null ? activeIndex : focusStep;
    if (wanted >= 0) {
        const groups = document.querySelectorAll('#editor-body .ball-group');
        const target = groups[Math.min(wanted, groups.length - 1)];
        const summary = target && target.querySelector('details.ball-more > summary');
        if (summary) summary.focus({ preventScroll: true });
        if (focusStep !== null && target) target.scrollIntoView({ block: 'nearest' });
    }
}

// --- THE ⋯ MENU ---
//
// A native <details>, so the keyboard and the accessibility tree get it for
// free. What <details> does not do is position itself, close itself, or keep
// a sibling closed: it opens upward unconditionally (a card near the top of
// the scrollport got a menu that was entirely outside it), and it stayed open
// until its own summary was tapped again.

function onBallMenuToggle(details) {
    if (!details.open) return;

    // One menu at a time. Two open menus overlap, and the one behind holds
    // actions the tap was not aimed at.
    document.querySelectorAll('#editor-body details.ball-more[open]').forEach((other) => {
        if (other !== details) other.open = false;
    });

    const list = details.querySelector('.ball-more-list');
    const summary = details.querySelector('summary');
    const body = document.getElementById('editor-body');
    if (!list || !summary || !body) return;

    const s = summary.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const need = list.offsetHeight + 8;
    const roomAbove = s.top - b.top;
    const roomBelow = b.bottom - s.bottom;
    // Downward only when it does not fit above and below is the better side.
    // The list keeps its height either way, so measuring before the flip is
    // honest.
    details.classList.toggle('opens-down', roomAbove < need && roomBelow > roomAbove);

    // Picking the bigger side is not enough when NEITHER side fits: at 320x568
    // the scrollport is 261px and the list is 194px, so a toolbar 80px below the
    // top opens down and its last action ("Eliminar") lands 39px past the fold -
    // outside the only scroller that could bring it back, which makes it
    // unreachable rather than merely cut. Scroll the body the difference;
    // `block: 'nearest'` on an element the user cannot see is a no-op here, and
    // the amount has to be exact. The browser clamps both ends, and the one case
    // this cannot fix is a scrollport shorter than the menu - where nothing can.
    const opensDown = details.classList.contains('opens-down');
    const after = list.getBoundingClientRect();
    const overflow = opensDown ? after.bottom - b.bottom : b.top - after.top;
    if (overflow > 0) body.scrollTop += opensDown ? overflow + 4 : -(overflow + 4);
}

/** Close every open ⋯ menu. `focusBack` is for Escape, not for outside taps. */
export function closeBallMenus(focusBack = false) {
    const openMenus = [...document.querySelectorAll('#editor-body details.ball-more[open]')];
    openMenus.forEach((details) => {
        details.open = false;
        if (focusBack) {
            const summary = details.querySelector('summary');
            if (summary) summary.focus({ preventScroll: true });
        }
    });
    return openMenus.length;
}

// A tap anywhere else dismisses the menu. It used to stay open, so the next
// tap on the middle of the card landed on "+ Variant" or "Save as preset".
document.addEventListener('click', (event) => {
    document.querySelectorAll('#editor-body details.ball-more[open]').forEach((details) => {
        if (!details.contains(event.target)) details.open = false;
    });
});

// Escape is handled in exactly one place (settingsUi.js), which cannot import
// this module without a cycle. It says "dismiss the editor's open menu" and
// this is what that means. The ordering matters: one Escape must not also
// close the screen underneath.
document.addEventListener('editor-dismiss', () => { closeBallMenus(true); });

function bindRandomToggle() {
    const chk = document.getElementById('chk-drill-random');
    if (chk && !chk.dataset.dirtyBound) {
        chk.dataset.dirtyBound = '1';
        chk.addEventListener('change', markDirty);
    }
}

/**
 * Test needs the robot. Both Test controls are disabled without one - the
 * per-ball button always was - and the reason is written above them: on a
 * phone a dim button explains nothing, and a tap that does nothing is worse.
 */
function updateEditorConnection() {
    const connected = !!bleState.isConnected;
    const note = document.getElementById('editor-conn-note');
    if (note) {
        note.hidden = connected;
        note.textContent = connected ? '' : t('editor.connectToTest');
    }
    const combo = document.querySelector('#editor-modal .btn-test-combo');
    if (combo) combo.disabled = !connected;
}

document.addEventListener('connection-changed', () => {
    if (tempDrillData) updateEditorConnection();
});

/**
 * The balls "Test drill" fires: one variant picked at random per step, and the
 * same optional shuffle over the step order the runner applies (runner.js,
 * drawRound). It used to take variant 1 always and ignore the order toggle,
 * so testing a variant drill proved one variant in fixed order. Inactive steps
 * are skipped. Pure apart from Math.random, which is why the suite can stub it.
 */
export function stepsForTest(steps, shuffle = false) {
    if (!Array.isArray(steps)) return [];
    let sequence = steps;
    if (shuffle && steps.length > 1) {
        sequence = [...steps];
        for (let i = sequence.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
        }
    }
    return sequence
        .filter((stepOptions) => (stepOptions[0][6] === undefined ? 1 : stepOptions[0][6]) !== 0)
        .map((stepOptions) => stepOptions[Math.floor(Math.random() * stepOptions.length)]);
}

// --- HANDLERS ---

// The editor is the one surface that stays open across a language change, so
// it redraws itself. `tempDrillData` is the same "is it open" signal
// closeEditor() already relies on; a closed editor has nothing to redraw and
// rebuilding it would throw away the user's scroll position for nothing.
document.addEventListener('locale-changed', () => {
    if (tempDrillData) renderEditor();
});

/**
 * One press of a field's − or +. The step, the floor and the ceiling come from
 * the input's own attributes, so there is one definition of each and no second
 * copy to drift; then the existing handler clamps and converts (bpm -> freq,
 * speed -> spin limit) exactly as typing would.
 */
window.handleFieldStep = (stepIdx, optIdx, paramIdx, dir) => {
    if (!tempDrillData || !tempDrillData[stepIdx] || !tempDrillData[stepIdx][optIdx]) return;
    const key = FIELD_KEYS[paramIdx];
    const input = key && document.getElementById(`inp-${key}-${stepIdx}-${optIdx}`);
    if (!input) return;

    const ball = tempDrillData[stepIdx][optIdx];
    const step = parseFloat(input.step) || 1;
    const min = input.min === '' ? -Infinity : parseFloat(input.min);
    const max = input.max === '' ? Infinity : parseFloat(input.max);
    const shown = paramIdx === B.FREQ ? freqToBpm(ball[B.FREQ]) : ball[paramIdx];
    const value = parseFloat(input.value);
    const base = Number.isFinite(value) ? value : (Number(shown) || 0);
    // Two decimals: 0.1 steps of a float would otherwise show 4.300000000000001.
    const next = clamp(Math.round((base + dir * step) * 100) / 100, min, max);
    input.value = next;
    window.handleEditorInput(stepIdx, optIdx, paramIdx, next, input);
};

window.handleScatterChange = (stepIdx, value, el = null) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][0]; // Scatter applies to the first ball (group level)

    let val = parseFloat(value);
    if(isNaN(val)) val = 0;

    const maxAllowed = maxScatterFor(ball[3]);
    if (val > maxAllowed) {
        val = maxAllowed;
        showToast(t('toast.scatterLimit', { n: val }));
    }

    ball[10] = clamp(val, 0, maxAllowed);
    // Write the clamped value back instead of rebuilding the body. This fires
    // during the blur that precedes the next tap, so the old render replaced
    // the DOM under the finger: the tap was swallowed, focus fell to <body>
    // and the list jumped back to the top.
    const input = el || document.getElementById(`inp-scatter-${stepIdx}`);
    if (input) input.value = ball[10];
    markDirty();
};

window.handleEditorInput = (stepIdx, optIdx, paramIdx, value, el = null) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][optIdx];
    let val = parseFloat(value);
    if(isNaN(val)) val = 0;

    if (paramIdx === B.FREQ) {
        ball[paramIdx] = bpmToFreq(val);
    }
    else if (paramIdx === B.DROP) {
        ball[paramIdx] = clamp(val, -10, 10);
        // The drop point and the scatter share the same 20 units of table. The
        // dependent control is patched in place, like speed -> spin below;
        // this used to re-render the whole editor.
        const maxAllowed = maxScatterFor(ball[B.DROP]);
        if ((ball[B.SCATTER] || 0) > maxAllowed) ball[B.SCATTER] = maxAllowed;
        const scatterInput = document.getElementById(`inp-scatter-${stepIdx}`);
        if (scatterInput) {
            scatterInput.max = maxAllowed;
            scatterInput.value = ball[B.SCATTER] || 0;
        }
        if (el && el.value !== String(ball[B.DROP])) el.value = ball[B.DROP];
        markDirty();
        return;
    }
    else {
        ball[paramIdx] = val;
    }

    if (paramIdx === B.SPEED) {
        const maxAllowed = maxSpinFor(val);
        if (ball[B.SPIN] > maxAllowed) ball[B.SPIN] = maxAllowed;

        const spinInput = document.getElementById(`inp-spin-${stepIdx}-${optIdx}`);
        const spinLabel = document.getElementById(`lbl-spin-${stepIdx}-${optIdx}`);
        if (spinInput) { spinInput.max = maxAllowed; spinInput.value = ball[B.SPIN]; }
        if (spinLabel) spinLabel.textContent = t('unit.max', { n: maxAllowed });
    }

    if (paramIdx === B.SPEED || paramIdx === B.SPIN) {
        const res = calculateRPMs(ball[B.SPEED], ball[B.SPIN], ball[B.TYPE]);
        ball[B.TOP] = res.top; ball[B.BOT] = res.bot;
    }

    markDirty();
};

/**
 * Open the preset editor pre-filled from a ball already in this drill, so a
 * ball you have tuned by hand can be promoted to a reusable recipe.
 */
window.handleSaveBallAsPreset = (stepIdx, optIdx) => {
    if (!tempDrillData || !tempDrillData[stepIdx] || !tempDrillData[stepIdx][optIdx]) return;

    const ball = tempDrillData[stepIdx][optIdx].slice();
    if (ball[B.SPEED] === undefined) {
        const rev = reverseCalculate(ball[B.TOP], ball[B.BOT]);
        ball[B.SPEED] = clamp(rev.speed, 0, 10);
        ball[B.SPIN] = clamp(rev.spin, 0, 10);
        ball[B.TYPE] = rev.type;
    }
    // Scatter only makes sense for a single-variant step, which a preset is.
    if (!isMultiVariant(tempDrillData[stepIdx])) ball[B.SCATTER] = ball[B.SCATTER] || 0;
    else ball[B.SCATTER] = 0;

    window.openPresetEditor(null, ball);
};

window.handleTypeToggle = (stepIdx, optIdx, newType) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][optIdx];
    if(ball[B.TYPE] === newType) return;
    ball[B.TYPE] = newType;
    const res = calculateRPMs(ball[B.SPEED], ball[B.SPIN], ball[B.TYPE]);
    ball[B.TOP] = res.top; ball[B.BOT] = res.bot;
    markDirty();
    renderEditor();
};

window.handleSwapSteps = (idxA, idxB) => {
    if (!tempDrillData) return;
    [tempDrillData[idxA], tempDrillData[idxB]] = [tempDrillData[idxB], tempDrillData[idxA]];
    markDirty();
    renderEditor();
};

window.handleToggleBallActive = (stepIdx) => {
    if (!tempDrillData) return;
    const currentVal = tempDrillData[stepIdx][0][B.ACTIVE] === undefined ? 1 : tempDrillData[stepIdx][0][B.ACTIVE];
    tempDrillData[stepIdx].forEach(opt => opt[B.ACTIVE] = currentVal === 1 ? 0 : 1);
    markDirty();
    renderEditor();
};

window.handleAddSequenceStep = (sourceStepIndex) => {
    const fullStepClone = JSON.parse(JSON.stringify(tempDrillData[sourceStepIndex]));
    tempDrillData.splice(sourceStepIndex + 1, 0, fullStepClone);
    markDirty();
    // The new card is appended below the fold of a long drill; say where it
    // went instead of leaving the user at the top with no visible change.
    renderEditor(sourceStepIndex + 1);
};

window.handleAddVariant = (stepIndex, sourceOptIndex) => {
    const baseConfig = JSON.parse(JSON.stringify(tempDrillData[stepIndex][sourceOptIndex]));
    tempDrillData[stepIndex].push(baseConfig);
    markDirty();
    renderEditor(stepIndex);
};

window.handleDeleteBall = (stepIdx, optIdx) => {
    if (tempDrillData.length <= 1 && tempDrillData[0].length <= 1) {
        showToast(t('toast.cannotDeleteLastBall')); return;
    }

    // Keep what was removed so one tap can put it back. There is no confirm
    // here on purpose: the edit lives in tempDrillData until Save, but closing
    // the editor to undo a delete also throws away everything else typed.
    //
    // The toast outlives the editor, so the undo captures WHICH drill it came
    // from: the module-level `tempDrillData` is replaced by every openEditor(),
    // and splicing into it later used to insert this ball into whatever drill
    // happened to be open - including a factory one. Both the key and the array
    // object have to still be the same, or the tap does nothing.
    const ownerKey = editingDrillKey;
    const ownerData = tempDrillData;
    const removed = tempDrillData[stepIdx].splice(optIdx, 1)[0];
    const stepGone = tempDrillData[stepIdx].length === 0;
    if (stepGone) tempDrillData.splice(stepIdx, 1);
    markDirty();
    renderEditor(Math.min(stepIdx, tempDrillData.length - 1));

    showToast(t('toast.ballDeleted'), {
        label: t('action.undo'),
        onClick: () => {
            if (!tempDrillData || tempDrillData !== ownerData || editingDrillKey !== ownerKey) return;
            const ball = JSON.parse(JSON.stringify(removed));
            if (stepGone) {
                tempDrillData.splice(Math.min(stepIdx, tempDrillData.length), 0, [ball]);
            } else if (tempDrillData[stepIdx]) {
                tempDrillData[stepIdx].splice(Math.min(optIdx, tempDrillData[stepIdx].length), 0, ball);
            } else {
                tempDrillData.splice(Math.min(stepIdx, tempDrillData.length), 0, [ball]);
            }
            markDirty();
            renderEditor(Math.min(stepIdx, tempDrillData.length - 1));
        }
    });
};

window.handleSaveAsDrill = () => {
    selectedSaveCat = 'custom-a';
    const nameInput = document.getElementById('save-name');
    if (nameInput) nameInput.value = '';
    
    const switchEl = document.getElementById('save-cat-switch');
    if(switchEl) {
        Array.from(switchEl.children).forEach(c => c.classList.remove('active'));
        if(switchEl.children[0]) switchEl.children[0].classList.add('active');
    }

    document.getElementById('save-as-modal').classList.add('open');
    setTimeout(() => { if(nameInput) nameInput.focus(); }, 100);
};

window.closeSaveAsModal = () => {
    document.getElementById('save-as-modal').classList.remove('open');
};

window.selectSaveCategory = (val, btn) => {
    selectedSaveCat = val;
    const parent = btn.parentElement;
    Array.from(parent.children).forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
};

window.performSaveAs = () => {
    const newName = document.getElementById('save-name').value.trim();
    if(!newName) { showToast(t('toast.enterAName')); return; }
    if (newName.length > 40) { showToast(t('toast.nameTooLong')); return; }

    const targetCat = selectedSaveCat;
    if (userCustomDrills[targetCat].length >= 100) { 
            showToast(t('toast.bankFullMax100')); return; 
    }

    const catChar = targetCat.split('-')[1].toUpperCase(); 
    const newKey = `cust_${catChar}_${drillKeyName(newName)}_${Date.now()}`;
    userCustomDrills[targetCat].push({ name: newName, key: newKey });

    // A custom drill's base is level 1, whatever level of the source was open.
    // Copying a factory level 2 into level 2 of a custom drill used to create a
    // drill that looked empty and could not be played from the star control.
    const chk = document.getElementById('chk-drill-random');
    currentDrills[newKey] = {
        1: JSON.parse(JSON.stringify(tempDrillData)),
        2: [],
        3: [],
        random: chk ? chk.checked : false
    };
    saveDrillsToStorage(); 
    localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));

    window.closeSaveAsModal();
    closeEditor();
    openEditor(newKey);
    document.dispatchEvent(new CustomEvent('drills-updated'));
    
    const tabBtn = document.querySelector(`.tab-btn[onclick*="${targetCat}"]`);
    if (tabBtn) switchTab(targetCat, tabBtn);
    showToast(t('toast.savedTo', { bank: catChar }));
};

window.handleDeleteDrill = () => {
    if (!editingDrillKey || !editingDrillKey.startsWith('cust_')) return;
    if (!confirm(t('confirm.deleteDrill'))) return;

    const removedKey = editingDrillKey;
    const parts = editingDrillKey.split('_');
    const catKey = `custom-${parts[1].toLowerCase()}`;
    if (userCustomDrills[catKey]) {
        userCustomDrills[catKey] = userCustomDrills[catKey].filter(d => d.key !== removedKey);
    }

    delete currentDrills[removedKey];
    saveDrillsToStorage();
    localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));

    closeEditor();
    showToast(t('toast.drillDeleted'));
    // The key travels with the event so a favourite can be retired with the
    // drill it pointed at. Pruning "any key that no longer resolves" would be
    // wrong: an import rebuilds custom_data, and a favourite is allowed to
    // outlive a drill that a restore or a re-import may bring back.
    document.dispatchEvent(new CustomEvent('drills-updated', { detail: { removed: removedKey } }));
};

window.handleRenameDrill = () => {
    if (!editingDrillKey || !editingDrillKey.startsWith('cust_')) return;
    
    const nameEl = document.getElementById('editor-drill-name');
    const currentName = nameEl ? nameEl.textContent : t('drill.newDrill');
    
    const newName = prompt(t('prompt.renameDrill'), currentName);
    if (!newName || newName === currentName) return;
    if (newName.length > 40) { showToast(t('toast.nameTooLong')); return; }

    const parts = editingDrillKey.split('_'); 
    const catChar = parts[1]; 
    const catListKey = `custom-${catChar.toLowerCase()}`;
    const newKey = `cust_${catChar}_${drillKeyName(newName)}_${Date.now()}`;

    const list = userCustomDrills[catListKey];
    const entry = list.find(d => d.key === editingDrillKey);
    
    if (entry) {
        const previousKey = editingDrillKey;
        entry.name = newName;
        entry.key = newKey;
        currentDrills[newKey] = currentDrills[previousKey];
        delete currentDrills[previousKey];

        editingDrillKey = newKey;
        localStorage.setItem('custom_data', JSON.stringify(userCustomDrills)); 
        saveDrillsToStorage(); 
        updateTitleDisplay(newKey);
        showToast(t('toast.renamed'));
        // The key moved. Anything holding the old one has to move with it: the
        // favourite is the only thing that does, and it cannot be reached from
        // here without an import cycle, so it listens for this event.
        document.dispatchEvent(new CustomEvent('drill-renamed', { detail: { from: previousKey, to: newKey } }));
        document.dispatchEvent(new CustomEvent('drills-updated'));
    }
};

function updateTitleDisplay(key) {
    let displayName = key;
    let isCustom = false;
    
    if (key.startsWith('cust_')) {
        isCustom = true;
        const parts = key.split('_');
        if (parts.length >= 3) {
           const catKey = `custom-${parts[1].toLowerCase()}`;
           const entry = userCustomDrills[catKey]?.find(d => d.key === key);
           displayName = entry ? entry.name : key.replace(/^cust_[A-C]_/, '');
        }
    } else if (key.startsWith('ai_')) {
        // An AI drill is named after the sentence that built it, and the name
        // lives in nova_ai_drills. The key is a clock stamp plus a random
        // suffix, so drillDisplayName() would title the editor with gibberish
        // ("Ai Lx2 Abc9") directly above the drill's real steps. Not renameable
        // here - that is what "Move to Custom A/B/C" is for.
        displayName = getAiDrill(key)?.name || drillDisplayName(key);
    } else {
        displayName = drillDisplayName(key);
    }
    
    const nameEl = document.getElementById('editor-drill-name');
    const iconEl = document.getElementById('editor-drill-edit-icon');
    const container = document.querySelector('#editor-modal .title-container');

    if(nameEl) nameEl.textContent = displayName;

    if (container) {
        // The control is a <button>, and its name has to say what tapping it
        // does without losing the visible name: "Renombrar Mi drill" contains
        // "Mi drill", which is what a voice-control user says.
        container.disabled = !isCustom;
        if (isCustom) {
            const label = t('a11y.renameDrillName', { name: displayName });
            container.setAttribute('aria-label', label);
            container.title = label;
        } else {
            container.setAttribute('aria-label', displayName);
            container.removeAttribute('title');
        }
    }

    if(isCustom) {
        if(iconEl) iconEl.style.display = 'inline-block';
        if(container) {
            container.style.pointerEvents = 'auto';
            container.onclick = () => window.handleRenameDrill();
        }
    } else {
        if(iconEl) iconEl.style.display = 'none';
        if(container) {
            container.style.pointerEvents = 'none';
            container.onclick = null;
        }
    }
}

/**
 * The ball as it will actually be sent: the editor's stored numbers, with the
 * star level, the mirror, the robot square and the table trim applied exactly
 * as the runner does, through the same `playbackBall()`. `Test` used to fire
 * the stored array, which meant testing from position 8 proved nothing about
 * the drill you were about to play - and it used to apply the modifiers with
 * its own copy of the chain, which is how Test and the run drift apart.
 */
function ballForRobot(ball) {
    return playbackBall(ball, getPlaybackContext({ stars: editingStars }));
}

/**
 * The scatter walk, applied AFTER `ballForRobot()` - the same order, and the
 * same walk, as `drawRound()` in runner.js: a scattered ball is played at a
 * random drop inside `drop ± scatter`, in half-unit steps, and the table's ±10
 * is still the limit.
 *
 * It is one function here because it used to be copy-pasted into the drill
 * Test and simply missing from the single-ball Test, so the one control that
 * shows you a single ball never showed you the scatter - it fired the nominal
 * drop.
 *
 * (runner.js repeats this walk inline; it is the same arithmetic, and moving
 * it to one shared helper is a change to that file's chain, not to this one.)
 */
function walkedScatter(ball) {
    const scatter = ball[B.SCATTER] || 0;
    if (scatter <= 0) return ball;
    const currentDrop = ball[B.DROP];
    const steps = Math.floor((scatter * 2) / 0.5);
    if (steps <= 0) return ball;
    const randomStep = Math.floor(Math.random() * (steps + 1));
    ball[B.DROP] = clamp(currentDrop - scatter + randomStep * 0.5, -10, 10);
    return ball;
}

window.handleTestBall = async (stepIdx, optIdx) => {
    if (!bleState.isConnected) { showToast(t('toast.notConnected')); return; }
    if (!tempDrillData || !tempDrillData[stepIdx] || !tempDrillData[stepIdx][optIdx]) return;
    const d = walkedScatter(ballForRobot(tempDrillData[stepIdx][optIdx]));
    const packed = packBall(d[0], d[1], d[2], d[3], d[4], 1);
    await startEditorTest([buildPacket([packed], { mode: 1, repetitions: 1 })], t('toast.testBallFired'));
};

window.handleTestCombo = async () => {
    if (!bleState.isConnected) { showToast(t('toast.notConnected')); return; }
    if (!tempDrillData || tempDrillData.length === 0) return;

    // The drill you are about to play, not variant 1 in stored order: one
    // random variant per step, and the same shuffle the runner applies when
    // the order toggle is on (runner.js, drawRound).
    const chk = document.getElementById('chk-drill-random');
    const chosenBalls = stepsForTest(tempDrillData, !!(chk && chk.checked));

    const balls = [];
    chosenBalls.forEach((chosen) => {
        const d = walkedScatter(ballForRobot(chosen));
        balls.push(packBall(d[0], d[1], d[2], d[3], d[4], 1));
    });
    if (balls.length === 0) { showToast(t('toast.noActiveBalls')); return; }
    // The robot takes 9 balls at a time: split a longer drill exactly like the
    // runner does and send the next packet on each DONE.
    const packets = splitPackets(balls, MAX_BALLS_PER_PACKET)
        .map(chunk => buildPacket(chunk, { mode: 1, repetitions: 1 }));
    await startEditorTest(packets, t('toast.testingDrill'));
};

window.handleShareDrill = async () => {
    if (!editingDrillKey || !tempDrillData) return;
    let drillName = t('drill.sharedDrill');
    const nameEl = document.getElementById('editor-drill-name');
    if(nameEl) drillName = nameEl.textContent;

    const payload = {
        name: drillName,
        level: editingLevel,
        params: tempDrillData,
        random: document.getElementById('chk-drill-random')?.checked || false
    };

    const btn = document.querySelector('.btn-header-share');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<span style="font-size:10px">...</span>'; 
    btn.disabled = true;

    try {
        const code = await uploadDrill(payload);
        if (navigator.clipboard && navigator.clipboard.writeText) {
             await navigator.clipboard.writeText(code);
             alert(t('alert.shareSuccess', { code }));
        } else {
             prompt(t('prompt.shareCopy'), code);
        }
    } catch (e) {
        console.error("Share Error:", e);
        showToast(t('toast.shareFailed'));
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
};