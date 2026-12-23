/**
 * Nova Drill - a reusable accessibility audit. Run it BY HAND; it is not a
 * deploy gate (AGENTS.md, "Tests").
 *
 *   # 1. serve this checkout
 *   python3 -m http.server 8123 --bind 127.0.0.1 --directory .
 *   # 2. start Chrome with a debugging port (a throwaway profile)
 *   google-chrome --headless --no-sandbox --remote-debugging-port=9222 \
 *       --user-data-dir=$(mktemp -d) about:blank
 *   # 3. audit every screen in all four themes
 *   CDP_PORT=9222 node tools/a11y-audit.mjs http://127.0.0.1:8123/v2/
 *
 * A container's Chromium usually needs its own shared libraries:
 *   export CHROME=/path/to/chrome
 *   export LD_LIBRARY_PATH=/path/to/chromium-deps/usr/lib/x86_64-linux-gnu
 * (`ldd "$CHROME"` names what is missing.) Those paths are machine-specific on
 * purpose - nothing here bakes a developer's home directory into the repo.
 *
 * It opens the real v2/index.html and every screen that can be reached from it,
 * at 375x667, in `standard`, `ocean`, `forest` and `night`, and measures:
 *
 *   contrast      text 4.5:1 (3:1 for large text), composited through opacity
 *                 and every painted background - not a guess at the pair.
 *   non-text      3:1 (WCAG 1.4.11) for the controls whose outline or fill IS
 *                 their affordance - inputs, toggle tracks, the robot grid,
 *                 the stars, the mode/tab switches, the rotation capsule, the
 *                 theme cards. Those FAIL. A labelled button is named by its
 *                 text, and AGENTS.md is explicit that `--control-line` must
 *                 NOT go on one ("a 3:1 outline on every button turns the app
 *                 into a wireframe"), so those are reported as WARN.
 *   tap targets   <44px warns (a target used one-handed at a table), <32px
 *                 fails. A visually hidden input (`clip-path`, 1x1) is skipped:
 *                 its <label> is the target and is measured on its own. So is
 *                 the header wordmark: a text-only link inside `header h1` is
 *                 text-level, so it warns under 44 and never fails - its 24px
 *                 height is WCAG 2.5.8's own minimum, and the 32px fail line
 *                 exists for real failures (widening it would catch nothing).
 *   font size     <10.4px fails. 0.65rem is the app's floor, not a preference.
 *   accessible    a control with no name, or an icon named only by `title`,
 *     names       is reported (the second as a warning).
 *   closed        `.modal-overlay` is hidden with `visibility: hidden` (not
 *     modals      opacity, which keeps the tab order), so the question is
 *                 whether the browser still renders anything in it. Any
 *                 focusable the browser reports as rendered is a failure;
 *                 see "6. focusables inside CLOSED modals" for why the test
 *                 is `checkVisibility()` and not a rectangle.
 *
 * FAIL-level findings exit non-zero. Warnings are printed and do not. The
 * colour maths follows audit of the real computed styles, so a theme token
 * change moves the result with it.
 *
 * This is deliberately NOT `tests/integration.html`: that suite must stay
 * deterministic and fast enough to gate a deploy. This one seeds a training
 * history and an AI drill so the empty screens have content to measure, blocks
 * transitions so a fading modal is not measured at 70% opacity, and takes about
 * a minute.
 */

const PORT = Number(process.env.CDP_PORT || 9222);
const BASE = process.argv[2] || 'http://127.0.0.1:8123/v2/';
const VIEWPORT = { width: 375, height: 667, deviceScaleFactor: 2, mobile: true };
const THEMES = ['standard', 'ocean', 'forest', 'night'];
const TAP_WARN = 44;
const TAP_FAIL = 32;
const FONT_FLOOR = 10.4;

const endpoint = await (async () => {
    for (const base of [`http://127.0.0.1:${PORT}`, `http://127.0.0.1:${PORT}/json`]) {
        try {
            const res = await fetch(`${base}/json/version`);
            if (res.ok) return (await res.json()).webSocketDebuggerUrl;
        } catch { /* not listening yet */ }
    }
    throw new Error(`no Chrome on ${PORT}; start one with --remote-debugging-port=${PORT}`);
})();

const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);

let nextId = 1;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
});

const consoleProblems = [];
ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
        return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
        consoleProblems.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleProblems.push(msg.params.args.map(a => a.value ?? a.description ?? '').join(' '));
    }
});

await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
});

// A browser that dies mid-audit used to leave `send()` pending forever, which
// Node reports as an "unsettled top-level await" pointing at a random line.
// Fail the pending call with the one fact that matters instead.
ws.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('the CDP connection closed'));
    pending.clear();
});

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', VIEWPORT);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const ev = async (expression, awaitPromise = false) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('page eval: ' + (d.exception?.description || d.text));
    }
    return r.result.value;
};

// Throw away the service worker's shell. `sw.js` precaches index.html and
// style.css and answers from that cache, so a warm profile measures the build
// before last with no warning at all (AGENTS.md, Installing).
await send('Page.navigate', { url: BASE });
await sleep(900);
await ev(`(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const k of await caches.keys()) if (k.startsWith('nova-shell-')) await caches.delete(k);
})()`, true);
await send('Page.reload', { ignoreCache: true });
await sleep(2200);

// Seed. The statistics screen and the IA tab are empty otherwise, and an empty
// screen cannot fail a contrast or target check.
const now = Date.now();
const DAY = 86400000;
const sessions = [
    { id: now - DAY * 6, startedAt: now - DAY * 6, endedAt: now - DAY * 6 + 1900000, lastActivity: now - DAY * 6 + 1900000, drills: 9, balls: 412, byDrill: { 'push(b)': 4, 'drive(f)': 3, 'loop(b)': 2 } },
    { id: now - DAY * 2, startedAt: now - DAY * 2, endedAt: now - DAY * 2 + 2600000, lastActivity: now - DAY * 2 + 2600000, drills: 14, balls: 690, byDrill: { 'push(b)': 5, 'drive(f)': 6, 'combo1': 3 } },
    { id: now - 5400000, startedAt: now - 5400000, endedAt: now - 3600000, lastActivity: now - 3600000, drills: 6, balls: 240, byDrill: { 'push(b)': 2, 'loop(f)': 4 } }
];
const aiDrills = [{
    key: 'ai_seeded_one', name: 'Saque cortado corto y dos tops', steps: [
        [[300, 3200, -42, -5, 45, 1, 1, 4.5, 6, 'back', 0]],
        [[2600, 3000, 40, 5, 50, 1, 1, 6, 4, 'top', 0]]
    ], createdAt: now - 400000, source: 'voice', plan: []
}];

await ev(`(() => {
    localStorage.setItem('nova_sessions', ${JSON.stringify(JSON.stringify(sessions))});
    localStorage.setItem('nova_ai_drills', ${JSON.stringify(JSON.stringify(aiDrills))});
    localStorage.setItem('nova_lang', 'en');
    localStorage.setItem('nova_theme_pref', 'standard');
    return true;
})()`);
await send('Page.reload', { ignoreCache: true });
await sleep(2200);

// Measure the SETTLED state. `.modal-overlay` fades in over 0.25s and a
// snapshot taken 180ms in reports it at 70% opacity - every colour inside it
// blended toward the backdrop, i.e. a screenful of contrast failures that do
// not exist.
await ev(`(() => {
    if (document.getElementById('audit-freeze')) return true;
    const s = document.createElement('style');
    s.id = 'audit-freeze';
    s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;}';
    document.head.appendChild(s);
    return true;
})()`);

const boot = JSON.parse(await ev(`JSON.stringify({
    title: document.title,
    drills: document.querySelectorAll('.btn-drill').length,
    theme: document.documentElement.getAttribute('data-theme'),
    docW: document.documentElement.scrollWidth,
    winW: innerWidth
})`));
if (!boot.drills) {
    console.error(`!! the app did not render the drill list (title "${boot.title}") - is ${BASE} the app?`);
    process.exit(1);
}

const CLOSE_ALL = `(() => {
    const call = (n) => { try { window[n] && window[n](); } catch (e) {} };
    call('stopRun');
    call('closeEditor'); call('closePresetSheet'); call('closePresetEditor');
    call('closeSettings'); call('closeStatsView'); call('closeAiView');
    call('closeAboutModal'); call('closeDownloadModal'); call('closeSaveAsModal');
    call('closeSummaryModal');
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('open'));
    document.getElementById('theme-menu')?.classList.remove('open');
    const s = document.getElementById('session-setup'); if (s) s.open = false;
    document.querySelectorAll('.ball-more[open]').forEach(d => d.open = false);
    document.getElementById('settings-view')?.setAttribute('hidden', '');
    document.getElementById('stats-view')?.setAttribute('hidden', '');
    document.getElementById('ai-view')?.setAttribute('hidden', '');
    document.querySelector('.container')?.classList.remove('screen-hidden');
    // Reset the controls the screens mutate, so one screen's state does not
    // leak into the next theme's run of a different screen.
    const basic = [...document.querySelectorAll('.tab-btn')].find(x => (x.getAttribute('onclick') || '').includes("'basic'"));
    if (basic && typeof window.switchTab === 'function') window.switchTab('basic', basic);
    const star1 = document.querySelectorAll('.lvl-dot')[0];
    if (star1 && typeof window.setLevel === 'function') window.setLevel(1, star1);
    const reps = document.querySelector('#session-setup .mode-option');
    if (reps && typeof window.setMode === 'function') window.setMode('reps', reps);
    if (typeof window.setRobotPosition === 'function') window.setRobotPosition(8);
    document.body.style.overflow = '';
    window.scrollTo(0, 0);
    return true;
})()`;

const tab = (cat) => `(() => {
    const b = [...document.querySelectorAll('.tab-btn')].find(x => (x.getAttribute('onclick') || '').includes("'${cat}'"));
    window.switchTab('${cat}', b);
    return true;
})()`;

const openEditorWithTwoSteps = `(() => {
    window.openEditor('push(b)');
    if (document.querySelectorAll('.ball-group').length < 2) window.handleAddSequenceStep(0);
    document.getElementById('editor-body').scrollTop = 0;
    return true;
})()`;

const SCREENS = [
    { name: 'main-collapsed', scope: '.container', open: CLOSE_ALL },
    { name: 'main-setup-open', scope: '.container', open: `${CLOSE_ALL}; (() => {
        const s = document.getElementById('session-setup'); if (s) s.open = true;
        window.setRobotPosition(6);
        window.setLevel(3, document.querySelectorAll('.lvl-dot')[2]);
        return true;
    })()` },
    { name: 'tab-basic', scope: '.container', open: `${CLOSE_ALL}; ${tab('basic')}` },
    { name: 'tab-combined', scope: '.container', open: `${CLOSE_ALL}; ${tab('combined')}` },
    { name: 'tab-complex', scope: '.container', open: `${CLOSE_ALL}; ${tab('complex')}` },
    { name: 'tab-custom-a', scope: '.container', open: `${CLOSE_ALL}; ${tab('custom-a')}` },
    { name: 'tab-custom-b', scope: '.container', open: `${CLOSE_ALL}; ${tab('custom-b')}` },
    { name: 'tab-custom-c', scope: '.container', open: `${CLOSE_ALL}; ${tab('custom-c')}` },
    { name: 'tab-ia', scope: '.container', open: `${CLOSE_ALL}; ${tab('ia')}` },
    { name: 'hamburger-menu', scope: 'header', open: `${CLOSE_ALL}; document.getElementById('theme-menu').classList.add('open')` },
    { name: 'editor', scope: '#editor-modal', open: `${CLOSE_ALL}; ${openEditorWithTwoSteps}` },
    { name: 'editor-more-menu', scope: '#editor-modal', open: `${CLOSE_ALL}; ${openEditorWithTwoSteps}; (() => {
        const d = document.querySelector('.ball-more'); if (d) d.open = true;
        const body = document.getElementById('editor-body');
        const btn = document.querySelector('.btn-more');
        if (body && btn) body.scrollTop = Math.max(0, btn.getBoundingClientRect().top + body.scrollTop - 180);
        return true;
    })()` },
    { name: 'preset-sheet', scope: '#preset-sheet', open: `${CLOSE_ALL}; window.openEditor('push(b)'); window.openPresetSheet()` },
    { name: 'preset-editor-new', scope: '#preset-modal', open: `${CLOSE_ALL}; window.openPresetEditor(null)` },
    { name: 'preset-editor-existing', scope: '#preset-modal', open: `${CLOSE_ALL}; window.openPresetSheet(); (() => {
        const b = document.querySelector('.preset-edit-btn'); if (b) b.click(); return true;
    })()` },
    { name: 'settings-all-open', scope: '#settings-view', open: `${CLOSE_ALL}; window.openSettings(); (() => {
        document.querySelectorAll('#settings-body details.settings-group').forEach(d => d.open = true);
        document.getElementById('settings-view').scrollTo(0, 0);
        return true;
    })()` },
    { name: 'statistics', scope: '#stats-view', open: `${CLOSE_ALL}; window.openStatsView('settings')` },
    { name: 'ai-empty', scope: '#ai-view', open: `${CLOSE_ALL}; window.openAiView()` },
    { name: 'ai-draft', scope: '#ai-view', open: `${CLOSE_ALL}; window.openAiView(); (() => {
        const i = document.querySelector('#ai-body .ai-composer input');
        if (i) { i.value = 'push b, then drive f fuerte'; i.dispatchEvent(new Event('input', { bubbles: true })); }
        window.aiSubmit();
        return true;
    })()` },
    { name: 'about', scope: '#about-modal', open: `${CLOSE_ALL}; window.openAboutModal()` },
    { name: 'whats-new', scope: '#changelog-modal', open: `${CLOSE_ALL}; window.openChangelog()` },
    { name: 'download-share-code', scope: '#download-modal', open: `${CLOSE_ALL}; document.getElementById('download-modal').classList.add('open')` },
    { name: 'save-as', scope: '#save-as-modal', open: `${CLOSE_ALL}; document.getElementById('save-as-modal').classList.add('open')` },
    { name: 'session-summary', scope: '#summary-modal', open: `${CLOSE_ALL}; document.getElementById('summary-modal').classList.add('open')` },
    // The five-state run screen. It needs the real runner: the countdown and
    // the running/paused states are driven through it, and the dropped-link
    // state through the event runner.js listens for. No robot is connected, so
    // the runner's packet sends reject and are caught - which is also the
    // no-link path the app has to survive.
    { name: 'run-countdown', scope: '#run-overlay', open: `${CLOSE_ALL}; document.getElementById('input-reps').value = '10'; window.startDrillSequence('push(b)')` },
    { name: 'run-running', scope: '#run-overlay', open: `${CLOSE_ALL}; document.getElementById('input-reps').value = '10'; window.startDrillSequence('push(b)'); window.skipCountdown()` },
    { name: 'run-paused', scope: '#run-overlay', open: `${CLOSE_ALL}; document.getElementById('input-reps').value = '10'; window.startDrillSequence('push(b)'); window.skipCountdown(); window.togglePause()` },
    { name: 'run-lost', scope: '#run-overlay', open: `${CLOSE_ALL}; document.getElementById('input-reps').value = '10'; window.startDrillSequence('push(b)'); window.skipCountdown(); document.dispatchEvent(new CustomEvent('robot-link-lost'))` }
];

const SETTLE = {
    'ai-draft': 1400,
    'preset-editor-existing': 350,
    'settings-all-open': 350,
    'editor-more-menu': 250,
    'run-countdown': 200,
    'run-running': 200,
    'run-paused': 200,
    'run-lost': 200
};

console.log(`--- a11y audit  ${BASE}`);
console.log(`    ${THEMES.length} themes x ${SCREENS.length} screens at ${VIEWPORT.width}x${VIEWPORT.height}; by hand, not a CI gate`);
console.log(`    thresholds: text 4.5:1 (3:1 large) · control boundary 3:1 · tap <${TAP_WARN} warn / <${TAP_FAIL} fail · font <${FONT_FLOOR}px fail`);
console.log('    --verbose prints every theme and screen behind a rule');

// ---------------------------------------------------------------------------
// In-page measurement. Pure reading: no writes, no listeners kept.
// ---------------------------------------------------------------------------
function probe(opts) {
    opts = opts || {};
    const root = (opts.scope && document.querySelector(opts.scope)) || document.body;
    const VW = window.innerWidth;
    const OUT = {
        screen: opts.screen || '',
        theme: document.documentElement.getAttribute('data-theme'),
        contrast: [],
        nonText: [],
        tap: [],
        font: [],
        names: [],
        ghostFocusable: [],
        skipped: { imageBg: 0, invisible: 0 }
    };

    // --- colour maths ---
    const parseColor = (s) => {
        if (!s) return null;
        s = String(s).trim();
        if (s === 'transparent') return [0, 0, 0, 0];
        let m = s.match(/^rgba?\(([^)]+)\)$/i);
        if (m) {
            const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
            return [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 ? p[3] : 1];
        }
        m = s.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/i);
        if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]];
        return null;
    };
    const over = (fg, bg) => {
        const a = fg[3] === undefined ? 1 : fg[3];
        return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
    };
    const mix = (a, b, t) => [a[0] * t + b[0] * (1 - t), a[1] * t + b[1] * (1 - t), a[2] * t + b[2] * (1 - t), 1];
    const hex = (c) => '#' + c.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
    const lum = (c) => {
        const f = (v) => { v = Math.max(0, Math.min(255, v)) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a, b) => {
        const la = lum(a), lb = lum(b);
        const hi = Math.max(la, lb), lo = Math.min(la, lb);
        return (hi + 0.05) / (lo + 0.05);
    };
    const round2 = (n) => Math.round(n * 100) / 100;

    const bodyBase = parseColor(getComputedStyle(document.body).backgroundColor) || [11, 16, 19, 1];

    const bgBehind = (el) => {
        const chain = [];
        let sawImage = false;
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (cs.backgroundImage && cs.backgroundImage !== 'none') sawImage = true;
            const c = parseColor(cs.backgroundColor);
            if (c && c[3] > 0) chain.push(c);
        }
        let base = bodyBase;
        for (let i = chain.length - 1; i >= 0; i--) base = over(chain[i], base);
        return { color: base, sawImage };
    };

    const opacityChain = (el) => {
        let o = 1;
        let topOpacityEl = null;
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            const op = parseFloat(getComputedStyle(n).opacity);
            if (!isNaN(op) && op < 1) { o *= op; topOpacityEl = n; }
        }
        return { opacity: o, topOpacityEl };
    };

    const isVisible = (el) => {
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            if (n.hidden) return false;
            const cs = getComputedStyle(n);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
            if (n.classList && n.classList.contains('sr-only')) return false;
        }
        const { opacity } = opacityChain(el);
        if (opacity < 0.02) return false;
        return true;
    };

    const tagClass = (el) => {
        let s = el.tagName.toLowerCase();
        if (el.id) return s + '#' + el.id;
        const cls = [...(el.classList || [])].slice(0, 3);
        if (cls.length) s += '.' + cls.join('.');
        return s;
    };
    const pathOf = (el) => {
        const parts = [];
        let n = el;
        for (let i = 0; i < 4 && n && n.nodeType === 1 && n !== document.body; i++, n = n.parentElement) {
            parts.unshift(tagClass(n));
        }
        return parts.join(' > ');
    };
    // The dedup key is the element's own signature, not the path: the same
    // class failing on 30 drill rows is one CSS rule.
    const keyOf = (el) => {
        const tag = el.tagName.toLowerCase();
        const cls = [...(el.classList || [])];
        if (el.id) return tag + '#' + el.id;
        if (cls.length) return tag + '.' + cls.slice(0, 2).join('.');
        const p = el.parentElement;
        return (p ? tagClass(p) + ' ' : '') + tag;
    };

    const describeText = (t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 46);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);

    // ---------- 1. text contrast ----------
    const bgCache = new Map();
    let node;
    while ((node = walker.nextNode())) {
        const text = node.nodeValue;
        if (!text || !/\S/.test(text)) continue;
        const el = node.parentElement;
        if (!el) continue;
        if (/^(SCRIPT|STYLE|TITLE|OPTION|DATALIST|TEXTAREA|svg|SVG)$/.test(el.tagName)) continue;
        if (el.closest('svg')) continue;
        if (!/\S/.test(text.replace(/[\u200b-\u200d\ufeff]/g, ''))) continue;
        if (!isVisible(el)) { OUT.skipped.invisible++; continue; }

        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5);
        if (!rects.length) { OUT.skipped.invisible++; continue; }

        const cs = getComputedStyle(el);
        const size = parseFloat(cs.fontSize);
        const weight = parseInt(cs.fontWeight, 10) || 400;
        const inactive = !!(el.closest('[disabled]') || el.getAttribute('aria-disabled') === 'true' || el.closest('.inactive'));
        let color = parseColor(cs.webkitTextFillColor && cs.webkitTextFillColor !== cs.color ? cs.webkitTextFillColor : cs.color);
        if (!color) continue;

        const bgInfo = bgCache.get(el) || bgBehind(el);
        bgCache.set(el, bgInfo);
        if (bgInfo.sawImage) { OUT.skipped.imageBg++; continue; }

        const { opacity, topOpacityEl } = opacityChain(el);
        let bg = bgInfo.color;
        let fg = over(color, bg);
        if (opacity < 0.999) {
            const backdrop = topOpacityEl ? bgBehind(topOpacityEl.parentElement || document.body).color : bodyBase;
            bg = mix(bg, backdrop, opacity);
            fg = mix(fg, backdrop, opacity);
        }
        const large = size >= 24 || (size >= 18.66 && weight >= 700);
        const need = large ? 3 : 4.5;
        const cr = ratio(fg, bg);
        if (cr < need - 0.01) {
            OUT.contrast.push({
                key: keyOf(el), path: pathOf(el), text: describeText(text),
                fg: hex(fg), bg: hex(bg), ratio: round2(cr), need,
                size: round2(size), weight, opacity: round2(opacity), inactive
            });
        }
    }

    // ---------- 2. non-text contrast (control boundaries) ----------
    // The set the design judges at 3:1: controls whose outline or fill IS the
    // affordance - inputs, the robot grid, the stars, the mode/tab switches,
    // the rotation capsule, the theme cards and the toggle tracks. AGENTS.md
    // (Design) is explicit that `--control-line` is for these and NOT for
    // labelled buttons, whose text names them. The audit keeps both: `strict`
    // controls FAIL below 3:1, the rest are reported as WARN, because a rule
    // WCAG 1.4.11 applied to a "Save" button can only be satisfied by turning
    // the app into a wireframe.
    const BOUNDARY_SEL = [
        'input[type=number]', 'input[type=text]', 'input[type=url]', 'input[type=password]',
        'select', 'textarea', '.pos-cell', '.lvl-dot', '.sc-opt', '.mode-option', '.theme-card',
        '.toggle-switch', '.tab-btn', '.ball-toggle'
    ].join(',');
    // Everything else the audit looks at: labelled buttons and rows, measured
    // so the number is on the screen, but only as a warning.
    const CONTROL_SEL = BOUNDARY_SEL + ', ' + [
        '.settings-btn', '.btn-action', '.ball-more-item', '.preset-edit-btn',
        '.axis-del-btn', '.btn-swap', '.btn-modal', '.about-site', '.ai-btn',
        '.ai-icon-btn', '.ai-input', '.ai-select', '.drill-play', '.drill-main', '.stats-link',
        '.setup-summary', '.settings-group-head', '.drill-grab-handle', '.preset-entry',
        '.btn-preset-add', '.btn-axis-add', '.axis-standard-btn', '.ia-move', '.session-del',
        '.field-step', '.btn-run-ctrl', '.btn-start-now'
    ].join(',');
    root.querySelectorAll(CONTROL_SEL).forEach((el) => {
        if (!isVisible(el)) return;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        const cs = getComputedStyle(el);
        const bgInfo = bgBehind(el);
        if (bgInfo.sawImage) return;
        const ownBg = parseColor(cs.backgroundColor);
        const bgOutside = (() => {
            let base = bodyBase;
            const chain = [];
            for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) {
                const c = parseColor(getComputedStyle(n).backgroundColor);
                if (c && c[3] > 0) chain.push(c);
            }
            for (let i = chain.length - 1; i >= 0; i--) base = over(chain[i], base);
            return base;
        })();
        const bgInside = ownBg && ownBg[3] > 0 ? over(ownBg, bgOutside) : bgOutside;

        const bw = parseFloat(cs.borderTopWidth) || 0;
        const bs = cs.borderTopStyle;
        const bc = parseColor(cs.borderTopColor);
        let borderRatio = null;
        let bgRatio = null;
        if (bw >= 1 && bs !== 'none' && bc && bc[3] > 0.1) {
            const c = over(bc, bgOutside);
            borderRatio = round2(ratio(c, bgOutside));
        }
        if (ownBg && ownBg[3] > 0.1) {
            bgRatio = round2(ratio(bgInside, bgOutside));
        }
        // WCAG 1.4.11 asks that the information needed to identify the control
        // is 3:1 against its surroundings - a visible fill OR a visible border
        // does that. Use the better of the two, not the worse.
        const candidates = [borderRatio, bgRatio].filter(v => v !== null);
        if (!candidates.length) return;
        const bestRatio = Math.max(...candidates);
        if (bestRatio < 3) {
            OUT.nonText.push({
                key: keyOf(el), path: pathOf(el),
                prop: borderRatio !== null && borderRatio >= (bgRatio ?? 0) ? 'border' : 'background',
                fg: hex(borderRatio !== null && borderRatio >= (bgRatio ?? 0)
                    ? over(bc || [0, 0, 0, 1], bgOutside) : bgInside),
                bg: hex(bgOutside), ratio: bestRatio,
                size: Math.round(r.width) + 'x' + Math.round(r.height),
                state: el.classList.contains('active') ? 'active' : 'idle',
                // The distinction the design draws - see BOUNDARY_SEL.
                strict: el.matches(BOUNDARY_SEL)
            });
        }
    });

    // ---------- 3. tap targets ----------
    // The numbers are inline, not the Node-side constants: this function is
    // stringified into the page and cannot see this module's scope.
    const INTERACTIVE = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [onclick], [role=button], [role=switch], [role=tab], [role=link], .ball-toggle, .random-toggle-container';
    root.querySelectorAll(INTERACTIVE).forEach((el) => {
        if (!isVisible(el)) return;
        if (el.disabled) return;
        const r = el.getBoundingClientRect();
        if (r.width < 0.5 || r.height < 0.5) return;
        if (el.classList.contains('sr-only')) return;
        // A visually hidden input is not the target: its <label> is, and the
        // label is measured as its own element. Without this, the 1x1px
        // `#chk-drill-random` (deliberately clipped, NOT display:none, so it
        // keeps its tab stop) was a failing tap target while the 44px row it
        // sits in was clean.
        if (r.width <= 2 && r.height <= 2 && (el.labels?.length || el.closest('label'))) return;
        if (r.width < 44 || r.height < 44) {
            // A link whose only content is text, inside the header <h1>, is
            // text-level and not a thumb control: the brand wordmark is 43x24
            // because it is 22px of type in a 69px sticky header, and its 24px
            // height was chosen to meet WCAG 2.5.8 exactly (the 1px of padding
            // each side costs 2px of header height - see style.css). WCAG's 24px
            // floor and its spacing exception cover it; this app's 44px floor is
            // for controls you aim at one-handed at a table, and a wordmark is
            // not one. So it WARNs like any other sub-44 target and never FAILs:
            // the 32px fail line is what catches the real failures and widening
            // it to make one deliberate choice go away would cost every other
            // check its teeth.
            const textLevelLink = el.tagName === 'A'
                && !!el.closest('header h1')
                && !el.querySelector('img, svg, picture')
                && (el.textContent || '').trim().length > 0;
            OUT.tap.push({
                key: keyOf(el), path: pathOf(el),
                w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
                below32: !textLevelLink && (r.width < 32 || r.height < 32),
                textLevelLink,
                label: (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 34)
            });
        }
    });

    // ---------- 4. font sizes ----------
    walker.currentNode = root;
    while ((node = walker.nextNode())) {
        const text = node.nodeValue;
        if (!text || !/\S/.test(text)) continue;
        const el = node.parentElement;
        if (!el) continue;
        if (/^(SCRIPT|STYLE|TITLE|OPTION|DATALIST|TEXTAREA)$/.test(el.tagName) || el.closest('svg')) continue;
        if (!isVisible(el)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5);
        if (!rects.length) continue;
        const cs = getComputedStyle(el);
        const size = Math.round(parseFloat(cs.fontSize) * 100) / 100;
        if (size >= 12) continue;
        OUT.font.push({
            key: keyOf(el), path: pathOf(el), size,
            belowFloor: size < 10.4 - 0.01,
            text: describeText(text)
        });
    }

    // ---------- 5. accessible names ----------
    const nameOf = (el) => {
        const aria = (el.getAttribute('aria-label') || '').trim();
        if (aria) return aria;
        const by = el.getAttribute('aria-labelledby');
        if (by) {
            const t = by.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
            if (t) return t;
        }
        if (el.tagName === 'INPUT') {
            if (el.labels && el.labels.length) return [...el.labels].map(l => l.textContent).join(' ').trim();
            if (el.type === 'submit' || el.type === 'button') return el.value;
            return '';
        }
        if (el.tagName === 'IMG') return el.getAttribute('alt') || '';
        return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    };
    root.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=tab], [onclick]').forEach((el) => {
        if (!isVisible(el)) return;
        if (el.tagName === 'INPUT' && el.type === 'file') return;
        const n = nameOf(el);
        if (!n) {
            if (el.getAttribute('title')) return; // named by title: reported as weak below
            const ph = el.tagName === 'INPUT' ? (el.getAttribute('placeholder') || '') : '';
            OUT.names.push({
                key: keyOf(el), path: pathOf(el), tag: el.tagName.toLowerCase(),
                reason: ph ? 'named only by its placeholder (no <label for>/aria-label)'
                    : el.tagName === 'INPUT' ? 'input with no label/aria-label' : 'no accessible name',
                title: el.getAttribute('title') || ''
            });
        }
    });
    // Icon-only controls that lean on `title` alone are named, but weakly.
    root.querySelectorAll('button, [role=button], [onclick]').forEach((el) => {
        if (!isVisible(el)) return;
        const ownText = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const aria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
        if (ownText || aria) return;
        const title = el.getAttribute('title');
        if (title) {
            OUT.names.push({
                key: keyOf(el), path: pathOf(el), tag: el.tagName.toLowerCase(),
                reason: 'icon-only, named only by title (no aria-label)', title
            });
        }
    });

    // ---------- 6. focusables inside CLOSED modals ----------
    // A closed `.modal-overlay` is `visibility: hidden` (Design), which is NOT
    // `display: none`: the subtree keeps its layout, so every control inside
    // one still has a non-zero rectangle. The rectangle is therefore not the
    // question - the old version of this block filtered on it and reported all
    // 76 controls of the modal the app had already fixed. Ask the browser what
    // it renders: `checkVisibility({checkVisibilityCSS:true})` is false for a
    // `visibility: hidden` subtree, which is exactly "not in the tab order,
    // not in the accessibility tree".
    document.querySelectorAll('.modal-overlay:not(.open)').forEach((ov) => {
        ov.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary').forEach((el) => {
            if (el.disabled) return;
            if (typeof el.checkVisibility === 'function') {
                if (!el.checkVisibility({ checkVisibilityCSS: true })) return;
            } else {
                // No checkVisibility (pre-Baseline engines): the rect is all
                // there is, and it cannot see `visibility`. Count the control
                // rather than stay silent about it.
                const r = el.getBoundingClientRect();
                if (r.width < 1 || r.height < 1) return;
            }
            OUT.ghostFocusable.push(keyOf(el) + ' <'
                + (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '')
                    .replace(/\s+/g, ' ').trim().slice(0, 24) + '>');
        });
    });

    return OUT;
}

const PROBE = probe.toString();

// ---------------------------------------------------------------------------
// Collect + classify
//
// Findings are grouped by RULE (`level|kind|key`), not by occurrence: the same
// unlabelled preset input on 27 screens in 4 themes is one rule with 108
// instances, not 108 lines. The screens and themes are tracked so a rule that
// only bites one screen still says so. `--verbose` prints the per-theme detail.
// ---------------------------------------------------------------------------
const VERBOSE = process.argv.includes('--verbose');
const groups = new Map();
const ghostByTheme = new Map();
const themeTotals = new Map();

function record(theme, screen, level, kind, key, detail, count = 1) {
    const id = `${level}|${kind}|${key}`;
    let g = groups.get(id);
    if (!g) {
        g = { level, kind, key, count: 0, themes: new Set(), screens: new Set(), details: new Map() };
        groups.set(id, g);
    }
    g.count += count;
    g.themes.add(theme);
    g.screens.add(screen);
    if (!g.details.has(theme)) g.details.set(theme, detail);
}

const total = (theme, level, n) => {
    const row = themeTotals.get(theme) || { theme, screens: 0, FAIL: 0, WARN: 0 };
    row[level] += n;
    themeTotals.set(theme, row);
};

for (const theme of THEMES) {
    await ev(`document.documentElement.setAttribute('data-theme', '${theme}'); true`);
    await sleep(120);
    for (const { name, open, scope } of SCREENS) {
        themeTotals.set(theme, themeTotals.get(theme) || { theme, screens: 0, FAIL: 0, WARN: 0 });
        themeTotals.get(theme).screens += 1;
        await ev(CLOSE_ALL);
        try {
            await ev(open);
        } catch (e) {
            record(theme, name, 'FAIL', 'audit', 'open', `could not open the screen: ${e.message}`);
            total(theme, 'FAIL', 1);
            continue;
        }
        await sleep(SETTLE[name] || 180);
        let audit;
        try {
            audit = await ev(`(${PROBE})(${JSON.stringify({ screen: name, scope })})`);
        } catch (e) {
            record(theme, name, 'FAIL', 'audit', 'measure', `could not measure the screen: ${e.message}`);
            total(theme, 'FAIL', 1);
            continue;
        }

        for (const item of audit.contrast) {
            const level = item.inactive ? 'WARN' : 'FAIL';
            total(theme, level, 1);
            record(theme, name, level, 'contrast', item.key,
                `${item.ratio}:1 < ${item.need}:1  ${item.fg} on ${item.bg}  ${item.size}px  "${item.text}"`
                + (item.inactive ? '  (inactive/disabled)' : ''));
        }
        for (const item of audit.nonText) {
            // FAIL only where the outline IS the affordance; a labelled
            // button is named by its text and is a WARN - see BOUNDARY_SEL.
            const level = item.strict ? 'FAIL' : 'WARN';
            total(theme, level, 1);
            record(theme, name, level, 'non-text', item.key,
                `${item.prop} ${item.ratio}:1 < 3:1  ${item.fg} on ${item.bg}  ${item.size}  (${item.state})`
                + (item.strict ? '' : '  (named by its text, not by its outline)'));
        }
        for (const item of audit.tap) {
            const level = item.below32 ? 'FAIL' : 'WARN';
            total(theme, level, 1);
            record(theme, name, level, 'tap', item.key,
                `${item.w}x${item.h}px (${item.below32 ? '<32 fail' : '<44 warn'})  "${item.label}"`
                + (item.textLevelLink
                    ? '  (text-level link in the header wordmark: 24px is WCAG 2.5.8, and it is not a thumb target)'
                    : ''));
        }
        for (const item of audit.font) {
            if (!item.belowFloor) continue; // 10.4-12px is small, not a failure
            total(theme, 'FAIL', 1);
            record(theme, name, 'FAIL', 'font', item.key, `${item.size}px < ${FONT_FLOOR}px  "${item.text}"`);
        }
        for (const item of audit.names) {
            const weak = /title/.test(item.reason);
            const level = weak ? 'WARN' : 'FAIL';
            total(theme, level, 1);
            record(theme, name, level, 'name', item.key, `${item.reason}  <${item.tag}>`);
        }
        if (audit.ghostFocusable.length) {
            const set = ghostByTheme.get(theme) || new Set();
            audit.ghostFocusable.forEach(x => set.add(x));
            ghostByTheme.set(theme, set);
        }
    }
    // Closed-modal focusables are a property of every screen at once: the same
    // hidden editor sits under all of them. One rule per theme, with its count.
    const ghosts = [...(ghostByTheme.get(theme) || [])];
    if (ghosts.length) {
        record(theme, '(all screens)', 'FAIL', 'closed-modal', '(all overlays)',
            `${ghosts.length} focusable controls inside closed .modal-overlay elements: ${ghosts.slice(0, 4).join(', ')}`
            + (ghosts.length > 4 ? `, … +${ghosts.length - 4}` : ''),
            ghosts.length);
        total(theme, 'FAIL', ghosts.length);
    }
    const t = themeTotals.get(theme);
    console.log(`  ${theme.padEnd(8)} ${t.screens} screens · FAIL ${t.FAIL} · WARN ${t.WARN}`
        + `${ghosts.length ? ` · closed-modal ${ghosts.length}` : ''}`);
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const KIND_ORDER = ['audit', 'contrast', 'non-text', 'font', 'name', 'closed-modal', 'tap'];
const byKind = (a, b) => (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    || a.key.localeCompare(b.key);

const all = [...groups.values()].sort(byKind);
const fails = all.filter(g => g.level === 'FAIL');
const warns = all.filter(g => g.level === 'WARN');
const instances = (list) => list.reduce((n, g) => n + g.count, 0);

const MAX_FAIL_LINES = VERBOSE ? Infinity : 120;
const MAX_WARN_LINES = VERBOSE ? Infinity : 20;

function ruleLine(g) {
    const sample = g.details.get('standard') || [...g.details.values()][0] || '';
    const where = `${g.themes.size}/${THEMES.length} themes · ${g.screens.size} screen${g.screens.size === 1 ? '' : 's'}`;
    const count = g.count > 1 ? `  x${g.count}` : '';
    console.log(`  ${g.kind.padEnd(12)} ${g.key.slice(0, 34).padEnd(34)} ${where}${count}  ${sample}`);
}

console.log(`\n--- ${fails.length ? 'FAIL' : 'PASS'}  ${fails.length} distinct rule(s), ${instances(fails)} instance(s)`);
for (const g of fails.slice(0, MAX_FAIL_LINES)) {
    ruleLine(g);
    if (VERBOSE) {
        for (const [theme, detail] of g.details) {
            console.log(`      ${theme.padEnd(8)} ${detail}`);
        }
        if (g.screens.size <= 8) console.log(`      screens: ${[...g.screens].join(', ')}`);
    }
}
if (fails.length > MAX_FAIL_LINES) {
    console.log(`  … +${fails.length - MAX_FAIL_LINES} more rules (--verbose lists every one)`);
}

console.log(`\n--- ${warns.length ? 'WARN' : 'clean'}  ${warns.length} distinct rule(s), ${instances(warns)} instance(s), not fatal`);
for (const g of warns.slice(0, MAX_WARN_LINES)) ruleLine(g);
if (warns.length > MAX_WARN_LINES) console.log(`  … +${warns.length - MAX_WARN_LINES} more (--verbose)`);

if (consoleProblems.length) {
    console.log(`\n--- page console errors (${consoleProblems.length}, not counted as findings)`);
    for (const p of consoleProblems.slice(0, 8)) console.log('  ' + String(p).split('\n')[0].slice(0, 160));
}

const kinds = {};
for (const g of fails) kinds[g.kind] = (kinds[g.kind] || 0) + 1;
console.log(`\n--- summary  FAIL ${fails.length} rules / ${instances(fails)} instances`
    + `  (${Object.entries(kinds).map(([k, n]) => `${k}:${n}`).join(' ') || 'none'})`
    + `  · WARN ${warns.length} rules / ${instances(warns)} instances`);
console.log('    by hand, not a deploy gate. FAIL exits non-zero; WARN does not.');

// Close this run's tab. Each audit opens the whole app plus its service
// worker, and three runs in one browser is enough to crash it - which would
// look like the tool hanging on whatever screen happened to be next.
try { await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`); } catch { /* browser gone */ }
ws.close();
process.exit(fails.length ? 1 : 0);
