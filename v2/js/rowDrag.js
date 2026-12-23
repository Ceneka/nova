/**
 * Reordering a list of rows by a grip, with a finger, a mouse or the keyboard.
 *
 * This replaces HTML5 drag-and-drop, which is a mouse API: on a phone it either
 * does not fire or needs a long press nobody is told about, and hiding the grip
 * wherever there is no hover is how reordering disappeared from phones
 * altogether. Pointer Events are one code path for both.
 *
 * ## A finger has to rest before it drags
 *
 * The grips are a column down the right edge of the list, which is exactly
 * where a right thumb scrolls. With `touch-action: none` every scroll that
 * started there would silently reorder somebody's drills, so the grip stays
 * scrollable and a touch only becomes a drag after `TOUCH_HOLD_MS` without
 * moving. If the finger moves first the browser scrolls and sends
 * `pointercancel`. A mouse drags at once.
 *
 * ## The dragged row never leaves the document
 *
 * Its neighbours are moved around it instead. Removing the element that holds
 * the pointer capture (or the focus, for the arrow keys) drops both, and
 * `insertBefore()` on an attached node is a removal.
 */

const TOUCH_HOLD_MS = 150;
const TOUCH_SLOP = 8;       // px a resting finger may wander
const EDGE = 56;            // px from the edge of the view where it scrolls
const MAX_SCROLL = 14;      // px per frame

/**
 * @param {HTMLElement} grip
 * @param {HTMLElement} row     a direct child of the list
 * @param {object} opts
 * @param {string} opts.rowSelector          what counts as a sibling row
 * @param {(x:number,y:number)=>Element|null} [opts.findTarget]
 *        something outside the list this row can be dropped on
 * @param {()=>void} opts.onReorder          the order in the DOM is the new one
 * @param {(target:Element)=>void} [opts.onTarget]
 * @param {()=>void} [opts.onCancel]         put the list back from the model
 */
export function attachRowDrag(grip, row, opts) {
    const { rowSelector, findTarget, onReorder, onTarget, onCancel } = opts;
    let drag = null;

    const sibling = (dir) => {
        const el = dir < 0 ? row.previousElementSibling : row.nextElementSibling;
        return el && el.matches(rowSelector) ? el : null;
    };
    const swap = (dir) => {
        const el = sibling(dir);
        if (!el) return false;
        row.parentElement.insertBefore(el, dir < 0 ? row.nextSibling : row);
        return true;
    };
    const middle = (el) => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
    };

    function place() {
        let prev;
        let next;
        while ((prev = sibling(-1)) && drag.y < middle(prev)) { swap(-1); drag.moved = true; }
        while ((next = sibling(1)) && drag.y > middle(next)) { swap(1); drag.moved = true; }

        const target = findTarget ? findTarget(drag.x, drag.y) : null;
        if (target !== drag.target) {
            drag.target?.classList.remove('drop-target');
            target?.classList.add('drop-target');
            drag.target = target;
        }
    }

    // A long list is taller than the phone: near an edge the page scrolls under
    // a finger that is standing still, so this runs per frame and not per move.
    function autoScroll() {
        if (!drag || !drag.armed) return;
        const top = document.querySelector('header')?.getBoundingClientRect().bottom || 0;
        const bottom = window.innerHeight;
        let by = 0;
        if (drag.y < top + EDGE) by = -Math.min(1, (top + EDGE - drag.y) / EDGE);
        else if (drag.y > bottom - EDGE) by = Math.min(1, (drag.y - bottom + EDGE) / EDGE);
        // Over a drop target the page has to hold still, or it slides away.
        if (by && !drag.target) {
            window.scrollBy(0, by * MAX_SCROLL);
            place();
        }
        drag.frame = requestAnimationFrame(autoScroll);
    }

    function arm() {
        if (!drag || drag.armed) return;
        drag.armed = true;
        row.classList.add('dragging');
        drag.frame = requestAnimationFrame(autoScroll);
    }

    function finish(commit) {
        if (!drag) return;
        const { armed, moved, target, timer, frame, id } = drag;
        drag = null;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        row.classList.remove('dragging');
        target?.classList.remove('drop-target');
        if (grip.hasPointerCapture?.(id)) grip.releasePointerCapture(id);
        // The list was redrawn underneath the drag: its order is the model's.
        if (!armed || !row.isConnected) return;
        if (!commit) { if (moved) onCancel?.(); return; }
        if (target && onTarget) onTarget(target);
        else if (moved) onReorder();
    }

    grip.addEventListener('pointerdown', (e) => {
        if (drag || !e.isPrimary || e.button !== 0) return;
        drag = {
            id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY,
            armed: false, moved: false, target: null, timer: 0, frame: 0
        };
        try { grip.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
        if (e.pointerType === 'mouse') arm();
        else drag.timer = setTimeout(arm, TOUCH_HOLD_MS);
    });
    grip.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag.x = e.clientX;
        drag.y = e.clientY;
        if (drag.armed) place();
        else if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > TOUCH_SLOP) finish(false);
    });
    grip.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) finish(true); });
    grip.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) finish(false); });

    // The one way to stop the browser from scrolling once the hold has armed.
    // It has to be registered up front and non-passive: adding it later is too
    // late for a gesture already in progress.
    grip.addEventListener('touchmove', (e) => { if (drag?.armed && e.cancelable) e.preventDefault(); },
        { passive: false });
    // Android answers a long press with a context menu, which cancels the touch.
    grip.addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });

    grip.addEventListener('keydown', (e) => {
        const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (!dir || drag) return;
        e.preventDefault();
        if (!swap(dir)) return;
        row.scrollIntoView({ block: 'nearest' });
        onReorder();
    });
}
