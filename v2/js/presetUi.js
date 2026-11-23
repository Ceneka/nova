import { B, LIMITS, freqToBpm, maxSpinFor, maxScatterFor, normalizeSpin } from './ball.js';
import { t, axisLabel } from './i18n.js';
import {
    MAX_STEPS_PER_DRILL, getPresets, getPresetById, addPreset, updatePreset, deletePreset,
    resetPresetsToDefaults, normalizePreset, presetBallCount, presetDisplayName,
    standardPlacements, standardDepths, SERVE_DEPTHS,
    serializePresetsToJSON, serializePresetsToCSV, parsePresetsAuto, mergePresets, describePreset
} from './presets.js';
import { showToast, clamp } from './utils.js';

// Stroke-based, never fill-based: a filled multi-subpath icon renders as a
// solid blob under the default nonzero fill rule, which is how the original
// delete glyph ended up unreadable.
const ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3.5 6h17"></path>' +
    '<path d="M8.7 6V4.3A1.3 1.3 0 0 1 10 3h4a1.3 1.3 0 0 1 1.3 1.3V6"></path>' +
    '<path d="M18.4 6l-.85 13.1a2 2 0 0 1-2 1.9H8.45a2 2 0 0 1-2-1.9L5.6 6"></path>' +
    '<path d="M10 10.5v6"></path><path d="M14 10.5v6"></path>' +
    '</svg>';

const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"></path></svg>';

/**
 * How much room is left in the drill currently open behind the sheet.
 * Kept in sync by the 'drill-editor-state' event that editor.js dispatches, so
 * this module never has to import the editor (and the editor never has to
 * know the preset library exists).
 */
let drillCtx = { open: false, steps: 0, max: MAX_STEPS_PER_DRILL };

document.addEventListener('drill-editor-state', (e) => {
    drillCtx = { ...drillCtx, ...e.detail };
    if (sheetOpen) renderPresetSheet();
});

// The sheet is a view of `nova_ball_presets` and nothing else, so a saved,
// deleted, imported or reset preset has to redraw it. Without this the card
// kept the old name and the old numbers after the editor behind it had saved,
// and a deleted card stayed on screen with buttons that resolved to a missing
// preset (a "preset not found" toast for a card the sheet was still showing).
document.addEventListener('presets-updated', () => {
    if (sheetOpen) renderPresetSheet();
});

// --- PICKER SHEET -----------------------------------------------------------

let sheetOpen = false;

export function openPresetSheet() {
    sheetOpen = true;
    renderPresetSheet();
    document.getElementById('preset-sheet')?.classList.add('open');
}

export function closePresetSheet() {
    sheetOpen = false;
    document.getElementById('preset-sheet')?.classList.remove('open');
}

function roomLeft() {
    if (!drillCtx.open) return 0;
    return Math.max(0, drillCtx.max - drillCtx.steps);
}

function renderPresetSheet() {
    const list = document.getElementById('preset-list');
    if (!list) return;

    const all = getPresets();
    const free = roomLeft();
    const canAdd = drillCtx.open && free > 0;

    if (!all.length) {
        list.innerHTML = `<div class="preset-empty">
            ${t('preset.empty')}
        </div>`;
        return;
    }

    list.innerHTML = sheetBanner(all, free) + all.map(p => {
        const count = presetBallCount(p);
        // One step is one step whichever mode asks for it; only a sequence
        // needs `count` of them. Gating all three on `count` disabled the two
        // that would have fitted whenever the drill had fewer slots than the
        // preset's expansion had combinations.
        const singleFits = canAdd;
        const sequenceFits = canAdd && free >= count;

        const chips = [];
        if (p.placements.length) {
            chips.push(`<span class="preset-chip preset-chip-axis">${t('preset.placement')}</span>` +
                p.placements.map(pl => `<span class="preset-chip placement">${esc(axisLabel(pl.label))} <b>${pl.drop}</b></span>`).join(''));
        }
        if (p.depths.length) {
            chips.push(`<span class="preset-chip preset-chip-axis">${t('preset.depth')}</span>` +
                p.depths.map(d => `<span class="preset-chip">${esc(axisLabel(d.label))} <b>${d.height}</b></span>`).join(''));
        }

        const dis = singleFits ? '' : 'disabled';
        const disSeq = sequenceFits ? '' : 'disabled';
        // The title stays for a mouse and for a screen reader; the banner at
        // the top of the list is what says it on a phone, where a title is
        // invisible.
        const baseTitle = !drillCtx.open ? t('preset.titleOpenDrill')
            : free <= 0 ? t('preset.titleDrillFull', { max: drillCtx.max })
            : '';
        const title = singleFits ? '' : baseTitle;
        const seqTitle = sequenceFits ? ''
            : canAdd ? t('toast.onlyLeft', { n: free }) : baseTitle;

        return `
        <div class="preset-card" data-preset-id="${esc(p.id)}">
            <div class="preset-card-top">
                <div style="flex:1; min-width:0;">
                    <div class="preset-name">${esc(presetDisplayName(p))}</div>
                    <div class="preset-sub">${esc(describePreset(p))} &middot; ${t('unit.countCombinations', { n: count })}</div>
                </div>
                <button class="preset-edit-btn" data-preset-act="edit" title="${t('preset.editTitle')}" aria-label="${t('preset.editTitle')}">${ICON_EDIT}</button>
            </div>
            ${chips.length ? `<div class="preset-chips">${chips.join('')}</div>` : ''}
            <div class="preset-actions">
                <button class="btn-preset-add" data-preset-act="single" ${dis} title="${esc(title)}">${t('preset.addBallOne')}</button>
                <button class="btn-preset-add" data-preset-act="variants" ${dis} title="${esc(title)}">${t('preset.addVariants', { n: count })}</button>
                <button class="btn-preset-add solid" data-preset-act="sequence" ${disSeq} title="${esc(seqTitle)}">${t('preset.addSequence', { n: count })}</button>
            </div>
        </div>`;
    }).join('');
}

/**
 * Why the sheet cannot insert, said in a sentence instead of only in a
 * `title`. A disabled button with a tooltip is a dead end on a phone: the
 * report found twenty-four dim buttons and no reason anywhere on screen.
 */
function sheetBanner(all, free) {
    let text = '';
    if (!drillCtx.open) {
        text = t('preset.bannerOpenDrill');
    } else if (free <= 0) {
        text = t('preset.bannerFull', { max: drillCtx.max });
    } else {
        const widest = all.reduce((n, p) => Math.max(n, presetBallCount(p)), 1);
        if (free < widest) text = t('preset.bannerRoom', { n: free });
    }
    return text ? `<div class="preset-banner">${esc(text)}</div>` : '';
}

/**
 * Every action on a card is read from the DOM, never from a string literal in
 * an `onclick`.
 *
 * The id used to be interpolated straight into `onclick="openPresetEditor('…')"`
 * as a JavaScript string literal, and `normalizePreset()` accepts **any string**
 * as an id - so a preset file someone was sent could close the quote and run
 * script on the origin that holds the user's AI API key. `data-preset-id` is
 * still markup, where `esc()` is the correct escape (the parser turns it back
 * into the exact string); nothing is ever parsed as code.
 *
 * One listener on the container, not one per button: the list is rebuilt with
 * `innerHTML` on every render, and a delegated listener survives that.
 */
const PRESET_ACTS = new Set(['edit', 'single', 'variants', 'sequence']);

document.getElementById('preset-list')?.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('[data-preset-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.presetAct;
    if (!PRESET_ACTS.has(act)) return;
    const id = btn.closest('.preset-card')?.dataset.presetId;
    if (!id) return;
    if (act === 'edit') openPresetEditor(id);
    else requestInsert(id, act);
});

// --- PRESET EDITOR ----------------------------------------------------------

let working = null;   // working copy being edited
let isNew = false;

function blankPreset() {
    return normalizePreset({
        id: '',
        name: t('preset.newName'),
        speed: 4, spin: 1.5, type: 'top',
        height: 50, drop: 0, bpm: 60, reps: 1, scatter: 0,
        placements: standardPlacements(0),
        depths: []
    });
}

/**
 * @param {string|null} presetId  null starts a new preset
 * @param {number[]|null} seedBall a ball array to copy the values from
 */
export function openPresetEditor(presetId, seedBall) {
    const titleEl = document.getElementById('preset-modal-title');
    const delBtn = document.querySelector('.btn-delete-preset');

    if (presetId) {
        const found = getPresetById(presetId);
        if (!found) { showToast(t('toast.presetNotFound')); return; }
        working = JSON.parse(JSON.stringify(found));
        isNew = false;
        if (titleEl) titleEl.textContent = t('modal.editPreset');
    } else {
        working = seedBall ? seedFromBall(seedBall) : blankPreset();
        isNew = true;
        if (titleEl) titleEl.textContent = t('modal.newPreset');
    }

    if (delBtn) delBtn.hidden = isNew;
    renderPresetForm();
    document.getElementById('preset-modal')?.classList.add('open');
    // Only a NEW preset gets the keyboard. Editing an existing one used to
    // select its name too, so a stray keystroke renamed "Short under serve"
    // before the user had even looked at the numbers. The delete button is
    // hidden for a new preset, so the name is the only field worth landing on.
    if (isNew) {
        setTimeout(() => {
            // The timer outlives a quick cancel: a preset saved or closed
            // before it fires must not have its (now removed, or replaced by
            // another preset's) name field focused under the user.
            if (!isNew || !working) return;
            const nameInput = document.getElementById('pf-name');
            if (nameInput) { nameInput.focus(); nameInput.select(); }
        }, 100);
    }
}

function seedFromBall(ball) {
    return normalizePreset({
        id: '',
        name: t('preset.newName'),
        speed: ball[B.SPEED] ?? 5,
        spin: ball[B.SPIN] ?? 0,
        type: ball[B.TYPE] ?? 'top',
        height: ball[B.HEIGHT],
        drop: ball[B.DROP],
        bpm: freqToBpm(ball[B.FREQ]),
        reps: ball[B.REPS],
        scatter: ball[B.SCATTER] ?? 0,
        placements: [],
        depths: []
    });
}

export function closePresetEditor() {
    document.getElementById('preset-modal')?.classList.remove('open');
    working = null;
}

export function savePresetEditor() {
    if (!working) return;

    const name = (document.getElementById('pf-name')?.value || '').trim();
    if (!name) { showToast(t('toast.givePresetName')); return; }
    if (name.length > 30) { showToast(t('toast.nameTooLong30')); return; }

    working.name = name;

    if (isNew) addPreset(working);
    else updatePreset(working.id, working);

    closePresetEditor();
    document.dispatchEvent(new CustomEvent('presets-updated'));
    showToast(t('toast.presetSaved', { name }));
}

function renderPresetForm() {
    const body = document.getElementById('preset-editor-body');
    if (!body || !working) return;

    const p = working;
    const maxSpin = maxSpinFor(p.speed);
    const scatterMax = maxScatterFor(p.drop);

    // A non-empty axis overrides the base height/drop for variants and
    // sequence; the base values only reach "+ Ball". Saying so is cheaper than
    // a user tuning Altura and watching the inserted balls ignore it.
    const overrides = [];
    if (p.placements.length) overrides.push(t('preset.overrideDrop'));
    if (p.depths.length) overrides.push(t('preset.overrideHeight'));
    const overrideNote = overrides.length
        ? `<div class="axis-hint preset-base-note">${overrides.map(esc).join(' ')}</div>`
        : '';

    // The label input shows the STORED label, never axisLabel() of it. This
    // field writes back to the model on every keystroke, so a translated
    // display value would overwrite the user's "BH" with "Rev." the moment
    // they touched it. The chips above are read-only and do get translated.
    //
    // Neither input in a row has a visible label of its own (the row's title is
    // the axis), so each carries one: "Placement 1: name" / "...: value". A
    // placeholder is not a name - it disappears on the first keystroke.
    const axisRows = (items, axis, axisTitle) => items.map((it, i) => `
        <div class="axis-row">
            <input class="axis-label-input" type="text" maxlength="12" placeholder="${t('placeholder.label')}" value="${esc(it.label)}"
                   aria-label="${esc(t('a11y.axisLabel', { axis: axisTitle, n: i + 1 }))}"
                   oninput="window.handlePresetAxisInput(${i}, '${axis}', 'label', this.value)">
            <input class="axis-value-input" type="number" inputmode="decimal" step="0.5"
                   min="${axis === 'placement' ? -10 : -50}" max="${axis === 'placement' ? 10 : 100}"
                   value="${axis === 'placement' ? it.drop : it.height}"
                   aria-label="${esc(t('a11y.axisValue', { axis: axisTitle, n: i + 1 }))}"
                   onchange="window.handlePresetAxisInput(${i}, '${axis}', 'value', this.value)">
            <button class="axis-del-btn" onclick="window.handlePresetAxisRemove(${i}, '${axis}')"
                    title="${t('action.remove')}" aria-label="${t('action.remove')}">${ICON_TRASH}</button>
        </div>`).join('');

    // The number cards, built the same way as the drill editor's: one input with
    // its label, its range hint and a − / + pair. The steppers are <button>s,
    // never extra <input>s - the suite and the coaches both read
    // `.editor-field input` by position, and a number input's own spinner does
    // not exist on touch. They are also the only way to reach a NEGATIVE height
    // on a phone, whose decimal keypad has no minus key, which is what a serve
    // needs. Each press goes through handlePresetField(), so it clamps exactly
    // as typing does (speed -> spin, drop -> scatter).
    const field = (o) => {
        const id = `pf-${o.field}`;
        // Same words in the tooltip and in the accessible name as the drill
        // editor's field - see editorField() in editor.js.
        const name = o.title ? `${o.label} (${o.title})` : o.label;
        return `
            <label class="editor-field" for="${id}"${o.title ? ` title="${o.title}"` : ''}${o.style ? ` style="${o.style}"` : ''}>
                <span class="field-header">
                    <span class="field-label">${o.label}</span>
                    ${o.hint ? `<span class="range-hint${o.hintWrap ? ' wrap' : ''}"${o.hintId ? ` id="${o.hintId}"` : ''}>${o.hint}</span>` : ''}
                </span>
                <span class="field-line">
                    <input type="number" inputmode="decimal" id="${id}" value="${o.value}"
                        aria-label="${name}"
                        step="${o.step}" min="${o.min}" max="${o.max}"
                        onchange="window.handlePresetField('${o.field}', this.value)">
                </span>
                <span class="field-steps">
                    <button type="button" class="field-step" data-dir="-1"
                            aria-label="${t('a11y.decrease', { name })}"
                            onclick="window.handlePresetFieldStep('${o.field}', -1)">&minus;</button>
                    <button type="button" class="field-step" data-dir="1"
                            aria-label="${t('a11y.increase', { name })}"
                            onclick="window.handlePresetFieldStep('${o.field}', 1)">+</button>
                </span>
            </label>`;
    };

    body.innerHTML = `
        <input class="preset-name-input" type="text" id="pf-name" maxlength="30"
               placeholder="${t('placeholder.presetName')}" value="${esc(p.name)}"
               aria-label="${t('placeholder.presetName')}"
               oninput="window.handlePresetName(this.value)">

        <div class="spin-row">
            <span class="spin-label">${t('editor.rotation')}</span>
            <div class="spin-capsule">
                <button type="button" class="sc-opt ${p.type === 'top' ? 'active' : ''}"
                     aria-pressed="${p.type === 'top'}"
                     onclick="window.handlePresetType('top')">${t('unit.top')}</button>
                <button type="button" class="sc-opt ${p.type === 'back' ? 'active' : ''}"
                     aria-pressed="${p.type === 'back'}"
                     onclick="window.handlePresetType('back')">${t('unit.back')}</button>
            </div>
        </div>

        <div class="editor-grid">
            ${field({ field: 'speed', label: t('field.speed'), hint: '0-10',
                      value: p.speed, step: 0.5, min: 0, max: 10 })}
            ${field({ field: 'spin', label: t('field.spin'), hint: t('unit.max', { n: maxSpin }), hintId: 'pf-spin-max',
                      value: p.spin, step: 0.5, min: 0, max: maxSpin })}
            ${field({ field: 'height', label: t('field.height'), hint: '-50/100',
                      value: p.height, step: 1, min: -50, max: 100 })}
        </div>

        <div class="editor-grid">
            ${field({ field: 'drop', label: t('field.drop'), hint: t('field.dropHint'),
                      value: p.drop, step: 0.5, min: -10, max: 10 })}
            ${field({ field: 'bpm', label: t('field.bpm'), hint: t('field.bpmHint'), title: t('field.bpmHint'),
                      hintWrap: true, value: p.bpm, step: 1, min: 30, max: 90 })}
            ${field({ field: 'reps', label: t('field.reps'), hint: '#',
                      value: p.reps, step: 1, min: 1, max: 200 })}
        </div>
        ${overrideNote}

        ${field({ field: 'scatter', label: t('field.scatter'), hint: t('unit.max', { n: scatterMax }), hintId: 'pf-scatter-max',
                  value: p.scatter, step: 0.5, min: 0, max: scatterMax, style: 'margin-bottom:10px;' })}

        <div class="axis-block">
            <div class="axis-head"><span class="axis-title">${t('preset.placementAxis')}</span></div>
            <div class="axis-hint">${t('preset.placementHint')}</div>
            ${axisRows(p.placements, 'placement', t('preset.placementAxis'))}
            <button class="btn-axis-add" onclick="window.handlePresetAxisAdd('placement')">${t('preset.addPlacement')}</button>
            <button class="axis-standard-btn" onclick="window.handlePresetAxisStandard('placement')">${t('preset.useStandardPlacements')}</button>
        </div>

        <div class="axis-block">
            <div class="axis-head"><span class="axis-title">${t('preset.depthAxis')}</span></div>
            <div class="axis-hint">${t('preset.depthHint')}</div>
            ${axisRows(p.depths, 'depth', t('preset.depthAxis'))}
            <button class="btn-axis-add" onclick="window.handlePresetAxisAdd('depth')">${t('preset.addDepth')}</button>
            <button class="axis-standard-btn" onclick="window.handlePresetAxisStandard('depth')">${t('preset.useStandardDepths')}</button>
            <button class="axis-standard-btn axis-serve-btn" onclick="window.handlePresetAxisServe()">${t('preset.useServeDepths')}</button>
        </div>

        <div class="preset-sub" style="text-align:center; margin-top:2px;" id="pf-summary"></div>
    `;

    updatePresetSummary();
}

function updatePresetSummary() {
    const el = document.getElementById('pf-summary');
    if (!el || !working) return;
    const count = presetBallCount(working);
    el.textContent = count === 1
        ? t('preset.addsOneBall')
        : t('preset.addsBalls', {
            n: count,
            // Plural forms, not bare numbers: "3 posiciones x 1 profundidades"
            // was the summary of a brand-new preset, because both axes were
            // printed as a count next to a noun that only had one number.
            placements: t('preset.placementCount', { n: working.placements.length || 1 }),
            depths: t('preset.depthCount', { n: working.depths.length || 1 })
        });
}

const toNum = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

// --- PRESET EDITOR HANDLERS (exposed on window for the inline handlers) ------

export function handlePresetField(field, value) {
    if (!working) return;

    if (field === 'speed') {
        working.speed = clamp(toNum(value), ...LIMITS.speed);
        const max = maxSpinFor(working.speed);
        working.spin = normalizeSpin(working.speed, working.spin);
        const spinInput = document.getElementById('pf-spin');
        if (spinInput) { spinInput.max = max; spinInput.value = working.spin; }
        const spinMax = document.getElementById('pf-spin-max');
        if (spinMax) spinMax.textContent = t('unit.max', { n: max });
    } else if (field === 'spin') {
        working.spin = normalizeSpin(working.speed, toNum(value));
        const spinInput = document.getElementById('pf-spin');
        if (spinInput) spinInput.value = working.spin;
    } else if (field === 'drop') {
        working.drop = clamp(toNum(value), ...LIMITS.drop);
        // Scatter and the drop point share the table, so re-clamp both.
        const max = maxScatterFor(working.drop);
        working.scatter = clamp(working.scatter, 0, max);
        const scatterInput = document.getElementById('pf-scatter');
        if (scatterInput) { scatterInput.max = max; scatterInput.value = working.scatter; }
        const scatterMax = document.getElementById('pf-scatter-max');
        if (scatterMax) scatterMax.textContent = t('unit.max', { n: max });
    } else if (field === 'scatter') {
        working.scatter = clamp(toNum(value), 0, maxScatterFor(working.drop));
        const scatterInput = document.getElementById('pf-scatter');
        if (scatterInput) scatterInput.value = working.scatter;
    } else if (field === 'height') {
        working.height = clamp(toNum(value), ...LIMITS.height);
    } else if (field === 'bpm') {
        working.bpm = clamp(toNum(value), ...LIMITS.bpm);
    } else if (field === 'reps') {
        working.reps = clamp(toNum(value), ...LIMITS.reps);
    } else {
        return;
    }

    updatePresetSummary();
}

export function handlePresetName(value) {
    // Kept in the model on every keystroke: any structural change (adding an
    // axis row, switching rotation) re-renders this form, and an unbound
    // input would be reset to whatever the model last held.
    if (!working) return;
    working.name = value.slice(0, 30);
}

/**
 * One press of a preset field's − or +.
 *
 * The step, the floor and the ceiling come from the input's own attributes, so
 * there is one definition of each; the number then goes through
 * `handlePresetField()`, which is the same path typing takes and the only place
 * that knows speed caps spin and drop caps scatter. The input is re-read from
 * the model afterwards, because that handler may have normalised the value
 * (`normalizeSpin`, the scatter ceiling) rather than storing what it was given.
 */
export function handlePresetFieldStep(field, dir) {
    if (!working) return;
    const input = document.getElementById(`pf-${field}`);
    if (!input || !Number.isFinite(Number(working[field]))) return;

    const step = parseFloat(input.step) || 1;
    const min = input.min === '' ? -Infinity : parseFloat(input.min);
    const max = input.max === '' ? Infinity : parseFloat(input.max);
    // Two decimals: a 0.5 step of a float otherwise shows 4.300000000000001.
    const next = clamp(Math.round((Number(working[field]) + dir * step) * 100) / 100, min, max);

    handlePresetField(field, next);
    input.value = working[field];
}

export function handlePresetType(type) {
    if (!working || working.type === type) return;
    working.type = type;
    renderPresetForm();
}

export function handlePresetAxisAdd(axis) {
    if (!working) return;
    const list = axis === 'placement' ? working.placements : working.depths;
    if (list.length >= 6) { showToast(t('toast.maxPerAxis')); return; }

    list.push(axis === 'placement'
        ? { label: t('preset.spot', { n: list.length + 1 }), drop: clamp(working.drop + (list.length - 1) * 2.5, -10, 10) }
        : { label: t('preset.depthLabel', { n: list.length + 1 }), height: clamp(working.height, -50, 100) });
    renderPresetForm();
}

export function handlePresetAxisRemove(index, axis) {
    if (!working) return;
    const list = axis === 'placement' ? working.placements : working.depths;
    if (!list[index]) return;
    list.splice(index, 1);
    renderPresetForm();
}

export function handlePresetAxisStandard(axis) {
    if (!working) return;
    if (axis === 'placement') working.placements = standardPlacements(working.drop);
    else working.depths = standardDepths(working.height);
    renderPresetForm();
}

/**
 * "Use serve short / mid / long": the only way to reach the negative band from
 * a fresh preset.
 *
 * `standardDepths()` returns the serve band only when the base height is
 * ALREADY negative (`presets.js`), and a new preset starts at +50 - so "Use
 * Short / Mid / Long" wrote 30/50/70 and a serve could not be built from
 * scratch on a phone, where the decimal keypad has no minus key. This action
 * writes the serve band and the negative base together.
 */
export function handlePresetAxisServe() {
    if (!working) return;
    working.height = SERVE_DEPTHS[0].height;
    working.depths = SERVE_DEPTHS.map(d => ({ label: d.label, height: d.height }));
    renderPresetForm();
}

export function handlePresetAxisInput(index, axis, field, value) {
    if (!working) return;
    const list = axis === 'placement' ? working.placements : working.depths;
    const item = list[index];
    if (!item) return;

    if (field === 'label') item.label = value.slice(0, 12);
    else {
        if (axis === 'placement') item.drop = clamp(toNum(value), -10, 10);
        else item.height = clamp(toNum(value), -50, 100);
    }
}

export function deleteEditingPreset() {
    if (!working || isNew) return;
    if (!confirm(t('confirm.deletePreset', { name: working.name }))) return;

    const name = working.name;
    deletePreset(working.id);
    closePresetEditor();
    document.dispatchEvent(new CustomEvent('presets-updated'));
    showToast(t('toast.presetDeleted', { name }));
}

// --- FILE TRANSFER ----------------------------------------------------------

function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
}

export function exportPresetsJSON() {
    download('nova_ball_presets.json', serializePresetsToJSON(), 'application/json;charset=utf-8;');
    closeMenu();
    showToast(t('toast.presetsExported'));
}

export function exportPresetsCSV() {
    download('nova_ball_presets.csv', serializePresetsToCSV(), 'text/csv;charset=utf-8;');
    closeMenu();
    showToast(t('toast.presetsExported'));
}

export function handlePresetFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const incoming = parsePresetsAuto(e.target.result);
            if (!incoming.length) { showToast(t('toast.noPresetsInFile')); return; }

            const { added, updated } = mergePresets(incoming);
            document.dispatchEvent(new CustomEvent('presets-updated'));
            showToast(added || updated
                ? t('toast.presetsImported', { added, updated })
                : t('toast.nothingNewToImport'));
        } catch (err) {
            console.error(err);
            showToast(t('toast.importFailed'));
        }
    };
    reader.readAsText(file);
    event.target.value = '';
    closeMenu();
}

export function handleResetPresets() {
    if (!confirm(t('confirm.resetPresets'))) return;
    resetPresetsToDefaults();
    document.dispatchEvent(new CustomEvent('presets-updated'));
    showToast(t('toast.presetsReset'));
    closeMenu();
}

function closeMenu() {
    document.getElementById('theme-menu')?.classList.remove('open');
}

// --- LANGUAGE CHANGES --------------------------------------------------------
// Two surfaces can be open when the language is switched: the picker sheet over
// a drill, and the editor on top of that. Both are rebuilt from the model, so
// redrawing is the whole fix. `working` is non-null only while the editor
// modal is open, which is the same signal closePresetEditor() clears.
document.addEventListener('locale-changed', () => {
    if (sheetOpen) renderPresetSheet();
    if (working) renderPresetForm();
});

// --- WINDOW BINDINGS -------------------------------------------------------
// The drill editor talks to this module through CustomEvents (preset-insert)
// so neither module has to import the other.

export function requestInsert(presetId, mode) {
    document.dispatchEvent(new CustomEvent('preset-insert', { detail: { presetId, mode } }));
}

const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

window.openPresetSheet = openPresetSheet;
window.closePresetSheet = closePresetSheet;
window.openPresetEditor = openPresetEditor;
window.closePresetEditor = closePresetEditor;
window.savePresetEditor = savePresetEditor;
window.deleteEditingPreset = deleteEditingPreset;
window.handlePresetField = handlePresetField;
window.handlePresetFieldStep = handlePresetFieldStep;
window.handlePresetName = handlePresetName;
window.handlePresetType = handlePresetType;
window.handlePresetAxisAdd = handlePresetAxisAdd;
window.handlePresetAxisRemove = handlePresetAxisRemove;
window.handlePresetAxisStandard = handlePresetAxisStandard;
window.handlePresetAxisServe = handlePresetAxisServe;
window.handlePresetAxisInput = handlePresetAxisInput;
window.handlePresetFileUpload = handlePresetFileUpload;
window.handleResetPresets = handleResetPresets;
window.handleInsertPreset = requestInsert;
window.exportPresetsJSON = exportPresetsJSON;
window.exportPresetsCSV = exportPresetsCSV;
