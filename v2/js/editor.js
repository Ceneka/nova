import { currentDrills, userCustomDrills, saveDrillsToStorage, resolveDrillLevel } from './state.js';
import {
    B, LIMITS, calculateRPMs, reverseCalculate, makeBall, normalizeBall,
    bpmToFreq, freqToBpm, maxSpinFor, maxScatterFor, isMultiVariant, applyStarLevel
} from './ball.js';
import { MAX_STEPS_PER_DRILL, getPresetById, buildVariantStep, buildSequenceSteps, buildSingleBall, presetDisplayName } from './presets.js';
import { sendPacket, packBall, bleState } from './bluetooth.js';
import { showToast, clamp, toggleBodyScroll, drillKeyName } from './utils.js';
import { t, drillDisplayName } from './i18n.js';
import { uploadDrill } from './cloud.js';
import { updateAiDrillSteps } from './aiStore.js';
import { applyRobotPosition, getRobotPosition } from './robotPosition.js';

// --- Local State ---
let tempDrillData = null;
let editingDrillKey = null;
// The level being edited and the star modifier are resolved once on open. A
// custom drill has only level 1, so opening it at "level 3" edits level 1 and
// plays it with three stars; a factory drill opens the hand-tuned level.
let editingLevel = 1;
let editingStars = 1;
let selectedSaveCat = 'custom-a'; 

// --- Public Module Functions ---

export function openEditor(key) {
    editingDrillKey = key;
    updateTitleDisplay(key);

    const chk = document.getElementById('chk-drill-random');
    if (chk) chk.checked = !!(currentDrills[key] && currentDrills[key].random);

    const resolved = resolveDrillLevel(key);
    editingLevel = resolved.level;
    editingStars = resolved.stars;

    if (resolved.steps) {
        tempDrillData = JSON.parse(JSON.stringify(resolved.steps));
    } else {
        tempDrillData = [[makeBall({ speed: 5, spin: 2, type: 'top', height: 50, drop: 0, bpm: 60, reps: 1 })]];
    }

    renderEditor();

    const btnDel = document.querySelector('.btn-delete-drill');
    if(btnDel) {
        btnDel.disabled = !key.startsWith('cust_');
        btnDel.style.opacity = key.startsWith('cust_') ? '1' : '0.5';
    }

    document.getElementById('editor-modal').classList.add('open');
    toggleBodyScroll(true);
}

export function closeEditor() {
    document.getElementById('editor-modal').classList.remove('open');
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
    syncDrillContext();
    toggleBodyScroll(false);
}

export function saveDrillChanges() {
    if (!editingDrillKey || !tempDrillData) return;

    const chk = document.getElementById('chk-drill-random');
    if (chk) currentDrills[editingDrillKey].random = chk.checked;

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
        currentDrills[editingDrillKey][editingLevel] = tempDrillData;
        saveDrillsToStorage();
    }

    closeEditor();
    showToast(t('toast.configSaved'));
    document.dispatchEvent(new CustomEvent('drills-updated'));
}

// --- CORE PHYSICS LOGIC ---
// calculateRPMs / reverseCalculate now live in js/ball.js so the preset engine
// and the CSV exporter all use one implementation.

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

function renderEditor() {
    const modalBody = document.getElementById('editor-body');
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
    // firing something other than the drill on screen.
    const displayStars = editingLevel > 1 && editingStars === 1 ? editingLevel : editingStars;
    const context = document.createElement('div');
    context.className = 'editor-context';
    context.textContent = t('editor.playingFrom', {
        stars: '\u2605'.repeat(displayStars),
        position: t(`position.${getRobotPosition()}`)
    });
    modalBody.appendChild(context);

    tempDrillData.forEach((stepOptions, stepIndex) => {
        const isActive = stepOptions[0][6] === undefined ? 1 : stepOptions[0][6];

        if (stepIndex > 0) {
            const swapDiv = document.createElement('div');
            swapDiv.className = 'swap-zone';
            swapDiv.innerHTML = `<button class="btn-swap" onclick="window.handleSwapSteps(${stepIndex - 1}, ${stepIndex})" title="${t('a11y.dragToReorder')}">⇅</button>`;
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
                <input type="number" inputmode="decimal"
                       value="${currentScatter}"
                       step="0.5" min="0" max="${maxScatter}"
                       onchange="window.handleScatterChange(${stepIndex}, this.value)">
            </label>` : '';

        groupDiv.innerHTML = `
            <div class="group-title">
                <div class="group-id">
                    <span class="ball-index">${t('editor.ball', { n: stepIndex + 1 })}</span>
                    <button type="button" class="ball-toggle ${isActive ? 'active' : ''}"
                            role="switch" aria-checked="${isActive ? 'true' : 'false'}"
                            title="${t('action.off')} / ${t('action.on')}"
                            onclick="window.handleToggleBallActive(${stepIndex})">
                        <span class="toggle-switch"></span>
                    </button>
                </div>
                ${scatterHtml}
            </div>`;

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
            const toggleHtml = `
                <div class="spin-row">
                    <span class="spin-label">${t('editor.rotation')}</span>
                    <div class="spin-capsule">
                        <div class="sc-opt ${type === 'top' ? 'active' : ''}"
                             onclick="window.handleTypeToggle(${stepIndex}, ${optIndex}, 'top')">${t('unit.top')}</div>
                        <div class="sc-opt ${type === 'back' ? 'active' : ''}"
                             onclick="window.handleTypeToggle(${stepIndex}, ${optIndex}, 'back')">${t('unit.back')}</div>
                    </div>
                </div>`;

            // NOTE: 'Drop' and 'Speed' use onchange to prevent re-rendering while typing negative numbers or clearing input
            const inputsHtml = `
                <div class="editor-grid">
                    <div class="editor-field">
                        <div class="field-header"><label>${t('field.speed')}</label></div>
                        <input type="number" inputmode="decimal" id="inp-speed-${stepIndex}-${optIndex}" value="${speed}" step="0.5" min="0" max="10"
                            onchange="window.handleEditorInput(${stepIndex}, ${optIndex}, ${B.SPEED}, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>${t('field.spin')}</label><span class="range-hint" id="lbl-spin-${stepIndex}-${optIndex}">${t('unit.max', { n: currentMaxSpin })}</span></div>
                        <input type="number" inputmode="decimal" id="inp-spin-${stepIndex}-${optIndex}" value="${spin}" step="0.5" min="0" max="${currentMaxSpin}"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, ${B.SPIN}, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>${t('field.height')}</label></div>
                        <input type="number" inputmode="decimal" value="${ballParams[B.HEIGHT]}" step="1" min="-50" max="100"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, ${B.HEIGHT}, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>${t('field.drop')}</label><span class="range-hint">${t('field.dropHint')}</span></div>
                        <input type="number" inputmode="decimal" value="${ballParams[B.DROP]}" step="0.5" min="-10" max="10"
                            onchange="window.handleEditorInput(${stepIndex}, ${optIndex}, ${B.DROP}, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>${t('field.bpm')}</label></div>
                        <input type="number" inputmode="decimal" value="${bpmValue}" step="1" min="30" max="90"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, ${B.FREQ}, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>${t('field.reps')}</label></div>
                        <input type="number" inputmode="decimal" value="${ballParams[B.REPS]}" step="1" min="1" max="200"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, ${B.REPS}, this.value)">
                    </div>
                </div>`;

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
    });

    // --- NEW: Add Button at Bottom of Sequence ---
    const addZone = document.createElement('div');
    addZone.className = 'swap-zone';
    addZone.style.margin = "-10px 0 6px 0";
    addZone.innerHTML = `
        <button class="btn-swap"
                style="color:var(--primary); border-color:var(--primary); width:32px; height:32px;"
                onclick="window.handleAddSequenceStep(${tempDrillData.length - 1})"
                title="${t('editor.duplicateLastBall')}">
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
}

// --- HANDLERS ---

// The editor is the one surface that stays open across a language change, so
// it redraws itself. `tempDrillData` is the same "is it open" signal
// closeEditor() already relies on; a closed editor has nothing to redraw and
// rebuilding it would throw away the user's scroll position for nothing.
document.addEventListener('locale-changed', () => {
    if (tempDrillData) renderEditor();
});

window.handleScatterChange = (stepIdx, value) => {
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
    renderEditor();
};

window.handleEditorInput = (stepIdx, optIdx, paramIdx, value) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][optIdx];
    let val = parseFloat(value);
    if(isNaN(val)) val = 0;

    if (paramIdx === B.FREQ) {
        ball[paramIdx] = bpmToFreq(val);
    }
    else if (paramIdx === B.DROP) {
        ball[paramIdx] = clamp(val, -10, 10);

        // The drop point and the scatter share the same 20 units of table.
        const maxAllowed = maxScatterFor(ball[B.DROP]);
        if ((ball[B.SCATTER] || 0) > maxAllowed) ball[B.SCATTER] = maxAllowed;
        renderEditor();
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
    renderEditor();
};

window.handleSwapSteps = (idxA, idxB) => {
    if (!tempDrillData) return;
    [tempDrillData[idxA], tempDrillData[idxB]] = [tempDrillData[idxB], tempDrillData[idxA]];
    renderEditor(); 
};

window.handleToggleBallActive = (stepIdx) => {
    if (!tempDrillData) return;
    const currentVal = tempDrillData[stepIdx][0][B.ACTIVE] === undefined ? 1 : tempDrillData[stepIdx][0][B.ACTIVE];
    tempDrillData[stepIdx].forEach(opt => opt[B.ACTIVE] = currentVal === 1 ? 0 : 1);
    renderEditor();
};

window.handleAddSequenceStep = (sourceStepIndex) => {
    const fullStepClone = JSON.parse(JSON.stringify(tempDrillData[sourceStepIndex]));
    tempDrillData.splice(sourceStepIndex + 1, 0, fullStepClone);
    renderEditor();
};

window.handleAddVariant = (stepIndex, sourceOptIndex) => {
    const baseConfig = JSON.parse(JSON.stringify(tempDrillData[stepIndex][sourceOptIndex]));
    tempDrillData[stepIndex].push(baseConfig);
    renderEditor();
};

window.handleDeleteBall = (stepIdx, optIdx) => {
    if (tempDrillData.length <= 1 && tempDrillData[0].length <= 1) {
        showToast(t('toast.cannotDeleteLastBall')); return;
    }
    tempDrillData[stepIdx].splice(optIdx, 1);
    if (tempDrillData[stepIdx].length === 0) tempDrillData.splice(stepIdx, 1);
    renderEditor();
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

    const parts = editingDrillKey.split('_');
    const catKey = `custom-${parts[1].toLowerCase()}`;
    if (userCustomDrills[catKey]) {
        userCustomDrills[catKey] = userCustomDrills[catKey].filter(d => d.key !== editingDrillKey);
    }

    delete currentDrills[editingDrillKey];
    saveDrillsToStorage();
    localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));

    closeEditor();
    showToast(t('toast.drillDeleted'));
    document.dispatchEvent(new CustomEvent('drills-updated'));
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
        entry.name = newName;
        entry.key = newKey;
        currentDrills[newKey] = currentDrills[editingDrillKey];
        delete currentDrills[editingDrillKey];

        editingDrillKey = newKey;
        localStorage.setItem('custom_data', JSON.stringify(userCustomDrills)); 
        saveDrillsToStorage(); 
        updateTitleDisplay(newKey);
        showToast(t('toast.renamed'));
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
    } else {
        displayName = drillDisplayName(key);
    }
    
    const nameEl = document.getElementById('editor-drill-name');
    const iconEl = document.getElementById('editor-drill-edit-icon');
    const container = document.querySelector('#editor-modal .title-container');

    if(nameEl) nameEl.textContent = displayName;
    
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
 * star level and the robot square applied exactly as the runner does. `Test`
 * used to fire the stored array, which meant testing from position 8 proved
 * nothing about the drill you were about to play.
 */
function ballForRobot(ball) {
    return applyRobotPosition(applyStarLevel(ball, editingStars), getRobotPosition());
}

window.handleTestBall = async (stepIdx, optIdx) => {
    if (!bleState.isConnected) { showToast(t('toast.notConnected')); return; }
    const d = ballForRobot(tempDrillData[stepIdx][optIdx]);
    const ballData = packBall(d[0], d[1], d[2], d[3], d[4], 1); 
    const buffer = new ArrayBuffer(31); 
    const view = new DataView(buffer);
    view.setUint8(0, 0x81); view.setUint16(1, 28, true); 
    view.setUint8(3, 1);
    view.setUint16(4, 1, true); 
    view.setUint8(6, 0);
    new Uint8Array(buffer).set(ballData, 7);
    try { await sendPacket(new Uint8Array(buffer)); showToast(t('toast.testBallFired')); } 
    catch (e) { console.error(e); showToast(t('toast.testFailed')); }
};

window.handleTestCombo = async () => {
    if (!bleState.isConnected) { showToast(t('toast.notConnected')); return; }
    if (!tempDrillData || tempDrillData.length === 0) return;
    const balls = [];
    tempDrillData.forEach(stepOptions => {
        if (stepOptions[0][6] === 0) return;
        const chosen = stepOptions[0]; 
        const d = ballForRobot(chosen);
        
        // --- SCATTER LOGIC FOR TEST COMBO ---
        const scatter = d[10] || 0;
        if (scatter > 0) {
            const currentDrop = d[3];
            const minDrop = currentDrop - scatter;
            const maxDrop = currentDrop + scatter;
            const span = maxDrop - minDrop;
            const steps = Math.floor(span / 0.5);
            if (steps > 0) {
                 const randomStep = Math.floor(Math.random() * (steps + 1));
                 d[3] = clamp(minDrop + (randomStep * 0.5), -10, 10);
            }
        }
        
        balls.push(packBall(d[0], d[1], d[2], d[3], d[4], 1));
    });
    if (balls.length === 0) { showToast(t('toast.noActiveBalls')); return; }
    const totalLen = 7 + (balls.length * 24);
    const buffer = new ArrayBuffer(totalLen);
    const view = new DataView(buffer);
    const uint8 = new Uint8Array(buffer);
    view.setUint8(0, 0x81); view.setUint16(1, 4 + (balls.length * 24), true); 
    view.setUint8(3, 1);
    view.setUint16(4, 1, true); 
    view.setUint8(6, 0);
    let offset = 7;
    balls.forEach(b => { uint8.set(b, offset); offset += 24; });
    try { await sendPacket(uint8); showToast(t('toast.testingDrill')); } 
    catch (e) { console.error(e); showToast(t('toast.testFailed')); }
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