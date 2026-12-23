import { DEFAULT_DRILLS, CATEGORIES } from './constants.js';
import { B, calculateRPMs, reverseCalculate, bpmToFreq, maxSpinFor } from './ball.js';
import { loadPresets } from './presets.js';
import { clearSessions } from './stats.js';
import { showToast, asciiSlug, drillKeyName, clamp } from './utils.js';
import { t } from './i18n.js';
import { DEFAULT_REST, DEFAULT_SETS, normalizeRest, normalizeSets } from './sets.js';

export let currentDrills = {};
export let userCustomDrills = { "custom-a": [], "custom-b": [], "custom-c": [] };
export let drillOrder = JSON.parse(JSON.stringify(CATEGORIES)); 
export let appStats = { balls: 0, drills: 0 };

// --- The run setup: stars, mode and the three numbers ----------------------
// One object under one key. The numbers are read from the inputs at run time
// (the runner reads them from the DOM), but they are written back here on every
// change, so a reload does not silently reset what the last session was doing.
export const RUN_SETUP_KEY = 'nova_run_setup';

export const DEFAULT_RUN_SETUP = Object.freeze({
    stars: 1,
    mode: 'reps',
    reps: 10,
    time: 60,
    pause: 0,
    // The left-handed mirror is a playback modifier, not a property of a drill,
    // so it travels with the rest of the session setup. See js/playback.js.
    mirror: false,
    // Series with rest. Defaults are "off": one set, and a rest that nothing
    // reaches. An install from before this field existed loads as these.
    sets: DEFAULT_SETS,
    rest: DEFAULT_REST
});

/** `Number(null)` is 0 and `Number(true)` is 1, so only a number or a numeric string counts. */
function finiteOr(value, fallback) {
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

/**
 * Coerce anything into a run setup. Every field is clamped to what the run
 * actually accepts, because this is fed from localStorage and from three
 * `<input type="number">` fields, and neither is trusted.
 */
export function normalizeRunSetup(value) {
    const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return {
        stars: clamp(Math.round(finiteOr(raw.stars, 1)), 1, 3),
        mode: raw.mode === 'time' ? 'time' : 'reps',
        // The runner reads reps with `parseInt(...) || 1` and the pause with
        // `isNaN(v) ? 1.0 : v`, so these are the numbers it will really use.
        reps: clamp(Math.round(finiteOr(raw.reps, 10)), 1, 200),
        time: clamp(Math.round(finiteOr(raw.time, 60)), 1, 600),
        pause: clamp(Math.round(finiteOr(raw.pause, 0) * 10) / 10, 0, 5),
        // Only a real `true` turns the mirror on. `Boolean(raw.mirror)` would
        // read the string "false" - which a hand-edited entry can hold - as on,
        // and a drill that suddenly plays mirrored is a drilled pattern that
        // trains the wrong side.
        mirror: raw.mirror === true,
        // A stored setup from before sets existed has neither field, and the
        // clamps are shared with the runner and the input handler (js/sets.js)
        // so a hand-edited 99 cannot mean something different in each place.
        sets: normalizeSets(raw.sets),
        rest: normalizeRest(raw.rest)
    };
}

/** Never throws: a broken or absent entry is the defaults, not an exception. */
export function loadRunSetup() {
    try {
        const raw = localStorage.getItem(RUN_SETUP_KEY);
        if (!raw) return { ...DEFAULT_RUN_SETUP };
        return normalizeRunSetup(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_RUN_SETUP };
    }
}

/** Merge a patch into the stored setup and write it back. Returns the result. */
export function saveRunSetup(patch = {}) {
    const merged = loadRunSetup();
    for (const key of Object.keys(DEFAULT_RUN_SETUP)) {
        if (patch && patch[key] !== undefined) merged[key] = patch[key];
    }
    const next = normalizeRunSetup(merged);
    try {
        localStorage.setItem(RUN_SETUP_KEY, JSON.stringify(next));
    } catch {
        /* a full store costs the remembered setup, not the session */
    }
    return next;
}

const initialRunSetup = loadRunSetup();
export let selectedLevel = initialRunSetup.stars;
export let runMode = initialRunSetup.mode;

// --- NEW: Session Summary State ---
let sessionSnapshot = { balls: 0, drills: 0 };
let sessionStartTime = 0;

export function startSession() {
    sessionSnapshot.balls = appStats.balls;
    sessionSnapshot.drills = appStats.drills;
    sessionStartTime = Date.now();
}

export function getSessionSummary() {
    const durationMs = sessionStartTime > 0 ? (Date.now() - sessionStartTime) : 0;
    
    return {
        balls: appStats.balls - sessionSnapshot.balls,
        drills: appStats.drills - sessionSnapshot.drills,
        duration: durationMs
    };
}
// ----------------------------------

// --- NEW: Last Played State ---
export let lastPlayedDrill = localStorage.getItem('nova_last_played');

export function setLastPlayed(key) {
    lastPlayedDrill = key;
    localStorage.setItem('nova_last_played', key);
    // The run hook for js/recent.js: a keyed run announces its key here,
    // synchronously just before it enters 'countdown'. A draft has no key and
    // never reaches this, which is how recent.js tells a real drill from an
    // in-memory draft without the runner having to know recent.js exists.
    if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
        document.dispatchEvent(new CustomEvent('last-played-set', { detail: { key } }));
    }
}
// ------------------------------

// --- What a tap on a drill row does ---
const DRILL_TAP_KEY = 'nova_drill_tap';

/** 'play' or 'edit'. Anything else in storage, or no storage at all, is 'play'. */
export function getDrillTap() {
    try {
        return localStorage.getItem(DRILL_TAP_KEY) === 'edit' ? 'edit' : 'play';
    } catch {
        return 'play';
    }
}

export function setDrillTap(mode) {
    try {
        localStorage.setItem(DRILL_TAP_KEY, mode === 'edit' ? 'edit' : 'play');
    } catch { /* full or blocked storage: the setting is not worth an error */ }
    document.dispatchEvent(new CustomEvent('drill-tap-changed'));
}

export function initData() {
    const savedTheme = localStorage.getItem('nova_theme_pref');
    if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
    const savedStats = localStorage.getItem('nova_stats');
    if (savedStats) { try { appStats = JSON.parse(savedStats); } catch(e){} }

    const savedDrills = localStorage.getItem('custom_drills');
    const userDefaults = localStorage.getItem('user_defaults');
    const customData = localStorage.getItem('custom_data');
    
    const savedOrder = localStorage.getItem('drill_order');
    if (savedOrder) {
        try {
            const parsedOrder = JSON.parse(savedOrder);
            ['basic', 'combined', 'complex'].forEach(cat => {
                if(parsedOrder[cat]) drillOrder[cat] = parsedOrder[cat];
            });
        } catch(e) { console.error("Error loading drill order", e); }
    }

    currentDrills = savedDrills ? JSON.parse(savedDrills) :
                   (userDefaults ? JSON.parse(userDefaults) : JSON.parse(JSON.stringify(DEFAULT_DRILLS)));
    if (customData) userCustomDrills = JSON.parse(customData);
    loadPresets();
    // Both normalisations can change `custom_drills`, so both report it and the
    // store is written once here rather than by each caller.
    const normalized = normalizeDrills();
    if (migrateLegacyFactoryDrills(currentDrills) || normalized) saveDrillsToStorage();
}

/**
 * Replace factory drill levels that are still on the old high-ball library.
 *
 * `custom_drills` is a full copy of the library, so a new `DEFAULT_DRILLS`
 * never reaches an existing install by itself. The old factory balls all used
 * height 50 (and 55/60 in the old presets); the new library never goes above
 * 30. A level whose every ball is still >= 40 is therefore an untouched old
 * default and is safe to replace. A level the user actually tuned low is left
 * alone, and custom drills are never touched at all.
 *
 * This is what lets the validated six-ball library reach an existing install
 * without wiping somebody's custom work.
 */
export function migrateLegacyFactoryDrills(target = currentDrills) {
    let changed = false;
    for (const cat of ['basic', 'combined', 'complex']) {
        for (const key of CATEGORIES[cat]) {
            const drill = target[key];
            if (!drill) continue;
            for (const lvl of [1, 2, 3]) {
                const steps = drill[lvl];
                if (!Array.isArray(steps) || !steps.length) continue;

                const allOldHigh = steps.every(step =>
                    Array.isArray(step) && step.length > 0 &&
                    step.every(ball => Array.isArray(ball) && Number(ball[B.HEIGHT]) >= 40)
                );
                if (!allOldHigh) continue;

                drill[lvl] = JSON.parse(JSON.stringify(DEFAULT_DRILLS[key][lvl]));
                changed = true;
            }
        }
    }
    return changed;
}

/** Every key a factory drill can have, so a custom drill can be told apart. */
const FACTORY_KEYS = new Set(['basic', 'combined', 'complex'].flatMap(cat => CATEGORIES[cat] || []));

/**
 * Bring old shapes forward. Returns true when it changed something, so the
 * caller can persist the repair.
 *
 * Three migrations, all idempotent:
 *
 *  - pre-v2 storage kept a step as a flat array of balls; it is now an array of
 *    steps, each of which is an array of balls (variants);
 *  - a custom drill whose levels 2 and 3 are byte-identical copies of level 1
 *    is COLLAPSED to level 1. Those copies are the importer's old habit (it
 *    wrote every imported ball into all three levels), and they disabled the
 *    star control: resolveDrillLevel() saw three stored levels, so `stars`
 *    stayed 1 and three stars played exactly the ball one star did. Only an
 *    exact copy is collapsed - a level the user really tuned is kept;
 *  - a custom drill written by an older build could have its content ONLY at
 *    level 2 or 3 (`performDownload` used to write to the selected factory
 *    level), which made it invisible from the star control's default level 1.
 *    A custom drill's level 1 is its base ball, so the first non-empty level
 *    moves there and 2/3 are cleared. Factory drills are never touched.
 */
function normalizeDrills() {
    let changed = false;
    const customKeys = new Set();
    for (const cat in userCustomDrills) {
        for (const drill of userCustomDrills[cat] || []) customKeys.add(drill.key);
    }

    for (let key in currentDrills) {
        if(key === 'random') continue; 
        for (let lvl = 1; lvl <= 3; lvl++) {
            if (currentDrills[key] && currentDrills[key][lvl]) {
                const steps = currentDrills[key][lvl];
                const upgraded = steps.map(step => {
                    if (step.length > 0 && typeof step[0] === 'number') return [step];
                    return step;
                });
                if (upgraded.some((step, i) => step !== steps[i])) {
                    currentDrills[key][lvl] = upgraded;
                    changed = true;
                }
            }
        }

        if (!customKeys.has(key)) continue;
        const drill = currentDrills[key];
        if (!drill) continue;

        // A custom drill has ONE stored level. A level that is a byte-identical
        // copy of level 1 is not a second difficulty, it is the old importer
        // writing the same ball three times - and it silently turned the star
        // modifier off for that drill. Compared as JSON so the test is exact:
        // a level whose numbers were changed is somebody's work and stays.
        if (Array.isArray(drill[1]) && drill[1].length) {
            for (const lvl of [2, 3]) {
                if (Array.isArray(drill[lvl]) && drill[lvl].length
                    && JSON.stringify(drill[lvl]) === JSON.stringify(drill[1])) {
                    drill[lvl] = [];
                    changed = true;
                }
            }
            continue;
        }

        const source = [2, 3].find(lvl => Array.isArray(drill[lvl]) && drill[lvl].length);
        if (!source) continue;
        drill[1] = drill[source];
        drill[2] = [];
        drill[3] = [];
        changed = true;
    }
    return changed;
}

/**
 * A level is two different things, and both live in the same 1/2/3 control:
 *
 *  - For a FACTORY drill it picks one of the three hand-tuned stored levels.
 *    Its balls are already calibrated, so stars stay 1 even when the selected
 *    level happens to be empty and the fallback below picks another one. This
 *    is the contract the runner relies on: `stars > 1` only ever reaches a
 *    base-1 drill, because the star modifier is "the same ball, harder" and a
 *    hand-tuned factory ball is not that.
 *  - For a CUSTOM or AI drill there is only level 1, so the selected level is a
 *    star setting and `applyStarLevel()` adds to it at playback.
 */
export function setLevel(lvl) {
    selectedLevel = clamp(Math.round(Number(lvl) || 1), 1, 3);
    saveRunSetup({ stars: selectedLevel });
    return selectedLevel;
}

export function setMode(mode) {
    runMode = mode === 'time' ? 'time' : 'reps';
    saveRunSetup({ mode: runMode });
    return runMode;
}

/**
 * What a drill at the selected level actually plays.
 *
 * Falling back to level 1 also fixes a real trap: the level selector used to
 * be hidden for custom tabs but its value is global, so a custom drill played
 * after choosing factory level 3 looked for an empty level 3 and did nothing.
 * The fallback now walks the other stored levels too, so a drill with content
 * only at level 2/3 (an old download, which `normalizeDrills()` migrates for
 * custom drills but cannot for a hand-edited factory one) still plays
 * something rather than nothing.
 */
export function resolveDrillLevel(key, level = selectedLevel) {
    const drill = currentDrills[key];
    const wanted = clamp(Math.round(Number(level) || 1), 1, 3);
    if (!drill) return { steps: null, level: 1, stars: 1, stored: false };

    const candidate = [wanted, 1, 2, 3].find(lvl =>
        Array.isArray(drill[lvl]) && drill[lvl].length
    );
    if (candidate === undefined) return { steps: null, level: 1, stars: 1, stored: false };

    const factory = FACTORY_KEYS.has(key);
    return {
        steps: drill[candidate],
        level: candidate,
        stars: !factory && candidate === 1 ? wanted : 1,
        stored: candidate === wanted
    };
}
export function saveDrillsToStorage() { localStorage.setItem('custom_drills', JSON.stringify(currentDrills)); }

export function saveDrillOrder() {
    localStorage.setItem('drill_order', JSON.stringify(drillOrder));
}

export function saveAsDefault() {
    if(confirm(t('confirm.saveAsDefault'))) {
        localStorage.setItem('user_defaults', JSON.stringify(currentDrills));
        showToast(t('toast.savedAsDefault'));
    }
}
export function resetToDefault() {
    const hasUserDefault = localStorage.getItem('user_defaults');
    if(confirm(hasUserDefault ? t('confirm.restoreSaved') : t('confirm.restoreFactory'))) {
        currentDrills = hasUserDefault ? JSON.parse(hasUserDefault) : JSON.parse(JSON.stringify(DEFAULT_DRILLS));
        drillOrder = JSON.parse(JSON.stringify(CATEGORIES));
        localStorage.removeItem('drill_order');
        normalizeDrills();
        // A saved default from before this library would otherwise put the
        // high-ball factory drills straight back.
        migrateLegacyFactoryDrills(currentDrills);
        localStorage.setItem('custom_drills', JSON.stringify(currentDrills));
        showToast(t('toast.restored'));
        document.dispatchEvent(new CustomEvent('drills-updated'));
    }
}
export function factoryReset() {
    if(confirm(t('confirm.factoryReset'))) {
        localStorage.clear();
        location.reload();
    }
}
export function resetStats() {
    if(confirm(t('confirm.resetStats'))) {
        appStats.balls = 0; appStats.drills = 0;
        localStorage.setItem('nova_stats', JSON.stringify(appStats));
        // The history is the same thing as "the statistics" to a user, so one
        // reset clears both. Leaving a full history behind next to zeroed
        // counters would just look like a bug.
        clearSessions();
        showToast(t('toast.statsReset'));
        document.dispatchEvent(new CustomEvent('stats-updated'));
    }
}

// --- Helper Functions ---
// The RPM maths lives in js/ball.js so the editor, the preset engine and this
// module cannot drift apart.

function formatNameForKey(key) {
    return key.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}

// --- IMPORT FUNCTION (Closes Menu on Success) ---
export function importCustomDrills(csvText) {
    try {
        const lines = csvText.split(/\r?\n/);
        const newCustomData = { "custom-a": [], "custom-b": [], "custom-c": [] };
        
        for (let cat in userCustomDrills) {
            userCustomDrills[cat].forEach(drill => { if (currentDrills[drill.key]) delete currentDrills[drill.key]; });
        }

        const customBuilder = {}; 
        const factoryBuilder = {}; 

        const getCatKey = (val) => {
            val = val.trim().toUpperCase();
            if(val === 'A') return 'custom-a';
            if(val === 'B') return 'custom-b';
            if(val === 'C') return 'custom-c';
            if(val === 'BASIC') return 'basic';
            if(val === 'COMBINED') return 'combined';
            if(val === 'COMPLEX') return 'complex';
            return null;
        };

        lines.forEach((line, index) => {
            if (!line.trim() || (index === 0 && line.toLowerCase().includes('speed;spin'))) return;
            const parts = line.split(line.includes(';') ? ';' : ',');
            if (parts.length < 10) return;

            const setVal = parts[0].trim();
            const category = getCatKey(setVal);
            if (!category) return;

            const ballNum = parseFloat(parts[1]); 
            let nameRaw = parts[2].trim();
            
            const speed = parseFloat(parts[3]);
            let spin = parseFloat(parts[4]);
            const type = parts[5].trim().toLowerCase(); 

            const maxAllowed = maxSpinFor(speed);
            if (spin > maxAllowed) spin = maxAllowed;

            const height = parseInt(parts[6]);
            const drop = parseFloat(parts[7]);
            
            const bpm = parseInt(parts[8]);
            const reps = parseInt(parts[9]);

            const motors = calculateRPMs(speed, spin, type);
            const params = [motors.top, motors.bot, height, drop, bpmToFreq(bpm), reps, 1, speed, spin, type];

            if (category.startsWith('custom')) {
                const name = nameRaw.substring(0, 40);
                const key = `cust_${category.split('-')[1].toUpperCase()}_${drillKeyName(name)}`;

                if (!customBuilder[key]) {
                    let exists = newCustomData[category].find(d => d.key === key);
                    
                    // UPDATED LIMIT: 100
                    if (!exists && newCustomData[category].length < 100) {
                        newCustomData[category].push({ name: name, key: key });
                    }
                    
                    // ONE stored level. A custom drill's star setting is a
                    // playback modifier, not a stored level (resolveDrillLevel
                    // in this file), so writing the same balls into 2 and 3
                    // made the importer the one path that produced a custom
                    // drill the star control could not touch: every level was
                    // "stored", so `stars` stayed 1 and three stars played the
                    // same ball as one.
                    customBuilder[key] = { 1: {} }; 
                }
                if (!customBuilder[key][1][ballNum]) customBuilder[key][1][ballNum] = [];
                customBuilder[key][1][ballNum].push(params);
            } else {
                const lvlMatch = nameRaw.match(/\(Lvl (\d)\)$/i);
                let level = 1;
                let realName = nameRaw;
                
                if (lvlMatch) {
                    level = parseInt(lvlMatch[1]);
                    realName = nameRaw.replace(lvlMatch[0], '').trim();
                }
                const key = realName.toLowerCase().replace(/ /g, '-');
                
                if (!factoryBuilder[key]) factoryBuilder[key] = {};
                if (!factoryBuilder[key][level]) factoryBuilder[key][level] = {};
                
                if (!factoryBuilder[key][level][ballNum]) factoryBuilder[key][level][ballNum] = [];
                factoryBuilder[key][level][ballNum].push(params);
            }
        });

        for (let key in customBuilder) {
            const sortedBalls = Object.keys(customBuilder[key][1]).sort((a,b) => parseFloat(a)-parseFloat(b));
            currentDrills[key] = {
                1: sortedBalls.map(bKey => customBuilder[key][1][bKey]),
                // A custom drill has only its base level; the star control is
                // the modifier applied at playback. See normalizeDrills().
                2: [],
                3: [],
                random: false
            };
        }
        userCustomDrills = newCustomData;

        for (let key in factoryBuilder) {
            if (!currentDrills[key]) currentDrills[key] = {};
            for (let lvl in factoryBuilder[key]) {
                const ballsObj = factoryBuilder[key][lvl];
                const sortedBalls = Object.keys(ballsObj).sort((a,b) => parseFloat(a)-parseFloat(b));
                currentDrills[key][lvl] = sortedBalls.map(bKey => ballsObj[bKey]);
            }
        }

        localStorage.setItem('custom_data', JSON.stringify(userCustomDrills));
        saveDrillsToStorage();
        showToast(t('toast.drillsImported'));
        
        // --- NEW: CLOSE MENU ON SUCCESS ---
        const menu = document.getElementById('theme-menu');
        if(menu) menu.classList.remove('open');
        
        return true;
    } catch(e) { console.error(e); showToast(t('toast.drillsImportFailed')); return false; }
}

// --- EXPORT FUNCTION (Closes Menu on Success) ---
// NOTE: this CSV is shared with other apps - do not change the column set,
// the order, or the ';' separator.
export function exportCustomDrills() {
    let csvContent = "Set;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps\n";

    const appendDrillToCSV = (setLabel, name, sequence) => {
         sequence.forEach((stepOptions, stepIndex) => {
             const ballNum = stepIndex + 1;
             stepOptions.forEach(ball => {
                 let speed = ball[B.SPEED], spin = ball[B.SPIN], type = ball[B.TYPE];
                 if (speed === undefined) {
                     const rev = reverseCalculate(ball[B.TOP], ball[B.BOT]);
                     speed = rev.speed; spin = rev.spin; type = rev.type;
                 }
                 const bpm = Math.round(30 + (ball[B.FREQ] * 0.6));
                 const row = [setLabel, ballNum, name, speed, spin, type,
                              ball[B.HEIGHT], ball[B.DROP], bpm, ball[B.REPS]].join(";");
                 csvContent += row + "\n";
             });
         });
    };

    ['basic', 'combined', 'complex'].forEach(cat => {
        const catLabel = cat.charAt(0).toUpperCase() + cat.slice(1);
        if (drillOrder[cat]) {
            drillOrder[cat].forEach(key => {
                if (!currentDrills[key]) return;
                for(let lvl=1; lvl<=3; lvl++) {
                    if (currentDrills[key][lvl] && currentDrills[key][lvl].length > 0) {
                        const nameWithLevel = `${formatNameForKey(key)} (Lvl ${lvl})`;
                        appendDrillToCSV(catLabel, nameWithLevel, currentDrills[key][lvl]);
                    }
                }
            });
        }
    });

    const cats = { 'custom-a': 'A', 'custom-b': 'B', 'custom-c': 'C' };
    for (let catKey in cats) {
        const setLabel = cats[catKey];
        const drillList = userCustomDrills[catKey];
        if(drillList && drillList.length > 0) {
            drillList.forEach(drill => {
                const sequence = currentDrills[drill.key] ? currentDrills[drill.key][1] : null; 
                if (sequence) {
                    // The app keeps the name the user typed - accents, commas,
                    // emoji - but this file is a compatibility surface other
                    // apps split on ';', and it has only ever carried ASCII
                    // names, so the column gets the folded form. It is
                    // byte-for-byte the same string for every name the field
                    // accepted before the filter was lifted. A name with
                    // nothing ASCII left in it ('🔥') still needs a cell.
                    appendDrillToCSV(setLabel, asciiSlug(drill.name, 'Drill'), sequence);
                }
            });
        }
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "nova_drills_full.csv";
    link.click();
    
    // --- NEW: CLOSE MENU ON SUCCESS ---
    const menu = document.getElementById('theme-menu');
    if(menu) menu.classList.remove('open');
}