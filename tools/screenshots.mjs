/**
 * Regenerate the README screenshots.
 *
 *   node tools/screenshots.mjs            # writes images/*.png
 *
 * ## Why this exists rather than a shell script
 *
 * **A screenshot taken while a CSS transition is running is the whole problem
 * this file is about.** `.modal-overlay` is `opacity: 0` with
 * `transition: opacity 0.25s` and `.open { opacity: 1 }`. Capture in that window
 * and the modal - AND its `backdrop-filter: blur(6px)` backdrop - land at
 * partial opacity, blended with the page underneath. The result is not a
 * screenshot that looks wrong, it is one that looks *almost* right: washed out,
 * slightly smeared, the text legible. The committed `editor.png` measured a
 * mean brightness of 33.2 against 17.0 for the same screen settled, which is
 * what "ghostly" turned out to mean.
 *
 * So every capture here waits for the page to be genuinely still, by awaiting
 * the animations the browser says are running, and then waiting again anyway.
 * The one exception is the countdown, whose ring animation IS the screen being
 * photographed; `captureCountdown()` says why and what it waits for instead.
 *
 * ## The other trap
 *
 * The service worker precaches the whole shell and answers `index.html` and
 * `css/style.css` FROM CACHE, revalidating only in the background. A profile
 * left over from a previous run therefore photographs the last build, one load
 * behind and silently. `Network.setCacheDisabled` does not help - the worker
 * still answers. The shell is thrown away before anything is measured, and
 * `sw.js` VERSION has to be bumped by hand whenever a precached file changes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The app is served from v2/ by a repository-rooted static server. Cloudflare
// Pages maps that directory to the apex, so the deployed URL has no /v2/ in
// it - only this local one does.
const BASE = process.argv[2] || 'http://127.0.0.1:8123/v2';
const PORT = process.env.CDP_PORT || 9222;

// A real phone viewport, the same 430x932 the browser suite uses - all three
// images, so the README shows what a player actually holds. The editor is a
// modal with its own scroller; at 932 the header, the ball card and the footer
// that saves it are the screen a thumb sees.
const PHONE = { width: 430, height: 932 };
const EDITOR = PHONE;

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(targets.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
});
ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
    }
});
await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
});

const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description || 'evaluate failed');
    }
    return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });

/** Load the app with an EMPTY shell, or photograph the last build. */
async function freshLoad(width, height) {
    await send('Emulation.setDeviceMetricsOverride', { ...width ? { width, height } : {}, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: `${BASE}/?shot=${Date.now()}` });
    await evaluate(`(async () => {
        for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        for (const k of await caches.keys()) if (k.startsWith('nova-shell-')) await caches.delete(k);
        // The README pictures are English and the standard theme regardless of
        // the machine that runs this. A language or theme left in a reused
        // profile would otherwise silently change all three images.
        localStorage.setItem('nova_lang', 'en');
        localStorage.setItem('nova_theme_pref', 'standard');
    })()`);
    await send('Page.reload', { ignoreCache: true });
    await new Promise(r => setTimeout(r, 1500));
}

/**
 * Wait until the page is genuinely still. `getAnimations()` is the browser's
 * own answer to "is anything moving", which beats a guessed sleep, and the
 * extra margin covers the compositor settling after the last frame.
 */
const settle = () => evaluate(`(async () => {
    await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return true;
})()`);

const write = (file, data) => {
    const out = path.join(ROOT, 'images', file);
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    console.log(`  ${file.padEnd(14)} ${fs.statSync(out).size} bytes`);
};

const capture = async (name, file) => {
    await settle();
    await new Promise(r => setTimeout(r, 250));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    write(file, shot.data);
};

/**
 * The countdown cannot use settle(), and that is not a detail.
 *
 * `.run-countdown .progress` is the countdown itself: a 4s CSS animation that
 * drains the ring. `settle()` awaits `document.getAnimations()`, so it would
 * sit out the whole countdown and then photograph the RUNNING screen - which
 * is how a "countdown" screenshot without a 4 on it got committed once. Here
 * we wait for the one thing that has to be finished before the shutter - the
 * overlay's 0.25s opacity transition - observe that the run is still in its
 * countdown state, and shoot immediately. The ring is meant to be mid-drain.
 */
const captureCountdown = async (file) => {
    const ready = await evaluate(`(async () => {
        const overlay = document.getElementById('run-overlay');
        const ui = document.getElementById('run-ui');
        const deadline = performance.now() + 3000;
        while (performance.now() < deadline) {
            const opaque = Number(getComputedStyle(overlay).opacity) === 1;
            if (opaque && ui.classList.contains('run-countdown')) return true;
            await new Promise(r => setTimeout(r, 50));
        }
        return false;
    })()`);
    if (!ready) throw new Error('the countdown overlay never settled');
    await new Promise(r => setTimeout(r, 120));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    write(file, shot.data);
};

const SHOTS = [
    {
        name: 'the drill list, session setup open',
        file: 'main.png',
        size: PHONE,
        async run() {
            await evaluate(`(() => {
                scrollTo(0, 0);
                document.getElementById('theme-menu').classList.remove('open');
                // The setup is a native <details>; the grid and the stars are
                // what tell a reader what the app can do, so it is open.
                document.getElementById('session-setup').open = true;
                window.setRobotPosition(8);
                window.setLevel(1);
            })()`);
        }
    },
    {
        name: 'the drill editor',
        file: 'editor.png',
        size: EDITOR,
        async run() {
            await evaluate('window.openEditor("push(b)")');
        }
    },
    {
        name: 'the countdown',
        file: 'countdown.png',
        size: PHONE,
        capture: captureCountdown,
        async run() {
            // The countdown needs no robot: startSequence() runs the UI and the
            // packet only goes out when the user connects one.
            await evaluate('window.closeEditor(); window.startDrillSequence("push(b)")');
        }
    }
];

for (const shot of SHOTS) {
    console.log(shot.name);
    await freshLoad(shot.size.width, shot.size.height);
    await shot.run();
    if (shot.capture) await shot.capture(shot.file);
    else await capture(shot.name, shot.file);
    await evaluate('stopRun(); closeEditor()').catch(() => {});
}

ws.close();
console.log('\ndone. Remember: bump VERSION in sw.js when a precached file changes.');
