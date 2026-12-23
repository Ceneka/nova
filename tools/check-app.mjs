/**
 * Boot the REAL index.html in headless Chrome over CDP and report anything the
 * console says - errors, warnings, failed requests.
 *
 * Why this exists: every other check in this repo runs against
 * tests/integration.html, which STUBS the page chrome the app modules expect
 * (the drill list, the menu, the header). The real index.html is loaded by
 * main.js and by nothing else in the suite, so a wiring mistake there - a
 * missing element id, a module that throws on load - would sail past
 * integration.html and break the app in a way no test had noticed.
 *
 * Usage: node tools/check-app.mjs [url]
 *   Start Chrome with --remote-debugging-port=9222 first, or let this script
 *   find an already-running one.
 */

// The app lives in v2/ - Cloudflare Pages serves that directory at the apex,
// but a plain static server rooted at the repository serves it at /v2/.
const URL_UNDER_TEST = process.argv[2] || 'http://127.0.0.1:8123/v2/';
const PORT = process.env.CDP_PORT || 9222;

const endpoint = await (async () => {
    for (const base of [`http://127.0.0.1:${PORT}`, `http://127.0.0.1:${PORT}/json`]) {
        try {
            const res = await fetch(`${base}/json/version`);
            if (res.ok) return (await res.json()).webSocketDebuggerUrl;
        } catch { /* not listening yet */ }
    }
    throw new Error(`no Chrome on ${PORT}; start one with --remote-debugging-port=${PORT}`);
})();

// A fresh tab, so the app gets a clean localStorage the way a first visit does.
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(targets.webSocketDebuggerUrl);

let nextId = 1;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
});

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Poll until an expression is true in the page.
 *
 * A fixed `sleep(900)` after a reload is a guess, and on a cold browser it is
 * the wrong one: the reload's blank document gets committed, `#session-setup`
 * does not exist yet and `window.setRobotPosition` is still undefined, so the
 * probe below reported ten confident FAILs about a page that had simply not
 * booted. Poll for the two things the probe actually needs instead.
 */
async function waitFor(expression, timeoutMs = 5000, label = expression) {
    const started = Date.now();
    for (;;) {
        let value;
        try {
            const r = await send('Runtime.evaluate', { expression, returnByValue: true });
            value = r.result && r.result.value;
        } catch { /* the execution context is swapping under a navigation */ }
        if (value) return true;
        if (Date.now() - started > timeoutMs) {
            throw new Error(`timed out after ${timeoutMs}ms waiting for ${label}`);
        }
        await sleep(100);
    }
}


const problems = [];
const notes = [];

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
        const d = msg.params.exceptionDetails;
        problems.push(`uncaught: ${d.exception?.description || d.text}`);
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map(a => a.value ?? a.description ?? '').join(' ');
        if (msg.params.type === 'error') problems.push(`console.error: ${text}`);
        else if (msg.params.type === 'warning') notes.push(`console.warn: ${text}`);
    }
    if (msg.method === 'Log.entryAdded') {
        const e = msg.params.entry;
        if (e.level !== 'error') return;
        // A Blink "intervention" is the browser declining a call, not a script
        // error. Starting a run from a tool script makes cue.js call
        // navigator.vibrate() with no user gesture, which Chrome logs at error
        // level and dedupes by itself.
        if (e.source === 'intervention') {
            const note = `intervention: ${e.text}`;
            if (!notes.includes(note)) notes.push(note);
            return;
        }
        problems.push(`log(${e.source}): ${e.text} ${e.url || ''}`);
    }
});

await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
});

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
// The HTTP cache. A browser profile reused across runs will happily serve a
// STALE js/*.js, and this tool exists to catch things the test suite cannot -
// so it reading last run's modules makes it worse than useless, silently. It
// cost a confusing "undefined" while wiring the wake word up.
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });

// AND the service worker, which is the bigger trap. `sw.js` precaches the
// whole shell and answers index.html and css/style.css FROM THAT CACHE,
// revalidating only in the background - so a profile left over from a previous
// run measures the last build, one load behind, with no warning. Setting the
// cache to `disabled` above does not touch it; the worker still answers.
// The only honest answer is to throw the shell away before measuring.
await send('Page.navigate', { url: URL_UNDER_TEST });
await send('Runtime.evaluate', {
    expression: `(async () => {
        for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        for (const k of await caches.keys()) if (k.startsWith('nova-shell-')) await caches.delete(k);
    })()`,
    returnByValue: true,
    awaitPromise: true
});

// ...and reload, because the page that just loaded was itself served by the
// worker we have only now unregistered.
await send('Page.reload', { ignoreCache: true });
await new Promise(r => setTimeout(r, 1500));

// Let the modules load, the service worker register and the first paint settle.
// Not a bare sleep any more: the probe below reads a rendered drill list, so
// wait for one (see waitFor()'s header).
await waitFor(`document.readyState === 'complete' && document.querySelectorAll('#view-basic .btn-drill').length > 0`,
    15000, 'the drill list after the reload').catch(() => {});
await new Promise(r => setTimeout(r, 1200));

const probe = await send('Runtime.evaluate', {
    expression: `(() => {
        const q = (s) => document.querySelector(s);
        return JSON.stringify({
            title: document.title,
            docWidth: document.documentElement.scrollWidth,
            winWidth: window.innerWidth,
            tabs: [...document.querySelectorAll('.tab-btn')].map(b => b.textContent.trim()),
            drillButtons: document.querySelectorAll('.btn-drill').length,
            aiView: !!q('#ai-view'),
            settingsView: !!q('#settings-view'),
            statsView: !!q('#stats-view'),
            openAiBtn: !!q('.ai-open-btn'),
            // Settings is a full screen rendered on open, so it has to be
            // opened before it has rows. A non-zero count is proof main.js ran
            // rather than merely that the markup parsed.
            settingsRows: (window.openSettings(),
                           document.querySelectorAll('#settings-body [data-row]').length),
            openBtn: q('#btn-connect')?.textContent,
            lang: document.documentElement.getAttribute('lang')
        });
    })()`,
    returnByValue: true
});

const state = JSON.parse(probe.result.value);
await send('Runtime.evaluate', { expression: `window.closeSettings()`, returnByValue: true });

// Exercise the entry point, the way a user would.
await send('Runtime.evaluate', { expression: `window.openAiView()`, returnByValue: true });
await new Promise(r => setTimeout(r, 400));
const panel = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
        visible: !document.getElementById('ai-view').hasAttribute('hidden'),
        hasComposer: !!document.querySelector('#ai-body .ai-composer input'),
        empty: (document.getElementById('ai-body').textContent || '').slice(0, 90)
    })`,
    returnByValue: true
});

const panelState = JSON.parse(panel.result.value);

// ...and type into it, still with no key and no network.
await send('Runtime.evaluate', {
    expression: `(() => {
        const i = document.querySelector('#ai-body .ai-composer input');
        i.value = 'push b, then drive f fuerte';
        window.aiSubmit();
    })()`,
    returnByValue: true
});
await new Promise(r => setTimeout(r, 400));
const draft = await send('Runtime.evaluate', {
    expression: `JSON.stringify({ steps: document.querySelectorAll('#ai-body .ai-step').length })`,
    returnByValue: true
});
const draftState = JSON.parse(draft.result.value);

// The dropdown is anchored to the sticky header, so it has to follow the page
// down. It did not once: it was a child of .container, which does not scroll,
// so `top: 58px` meant 58px from the top of the DOCUMENT and the menu opened
// most of the way above the viewport - while the hamburger that opens it stayed
// on screen, because that one IS in the header. Tapping it did nothing.
const menu = await send('Runtime.evaluate', {
    expression: `(() => {
        window.scrollTo(0, 99999);
        toggleMenu();
        return new Promise(r => setTimeout(() => {
            const m = document.getElementById('theme-menu');
            const box = m.getBoundingClientRect();
            r(JSON.stringify({
                scrolled: Math.round(scrollY),
                open: m.classList.contains('open'),
                top: Math.round(box.top),
                bottom: Math.round(box.bottom),
                left: Math.round(box.left),
                right: Math.round(box.right),
                insideViewport: box.top >= 0 && box.bottom <= innerHeight
                                    && box.left >= 0 && box.right <= innerWidth,
                inStickyHeader: m.offsetParent === document.querySelector('header'),
                headerSticky: getComputedStyle(document.querySelector('header')).position
            }));
        }, 300));
    })()`,
    returnByValue: true,
    awaitPromise: true
});
await send('Runtime.evaluate', { expression: `toggleMenu(); scrollTo(0,0)`, returnByValue: true });
const menuState = JSON.parse(menu.result.value);

console.log('--- the menu, scrolled to the bottom');
console.log('  containing block', menuState.inStickyHeader ? 'the sticky header' : 'NOT the header');
console.log('  header position  ', menuState.headerSticky);
console.log('  still on screen  ', `${menuState.top}..${menuState.bottom}`);

// Every screen, checked for boxes that reach past the edge of the screen.
//
// The honest test is an element's RECT against the viewport, not
// `documentElement.scrollWidth`. The overflowing boxes here all live inside
// `position: fixed` overlays, and a fixed overlay does not widen the document -
// so the document stayed an honest 430px while 32px of every settings row sat
// off-screen and unreachable. It is also the only formulation that gets the
// full-bleed main header right: it spans 0..430 by design, with negative
// margins, and is not a bug.
const OVERFLOW_AUDIT = `(() => {
    const bad = [];
    document.querySelectorAll('body *').forEach(el => {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0) return;
        if (r.right > innerWidth + 0.5 || r.left < -0.5) {
            const name = (el.id ? '#' + el.id : '')
                + (typeof el.className === 'string' && el.className
                    ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : el.tagName);
            bad.push(name + ' ' + Math.round(r.left) + '..' + Math.round(r.right)
                + ' (w=' + Math.round(r.width) + ', pad=' + cs.paddingLeft + '/' + cs.paddingRight + ')');
        }
    });
    return [...new Set(bad)];
})()`;

const SCREENS = [
    ['the drill list', `null`],
    // The session setup is a collapsed <details> on the main screen, so it is
    // only measurable once it is open - and that is the state a player edits
    // between drills. The robot grid is the widest control in it.
    ['the session setup, open', `(() => {
        const d = document.getElementById('session-setup');
        if (d) d.open = true;
        window.setRobotPosition(8);
        return true;
    })()`],
    ['the IA tab', `window.switchTab('ia')`],
    ['the editor', `openEditor('push(b)')`],
    ['the preset sheet', `window.openPresetSheet()`],
    ['save as', `document.getElementById('save-as-modal').classList.add('open')`],
    ['download drill', `document.getElementById('download-modal').classList.add('open')`],
    ['the session summary', `document.getElementById('summary-modal').classList.add('open')`],
    ['about', `window.openAboutModal()`],
    ['what is new', `window.openChangelog()`],
    ['settings', `window.openSettings()`],
    ['statistics', `window.openStatsView()`],
    ['the assistant', `window.openAiView()`]
];

const overflows = [];
console.log('--- nothing may reach past the edge of the screen');
for (const width of [320, 430]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 932, deviceScaleFactor: 1, mobile: true });
    for (const [name, open] of SCREENS) {
        if (open !== 'null') await send('Runtime.evaluate', { expression: open, returnByValue: true });
        await new Promise(r => setTimeout(r, 220));
        const r = await send('Runtime.evaluate', { expression: OVERFLOW_AUDIT, returnByValue: true });
        const bad = r.result.value || [];
        if (bad.length) overflows.push(`${width}px ${name}: ${bad.slice(0, 3).join(' | ')}`);
        await send('Runtime.evaluate', {
            expression: `window.closeEditor && closeEditor(); window.closePresetSheet && closePresetSheet();
                ['save-as-modal','download-modal','summary-modal','about-modal','changelog-modal']
                    .forEach(id => document.getElementById(id)?.classList.remove('open'));
                window.closeSettings(); window.closeStatsView(); window.closeAiView();
                const setup = document.getElementById('session-setup');
                if (setup) setup.open = false;
                window.stopRun && window.stopRun();`,
            returnByValue: true
        });
    }
}
console.log(overflows.length
    ? overflows.map(o => '  OVERFLOW  ' + o).join('\n')
    : `  ${SCREENS.length} screens x 2 widths, nothing past the edge`);

// Settings: the screen you land on. It had grown to 2.8 phone screens of 29
// always-visible rows, the AI section alone being sixteen flat siblings. Each
// section is a <details> now, so the cost of the long ones is one row.
//
// Measured at a PHONE size on purpose: this tool otherwise runs in whatever
// window the browser happened to open, and a desktop-shaped viewport would
// quietly turn "does it fit on a phone" into a question about a different
// device entirely.
await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: 1, mobile: true });
await send('Page.reload', { ignoreCache: true });
await new Promise(r => setTimeout(r, 900));
await send('Runtime.evaluate', { expression: `window.openSettings()`, returnByValue: true });
await new Promise(r => setTimeout(r, 600));
const settings = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
        height: document.getElementById('settings-body').scrollHeight,
        viewport: window.innerHeight,
        screens: +(document.getElementById('settings-body').scrollHeight / window.innerHeight).toFixed(2),
        groups: document.querySelectorAll('#settings-body details.settings-group').length,
        open: document.querySelectorAll('#settings-body details[open]').length,
        rows: document.querySelectorAll('#settings-body .settings-row, #settings-body .ai-field, #settings-body .ai-toggle-row').length,
        smallestRow: Math.min(...[...document.querySelectorAll('#settings-body .settings-group-head')]
            .map(h => Math.round(h.getBoundingClientRect().height)))
    })`,
    returnByValue: true
});
await send('Runtime.evaluate', { expression: `window.closeSettings()`, returnByValue: true });
const settingsState = JSON.parse(settings.result.value);

console.log('--- settings, on arrival');
console.log(`  ${settingsState.screens} screens (${settingsState.height}px of ${settingsState.viewport})`);
console.log(`  ${settingsState.groups} groups, ${settingsState.open} open, ${settingsState.rows} rows behind them`);
console.log(`  smallest summary row: ${settingsState.smallestRow}px`);

// The header: the title is centred and the two 40px controls float over its
// right margin, so the two must never touch. They did, by 7px, on a 375px
// iPhone SE - which is why the name has a short form below 460px.
const headerWidths = [];
for (const width of [320, 360, 375, 414, 430, 460, 500, 768]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: true });
    await send('Page.reload', { ignoreCache: true });
    await new Promise(r => setTimeout(r, 700));
    const r = await send('Runtime.evaluate', {
        expression: `(() => {
            const h = document.querySelector('header h1').getBoundingClientRect();
            const g = document.querySelector('.ai-open-wrap').getBoundingClientRect();
            return JSON.stringify({
                // Unrounded: rounding both sides separately is what turned a
                // 0.008px difference into a "the header is not centred" failure
                // at 375px, on every commit for as long as it was there.
                titleCentre: (h.left + h.right) / 2,
                viewCentre: innerWidth / 2,
                gap: Math.round(g.left - h.right),
                overlap: h.right > g.left,
                groupInside: g.right <= innerWidth + 0.5,
                scrollW: document.documentElement.scrollWidth,
                win: innerWidth
            });
        })()`,
        returnByValue: true
    });
    headerWidths.push({ width, ...JSON.parse(r.result.value) });
}
await send('Emulation.setDeviceMetricsOverride', { width: 500, height: 932, deviceScaleFactor: 1, mobile: true });
await send('Page.reload', { ignoreCache: true });
await new Promise(r => setTimeout(r, 800));

console.log('--- the header, across phone widths');
for (const h of headerWidths) {
    const centred = Math.abs(h.titleCentre - h.viewCentre) <= 1;
    console.log(`  ${String(h.width).padStart(3)}px  gap=${String(h.gap).padStart(3)}  centred=${centred}  overlap=${h.overlap}  scrollW=${h.scrollW}`);
}

// ---------------------------------------------------------------------------
// The surfaces the wave-1 UX work added, which this tool did not look at.
//
// Everything below is measured against the real page, not the integration
// harness: the session-setup panel, the run overlay in each of its six states
// (rest included), the editor's ⋯ menu and the Spanish editor at 320px. They are
// the screens a player actually holds at the table, and each one has already
// shipped a layout bug that only a real viewport found.
// ---------------------------------------------------------------------------
const newChecks = [];

// --- the session setup: the robot's half of the table ----------------------
//
// The grid is the manufacturer's numbering (9 8 7 across the back edge), the
// net is drawn BELOW it, and 8 is the standard square. Those three facts are
// the model itself - get them wrong and every compensated ball is aimed at the
// wrong square - so they are asserted here, not just eyeballed in a screenshot.
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
await send('Page.reload', { ignoreCache: true });

// Poll for the two things the probe needs, instead of guessing 900ms. On a cold
// browser (first run of the tool, gates running in parallel) the fixed sleep
// landed on the reload's blank document: `#session-setup` did not exist,
// `window.setRobotPosition` was undefined, and the ten checks below all failed
// against a page that had not booted. Neither failure said so, because the tool
// printed neither the exception nor which URL it had probed.
let booted = true;
try {
    await waitFor(
        `document.readyState === 'complete' && typeof window.setRobotPosition === 'function'`,
        8000,
        'the app shell after the reload'
    );
} catch (err) {
    booted = false;
    problems.push(`the page did not boot after the reload (${err.message})`);
}

const setupProbe = await send('Runtime.evaluate', {
    expression: `(() => {
        const details = document.getElementById('session-setup');
        if (!details) return JSON.stringify({ missing: true });
        details.open = true;
        window.setRobotPosition(8);

        const grid = document.getElementById('position-grid');
        const cells = [...grid.querySelectorAll('.pos-cell')];
        const rows = [];
        for (const cell of cells) {
            const r = cell.getBoundingClientRect();
            const y = Math.round(r.top);
            let row = rows.find(x => Math.abs(x.y - y) <= 1);
            if (!row) rows.push(row = { y, cells: [] });
            row.cells.push({ left: r.left, text: cell.textContent.trim() });
        }
        const gridRows = rows
            .sort((a, b) => a.y - b.y)
            .map(row => row.cells.sort((a, b) => a.left - b.left).map(c => c.text).join(' '));

        const gr = grid.getBoundingClientRect();
        const net = document.querySelector('.position-net');
        const you = document.querySelector('.position-you');
        const nr = net ? net.getBoundingClientRect() : null;
        const yr = you ? you.getBoundingClientRect() : null;

        const std = grid.querySelector('.pos-cell[data-standard]');
        const dot = std ? getComputedStyle(std, '::after') : null;

        // 44px is the tap floor for a control used one-handed at the table.
        const small = [];
        const measure = (el, label) => {
            const r = el.getBoundingClientRect();
            if (r.width < 43.5 || r.height < 43.5) {
                small.push(label + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
            }
        };
        cells.forEach(c => measure(c, 'square ' + c.textContent.trim()));
        document.querySelectorAll('#session-setup .lvl-dot').forEach(b => measure(b, 'stars ' + (b.dataset.stars || '')));
        document.querySelectorAll('#session-setup .mode-switch .mode-option').forEach(b => measure(b, 'mode ' + (b.dataset.mode || '')));

        // The widest summary the screen can produce: Spanish time mode with
        // the largest count and pause. At 375px it has to WRAP, not ellipsise -
        // a hidden value in the row that states the next run is a lie.
        window.setMode('time');
        const time = document.getElementById('input-time');
        const pause = document.getElementById('input-pause');
        if (time) { time.value = '600'; time.dispatchEvent(new Event('input', { bubbles: true })); }
        if (pause) { pause.value = '5.0'; pause.dispatchEvent(new Event('input', { bubbles: true })); }
        const values = document.getElementById('setup-values');
        const vcs = getComputedStyle(values);

        return JSON.stringify({
            rows: gridRows,
            domOrder: cells.map(c => c.textContent.trim()).join(''),
            netBelowGrid: !!nr && nr.top >= gr.bottom - 0.5,
            youBelowNet: !!nr && !!yr && yr.top >= nr.bottom - 0.5,
            standard: std ? std.dataset.pos : null,
            standardCount: grid.querySelectorAll('.pos-cell[data-standard]').length,
            standardDot: dot ? { width: dot.width, height: dot.height, content: dot.content } : null,
            active: [...grid.querySelectorAll('.pos-cell.active')].map(c => c.dataset.pos),
            small,
            summary: {
                text: values.textContent.trim(),
                scrollW: values.scrollWidth,
                clientW: values.clientWidth,
                overflow: vcs.textOverflow,
                whiteSpace: vcs.whiteSpace
            },
            gridInside: gr.left >= -0.5 && gr.right <= innerWidth + 0.5
        });
    })()`,
    returnByValue: true
});
const setupState = JSON.parse(setupProbe.result?.value || '{}');

// A probe that returned nothing is not a layout finding, and it used to read as
// ten of them. Say which URL was probed and what the page threw, so a real break
// (an exception) reads differently from a boot race (no value, no exception).
const setupBroke = setupProbe.exceptionDetails
    || !setupProbe.result
    || setupProbe.result.value === undefined;
if (setupBroke) {
    const pageUrl = (await send('Runtime.evaluate', { expression: 'document.URL', returnByValue: true }))
        .result?.value;
    console.log('  probe          FAILED', `at ${pageUrl || '(no document)'}`,
        setupProbe.exceptionDetails?.exception?.description
        || setupProbe.exceptionDetails?.text
        || '(returned no value and threw nothing - the document was probably still blank)');
}

console.log('--- the session setup, open at 375px');
console.log('  rows          ', (setupState.rows || []).join(' / '), '(DOM order ' + (setupState.domOrder || '?') + ')');
console.log('  net / you     ', `below grid ${setupState.netBelowGrid}, below net ${setupState.youBelowNet}`);
console.log('  standard      ', `square ${setupState.standard} x${setupState.standardCount}, dot ${setupState.standardDot?.width || 'none'}`);
console.log('  active        ', (setupState.active || []).join(','));
console.log('  controls <44px', (setupState.small || []).join('; ') || 'none');
console.log('  summary       ', `${setupState.summary?.scrollW} / ${setupState.summary?.clientW}px, ${setupState.summary?.whiteSpace}, text-overflow ${setupState.summary?.overflow}`);

newChecks.push(
    [ booted === true, 'the page booted after the reload (readyState complete, main.js bound setRobotPosition)' ],
    [ !setupBroke, 'the session-setup probe returned a value (see the FAILED line above if not)' ],
    [ setupState.rows?.join('|') === '9 8 7|6 5 4|3 2 1', 'the robot grid reads 9 8 7 / 6 5 4 / 3 2 1, left to right and top to bottom' ],
    [ setupState.domOrder === '987654321', 'the grid is numbered in DOM order too (the model, not just the layout)' ],
    [ setupState.netBelowGrid === true, 'the net is drawn BELOW the grid' ],
    [ setupState.youBelowNet === true, '"You" is drawn under the net' ],
    [ setupState.standard === '8' && setupState.standardCount === 1, 'square 8 is the one standard square' ],
    [ parseFloat(setupState.standardDot?.width) >= 3, 'the standard square carries its dot' ],
    [ (setupState.active || []).join() === '8', 'the tapped square is the active one' ],
    [ (setupState.small || []).length === 0, `every square, star and mode button is >=44px (${(setupState.small || [])[0] || 'all clean'})` ],
    [ setupState.gridInside === true, 'the grid fits inside the viewport' ],
    [ setupState.summary?.scrollW <= setupState.summary?.clientW, 'the summary line is not ellipsised at 375px (scrollWidth <= clientWidth)' ],
    [ setupState.summary?.whiteSpace === 'normal', 'the summary wraps on a phone instead of clipping' ]
);

// --- the run screen, in every state, at three real viewports ---------------
//
// This screen is read from two metres away, so "it fits" and "the labels are
// big enough" are the checks that matter. It used to be unreachable for any
// tool because starting a run needs a connected robot, so a fake one is
// installed before the page loads: the real connectDevice(), the real
// handshake and the real runner all run, and only the radio is fake.
const FAKE_ROBOT = `(() => {
    if (window.__novaFakeRobot) return;
    const SERIAL_TEXT = 'NOVASPRO0001ABCDEF123456';
    // MSG_DONE from constants.js: the robot's "ball finished" notification.
    const DONE_BYTES = new Uint8Array([0x00, 0x02, 0x03, 0x00, 0x05, 0x01, 0x00]);
    const notifyHandlers = [];
    const fire = (bytes) => notifyHandlers.forEach(h => h({ target: { value: new DataView(bytes) } }));
    const fake = { replyToDrill: false, writes: [] };

    const notifyChar = {
        uuid: '02f00000-0000-0000-0000-00000000ff02',
        addEventListener: (type, fn) => { if (type === 'characteristicvaluechanged') notifyHandlers.push(fn); },
        // The serial arrives while startNotifications() is still pending.
        startNotifications: () => new Promise(resolve => {
            setTimeout(() => {
                fire(new TextEncoder().encode(SERIAL_TEXT).buffer);
                resolve(true);
            }, 0);
        })
    };
    const writeChar = {
        uuid: '02f00000-0000-0000-0000-00000000ff01',
        addEventListener: () => {},
        writeValue: async (arr) => {
            const bytes = Array.from(arr || []);
            fake.writes.push(bytes);
            setTimeout(() => fire(new Uint8Array([0]).buffer), 0);
            if (fake.replyToDrill && bytes[0] === 0x81) setTimeout(() => fire(DONE_BYTES.buffer), 20);
            // A stop's answer is a MSG_DONE the app swallows in its stop-ack
            // window. Without it the next state's start waited out the whole
            // 1.2 s ack window and the rest drive never sent its first packet.
            if (bytes[0] === 0x80 && bytes[3] === 1) setTimeout(() => fire(DONE_BYTES.buffer), 0);
        }
    };

    const handlers = { gattserverdisconnected: [] };
    const device = {
        id: 'nova-check-app-robot',
        addEventListener: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); },
        removeEventListener: (type, fn) => { handlers[type] = (handlers[type] || []).filter(f => f !== fn); },
        gatt: {
            connected: false,
            connect: async () => {
                device.gatt.connected = true;
                return { getPrimaryService: async () => ({ getCharacteristics: async () => [writeChar, notifyChar] }) };
            },
            disconnect: () => {
                device.gatt.connected = false;
                (handlers.gattserverdisconnected || []).forEach(f => f());
            }
        }
    };

    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => device } });
    window.__novaFakeRobot = fake;
    window.__novaFakeDevice = device;
})();`;

await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_ROBOT });
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
// The app remembers its language, and this tool can be run twice in the same
// profile; pin English so the run-state output is the same every time. The
// Spanish editor has its own section below.
await send('Runtime.evaluate', { expression: `localStorage.setItem('nova_lang', 'en')`, returnByValue: true });
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.readyState === 'complete' && typeof window.startDrillSequence === 'function'`,
    15000, 'the app shell before the run states').catch(() => {});
await sleep(200);
await send('Runtime.evaluate', { expression: `document.getElementById('btn-connect').click()`, returnByValue: true });
let robotReady = false;
for (let i = 0; i < 30; i++) {
    // The class, not the word: the status line is translated, so comparing it
    // to "Connected" failed the moment the profile remembered Spanish.
    const r = await send('Runtime.evaluate', {
        expression: `document.getElementById('session-card')?.classList.contains('is-connected') === true`,
        returnByValue: true
    });
    if (r.result.value === true) { robotReady = true; break; }
    await sleep(100);
}

// The finished card now carries a goal line whenever a session goal is set.
// Give the active session 12 minutes and a 30-minute goal so the line measured
// in the run audit is the real "12 of 30 min", not an empty node.
const goalSetup = await send('Runtime.evaluate', {
    expression: `(async () => {
        const base = document.baseURI;
        const prefs = await import(new URL('js/trainingPrefs.js', base).href);
        const stats = await import(new URL('js/stats.js', base).href);
        prefs.setTrainingPrefs({ goalMin: 30, remote: false });
        if (stats.getActiveSession()) stats.noteSessionTime(12 * 60000);
        return JSON.stringify({
            goal: prefs.getTrainingPrefs().goalMin,
            activeMs: stats.getActiveSession()?.activeMs ?? null
        });
    })()`,
    returnByValue: true,
    awaitPromise: true
});
let goalReady = false;
try {
    goalReady = JSON.parse(goalSetup.result?.value || '{}').goal === 30;
} catch { /* reported below */ }
if (!goalReady) {
    console.log('  goal setup FAILED', goalSetup.exceptionDetails?.exception?.description || '(no value)');
}

// Pins the setup first: the session-setup section above left time mode behind
// (it measures the widest summary), and `runMode` is persisted, so a drive that
// did not say "reps" would get a clock and never reach the finished card.
// `Sets` is pinned for the same reason, and it is the one that bit: the tool can
// be run twice in one profile, and a run left at 3 sets turns the "finished"
// drive into a REST card (the first set ends, the schedule is not complete) -
// which read as "wrong state" on three viewports for a layout that was fine.
const RUN_SETUP = `window.__novaFakeRobot.replyToDrill = false;
    window.setMode('reps'); document.getElementById('input-reps').value = '10';
    document.getElementById('input-pause').value = '0';
    document.getElementById('input-sets').value = '1';
    document.getElementById('input-time').value = '60';`;
const RUN_DRIVE = {
    countdown: `${RUN_SETUP} window.startDrillSequence('push(b)');`,
    running: `${RUN_SETUP} window.startDrillSequence('push(b)'); window.skipCountdown();`,
    paused: `${RUN_SETUP} window.startDrillSequence('push(b)'); window.skipCountdown(); window.togglePause();`,
    // The sixth state, and the one no other check reaches: one round with the
    // robot answering "done" ends set 1 of 2, and the app waits 45s with
    // nothing to send. It used to overflow a 320x568 dialog by 28px.
    rest: `${RUN_SETUP} window.__novaFakeRobot.replyToDrill = true;
        document.getElementById('input-reps').value = '1';
        document.getElementById('input-sets').value = '2';
        document.getElementById('input-rest').value = '45';
        window.startDrillSequence('push(b)'); window.skipCountdown();`,
    finished: `window.__novaFakeRobot.replyToDrill = true; window.stopRun();
        window.setMode('reps');
        document.getElementById('input-reps').value = '1';
        document.getElementById('input-pause').value = '0';
        document.getElementById('input-sets').value = '1';
        window.startDrillSequence('push(b)'); window.skipCountdown();`,
    // The runner's own contract for a dead link, not a DOM class: the listener
    // in runner.js is what turns it into the terminal card.
    lost: `${RUN_SETUP} window.startDrillSequence('push(b)'); window.skipCountdown();
        document.dispatchEvent(new CustomEvent('robot-link-lost'));`
};
const RUN_SETTLE = { countdown: 160, running: 160, paused: 160, rest: 900, finished: 420, lost: 160 };
const RUN_STATES = ['countdown', 'running', 'paused', 'rest', 'finished', 'lost'];

const RUN_AUDIT = `(() => {
    const overlay = document.getElementById('run-overlay');
    const ui = document.getElementById('run-ui');
    const modal = overlay.querySelector('.run-modal');
    const vw = innerWidth;
    const vh = innerHeight;
    const nameOf = (el) => (el.id ? '#' + el.id : '')
        + (typeof el.className === 'string' && el.className
            ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : el.tagName);

    const past = [];
    overlay.querySelectorAll('*').forEach((el) => {
        if (el.closest('.sr-only')) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) return;
        if (r.right > vw + 0.5 || r.left < -0.5) {
            past.push(nameOf(el) + ' x ' + Math.round(r.left) + '..' + Math.round(r.right));
            return;
        }
        // Vertically, anything inside the modal's own scroller is reachable;
        // the modal itself is checked separately below.
        let scroller = null;
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
            const c = getComputedStyle(n);
            if (/(auto|scroll)/.test(c.overflowY) && n.scrollHeight > n.clientHeight + 1) { scroller = n; break; }
        }
        if (!scroller && (r.top < -0.5 || r.bottom > vh + 0.5)) {
            past.push(nameOf(el) + ' y ' + Math.round(r.top) + '..' + Math.round(r.bottom));
        }
    });

    const mr = modal.getBoundingClientRect();
    const smallLabels = [];
    ui.querySelectorAll('#run-drill, #run-meta, #run-display, #run-unit, #run-label, #run-goal, .run-controls > button').forEach((el) => {
        if (el.closest('.sr-only')) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        if (!(el.textContent || '').trim()) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) return;
        const size = parseFloat(cs.fontSize);
        if (size < 15.2 - 0.05) smallLabels.push(nameOf(el) + ' ' + size.toFixed(2) + 'px');
    });

    const shown = (id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
    };

    return JSON.stringify({
        classes: [...ui.classList],
        past: [...new Set(past)].slice(0, 6),
        modal: { top: Math.round(mr.top), bottom: Math.round(mr.bottom), left: Math.round(mr.left), right: Math.round(mr.right) },
        modalInside: mr.top >= -0.5 && mr.bottom <= vh + 0.5 && mr.left >= -0.5 && mr.right <= vw + 0.5,
        // Content taller than the dialog is content you have to scroll to reach
        // with a paddle in your hand. At 320x568 the REST card measured 537px in
        // a 509px scrollport, so the bottom 8px of PARAR was cut by the dialog's
        // own edge. Nothing here may need that scroller.
        modalFits: modal.scrollHeight <= modal.clientHeight + 1,
        smallLabels,
        freeze: getComputedStyle(modal).overflowY,
        label: (document.getElementById('run-label')?.textContent || '').trim(),
        display: (document.getElementById('run-display')?.textContent || '').trim(),
        goal: (document.getElementById('run-goal')?.textContent || '').trim(),
        stop: shown('btn-stop-run'),
        close: shown('btn-close-run'),
        repeat: shown('btn-repeat')
    });
})()`;

const runViewports = [
    { label: '375x667', width: 375, height: 667 },
    { label: '320x568', width: 320, height: 568 },
    { label: '932x430 landscape', width: 932, height: 430 }
];
const runRows = [];
for (const viewport of runViewports) {
    await send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: true
    });
    for (const stateName of RUN_STATES) {
        // Close the previous state first and give its stop ack a turn to
        // settle before the next run starts, so one state's stop DONE cannot
        // be mistaken for the next state's drill DONE.
        await send('Runtime.evaluate', { expression: `window.stopRun && window.stopRun()`, returnByValue: true });
        await sleep(40);
        await send('Runtime.evaluate', { expression: RUN_DRIVE[stateName], returnByValue: true });
        await sleep(RUN_SETTLE[stateName]);
        const raw = await send('Runtime.evaluate', { expression: RUN_AUDIT, returnByValue: true });
        const row = JSON.parse(raw.result.value || '{}');
        row.viewport = viewport.label;
        row.state = stateName;
        row.stateOk = (row.classes || []).includes('run-' + stateName);
        // STOP is the control you reach for in a hurry, so it is present in
        // every state where the robot may still be feeding - a rest included,
        // where PAUSE is deliberately absent (there is nothing to pause).
        row.stopOk = ['countdown', 'running', 'paused', 'rest'].includes(stateName)
            ? row.stop === true
            : row.stop === false;
        row.closeOk = ['finished', 'lost'].includes(stateName) ? row.close === true : true;
        // The goal line is part of the finished-card measurement now: present
        // with its text on `finished`, and absent from every other state.
        row.goalOk = stateName === 'finished'
            ? /^12 of 30 min$/.test(row.goal || '')
            : row.goal === '';
        row.ok = row.stateOk && row.modalInside && row.modalFits && row.past.length === 0
            && row.smallLabels.length === 0 && row.stopOk && row.closeOk && row.goalOk;
        runRows.push(row);
    }
}
await send('Runtime.evaluate', { expression: `window.stopRun && window.stopRun()`, returnByValue: true });

console.log('--- the run screen, every state at three viewports (375, 320, landscape)');
for (const row of runRows) {
    console.log(`  ${row.viewport.padEnd(19)} ${row.state.padEnd(9)} `
        + `${row.ok ? 'ok' : 'BAD'}  "${row.label}" ${row.display} · stops=${row.stop} · past=${row.past.length} · labels<15.2px=${row.smallLabels.length}`
        + ` · fits=${row.modalFits}` + (row.goal ? ` · goal="${row.goal}"` : ''));
    if (!row.ok) {
        console.log(`      modal ${row.modal?.top}..${row.modal?.bottom} inside=${row.modalInside}`
            + `${row.past.length ? ' | ' + row.past.join(' | ') : ''}`
            + `${row.smallLabels.length ? ' | ' + row.smallLabels.join(' | ') : ''}`
            + `${row.modalFits ? '' : ' | the dialog needs its own scroller'}`
            + `${row.goalOk ? '' : ' | goal line'}`);
    }
}
newChecks.push(
    [robotReady, 'the injected fake robot completes the real handshake' ],
    [goalReady, 'the active session carries 12 min with a 30 min goal for the finished-card line' ],
    ...runRows.map(row => [
        row.ok,
        `the run screen is clean in its ${row.state} state at ${row.viewport}`
            + ` (${row.stateOk ? 'state' : 'wrong state'}${row.past.length ? ', ' + row.past[0] : ''}`
            + `${row.modalFits ? '' : ', content taller than the dialog'}`
            + `${row.smallLabels.length ? ', ' + row.smallLabels[0] : ''}${row.stopOk ? '' : ', STOP visibility'}`
            + `${row.goalOk ? '' : ', goal line'})`
    ])
);

// --- the editor's ⋯ menu near the top of the scroll area -------------------
//
// The menu is a native <details> that opens upward by default, and a card near
// the top of the scrollport put its whole 186px list above the visible area,
// with nothing hit-testable in it. onBallMenuToggle() measures and flips it;
// this is the geometry that proves it.
//
// Run at 375 AND at 320: at 320 the scrollport is ~356px and the list is 194px,
// so a toolbar 100px down fits neither above nor below, and "pick the bigger
// side" put the fourth action 39px past the fold. The menu has to be SCROLLED
// into view when neither side fits - which is a bug 375px cannot see.
const EDITOR_MENU_PROBE = {
    scroll: `(() => {
        const body = document.getElementById('editor-body');
        const details = body.querySelector('details.ball-more');
        if (!details) return JSON.stringify({ missing: true });
        const summary = details.querySelector('summary');
        const br = body.getBoundingClientRect();
        const sr = summary.getBoundingClientRect();
        // Put the ⋯ toolbar 8px below the top of the visible body: the exact
        // position that used to open a menu entirely above the scrollport.
        body.scrollTop = Math.max(0, body.scrollTop + (sr.top - br.top) - 8);
        const after = summary.getBoundingClientRect();
        details.open = true;
        return JSON.stringify({ scrollTop: Math.round(body.scrollTop), roomAbove: Math.round(after.top - br.top) });
    })()`,
    layout: `(() => {
        const body = document.getElementById('editor-body');
        const details = body.querySelector('details.ball-more[open]');
        if (!details) return JSON.stringify({ missing: true });
        const list = details.querySelector('.ball-more-list');
        const summary = details.querySelector('summary');
        const br = body.getBoundingClientRect();
        const lr = list.getBoundingClientRect();
        const sr = summary.getBoundingClientRect();
        return JSON.stringify({
            opensDown: details.classList.contains('opens-down'),
            height: Math.round(lr.height),
            top: Math.round(lr.top - br.top),
            bottom: Math.round(lr.bottom - br.top),
            roomAbove: Math.round(sr.top - br.top),
            visibleHeight: Math.round(br.height),
            inside: lr.top >= br.top - 0.5 && lr.bottom <= br.bottom + 0.5
                && lr.left >= br.left - 0.5 && lr.right <= br.right + 0.5,
            belowSummary: lr.top >= sr.bottom - 0.5
        });
    })()`
};
const editorMenuStates = [];
await send('Runtime.evaluate', { expression: `window.stopRun && window.stopRun(); window.closeEditor && window.closeEditor()`, returnByValue: true });
for (const viewport of [{ label: '375x667', width: 375, height: 667 }, { label: '320x568', width: 320, height: 568 }]) {
    await send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: true
    });
    await send('Runtime.evaluate', { expression: `window.closeEditor()`, returnByValue: true });
    await send('Runtime.evaluate', {
        expression: `window.openEditor('push(b)');
            if (document.querySelectorAll('#editor-body .ball-group').length < 2) window.handleAddSequenceStep(0);
            if (document.querySelectorAll('#editor-body .ball-group').length < 3) window.handleAddSequenceStep(1);`,
        returnByValue: true
    });
    await sleep(300);
    const menuProbe = await send('Runtime.evaluate', { expression: EDITOR_MENU_PROBE.scroll, returnByValue: true });
    const menuOpen = JSON.parse(menuProbe.result.value || '{}');
    await sleep(250);
    const menuLayout = await send('Runtime.evaluate', { expression: EDITOR_MENU_PROBE.layout, returnByValue: true });
    const editorMenuState = JSON.parse(menuLayout.result.value || '{}');
    editorMenuStates.push({ viewport: viewport.label, menuOpen, editorMenuState });
}
await send('Runtime.evaluate', { expression: `window.closeEditor()`, returnByValue: true });

console.log('--- the editor ⋯ menu, opened near the top of the scroll area');
for (const { viewport, menuOpen, editorMenuState } of editorMenuStates) {
    console.log(`  ${viewport.padEnd(9)} toolbar ${menuOpen.roomAbove}px below the top of #editor-body, scrollTop ${menuOpen.scrollTop}`);
    console.log(`            list ${editorMenuState.height}px, ${editorMenuState.top}..${editorMenuState.bottom} of ${editorMenuState.visibleHeight}, opens-down=${editorMenuState.opensDown}`);
}
const editorMenuChecks = editorMenuStates.flatMap(({ viewport, menuOpen, editorMenuState }) => [
    [menuOpen.roomAbove !== undefined && menuOpen.roomAbove < 120, `the menu was opened with its toolbar near the top of the scrollport (${viewport})` ],
    [editorMenuState.inside === true, `the ⋯ menu's rect is inside #editor-body's visible rect (${viewport})` ],
    [editorMenuState.belowSummary === true, `the menu opens below its own toolbar (${viewport})` ]
]);
editorMenuChecks.push(
    [editorMenuStates.every(s => s.editorMenuState.opensDown === true), 'the ⋯ menu flips downward when there is no room above' ]
);
newChecks.push(...editorMenuChecks);

// --- Spanish at 320px: the editor footer and the field headers -------------
//
// Spanish labels are the longest in the app, and 320px is the narrowest phone
// it claims to support. The four footer controls used to push "Guardar" 41px
// past the edge, where .modal's overflow:hidden clipped it unreachably.
await send('Runtime.evaluate', { expression: `localStorage.setItem('nova_lang', 'es')`, returnByValue: true });
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.readyState === 'complete' && typeof window.openEditor === 'function'`,
    15000, 'the app shell before the Spanish editor').catch(() => {});
await sleep(200);
await send('Runtime.evaluate', {
    expression: `window.openEditor('push(b)');
        if (document.querySelectorAll('#editor-body .ball-group').length < 2) window.handleAddSequenceStep(0);`,
    returnByValue: true
});
await sleep(300);
const spanish = await send('Runtime.evaluate', {
    expression: `(() => {
        const modal = document.querySelector('#editor-modal .modal');
        const footer = document.querySelector('#editor-modal .modal-footer');
        if (!modal || !footer) return JSON.stringify({ missing: true });
        const mr = modal.getBoundingClientRect();
        const fr = footer.getBoundingClientRect();
        const buttons = [...footer.querySelectorAll('button')].map((b) => {
            const r = b.getBoundingClientRect();
            return {
                text: (b.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 18) || (b.getAttribute('aria-label') || '').slice(0, 18),
                left: Math.round(r.left), right: Math.round(r.right), height: Math.round(r.height),
                insideModal: r.left >= mr.left - 0.5 && r.right <= mr.right + 0.5,
                insideViewport: r.left >= -0.5 && r.right <= innerWidth + 0.5
            };
        });
        const headers = [...document.querySelectorAll('#editor-body .field-header')].map((h) => {
            const hr = h.getBoundingClientRect();
            const kids = [...h.children].map((k) => {
                const r = k.getBoundingClientRect();
                return {
                    text: (k.textContent || '').trim(),
                    inside: r.left >= hr.left - 0.5 && r.right <= hr.right + 0.5
                };
            });
            return {
                // The card is the label element; the header's own text is a
                // span.field-label. Reading only a label child matched
                // nothing, so every spilling header was reported as ", ,".
                label: (h.querySelector('.field-label, label')?.textContent || '').trim(),
                scrollW: h.scrollWidth,
                clientW: h.clientWidth,
                kids
            };
        });
        return JSON.stringify({
            lang: document.documentElement.getAttribute('lang'),
            footerScrollW: footer.scrollWidth,
            footerClientW: footer.clientWidth,
            footerInsideModal: fr.left >= mr.left - 0.5 && fr.right <= mr.right + 0.5,
            modalWidth: Math.round(mr.width),
            buttons,
            headerCount: headers.length,
            spilledHeaders: headers.filter(h => h.scrollW > h.clientW + 1 || h.kids.some(k => !k.inside)),
            sampleHeader: headers[0] || null,
            fieldsSample: headers.slice(0, 3).map(h => h.label)
        });
    })()`,
    returnByValue: true
});
const esState = JSON.parse(spanish.result.value || '{}');
await send('Runtime.evaluate', { expression: `window.closeEditor()`, returnByValue: true });

// The closed Training group's note has to answer at a glance and stay inside
// the 45% cap at 320px in Spanish, not truncate into an ellipsis.
const spanishTraining = await send('Runtime.evaluate', {
    expression: `(() => {
        window.openSettings();
        const group = document.querySelector('#settings-body [data-group="training"]');
        if (!group) return JSON.stringify({ missing: true });
        group.open = true;
        const note = group.querySelector('.settings-group-note');
        const head = group.querySelector('.settings-group-head');
        const steps = [...group.querySelectorAll('.settings-step')];
        const ns = getComputedStyle(note);
        const res = {
            text: note.textContent.trim(),
            noteW: note.getBoundingClientRect().width,
            headW: head.getBoundingClientRect().width,
            overflow: note.scrollWidth > note.clientWidth + 1,
            ellipsis: ns.textOverflow,
            stepsSmall: steps.filter(b => b.getBoundingClientRect().height < 40).length
        };
        window.closeSettings();
        return JSON.stringify(res);
    })()`,
    returnByValue: true
});
const esTraining = JSON.parse(spanishTraining.result.value || '{}');

console.log('--- Spanish at 320px: the editor footer and field headers');
console.log('  language      ', esState.lang);
console.log('  modal width   ', esState.modalWidth, '| footer', `${esState.footerScrollW}/${esState.footerClientW}px`);
console.log('  footer        ', (esState.buttons || []).map(b => `${b.text} ${b.left}..${b.right} h${b.height}`).join(' | '));
console.log('  field headers ', `${esState.headerCount} measured, ${(esState.spilledHeaders || []).length} spilling`, (esState.fieldsSample || []).join(', '));
newChecks.push(
    [esState.lang === 'es', 'the app is really running in Spanish' ],
    [esState.footerScrollW <= esState.footerClientW + 1, 'the Spanish editor footer does not scroll sideways' ],
    [esState.footerInsideModal === true, 'the footer sits inside the modal' ],
    [ (esState.buttons || []).every(b => b.insideModal && b.insideViewport), 'every Spanish footer button is inside the screen' ],
    [ (esState.buttons || []).every(b => b.height >= 32), 'every Spanish footer button is still a 32px tap target' ],
    [esState.headerCount > 0 && (esState.spilledHeaders || []).length === 0, `no field header spills at 320px (${(esState.spilledHeaders || []).map(h => h.label)[0] || 'all clean'})` ],
    [esTraining.overflow === false && esTraining.noteW <= esTraining.headW * 0.45 + 1,
      `the Spanish Training note fits within 45% of its row at 320px (${Math.round(esTraining.noteW)}/${Math.round(esTraining.headW)}px "${esTraining.text}")` ],
    [esTraining.stepsSmall === 0, 'the Spanish Training steppers are 40px tap targets at 320px' ]
);

// --- the Drill Selection row, both list filters, en + es at 320/375px -----
//
// The ★ favourites toggle and the clock recently-played toggle now share the
// row with the section label. The Spanish section name is the longest chrome
// in the row ("Selección de ejercicio"), and 320px is the narrowest phone this
// app claims to support, so both languages are measured at both widths: each
// child must stay inside the row without touching its neighbour, and both
// buttons must still be 44px tap targets.
const rowStates = [];
for (const lang of ['en', 'es']) {
    await send('Runtime.evaluate', { expression: `window.setLang('${lang}')`, returnByValue: true });
    for (const width of [320, 375]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 667, deviceScaleFactor: 1, mobile: true });
        await send('Runtime.evaluate', {
            expression: `window.switchTab('basic', document.getElementById('tab-basic'))`,
            returnByValue: true
        });
        await sleep(120);
        const r = await send('Runtime.evaluate', {
            expression: `(() => {
                const row = document.querySelector('.section-label-row');
                const label = document.getElementById('label-drill-selection');
                const fav = document.getElementById('btn-favourites');
                const recent = document.getElementById('btn-recent');
                if (!row || !label || !fav || !recent) return JSON.stringify({ missing: true });
                const rr = row.getBoundingClientRect();
                const lr = label.getBoundingClientRect();
                const fr = fav.getBoundingClientRect();
                const cr = recent.getBoundingClientRect();
                const inside = (r) => r.left >= rr.left - 0.5 && r.right <= rr.right + 0.5
                    && r.top >= rr.top - 0.5 && r.bottom <= rr.bottom + 0.5;
                return JSON.stringify({
                    label: label.textContent,
                    lang: document.documentElement.getAttribute('lang'),
                    rowW: Math.round(rr.width),
                    viewportW: innerWidth,
                    gap: Math.round(Math.min(fr.left, cr.left) - lr.right),
                    labelInside: inside(lr), favInside: inside(fr), recentInside: inside(cr),
                    favSize: [Math.round(fr.width), Math.round(fr.height)],
                    recentSize: [Math.round(cr.width), Math.round(cr.height)]
                });
            })()`,
            returnByValue: true
        });
        rowStates.push({ lang, width, ...JSON.parse(r.result.value || '{}') });
    }
}
console.log('--- the Drill Selection row, ★ + clock filters, en + es at 320/375px');
for (const s of rowStates) {
    console.log(`  ${s.lang} ${String(s.width).padStart(3)}px  label=${JSON.stringify(s.label)} gap=${s.gap}px  toggles=${s.favSize?.join('x')}/${s.recentSize?.join('x')}  inside=${s.labelInside && s.favInside && s.recentInside}`);
}
newChecks.push(
    [rowStates.length === 4 && rowStates.every(s => !s.missing && s.labelInside && s.favInside && s.recentInside),
        'the label and both list filters fit the row at 320 and 375px in English and Spanish'],
    [rowStates.every(s => s.gap >= 0),
        'the section label never touches the list filter buttons'],
    [rowStates.filter(s => s.lang === 'es').every(s => s.label === 'Selección de ejercicio'),
        'the Spanish section label is unchanged while unfiltered'],
    [rowStates.every(s => s.favSize?.[0] >= 44 && s.favSize?.[1] >= 44
        && s.recentSize?.[0] >= 44 && s.recentSize?.[1] >= 44),
        'both list filter buttons stay 44px tap targets']
);

ws.close();

console.log('--- page');
console.log('  title        ', state.title);
console.log('  language     ', state.lang);
console.log('  tabs         ', state.tabs.join(' | '));
console.log('  drill buttons', state.drillButtons);
console.log('  width        ', `${state.docWidth} / ${state.winWidth}`);
console.log('  settings rows', state.settingsRows, '(non-zero means main.js ran)');
console.log('--- the assistant, in the real app');
console.log('  panel opens  ', panelState.visible);
console.log('  composer     ', panelState.hasComposer);
console.log('  Tier 0 steps ', draftState.steps, '(no key, no network)');

let failed = false;
if (problems.length) {
    failed = true;
    console.log('--- PROBLEMS');
    for (const p of problems) console.log('  ' + p);
} else {
    console.log('--- console: clean');
}
if (notes.length) {
    console.log('--- warnings');
    for (const n of notes) console.log('  ' + n);
}

// The structural facts that matter, as explicit checks.
const must = [
    [state.drillButtons > 0, 'the drill list rendered'],
    // The real app, with its real header. The integration suite measures the
    // Settings and Statistics screens, but those hide the drill list - and
    // therefore the header - behind `screen-hidden`, so the main screen had no
    // overflow check at all. A sideways-scrolling app is exactly what that gap
    // let through: .menu-btn hung 8px past the viewport.
    [state.docWidth <= state.winWidth + 1, 'the app does not scroll sideways'],
    [state.settingsRows > 0, 'Settings rendered, so main.js ran'],
    [state.tabs.length === 7, 'seven tabs, the IA one included'],
    [state.aiView && state.settingsView && state.statsView, 'all three full screens are present'],
    [state.openAiBtn, 'the assistant entry point is in the header'],
    [panelState.visible && panelState.hasComposer, 'the panel opens with a composer'],
    [draftState.steps === 2, 'Tier 0 built two steps with no key and no network'],
    [menuState.scrolled > 0, 'the page actually scrolled, so this is a real test'],
    [menuState.inStickyHeader, 'the menu is anchored to the sticky header'],
    [menuState.headerSticky === 'sticky', 'the header is sticky'],
    [menuState.insideViewport, 'the menu is still on screen after scrolling'],
    // The header crowd the assistant's mic introduced: the title and the two
    // floating controls must never touch, and the title must stay centred.
    [settingsState.screens <= 1.05, `settings lands in one screen (${settingsState.screens})`],
    [settingsState.groups === 10, 'settings is ten collapsible groups (Training is the wave-1 addition)'],
    // Nothing open: the screen is ten summary rows, and each closed row already
    // shows the current value (theme, language, session count, backup date), so
    // opening one is a choice rather than the only way to read the screen.
    [settingsState.open === 0, 'no group is expanded on arrival (all ten are one row, each with its live note)'],
    [settingsState.smallestRow >= 44, 'every settings row is a usable tap target'],
    [overflows.length === 0, `no screen has a box past the edge (${overflows[0] || 'all clean'})`],
    // The wave-1 surfaces: the session setup, the run screen in all six
    // states at three viewports, the editor's ⋯ menu, and Spanish at 320px.
    ...newChecks,
    ...headerWidths.map(h => [
        // 1px of tolerance on the centring: sub-pixel layout means the two
        // centres differ in the last decimal place at some widths, and a
        // strict equality on rounded halves failed at 375px while the title was
        // visually perfect (0.008px off).
        !h.overlap && h.groupInside && h.scrollW <= h.win + 1
            && Math.abs(h.titleCentre - h.viewCentre) <= 1,
        `the header is clean at ${h.width}px (gap ${h.gap}px)`
    ])
];
for (const [pass, what] of must) {
    if (!pass) { failed = true; console.log(`FAIL  ${what}`); }
}

process.exit(failed ? 1 : 0);
