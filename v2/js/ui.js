import { 
    currentDrills, 
    userCustomDrills, 
    appStats, 
    drillOrder, 
    saveDrillOrder, 
    saveDrillsToStorage, 
    lastPlayedDrill,
    getSessionSummary,
    resolveDrillLevel,
    getDrillTap
} from './state.js';
import { bleState, connectDevice } from './bluetooth.js';
import { getSessions, getActiveSession } from './stats.js';
import { drillNameFor } from './statsUi.js';
import { makeBall } from './ball.js';
import { showToast, formatDuration, drillKeyName, trainingMinutes } from './utils.js'; 
import { openEditor } from './editor.js';
import { t, drillDisplayName } from './i18n.js';
import { getAiDrills, getAiDrill, deleteAiDrill, clearAiDrills, moveToCustom } from './aiStore.js';
import { getFavourites, isFavourite } from './favourites.js';
import { getRecentDrills } from './recent.js';
// The drill list is where a run starts, so this is where "connect, then start"
// lives. There is already a cycle between bluetooth.js and runner.js (bluetooth
// calls handleDone, runner calls sendPacket), and neither module touches the
// other's exports while it is being evaluated - the same holds here.
import { startDrillSequence, isRunOverlayOpen } from './runner.js';
import { attachRowDrag } from './rowDrag.js';

// --- NEW: Handle Create New Drill ---
window.handleCreateNewDrill = (category) => {
    // UPDATED LIMIT: 100
    if (userCustomDrills[category].length >= 100) {
        showToast(t('toast.categoryFull'));
        return;
    }

    const newName = prompt(t('prompt.newDrillName'));
    if (!newName) return;

    if (newName.length > 25) { 
        showToast(t('toast.nameTooLong25')); 
        return; 
    }

    const catChar = category.split('-')[1].toUpperCase();
    const newKey = `cust_${catChar}_${drillKeyName(newName)}_${Date.now()}`;

    userCustomDrills[category].push({ name: newName, key: newKey });

    currentDrills[newKey] = {
        // Speed/spin and the motor RPMs are derived together by makeBall. The
        // old hard-coded array claimed "speed 5, spin 2" while carrying the
        // RPMs of a different ball, so a fresh drill fired something other
        // than what the editor displayed.
        1: [[makeBall({ speed: 5, spin: 2, type: 'top', height: 50, drop: 0, bpm: 60, reps: 1 })]],
        2: [],
        3: [],
        random: false
    };

    localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));
    saveDrillsToStorage();

    renderDrillButtons();
    showToast(t('toast.created', { name: newName }));
    openEditor(newKey);
};

/**
 * Move a drill to another custom set, by dropping its row on that set's tab.
 *
 * The set letter is part of the key, so moving mints a new one - and everything
 * that holds the old key has to be told, exactly as a rename does.
 */
export function moveDrillToSet(key, targetCat) {
    if (!key || !userCustomDrills[targetCat]) return;

    let sourceCat = null;
    let drillObj = null;
    let drillIndex = -1;

    ['custom-a', 'custom-b', 'custom-c'].forEach(cat => {
        const idx = userCustomDrills[cat].findIndex(d => d.key === key);
        if (idx !== -1) {
            sourceCat = cat;
            drillIndex = idx;
            drillObj = userCustomDrills[cat][idx];
        }
    });

    if (!sourceCat) return; 
    if (sourceCat === targetCat) return; 
    
    // UPDATED LIMIT: 100
    if (userCustomDrills[targetCat].length >= 100) {
        showToast(t('toast.bankFull', { bank: targetCat.split('-')[1].toUpperCase() }));
        return;
    }

    const targetChar = targetCat.split('-')[1].toUpperCase();
    let newKey = key.replace(/^cust_[ABC]_/i, `cust_${targetChar}_`);
    
    if (currentDrills[newKey]) {
        newKey = `${newKey}_${Date.now()}`;
    }

    currentDrills[newKey] = JSON.parse(JSON.stringify(currentDrills[key]));
    
    userCustomDrills[targetCat].push({
        name: drillObj.name,
        key: newKey
    });

    userCustomDrills[sourceCat].splice(drillIndex, 1);
    delete currentDrills[key];

    localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));
    saveDrillsToStorage();
    document.dispatchEvent(new CustomEvent('drill-renamed', { detail: { from: key, to: newKey } }));

    renderDrillButtons(); 
    showToast(t('toast.movedTo', { bank: targetChar }));
    
    const targetBtn = document.querySelector(`.tab-btn[data-tab="${targetCat}"]`);
    if(targetBtn) switchTab(targetCat, targetBtn);
}

// --- EXISTING UI LOGIC ---

export function renderDrillButtons() {
    ['basic', 'combined', 'complex'].forEach(cat => {
        const container = document.getElementById(`view-${cat}`);
        if (!container) return;
        container.innerHTML = '';
        
        if (drillOrder[cat]) {
            drillOrder[cat].forEach(key => {
                if (!currentDrills[key]) return; 
                createButton(container, key, drillDisplayName(key), true, cat);
            });
        }
    });

    ['custom-a', 'custom-b', 'custom-c'].forEach(cat => {
        const container = document.getElementById(`view-${cat}`);
        if (!container) return;
        container.innerHTML = '';
        
        userCustomDrills[cat].forEach(item => {
            createButton(container, item.key, item.name, true, cat);
        });

        // An empty set used to be a lone "+" in the middle of nothing, which
        // says "something is missing" without saying what to do about it. The
        // IA tab has had a sentence from the start; this is the same one.
        if (!userCustomDrills[cat].length) {
            const empty = document.createElement('div');
            empty.className = 'ia-empty';
            empty.textContent = t('custom.emptySet');
            container.appendChild(empty);
        }

        const addWrapper = document.createElement('div');
        addWrapper.style.cssText = "width:100%; display:flex; justify-content:center; margin:15px 0 10px 0;";

        const addBtn = document.createElement('button');
        // Sizing lives in .btn-drill-add rather than an inline cssText, so the
        // button's colours keep following the active theme. An inline
        // border-color here used to pin it to whatever the palette was on the
        // day this was written.
        addBtn.className = 'btn-swap btn-drill-add';
        addBtn.title = t('a11y.createNewDrill');
        // The title is a tooltip, not a name: icon-only buttons everywhere else
        // in this app carry an aria-label, and this one is the only way into a
        // custom set.
        addBtn.setAttribute('aria-label', t('a11y.createNewDrill'));
        
        addBtn.innerHTML = `
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
        `;
        
        addBtn.onclick = () => window.handleCreateNewDrill(cat);
        
        addWrapper.appendChild(addBtn);
        container.appendChild(addWrapper);
    });

    renderIaList();
    if (specialView) renderSpecialList(specialView);

    updateLastPlayedHighlight();
    // Rows are rebuilt from the model, so they are born without the offline
    // state: on the first paint every play disc looked ready while the status
    // row above said Disconnected, and the truth arrived as a toast after a
    // tap. Re-applied here so a tab switch inherits it too.
    updateDrillButtonStates();
}

/**
 * The IA tab.
 *
 * Not a custom set, and that is the whole reason it exists separately:
 * `importCustomDrills()` rebuilds `custom_data` from scratch, so AI drills
 * living inside a custom set would be silently deleted by importing any CSV -
 * including one the user exported themselves. They are in `nova_ai_drills`
 * instead, and they are not in the shared drill CSV until one is moved into
 * Custom A/B/C, at which point it is an ordinary drill.
 *
 * Rows carry an IA chip and a source glyph, and three one-tap move buttons. A
 * drill that is not in the shared CSV is exactly the thing a user needs to be
 * able to notice, so the row says so rather than looking like any other.
 */
function renderIaList() {
    const container = document.getElementById('view-ia');
    if (!container) return;
    container.innerHTML = '';

    const drills = getAiDrills();
    if (!drills.length) {
        const empty = document.createElement('div');
        empty.className = 'ia-empty';
        // The text alone was a dead end: the only route to the assistant panel
        // is an unlabeled microphone in the header, which is a thing you have
        // to already know about.
        const text = document.createElement('div');
        text.className = 'ia-empty-text';
        text.textContent = t('ia.emptyList');
        empty.appendChild(text);
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'ia-empty-open';
        open.textContent = t('ia.openAssistant');
        open.onclick = () => window.openAiView();
        empty.appendChild(open);
        container.appendChild(empty);
        return;
    }

    for (const drill of drills) container.appendChild(iaRow(drill));

    const clear = document.createElement('button');
    // Its own class, not `.btn-swap .btn-drill-add`: those are a 30/40px
    // CIRCLE, so a sentence inside one spilled across three lines over a
    // circular arc. This is a text button and looks like one.
    clear.className = 'ia-clear';
    clear.textContent = t('ai.clearCategory');
    clear.onclick = () => window.clearIaCategory();
    container.appendChild(clear);
}

/** A glyph for where the drill came from. Decorative: the chip carries the meaning. */
const SOURCE_GLYPH = { voice: '\u{1F399}', text: '\u{2328}', model: '\u2726' };

function iaRow(drill) {
    const wrap = document.createElement('div');
    wrap.className = 'ia-row';

    const row = document.createElement('div');
    row.className = 'btn-drill';
    // The key is minted from the clock, so interpolating it into this
    // attribute is safe - see aiStore.newAiDrillKey().
    row.dataset.key = drill.key;

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'drill-play';
    play.innerHTML = ICON_PLAY;
    play.title = t('a11y.playDrill');
    play.setAttribute('aria-label', `${t('a11y.playDrill')}: ${drill.name}`);
    play.onclick = (e) => {
        e.stopPropagation();
        // The same control every other row has: connected it plays, and with
        // no robot it spends the tap bringing the link up and remembers the
        // drill - the IA tab used to answer with "not connected" instead.
        handleDrillClick(drill.key, row);
    };

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'drill-main';

    const text = document.createElement('span');
    text.className = 'drill-text';

    const label = document.createElement('span');
    label.className = 'drill-name';
    // A model-authored name: textContent, never innerHTML.
    label.textContent = drill.name;
    text.appendChild(label);

    const meta = document.createElement('span');
    meta.className = 'drill-meta';
    meta.textContent = t('ia.meta');
    text.appendChild(meta);
    main.appendChild(text);

    const chip = document.createElement('div');
    chip.className = 'mark-ai';
    chip.textContent = 'IA';
    main.appendChild(chip);

    const glyph = document.createElement('div');
    glyph.className = 'mark-source';
    glyph.textContent = SOURCE_GLYPH[drill.source] || SOURCE_GLYPH.text;
    glyph.title = t(`ia.source.${drill.source}`);
    main.appendChild(glyph);

    // The body does what it does on every other row, see wireRowBody(). Editing
    // goes through `openDrill()`, NOT `openEditor()`: the editor is driven by
    // currentDrills and an AI drill lives in nova_ai_drills, so opening it
    // directly showed one default ball - the same "empty drill" the scratch
    // copy in openDrill() exists to prevent. Favourites already went through
    // openDrill() and always showed the real steps.
    row.appendChild(play);
    row.appendChild(main);
    wireRowBody(row, main, drill.key, drill.name);
    wrap.appendChild(row);

    const actions = document.createElement('div');
    actions.className = 'ia-row-actions';
    // A visible noun for the three letters. "Mover a" plus a bare A/B/C left a
    // user unable to tell these were the destination banks; the tabs call them
    // "Personal A/B/C" and so do the titles below.
    const moveLabel = document.createElement('span');
    moveLabel.className = 'ia-move-label';
    moveLabel.textContent = t('ia.moveLabel');
    actions.appendChild(moveLabel);
    for (const bank of ['A', 'B', 'C']) {
        const move = document.createElement('button');
        move.className = 'ia-move';
        move.textContent = bank;
        move.title = t('ia.moveTo', { bank });
        move.setAttribute('aria-label', t('ia.moveTo', { bank }));
        move.onclick = () => window.moveAiDrill(drill.key, `custom-${bank.toLowerCase()}`);
        actions.appendChild(move);
    }

    const del = document.createElement('button');
    del.className = 'ia-move danger';
    del.textContent = '\u2715';
    del.title = t('action.delete');
    del.setAttribute('aria-label', t('action.delete'));
    del.onclick = () => window.deleteAiDrillRow(drill.key);
    actions.appendChild(del);

    wrap.appendChild(actions);
    return wrap;
}

/**
 * Move an AI drill into one of the user's own sets. This is how it becomes
 * permanently theirs: an ordinary custom drill, in `custom_drills`, and
 * therefore in the CSV export.
 */
export function moveAiDrillTo(key, category) {
    const deps = {
        currentDrills,
        userCustomDrills,
        setCustomData: () => localStorage.setItem('custom_data', JSON.stringify(userCustomDrills)),
        saveDrillsToStorage
    };
    const newKey = moveToCustom(key, category, deps);
    if (!newKey) {
        showToast(t('toast.bankFull', { bank: category.split('-')[1].toUpperCase() }));
        return null;
    }
    showToast(t('toast.aiMoved', { bank: category.split('-')[1].toUpperCase() }));
    // Same drill, new key: without this a starred AI drill lost its star the
    // moment it was moved into a custom set.
    document.dispatchEvent(new CustomEvent('drill-renamed', { detail: { from: key, to: newKey } }));
    renderDrillButtons();
    document.dispatchEvent(new CustomEvent('drills-updated'));
    return newKey;
}

export function deleteAiDrillRow(key) {
    if (!deleteAiDrill(key)) return false;
    renderIaList();
    // The IA tab is not the only list an AI drill can be in: a favourite row
    // lives in the cross-category view and `favourites.js` retires a favourite
    // on an explicit delete. Without this event a deleted AI drill left a ghost
    // star behind - the one explicit delete in the app that did.
    document.dispatchEvent(new CustomEvent('drills-updated', { detail: { removed: key } }));
    return true;
}

export function clearIaCategory() {
    if (!getAiDrills().length) return false;
    if (!confirm(t('ai.confirmClearCategory'))) return false;
    const removed = getAiDrills().map(drill => drill.key);
    clearAiDrills();
    showToast(t('toast.aiCleared'));
    renderIaList();
    // One event, an array of keys: this is a delete of all of them, and the
    // listeners (favourites.js, main.js) treat `removed` as "these are gone".
    document.dispatchEvent(new CustomEvent('drills-updated', { detail: { removed } }));
    return true;
}

/**
 * The last-played mark, in words rather than a 6px dot.
 *
 * The dot it replaces was painted by a `::after` on `right: 12px` - which is
 * where the pencil sits on a 430px phone, so the only marker of "the drill you
 * just played" rendered as a green blob on top of the edit glyph. A chip in the
 * meta line survives two metres and colour blindness, which the dot did not.
 */
export function updateLastPlayedHighlight() {
    document.querySelectorAll('.btn-drill').forEach(b => {
        b.classList.remove('last-played');
        b.querySelector('.drill-chip-last')?.remove();
    });

    if (!lastPlayedDrill) return;
    // EVERY row with that key, not the first one in document order: the
    // favourites view is a copy of rows whose tab view still exists underneath,
    // so a favourite drill has two `.btn-drill` rows and the first is the hidden
    // one. Only ever one of them can be visible, so marking both costs nothing
    // and needs no visibility test - and the visible one is the one that has to
    // say "you just played this".
    //
    // Matched by walking the rows, never by interpolating the key into a
    // selector: a custom drill key is storage and can hold a quote or a
    // bracket - see AGENTS.md, "Drill names are free text".
    for (const btn of document.querySelectorAll('.btn-drill')) {
        if (btn.dataset.key !== lastPlayedDrill) continue;
        btn.classList.add('last-played');
        const meta = btn.querySelector('.drill-meta');
        if (meta) meta.prepend(chip('drill-chip-last', t('label.lastPlayed')));
    }
}

/** One small label in a row's meta line. DOM text only, never a template. */
function chip(className, text) {
    const el = document.createElement('span');
    el.className = `drill-chip ${className}`;
    el.textContent = text;
    return el;
}

function favouriteChip() {
    const el = chip('drill-chip-fav', '★');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', t('favourites.title'));
    return el;
}

/* Stroke icons, explicitly painted. The icon-paint check in the integration
   suite exists because an <svg> with no fill/stroke paints solid black. */
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"></path></svg>';
const ICON_GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true">'
    + '<circle cx="9" cy="7" r="1.4"></circle><circle cx="15" cy="7" r="1.4"></circle>'
    + '<circle cx="9" cy="12" r="1.4"></circle><circle cx="15" cy="12" r="1.4"></circle>'
    + '<circle cx="9" cy="17" r="1.4"></circle><circle cx="15" cy="17" r="1.4"></circle></svg>';

/** The line under a drill's name: how much is in it, and a hint that it edits. */
function drillMeta(key) {
    // An AI drill lives in `nova_ai_drills`, not in currentDrills, until it is
    // moved into a custom set - so its step count comes from that store.
    const ai = currentDrills[key] ? null : getAiDrill(key);
    const steps = ai
        ? (Array.isArray(ai.steps) ? ai.steps.length : 0)
        // The same resolution the runner uses: a custom drill has only level 1,
        // so it stays readable when the star control is on 2 or 3.
        : (resolveDrillLevel(key).steps?.length || 0);
    return steps ? t('unit.countBalls', { n: steps }) : t('drill.noBalls');
}

/** What a drill is called, whichever of the three stores owns it. */
function drillLabel(key) {
    for (const cat of ['custom-a', 'custom-b', 'custom-c']) {
        const hit = (userCustomDrills[cat] || []).find(d => d.key === key);
        if (hit) return hit.name;
    }
    const ai = getAiDrill(key);
    if (ai) return ai.name;
    return drillDisplayName(key);
}

/** True when a favourite key still points at a drill this app can draw. */
function drillExists(key) {
    return !!currentDrills[key] || !!getAiDrill(key);
}

/**
 * Every row for a key, if any is on screen. Never builds a selector from it.
 *
 * Plural on purpose: the favourites view does not empty the tab views, so a
 * favourite drill has TWO rows with the same key and the first in document order
 * is the hidden one. A helper that returned the first marked the invisible row,
 * and the visible one was the only row in the app that never showed it ran.
 */
function rowsForKey(key) {
    return [...document.querySelectorAll('.btn-drill')].filter(b => b.dataset.key === key);
}

/**
 * Open one drill in the editor, from anywhere in the list.
 *
 * The editor is driven entirely by `currentDrills`, and an AI drill lives in
 * `nova_ai_drills`. Opening it therefore borrows a scratch copy under its own
 * key - exactly what the assistant's panel does - and `closeEditor()` deletes
 * it again, so nothing is left in `custom_drills` that no list points at.
 */
function openDrill(key) {
    if (currentDrills[key]) {
        openEditor(key);
        return;
    }
    const ai = getAiDrill(key);
    if (!ai) return;
    currentDrills[key] = { 1: ai.steps, 2: [], 3: [], random: false };
    openEditor(key);
}

const ICON_PENCIL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18 10l-4-4L4 16v4z"></path>'
    + '<path d="M13.5 6.5l4 4"></path></svg>';

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 10;

/**
 * What a tap on the body of a row does: `getDrillTap()`, a setting.
 *
 *   'play' (default)  the body starts it, like the disc: mid-session, a tap
 *                     that misses the disc must not open the editor
 *   'edit'            the body opens the editor, only the disc starts it
 *
 * In 'play' the pencil is a real button beside the body, and a press and hold
 * is a shortcut to the same place. Never the only way in: an invisible long
 * press is what made people think drills could not be edited.
 *
 * Call it once `main` is in the row: the pencil goes right after it.
 */
function wireRowBody(row, main, key, label) {
    if (getDrillTap() !== 'play') {
        main.title = t('a11y.editDrill');
        main.setAttribute('aria-label', `${t('a11y.editDrill')}: ${label}`);
        main.onclick = () => openDrill(key);
        return;
    }

    // No title here: Android shows it as a tooltip on a long press.
    main.setAttribute('aria-label', `${t('a11y.playDrill')}: ${label}`);

    let timer = 0;
    let held = false;
    let x = 0;
    let y = 0;
    const cancel = () => clearTimeout(timer);

    main.addEventListener('pointerdown', (e) => {
        cancel();
        held = false;
        if (!e.isPrimary || e.button !== 0) return;
        x = e.clientX;
        y = e.clientY;
        timer = setTimeout(() => {
            // Redrawn mid-press: the release never reached this node.
            if (!row.isConnected) return;
            held = true;
            openDrill(key);
        }, LONG_PRESS_MS);
    });
    main.addEventListener('pointermove', (e) => {
        if (Math.hypot(e.clientX - x, e.clientY - y) > LONG_PRESS_SLOP) cancel();
    });
    // `pointercancel` is what a scroll sends.
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) main.addEventListener(type, cancel);
    main.addEventListener('contextmenu', (e) => e.preventDefault());

    main.onclick = (e) => {
        // The click that ends a hold must not start the robot behind the editor
        // it just opened. A keyboard click (detail 0) never follows a hold.
        if (held && e.detail) { held = false; return; }
        handleDrillClick(key, row);
    };

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'drill-edit';
    edit.innerHTML = ICON_PENCIL;
    edit.title = t('a11y.editDrill');
    edit.setAttribute('aria-label', `${t('a11y.editDrill')}: ${label}`);
    edit.onclick = () => openDrill(key);
    main.after(edit);
}

/**
 * One row in the drill list: play, name, edit, reorder.
 *
 *   [▶]           starts the drill   (the only action that needs a robot)
 *   name / count  starts it too, or edits it (a setting - see wireRowBody())
 *   pencil        edits it
 *   grip          reorders it, or moves it to the set whose tab it is dropped on
 */
function createButton(container, key, label, allowSort, category) {
    const row = document.createElement('div');
    row.className = 'btn-drill';
    row.dataset.key = key;

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'drill-play';
    play.innerHTML = ICON_PLAY;
    play.title = t('a11y.playDrill');
    play.setAttribute('aria-label', `${t('a11y.playDrill')}: ${label}`);
    play.onclick = (e) => {
        e.stopPropagation();
        handleDrillClick(key, row);
    };

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'drill-main';

    const text = document.createElement('span');
    text.className = 'drill-text';

    const name = document.createElement('span');
    name.className = 'drill-name';
    name.textContent = label;
    text.appendChild(name);

    const meta = document.createElement('span');
    meta.className = 'drill-meta';
    meta.appendChild(chip('drill-chip-count', drillMeta(key)));
    // The only other clue a row is a favourite is the star that put it here.
    if (isFavourite(key)) meta.appendChild(favouriteChip());
    text.appendChild(meta);
    main.appendChild(text);

    if (currentDrills[key] && currentDrills[key].random) {
        const rMark = document.createElement('span');
        rMark.className = 'mark-random';
        rMark.textContent = 'R';
        rMark.title = t('drill.word.random');
        main.appendChild(rMark);
    }

    if (getDrillTap() !== 'play') {
        const mark = document.createElement('span');
        mark.className = 'drill-edit-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML = ICON_PENCIL;
        main.appendChild(mark);
    }

    row.appendChild(play);
    row.appendChild(main);
    wireRowBody(row, main, key, label);

    if (allowSort) {
        const grip = document.createElement('button');
        grip.type = 'button';
        grip.className = 'drill-grab-handle';
        grip.innerHTML = ICON_GRIP;
        grip.title = t('a11y.dragToReorder');
        grip.setAttribute('aria-label', `${t('a11y.dragToReorder')}: ${label}`);

        const isCustom = category.startsWith('custom-');
        attachRowDrag(grip, row, {
            rowSelector: '.btn-drill',
            // Only a custom drill can change set, and only into another one.
            findTarget: (x, y) => {
                if (!isCustom) return null;
                const tab = document.elementFromPoint(x, y)?.closest('.tab-btn[data-tab^="custom-"]');
                return tab && tab.dataset.tab !== category ? tab : null;
            },
            onReorder: () => handleReorder(container, category),
            onTarget: (tab) => {
                moveDrillToSet(key, tab.dataset.tab);
                // Refused (a full set): the row is still wherever it was dragged.
                renderDrillButtons();
            },
            onCancel: renderDrillButtons
        });
        row.appendChild(grip);
    }

    container.appendChild(row);
}

function handleReorder(container, category) {
    const buttons = Array.from(container.querySelectorAll('.btn-drill'));
    const newKeys = buttons.map(b => b.dataset.key);
    
    if (['basic', 'combined', 'complex'].includes(category)) {
        if(newKeys.length === drillOrder[category].length) {
            drillOrder[category] = newKeys;
            saveDrillOrder();
        }
    } else {
        if(newKeys.length === userCustomDrills[category].length) {
            const oldList = userCustomDrills[category];
            const newList = [];
            newKeys.forEach(k => {
                const item = oldList.find(d => d.key === k);
                if(item) newList.push(item);
            });
            userCustomDrills[category] = newList;
            localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));
        }
    }
}

/* ==========================================================================
   Play, and the one tap that connects first
   ==========================================================================
   Tapping ▶ with no robot used to be a dead end: a toast saying "device not
   connected", then Connect, then the system picker, then ▶ again - three taps
   and a dialog for the first ball of every session. The play disc is a user
   gesture, which is exactly what connectDevice() needs, so the tap is spent
   bringing the link up and the drill it named starts the moment the handshake
   finishes.

   The pending drill is deliberately forgettable: replaced by another play tap,
   dropped on a failed or cancelled connection, dropped on a disconnect, and
   dropped after two minutes. A drill that starts by itself ten minutes after
   the tap is a robot that fires a ball at somebody who left the table. */

let pendingDrill = null;      // { key } waiting on the connection
let pendingTimer = null;
let PENDING_MS = 120000;

/** Test seam, in the spirit of setConnectTimeouts(): the wait is two minutes. */
export function setPendingStartTimeout(ms) {
    if (Number(ms) > 0) PENDING_MS = Number(ms);
}

/** The drill waiting for a connection, or null. Used by the suite. */
export function getPendingDrill() {
    return pendingDrill ? pendingDrill.key : null;
}

export function cancelPendingDrill(reason = '') {
    const had = pendingDrill;
    pendingDrill = null;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = null;
    if (had) {
        // The row went into its "this one is starting" state on the tap, so it
        // has to come back out of it if the connection never got there.
        document.querySelectorAll('.btn-drill.running').forEach(b => b.classList.remove('running'));
    }
    if (had && reason === 'timeout') showToast(t('toast.pendingExpired'));
    return !!had;
}

/**
 * Start one drill, whether it lives in `currentDrills` or in the AI store.
 * Returns true when a run actually began.
 */
function startDrill(key) {
    const rows = rowsForKey(key);
    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
    rows.forEach(row => row.classList.add('running'));

    let started = false;
    try {
        if (currentDrills[key]) started = startDrillSequence(key);
        else if (typeof window.playAiDrill === 'function') started = !!window.playAiDrill(key);
    } catch (e) {
        console.error('Could not start drill', e);
    }

    if (!started) rows.forEach(row => row.classList.remove('running'));
    updateLastPlayedHighlight();
    return started;
}

/**
 * The play disc. Connected: play. Not connected: connect, then play.
 *
 * Kept out of main.js because this is the drill list's one control, and because
 * a pure `window.*` handler cannot be exercised by the suite without booting the
 * whole app.
 */
export function handleDrillClick(key, btn) {
    if (!key) return false;

    if (bleState.isConnected) {
        // A tap on a second row while one is waiting cancels the wait: the
        // tap means "this one", and the robot is already on its way up.
        cancelPendingDrill();
        return startDrill(key);
    }

    // Web Bluetooth is the only transport the robot speaks, and it is absent on
    // every iOS browser. Say so, rather than putting a modal spinner on a
    // connect that can never happen.
    const bluetooth = typeof navigator !== 'undefined' ? navigator.bluetooth : null;
    if (!bluetooth || typeof bluetooth.requestDevice !== 'function') {
        showToast(t('ble.unsupported'));
        return false;
    }

    // A second tap replaces the pending drill instead of queueing it.
    pendingDrill = { key };
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => cancelPendingDrill('timeout'), PENDING_MS);
    showToast(t('toast.connectAndPlay'));

    // connectDevice() is idempotent while an attempt is in flight, so a tap
    // that arrives during the picker only re-points the wait.
    connectDevice();
    if (btn && btn.classList) btn.classList.add('running');
    return true;
}

// The connection is the queue. Nothing here runs unless a play tap is waiting.
document.addEventListener('connection-changed', () => {
    if (!pendingDrill) return;

    if (bleState.phase === 'error' || (bleState.phase === 'disconnected' && !bleState.isConnecting)) {
        // The toast that explains why is already on screen (or the user closed
        // the picker, which needs no explanation at all).
        cancelPendingDrill();
        return;
    }

    if (bleState.isConnected) {
        const key = pendingDrill.key;
        cancelPendingDrill();
        startDrill(key);
    }
});

export function updateDrillButtonStates() {
    // The rows stay readable when there is no robot - only the play control is
    // muted. Dimming the whole row also dimmed the name, which is the one thing
    // you are still allowed to read and edit without a connection.
    document.querySelectorAll('.btn-drill').forEach(b => {
        b.classList.toggle('is-offline', !bleState.isConnected);
    });

    const btnConnect = document.getElementById('btn-connect');
    const statusText = document.getElementById('status-text');
    const card = document.getElementById('session-card');

    if (card) {
        card.classList.toggle('is-connected', bleState.isConnected);
        card.classList.toggle('is-busy', bleState.isConnecting);
        card.classList.toggle('is-error',
            !bleState.isConnected && !bleState.isConnecting && bleState.phase === 'error');
    }

    if (btnConnect && statusText) {
        btnConnect.classList.toggle('connecting', bleState.isConnecting);
        btnConnect.disabled = bleState.isConnecting;

        if (bleState.isConnected) {
            setText(btnConnect, t('action.disconnect'));
            btnConnect.classList.add('connected');
            setText(statusText, t('status.connected'));
        } else if (bleState.isConnecting) {
            // Previously the button did not change at all during the whole
            // attempt, so a connection that hung looked like no-op.
            setText(btnConnect, t('status.connecting'));
            btnConnect.classList.remove('connected');
            setText(statusText, bleState.statusText || t('status.connecting'));
        } else if (bleState.phase === 'error') {
            setText(btnConnect, t('action.retry'));
            btnConnect.classList.remove('connected');
            setText(statusText, bleState.statusText || t('status.failed'));
        } else {
            setText(btnConnect, t('action.connect'));
            btnConnect.classList.remove('connected');
            setText(statusText, t('status.disconnected'));
        }
    }
}

/**
 * Write text only when it differs.
 *
 * `#status-text` is a live region now, and the drill list re-renders on every
 * star, tab switch and language change. Assigning the same string still
 * replaces the text node, which is a live region re-announcing "Disconnected"
 * at somebody who did not ask.
 */
function setText(el, value) {
    const next = String(value);
    if (el.textContent !== next) el.textContent = next;
}

export function updateStatsUI() {
    const el = document.getElementById('stats-display');
    if(el) el.textContent = t('footer.totals', { balls: appStats.balls, drills: appStats.drills });
}

export function toggleMenu() {
    const m = document.getElementById('theme-menu');
    if(m) m.classList.toggle('open');
    syncMenuButton();
}

/**
 * `aria-expanded` on the hamburger.
 *
 * The class is the model, and it is moved from four places: this module, the
 * outside-click handler in main.js, and both CSV paths in state.js. A mutation
 * observer keeps the attribute honest instead of four call sites having to
 * remember that the menu exists.
 */
function syncMenuButton() {
    const menu = document.getElementById('theme-menu');
    const btn = document.querySelector('.menu-btn');
    if (menu && btn) {
        btn.setAttribute('aria-expanded', menu.classList.contains('open') ? 'true' : 'false');
    }
}

if (typeof document !== 'undefined') {
    const menu = document.getElementById('theme-menu');
    if (menu) new MutationObserver(syncMenuButton).observe(menu, { attributes: true, attributeFilter: ['class'] });
}

export function setTheme(themeName, { closeMenu = true } = {}) {
    document.documentElement.setAttribute('data-theme', themeName);
    localStorage.setItem('nova_theme_pref', themeName);
    // Settings picks a theme without dismissing itself, so the caller decides.
    if (closeMenu) toggleMenu();
}

const TAB_VIEWS = ['basic', 'combined', 'complex', 'custom-a', 'custom-b', 'custom-c', 'ia'];
let currentTab = 'basic';
/** null, 'favourites' or 'recent': the cross-category list on screen instead of a tab. */
let specialView = null;

/**
 * Show one category and select its tab.
 *
 * The second argument is whatever index.html passed as `this` - it is kept so
 * the inline handlers and the drag-and-drop call sites do not have to change;
 * the tab is found by its `data-tab` instead, because the selection is now also
 * driven by the arrow keys and by the favourites/recent filter turning off.
 */
export function switchTab(catName, btn) {
    currentTab = catName;
    specialView = null;
    showTab(catName);
    syncSpecialViewUi();

    // The star control now applies to every category: factory drills pick one
    // of their three hand-tuned levels, while custom and AI drills use the
    // same number as the difficulty modifier applied at playback (see
    // resolveDrillLevel in state.js). Hiding it for the custom tabs is what
    // left those drills with no difficulty control at all.
}

function showTab(catName) {
    TAB_VIEWS.forEach(c => {
        const el = document.getElementById('view-' + c);
        if (el) el.classList.add('hidden');
    });
    for (const spec of Object.values(SPECIAL_VIEWS)) {
        document.getElementById(spec.container)?.classList.add('hidden');
    }

    const target = document.getElementById('view-' + catName);
    if (target) target.classList.remove('hidden');

    const tabs = [...document.querySelectorAll('.tab-btn')];
    for (const tab of tabs) {
        const on = tab.dataset.tab === catName;
        tab.classList.toggle('active', on);
        // A selected tab that does not say so is a tab strip only a sighted
        // user can read. Roving tabindex for the same reason: one stop, and the
        // arrow keys move within the strip (handled below).
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.tabIndex = on ? 0 : -1;
    }
}

/* Arrow keys inside the tab strip, which is what role="tab" promises. */
document.addEventListener('keydown', (e) => {
    const tab = e.target;
    if (!tab || !tab.classList || !tab.classList.contains('tab-btn')) return;
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;

    const tabs = [...document.querySelectorAll('.tab-btn')];
    const at = tabs.indexOf(tab);
    if (at === -1) return;

    let next = at;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = at + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = at - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;

    e.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length];
    if (!target) return;
    target.focus();
    switchTab(target.dataset.tab, target);
});

/* --- favourites and recent: cross-category views, not eighth tabs ----------
   The 3+4 tab strip is a deliberate layout (see AGENTS.md); an eighth cell
   would leave a hole and cost a row. So the two filters live in the "Drill
   Selection" label row instead - ★ for favourites, a clock for recently
   played - and the label itself says what you are looking at.

   They are mutually exclusive: turning one on turns the other off, and picking
   a tab leaves either one. The label is the one node whose text depends on
   state, so it is handled carefully: `data-i18n` stays on it while the list is
   unfiltered (applyI18n() then owns it, including the first paint in Spanish),
   and it is taken off while a filtered view is showing - otherwise the next
   language switch would put "Drill Selection" back over a filtered list. */

const SPECIAL_VIEWS = {
    favourites: {
        container: 'view-favourites',
        emptyKey: 'favourites.empty',
        titleKey: 'favourites.title',
        keys: () => getFavourites()
    },
    recent: {
        container: 'view-recent',
        emptyKey: 'recent.empty',
        titleKey: 'recent.title',
        keys: () => getRecentDrills()
    }
};

export function isFavouritesView() {
    return specialView === 'favourites';
}

export function isRecentView() {
    return specialView === 'recent';
}

function setSpecialView(view) {
    specialView = SPECIAL_VIEWS[view] ? view : null;
    if (specialView) renderDrillButtons();
    else showTab(currentTab);
    syncSpecialViewUi();
}

export function setFavouritesView(on) {
    setSpecialView(on ? 'favourites' : null);
    return isFavouritesView();
}

export function toggleFavouritesView() {
    return setFavouritesView(!isFavouritesView());
}

export function setRecentView(on) {
    setSpecialView(on ? 'recent' : null);
    return isRecentView();
}

export function toggleRecentView() {
    return setRecentView(!isRecentView());
}

function syncSpecialViewUi() {
    const label = document.getElementById('label-drill-selection');
    if (label) {
        if (specialView) {
            label.removeAttribute('data-i18n');
            label.textContent = t(SPECIAL_VIEWS[specialView].titleKey);
        } else {
            label.setAttribute('data-i18n', 'label.drillSelection');
            label.textContent = t('label.drillSelection');
        }
    }

    const favBtn = document.getElementById('btn-favourites');
    if (favBtn) {
        const on = specialView === 'favourites';
        favBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        favBtn.textContent = on ? '★' : '☆';
        favBtn.title = t('favourites.title');
        favBtn.setAttribute('aria-label', t('favourites.title'));
    }

    const recentBtn = document.getElementById('btn-recent');
    if (recentBtn) {
        const on = specialView === 'recent';
        recentBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        recentBtn.title = t('recent.title');
        recentBtn.setAttribute('aria-label', t('recent.title'));
    }
}

/**
 * Draw one cross-category list from its keys, in its own order.
 *
 * A key that no longer resolves - the drill was deleted, or a backup brought
 * the list in without the drills - is skipped silently rather than removed:
 * the drill can come back, and a list that deletes its own entries on read is
 * a list that cannot survive a restore.
 */
function renderSpecialList(view) {
    const spec = SPECIAL_VIEWS[view];
    if (!spec) return;
    const container = document.getElementById(spec.container);
    if (!container) return;

    container.innerHTML = '';
    TAB_VIEWS.forEach(c => {
        const el = document.getElementById('view-' + c);
        if (el) el.classList.add('hidden');
    });
    for (const [name, other] of Object.entries(SPECIAL_VIEWS)) {
        const el = document.getElementById(other.container);
        if (el) el.classList.toggle('hidden', name !== view);
    }
    container.classList.remove('hidden');

    // No tab is the current one while the list is filtered, and saying otherwise
    // would leave a tab claiming a list that is not on screen.
    for (const tab of document.querySelectorAll('.tab-btn')) {
        tab.classList.remove('active');
        tab.setAttribute('aria-selected', 'false');
        tab.tabIndex = -1;
    }

    const keys = spec.keys().filter(drillExists);
    if (!keys.length) {
        const empty = document.createElement('div');
        empty.className = 'ia-empty';
        empty.textContent = t(spec.emptyKey);
        container.appendChild(empty);
        return;
    }

    // The same rows favourites renders: play disc, name/ball count, pencil and
    // no reorder grip (a filtered list is not a stored order).
    for (const key of keys) createButton(container, key, drillLabel(key), false, null);
}

/** Every starred drill, in the order they were starred, wherever it lives. */
export function renderFavouritesList() {
    renderSpecialList('favourites');
}

/** Recently played drills, newest first. */
export function renderRecentList() {
    renderSpecialList('recent');
}

document.addEventListener('favourites-updated', () => {
    renderDrillButtons();
    syncSpecialViewUi();
});

// A run that really starts records itself in recent.js. Do not reorder a
// visible list underneath the run overlay: refresh it when the run closes.
let recentRefreshPending = false;
document.addEventListener('recent-updated', () => {
    if (isRunOverlayOpen()) {
        recentRefreshPending = true;
        return;
    }
    renderDrillButtons();
    syncSpecialViewUi();
});

document.addEventListener('run-state-changed', (e) => {
    if (!recentRefreshPending) return;
    if (!e.detail || e.detail.state !== 'closed') return;
    recentRefreshPending = false;
    renderDrillButtons();
    syncSpecialViewUi();
});

document.addEventListener('locale-changed', syncSpecialViewUi);
document.addEventListener('drill-tap-changed', renderDrillButtons);

// --- NEW: About Modal Handlers ---
window.openAboutModal = () => {
    // Close menu first if open
    const menu = document.getElementById('theme-menu');
    if(menu) menu.classList.remove('open');
    
    const m = document.getElementById('about-modal');
    if(m) m.classList.add('open');
};

window.closeAboutModal = () => {
    const m = document.getElementById('about-modal');
    if(m) m.classList.remove('open');
};

// --- NEW: Session Summary UI ---
export function showSessionSummary() {
    const summary = getSessionSummary();

    // The statistics session is the same sitting and it is the one that knows
    // which drills were played. On a disconnect it is usually still open (the
    // GATT event arrives a tick later); if it has just been sealed, the newest
    // finished session is it. Either way this is the record the history stores,
    // so the modal and the statistics screen cannot tell different stories.
    const now = Date.now();
    const active = getActiveSession();
    const finished = getSessions();
    const latest = finished.length ? finished[finished.length - 1] : null;
    const recent = latest && now - (latest.endedAt ?? latest.lastActivity) < 60000 ? latest : null;
    const statsSession = active || recent;

    const drills = statsSession ? statsSession.drills : summary.drills;
    const balls = statsSession ? statsSession.balls : summary.balls;
    const duration = statsSession
        ? Math.max(0, (statsSession.endedAt ?? statsSession.lastActivity ?? now) - statsSession.startedAt)
        : summary.duration;

    // Connecting and disconnecting without playing is not a session. A modal
    // that celebrates 0 / 0 / 0:00 teaches the user that these numbers mean
    // nothing, and it is the state every first connection is in.
    if (drills <= 0 && balls <= 0) return;

    const dVal = document.getElementById('sum-drills-val');
    const bVal = document.getElementById('sum-balls-val');
    const tVal = document.getElementById('sum-time-val'); // <--- NEW

    if(dVal) dVal.textContent = drills;
    if(bVal) bVal.textContent = balls;
    if(tVal) tVal.textContent = formatDuration(duration); // <--- NEW

    // Real training time is a different number from the connected duration
    // above. Older sessions have no activeMs at all, which is unknown - hide
    // the line rather than claiming "0 min".
    const trainingVal = document.getElementById('sum-training-val');
    const hasTraining = statsSession
        && typeof statsSession.activeMs === 'number' && Number.isFinite(statsSession.activeMs);
    if (trainingVal) {
        if (hasTraining) {
            trainingVal.hidden = false;
            trainingVal.textContent = t('summary.trainingTime', {
                time: t('unit.minutes', { n: trainingMinutes(statsSession.activeMs) })
            });
        } else {
            trainingVal.hidden = true;
            trainingVal.textContent = '';
        }
    }

    // The top three drills of the sitting, from the session's byDrill map. The
    // modal used to be three numbers and no way to tell what you had played.
    const bodyEl = document.querySelector('#summary-modal .modal-body');
    document.getElementById('sum-top-drills')?.remove();
    const byDrill = statsSession && statsSession.byDrill && typeof statsSession.byDrill === 'object'
        ? statsSession.byDrill : null;
    const top = byDrill
        ? Object.entries(byDrill)
            .filter(([, n]) => Number(n) > 0)
            .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
            .slice(0, 3)
        : [];
    if (bodyEl && top.length) {
        // Built with createElement/textContent: a custom or AI drill name is
        // free text and the AI one came from a model.
        const section = document.createElement('div');
        section.id = 'sum-top-drills';
        section.className = 'summary-top';
        const title = document.createElement('div');
        title.className = 'summary-top-title';
        title.textContent = t('summary.topDrills');
        section.appendChild(title);
        for (const [key, count] of top) {
            const row = document.createElement('div');
            row.className = 'summary-top-row';
            const name = document.createElement('span');
            name.className = 'summary-top-name';
            name.textContent = drillNameFor(key);
            const n = document.createElement('span');
            n.className = 'summary-top-count';
            n.textContent = `${Number(count)}×`;
            row.appendChild(name);
            row.appendChild(n);
            section.appendChild(row);
        }
        bodyEl.appendChild(section);
    }

    const modal = document.getElementById('summary-modal');
    if(modal) modal.classList.add('open');
}

window.moveAiDrill = moveAiDrillTo;
window.deleteAiDrillRow = deleteAiDrillRow;
window.clearIaCategory = clearIaCategory;
window.toggleFavouritesView = toggleFavouritesView;
window.toggleRecentView = toggleRecentView;

// **A segmented switch's state has to be in the accessibility tree, not only on
// the class.** The language picker re-renders itself and writes aria-checked at
// render time; the two modal category pickers (Import Drill, Save As) are
// `.mode-option` buttons whose handlers only know about `.active` - and one of
// those handlers lives in main.js. One delegated listener keeps every
// `role="radio"` in a `.mode-switch` in step with the class, wherever it was
// clicked, instead of a second copy of the rule per handler.
document.addEventListener('click', (event) => {
    const opt = event.target && event.target.closest
        ? event.target.closest('.mode-switch [role="radio"]') : null;
    if (!opt || !opt.parentElement) return;
    [...opt.parentElement.children].forEach((child) => {
        if (child.getAttribute && child.getAttribute('role') === 'radio') {
            child.setAttribute('aria-checked', child === opt ? 'true' : 'false');
        }
    });
});

// **Saving a drill from the assistant has to be visible without a reload.**
// `saveAiDraft()` in aiUi.js dispatches this event, and nothing listened: the
// record was in `nova_ai_drills`, the IA tab still said "nothing here yet", and
// it only appeared after a page load. That made the feature look broken at the
// exact moment the user had just been told it worked.
document.addEventListener('ai-drills-updated', renderDrillButtons);

window.closeSummaryModal = () => {
    const modal = document.getElementById('summary-modal');
    if(modal) modal.classList.remove('open');
};