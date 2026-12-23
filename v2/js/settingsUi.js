import { getPresets } from './presets.js';
import { appStats, saveAsDefault, resetToDefault, resetStats, factoryReset, getDrillTap, setDrillTap } from './state.js';
import { getTotals } from './stats.js';
import { setTheme } from './ui.js';
import { toggleBodyScroll, showToast } from './utils.js';
import { isStatsOpen, closeStatsView } from './statsUi.js';
import { isAiOpen, closeAiView, refreshAiPanel } from './aiUi.js';
import {
    getAiConfig, setAiConfig, clearAiKey, maskKey, isTextConfigured,
    normalizeBaseUrl, redact as redactAi, PROVIDER_IDS, PROVIDERS, modelsUrl, buildHeaders,
    isVoiceConfigured
} from './aiConfig.js';
// These two were missing until the screen-lock row forced a second look at
// this import block, and nothing had ever pressed either button, so
// aiTestConnection() and aiFetchModels() would have thrown a ReferenceError the
// first time a real user touched them. The checks in tests/integration.html
// now press both.
import { chat } from './aiClient.js';
import { isScreenLockSupported, apiSttReady } from './aiVoice.js';
import { getTrainingPrefs, setTrainingPrefs, isVibrationSupported } from './cue.js';
import { COUNTDOWN_MIN, COUNTDOWN_MAX, GOAL_MIN, GOAL_MAX, GOAL_STEP } from './trainingPrefs.js';
import { getInstallState, promptInstall, isOfflineReady } from './pwa.js';
import { isSignedIn, getUser, startSignIn, signOut } from './account.js';
import { pushBundle, restoreFromCloud, getLastSyncAt } from './sync.js';
import { t, getLang, setLang, LANGUAGES } from './i18n.js';

/**
 * Settings is a full screen rather than a modal: it is the one place a user
 * goes to deliberately and then leaves, and a modal would hide the app behind
 * it for no benefit. The hamburger menu keeps only the drill actions.
 *
 * Language lives here rather than in the menu, for the same reason themes do:
 * it is a setting, not something reached for mid-session.
 */

/** `id` is the stored value; `name` is translated at render time. */
const THEMES = [
    { id: 'standard', swatch: '#40e2a7' },
    { id: 'ocean',    swatch: '#45b8f0' },
    { id: 'forest',   swatch: '#8fd14f' },
    { id: 'night',    swatch: '#b98cf5' }
];

const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Where the app lives. The About box carries the same URL in markup. */
const SITE_URL = 'https://tenisdemesa.ar/';

/**
 * The Settings footer, with the domain in it as the link it names.
 *
 * The line is still ONE dictionary value per language - the suite checks that it
 * leads with the app name, and this is the fourth copy of that name - so the
 * domain is wrapped where it already sits rather than re-assembled out of
 * `app.title` and `footer.version`, which is exactly how those copies drift
 * apart. The string being spliced is our own dictionary, never anything a model
 * or the user typed, which is what makes it safe to hand back as HTML.
 */
function footHtml() {
    return t('settings.foot').replace(
        /tenisdemesa\.ar/i,
        (domain) => `<a class="foot-link" href="${SITE_URL}" target="_blank" rel="noopener noreferrer">${domain}</a>`
    );
}

let open = false;

export function isSettingsOpen() {
    return open;
}

export function openSettings() {
    open = true;
    // The menu is what led here; leaving it open behind the screen looks broken.
    document.getElementById('theme-menu')?.classList.remove('open');
    const view = document.getElementById('settings-view');
    // **Unhidden BEFORE the render, and that ordering is the fix.** The render
    // ends in `revealPendingGroup()`, which calls `scrollIntoView()` on the group
    // another screen asked for. On a `display:none` subtree that call is a
    // silent no-op - measured `scrollTop: 0` after "Set up the model" opened
    // Settings with the AI group open and 468px down the page. So the user saw
    // Appearance and Language and had to hunt for the fields they had just been
    // sent to.
    view?.removeAttribute('hidden');
    view?.classList.add('active');
    document.querySelector('.container')?.classList.add('screen-hidden');
    toggleBodyScroll(true);
    renderSettings();
}

export function closeSettings() {
    if (!open) return;
    open = false;
    const view = document.getElementById('settings-view');
    view?.classList.remove('active');
    // openSettings() removed `hidden`; put it back. Without this the view has no
    // display rule of its own once `active` is gone, so it stays a full-screen
    // block at z-index 150 and keeps covering the drill list it just revealed.
    view?.setAttribute('hidden', '');
    document.querySelector('.container')?.classList.remove('screen-hidden');
    toggleBodyScroll(false);
    // The assistant panel can be sitting underneath, and this close is what
    // reveals it - it never re-opens, so nothing would redraw it. Without this
    // its "model not set up" row survives a key that has just been saved.
    if (isAiOpen()) refreshAiPanel();
}

function currentTheme() {
    return document.documentElement.getAttribute('data-theme') || 'standard';
}

/**
 * The install row, in whichever of its four states the browser has put us in.
 *
 * The button only exists in the one state where it does something. A disabled
 * "Install" is a promise the app cannot keep, and a row that is just text
 * reads as a broken feature rather than as an answer.
 */
function installRowHtml() {
    const state = getInstallState();

    if (state === 'installed') {
        return `
            <div class="settings-row" data-row="install-app">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settings.installed')}</div>
                    <div class="settings-row-desc">${t('settings.installedDesc')}</div>
                </div>
            </div>`;
    }

    if (state === 'installable') {
        return `
            <div class="settings-row" data-row="install-app">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settings.installApp')}</div>
                    <div class="settings-row-desc">${t('settings.installableDesc')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleInstallApp()">${t('action.install')}</button>
            </div>`;
    }

    const declined = state === 'declined';
    return `
        <div class="settings-row" data-row="install-app">
            <div class="settings-row-main">
                <div class="settings-row-title">${t('settings.installApp')}</div>
                <div class="settings-row-desc">${declined
                    ? t('settings.installDeclined')
                    : t('settings.installUnsupported')}</div>
            </div>
        </div>`;
}

/**
 * The language switcher: the same segmented control the reps/time mode switch
 * uses, so it inherits a control that is already sized and styled to pass the
 * tap-target and contrast checks. The labels are endonyms on purpose - see
 * LANGUAGES in i18n.js.
 */
function languageRowHtml() {
    const active = getLang();
    // Buttons with role="radio", not divs with a class: the picker is a control,
    // and a div is neither focusable nor announced. The selected state is
    // written here, at render time - setLang() redraws this screen, so there is
    // no handler that has to keep aria-checked in step with .active.
    const options = LANGUAGES.map((l) => `
        <button type="button" class="mode-option ${l.code === active ? 'active' : ''}"
                role="radio" aria-checked="${l.code === active}"
                onclick="window.handleSettingsLang('${l.code}')">${l.label}</button>`).join('');

    return `
        <div class="settings-row" data-row="language">
            <div class="settings-row-main">
                <div class="settings-row-desc">${t('settings.languageDesc')}</div>
            </div>
            <div class="mode-switch" data-lang-switch role="radiogroup"
                 aria-label="${t('settings.language')}">${options}</div>
        </div>`;
}

/**
 * What a tap on a drill does. The description says what the CURRENT choice does
 * with the other action, because that is the question either one raises.
 */
function drillTapRowHtml() {
    const active = getDrillTap();
    const options = ['play', 'edit'].map((mode) => `
        <button type="button" class="mode-option ${mode === active ? 'active' : ''}"
                role="radio" aria-checked="${mode === active}"
                onclick="window.handleSettingsDrillTap('${mode}')">${t(`settings.drillTap.${mode}`)}</button>`).join('');

    return `
        <div class="settings-row stacked" data-row="drill-tap">
            <div class="settings-row-main">
                <div class="settings-row-title">${t('settings.drillTap.title')}</div>
                <div class="settings-row-desc">${t(`settings.drillTap.${active}Desc`)}</div>
            </div>
            <div class="mode-switch" role="radiogroup"
                 aria-label="${t('settings.drillTap.title')}">${options}</div>
        </div>`;
}

export function handleSettingsDrillTap(mode) {
    setDrillTap(mode);
    renderSettings();
}

/**
 * The browser's own install dialog is the only way to install - there is no
 * API for it. The toast is there to confirm the outcome, because the dialog
 * looks identical whether it worked or not.
 */
export async function handleInstallApp() {
    if (getInstallState() !== 'installable') return;
    const accepted = await promptInstall();
    if (accepted) showToast(t('toast.installing'));
}

/**
 * The AI assistant's settings, in whichever state the configuration is in.
 *
 * Everything here is a mirror of `nova_ai_config`. The key itself is only ever
 * shown masked, and only ever written back through a handler - there is no path
 * from this template to localStorage that does not go through
 * `aiConfig.setConfig()`.
 *
 * Note what is NOT here: a hardcoded model id. §16 Q6 - model ids change, are
 * region- and account-dependent, and a stale default is a confusing first run.
 * "Fetch model list" asks the endpoint; the field stays free text so a
 * self-hosted proxy works.
 *
 * In `follow-text` mode the voice fields are hidden rather than disabled: a
 * greyed-out field full of values that are not being used is worse than no
 * field at all, and the "Following: <model>" line already says what is in use.
 */
function aiSettingsHtml() {
    const c = getAiConfig();
    // The wake word needs the browser's microphone. With a voice model set the
    // microphone records and sends a clip instead, so there is nothing listening
    // for a phrase - and a toggle that switches on something that cannot happen
    // is worse than one that explains itself. The setting itself is remembered
    // either way, so detaching the model brings it straight back.
    const wakeBlocked = apiSttReady();
    const options = (slot) => PROVIDER_IDS.map(id => {
        const selected = c[slot].provider === id ? ' selected' : '';
        return `<option value="${id}"${selected}>${t(`provider.${id}`)}</option>`;
    }).join('');

    const own = c.voice.mode === 'own';
    const following = c.voice.mode === 'follow-text';

    return `
        <section class="settings-section" data-section="ai">
            <div class="ai-note intro" data-note="ai-intro">${t('settingsAi.intro')}</div>

            <div class="ai-subgroup"><span class="ai-subgroup-title">${t('settingsAi.groupModel')}</span></div>
            <div class="settings-row" data-row="ai-text">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settingsAi.textModel')}</div>
                    <div class="settings-row-desc">${t('settingsAi.textModelDesc')}</div>
                </div>
            </div>

            <div class="ai-field">
                <label class="ai-field-label" for="ai-provider">${t('settingsAi.provider')}</label>
                <select class="ai-select" id="ai-provider"
                        onchange="window.handleAiField('text','provider',this.value)">${options('text')}</select>
            </div>
            <div class="ai-field">
                <label class="ai-field-label" for="ai-base">${t('settingsAi.baseUrl')}</label>
                <input class="ai-input mono" id="ai-base" type="url" inputmode="url"
                       value="${esc(c.text.baseUrl)}" placeholder="https://openrouter.ai/api/v1"
                       onchange="window.handleAiField('text','baseUrl',this.value)">
            </div>
            <div class="ai-field">
                <label class="ai-field-label" for="ai-key">${t('settingsAi.apiKey')}</label>
                <input class="ai-input mono" id="ai-key" type="password" autocomplete="off"
                       spellcheck="false" value="${esc(c.text.apiKey)}"
                       onchange="window.handleAiField('text','apiKey',this.value)">
                ${c.text.apiKey ? `
                <div class="ai-key-state">
                    <span data-ai-key-mask>${maskKey(c.text.apiKey)}</span>
                    <span>${c.sessionOnly ? t('settingsAi.keySessionOnly') : t('settingsAi.keyStored')}</span>
                </div>` : `
                <div class="ai-note" data-note="ai-key-empty">${t('settingsAi.keyEmpty')}</div>`}
            </div>
            <div class="ai-field">
                <label class="ai-field-label" for="ai-model">${t('settingsAi.model')}</label>
                <input class="ai-input mono" id="ai-model" type="text" list="ai-model-list"
                       value="${esc(c.text.model)}"
                       onchange="window.handleAiField('text','model',this.value)">
                <datalist id="ai-model-list"></datalist>
                <div class="ai-btn-row">
                    <button class="settings-btn" onclick="window.aiFetchModels()">${t('settingsAi.fetchModels')}</button>
                    <button class="settings-btn" onclick="window.aiTestConnection()">${t('settingsAi.testConnection')}</button>
                </div>
                <div class="ai-test-result" data-ai-test></div>
            </div>

            <div class="ai-subgroup"><span class="ai-subgroup-title">${t('settingsAi.groupVoice')}</span></div>
            <div class="ai-toggle-row" data-row="ai-voice-mode">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settingsAi.voiceModel')}</div>
                    <div class="settings-row-desc">${following
                        ? (c.text.model
                            // Escaped: the model id arrives from GET /models, i.e.
                            // from a remote server, and `t()` does not escape its
                            // parameters. The field two rows up already did this.
                            ? t('settingsAi.following', { model: esc(c.text.model) })
                            : t('settingsAi.followingNone'))
                        : t('settingsAi.followTextDesc')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleAiVoiceMode('${own ? 'follow-text' : 'own'}')">
                    ${own ? t('settingsAi.followText') : t('settingsAi.detach')}
                </button>
            </div>

            ${own ? `
            <div class="ai-field">
                <label class="ai-field-label" for="ai-v-provider">${t('settingsAi.provider')}</label>
                <select class="ai-select" id="ai-v-provider"
                        onchange="window.handleAiField('voice','provider',this.value)">${options('voice')}</select>
            </div>
            <div class="ai-field">
                <label class="ai-field-label" for="ai-v-base">${t('settingsAi.baseUrl')}</label>
                <input class="ai-input mono" id="ai-v-base" type="url" inputmode="url"
                       value="${esc(c.voice.baseUrl)}"
                       onchange="window.handleAiField('voice','baseUrl',this.value)">
            </div>
            <div class="ai-field">
                <label class="ai-field-label" for="ai-v-key">${t('settingsAi.apiKey')}</label>
                <input class="ai-input mono" id="ai-v-key" type="password" autocomplete="off"
                       spellcheck="false" value="${esc(c.voice.apiKey)}"
                       onchange="window.handleAiField('voice','apiKey',this.value)">
            </div>
            <div class="ai-field">
                <label class="ai-field-label" for="ai-v-model">${t('settingsAi.model')}</label>
                <input class="ai-input mono" id="ai-v-model" type="text"
                       value="${esc(c.voice.model)}"
                       onchange="window.handleAiField('voice','model',this.value)">
            </div>` : ''}

            <div class="ai-field">
                <label class="ai-field-label" for="ai-lang">${t('settingsAi.language')}</label>
                <select class="ai-select" id="ai-lang" onchange="window.handleAiLanguage(this.value)">
                    <option value=""${c.voice.language ? '' : ' selected'}>${t('settingsAi.languageInherit')}</option>
                    <option value="en"${c.voice.language === 'en' ? ' selected' : ''}>English</option>
                    <option value="es"${c.voice.language === 'es' ? ' selected' : ''}>Español</option>
                </select>
            </div>

            <div class="ai-subgroup"><span class="ai-subgroup-title">${t('settingsAi.groupBehaviour')}</span></div>
            <div class="ai-toggle-row" data-row="ai-screen-lock">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('ai.screenLock')}</div>
                    <div class="settings-row-desc">${isScreenLockSupported()
                        ? t('ai.screenLockDesc')
                        : t('ai.screenLockUnsupported')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleAiToggle('screenLock')"
                        aria-pressed="${c.screenLock}"
                        ${isScreenLockSupported() ? '' : 'disabled'}>${c.screenLock ? t('action.on') : t('action.off')}</button>
            </div>

            ${wakeBlocked ? `<div class="ai-note" data-note="ai-wake-blocked">${t('ai.wakeNeedsBrowser')}</div>` : ''}
            <div class="ai-toggle-row" data-row="ai-wake">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('ai.wake')}</div>
                    <div class="settings-row-desc">${wakeBlocked ? t('ai.wakeNeedsBrowser') : t('ai.wakeDesc')}</div>
                </div>
                <button class="settings-btn" ${wakeBlocked ? 'disabled' : `onclick="window.handleAiToggle('wake')"`}
                        aria-pressed="${c.wake.enabled}">${c.wake.enabled ? t('action.on') : t('action.off')}</button>
            </div>

            ${c.wake.enabled ? `
            <div class="ai-field">
                <label class="ai-field-label" for="ai-wake-phrases">${t('ai.wakePhrases')}</label>
                <input class="ai-input mono" id="ai-wake-phrases" type="text"
                       value="${esc(c.wake.phrases.join(', '))}"
                       placeholder="hey nova, ok nova, nova"
                       onchange="window.handleAiWakePhrases(this.value)">
                <div class="ai-note">${t('ai.wakePhrasesDesc')}</div>
            </div>` : ''}

            <div class="ai-toggle-row" data-row="ai-speak">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settingsAi.speakReplies')}</div>
                    <div class="settings-row-desc">${t('settingsAi.speakRepliesDesc')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleAiToggle('speak')"
                        aria-pressed="${c.speak}">${c.speak ? t('action.on') : t('action.off')}</button>
            </div>

            <div class="ai-toggle-row" data-row="ai-remember">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settingsAi.remember')}</div>
                    <div class="settings-row-desc">${t('settingsAi.rememberDesc')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleAiToggle('remember')"
                        aria-pressed="${c.remember}">${c.remember ? t('action.on') : t('action.off')}</button>
            </div>

            <div class="ai-toggle-row" data-row="ai-session-only">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('settingsAi.sessionOnly')}</div>
                    <div class="settings-row-desc">${t('settingsAi.keySessionOnly')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleAiToggle('sessionOnly')"
                        aria-pressed="${c.sessionOnly}">${c.sessionOnly ? t('action.on') : t('action.off')}</button>
            </div>

            ${c.text.apiKey ? `
            <div class="ai-note warn">${t('settingsAi.keyWarning')}</div>

            <div class="ai-btn-row">
                <button class="settings-btn danger" onclick="window.handleAiClearKey()">${t('settingsAi.clearKey')}</button>
            </div>
            <div class="ai-note">${t('settingsAi.clearKeyDesc')}</div>` : ''}
        </section>`;
}

/**
 * Which groups the user has opened.
 *
 * `renderSettings()` is called on `presets-updated`, `stats-updated`,
 * `pwa-state-changed` and `locale-changed`, and it rebuilds the whole body from
 * a template. Without this, tapping a theme would snap every group shut - the
 * screen would close itself under the user's thumb, which is worse than the
 * long page it replaced.
 *
 * NO group starts open. It was two - Appearance and Language - then one, and
 * the note that survived each round said the same thing: the screen is ten
 * groups now, and the opened one pushed it off a phone even after the Training
 * and Account groups joined. Measured by tools/check-app.mjs on the real page:
 * 1053px of content on a 932px screen with Appearance open, i.e. the last group
 * and the footer were below the fold before the user had done anything.
 *
 * Collapsing the last one costs nothing, because every closed row already
 * answers the question you would have opened it for: the theme by name, the
 * language by name, "Not set up" or "Configured" for the assistant, the session
 * count for the history, the last backup date for the account. See `group()` -
 * a note is required for exactly this reason.
 */
const openGroups = new Set();

/**
 * A group to expand on the next render, asked for by another screen.
 *
 * It is held rather than written into `openGroups` directly because
 * `captureOpenGroups()` reads the live DOM at the START of `renderSettings`
 * and clears the set from there. Seeding it before the call therefore works
 * only when the body happens to be empty - on a re-open the previous render's
 * state wipes it and the group the user was sent to stays shut.
 */
let pendingGroup = null;

const CHEVRON = `<svg class="settings-group-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>`;

/**
 * One collapsible group. `note` is the live status shown on the closed row, so
 * the screen can be scanned without opening anything.
 */
const group = (id, titleKey, bodyHtml, note = '') => `
    <details class="settings-group" data-group="${id}"${openGroups.has(id) ? ' open' : ''}>
        <summary class="settings-group-head">
            <span class="settings-group-title">${t(titleKey)}</span>
            ${note ? `<span class="settings-group-note">${note}</span>` : ''}
            ${CHEVRON}
        </summary>
        <div class="settings-group-body">${bodyHtml}</div>
    </details>`;

/**
 * Remember which groups are open, by reading them BEFORE the body is
 * overwritten.
 *
 * The obvious version - a `toggle` listener per group - is wrong, and the
 * suite caught it: `toggle` is queued as a task, so it has not run yet when the
 * `click` that caused it is followed synchronously by a re-render. The state
 * was therefore always one render stale, and the group a user had just opened
 * snapped shut. Reading the live DOM here is synchronous and cannot be.
 *
 * On the very first render the body is empty, so the defaults in `openGroups`
 * stand - which is what "nothing starts open" means. After that, whatever the
 * user left open is what stays open.
 */
function captureOpenGroups(root) {
    const found = root.querySelectorAll('details.settings-group');
    if (!found.length) return;
    openGroups.clear();
    for (const d of found) {
        if (d.open) openGroups.add(d.dataset.group);
    }
}

/** Render the whole screen. Cheap enough to redraw after any change. */
export /**
 * What the closed "AI assistant" row says. The point of a collapsed group is
 * that you can still read it, so this has to be the answer to "is it set up?"
 * without opening anything.
 *
 * It used to return `config.text.model` - `deepseek/deepseek-chat` on a phone,
 * which is gibberish to the person the row is for, and the one string on this
 * screen a hostile `/models` response could have reached. The id stays inside
 * the group where it belongs; the row answers the only question it is for.
 */
function aiGroupNote() {
    return isTextConfigured() ? t('settingsAi.configured') : t('settingsAi.notConfigured');
}

/**
 * The Training group: the drill's audio and vibration cues.
 *
 * Two toggles and a live status note, because every collapsed group has to say
 * what is inside it. The vibration row is only rendered when the device has a
 * motor - a disabled toggle on a desktop is a feature that looks broken rather
 * than absent - while the stored preference is kept either way, so moving to a
 * phone later does not silently turn it off.
 */
function trainingGroupNote() {
    const prefs = getTrainingPrefs();
    const anyCue = prefs.sound || (prefs.vibrate && isVibrationSupported());
    return anyCue ? t('settings.trainingOn') : t('settings.trainingOff');
}

function trainingRowsHtml() {
    const prefs = getTrainingPrefs();
    const toggle = (field, titleKey, descKey) => `
        <div class="settings-row" data-row="training-${field}">
            <div class="settings-row-main">
                <div class="settings-row-title">${t(titleKey)}</div>
                <div class="settings-row-desc">${t(descKey)}</div>
            </div>
            <button class="settings-btn" onclick="window.handleTrainingToggle('${field}')"
                    aria-pressed="${!!prefs[field]}">
                ${prefs[field] ? t('action.on') : t('action.off')}
            </button>
        </div>`;

    const stepper = (field, titleKey, descKey, valueText) => `
        <div class="settings-row stacked" data-row="training-${field}">
            <div class="settings-row-main">
                <div class="settings-row-title">${t(titleKey)}</div>
                <div class="settings-row-desc">${t(descKey)}</div>
            </div>
            <div class="settings-stepper">
                <button type="button" class="settings-step" onclick="window.handleTrainingStep('${field}', -1)"
                        aria-label="${esc(t('a11y.decrease', { name: t(titleKey) }))}">&minus;</button>
                <span class="calib-value" id="training-${field}-val">${esc(valueText)}</span>
                <button type="button" class="settings-step" onclick="window.handleTrainingStep('${field}', 1)"
                        aria-label="${esc(t('a11y.increase', { name: t(titleKey) }))}">+</button>
            </div>
        </div>`;

    const countdownText = t('settings.secondsShort', { n: prefs.countdown });
    const goalText = prefs.goalMin > 0
        ? t('unit.minutes', { n: prefs.goalMin })
        : t('settings.trainingGoalOff');

    return `
                        ${toggle('sound', 'settings.trainingSound', 'settings.trainingSoundDesc')}
                        ${isVibrationSupported()
                            ? toggle('vibrate', 'settings.trainingVibrate', 'settings.trainingVibrateDesc')
                            : ''}
                        ${stepper('countdown', 'settings.trainingCountdown', 'settings.trainingCountdownDesc', countdownText)}
                        ${stepper('goal', 'settings.trainingGoal', 'settings.trainingGoalDesc', goalText)}
                        ${toggle('remote', 'settings.trainingRemote', 'settings.trainingRemoteDesc')}`;
}

/** The same idea for the App group: installable, offline-ready, or neither. */
function appGroupNote() {
    const state = getInstallState();
    if (state === 'installed') return t('settings.installed');
    if (isOfflineReady()) return t('settings.offlineReadyShort');
    return t('settings.offlinePreparingShort');
}

/**
 * The account group.
 *
 * Two states and no third: signed out, or signed in with a backup button. Both
 * say plainly that this is optional - the app above this group works with no
 * account at all, and copy that implies otherwise would be a lie the user only
 * finds out about when they decline.
 *
 * The email goes through `esc()`. It is the user's own address rather than
 * something a stranger typed, but it is the only untrusted string on this
 * screen, and one `esc()` is cheaper than being the screen where that changes.
 */
function accountHtml() {
    const user = getUser();
    // The key reassurance is outside the branch on purpose. It is the thing
    // that makes signing in feel safe, so it is the thing to read *before*
    // signing in - hiding it behind a session would put it exactly one step
    // too late.
    const keyRow = `
        <div class="settings-row" data-row="key-stays-here">
            <div class="settings-row-main">
                <div class="settings-row-desc">${t('account.keyStaysHere')}</div>
            </div>
        </div>`;

    if (!isSignedIn() || !user) {
        return `
            <div class="settings-row" data-row="sign-in">
                <div class="settings-row-main">
                    <div class="settings-row-title">${t('account.signIn')}</div>
                    <div class="settings-row-desc">${t('account.signInDesc')}</div>
                </div>
                <button class="settings-btn" onclick="window.handleSignIn()">${t('account.signIn')}</button>
            </div>${keyRow}`;
    }
    const lastSync = getLastSyncAt();
    const when = lastSync ? formatWhen(lastSync) : '';
    return `
        <div class="settings-row" data-row="account-state">
            <div class="settings-row-main">
                <div class="settings-row-title">${esc(user.email || user.name || t('account.signedInShort'))}</div>
                <div class="settings-row-desc">${when ? t('account.backupAt', { when: esc(when) }) : t('account.backupNever')}</div>
            </div>
        </div>
        <div class="settings-row" data-row="backup-now">
            <div class="settings-row-main">
                <div class="settings-row-title">${t('account.backupNow')}</div>
                <div class="settings-row-desc">${t('account.backupNowDesc')}</div>
            </div>
            <button class="settings-btn" onclick="window.handleCloudBackup()">${t('account.backupAction')}</button>
        </div>
        <div class="settings-row" data-row="restore-backup">
            <div class="settings-row-main">
                <div class="settings-row-title">${t('account.restore')}</div>
                <div class="settings-row-desc danger-text">${t('account.restoreDesc')}</div>
            </div>
            <button class="settings-btn" onclick="window.handleCloudRestore()">${t('action.restore')}</button>
        </div>
        <div class="settings-row" data-row="sign-out">
            <div class="settings-row-main">
                <div class="settings-row-title">${t('account.signOut')}</div>
                <div class="settings-row-desc">${t('account.signOutDesc')}</div>
            </div>
            <button class="settings-btn" onclick="window.handleSignOut()">${t('account.signOut')}</button>
        </div>${keyRow}`;
}

/** What the closed row says, per the rule that a collapsed group is scannable. */
function accountGroupNote() {
    if (!isSignedIn()) return t('account.signedOutShort');
    // The backup time is the thing a returning user scans for; "signed in" is
    // a state they can infer from the fact that the row exists at all.
    const lastSync = getLastSyncAt();
    const when = lastSync ? formatNoteWhen(lastSync) : '';
    return when ? t('account.backupAtShort', { when }) : t('account.backupNever');
}

/**
 * A timestamp in the app's own language, not a machine one.
 *
 * `toLocaleString` with no options is deliberately not what is wanted here -
 * "1/2/2026, 3:04:05 PM" is a date a person reads, and the settings list is
 * full of sentences rather than a data table.
 */
function formatWhen(iso) {
    try {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleString(getLang(), {
            dateStyle: 'medium',
            timeStyle: 'short'
        });
    } catch {
        return '';
    }
}

/**
 * The compact form for a group's status note.
 *
 * The note is capped at 45% of the summary row and ellipsised, so
 * "21/11/2026, 1:08" would lose the part that matters - and at 320px even
 * "21 nov" overflows. The full timestamp is still inside the group; this is the
 * bit that answers "did I back this up recently?" at a glance.
 */
function formatNoteWhen(iso) {
    try {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleDateString(getLang(), { day: 'numeric', month: 'numeric' });
    } catch {
        return '';
    }
}

export function renderSettings() {
    const body = document.getElementById('settings-body');
    if (!body) return;

    // Read what is open now, before the template replaces it all.
    captureOpenGroups(body);

    const active = currentTheme();
    const presetCount = getPresets().length;
    const sessionCount = getTotals().sessions;

    const themeCards = THEMES.map(theme => `
        <button class="theme-card ${theme.id === active ? 'active' : ''}"
                data-theme-card="${theme.id}"
                aria-pressed="${theme.id === active}"
                onclick="window.handleSettingsTheme('${theme.id}')">
            <span class="theme-swatch" style="background:${theme.swatch}"></span>
            <span class="theme-name">${t(`theme.${theme.id}`)}</span>
            <span class="theme-check" aria-hidden="true">&#10003;</span>
        </button>`).join('');

    body.innerHTML = `
                ${group('appearance', 'settings.appearance', `
                        <div class="theme-grid">${themeCards}</div>
        `, t(`theme.${active}`))}
        ${group('language', 'settings.language', `
                        ${languageRowHtml()}
        `, t(`lang.${getLang()}`))}
        ${group('training', 'settings.training', trainingRowsHtml(), trainingGroupNote())}
        ${group('ai', 'settingsAi.section', `${aiSettingsHtml()}`, aiGroupNote())}
        ${group('presets', 'settings.presets', `
                        <div class="settings-row" data-row="manage-presets">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.managePresets')}</div>
                                <div class="settings-row-desc">${t('settings.presetsInLibrary', { n: presetCount })}</div>
                            </div>
                            <button class="settings-btn" onclick="window.openPresetSheet()">${t('action.open')}</button>
                        </div>
                        <div class="settings-row" data-row="export-presets-json">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.exportPresets')}</div>
                                <div class="settings-row-desc">${t('settings.exportPresetsJsonDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="window.exportPresetsJSON()">JSON</button>
                        </div>
                        <div class="settings-row" data-row="export-presets-csv">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.exportPresets')}</div>
                                <div class="settings-row-desc">${t('settings.exportPresetsCsvDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="window.exportPresetsCSV()">CSV</button>
                        </div>
                        <div class="settings-row" data-row="import-presets">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.importPresets')}</div>
                                <div class="settings-row-desc">${t('settings.importPresetsDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="window.handlePresetImportPick()">${t('action.import')}</button>
                        </div>
                        <div class="settings-row" data-row="reset-presets">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.resetPresets')}</div>
                                <div class="settings-row-desc">${t('settings.resetPresetsDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="window.handleResetPresets()">${t('action.reset')}</button>
                        </div>
        `, t('settings.presetsInLibrary', { n: presetCount }))}
        ${group('drills', 'settings.drills', `
                        ${drillTapRowHtml()}
                        <div class="settings-row" data-row="export-drills">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.exportDrills')}</div>
                                <div class="settings-row-desc">${t('settings.exportDrillsDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="exportCustomDrills()">${t('action.export')}</button>
                        </div>
                        <div class="settings-row" data-row="import-drills">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.importDrills')}</div>
                                <div class="settings-row-desc">${t('settings.importDrillsDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="document.getElementById('csv-input').click()">${t('action.import')}</button>
                        </div>
                        <div class="settings-row" data-row="save-default">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.saveAsDefault')}</div>
                                <div class="settings-row-desc">${t('settings.saveAsDefaultDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="window.saveAsDefault()">${t('action.save')}</button>
                        </div>
                        <div class="settings-row" data-row="restore-default">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.restoreDefaults')}</div>
                                <div class="settings-row-desc">${t('settings.restoreDefaultsDesc')}</div>
                            </div>
                            <button class="settings-btn" onclick="window.resetToDefault()">${t('action.restore')}</button>
                        </div>
        `, t(`settings.drillTap.${getDrillTap()}Note`))}
        ${group('statistics', 'settings.statistics', `
                        <div class="settings-row" data-row="open-stats">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.trainingHistory')}</div>
                                <div class="settings-row-desc">${t('settings.trainingHistoryDesc', { n: sessionCount })}</div>
                            </div>
                            <button class="settings-btn" onclick="window.openStatsFromSettings()">${t('action.open')}</button>
                        </div>
        `, t('settings.sessionCount', { n: sessionCount }))}
        ${group('app', 'settings.app', `
                        ${installRowHtml()}
                        <div class="settings-row" data-row="offline-ready">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.offlineUse')}</div>
                                <div class="settings-row-desc">${isOfflineReady()
                                    ? t('settings.offlineReady')
                                    : t('settings.offlinePreparing')}</div>
                            </div>
                        </div>
        `, appGroupNote())}
        ${group('account', 'account.section', `${accountHtml()}`, accountGroupNote())}
        ${group('data', 'settings.data', `
                        <div class="settings-row" data-row="reset-stats">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.resetStats')}</div>
                                <div class="settings-row-desc danger-text">${t('settings.resetStatsDesc', { balls: appStats.balls, drills: appStats.drills })}</div>
                            </div>
                            <button class="settings-btn" onclick="window.resetStats()">${t('action.reset')}</button>
                        </div>
                        <div class="settings-row" data-row="factory-reset">
                            <div class="settings-row-main">
                                <div class="settings-row-title">${t('settings.factoryReset')}</div>
                                <div class="settings-row-desc danger-text">${t('settings.factoryResetDesc')}</div>
                            </div>
                            <button class="settings-btn danger" onclick="window.factoryReset()">${t('action.erase')}</button>
                        </div>
        `, t('settings.dataNote'))}
        <div class="settings-foot">${footHtml()}</div>`;

    revealPendingGroup();
}

/**
 * Expand the group another screen asked for, now that the DOM exists.
 *
 * The group id is matched against the rendered rows rather than interpolated
 * into a selector: it arrives from an event, and there is no reason to hand a
 * caller a way to build a query out of one.
 */
function revealPendingGroup() {
    if (!pendingGroup) return;
    const wanted = pendingGroup;
    pendingGroup = null;
    const details = [...document.querySelectorAll('#settings-body details.settings-group')]
        .find((d) => d.dataset.group === wanted);
    if (!details) return;
    details.open = true;
    // Twice: once now, which is enough because the view is already visible and
    // `scrollIntoView` forces layout, and once on the next frame, which settles
    // it if a font or a reflow moved the group. `scroll-margin-top` on the
    // group (style.css) is what keeps it clear of the sticky header instead of
    // landing underneath it.
    const toGroup = () => {
        try { details.scrollIntoView({ block: 'start' }); } catch { /* ancient: no options */ }
    };
    toGroup();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(toGroup);
}

/**
 * Picking a theme must not bounce the user out of Settings - the whole point
 * of moving themes here is to compare all four side by side. Same for the
 * language: switch it and stay on the screen to see the result.
 */
// --- the AI assistant's settings handlers -----------------------------------
//
// Every one of these writes through `setAiConfig()`, which normalizes on the
// way in and persists through the same try/catch the rest of the app uses. The
// screen is redrawn afterwards rather than patched in place, so what is on
// screen is always what is stored.

export function handleAiField(slot, field, value) {
    if (slot !== 'text' && slot !== 'voice') return;
    // Picking a provider fills in its base URL - but only when the field is
    // still empty or still on a provider default, so it never overwrites a
    // self-hosted URL somebody typed by hand.
    if (field === 'provider') {
        const c = getAiConfig();
        const current = normalizeBaseUrl(c[slot].baseUrl);
        const known = Object.values(PROVIDERS).map(p => p.baseUrl).filter(Boolean);
        if (!current || known.includes(current)) {
            setAiConfig({ [slot]: { provider: value, baseUrl: PROVIDERS[value]?.baseUrl || '' } });
            renderSettings();
            return;
        }
    }
    setAiConfig({ [slot]: { [field]: value } });
    showToast(t('settingsAi.savedMsg'));
    renderSettings();
}

/**
 * "Use the text model for voice too" is a MODE, not a copy and not a shared
 * pointer - see the header of aiConfig.js. Switching to `own` seeds the voice
 * slot from what the text slot currently says, so detaching does not leave you
 * staring at four empty fields wondering what it used to be.
 */
export function handleAiVoiceMode(mode) {
    const c = getAiConfig();
    if (mode === 'own' && c.voice.mode !== 'own') {
        setAiConfig({ voice: { mode: 'own', provider: c.text.provider, baseUrl: c.text.baseUrl, model: c.text.model, apiKey: c.text.apiKey } });
    } else {
        setAiConfig({ voice: { mode: 'follow-text' } });
    }
    renderSettings();
}

/** '' means "same as the app", which is the app's one rule everywhere else. */
export function handleAiLanguage(code) {
    setAiConfig({ voice: { language: code === 'en' || code === 'es' ? code : '' } });
    renderSettings();
}

export function handleAiToggle(field) {
    const c = getAiConfig();
    if (field === 'speak' || field === 'remember' || field === 'sessionOnly' || field === 'screenLock') {
        setAiConfig({ [field]: !c[field] });
    } else if (field === 'wake') {
        setAiConfig({ wake: { enabled: !c.wake.enabled } });
    }
    // Arming or disarming belongs to whoever is listening, and the panel
    // redraws itself, so tell it.
    if (field === 'wake' || field === 'screenLock') document.dispatchEvent(new CustomEvent('ai-voice-settings'));
    renderSettings();
}

/** "hey nova, ok nova" -> the phrase list. Junk entries are dropped by normalizeConfig. */
export function handleAiWakePhrases(value) {
    setAiConfig({ wake: { phrases: String(value ?? '').split(',') } });
    showToast(t('settingsAi.savedMsg'));
    renderSettings();
}

/** Forget the key. Everything else about the configuration stays. */
export function handleAiClearKey() {
    clearAiKey();
    showToast(t('settingsAi.cleared'));
    renderSettings();
}

/**
 * Ask the endpoint what models it has. The result fills a <datalist> rather
 * than a <select>: §16 Q6 - a self-hosted proxy may have ids the picker never
 * heard of, so the field has to stay free text and the list is only a hint.
 */
export async function aiFetchModels({ fetchImpl = fetch } = {}) {
    const slot = getAiConfig().text;
    if (!slot.baseUrl || !slot.apiKey) {
        setAiTestResult(t('settingsAi.failed'), 'bad');
        return [];
    }
    setAiTestResult(t('settingsAi.testing'), '');

    try {
        const res = await fetchImpl(modelsUrl(slot), { headers: buildHeaders(slot, { json: false }) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const ids = (Array.isArray(data?.data) ? data.data : [])
            .map(m => m?.id).filter(id => typeof id === 'string').slice(0, 200);

        const list = document.getElementById('ai-model-list');
        if (list) {
            list.innerHTML = '';
            for (const id of ids) {
                const opt = document.createElement('option');
                opt.value = id;
                list.appendChild(opt);
            }
        }
        setAiTestResult(ids.length
            ? t('settingsAi.modelsLoaded', { n: ids.length })
            : t('settingsAi.noModels'), ids.length ? 'ok' : 'bad');
        return ids;
    } catch (err) {
        // The message is redacted on the way out: a provider that echoes the
        // Authorization header into its own error body is a real thing, and
        // that text ends up in the DOM and in a screenshot.
        setAiTestResult(`${t('settingsAi.failed')}: ${redactAi(err?.message || String(err))}`, 'bad');
        return [];
    }
}

/** One real request, and a real answer, rather than a "looks configured" tick. */
export async function aiTestConnection({ fetchImpl = fetch } = {}) {
    const slot = getAiConfig().text;
    if (!isTextConfigured()) {
        setAiTestResult(t('settingsAi.failed'), 'bad');
        return false;
    }
    setAiTestResult(t('settingsAi.testing'), '');

    try {
        // No maxTokens override, and the absence of one IS the fix. This used
        // to send 8, to make a ping cheap - but max_tokens is a THINKING budget
        // and not a reply length (see DEFAULT_MAX_TOKENS). A reasoning model
        // spends the whole 8 on reasoning, emits zero content deltas, and ends
        // with finish_reason "length"; this button then reported a perfectly
        // reachable endpoint as "Could not reach that endpoint", which is the
        // worst possible answer to give somebody who is mid-setup. An unspent
        // ceiling costs nothing, and a ceiling too small to think in costs the
        // entire test.
        const res = await chat({
            messages: [{ role: 'user', content: 'ping' }],
            fetchImpl,
            slot
        });

        if (res?.text) {
            setAiTestResult(t('settingsAi.ok'), 'ok');
            return true;
        }
        if (res?.finishReason === 'length') {
            // The endpoint answered, which is the question this button asks.
            // Reporting that as a failure would be the same lie in the other
            // direction: the key is good and the model is reachable.
            setAiTestResult(t('settingsAi.okSpentBudget'), 'ok');
            return true;
        }
        setAiTestResult(t('settingsAi.failed'), 'bad');
        return false;
    } catch (err) {
        setAiTestResult(`${t('settingsAi.failed')}: ${redactAi(err?.message || String(err))}`, 'bad');
        return false;
    }
}

/** The result line, as text. Never as markup. */
function setAiTestResult(text, kind) {
    const node = document.querySelector('#settings-body [data-ai-test]');
    if (!node) return;
    node.className = `ai-test-result${kind ? ' ' + kind : ''}`;
    node.textContent = text;
}

export function handleSettingsTheme(id) {
    setTheme(id, { closeMenu: false });
    renderSettings();
}

export function handleSettingsLang(code) {
    if (code === getLang()) return;
    setLang(code);
    // setLang() has already fired 'locale-changed', which redraws this screen
    // through the listener at the bottom of this file. Redrawing here as well
    // would be harmless but pointless, so this is deliberately the last line.
}

/**
 * Flip one of the Training cues. The tap is a user gesture, so it is also the
 * one place outside a drill where an AudioContext can be unlocked - that is
 * what makes the first beep of the next countdown reliable.
 */
export function handleTrainingToggle(field) {
    if (field !== 'sound' && field !== 'vibrate' && field !== 'remote') return;
    const prefs = getTrainingPrefs();
    setTrainingPrefs({ [field]: !prefs[field] });
    document.dispatchEvent(new CustomEvent('training-prefs-updated'));
    renderSettings();
}

/** Step the countdown (0..5 s) or the session goal (off / 5..120 by 5 min). */
export function handleTrainingStep(field, dir) {
    const prefs = getTrainingPrefs();
    const step = Number(dir) < 0 ? -1 : 1;
    if (field === 'countdown') {
        const next = Math.max(COUNTDOWN_MIN, Math.min(COUNTDOWN_MAX, prefs.countdown + step));
        setTrainingPrefs({ countdown: next });
    } else if (field === 'goal') {
        let next;
        if (prefs.goalMin <= 0) {
            next = step > 0 ? GOAL_MIN : 0;
        } else {
            next = prefs.goalMin + step * GOAL_STEP;
            if (next < GOAL_MIN) next = 0;
            if (next > GOAL_MAX) next = GOAL_MAX;
        }
        setTrainingPrefs({ goalMin: next });
    } else {
        return;
    }
    document.dispatchEvent(new CustomEvent('training-prefs-updated'));
    renderSettings();
}

export function handlePresetImportPick() {
    document.getElementById('preset-file-input')?.click();
}

// Escape closes the topmost full screen, matching every other overlay in the
// app. This is the only Escape handler in the stack: Statistics and the
// assistant sit above Settings, and two listeners would both fire on one
// keypress. It cannot live in statsUi.js either, because Settings imports that
// module - its dependency is evaluated first, so a listener there would close
// Statistics before this one got to look, and one Escape would close both.
//
// The order below IS the z-order: assistant 170, Statistics 160, Settings 150.
// Checking them out of order closes the wrong screen and leaves the topmost
// one up, which is worse than closing nothing.
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    // The editor's ⋯ menu is the topmost thing there is when it is open, and
    // the editor is a modal above every screen this handler closes. One
    // Escape dismisses the menu and stops there: without the `return` the same
    // keypress also closed whatever was underneath, which is the trap the
    // Statistics note above describes. editor.js does the dismissing - this
    // file only decides who gets the key.
    if (document.querySelector('#editor-modal.open details.ball-more[open]')) {
        document.dispatchEvent(new CustomEvent('editor-dismiss'));
        return;
    }
    if (isAiOpen()) { closeAiView(); return; }
    if (isStatsOpen()) { closeStatsView(); return; }
    if (open) closeSettings();
});

// The preset count and the statistics line both go stale while this screen is
// open, so redraw whenever the data behind them changes.
document.addEventListener('presets-updated', () => { if (open) renderSettings(); });
document.addEventListener('stats-updated', () => { if (open) renderSettings(); });

/**
 * Open Settings with one group already expanded.
 *
 * The assistant panel needs this and cannot call it directly: this module
 * already imports aiUi.js, so importing the other way would be a cycle. A
 * document event is the pattern the rest of the app uses for exactly that
 * (AGENTS.md, "Cross-module talk goes through CustomEvents").
 */export function openSettingsAt(group) {
    if (typeof group === 'string' && group) pendingGroup = group;
    openSettings();
}

document.addEventListener('settings-open', (event) => {
    openSettingsAt(event?.detail?.group);
});

// The install row changes under the user: the browser fires
// beforeinstallprompt some time after load, and the prompt is spent the moment
// it is used. Without this the row would be frozen on whatever it said when
// Settings happened to be opened.
document.addEventListener('pwa-state-changed', () => { if (open) renderSettings(); });

// Every string on this screen comes from t(), so a language change has to
// redraw it. `open` is the same guard the other listeners use: redrawing a
// hidden screen would throw away the scroll position for nothing.
document.addEventListener('locale-changed', () => { if (open) renderSettings(); });

// --- the account and backup handlers -----------------------------------------
//
// All four act on the screen they are on, so each one redraws rather than
// patching a single row: the group's status note changes ("not signed in" ->
// "signed in", "never backed up" -> a timestamp) and the note lives on the
// summary row, which a one-row patch would miss.

/** Leave for the site's own login. There is nothing to render on the way out. */
export async function handleSignIn() {
    try {
        await startSignIn();
    } catch (err) {
        console.error('Could not start sign-in', err);
        showToast(t('account.backupFailed'));
    }
}

export async function handleSignOut() {
    await signOut();
    showToast(t('account.signOut'));
    renderSettings();
}

export async function handleCloudBackup() {
    if (!isSignedIn()) {
        showToast(t('account.needAccount'));
        return;
    }
    const result = await pushBundle();
    if (!result.ok) {
        // Deliberately the same message for "not signed in" and "the network
        // is down": this screen has no way to tell the user which, and
        // guessing wrong is worse than saying it did not go through.
        showToast(t('account.backupFailed'));
        return;
    }
    showToast(t('account.backupDone'));
    renderSettings();
}

export async function handleCloudRestore() {
    if (!isSignedIn()) {
        showToast(t('account.needAccount'));
        return;
    }
    // This overwrites the drills on this device, so it asks first. The answer
    // is the user's decision about their own data, never a default.
    if (!confirm(t('account.restoreConfirm'))) return;

    const result = await restoreFromCloud();
    if (!result.ok) {
        showToast(t('account.restoreFailed'));
        return;
    }
    if (!result.saved || result.applied === null) {
        showToast(t('account.restoreNone'));
        return;
    }

    // A reload is not laziness here, it is the only way it works: the drill
    // lists, the preset library and the stats totals are all read from
    // localStorage once at start-up and held in memory. Writing the values
    // back without reloading would restore the data and leave the screen
    // showing what was there before.
    showToast(t('account.restoreDone'));
    setTimeout(() => location.reload(), 600);
}

window.openSettings = openSettings;
window.closeSettings = closeSettings;
window.handleSettingsTheme = handleSettingsTheme;
window.handleSettingsLang = handleSettingsLang;
window.handleTrainingToggle = handleTrainingToggle;
window.handleTrainingStep = handleTrainingStep;
window.handleSettingsDrillTap = handleSettingsDrillTap;
window.handlePresetImportPick = handlePresetImportPick;
window.handleInstallApp = handleInstallApp;
window.handleSignIn = handleSignIn;
window.handleSignOut = handleSignOut;
window.handleCloudBackup = handleCloudBackup;
window.handleCloudRestore = handleCloudRestore;
window.handleAiField = handleAiField;
window.handleAiVoiceMode = handleAiVoiceMode;
window.handleAiToggle = handleAiToggle;
window.handleAiLanguage = handleAiLanguage;
window.handleAiWakePhrases = handleAiWakePhrases;
window.handleAiClearKey = handleAiClearKey;
window.aiFetchModels = aiFetchModels;
window.aiTestConnection = aiTestConnection;
