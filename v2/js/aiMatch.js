/**
 * Deterministic preset matching.
 *
 * Given an intent and the user's own library, decide which preset is the best
 * stand-in for it - or say there isn't one, so the compiler builds the ball
 * from defaults and the assistant *says so out loud* rather than quietly
 * inventing something and presenting it as the user's own preset.
 *
 * This is the same function the model tier is handed as a tool
 * (`search_presets`), so the model never has to guess which of the user's
 * presets a sentence means: it asks, and gets the same answer Tier 0 would.
 *
 * ## Why a score and not a lookup
 *
 * The eight shipped presets are all named in English, so matching on the word
 * "cortado" cannot work - what actually carries it is `preset.type === 'back'`
 * together with `preset.spin > 2`. Every term below is therefore geometric:
 * how far is this preset from the thing that was asked for. Matching does not
 * need a name, which is why a library of presets the user renamed in Spanish
 * works exactly as well as the shipped one.
 *
 * Two terms read a name anyway, and both are exceptions with a reason:
 * `hasSideSpinName()` because sidespin exists only in the name (the array has
 * no sidespin gear), and `nameRoleDistance()` because a preset called "Fast
 * drive" must not win over "Topspin loop" for a sentence that asked for a loop
 * when the numbers are a coin toss. Neither is a lookup: a name that names
 * nothing is neutral, and no preset is found by its name.
 *
 * ## Anchoring, not snapping
 *
 * `d(depth)` and `d(side)` prefer a *matching axis entry* in
 * `preset.placements` / `preset.depths` by label - `BH`/`Center`/`FH` and
 * `Short`/`Mid`/`Long`, which is what `standardPlacements()` and
 * `standardDepths()` write - and fall back to comparing `preset.drop` /
 * `preset.height` against the nominal value. That is the same
 * "re-anchor on whatever you are editing" trick the preset editor already
 * uses, and it means a preset whose axes were moved still matches.
 *
 * Node-safe: no DOM, no storage.
 */

import { clamp } from './utils.js';
import { expectationFor, roleFromName } from './aiTerms.js';

/**
 * How much each axis is allowed to matter. Rotation dominates because it is
 * the one that changes what the ball does; side and depth are the two axes the
 * app actually has to place a ball with, so they are not decoration either.
 *
 * `nameRole` is the second deliberate exception to "nothing here reads a name"
 * (the first is `hasSideSpinName()`), and it sits below rotation on purpose:
 * rotation changes what the ball does, while the name only breaks a tie between
 * presets that are otherwise the right ball.
 */
const WEIGHTS = { rotation: 0.45, intensity: 0.20, depth: 0.20, side: 0.15, nameRole: 0.25 };

/**
 * The distance below which a preset is close enough to use. Above it the
 * assistant invents a ball from the compiler's defaults and flags the step
 * `usedFallback`, which is what makes "no encontré un preset, lo generé"
 * something it can say honestly.
 */
export const MATCH_THRESHOLD = 0.28;

/** Rotation -> the `type` slot of the ball array. `side` is backspin. */
function typeFor(rotation) {
    return rotation === 'back' || rotation === 'side' ? 'back' : 'top';
}

/**
 * Does this preset's NAME promise sidespin?
 *
 * The one deliberate exception to "nothing here reads a name", and it is not a
 * shortcut. A sidespin ball cannot be expressed in the array at all - the
 * robot only spins top or back, so a sidespin preset is stored as `back` and is
 * byte-for-byte a plain cut. The name is the only field that separates "this
 * ball needs the head turned by hand" from "this ball is a cut", and it is the
 * field a user reads.
 *
 * Why it matters: "saque cortado largo a la derecha" matched "Long sidespin
 * serve" - a backspin preset whose spin is what a cut wants - so the panel said
 * it was using a sidespin serve while the step carried no manual-head chip.
 * That is the one thing about a drill the user has to do with their own hands,
 * and it was invisible. `aiUi.js` calls this to put the chip on the step, so a
 * matched preset cannot promise sidespin without saying it is manual.
 *
 * **Refusing the preset instead was tried and is worse.** The shipped under
 * serves spin 1-1.5 where a cut wants 3.5, so with the sidespin presets gone
 * the long cut scored past MATCH_THRESHOLD and matched "Heavy backspin push" -
 * a rally preset, at speed 1.5, inside a serve. The preset is the right ball;
 * the missing chip was the bug.
 *
 * A user who renames such a preset away from "sidespin" gets an ordinary
 * backspin preset, which is exactly what the array says it is.
 */
export function hasSideSpinName(name) {
    return /\bside[\s-]?spin\b/i.test(String(name ?? ''));
}

export function isSideSpinPreset(preset) {
    return !!preset && hasSideSpinName(preset.name);
}

/**
 * Does this preset describe a two-bounce serve?
 *
 * A negative height is the physical marker: the head points down, the ball
 * bounces on the robot's half and again on the receiver's. It is also the only
 * honest signal available, because a preset has no role field and a name is
 * user data that cannot be parsed.
 *
 * Why it matters: a serve preset has a neutral drop and often a speed that
 * happens to sit next to a drive's, so before this check a plain "drive f"
 * could match a sidespin serve and play a two-bounce ball as a rally shot.
 * Rotation does not save it, because an intent that never said "top" or
 * "back" has nothing to disagree with.
 */
export function isServePreset(preset) {
    if (!preset) return false;
    if (Number(preset.height) < 0) return true;
    return (Array.isArray(preset.depths) ? preset.depths : [])
        .some(d => d && Number(d.height) < 0);
}

/**
 * Is this preset in the right half of the library for this intent?
 *
 * Two-bounce serves and rally balls are different objects, and the rule has to
 * hold in BOTH directions. Refusing a serve preset for a rally stroke was
 * always here; the mirror was missing, and it was invisible while the shipped
 * serves were fast: a "saque corto" scored against a Fast drive on speed and a
 * Short depth label and lost only by the ordering of the library. Once the
 * serves moved onto the validated two-bounce recipe (speed 2-3 against the
 * role's nominal 4.5) a rally preset beat them on the intensity term, so a
 * serve sentence selected a drive - the ball still came out with the serve's
 * height, but with a drive's pace and a drive's name on the readout.
 */
function inRolePool(intent, preset) {
    return intent.role === 'serve' ? isServePreset(preset) : !isServePreset(preset);
}

/**
 * How far the preset's spin is from the rotation that was asked for.
 *
 * "cortado" asks for backspin, and backspin is a ball with some on it - so
 * the target is a LOADED ball rather than the middle of the range. Proximity
 * to a midpoint would score a dead push and a heavy backspin push equally,
 * which is exactly backwards for the one word this has to get right.
 */
const WANT_SPIN = { back: 3.5, side: 3, top: 2.5 };

function rotationDistance(preset, rotation) {
    if (!rotation) return 0;
    if (preset.type !== typeFor(rotation)) return 1;
    // "flat" means a ball with no spin on it at all, which is a narrow ask.
    if (rotation === 'flat') return preset.spin <= 0.5 ? 0 : 0.8;
    return clamp(Math.abs(preset.spin - (WANT_SPIN[rotation] ?? 2.5)) / 5, 0, 1);
}

/** `|preset.speed - target| / 10`, the plan's definition. */
function intensityDistance(preset, target) {
    if (target === null || target === undefined) return 0;
    return clamp(Math.abs(preset.speed - target) / 10, 0, 1);
}

/**
 * How far the preset is from the depth that was asked for.
 *
 * **A serve is scored against its DEPTH LABEL, not its ball height.** A serve
 * height is negative - a service is played down onto the receiver's half - and
 * a rally preset's height is positive. Comparing the two numbers measures
 * nothing at all and saturates the term: `|50 - (-35)| / 60` clamps to 1, and
 * every preset is pushed past MATCH_THRESHOLD for being a rally shot. Serves
 * stopped matching presets entirely when the heights were corrected. The
 * shipped serve presets are negative now, but a user's own library may not be,
 * so the label remains the only stable comparison.
 *
 * The labels are the right comparison and the module already preferred them:
 * `standardDepths()` writes `Short` / `Mid` / `Long`, and those are the words a
 * sentence uses. A preset with a `Long` depth entry is a better stand-in for a
 * long serve than one without, and a preset with no depth axis says nothing
 * about it - which is neutral, not disqualifying.
 */
function depthDistance(preset, nominal, intent = null) {
    if (intent?.role === 'serve' && intent.depth) {
        const wanted = String(intent.depth).toLowerCase();
        const entries = Array.isArray(preset.depths) ? preset.depths : [];
        if (!entries.length) return 0;
        const hit = entries.some(d => String(d.label || '').toLowerCase() === wanted);
        return hit ? 0 : 1;
    }
    if (nominal === null || nominal === undefined) return 0;
    return clamp(Math.abs((preset.height ?? 50) - nominal) / 60, 0, 1);
}

function sideDistance(preset, nominal) {
    if (nominal === null || nominal === undefined) return 0;
    return clamp(Math.abs((preset.drop ?? 0) - nominal) / 10, 0, 1);
}

/**
 * Does the preset's NAME claim a different stroke than the one that was asked
 * for?
 *
 * The library ships four named shots - "Fast drive", "Topspin loop", "Heavy
 * backspin push", the serves - and every one of them is a valid geometric
 * neighbour of the others once the sentence is specific about depth and side
 * instead of about the shot. "Haceme diez tops cortos al revés" (a topspin
 * loop) matched "Fast drive" by 0.058 of the score, and the panel then named a
 * drive on a drill whose own step label said "Loop top ...". The ball was
 * close; the NAME is the part the user checks.
 *
 * Neutral when either side names no stroke - an intent that never said what the
 * shot was, or a preset called "Mi preset" by an author who named no stroke -
 * so a library of renamed presets keeps the "matching is geometric" property
 * this module is built on. See `roleFromName()` in aiTerms.js.
 */
function nameRoleDistance(intent, preset) {
    const claimed = roleFromName(preset.name);
    if (!claimed || !intent.role) return 0;
    return claimed === intent.role ? 0 : 1;
}

/** The four distances plus the weighted average, for the tool trace. */
export function scorePreset(intent, preset) {
    const want = expectationFor(intent);
    const claimedRole = roleFromName(preset && preset.name);
    const parts = {
        rotation: rotationDistance(preset, intent.rotation),
        intensity: intensityDistance(preset, want.speed),
        depth: depthDistance(preset, want.height, intent),
        side: sideDistance(preset, want.drop),
        nameRole: nameRoleDistance(intent, preset)
    };

    // Only the slots the sentence actually mentioned are allowed to vote.
    // An intent that says nothing about spin should not be pushed away from
    // every backspin preset by a penalty for not having said so.
    const relevant = {
        rotation: !!intent.rotation,
        // Speed always votes, because a serve and a rally push differ mostly
        // in speed and the role already tells us which one was meant.
        intensity: want.speed !== undefined,
        depth: !!intent.depth,
        side: !!intent.side,
        // ...and the name votes only when there is a stroke in it to compare.
        nameRole: !!claimedRole && !!intent.role
    };

    let total = 0;
    let weight = 0;
    for (const slot of Object.keys(WEIGHTS)) {
        if (!relevant[slot]) continue;
        total += WEIGHTS[slot] * parts[slot];
        weight += WEIGHTS[slot];
    }

    return { score: weight ? total / weight : 1, parts, relevant };
}

/**
 * The best preset for an intent, or `null`.
 *
 * @param {object} intent
 * @param {Array}  presets
 * @param {object} [opts]
 * @param {number} [opts.threshold]
 * @returns {{preset: object, score: number, parts: object}|null}
 */
export function matchPreset(intent, presets, { threshold = MATCH_THRESHOLD } = {}) {
    if (!intent || !Array.isArray(presets) || !presets.length) return null;

    let best = null;
    for (const preset of presets) {
        if (!preset || typeof preset !== 'object') continue;
        // A two-bounce serve is not a candidate for a rally stroke, and a
        // rally ball is not a candidate for a serve. See inRolePool().
        if (!inRolePool(intent, preset)) continue;
        const { score, parts, relevant } = scorePreset(intent, preset);
        if (!best || score < best.score) best = { preset, score, parts, relevant };
    }

    if (!best || best.score > threshold) return null;
    return best;
}

/**
 * The same ranking, unfiltered - what `search_presets` returns so the model can
 * see how close the runners-up were instead of only being told yes or no.
 */
export function rankPresets(intent, presets, limit = 5) {
    if (!intent || !Array.isArray(presets)) return [];
    return presets
        .filter(p => p && typeof p === 'object')
        .filter(p => inRolePool(intent, p))
        .map(preset => ({ preset, ...scorePreset(intent, preset) }))
        .sort((a, b) => a.score - b.score)
        .slice(0, limit)
        .map(({ preset, score, parts }) => ({ id: preset.id, name: preset.name, score, parts }));
}
