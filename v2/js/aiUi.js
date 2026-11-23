/**
 * The assistant panel.
 *
 * A full screen at z-index 170 - the free band between Statistics (160) and
 * the modals (200) - reusing `.settings-shell` / `.settings-header` /
 * `.settings-back` / `.settings-body` exactly the way the statistics screen
 * reuses them. It is a drill action reached mid-session, which is why it is a
 * button in the header and not a row in Settings.
 *
 * ## THE security rule for this whole feature
 *
 * **Model output is untrusted input and is rendered with `textContent`, never
 * `innerHTML`.**
 *
 * This is the one screen in the app where the re-render-from-the-model pattern
 * becomes dangerous. Everywhere else the model is the user's own drills and
 * presets. Here part of it is text from a remote server, and a model that
 * echoes `<img src=x onerror=...>` into a drill name, a step note or a
 * spoken-back error must not be able to execute it.
 *
 * So: no `innerHTML`, no `insertAdjacentHTML`, no `data-i18n-html`, and no
 * model string ever reaches a template literal inside a `render()`. The
 * transcript, the tool trace, the draft preview, the drill name and every
 * confirmation go through `textContent`. `t()` does not escape its parameters
 * either, so a dictionary value is trusted chrome while a model value is not -
 * they are never mixed in the same string.
 *
 * ## The `hidden` trap
 *
 * `openAiView()` removes `hidden`, `closeAiView()` puts it back. `.ai-view`
 * declares no `display` of its own, so without the attribute it falls back to
 * `display: block` and keeps covering the drill list underneath. This is the
 * same bug that hit `closeSettings()` and `closeStatsView()`.
 *
 * ## Escape lives in settingsUi.js
 *
 * There is exactly one Escape handler in the app and it is not here. Settings
 * owns the stack of full screens and closes the topmost one; adding a second
 * listener here would fire first (Settings imports this module, so this one's
 * dependencies evaluate first) and close two screens on one keypress. See the
 * note above the handler in `settingsUi.js`.
 *
 * ## Tier 0 first
 *
 * Nothing in this file needs a key, a network or a model. The text field is
 * always visible - not a send button that expands, and not "Enter is the mic
 * on desktop" - because a microphone you can miss is a microphone that gets
 * abandoned, and a send button you have to discover hides the fallback for
 * exactly the people who need it: no signal, no key, Firefox, a noisy hall.
 */

import { parseUtterance } from './aiTerms.js';
import { buildPlan } from './aiCompile.js';
import { rankPresets, hasSideSpinName } from './aiMatch.js';
import {
    getDraft, setDraft, clearDraft, persistDrill, getAiDrill, draftNameFrom,
    updateAiDrillSteps, renameAiDrill
} from './aiStore.js';
import { currentDrills, setLastPlayed, selectedLevel } from './state.js';
import { openEditor } from './editor.js';
import { getPresets, presetDisplayName } from './presets.js';
import { bleState } from './bluetooth.js';
import { runAgent, DEFAULT_MAX_TOKENS } from './aiClient.js';
import { TOOLS, makeToolHandlers } from './aiAgent.js';
import { isTextConfigured, getAiConfig, chatUrl } from './aiConfig.js';
import {
    startListening, stopListening, isListening, speak, releaseVoice, detectVoicePaths,
    arm, disarm, isArmed, matchWakePhrase, DEFAULT_WAKE_PHRASES,
    startRecording, stopRecording, isRecording, releaseRecording, transcribeAudio, voicePhrases,
    isSpeaking, stopSpeaking,
    holdScreenLock, isScreenLockHeld, isScreenLockSupported,
    shortReply, plainForSpeech
} from './aiVoice.js';
import { startSequence, isDrillRunning } from './runner.js';
import { t, getLang } from './i18n.js';
import { showToast } from './utils.js';
import { updateLastPlayedHighlight } from './ui.js';

const MAX_TRANSCRIPT = 40;

let open = false;

/**
 * The conversation. In memory only: "Remember this conversation" is a setting
 * and history is per-session unless it is turned on, so nothing here is ever
 * written to localStorage. `persist_draft` is the only funnel that is.
 */
let transcript = [];
let interim = '';

/** What Tier 1 is doing, for the panel's status line. */
let busy = false;

/**
 * The IA record this DRAFT was materialised as, if it has been.
 *
 * Keyed on the draft OBJECT and not on the module lifetime. `materialisedKey`
 * alone outlived the draft, so every sentence after the first opened the FIRST
 * draft's record, wrote its own steps into it and left the user's earlier drill
 * holding another drill's balls under its old name - and Save then made a second
 * copy of whatever was actually on screen. Both `setDraft()` call sites build a
 * fresh plan object and `update_draft` edits that one in place, so object
 * identity is exactly "the same draft, possibly edited".
 */
let materialisedKey = null;
let materialisedFor = null;

/** Saving or discarding ends the draft, so its record is no longer "this draft". */
function forgetMaterialised() {
    materialisedKey = null;
    materialisedFor = null;
}

/** The in-flight model turn, so closing the panel cancels it rather than leaking it. */
let inFlight = null;

/** The model's prose as it arrives, before the turn is finished. */
let streaming = '';

// --- open / close -----------------------------------------------------------

export function isAiOpen() {
    return open;
}

export function openAiView() {
    open = true;
    document.getElementById('theme-menu')?.classList.remove('open');
    // Before the first paint, so a phone handed to somebody does not dim while
    // they read what the assistant just built.
    holdScreenLock('ai', !!getAiConfig().screenLock);
    renderAi();
    const view = document.getElementById('ai-view');
    view?.removeAttribute('hidden');
    view?.classList.add('active');
    // The composer is focused so the panel is usable the moment it opens -
    // a panel you have to tap into before you can type is a panel nobody uses.
    setTimeout(() => document.getElementById('ai-input')?.focus(), 50);
}

export function closeAiView() {
    if (!open) return;
    open = false;
    // A request left running after the panel closes is a spinner nobody can
    // see and a bill nobody asked for.
    if (inFlight) {
        inFlight.abort();
        inFlight = null;
    }
    // No microphone left open, no voice still talking, and the screen handed
    // back. A panel that leaves the phone awake is a flat battery.
    releaseVoice();
    holdScreenLock('ai', false);
    streaming = '';
    const view = document.getElementById('ai-view');
    view?.classList.remove('active');
    // Symmetric with openAiView(): without putting `hidden` back, the view
    // falls back to display:block and keeps covering the drill list.
    view?.setAttribute('hidden', '');
}

// --- transcript -------------------------------------------------------------

function pushMessage(role, text, { tier = null, error = false } = {}) {
    if (!text) return;
    transcript.push({ role, text, tier, error });
    if (transcript.length > MAX_TRANSCRIPT) {
        transcript = transcript.slice(-MAX_TRANSCRIPT);
    }
    renderAi();
}

export function aiInterim(text) {
    interim = String(text ?? '');
    renderAi();
}

export function aiFinal(text) {
    interim = '';
    const said = String(text ?? '').trim();
    if (!said) return;
    pushMessage('user', said);

    // **Spoken input does not get a guess.** Once there is a transcript, the
    // deterministic tier has nothing to add that a model cannot do better and
    // a great deal to lose: it answers from part of the sentence, confidently,
    // under a badge claiming it was read on this device. Speaking is imprecise
    // by nature, so the sentences that trigger it are exactly the ones a
    // keyword parser reads worst - connectors, dropped words, a whole clause
    // built on one noun it does not know.
    //
    // Typed input still gets Tier 0, and keeps it: a typed sentence is precise,
    // Tier 0 is free and offline, and it is the whole app working with no key.
    // That is the real difference - something typed is something meant, and
    // something spoken is something to be interpreted.
    if (!isTextConfigured()) {
        // Not a silent fallback to the guess the user just asked us to drop.
        // Say what is missing and what would fix it.
        aiModelSay(t('ai.voiceNeedsModel'), { error: true });
        renderAi();
        return null;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        aiModelSay(t('ai.offline'), { error: true });
        return null;
    }
    void askAiModel(said);
    return null;
}

export function aiModelSay(text, { error = false } = {}) {
    interim = '';
    pushMessage('model', String(text ?? ''), { tier: 'model', error });
}

export function setAiBusy(value) {
    busy = !!value;
    renderAi();
}

export function isAiBusy() {
    return busy;
}

export function clearAiTranscript() {
    transcript = [];
    interim = '';
    renderAi();
}

// --- readouts ---------------------------------------------------------------

/**
 * The plain-language label for one step, built from the SAME vocabulary table
 * the parser matched on, through `t()`. The assistant does not invent its own
 * words for a side: `axisLabel()` already renders `bh`/`center`/`fh` as
 * "Rev. / Centro / Der." in Spanish and "BH / Center / FH" in English, and
 * reusing them is the difference between one vocabulary in the app and two.
 *
 * **The shot noun comes FIRST, and always.** This used to push the role only
 * when nothing else was named, so `push b, drive f` read "Step 2 — a la
 * derecha" for a forehand drive: the one word that says what the shot IS was
 * the one word missing, and a user checking the drill could not tell a drive
 * from a block. Spanish also wants the axis word lowercase in prose - "Corto al
 * revés" is a label, "Saque corto al revés" is a sentence - which is why the
 * depth is lowered here and NOT in `axis.*`: the chips still need "Corto".
 */
export function describeIntent(intent) {
    if (!intent) return '';
    const words = [];
    if (intent.role) words.push(t(`ai.role.${intent.role}`));
    // Sidespin is a NAME here, not a machine setting. The robot can only spin
    // top or back - sidespin exists only by turning its head by hand - so it
    // compiles to backspin and the step says so, because a drill that quietly
    // plays backspin where the user asked for sidespin is a drill that does
    // not do what it says. `intent.side` is the lateral target, so it is what
    // names WHICH way the head has to be turned.
    const sideSpin = intent.rotation === 'side';
    if (!sideSpin && intent.rotation) words.push(t(`ai.rot.${intent.rotation}`));
    if (intent.depth) words.push(String(t(`axis.${intent.depth}`)).toLowerCase());
    if (intent.intensity <= 3) words.push(t('ai.strength.low'));
    if (intent.intensity >= 7) words.push(t('ai.strength.high'));
    if (intent.side && !sideSpin) words.push(t(`ai.side.${intent.side}`));

    let label = words.filter(Boolean).join(' ');
    if (sideSpin) {
        // The manual note goes LAST, as a clause of its own, so the shot reads
        // first and the instruction second. It names the side itself: saying
        // "to the backhand ... backhand" twice is what makes a person stop
        // reading.
        const manual = intent.side
            ? t('ai.sideSpinManualTo', { where: t(`ai.side.${intent.side}`) })
            : t('ai.sideSpinManual');
        label = label ? `${label} — ${manual}` : manual;
    }
    if (!label) return '';
    return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * The preset's name, in the app's language.
 *
 * `meta.presetName` is the STORED name, and the eight shipped presets are
 * stored in English - so a Spanish panel showed "Heavy backspin push" and "Fast
 * drive" in the trace and on the chips, next to Spanish steps. The stored name
 * still decides whether a preset WAS matched (`usedFallback`), and matching
 * still reads it; only what is displayed moves. A preset the user renamed
 * shows their name, because `presetDisplayName()` only translates an untouched
 * built-in.
 */
function presetLabel(meta) {
    if (!meta || meta.usedFallback) return '';
    return labelForPreset(meta.presetId, meta.presetName);
}

/** The same label from the two things a trace line can carry. */
function labelForPreset(id, storedName) {
    const found = id ? getPresets().find(p => p.id === id) : null;
    return found ? presetDisplayName(found) : String(storedName ?? '');
}

/**
 * The rotation, as the editor's capsule says it: TOP / CORTE in Spanish. The
 * stored type is `top` / `back`, and `BACK` uppercased reads as "atrás" in a
 * card that otherwise says CORTE.
 */
function rotationLabel(type) {
    return t(`unit.${type === 'back' ? 'back' : 'top'}`);
}

/**
 * The sentence that gets spoken back. It names the preset it used, or says
 * plainly that it invented the ball - `usedFallback` exists so this can be
 * honest, and "no encontré un preset, lo generé" is the whole point of it.
 */
export function stepReadout(index, meta) {
    const label = describeIntent(meta.intent);
    const head = meta.usedFallback
        ? t('ai.readout', { n: index, label })
        : t('ai.readoutFrom', { n: index, label, name: presetLabel(meta) });
    return `${head} ${t('ai.readoutTail', { reps: meta.reps ?? 1, bpm: meta.bpm ?? 60 })}`;
}

// --- the pipeline -----------------------------------------------------------

/**
 * Tier 0: sentence -> intents -> plan -> draft.
 *
 * Returns the plan, or `null` when the sentence was not understood at all -
 * which is the cue for the model tier, and never a reason to show a draft
 * built out of the word "thing".
 */
export function handleUtterance(text, { tier = 'local' } = {}) {
    const parsed = parseUtterance(text, { presets: getPresets() });
    const turn = debugTurn(text, tier === 'model' ? 'model' : 'local');

    if (!parsed) {
        // Not understood at all. Say so with the sentence in hand, and offer
        // the model tier - Tier 0 is a floor, never a trap. Unless there is no
        // model tier to offer, in which case offering it is a lie: the
        // "ask the model" half of the sentence names a button that cannot work,
        // and the setup row is the only route forward.
        //
        // Two static calls and not one ternary over the key, because the i18n
        // check finds a call site by matching a literal key in the source
        // text - a computed key hides both of them at once. (It matches the
        // source, prose included, so do not quote the pattern in a comment
        // either: that reads as a call site and fails the build.)
        const said = String(text).slice(0, 120);
        debugFinish(turn, { understood: false, reason: 'tier0 matched nothing at all' });
        pushMessage('model', isTextConfigured()
            ? t('ai.notUnderstood', { text: said })
            : t('ai.notUnderstoodNoModel', { text: said }), { error: true });
        return null;
    }

    const plan = buildPlan({ intents: parsed.intents, presets: getPresets() });
    if (!plan.steps.length) {
        debugFinish(turn, { understood: false, reason: 'intents produced no steps' });
        return null;
    }

    // A Tier 0 draft had no name at all, so the card titled itself "Step 1"
    // above a first step labelled "Step 1 — ...". The user's own sentence is
    // the name, trimmed to what a drill row can hold - it is what they typed,
    // and it is the one string that describes the drill better than "Draft".
    plan.name = plan.name || draftNameFrom(text);

    setDraft(plan);
    tracePlan(plan, parsed, tier, turn);

    // Below full coverage, Tier 0 did not read the whole request. It produced an
    // answer anyway, from part of the sentence, and that is the failure this
    // exists for: the draft looked confident and was wrong in a way nothing on
    // screen admitted to. So a partial read goes to the model.
    //
    // The local plan is set first and deliberately kept. It costs nothing, it is
    // there in the frame the tap happened, and if the model call fails the user
    // still has their drill instead of an error. The model's draft replaces it
    // when it arrives.
    const partial = parsed.coverage < 100;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const canEscalate = partial
        && tier !== 'model'
        && isTextConfigured()
        && !offline;

    if (partial) {
        debugFinish(turn, {
            escalated: canEscalate,
            escalateBlocked: partial && !canEscalate
                ? (!isTextConfigured() ? 'no model configured' : offline ? 'offline' : 'already the model tier')
                : null
        });
    }
    if (!canEscalate) return plan;

    // Not awaited: the caller is a tap handler, and the draft is already on
    // screen. Failures are the model's own to report.
    // Silently. It used to announce the coverage, and the number was worse than
    // useless to the person hearing it: "understood 40%, never heard: haceme,
    // fuertes, largos" describes the vocabulary's limits, not anything the user
    // did or can act on. The escalation still happens; it just stops editorialising.
    void askAiModel(text);
    return plan;
}

/**
 * A short, honest account of how the draft was put together.
 *
 * Stored as {key, params} DATA, never as a translated string. This is the
 * whole rule the rest of the app already follows: store the model, translate at
 * render time. A trace line built with t() here would leave English sitting in
 * the middle of a Spanish panel the moment somebody switched language, which
 * is the half-translated build the i18n checks exist to prevent.
 */
function tracePlan(plan, parsed, tier, turn = null) {
    const lines = [{ kind: tier === 'model' ? 'tierModel' : 'tierLocal' }];

    if (turn) {
        debugFinish(turn, {
            understood: true,
            coverage: parsed.coverage,
            dropped: parsed.dropped || [],
            intents: parsed.intents.length,
            steps: plan.steps.length,
            usedFallback: plan.meta.filter(m => m.usedFallback).length,
            source: tier === 'model' ? 'model' : 'tier0',
            network: false
        });
    }

    if (parsed.unknown.length) {
        const ranked = rankPresets(parsed.intents[0], getPresets(), 3);
        if (ranked.length) lines.push({ kind: 'presetsFound', n: ranked.length });
    }

    // Keyed by the STORED name so two steps that matched the same preset are
    // one line. The trace keeps the id and the stored name, NOT a label: the
    // line is rendered at draw time, so switching language redraws it in the
    // new one (the stored name is English for the eight built-ins).
    const used = new Map();
    let generated = 0;
    for (const meta of plan.meta) {
        if (meta.usedFallback) generated++;
        else if (!used.has(meta.presetName)) used.set(meta.presetName, { name: meta.presetName, id: meta.presetId });
    }
    for (const entry of used.values()) lines.push({ kind: 'from', ...entry });
    if (generated) lines.push({ kind: 'generated', n: generated });

    aiTrace(lines);
}

/**
 * Trace line -> sentence, dispatched by kind.
 *
 * The indirection is not decoration. The integration suite finds call sites by
 * scanning this file for a literal dictionary key in a translation call, so it
 * can prove every {placeholder} in the dictionary is filled by real code; a
 * dynamic lookup through entry.key would hide all three keys and the check
 * would go quiet exactly when they are broken. Destructuring the params at
 * each call keeps the literal key AND the literal placeholder name in the
 * source, which is what that scanner can actually see.
 */
const TRACE_TEXT = {
    tierLocal: () => t('ai.tierLocal'),
    tierModel: () => t('ai.tierModel'),
    used: ({ name }) => t('ai.traceTool', { name }),
    from: ({ name, id }) => t('ai.chipFrom', { name: labelForPreset(id, name) }),
    generated: ({ n }) => t('ai.chipGenerated', { n }),
    presetsFound: ({ n }) => t('ai.presetsFound', { n })
};

/**
 * The debug log. Everything a turn did, in order, kept so it can be READ.
 *
 * This exists because "it answered instantly and got it wrong" is not a
 * symptom anybody can debug: both halves are invisible from the panel. The
 * panel shows WHICH tier answered, and "tier 0" looks identical whether it read
 * the whole sentence or two words of it and invented the rest. Nothing showed
 * a duration, a token count, or the words the vocabulary had never heard.
 *
 * Read it from the console with `novaAiTrace()`. The key is redacted here the
 * same way every other error path does it, because a log that lands in a
 * console is a log that lands in a screenshot.
 */
const DEBUG_LOG = [];
const DEBUG_LIMIT = 20;

/** A handle for one turn, so a tier decision and its outcome can be joined up. */
function debugTurn(text, tier) {
    const entry = {
        at: new Date().toISOString(),
        said: String(text ?? '').slice(0, 300),
        tier,
        startedMs: performance.now(),
        model: null,
        error: null
    };
    DEBUG_LOG.push(entry);
    while (DEBUG_LOG.length > DEBUG_LIMIT) DEBUG_LOG.shift();
    return entry;
}

function debugFinish(entry, extra = {}) {
    if (!entry) return entry;
    entry.ms = Math.round(performance.now() - entry.startedMs);
    Object.assign(entry, extra);
    return entry;
}

/** Redact a key out of a URL or a header bag before it is written to the log. */
function debugRedact(value) {
    const key = getAiConfig().text?.apiKey || '';
    let out = String(value ?? '');
    if (key) out = out.split(key).join('<key>');
    return out.replace(/sk-[A-Za-z0-9_-]{8,}/g, '<key>');
}

/** The whole log, newest last. `novaAiTrace()` in the console. */
export function novaAiTrace() {
    return DEBUG_LOG.map(e => ({
        ...e,
        said: debugRedact(e.said),
        model: e.model ? { ...e.model, url: debugRedact(e.model.url) } : null
    }));
}

let trace = [];
function aiTrace(lines) {
    trace = Array.isArray(lines) ? lines.filter(l => l && TRACE_TEXT[l.kind]) : [];
    renderAi();
}

// --- the screen lock --------------------------------------------------------

/**
 * Hold the screen awake while the panel is open - unless the user turned it
 * off. This is not only battery politeness: the browser suspends the
 * microphone when the screen locks, and that is the whole thing the wake word
 * depends on, so turning this off turns the wake word off with it.
 */
function syncScreenLock() {
    if (!getAiConfig().screenLock) {
        holdScreenLock('ai', false);
        return;
    }
    if (isArmed() || isListening() || getDraft()) {
        holdScreenLock('ai', true);
    }
}

export function aiScreenLockState() {
    return {
        supported: isScreenLockSupported(),
        held: isScreenLockHeld(),
        armed: isArmed()
    };
}

// --- rendering --------------------------------------------------------------

/**
 * Build a node with text. Every string that can contain model output comes
 * through here, which is what makes the "never innerHTML" rule checkable by
 * reading this file rather than by auditing every call site.
 */
function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
}

function renderAi() {
    const body = document.getElementById('ai-body');
    if (!body || !open) return;

    body.innerHTML = '';   // our own empty container, never model text

    // --- transcript ---
    const log = el('div', 'ai-transcript');
    if (!transcript.length && !interim) {
        log.appendChild(el('div', 'ai-empty', t('ai.empty')));
    }
    for (const msg of transcript) {
        const node = el('div', `ai-msg ${msg.role}${msg.error ? ' error' : ''}`, msg.text);
        if (msg.tier) {
            node.appendChild(el('span', 'ai-tier', t(msg.tier === 'model' ? 'ai.tierModel' : 'ai.tierLocal')));
        }
        log.appendChild(node);
    }
    if (interim) log.appendChild(el('div', 'ai-msg user interim', interim));
    // Prose arriving from the model. It is in the transcript as it lands, so
    // "thinking" never looks like "hung".
    if (streaming) log.appendChild(el('div', 'ai-msg model interim', streaming));
    body.appendChild(log);

    // Under the empty panel, and only there: three sentences that work, one tap
    // from a drill. They disappear the moment there is anything in the
    // conversation, so they never push a real answer down the screen.
    if (!transcript.length && !interim && !streaming && !getDraft()) {
        body.appendChild(renderExamples());
    }

    if (busy) {
        const tr = el('div', 'ai-trace');
        tr.appendChild(el('div', 'ai-trace-line', t('ai.thinking')));
        body.appendChild(tr);
    }

    if (trace.length) {
        const tr = el('div', 'ai-trace');
        for (const line of trace) {
            tr.appendChild(el('div', 'ai-trace-line', TRACE_TEXT[line.kind](line)));
        }
        body.appendChild(tr);
    }

    // --- draft ---
    const draft = getDraft();
    if (draft) body.appendChild(renderDraft(draft));

    body.appendChild(renderActions(draft));
    body.appendChild(renderComposer());
    // Closing gives everything back, and so does losing the model: an armed
    // microphone whose sentences nothing can read is an open microphone with no
    // purpose. Disarming on render - not just on tap - covers the model being
    // removed in Settings while the panel sits underneath.
    if (isArmed() && !isTextConfigured()) disarm();
    syncScreenLock();
}

function renderDraft(draft) {
    const card = el('div', 'ai-draft');
    // A draft saved from the panel is named from the sentence that built it,
    // so the card title does not repeat "Step 1" above "Step 1 — ...". The
    // fallback is the app's own "New Drill" (translated), never the English
    // literal 'Draft' that aiStore used to write into storage.
    card.appendChild(el('div', 'ai-draft-name', draft.name || t('drill.newDrill')));

    // `meta` is per INTENT and `steps` is per VARIANT - one intent with three
    // depths is three steps and one meta - so the card is built from `meta`, the
    // descriptive half, with its index as the step number.
    //
    // It used to be `draft.meta.forEach(...)` unguarded. `setDraft()` accepts any
    // `{steps}` and `update_draft`'s `add` op deliberately leaves a `null` hole
    // in it (there is no label to invent), so a draft the model had added a step
    // to threw here and `openAiView()` never unhid the panel. A hole is skipped,
    // never guessed at.
    const metas = Array.isArray(draft.meta) ? draft.meta : [];
    for (let i = 0; i < metas.length; i++) {
        const meta = metas[i];
        if (!meta) continue;
        const step = el('div', 'ai-step');
        step.appendChild(el('div', 'ai-step-label',
            `${t('ai.step', { n: i + 1 })} — ${describeIntent(meta.intent)}`));
        // The numbers are labelled, not four bare ones: "5 · 3 · TOP · 60 bpm"
        // is a data row a reader has to decode, and this card is the front door
        // of the feature.
        step.appendChild(el('div', 'ai-step-meta',
            `${t('ai.metaSpeed', { n: meta.speed })} · ${t('ai.metaSpin', { n: meta.spin })} · ${rotationLabel(meta.type)} · ${meta.bpm} bpm`));

        const chip = el('div', `ai-chip${meta.usedFallback ? ' generated' : ''}`,
            meta.usedFallback ? t('ai.generated') : presetLabel(meta));
        chip.title = meta.usedFallback ? '' : presetLabel(meta);

        // A sidespin step is not done by the robot, so it carries its own chip
        // rather than being a word buried in the step title. This is the one
        // thing about a drill the user has to do with their hands, and it has
        // to survive being scrolled past.
        //
        // TWO ways a step can be a manual-head ball, and the second is the one
        // that was missing: the intent asked for sidespin, OR the preset that
        // was chosen has "sidespin" in its name while its stored type is
        // `back` - because a sidespin ball cannot be expressed in the array at
        // all. "saque cortado largo a la derecha" matched "Long sidespin
        // serve" and the card said so with no chip, which reads as "the robot
        // does this". It does not.
        step.appendChild(chip);
        // After the append, because `chip.after()` on a parentless element is a
        // silent no-op - which is exactly what it was, and why the chip never
        // appeared in any run of the suite.
        const manualHead = meta.intent?.rotation === 'side' || hasSideSpinName(meta.presetName);
        if (manualHead) {
            const hand = el('div', 'ai-chip side-spin',
                meta.intent?.side
                    ? t('ai.sideSpinChipTo', { where: t(`ai.side.${meta.intent.side}`) })
                    : t('ai.sideSpinChip'));
            hand.title = t('ai.sideSpinWhy');
            chip.after(hand);
        }
        card.appendChild(step);
    }

    return card;
}

function renderActions(draft) {
    const bar = el('div', 'ai-actions');

    if (!draft) {
        // Nothing to ask about, nothing to press. This button used to be on the
        // empty panel and called `aiAskModel()` with no sentence, which returned
        // null without a word - the biggest control in the panel, inert. An
        // affordance that does nothing is worse than one that is not there, and
        // the setup row under the composer is the correct call to action on an
        // empty panel.
        if (!lastUserUtterance()) return document.createDocumentFragment();
        const ask = el('button', 'ai-btn', t('ai.ask'));
        ask.onclick = () => window.aiAskModel();
        bar.appendChild(ask);
        return bar;
    }

    const connected = bleState.isConnected;
    const playing = isDrillRunning();

    // One filled button, and WHICH one depends on what the user can actually
    // do. Play needs a robot; on the couch there is none, so Save is the action
    // that works and it is the one that looks like the action. A dead green
    // "Play" as the primary control was the old behaviour.
    const play = el('button', `ai-btn${connected ? ' primary' : ''}`, t('ai.play'));
    play.disabled = !connected || playing;
    play.title = connected ? '' : t('ai.needConnection');
    play.onclick = () => window.aiPlayDraft();
    bar.appendChild(play);

    const openEd = el('button', 'ai-btn', t('ai.openEditor'));
    openEd.onclick = () => window.aiOpenInEditor();
    bar.appendChild(openEd);

    const save = el('button', `ai-btn${connected ? '' : ' primary'}`, t('ai.save'));
    save.onclick = () => window.aiSaveDraft();
    bar.appendChild(save);

    const rename = el('button', 'ai-btn', t('ai.rename'));
    rename.onclick = () => window.aiRenameDraft();
    bar.appendChild(rename);

    const discard = el('button', 'ai-btn danger', t('ai.discard'));
    discard.onclick = () => window.aiDiscardDraft();
    bar.appendChild(discard);

    return bar;
}

/**
 * Three example sentences, one tap from a working drill.
 *
 * Tier 0 accepts Spanish, but the only thing the panel advertised was
 * `push b` / `drive f` - English abbreviations the Spanish UI itself calls
 * (Rev.)/(Der.). A first-time user has no way to guess the grammar, and the
 * composer placeholder is too short to teach it.
 *
 * The chips FILL THE COMPOSER and submit it through the same path typing uses,
 * so there is exactly one route from words to a drill and the sentence is in
 * the transcript where it can be edited next time. `tests/ai.test.mjs` parses
 * all six strings and fails the build if one drops below 100% coverage, so a
 * chip can never rot into a sentence the vocabulary does not read.
 */
function renderExamples() {
    const wrap = el('div', 'ai-examples');
    // Literal keys, not a loop with a computed one: the i18n placeholder check
    // finds call sites by matching the key in the source text.
    const sentences = [t('ai.example1'), t('ai.example2'), t('ai.example3')];
    for (const sentence of sentences) {
        const chip = el('button', 'ai-example', sentence);
        chip.type = 'button';
        chip.onclick = () => {
            const input = document.getElementById('ai-input');
            if (input) input.value = sentence;
            submitAiText();
        };
        wrap.appendChild(chip);
    }
    return wrap;
}

function renderComposer() {
    const row = el('div', 'ai-composer');

    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'ai-input';
    input.className = 'ai-input';
    input.autocomplete = 'off';
    input.setAttribute('placeholder', t('ai.placeholder'));
    input.setAttribute('aria-label', t('ai.placeholder'));
    input.value = '';
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') window.aiSubmit();
    });
    row.appendChild(input);

    const mic = el('button', 'ai-icon-btn');
    mic.id = 'ai-mic';
    mic.setAttribute('aria-label', t('a11y.talk'));
    mic.title = t('a11y.talk');
    // Our own static icon, never model text - this is markup we control.
    mic.innerHTML = ICON_MIC;

    // A microphone this browser cannot use is DISABLED with a reason, not
    // left looking like a button that does nothing - the same rule the install
    // row and the play button follow.
    const voice = detectVoicePaths();
    // **And a microphone with no text model is just as dead.** Spoken input
    // never gets a Tier 0 guess (see aiFinal), so a recording made without a
    // model can only ever end in a refusal after the gesture. The rule belongs
    // BEFORE the gesture, not after it. The wake word goes with it: it is the
    // same microphone, armed to collect sentences nothing will read.
    const needsModel = !isTextConfigured();
    if (voice.stt === 'none') {
        mic.disabled = true;
        mic.title = t('ai.voiceUnsupported');
    } else if (needsModel) {
        mic.disabled = true;
        mic.title = t('ai.micNeedsModel');
    } else {
        // Armed and merely listening are different states and the button has to
        // show which: armed means "the microphone is open right now".
        const armedNow = isArmed();
        const live = armedNow || isListening();
        mic.classList.toggle('listening', live);
        mic.classList.toggle('armed', armedNow);
        if (voice.stt === 'api') {
            // Press-and-hold, not a toggle. This is the cost of using the user's
            // own model, and the button has to behave like what it is: a clip
            // exists only while the button is down, so a toggle would have to
            // invent an end the user never chose. The wake word is gone for the
            // same reason and the row says so, rather than offering a toggle
            // that cannot work.
            mic.classList.toggle('recording', isRecording());
            const label = isRecording() ? t('ai.listening') : t('ai.holdToTalk');
            mic.title = label;
            mic.setAttribute('aria-label', label);
            const down = (e) => { e.preventDefault(); void window.aiHoldMicStart(); };
            const up = () => { void window.aiHoldMicEnd(); };
            mic.onpointerdown = down;
            mic.onpointerup = up;
            mic.onpointerleave = () => { void window.aiHoldMicEnd('cancel'); };
            mic.onpointercancel = () => { void window.aiHoldMicEnd('cancel'); };
            // Keyboard and assistive tech, which have no pointer.
            mic.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); void window.aiHoldMicStart(); } };
            mic.onkeyup = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); void window.aiHoldMicEnd(); } };
        } else {
            const label = armedNow
                ? t('ai.wakeArmed', { phrase: wakePhrasesForUi()[0] || '' })
                : live ? t('ai.listening') : t('a11y.talk');
            mic.title = label;
            mic.setAttribute('aria-label', label);
            mic.onclick = () => window.aiToggleMic();
        }
    }
    row.appendChild(mic);

    const send = el('button', 'ai-icon-btn');
    send.setAttribute('aria-label', t('a11y.send'));
    send.title = t('a11y.send');
    send.innerHTML = ICON_SEND;
    send.onclick = () => window.aiSubmit();

    // Stop. Present exactly when there is something to stop, and covering both
    // things that can be running.
    //
    // The model turn can now run for up to 150 seconds and the spoken reply has
    // no end of its own - `speechSynthesis` talks until it is finished, and the
    // only way to interrupt it was to start listening, which in the API path
    // means starting a RECORDING. So a reply could not be stopped by anything
    // the user could reach, which is the definition of a stuck spinner.
    if (isAiBusy() || isSpeaking()) {
        const stop = el('button', 'ai-icon-btn ai-stop-btn');
        stop.id = 'ai-stop';
        stop.setAttribute('aria-label', t('a11y.stop'));
        stop.title = t('a11y.stop');
        stop.innerHTML = ICON_STOP;
        stop.onclick = () => window.aiStop();
        row.appendChild(stop);
    }
    row.appendChild(send);

    // A fragment, not a bare row: the notes below belong UNDER the composer,
    // and at this point `row` has no parent to append them to.
    const out = document.createDocumentFragment();
    out.appendChild(row);
    // The visible half of the reason the mic is greyed out. A `title` is a
    // hover tooltip on a desktop and nothing at all on the phone this app is
    // used on, so a disabled control without a line of text next to it is a
    // control that looks broken.
    if (voice.stt === 'none') out.appendChild(el('div', 'ai-note', t('ai.voiceUnsupported')));
    else if (needsModel) out.appendChild(el('div', 'ai-note', t('ai.micNeedsModel')));
    const setup = renderModelSetup();
    if (setup) out.appendChild(setup);
    if (isArmed()) out.appendChild(el('div', 'ai-armed-note', t('ai.arming')));
    return out;
}

/**
 * The one row that tells the truth about the model tier.
 *
 * Tier 0 working with no key is the design, not a gap, so nagging somebody
 * who only ever wants "push b" would be wrong - and nagging is what an
 * un-dismissible banner becomes. But silence is worse than either: the panel
 * looks identical whether or not a model is configured, so a missing key reads
 * as a feature that works. That is exactly what was reported.
 *
 * So: one row, only while unconfigured, saying BOTH halves - what still works
 * without a key, and what does not. It disappears on its own once a key is
 * set, and it is the answer when a sentence cannot be read, so the failure
 * message does not need a second prompt of its own.
 */
function renderModelSetup() {
    if (isTextConfigured()) return null;
    const row = el('div', 'ai-setup-note');
    row.id = 'ai-model-setup';
    row.appendChild(el('div', 'ai-setup-text', t('ai.modelUnset')));
    const cta = el('button', 'ai-setup-cta', t('ai.modelSetUp'));
    cta.id = 'ai-model-setup-cta';
    cta.onclick = () => window.aiOpenModelSetup();
    row.appendChild(cta);
    return row;
}

/**
 * Send the user to the AI group in Settings.
 *
 * **The panel closes first.** Settings is a full screen at z-index 150 and the
 * assistant sits above it at 170, so opening Settings without closing the panel
 * put the setup screen UNDER the thing the user was looking at: the CTA
 * appeared to do nothing, and the only way to find Settings was to press back.
 * The suite asserted `hidden` and the open group and never which screen was on
 * top, so the bug was green. Closing is also what "closing" means here - it
 * gives back the screen lock, releases the microphone and aborts a turn.
 *
 * A document event rather than an import, because settingsUi.js imports this
 * module to own the Escape ordering; importing back would be a cycle.
 */
export function aiOpenModelSetup() {
    closeAiView();
    document.dispatchEvent(new CustomEvent('settings-open', { detail: { group: 'ai' } }));
}

const ICON_MIC = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="9" y="2" width="6" height="12" rx="3"></rect>
    <path d="M5.5 12a6.5 6.5 0 0 0 13 0"></path>
    <line x1="12" y1="18.5" x2="12" y2="22"></line>
</svg>`;

const ICON_STOP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

const ICON_SEND = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <line x1="22" y1="2" x2="11" y2="13"></line>
    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
</svg>`;

// --- handlers ---------------------------------------------------------------

/** The text field. The primary path; the mic is the shortcut. */
export function submitAiText() {
    const input = document.getElementById('ai-input');
    const said = (input?.value || '').trim();
    if (!said) return false;
    if (input) input.value = '';
    pushMessage('user', said);
    handleUtterance(said, { tier: 'local' });
    return true;
}

/**
 * Play a draft. Deliberately free and unconfirmed: nothing durable changes,
 * and being able to hear your sentence back as a ball is the entire feature.
 * Counting it in the training history is a separate question, answered yes -
 * it is training, and excluding it would make the history a lie.
 */
export function playAiDraft() {
    const draft = getDraft();
    if (!draft) return false;
    if (!bleState.isConnected) {
        showToast(t('toast.notConnected'));
        return false;
    }
    // `label` is what the session files this under; `key` is left null because a
    // draft has no row in any list yet, and writing a key nothing resolves to
    // would leave junk in nova_last_played.
    return startSequence(draft.steps, {
        label: draft.name || t('ai.title'),
        random: false,
        // An AI drill is a base-1 drill like a custom one, so the star control
        // applies to it as well.
        stars: selectedLevel
    });
}

/**
 * The single funnel into storage. Saving is the user's decision, never the
 * assistant's - `persist_draft` exists so the model cannot reach storage
 * without them, and this is the only call site in the panel.
 */
export function saveAiDraft() {
    const draft = getDraft();
    if (!draft) return null;

    // A draft that already went through "Open in editor" HAS a record: the
    // editor needs a real drill, so `openAiInEditor()` persisted it. Saving it
    // from here has to update that record, not mint a second copy of the same
    // drill - the panel's Save and the editor's Save are one drill.
    const materialised = materialisedFor === draft && materialisedKey
        ? getAiDrill(materialisedKey)
        : null;
    let saved = null;
    if (materialised) {
        const updated = updateAiDrillSteps(materialisedKey, draft.steps);
        // ...and the name, because the panel can rename a draft and the editor
        // titles an `ai_` record with its stored name.
        saved = updated ? renameAiDrill(materialisedKey, draft.name) : null;
    } else {
        saved = persistDrill({
            name: draft.name,
            steps: draft.steps,
            source: 'text',
            plan: draft.meta
        });
    }

    if (saved) {
        showToast(t('toast.aiSaved'));
        clearDraft();
        forgetMaterialised();
        trace = [];
        document.dispatchEvent(new CustomEvent('ai-drills-updated'));
        renderAi();
    }
    return saved;
}

export function renameAiDraft() {
    const draft = getDraft();
    if (!draft) return false;
    const name = prompt(t('ai.promptRename'), draft.name || '');
    if (name === null) return false;
    draft.name = String(name).slice(0, 40);
    renderAi();
    return true;
}

export function discardAiDraft() {
    if (!getDraft()) return false;
    if (!confirm(t('ai.confirmDiscard'))) return false;
    clearDraft();
    forgetMaterialised();
    trace = [];
    renderAi();
    return true;
}

/**
 * Play a saved AI drill, from the IA list.
 *
 * It does not go through `startDrillSequence`, because an AI drill is not in
 * `currentDrills` - it lives in its own store, and the whole point of that
 * store is that a CSV import cannot reach it. The steps are handed to the
 * runner directly. The key IS safe in a selector, because it is minted from
 * the clock rather than from anything a model said, so the last-played
 * highlight works here exactly as it does for a saved drill.
 */
export function playAiDrill(key) {
    const drill = getAiDrill(key);
    if (!drill) return false;
    if (!bleState.isConnected) {
        showToast(t('toast.notConnected'));
        return false;
    }
    setLastPlayed(key);
    updateLastPlayedHighlight();
    return startSequence(drill.steps, { label: drill.name, key, stars: selectedLevel });
}

/**
 * Materialise the draft as a real IA drill and open the normal editor on it.
 *
 * Going through `persistDrill()` is deliberate even though the user pressed
 * "save"-adjacent rather than "save": the editor needs a drill that exists, and
 * the drill has to be a real one rather than a scratch object that vanishes on
 * reload. It lands in the IA category, which is reversible and clearly labelled.
 */
export function openAiInEditor() {
    const draft = getDraft();
    if (!draft) return null;

    // Reuse the record only while it is THIS draft's, and only while the record
    // still exists: deleting it from the IA tab and opening the editor again
    // would otherwise put the editor on a drill whose Save writes nowhere.
    if (materialisedKey && (materialisedFor !== draft || !getAiDrill(materialisedKey))) {
        forgetMaterialised();
    }

    // Reuse the record if this draft was already materialised, so opening the
    // editor twice does not leave two copies in the IA tab.
    if (!materialisedKey) {
        const record = persistDrill({
            name: draft.name,
            steps: draft.steps,
            source: 'text',
            plan: draft.meta
        });
        materialisedKey = record?.key || null;
        materialisedFor = materialisedKey ? draft : null;
        if (record) document.dispatchEvent(new CustomEvent('ai-drills-updated'));
    }
    if (!materialisedKey) return null;

    // openEditor() is driven entirely by currentDrills, so it borrows a scratch
    // copy under the IA key. closeEditor() deletes it again, and a save writes
    // back to the IA record rather than to custom_drills.
    currentDrills[materialisedKey] = { 1: draft.steps, 2: [], 3: [], random: false };
    openEditor(materialisedKey);
    return materialisedKey;
}

// --- voice ------------------------------------------------------------------

/**
 * The mic. Toggling rather than holding, because a press-and-hold gesture is
 * unusable one-handed on a phone at a table.
 *
 * Every path through here ends in a sentence in the same transcript, so a
 * spoken drill and a typed one are indistinguishable from there on - which is
 * the point: text is an equal citizen, not a fallback that shows up looking
 * different.
 */
/**
 * Press-and-hold, for the API microphone. See the recording layer in aiVoice.js
 * for why this exists and what it costs.
 *
 * The draft is not built here: the clip comes back as TEXT and goes through
 * handleUtterance exactly like a typed sentence or a browser transcript, so
 * there is one path from words to a drill and not three.
 */
export async function holdMicStart() {
    // A tap while a short press is still recording is the "stop" half of the
    // two-tap gesture, not a request to start a second recording.
    if (awaitingStopTap && isRecording()) return finishClip();

    if (detectVoicePaths().stt !== 'api') return false;
    if (isRecording()) return false;
    pressStartedAt = nowFactory();
    const ok = await startRecording();
    if (!ok) {
        aiModelSay(t('ai.voiceNoRecord'), { error: true });
        return false;
    }
    renderAi();
    return true;
}

/**
 * Stop whatever is running: the spoken reply, the in-flight model turn, and a
 * recording that is still open.
 *
 * All three, because they are three different timers and a user who taps "stop"
 * means all of them. Stopping only the speech leaves the model still burning
 * tokens against a draft nobody will read.
 */
export function stopAi() {
    let did = false;
    if (isSpeaking()) { stopSpeaking(); did = true; }
    if (inFlight) {
        inFlight.abort();
        inFlight = null;
        did = true;
    }
    if (isRecording() || awaitingStopTap) {
        releaseRecording();
        awaitingStopTap = false;
        did = true;
    }
    streaming = '';
    setAiBusy(false);
    renderAi();
    return did;
}

/**
 * How long a press has to last before releasing it ends the recording.
 *
 * Without this, a quick tap-and-flick sent an empty clip: the recording started
 * and was stopped inside the same gesture, the recorder had not produced any
 * data yet, and the endpoint received a body with nothing in it. That reads as
 * the app being broken rather than as a gesture being too short.
 *
 * A press shorter than this does not stop the recording. It counts as a TAP:
 * the clip keeps going and the next tap ends it. Both gestures therefore work,
 * neither can send an empty clip, and neither needs a mode to be learned.
 */
const MIN_HOLD_MS = 300;

let pressStartedAt = 0;
let awaitingStopTap = false;

/**
 * The clock, as a seam.
 *
 * `performance.now()` is the obvious thing to measure a press with and it is
 * the wrong thing to TEST one with: under `--virtual-time-budget` timers fire
 * immediately and the clock barely moves, so a real hold of a third of a second
 * measures as a millisecond and every gesture reads as a flick. The suite
 * cannot drive the gesture at all without driving the clock.
 */
let nowFactory = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export function setNowFactory(fn) {
    nowFactory = typeof fn === 'function' ? fn : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
}

/** Release with no usable clip yet: the user flicked it. Keep going, await a tap. */
function holdTooShort() {
    awaitingStopTap = true;
    renderAi();
    return true;
}

/** However the gesture ended, this is where the clip is made and sent. */
async function finishClip() {
    awaitingStopTap = false;
    const blob = await stopRecording();
    renderAi();
    if (!blob) {
        aiModelSay(t('ai.voiceNothingHeard'), { error: true });
        return false;
    }
    aiModelSay(t('ai.voiceTranscribing'), {});

    const slot = getAiConfig().voice;
    try {
        // The app's own vocabulary as a biasing hint. This is the same seeding
        // the browser recogniser gets via `phrases`, and it is the single
        // biggest accuracy win for exactly the words that trip a general-purpose
        // transcriber up: "saque", "torpedo", "block".
        const text = await transcribeAudio(blob, {
            slot,
            language: slot?.language || getLang(),
            prompt: voicePhrases().join(', ')
        });
        const said = String(text || '').trim();
        if (!said) {
            aiModelSay(t('ai.voiceNothingHeard'), { error: true });
            return false;
        }
        // Through aiFinal, like every other spoken sentence, so there is one
        // path from a transcript to a drill and not two.
        aiFinal(said);
        return true;
    } catch (err) {
        // Already redacted by the client, and shown as text.
        aiModelSay(err?.message || String(err), { error: true });
        return false;
    }
}

/**
 * `reason` is 'release' or 'cancel'. A release shorter than MIN_HOLD_MS keeps
 * recording; a cancel - the pointer sliding off the button, or a lost focus -
 * discards, because a recording whose end the user cannot reach is worse than
 * one they abandoned.
 */
export async function holdMicEnd(reason = 'release') {
    if (!isRecording()) {
        awaitingStopTap = false;
        return false;
    }
    if (reason === 'cancel') {
        awaitingStopTap = false;
        releaseRecording();
        renderAi();
        return false;
    }
    return (nowFactory() - pressStartedAt) < MIN_HOLD_MS
        ? holdTooShort()
        : finishClip();
}

export function toggleMic() {
    // Armed first: one tap means "the mic is open from now on", and tapping
    // again closes it. Anything else makes the wake word a thing you have to
    // keep re-triggering by hand, which is not a wake word. Disarming is always
    // allowed, including after the model was removed from under it.
    if (isArmed()) {
        disarm();
        renderAi();
        return false;
    }

    const paths = detectVoicePaths();
    if (paths.stt === 'none') {
        aiModelSay(t('ai.voiceUnsupported'), { error: true });
        return false;
    }

    // **Spoken input never gets a Tier 0 guess** (aiFinal), so without a text
    // model there is nothing this microphone could ever produce - and arming it
    // would open the microphone indefinitely for a feature that cannot work.
    // The button is disabled in this state too; this is the belt to that
    // braces, because the toggle is also reachable from a keyboard or a stale
    // panel.
    if (!isTextConfigured()) {
        aiModelSay(t('ai.micNeedsModel'), { error: true });
        renderAi();
        return false;
    }

    if (isWakeEnabled()) {
        arm({
            phrases: wakePhrasesForUi(),
            onState: () => renderAi(),
            onError: (message) => { aiModelSay(message, { error: true }); },
            onWake: (hit) => onWakeWord(hit)
        });
        renderAi();
        return true;
    }

    const started = startListening({
        onInterim: (text) => { aiInterim(text); renderAi(); },
        onFinal: (text) => { aiFinal(text); },
        onError: (message) => { aiModelSay(message, { error: true }); },
        onEnd: () => renderAi()
    });

    if (started) renderAi();
    return !!started;
}

function isWakeEnabled() {
    return !!getAiConfig().wake?.enabled;
}

/** The phrases to listen for: what the user set, or the shipped ones. */
export function wakePhrasesForUi() {
    const set = getAiConfig().wake?.phrases;
    return Array.isArray(set) && set.length ? set : DEFAULT_WAKE_PHRASES;
}

/**
 * The wake word fired.
 *
 * Two cases, and they mean different things. With words after it, that is the
 * drill - straight into the same pipeline a typed sentence uses. With nothing
 * after it, the user is just waking the assistant up, so say so and wait
 * rather than treating a bare "hey nova" as an empty drill.
 */
function onWakeWord({ phrase, rest, alone }) {
    aiFinal(phrase);
    if (alone) {
        aiModelSay(t('ai.wakeNothing', { phrase }));
        return;
    }
    // The rest is ordinary text, so it goes through the same path as typing it.
    pushMessage('user', rest);
    handleUtterance(rest, { tier: 'local' });
}

/** Say the assistant's answer, if the user asked for replies to be spoken. */
function speakReply(text) {
    if (!text) return;
    if (!getAiConfig().speak) return;
    // Re-render on both ends. Speech has no length the panel knows about, so
    // without the callback the stop control either never appears or appears
    // forever - and a button that outlives the thing it stops is worse than no
    // button, because it teaches you that buttons here lie.
    speak(text, { onDone: () => renderAi() });
    renderAi();
}

// --- the model tier ---------------------------------------------------------

/**
 * Ask the model about a sentence.
 *
 * **This is only ever reached when Tier 0 did not finish the job.** If the
 * sentence parsed cleanly, no request is made and no key is consulted - which
 * is the whole point of having a deterministic tier in an app whose identity
 * is "works at a table with no signal".
 *
 * The reply is rendered with `textContent` like everything else here. This is
 * the one function in the file whose input is a remote server.
 */
export async function askAiModel(text = '') {
    const said = String(text || lastUserUtterance() || '').trim();
    if (!said) return null;

    // No key, or no signal: say so rather than failing silently. Everything
    // else in the panel keeps working, and Tier 0 is still one tap away.
    if (!isTextConfigured()) {
        aiModelSay(t('ai.needKey'), { error: true });
        return null;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        aiModelSay(t('ai.offline'), { error: true });
        return null;
    }

    // "Remember this conversation" is off by default, so a turn starts from
    // this sentence alone unless the user opted into a longer memory.
    const history = getAiConfig().remember ? conversationAsMessages() : [];

    setAiBusy(true);
    streaming = '';
    inFlight = new AbortController();
    trace = [{ kind: 'tierModel' }];

    // The call, recorded BEFORE it goes out: a turn that hangs, or never sends,
    // is exactly the turn you cannot debug afterwards.
    const turn = debugTurn(said, 'model');
    const slot = getAiConfig().text;
    turn.model = {
        url: chatUrl(slot),
        model: slot?.model || '',
        maxTokens: DEFAULT_MAX_TOKENS,
        stream: true,
        startedMs: performance.now(),
        firstTokenMs: null
    };

    try {
        const handlers = makeToolHandlers({
            ask: askUserInPanel,
            onTrace: noteTool,
            onDraft: () => renderAi()
        });

        const res = await runAgent({
            messages: [...history, { role: 'user', content: said }],
            tools: TOOLS,
            handleTool: (name, args) =>
                (handlers[name] ? handlers[name](args) : { error: `No such tool: ${name}` }),
            language: getLang(),
            slot: getAiConfig().text,
            signal: inFlight.signal,
            onText: (partial) => {
                // Time to FIRST token, separately from the total. "It answered
                // instantly" and "it took four seconds to start" are different
                // faults and a single duration cannot tell them apart.
                if (turn.model.firstTokenMs === null) {
                    turn.model.firstTokenMs = Math.round(performance.now() - turn.model.startedMs);
                }
                // Capped HERE, not only at the end. The reply is painted as
                // it arrives, so capping the final text left the user watching
                // a markdown table being drawn row by row - and then a short
                // bubble. Both halves of the complaint were true at once: the
                // long one was the live preview, and it was the longest part.
                streaming = shortReply(partial); renderAi();
            },
            onTool: (name) => noteTool('used', { name })
        });

        streaming = '';
        turn.model.usage = res.usage || null;
        turn.model.finishReason = res.stopped || res.finishReason || null;
        debugFinish(turn, {
            network: true,
            source: 'model',
            text: res.text || '',
            ms: Math.round(performance.now() - turn.model.startedMs)
        });
        if (res.text) {
            // Short BEFORE it is shown, not only before it is spoken: the
            // complaint was that the reply was long, and a cap that only
            // applied to the voice would leave the screen just as long.
            const brief = shortReply(res.text);
            turn.model.capped = brief !== plainForSpeech(res.text);
            if (brief) {
                aiModelSay(brief);
                speakReply(brief);
            }
        }
        return res;
    } catch (err) {
        streaming = '';
        turn.error = debugRedact(err?.message || String(err));
        debugFinish(turn, { network: true, source: 'model' });
        // The message is already redacted by the client, and shown as text.
        aiModelSay(err?.message || String(err), { error: true });
        return null;
    } finally {
        inFlight = null;
        setAiBusy(false);
    }
}

/**
 * The conversation so far, as data.
 *
 * Exists because `renderAi()` returns early when the panel is closed, so the
 * DOM cannot be used to ask "what did the assistant just say?" - and an error
 * that arrives while the panel is closed is invisible until the user opens it.
 * Same model-first rule as everywhere else: text, not markup.
 */
export function aiTranscript() {
    return transcript.map(m => ({ role: m.role, text: String(m.text || ''), tier: m.tier || null, error: !!m.error }));
}

/** Ask the model about whatever the user last said. */
function lastUserUtterance() {
    for (let i = transcript.length - 1; i >= 0; i--) {
        if (transcript[i].role === 'user') return transcript[i].text;
    }
    return '';
}

function conversationAsMessages() {
    return transcript
        .filter(m => m.role === 'user' || m.role === 'model')
        .map(m => ({ role: m.role, content: m.text }));
}

/** One more line in the tool trace, from the model tier. */
function noteTool(kind, params = {}) {
    aiTrace([...trace, { kind, ...params }]);
}

/**
 * `ask_user`, rendered as tappable buttons AND spoken.
 *
 * The answer re-enters the agent loop, so this returns a promise rather than a
 * value. Nothing here is a decision the app makes: the button the user taps IS
 * the answer, and dismissing it means "no".
 */
function askUserInPanel({ question, options = [] }) {
    return new Promise((resolve) => {
        const wrap = el('div', 'ai-ask');
        wrap.appendChild(el('div', 'ai-ask-question', String(question || '')));

        const bar = el('div', 'ai-actions');
        const answers = (Array.isArray(options) && options.length ? options : ['yes', 'no'])
            .slice(0, 4)
            .map(String);

        for (const option of answers) {
            const btn = el('button', 'ai-btn', option);
            btn.onclick = () => {
                wrap.remove();
                renderAi();
                resolve(option);
            };
            bar.appendChild(btn);
        }
        wrap.appendChild(bar);

        document.getElementById('ai-body')?.appendChild(wrap);
    });
}

/**
 * Redraw the panel after something outside it changed the model setup.
 *
 * The panel sits UNDER Settings, so opening Settings from the setup row,
 * saving a key and pressing back reveals the panel without ever going through
 * `openAiView()`. Its "not set up" row would then sit next to a key that now
 * exists. Settings owns that transition, so it calls this rather than the
 * panel guessing when its own state went stale.
 */
export function refreshAiPanel() {
    if (open) renderAi();
}

// --- wiring -----------------------------------------------------------------


// Switching language redraws this screen, exactly as the other full screens
// do. The panel is a <div>-heavy screen that stays open across a change.
document.addEventListener('locale-changed', () => { if (open) renderAi(); });

// The wake word and the screen lock can be changed from Settings while this
// panel is open underneath, so the panel has to follow.
document.addEventListener('ai-voice-settings', () => { if (open) renderAi(); });

// The draft is worth keeping usable if the panel is closed and reopened, so
// nothing is cleared here on purpose.
document.addEventListener('ai-drills-updated', () => { if (open) renderAi(); });

// A run started from here (or from the list while the panel was open) changes
// what Play may do: it is disabled while a drill is playing and has to come
// back the moment it ends. Nothing re-rendered the panel on a run ending, so a
// render that happened DURING the run - the spoken reply finishing, a language
// switch, the wake word's onState - left Play disabled until the panel was
// closed and reopened. `runner.js` cannot import this module (the dependency
// runs the other way), so it announces every transition instead.
document.addEventListener('run-state-changed', () => { if (open) renderAi(); });

if (typeof window !== 'undefined') {
    window.openAiView = openAiView;
    window.closeAiView = closeAiView;
    window.aiSubmit = submitAiText;
    window.aiPlayDraft = playAiDraft;
    window.aiSaveDraft = saveAiDraft;
    window.aiRenameDraft = renameAiDraft;
    window.aiDiscardDraft = discardAiDraft;
    window.aiAskModel = askAiModel;
    window.aiToggleMic = toggleMic;
    window.aiHoldMicStart = holdMicStart;
    window.aiHoldMicEnd = holdMicEnd;
    window.aiStop = stopAi;
    window.aiOpenInEditor = openAiInEditor;
    window.aiOpenModelSetup = aiOpenModelSetup;
    window.playAiDrill = playAiDrill;
    // Exposed for tools/check-app.mjs, which drives the REAL page over CDP
    // rather than the stubbed harness. Harmless: both are pure functions and
    // neither touches the microphone.
    window.__matchWake = matchWakePhrase;
    window.__wakePhrases = wakePhrasesForUi;
    // The assistant's debug log, for the console. Named without the __ prefix
    // because it is meant to be typed by a person debugging their own
    // install: novaAiTrace() shows which tier answered, how long it took, what
    // the model was sent, and - the one that was invisible - how much of the
    // sentence the vocabulary actually read.
    window.novaAiTrace = novaAiTrace;
}
