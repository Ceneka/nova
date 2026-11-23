/**
 * Favourite drills: the four you actually use, out of the thirty-odd you have.
 *
 * A favourite is a drill **key**, stored in `nova_favourites`, its own key next
 * to `nova_ai_drills` and for the same reason: `importCustomDrills()` rebuilds
 * `custom_data` from scratch, so anything kept inside a drill set is one CSV
 * import away from being deleted - including one the user just exported. A key
 * also means a favourite follows the drill when it is edited, and a drill that
 * was deleted simply stops resolving.
 *
 * Nothing here goes into the shared drill CSV: that file's column set is a
 * compatibility surface other apps read, and "I like this" is not a property of
 * a ball.
 *
 * Rules that bite:
 *
 *  - **storage is hostile input.** A hand-edited, truncated or non-array value
 *    reads as "no favourites", and no function here throws. A favourite is
 *    personalisation, and personalisation must never cost somebody their drill
 *    list.
 *  - **a key with no drill behind it is skipped when rendering, never removed
 *    on read.** The drill may come back (a restore, a re-import); the row is
 *    the only thing that should decide what it can draw.
 *  - **the key is never interpolated into a selector.** Drill keys are storage
 *    and a custom one can hold a quote or a bracket; see AGENTS.md, "Drill
 *    names are free text".
 */

import { t, drillDisplayName } from './i18n.js';
import { showToast } from './utils.js';
import { currentDrills, userCustomDrills } from './state.js';
import { getAiDrills } from './aiStore.js';

const KEY = 'nova_favourites';

/** A phone is not a library. Well above any real list, and bounded regardless. */
const MAX = 200;

const hasStorage = () => {
    try {
        return typeof localStorage !== 'undefined' && !!localStorage;
    } catch {
        return false;
    }
};

const hasDocument = () => typeof document !== 'undefined';

/** Whatever storage holds, as an array of unique non-empty keys. */
function read() {
    if (!hasStorage()) return [];
    let raw;
    try {
        raw = localStorage.getItem(KEY);
    } catch {
        return [];
    }
    if (!raw) return [];

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];

    const seen = new Set();
    for (const entry of parsed) {
        if (typeof entry !== 'string') continue;
        const key = entry.trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (seen.size >= MAX) break;
    }
    return [...seen];
}

function write(list) {
    if (!hasStorage()) return false;
    try {
        localStorage.setItem(KEY, JSON.stringify(list));
        return true;
    } catch {
        // Full or blocked. Losing a favourite is the smallest thing this app
        // can lose, so it is a no-op rather than a crash.
        return false;
    }
}

function announce() {
    if (!hasDocument()) return;
    document.dispatchEvent(new CustomEvent('favourites-updated', { detail: { keys: read() } }));
}

/** Every favourite key, in the order they were starred. */
export function getFavourites() {
    return read();
}

export function countFavourites() {
    return read().length;
}

export function isFavourite(key) {
    if (typeof key !== 'string') return false;
    const clean = key.trim();
    return !!clean && read().includes(clean);
}

/**
 * Star or unstar one drill. Returns the new state (true = it is a favourite
 * now), or null when there was no usable key - or the list is full.
 *
 * A full list is refused HERE rather than accepted and trimmed on the next
 * read: `read()` truncates at MAX in insertion order, so the newest favourite
 * was the one that disappeared on reload, after the toast had said it was
 * added.
 */
export function toggleFavourite(key) {
    const clean = typeof key === 'string' ? key.trim() : '';
    if (!clean) return null;

    const list = read();
    const at = list.indexOf(clean);
    if (at !== -1) list.splice(at, 1);
    else if (list.length >= MAX) return null;
    else list.push(clean);

    write(list);
    announce();
    return at === -1;
}

/** Whether one more favourite would be refused. */
export function isFavouritesFull() {
    return read().length >= MAX;
}

export function removeFavourite(key) {
    const clean = typeof key === 'string' ? key.trim() : '';
    if (!clean) return false;
    const list = read();
    const at = list.indexOf(clean);
    if (at === -1) return false;
    list.splice(at, 1);
    write(list);
    announce();
    return true;
}

/* ==========================================================================
   The DOM half: the star in the editor header.
   Guarded, because tests/favourites.test.mjs imports this module under bare
   Node, where there is no document - everything above is pure.
   ========================================================================== */

let openKey = null;
/** Whether the editor is open, so `drills-updated` knows the star is on screen. */
let editorOpen = false;

/**
 * Which drill the editor has open.
 *
 * The editor does not publish its key, and this module does not edit it: the
 * only thing it announces is `drill-editor-state` (open / steps / max). What it
 * does publish is the title, built from `drillDisplayName(key)` - or, for a
 * custom drill, the name the user typed. So the key is resolved from that title
 * through the same functions the editor used. A title two drills share resolves
 * to neither, and the star hides rather than starring a drill nobody asked
 * about.
 */
function editorKeyFromTitle() {
    if (!hasDocument()) return null;
    const title = (document.getElementById('editor-drill-name')?.textContent || '').trim();
    if (!title) return null;

    const byTitle = new Map();     // title -> Set(key)
    const add = (key, name) => {
        if (!key || !name) return;
        if (!byTitle.has(name)) byTitle.set(name, new Set());
        byTitle.get(name).add(key);
    };

    try {
        for (const key of Object.keys(currentDrills)) add(key, drillDisplayName(key));
        for (const cat of ['custom-a', 'custom-b', 'custom-c']) {
            for (const drill of userCustomDrills[cat] || []) add(drill.key, drill.name);
        }
        for (const drill of getAiDrills()) add(drill.key, drill.name);
    } catch {
        return null;
    }

    const keys = byTitle.get(title);
    return keys && keys.size === 1 ? [...keys][0] : null;
}

function paintEditorStar() {
    if (!hasDocument()) return;
    const btn = document.getElementById('btn-editor-favourite');
    if (!btn) return;

    if (openKey === null) openKey = editorKeyFromTitle();
    const on = !!openKey && isFavourite(openKey);

    btn.hidden = !openKey;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const glyph = document.getElementById('editor-fav-glyph');
    if (glyph) glyph.textContent = on ? '★' : '☆';

    // "Add to favourites" / "Remove from favourites": a star that only says
    // "favourite" tells a screen reader nothing about what a tap will do.
    const label = on ? t('favourites.remove') : t('favourites.add');
    btn.title = label;
    btn.setAttribute('aria-label', label);
}

if (hasDocument()) {
    document.addEventListener('drill-editor-state', (e) => {
        const open = !!(e.detail && e.detail.open);
        editorOpen = open;
        openKey = open ? editorKeyFromTitle() : null;
        if (!open) {
            const btn = document.getElementById('btn-editor-favourite');
            if (btn) btn.hidden = true;
            return;
        }
        paintEditorStar();
    });

    // A rename mints a NEW key, and a favourite is a key. Without this the star
    // went on pointing at the dead one: the renamed drill was missing from the
    // Favourites view while its editor showed a lit star, and tapping that star
    // wrote the ghost key back. The event exists because the editor cannot call
    // into this module (it is imported from main.js, and the editor already
    // reaches it through the DOM).
    document.addEventListener('drill-renamed', (e) => {
        const from = e.detail && e.detail.from;
        const to = e.detail && e.detail.to;
        if (!from || !to || from === to) return;
        if (isFavourite(from)) {
            removeFavourite(from);
            if (!isFavourite(to)) toggleFavourite(to);
        }
        if (editorOpen) { openKey = to; paintEditorStar(); }
    });

    // `drills-updated` fires after a save, a delete, a rename and an import.
    //  - `detail.removed` is a drill the user just deleted: its favourite is
    //    retired with it. It is a KEY, or an array of them - clearing the IA
    //    category deletes every AI drill in one event (ui.js).
    //  - otherwise the editor is open on a drill whose title or key may have
    //    moved, so re-resolve the star. A key with no drill behind it is
    //    deliberately NOT pruned on read: a restore or a re-import can bring
    //    the drill back, and a list that prunes itself cannot survive one.
    document.addEventListener('drills-updated', (e) => {
        const removed = e.detail && e.detail.removed;
        for (const key of Array.isArray(removed) ? removed : removed ? [removed] : []) {
            removeFavourite(key);
        }
        if (!editorOpen) return;
        openKey = editorKeyFromTitle();
        paintEditorStar();
    });

    // A language switch re-labels the button; a star toggled anywhere else
    // (there is nowhere else yet) repaints it.
    document.addEventListener('locale-changed', paintEditorStar);
    document.addEventListener('favourites-updated', paintEditorStar);

    window.toggleFavouriteForOpenDrill = () => {
        if (openKey === null) openKey = editorKeyFromTitle();
        if (!openKey) return null;
        const now = toggleFavourite(openKey);
        paintEditorStar();
        if (now !== null) showToast(now ? t('toast.favouriteAdded') : t('toast.favouriteRemoved'));
        else if (isFavouritesFull()) showToast(t('toast.favouritesFull', { max: MAX }));
        return now;
    };
}
