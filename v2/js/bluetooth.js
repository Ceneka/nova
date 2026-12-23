import { SERVICE_UUID, UUID_S, UUID_N, UUID_W, SALT } from './constants.js';
import { log, showToast, MD5, clamp } from './utils.js';
import { handleDone, handleBallReport } from './runner.js';
import { containsDone, parseBallReport } from './packets.js';
import { startSession } from './state.js'; // <--- ADDED IMPORT
// Aliased: state.js already has a startSession() that snapshots the counters
// for the summary modal. These two are the start/end of the *stored* training
// session, and they happen at exactly the same two moments.
import { beginSession as beginStatsSession, endSession as endStatsSession } from './stats.js';
import { t } from './i18n.js';

export const bleState = {
    isConnected: false,
    isConnecting: false,
    // UI-facing lifecycle: disconnected | picking | connecting |
    // authenticating | ready | error
    phase: 'disconnected',
    statusText: t('status.disconnected'),
    device: null,
    writeChar: null,
    handshakeState: "disconnected"
};

let writeLock = Promise.resolve();
let watchdog = null;
let teardownExpected = false;

// The robot is chatty but not instant. Every stage gets a deadline so a hung
// connection reports itself instead of leaving the user staring at a button
// that appears to do nothing.
let CONNECT_TIMEOUT = 12000;
let HANDSHAKE_TIMEOUT = 10000;

// How long a known device gets to prove it is advertising before the connect is
// attempted anyway. Short on purpose: it can only shorten a reconnect, and a
// number big enough to notice would make "Connect" feel slower than the picker.
let ADVERTISE_WAIT = 600;

/**
 * iPhone/iPad Safari (and Bluefy, which runs on its engine) reports UUIDs in
 * upper case and needs a breath after enabling notifications before the
 * greeting byte goes out. Nothing else waits.
 */
const IOS_START_DELAY = 300;
function isIOS() {
    if (typeof navigator === 'undefined') return false;
    const ua = String(navigator.userAgent || '');
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    // iPadOS 13+ reports a Macintosh UA with touch points.
    return /Macintosh|MacIntel/i.test(ua) && Number(navigator.maxTouchPoints) > 1;
}

function sameUuid(a, b) {
    return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

/** Test seam so the watchdog can be exercised without a 10s wait. */
export function setConnectTimeouts(connectMs, handshakeMs) {
    if (connectMs > 0) CONNECT_TIMEOUT = connectMs;
    if (handshakeMs > 0) HANDSHAKE_TIMEOUT = handshakeMs;
}

/** Test seam for the advertisement wait, in the same spirit as the timeouts. */
export function setAdvertiseWait(ms) {
    if (Number(ms) >= 0) ADVERTISE_WAIT = Number(ms);
}

/* --- the robot this phone already knows ------------------------------------
   Chrome remembers the grant for a device the user picked, so
   navigator.bluetooth.getDevices() can hand it back without a picker. That is
   worth a whole system dialog per session; it is also the only part of this
   app whose behaviour depends on an experimental API, so everything about it
   that can fail, may: absent API, no stored id, a device that is off, a GATT
   failure. All of those fall through to the picker rather than to an error. */

const LAST_ROBOT_KEY = 'nova_last_robot';

function rememberedRobotId() {
    try {
        return localStorage.getItem(LAST_ROBOT_KEY) || null;
    } catch {
        return null;
    }
}

/** Called once the handshake is done, not when the device is picked: a device
    that never authorised is not a robot to reconnect to. */
function rememberRobot(device) {
    try {
        if (device && device.id) localStorage.setItem(LAST_ROBOT_KEY, device.id);
    } catch {
        // A device id is worth less than a working handshake.
    }
}

/**
 * Give the known device a moment to advertise.
 *
 * Resolves true as soon as one is heard, false on the timeout, on a browser
 * without the API, or if watchAdvertisements() refuses. Not hearing an
 * advertisement is NOT evidence the robot is off (a robot already connected is
 * not advertising), so this only ever shortens the wait - it never refuses the
 * attempt.
 */
function waitForAdvertisement(device) {
    if (!device || typeof device.watchAdvertisements !== 'function') return Promise.resolve(false);

    return new Promise((resolve) => {
        let settled = false;
        const finish = (heard) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { device.removeEventListener?.('advertisementreceived', onAd); } catch { /* gone */ }
            if (!heard && typeof device.unwatchAdvertisements === 'function') {
                try { device.unwatchAdvertisements()?.catch?.(() => {}); } catch { /* gone */ }
            }
            resolve(heard);
        };
        const onAd = () => finish(true);
        const timer = setTimeout(() => finish(false), ADVERTISE_WAIT);

        try {
            device.addEventListener('advertisementreceived', onAd);
            // watchAdvertisements() resolves when WATCHING starts, not when the
            // device is heard, which is why the event above is the signal.
            Promise.resolve(device.watchAdvertisements()).catch(() => finish(false));
        } catch {
            finish(false);
        }
    });
}

/** The remembered device, if the browser still has the grant for it. */
async function knownDevice() {
    const bluetooth = typeof navigator !== 'undefined' ? navigator.bluetooth : null;
    if (!bluetooth || typeof bluetooth.getDevices !== 'function') return null;

    const id = rememberedRobotId();
    if (!id) return null;

    let devices;
    try {
        devices = await bluetooth.getDevices();
    } catch {
        return null;
    }
    if (!Array.isArray(devices)) return null;

    const device = devices.find(d => d && d.id === id) || null;
    if (!device) return null;

    await waitForAdvertisement(device);
    return device;
}

/** The one place the visible lifecycle changes, and it announces itself. */
function setPhase(phase, statusText) {
    bleState.phase = phase;
    bleState.statusText = statusText;
    bleState.isConnected = phase === 'ready';
    bleState.isConnecting = phase === 'picking' || phase === 'connecting' || phase === 'authenticating';
    document.dispatchEvent(new CustomEvent('connection-changed', { detail: { phase } }));
}

function startWatchdog(ms, message) {
    clearWatchdog();
    watchdog = setTimeout(() => failConnect(message), ms);
}

function clearWatchdog() {
    if (watchdog) clearTimeout(watchdog);
    watchdog = null;
}

/** Turn a GATT failure into something a player can act on. */
function describeConnectError(e) {
    const msg = (e && e.message) || String(e);
    if (/already connected/i.test(msg)) {
        return t('ble.alreadyConnected');
    }
    if (/NotFoundError/i.test(e && e.name)) {
        return t('ble.notNova');
    }
    if (/write channel|notify channel|service/i.test(msg)) {
        return t('ble.noService');
    }
    return t('ble.generic', { reason: msg });
}

/** Put the radio and the module state back without telling the user anything. */
function dropLink() {
    clearWatchdog();
    // The flag is set only when a disconnect is actually requested, and it is
    // consumed where the EVENT arrives (onDisconnect), never here.
    // `gattserverdisconnected` is delivered from a queued task - the Web
    // Bluetooth spec fires it after `disconnect()` returns - so clearing it
    // synchronously made every teardown look unexpected: a failed connect
    // announced `robot-link-lost` and replaced its own explanation with
    // "Disconnected".
    try {
        if (bleState.device && bleState.device.gatt && bleState.device.gatt.connected) {
            teardownExpected = true;
            bleState.device.gatt.disconnect();
        }
    } catch {
        // The link was already gone, so no event is coming to consume it.
        teardownExpected = false;
    }

    bleState.device = null;
    bleState.writeChar = null;
    bleState.handshakeState = 'disconnected';
}

function failConnect(message) {
    dropLink();

    log("Connect Error: " + message);
    setPhase('error', t('status.failed'));
    showToast(message);
}

/**
 * Bring up GATT and the handshake on one device.
 *
 * Returns null once the first handshake packet is away, or the error, and says
 * nothing to the user either way: connectDevice() decides whether a failure is
 * fatal (the user picked this device) or worth one retry through the picker (a
 * remembered device that turned out to be off).
 */
async function linkDevice(device) {
    device.addEventListener('gattserverdisconnected', onDisconnect);
    bleState.device = device;
    bleState.handshakeState = 'disconnected';

    setPhase('connecting', t('status.connecting'));
    startWatchdog(CONNECT_TIMEOUT, t('ble.noAnswer'));

    try {
        const server = await device.gatt.connect();
        const service = await server.getPrimaryService(UUID_S);
        const chars = await service.getCharacteristics();

        // Subscribe listeners BEFORE enabling notifications. The robot pushes
        // its serial the moment notifications switch on, so a listener
        // registered after the await loses that packet and the handshake can
        // never start - which looks exactly like "nothing happened".
        let notifyChar = null;
        let writeChar = null;
        for (const c of chars) {
            if (sameUuid(c.uuid, UUID_N)) {
                c.addEventListener('characteristicvaluechanged', onNotify);
                notifyChar = c;
            } else if (sameUuid(c.uuid, UUID_W)) {
                writeChar = c;
            }
        }

        if (!writeChar) throw new Error('robot exposed no write channel');
        if (!notifyChar) throw new Error('robot exposed no notify channel');
        bleState.writeChar = writeChar;

        // Arm the state machine BEFORE subscribing. The robot may push its
        // serial the instant notifications are enabled, and a packet handled
        // while handshakeState is still "disconnected" matches no branch and
        // is thrown away - the same "nothing happened" symptom.
        bleState.handshakeState = "handshake";
        setPhase('authenticating', t('status.authorising'));
        startWatchdog(HANDSHAKE_TIMEOUT, t('ble.noAuthorise'));

        await notifyChar.startNotifications();
        if (isIOS()) {
            await new Promise(resolve => setTimeout(resolve, IOS_START_DELAY));
            // The greeting can arrive during the wait and move the state on;
            // a second 0x07 then would restart a handshake already in flight.
            if (bleState.handshakeState !== 'handshake') return null;
        }
        await sendPacket([0x07, 0, 0, 0]); // Start handshake
        return null;
    } catch (e) {
        dropLink();
        return e || new Error('connect failed');
    }
}

export async function connectDevice() {
    if (bleState.isConnected || bleState.isConnecting) return;

    setPhase('picking', t('status.picking'));
    log("Scanning...");

    const bluetooth = typeof navigator !== 'undefined' ? navigator.bluetooth : null;
    if (!bluetooth || typeof bluetooth.requestDevice !== 'function') {
        // Every iOS browser lands here. "Pick your robot…" would be a spinner
        // for a picker that does not exist.
        failConnect(t('ble.unsupported'));
        return;
    }

    // 1. The robot we connected to last time, if this browser still remembers
    //    the grant. No picker, no dialog - one tap.
    const known = await knownDevice();
    if (known) {
        log("Reconnecting to the last robot");
        const error = await linkDevice(known);
        if (!error) return;

        // Off, out of range, or held by another tab. Falling back to the picker
        // is what the user would have done next anyway, and it is the only way
        // to reach a different robot.
        log("Reconnect failed: " + ((error && error.message) || error));
        setPhase('picking', t('status.picking'));
    }

    // 2. The picker.
    let device;
    try {
        device = await bluetooth.requestDevice({
            filters: [{ services: [SERVICE_UUID] }],
            optionalServices: [UUID_S]
        });
    } catch (e) {
        clearWatchdog();
        // Dismissing the chooser is a normal thing to do, not a failure.
        if (e && e.name === 'NotFoundError') {
            log("Device picker dismissed");
            setPhase('disconnected', t('status.disconnected'));
        } else {
            failConnect(t('ble.pickerFailed'));
        }
        return;
    }

    const error = await linkDevice(device);
    if (error) failConnect(describeConnectError(error));
}

export function disconnectDevice() {
    // Set just before the disconnect() that will fire the event; onDisconnect()
    // is what clears it, because that event is a later task.
    try {
        if (bleState.device && bleState.device.gatt && bleState.device.gatt.connected) {
            teardownExpected = true;
            bleState.device.gatt.disconnect();
        }
    } catch {
        teardownExpected = false;
    }
}

function onDisconnect() {
    clearWatchdog();
    // Consume the flag HERE, not at the call sites: this event is delivered
    // from a queued task, so a synchronous reset meant it was never seen.
    const expected = teardownExpected;
    teardownExpected = false;
    // Every path that ends a connection funnels through here, including an
    // unexpected drop, so this is the one place the session has to be sealed.
    // It is a no-op when no session was ever opened (a failed connect). The
    // training clock gets a chance to bank a running stretch BEFORE the active
    // session is moved into the log, or a drop mid-drill would lose it.
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('session-ending'));
    endStatsSession();
    bleState.device = null;
    bleState.writeChar = null;
    bleState.handshakeState = 'disconnected';

    if (expected) {
        // A teardown we started. It is a plain "Disconnected" only when there
        // was a live link to tear down; a failed connect has already put its
        // own explanation on screen, and rewriting the phase here (with the
        // one shared toast) replaced "the robot did not finish authorising"
        // with "Disconnected", which is what sent users tapping Connect again
        // with nothing to act on.
        if (bleState.phase === 'ready') setPhase('disconnected', t('status.disconnected'));
        return;
    }

    log("Disconnected");
    showToast(t('status.disconnected'));
    setPhase('disconnected', t('status.disconnected'));
    // The one announcement an unexpected drop makes to the rest of the app.
    // `runner.js` listens and shows a terminal state instead of a drill that
    // looks alive and sends nothing. Deliberately an event and not an import:
    // runner.js already imports this module, so importing it back is a cycle.
    document.dispatchEvent(new CustomEvent('robot-link-lost'));
}

/** The write method this characteristic supports, preferring acknowledged writes. */
function writerFor(char) {
    if (!char) return null;
    const props = char.properties || {};
    if (props.write && typeof char.writeValueWithResponse === 'function') {
        return (value) => char.writeValueWithResponse(value);
    }
    if (props.writeWithoutResponse && typeof char.writeValueWithoutResponse === 'function') {
        return (value) => char.writeValueWithoutResponse(value);
    }
    if (typeof char.writeValue === 'function') return (value) => char.writeValue(value);
    return null;
}

export function sendPacket(data) {
    if(!bleState.writeChar) return Promise.reject("No Write Char");
    const arr = new Uint8Array(data);
    // The queue must survive its own failures. `writeLock.then(...)` on a
    // rejected promise stays rejected, so one send with no write channel used
    // to poison every later packet - including the stop command after a drop.
    const send = () => {
        if (!bleState.writeChar) return false;
        try {
            const write = writerFor(bleState.writeChar);
            if (!write) return false;
            return Promise.resolve(write(arr))
                .catch(e => log("TX Error: " + e));
        } catch (e) {
            // A synchronous throw from a disconnected characteristic must not
            // leave the queue rejected either.
            log("TX Error: " + e);
            return false;
        }
    };
    writeLock = writeLock.then(send, send);
    return writeLock;
}

function onNotify(e) {
    const value = e.target && e.target.value;
    if (!value) return;
    // A notification's DataView may be a window into a larger buffer; only
    // its own byteOffset/byteLength are the packet.
    const bytes = ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value);

    // Handshake Sequence
    if(bleState.handshakeState === "handshake") {
        const td = new TextDecoder();
        const str = td.decode(bytes);
        if(str.length > 18) {
            const serial = str.slice(6,18);
            const code = str.slice(18);
            let hashme = serial;
            for(let i=0; i<serial.length; i++) hashme += SALT[serial.charCodeAt(i)%0x24];
            hashme += code;
            const hash = MD5(hashme);
            const resp = new Uint8Array(3+hash.length);
            resp.set([0x08,0x20,0,0]);
            resp.set(new TextEncoder().encode(hash),3);
            sendPacket(resp);
            bleState.handshakeState = "auth_1";
        }
    } 
    else if(bleState.handshakeState === "auth_1") { sendPacket([1,0,0]); bleState.handshakeState = "auth_2"; }
    else if(bleState.handshakeState === "auth_2") { sendPacket([2,0,0]); bleState.handshakeState = "auth_3"; }
    else if(bleState.handshakeState === "auth_3") {
        sendPacket([0x80,1,0,0]);
        clearWatchdog();
        bleState.handshakeState = "ready";
        // The handshake is the moment the device becomes "the robot": a device
        // that answered the picker but never authorised is not something to
        // reconnect to without asking.
        rememberRobot(bleState.device);
        startSession(); // <--- ADDED: Capture stats snapshot on connect
        beginStatsSession(); // Open the stored training session (js/stats.js)
        log("Ready");
        showToast(t('status.connected'));
        setPhase('ready', t('status.connected'));
    }

    // A ball report counts throws and drives the round; DONE is byte-aligned.
    const report = parseBallReport(bytes);
    if (report) handleBallReport(report);
    if (containsDone(bytes)) {
        handleDone();
    }
}

// Data Packing Helper
export function packBall(us, ls, bh, dp, freq, reps) {
    const b = new ArrayBuffer(24), v = new DataView(b);
    us = clamp(us, 400, 7500); ls = clamp(ls, 400, 7500);
    const bh_f = (clamp(bh,-50,100)+50)/150*50-20;
    const dp_f = (clamp(dp,-10,10)+10)/20*44-22;
    const fr_f = (clamp(freq,0,100)/100)+0.5;
    
    v.setUint32(0, us, true); 
    v.setUint32(4, ls, true);
    v.setFloat32(8, bh_f, true); 
    v.setFloat32(12, dp_f, true);
    v.setFloat32(16, fr_f, true); 
    v.setUint32(20, reps, true);
    return new Uint8Array(b);
}