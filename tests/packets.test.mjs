/**
 * The wire format, with no browser and no robot: packet bytes, the even split,
 * ball-report parsing and the byte-aligned DONE matcher.
 *
 * Run with: node --test tests/*.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
    MAX_BALLS_PER_PACKET, BALL_BYTES, DONE_BYTES,
    buildPacket, buildChange, buildCommand, splitPackets,
    parseBallReport, containsDone, findDone, plannedThrows
} = await import('../v2/js/packets.js');
const { MSG_DONE } = await import('../v2/js/constants.js');

const ball = (fill) => Uint8Array.from({ length: 24 }, (_, i) => (fill + i) & 0xff);

test('a drill packet carries 0x81, length, mode, reps and the 24-byte balls', () => {
    const balls = [ball(1), ball(40)];
    const bytes = buildPacket(balls, { mode: 1, repetitions: 7 });
    assert.equal(bytes.length, 7 + 2 * BALL_BYTES);
    assert.equal(bytes[0], 0x81);
    assert.equal(bytes[1] | (bytes[2] << 8), 4 + 2 * BALL_BYTES);
    assert.equal(bytes[3], 1);
    assert.equal(bytes[4], 7);
    assert.equal(bytes[5], 0);
    assert.equal(bytes[6], 0);
    assert.deepEqual([...bytes.slice(7, 31)], [...balls[0]]);
    assert.deepEqual([...bytes.slice(31, 55)], [...balls[1]]);
});

test('one ball, one repetition is the packet the app always sent', () => {
    const bytes = buildPacket([ball(5)]);
    assert.equal(bytes.length, 31);
    assert.equal(bytes[0], 0x81);
    assert.equal(bytes[1] | (bytes[2] << 8), 28);
    assert.equal(bytes[3], 1);
    assert.equal(bytes[4], 1);
    assert.equal(bytes[5], 0);
    assert.equal(bytes[6], 0);
});

test('repetitions clamp to 0..255', () => {
    assert.equal(buildPacket([ball(0)], { mode: 1, repetitions: 0 })[4], 0);
    assert.equal(buildPacket([ball(0)], { mode: 1, repetitions: 999 })[4], 255);
    assert.equal(buildPacket([ball(0)], { mode: 1, repetitions: -2 })[4], 0);
});

test('endless mode is 0x03 with 0 repetitions', () => {
    const bytes = buildPacket([ball(2), ball(3)], { mode: 3, repetitions: 12 });
    assert.equal(bytes[3], 3);
    assert.equal(bytes[4], 0);
    assert.equal(bytes[1] | (bytes[2] << 8), 4 + 2 * BALL_BYTES);
});

test('0x84 carries only the next round: length = 24*n and no mode bytes', () => {
    const balls = [ball(9), ball(10), ball(11)];
    const bytes = buildChange(balls);
    assert.equal(bytes.length, 3 + 3 * BALL_BYTES);
    assert.equal(bytes[0], 0x84);
    assert.equal(bytes[1] | (bytes[2] << 8), 3 * BALL_BYTES);
    for (let i = 0; i < balls.length; i++) {
        assert.deepEqual([...bytes.slice(3 + i * 24, 3 + (i + 1) * 24)], [...balls[i]]);
    }
});

test('the three command bytes are stop, pause and continue', () => {
    assert.deepEqual([...buildCommand('stop')], [0x80, 1, 0, 1]);
    assert.deepEqual([...buildCommand('pause')], [0x80, 1, 0, 2]);
    assert.deepEqual([...buildCommand('continue')], [0x80, 1, 0, 3]);
});

test('the split is even and keeps every ball in order', () => {
    const seq = Array.from({ length: 20 }, (_, i) => i + 1);
    const sizes = (n) => splitPackets(seq.slice(0, n)).map(chunk => chunk.length);
    assert.deepEqual(sizes(1), [1]);
    assert.deepEqual(sizes(9), [9]);
    assert.deepEqual(sizes(10), [5, 5]);
    assert.deepEqual(sizes(11), [6, 5]);
    assert.deepEqual(sizes(18), [9, 9]);
    assert.deepEqual(sizes(19), [7, 6, 6]);
    assert.deepEqual(sizes(20), [7, 7, 6]);
    assert.deepEqual(splitPackets(seq), [seq.slice(0, 7), seq.slice(7, 14), seq.slice(14)]);
    assert.equal(MAX_BALLS_PER_PACKET, 9);
    assert.deepEqual(splitPackets([]), []);
});

test('a ball report parses the cumulative count and repetition at its offsets', () => {
    const bytes = new Uint8Array(11);
    const view = new DataView(bytes.buffer);
    bytes.set([0x00, 0x05, 0x07, 0x00]);
    view.setUint16(4, 12, true);
    view.setUint16(6, 3, true);
    view.setUint16(8, 410, true);
    bytes[10] = 7;

    assert.deepEqual(parseBallReport(bytes), { seconds: 12, repetition: 3, count: 410, position: 7 });
    assert.equal(parseBallReport(bytes.subarray(0, 10)), null, 'too short is not a report');
    const wrong = bytes.slice();
    wrong[1] = 6;
    assert.equal(parseBallReport(wrong), null, 'wrong header is not a report');
    const longer = new Uint8Array(16);
    longer.set(bytes);
    assert.equal(parseBallReport(longer).count, 410, 'trailing bytes are fine');
});

test('a report read through a DataView respects its byteOffset and byteLength', () => {
    const backing = new Uint8Array(30).fill(0xaa);
    const at = 5;
    const report = new Uint8Array(11);
    const rv = new DataView(report.buffer);
    report.set([0x00, 0x05, 0x07, 0x00]);
    rv.setUint16(4, 100, true);
    rv.setUint16(6, 2, true);
    rv.setUint16(8, 9, true);
    report[10] = 4;
    backing.set(report, at);

    const view = new DataView(backing.buffer, at, report.length);
    assert.deepEqual(parseBallReport(view), { seconds: 100, repetition: 2, count: 9, position: 4 });
});

test('DONE is matched byte-aligned, wherever it sits in a notification', () => {
    assert.equal(DONE_BYTES.length, 7);
    assert.equal(DONE_BYTES.length, MSG_DONE.length / 2);
    assert.deepEqual([...DONE_BYTES], MSG_DONE.match(/../g).map(h => parseInt(h, 16)));
    assert.equal(containsDone(DONE_BYTES), true);
    assert.equal(findDone(Uint8Array.from([1, 2, ...DONE_BYTES, 9])), 2);
    assert.equal(containsDone(Uint8Array.from([...DONE_BYTES, 0])), true);

    // Its hex string contains MSG_DONE starting at a half-byte, which the old
    // hex.includes() accepted and a byte-aligned matcher must not.
    const shifted = Uint8Array.from([0xa0, 0x00, 0x20, 0x30, 0x00, 0x50, 0x10, 0x0f]);
    assert.equal(Buffer.from(shifted).toString('hex').includes(MSG_DONE), true);
    assert.equal(containsDone(shifted), false, 'DONE must start on a byte boundary');
    assert.equal(containsDone(new Uint8Array(7)), false);

    // A DataView with an offset is only its own bytes, not the backing buffer.
    const backing = new Uint8Array(20).fill(0);
    DONE_BYTES.forEach((b, i) => { backing[4 + i] = b; });
    assert.equal(containsDone(new DataView(backing.buffer, 4, 7)), true);
    assert.equal(containsDone(new DataView(backing.buffer, 5, 7)), false);
});

test('planned throws add each packed ball reps, minimum one', () => {
    const packed = (reps) => {
        const b = new Uint8Array(24);
        new DataView(b.buffer).setUint32(20, reps, true);
        return b;
    };
    assert.equal(plannedThrows([packed(1)]), 1);
    assert.equal(plannedThrows([packed(3), packed(2)]), 5);
    assert.equal(plannedThrows([packed(0), packed(1)]), 2, 'zero still counts as one throw');
    assert.equal(plannedThrows([]), 0);
});
