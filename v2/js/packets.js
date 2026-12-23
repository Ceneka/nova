/**
 * The robot wire format, as pure bytes.
 *
 * Everything in this file is arithmetic on arrays: no DOM, no Bluetooth, no
 * timers. `runner.js` and `editor.js` both build from here, and
 * `tests/packets.test.mjs` can walk every packet without a browser.
 *
 * The protocol facts live in one place because there are now four shapes:
 *
 *   0x81  start a drill packet
 *         bytes 0..2  0x81 + uint16 LE length (4 + 24*n)
 *         byte 3      mode: 1 = play a number of repetitions, 3 = endless
 *         byte 4      repetitions (0..255; 0 for endless)
 *         byte 5      0
 *         byte 6      0 (sequential)
 *         bytes 7..   n balls of 24 bytes, as `packBall()` writes them
 *
 *   0x84  change the balls used by the NEXT repetition of the playing packet
 *         byte 0      0x84
 *         bytes 1..2  uint16 LE length = 24*n
 *         bytes 3..   n balls of 24 bytes
 *
 *   0x80 01 00 01 / 02 / 03   stop / pause / continue
 *
 * Ball reports arrive after every ball thrown:
 *   00 05 07 00 | sec lo hi | repetition lo hi | count lo hi | position
 *
 * The robot takes at most 9 ball entries per packet (a ball's own reps field
 * does not count toward that). `splitPackets()` is the even split (`10 -> 5+5`,
 * `19 -> 7+6+6`) the runner and the editor's Test share.
 */

import { MSG_DONE } from './constants.js';

export const MAX_BALLS_PER_PACKET = 9;
export const BALL_BYTES = 24;

/** `MSG_DONE` as bytes, matched byte-aligned (never by nibble-substring). */
export const DONE_BYTES = Uint8Array.from(MSG_DONE.match(/../g).map(h => parseInt(h, 16)));

function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (Array.isArray(data)) return Uint8Array.from(data);
    return null;
}

function writeBalls(bytes, offset, balls) {
    let at = offset;
    for (const ball of balls) {
        const src = toBytes(ball);
        if (src) bytes.set(src.length > BALL_BYTES ? src.subarray(0, BALL_BYTES) : src, at);
        at += BALL_BYTES;
    }
}

/**
 * A drill packet (0x81).
 *
 * `mode: 1` plays `repetitions` (1..255) passes of the balls; `mode: 3` is
 * endless and writes repetitions 0. With one ball, mode 1 and reps 1 this is
 * byte-for-byte the packet the app always sent.
 */
export function buildPacket(balls, { mode = 1, repetitions = undefined, reps = undefined } = {}) {
    const list = Array.isArray(balls) ? balls : [];
    const endless = mode === 3;
    const count = repetitions !== undefined ? repetitions : (reps !== undefined ? reps : 1);
    const playCount = endless ? 0 : Math.max(0, Math.min(255, Math.floor(Number(count) || 0)));

    const bytes = new Uint8Array(7 + list.length * BALL_BYTES);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, 0x81);
    view.setUint16(1, 4 + list.length * BALL_BYTES, true);
    view.setUint8(3, endless ? 3 : 1);
    view.setUint8(4, playCount);
    view.setUint8(5, 0);
    view.setUint8(6, 0);
    writeBalls(bytes, 7, list);
    return bytes;
}

/** A change-running-drill packet (0x84): the balls for the next repetition. */
export function buildChange(balls) {
    const list = Array.isArray(balls) ? balls : [];
    const bytes = new Uint8Array(3 + list.length * BALL_BYTES);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, 0x84);
    view.setUint16(1, list.length * BALL_BYTES, true);
    writeBalls(bytes, 3, list);
    return bytes;
}

/** `stop` / `pause` / `continue` are the same four-byte command with one byte. */
export function buildCommand(kind) {
    const code = kind === 'stop' ? 1 : kind === 'pause' ? 2 : kind === 'continue' ? 3 : 0;
    return new Uint8Array([0x80, 1, 0, code]);
}

/**
 * Split one round into consecutive packets of at most `max` balls, as evenly
 * as possible and preserving order: 10 -> [5,5], 19 -> [7,6,6].
 */
export function splitPackets(items, max = MAX_BALLS_PER_PACKET) {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return [];
    const cap = Math.max(1, Math.floor(Number(max) || MAX_BALLS_PER_PACKET));
    const packets = Math.ceil(list.length / cap);
    const base = Math.floor(list.length / packets);
    const extra = list.length % packets;
    const out = [];
    let at = 0;
    for (let i = 0; i < packets; i++) {
        const size = base + (i < extra ? 1 : 0);
        out.push(list.slice(at, at + size));
        at += size;
    }
    return out;
}

/**
 * Parse a ball report from `data`, or null when this notification is not one.
 * A DataView's byteOffset/byteLength are respected, which is what makes a
 * notification carrying a slice of a larger buffer safe.
 */
export function parseBallReport(data) {
    const bytes = toBytes(data);
    if (!bytes || bytes.length < 11) return null;
    if (bytes[0] !== 0x00 || bytes[1] !== 0x05 || bytes[2] !== 0x07 || bytes[3] !== 0x00) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
        seconds: view.getUint16(4, true),
        repetition: view.getUint16(6, true),
        count: view.getUint16(8, true),
        position: bytes[10]
    };
}

/** Where `MSG_DONE` starts in `data`, byte-aligned, or -1. */
export function findDone(data) {
    const bytes = toBytes(data);
    if (!bytes) return -1;
    const last = bytes.length - DONE_BYTES.length;
    for (let i = 0; i <= last; i++) {
        let hit = true;
        for (let j = 0; j < DONE_BYTES.length; j++) {
            if (bytes[i + j] !== DONE_BYTES[j]) { hit = false; break; }
        }
        if (hit) return i;
    }
    return -1;
}

/** True when a notification carries MSG_DONE, matched on byte boundaries. */
export function containsDone(data) {
    return findDone(data) !== -1;
}

/**
 * Throws planned by a list of packed balls: each ball's own reps field
 * (uint32 LE at byte 20), at least one throw per ball.
 */
export function plannedThrows(packedBalls) {
    const list = Array.isArray(packedBalls) ? packedBalls : [];
    let total = 0;
    for (const ball of list) {
        const bytes = toBytes(ball);
        let reps = 1;
        if (bytes && bytes.length >= BALL_BYTES) {
            const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(20, true);
            if (Number.isFinite(n) && n >= 1) reps = Math.floor(n);
        }
        total += reps;
    }
    return total;
}
