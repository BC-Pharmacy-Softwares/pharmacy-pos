/**
 * clover-local-pay / server.js  (Network Pay Display — WebSocket)
 *
 * Connects to the Clover device via WebSocket (Network Pay Display app).
 * No OAuth token needed — pairs with a 6-digit code shown on the device screen.
 *
 * Setup:
 *   1. On Clover: open "Network Pay Display" app → press Start
 *   2. Copy .env.example → .env, set CLOVER_DEVICE_IP
 *   3. npm start
 *   4. In POS Settings → Card Terminal → click "Pair with Device"
 */

'use strict';

const fs        = require('fs');
const path      = require('path');

/* Where the device settings and the pairing token live. The app passes a folder
   in userData: this folder is inside the install directory, which every update
   deletes — so each new version used to forget the terminal and its pairing. */
const DATA_DIR = process.env.CLOVER_DATA_DIR || __dirname;

require('dotenv').config({ path: path.join(DATA_DIR, '.env') });

const express   = require('express');
const WebSocket = require('ws');

// A log with no times cannot answer "what happened this morning?"
for (const level of ['log', 'error']) {
  const write = console[level].bind(console);
  console[level] = (...args) => write(new Date().toISOString(), ...args);
}

/* Never outlive the POS. An orphaned bridge keeps the port and the terminal, so
   the next launch's bridge cannot start and the till talks to the stale one. */
if (process.send) process.on('disconnect', () => process.exit(0));

const { v4: uuidv4 } = require('uuid');

const {
  CLOVER_DEVICE_IP,
  CLOVER_DEVICE_PORT = '12345',
  CLOVER_POS_ID      = 'PharmacyPOS',
  PORT               = '3001',
} = process.env;

// Clover card entry method constants.
// Source: clover-android-sdk Intents.java + remote-pay-cloud CardEntryMethods.
//
// The value is THREE masks OR'd together — not a simple 4-bit flag:
//   bits 0-3   base methods            mag=1  chip=2  tap=4  manual=8
//   bits 8-11  KIOSK-mode mask         mag=256 chip=512 tap=1024 manual=2048
//   bit  15    KIOSK_MASK_SUPPLIED     32768  ("a kiosk mask is present")
//
// Network Pay Display runs the terminal in customer-facing (kiosk) mode, so the
// device reads the KIOSK mask. Send the base bit alone (e.g. 8 for manual) and
// bit 15 is absent → the device discards the whole mask and falls back to its
// own defaults, which do NOT include manual entry. That was the "manual entry
// screen never appears" bug: always send base | kiosk | 32768.
const KIOSK_MASK_SUPPLIED = 1 << 15;                       // 32768
const _entry = (base, kiosk) => base | kiosk | KIOSK_MASK_SUPPLIED;

const CLOVER_CARD_ENTRY = {
  MAG:     _entry(1,  256),   // 33025 — swipe
  ICC:     _entry(2,  512),   // 33282 — chip/insert
  NFC:     _entry(4, 1024),   // 33796 — tap/contactless
  MANUAL:  _entry(8, 2048),   // 34824 — keyed card number entry
  DEFAULT: _entry(7, 1792),   // 34567 — swipe + chip + tap (no manual)
  ALL:     _entry(15, 3840),  // 36623 — swipe + chip + tap + manual
};

/* Accept any card-entry value and return one the device will actually honour:
   derive the KIOSK mask from the base bits and set the supplied-flag. */
function normalizeCardEntry(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return CLOVER_CARD_ENTRY.ALL;
  const base = v & 0b1111;                       // mag/chip/tap/manual
  if (!base) return CLOVER_CARD_ENTRY.ALL;
  return _entry(base, base << 8);
}

if (!CLOVER_DEVICE_IP) {
  console.log('[clover] CLOVER_DEVICE_IP not set — starting in offline mode (payment terminal not connected).');
  console.log('[clover] Configure the device IP in Settings → Card Terminal, then restart.');
  // Start Express anyway so the POS can detect service is running (just not connected to device)
  const app = require('express')();
  app.use((req, res, next) => { res.setHeader('Access-Control-Allow-Origin','*'); res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS'); if(req.method==='OPTIONS'){res.sendStatus(204);return;} next(); });
  app.use(require('express').json());
  app.get('/clover/ping',    (_, res) => res.json({ ok: false, status: 'not_configured', message: 'CLOVER_DEVICE_IP not set in .env' }));
  app.post('/clover/sale',   (_, res) => res.status(503).json({ ok: false, message: 'Clover device IP not configured.' }));
  app.all('*',               (_, res) => res.status(503).json({ ok: false, message: 'Clover not configured.' }));
  app.listen(parseInt(PORT||3001), () => console.log(`[clover] Offline mode — listening on port ${PORT||3001}`));
  return;
}

const WSS_URL     = `wss://${CLOVER_DEVICE_IP}:${CLOVER_DEVICE_PORT}/remote_pay`;
const TOKEN_FILE  = path.join(DATA_DIR, '.clover-token');
const APP_ID          = 'com.pharmacypos.register';
// packageName expected by the Clover Network Pay Display WebSocket router.
// From Clover SDK source (WebSocketCloverDeviceConfiguration.getMessagePackageName):
// uses underscore between 'remote' and 'protocol' — NOT the same as the device's own
// broadcast app package (which uses dots). This is a routing tag, not an Android pkg name.
const MSG_PACKAGE     = 'com.clover.remote_protocol_broadcast.app';

// ── State ─────────────────────────────────────────────────────────────────

let ws                  = null;
let pairingStatus       = 'disconnected'; // disconnected | connecting | awaiting_code | paired | ready
let pairingCodeToShow   = null;  // 4-digit code sent by device for user to enter ON the Clover
let authToken           = null;
let pendingPairCb       = null;  // {resolve, reject} waiting for PAIRING_RESPONSE
let pendingSale         = null;  // {resolve, reject, timer}
let pendingRefund       = null;  // {resolve, reject, timer}
let reconnectTimer      = null;

// ── Keeping the connection alive ──────────────────────────────────────────

const HEARTBEAT_MS   = 5_000;    // ping the terminal this often
const DEAD_AFTER_MS  = 20_000;   // nothing heard for this long = the link is dead
const HANDSHAKE_MS   = 10_000;   // give up on one connection attempt
const PAIR_REPLY_MS  = 20_000;   // connected, but no answer to our saved pairing
const RETRY_MIN_MS   = 2_000;
const RETRY_MAX_MS   = 10_000;
const READY_WAIT_MS  = 15_000;   // how long a sale waits for a reconnect

let lastHeard          = 0;      // when the terminal last sent anything, pongs included
let deviceAnswersPings = false;  // only trust silence from a device that has ever ponged
let pairedAt           = 0;
let retryCount         = 0;
let lastError          = null;   // why we are not connected, in words for the till
let starting           = null;   // a sale/refund waiting for the link: { cancelled }

const isLinked = () => pairingStatus === 'ready' || pairingStatus === 'paired';
const delay    = ms => new Promise(r => setTimeout(r, ms));

// ── Token persistence ─────────────────────────────────────────────────────

function loadToken() {
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      authToken = fs.readFileSync(TOKEN_FILE, 'utf8').trim() || null;
      if (authToken) console.log('[clover] Saved pairing token loaded.');
    }
  } catch (_) {}
}

function saveToken(token) {
  authToken = token;
  try {
    fs.writeFileSync(TOKEN_FILE, token, 'utf8');
    console.log('[clover] Pairing token saved.');
  } catch (e) {
    console.error('[clover] Could NOT save the pairing token — it will have to be paired again:', e.message);
  }
}

function clearToken() {
  authToken = null;
  try { fs.unlinkSync(TOKEN_FILE); } catch (_) {}
}

// ── WebSocket helpers ─────────────────────────────────────────────────────

function wsSend(method, payload = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  const msg = {
    id:          uuidv4(),
    type:        'MSG_REQUEST',
    packageName: MSG_PACKAGE,   // from Clover SDK: com.clover.remote_protocol_broadcast.app
    method,
    version:     1,
    payload:     JSON.stringify(payload),
  };
  console.log('[clover] → sending', method);
  ws.send(JSON.stringify(msg));
  return true;
}

/* Keep trying for as long as the POS is open. Until 2.1.70 a FAILED attempt was
   never followed by another one: a terminal that was asleep or off when the POS
   started, or that stayed away longer than 5 seconds, was lost until the app was
   restarted. */
function scheduleReconnect(ms) {
  if (reconnectTimer) return;
  if (ms == null) ms = Math.min(RETRY_MIN_MS * 2 ** Math.min(retryCount, 10), RETRY_MAX_MS);
  retryCount++;
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, ms);
}

function stopReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
}

/* The link went away with a card in progress. Nobody here knows whether it was
   charged, so say that rather than inviting a second attempt. */
function failPending() {
  const fail = (p, what) => {
    clearTimeout(p.timer);
    p.reject(Object.assign(
      new Error(`The connection to the Clover dropped during the ${what}. Look at the Clover before ` +
                `trying again — the ${what} may have gone through.`),
      { code: 'DISCONNECTED' }));
  };
  const sale = pendingSale, refund = pendingRefund;
  pendingSale = pendingRefund = null;
  if (sale)   fail(sale, 'payment');
  if (refund) fail(refund, 'refund');
}

/* Abandon the current socket. `ws` is cleared first, so the old socket's late
   'close' event cannot touch the connection that replaces it. */
function dropSocket() {
  const old = ws;
  ws = null;
  pairingStatus = 'disconnected';
  stopReconnect();
  failPending();
  if (old) old.terminate();
}

function explainError(err) {
  const text = `${err.code || ''} ${err.message || ''}`;
  if (/ECONNREFUSED/.test(text)) {
    return `The Clover at ${CLOVER_DEVICE_IP} is on, but Network Pay Display is not running. Open it on the Clover and tap Start.`;
  }
  if (/EHOSTUNREACH|ENETUNREACH|EHOSTDOWN|ETIMEDOUT|timed out/i.test(text)) {
    return `No answer from the Clover at ${CLOVER_DEVICE_IP}. Check it is awake and on the network, and that the IP shown on its Network Pay Display screen is still ${CLOVER_DEVICE_IP}.`;
  }
  return `Could not connect to the Clover at ${CLOVER_DEVICE_IP}: ${err.message}`;
}

function connect() {
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  stopReconnect();

  pairingStatus = 'connecting';
  // Retries run all night; log the first few, then only now and then.
  const chatty = retryCount < 3 || retryCount % 60 === 0;
  if (chatty) console.log(`[clover] Connecting to ${WSS_URL}` + (retryCount ? ` (retry ${retryCount})` : ''));

  let opened    = false;
  let pairTimer = null;
  const sock = ws = new WebSocket(WSS_URL, {
    rejectUnauthorized: false,   // Clover uses a self-signed cert on the local network
    handshakeTimeout:   HANDSHAKE_MS,
  });

  const heard = () => { lastHeard = Date.now(); clearTimeout(pairTimer); };

  sock.on('open', () => {
    if (sock !== ws) return;
    opened    = true;
    lastHeard = Date.now();
    lastError = null;
    console.log('[clover] Connected — sending PAIRING_REQUEST');
    // Use wsSend so PAIRING_REQUEST gets the same packageName as all other messages
    wsSend('PAIRING_REQUEST', {
      applicationId:        APP_ID,
      name:                 CLOVER_POS_ID,
      serialNumber:         CLOVER_POS_ID,
      authenticationToken:  authToken || null,
      supportsShowOnDevice: true,
    });
    /* A half-awake terminal can accept the connection and then say nothing. Only
       with a saved token: a first pairing waits on somebody typing the manager
       password, which must not be cut short. */
    if (authToken) {
      pairTimer = setTimeout(() => {
        if (sock !== ws) return;
        console.log('[clover] No answer to the saved pairing — reconnecting.');
        lastError = 'The Clover accepted the connection but did not answer. Restart Network Pay Display on it.';
        dropSocket();
        scheduleReconnect();
      }, PAIR_REPLY_MS);
    }
  });

  sock.on('pong', () => {
    if (sock !== ws) return;
    deviceAnswersPings = true;
    heard();
  });

  sock.on('message', (raw) => {
    if (sock !== ws) return;
    heard();
    const text = raw.toString('utf8');
    let msg;
    try { msg = JSON.parse(text); } catch (_) { return; }
    // Clover's envelope opens with a run of null fields (asyncInfo, attachment,
    // attachmentEncoding …), so a 300-char cap spent the whole budget on
    // boilerplate and cut off the payload — and often the method too, which made
    // the log useless for diagnosing a card fault (CLAUDE.md 1.4.13).
    if (msg.method !== 'ACK') {
      // Redacted: this log is meant to be safe to send for support.
      const safe = JSON.stringify(redactForLog(msg));
      console.log(`[clover] RAW ← method=${msg.method || '?'} ` +
                  (safe.length > 8000 ? safe.substring(0, 8000) + '…[truncated]' : safe));
    }
    // Clover sends payload as a JSON string — parse it
    let payload = msg.payload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (_) {}
    }
    handleMessage(msg.method, payload || {});
  });

  sock.on('close', () => {
    clearTimeout(pairTimer);
    if (sock !== ws) return;             // replaced already; not ours to report
    const was = pairingStatus;
    ws = null;
    pairingStatus = 'disconnected';
    if (opened) {
      console.log('[clover] WebSocket closed.');
      if (authToken) lastError = lastError || 'The Clover closed the connection. Reconnecting…';
    }
    failPending();
    if (was === 'awaiting_code') {
      console.log('[clover] Waiting for code to be entered on Clover screen — reconnecting in 8s…');
      scheduleReconnect(8000);
    } else if (authToken || !opened || was === 'paired' || was === 'ready') {
      scheduleReconnect();
    }
    // Otherwise an unpaired terminal answered and turned us away. Retrying would
    // put the pairing prompt back on its screen over and over.
  });

  sock.on('error', err => {
    if (sock !== ws) return;
    lastError = explainError(err);
    if (chatty) console.error('[clover] WS error:', err.message);
    // 'close' fires after 'error', so reconnect is handled there
  });
}

/* A terminal that sleeps or drops off Wi-Fi does not close the connection — it
   just goes quiet, and the till went on believing it was ready until a sale had
   waited 90 seconds. Never cuts the link while a card is in progress. */
function heartbeat() {
  if (!isLinked() || !ws || ws.readyState !== WebSocket.OPEN) return;
  if (deviceAnswersPings && !pendingSale && !pendingRefund && Date.now() - lastHeard > DEAD_AFTER_MS) {
    console.log('[clover] The terminal has gone quiet — reconnecting.');
    lastError = `The Clover at ${CLOVER_DEVICE_IP} stopped answering. Reconnecting…`;
    dropSocket();
    scheduleReconnect();
    return;
  }
  ws.ping();
}

// Is the terminal really there right now, not just "connected" on paper?
async function linkAnswers() {
  if (!isLinked() || !ws || ws.readyState !== WebSocket.OPEN) return false;
  if (!deviceAnswersPings || Date.now() - lastHeard < 3000) return true;
  const before = lastHeard;
  ws.ping();
  for (let i = 0; i < 25; i++) {
    await delay(100);
    if (lastHeard !== before) return isLinked();
  }
  return false;
}

/* Used before anything is sent to the terminal, so a dead link costs a few
   seconds of reconnecting instead of a failed sale. Nothing has been charged at
   this point, so reconnecting is always safe. */
async function ensureReady(ticket = {}) {
  if (await linkAnswers()) return true;
  if (ticket.cancelled) return false;
  if (isLinked()) dropSocket();
  if (pairingStatus === 'awaiting_code') return false;
  if (!authToken) loadToken();
  if (!authToken) return false;          // never paired: only Pair can fix that
  connect();

  const until = Date.now() + READY_WAIT_MS;
  while (Date.now() < until && !ticket.cancelled) {
    if (pairingStatus === 'ready') return true;
    if (pairingStatus === 'paired' && Date.now() - pairedAt > 3000) return true;
    if (pairingStatus === 'awaiting_code') return false;
    await delay(100);
  }
  return isLinked() && !ticket.cancelled;
}

function notReadyMessage() {
  if (pairingStatus === 'awaiting_code') {
    return `The Clover is asking to be paired again. Enter ${pairingCodeToShow} on the Clover, or go to Settings → Card Terminal.`;
  }
  // Reachability first: "not paired" sends staff to a button that cannot work
  // while the terminal is not answering at all.
  if (lastError) return lastError;
  if (!authToken) return 'The Clover is not paired. Go to Settings → Card Terminal and press Pair with Device.';
  return `No answer from the Clover at ${CLOVER_DEVICE_IP}.`;
}

/* Shared front half of a sale and a refund. Returns true when the terminal is
   ready and the request is still wanted; otherwise it has already replied. */
async function claimTerminal(res) {
  if (pendingSale || pendingRefund || starting) {
    res.status(409).json({ ok: false, message: 'A transaction is already in progress on the terminal.' });
    return false;
  }
  const ticket = starting = { cancelled: false };
  // The cashier gave up while we were reconnecting: the card must not be asked for.
  res.on('close', () => { if (!res.writableEnded) ticket.cancelled = true; });
  let ready = false;
  try { ready = await ensureReady(ticket); }
  finally { if (starting === ticket) starting = null; }
  if (ticket.cancelled) {
    res.status(422).json({ ok: false, code: 'CANCELLED_BY_POS', message: 'Cancelled by POS.' });
    return false;
  }
  if (!ready) {
    res.status(503).json({ ok: false, code: 'NOT_PAIRED', message: notReadyMessage() });
    return false;
  }
  return true;
}

// ── Incoming message handler ──────────────────────────────────────────────

/* ── Card / auth details for the customer receipt ─────────────────────────
   Clover's Network Pay Display serialises its payment payload differently from
   the Android SDK's Payment/CardTransaction model, and the shape varies by
   firmware. 1.4.11 read only `payment.cardTransaction.*`; when the terminal put
   those fields anywhere else the result was null and the receipt printed no card
   block at all (CLAUDE.md 1.4.12). So: try the documented location first, then
   search the whole payload for the same fields by name.

   NEVER captured, wherever they appear: the full PAN, first6, track data, CVV,
   PIN or expiry. Only the LAST 4 digits are taken, so nothing here is protected
   cardholder data under PCI DSS.
   ───────────────────────────────────────────────────────────────────────── */

// Key names we refuse to read or log, matched after normalising to lowercase
// alphanumerics (so "card_number", "cardNumber" and "CARD-NUMBER" all match).
const FORBIDDEN_KEYS = new Set([
  'pan','cardnumber','accountnumber','acctnumber','track1','track2','track3',
  'trackdata','track1data','track2data','first6','firstsix','bin','cvv','cvc',
  'cvv2','cid','pin','pinblock','expiry','expirationdate','expdate','expmonth',
  'expyear','cardholdername','encrypteddata','emvdata',
  // seen in a real Network Pay Display payload: expiry as 'exp', plus card tokens
  'exp','token','expirationdate','vaultedcard','authenticationtoken',
]);

// Masked card numbers: safe to look at, but only the trailing 4 digits are kept.
const MASKED_PAN_KEYS = new Set(['maskedpan','maskedcardnumber','cardnumbermasked','displaypan']);

// field -> the key names that may carry it, normalised
const CARD_FIELD_ALIASES = {
  cardType:      ['cardtype','cardbrand','brand','paymentbrand','scheme'],
  last4:         ['last4','lastfour','cardlast4','last4digits','lastfourdigits'],
  entryType:     ['entrytype','entrymethod','cardentrytype','entrymode','cardentrymethod'],
  authCode:      ['authcode','authorizationcode','approvalcode','authorizationnumber','authnumber'],
  referenceId:   ['referenceid','rrn','retrievalreferencenumber','referencenumber'],
  transactionNo: ['transactionno','transactionnumber','transno','traceno','tracenumber'],
  appLabel:      ['applicationlabel','applabel'],
  aid:           ['applicationidentifier','aid','applicationid'],
  cvm:           ['cvm','cvmresult','pinstatement','cardholderverificationmethod'],
  tenderLabel:   ['tenderlabel'],
};

const normKey = k => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');

/* Clover nests JSON INSIDE JSON. The outer RemoteMessage.payload is a JSON
   string (already parsed on receipt), but `payment` / `credit` / `refund` inside
   it are themselves JSON strings, and `extra.card` is a third level. Before
   1.4.13 the bridge parsed only the outer one, so `payload.payment` was a
   string: it had no .cardTransaction and no .id, which meant no card details on
   the receipt AND a null clover_payment_id, silently forcing every refund down
   the unlinked path (CLAUDE.md 1.4.13). */
function parseMaybeJson(v) {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (t.length < 2 || t.length > 200000) return v;
  if (t[0] !== '{' && t[0] !== '[') return v;
  try { return JSON.parse(t); } catch (_) { return v; }
}

/* Clover sends the EMV application label as hex-encoded ASCII
   ("4D617374657263617264" = "Mastercard"). Decode when it plainly is hex. */
function decodeHexLabel(v) {
  const t = String(v == null ? '' : v).trim();
  if (!/^[0-9A-Fa-f]+$/.test(t) || t.length < 4 || t.length % 2 !== 0) return t || null;
  let out = '';
  for (let i = 0; i < t.length; i += 2) {
    const c = parseInt(t.substr(i, 2), 16);
    if (c < 0x20 || c > 0x7e) return t;        // not printable ASCII — leave as-is
    out += String.fromCharCode(c);
  }
  return out.trim() || t;
}

function cleanVal(v) {
  if (v == null) return null;
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
}

// Walk the payload breadth-first, collecting the first non-empty value for each
// known field. Depth- and node-limited so a cyclic or huge payload cannot hang
// the bridge mid-sale.
function searchCardFields(root) {
  const found = {};
  const byAlias = new Map();
  for (const [field, aliases] of Object.entries(CARD_FIELD_ALIASES)) {
    for (const a of aliases) byAlias.set(a, field);
  }
  const seen = new Set();
  let queue = [{ node: root, depth: 0 }];
  let visited = 0;

  while (queue.length && visited < 2000) {
    const { node, depth } = queue.shift();
    if (!node || typeof node !== 'object' || depth > 6) continue;
    if (seen.has(node)) continue;
    seen.add(node);
    visited++;

    for (const [rawKey, val] of Object.entries(node)) {
      const k = normKey(rawKey);
      if (FORBIDDEN_KEYS.has(k)) continue;              // never read it, never descend

      if (MASKED_PAN_KEYS.has(k) && found.last4 == null) {
        const digits = String(val == null ? '' : val).replace(/\D/g, '');
        if (digits.length >= 4) found.last4 = digits.slice(-4);
        continue;
      }
      const field = byAlias.get(k);
      if (field && found[field] == null) {
        const cv = (field === 'appLabel') ? decodeHexLabel(cleanVal(val)) : cleanVal(val);
        if (cv != null) {
          // A "last4" that arrived longer than 4 chars is a masked PAN; trim it.
          found[field] = (field === 'last4') ? cv.replace(/\D/g, '').slice(-4) : cv;
        }
      }
      const child = parseMaybeJson(val);
      if (child && typeof child === 'object') queue.push({ node: child, depth: depth + 1 });
    }
  }
  return found;
}

/* txnObj  — the payment or credit object (its .cardTransaction is checked first)
   paymentObj — the same object, used for tender label and tip                   */
function cardDetails(txnObj, paymentObj) {
  txnObj     = parseMaybeJson(txnObj);
  paymentObj = parseMaybeJson(paymentObj);
  const ct    = parseMaybeJson(txnObj && txnObj.cardTransaction) || {};
  const extra = parseMaybeJson(ct.extra) || {};
  const pickExtra = (...keys) => {
    for (const k of keys) {
      const v = cleanVal(extra[k]);
      if (v != null) return v;
    }
    return null;
  };

  // 1. the documented SDK location
  const d = {
    cardType:      cleanVal(ct.cardType),
    last4:         cleanVal(ct.last4),
    entryType:     cleanVal(ct.entryType),
    authCode:      cleanVal(ct.authCode),
    referenceId:   cleanVal(ct.referenceId),
    transactionNo: cleanVal(ct.transactionNo),
    txType:        cleanVal(ct.type),
    tenderLabel:   cleanVal(paymentObj && paymentObj.tender && paymentObj.tender.label),
    appLabel:      decodeHexLabel(pickExtra('APPLICATION_LABEL', 'applicationLabel')),
    aid:           pickExtra('APPLICATION_IDENTIFIER', 'AID', 'applicationIdentifier'),
    cvm:           pickExtra('CVM', 'cvmResult', 'PIN_STATEMENT'),
  };

  // 2. fill the gaps from anywhere else in the payload
  const searched = searchCardFields(txnObj);
  for (const [k, v] of Object.entries(searched)) {
    if (d[k] == null) d[k] = v;
  }

  // A tip alone is not "card details" — 1.4.11 returned {tipAmount: 0} for a
  // payload with no card fields, which printed an empty block.
  const identifying = ['cardType','last4','entryType','authCode','referenceId',
                       'transactionNo','appLabel','aid','tenderLabel'];
  const haveSomething = identifying.some(k => d[k] != null);
  if (!haveSomething) return null;

  const tip = paymentObj && paymentObj.tipAmount;
  if (tip != null && Number(tip) > 0) d.tipAmount = tip;

  Object.keys(d).forEach(k => { if (d[k] == null) delete d[k]; });
  return d;
}

/* A copy of a payload safe to write to the bridge log — any forbidden key's
   value is replaced, so the log can be sent for support without carrying
   cardholder data. */
function redactForLog(value, depth = 0) {
  value = parseMaybeJson(value);          // Clover nests JSON inside JSON strings
  if (depth > 8 || value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(v => redactForLog(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = FORBIDDEN_KEYS.has(normKey(k)) ? '[redacted]' : redactForLog(v, depth + 1);
  }
  return out;
}

function logPayload(label, payload) {
  try { console.log(`[clover] ${label}: ${JSON.stringify(redactForLog(payload))}`); }
  catch (e) { console.log(`[clover] ${label}: <unloggable: ${e.message}>`); }
}

function handleMessage(method, payload) {
  console.log('[clover] ←', method);

  switch (method) {
    case 'PAIRING_CODE': {
      // Device is sending us the code — user must type this on the Clover screen
      const code = payload.code || payload.pairingCode || payload.pairing_code || '';
      pairingCodeToShow = String(code).trim();
      pairingStatus     = 'awaiting_code';
      console.log(`[clover] *** Show this code to the user → enter it on the Clover device: ${pairingCodeToShow} ***`);
      if (pendingPairCb) {
        pendingPairCb.resolve({ status: 'awaiting_code', pairingCode: pairingCodeToShow });
        pendingPairCb = null;
      }
      break;
    }

    case 'DISCOVERY_REQUEST': {
      // Device is asking what capabilities our POS supports — reply with DISCOVERY_RESPONSE
      console.log('[clover] Device sent DISCOVERY_REQUEST — replying with DISCOVERY_RESPONSE');
      wsSend('DISCOVERY_RESPONSE', {
        applicationId:              APP_ID,
        supportsAcks:               true,
        supportsVaultCards:         false,
        supportsTipAdjust:          false,
        supportsManualRefunds:      false,
        supportsMultiPayToken:      false,
        supportsRemoteConfirmation: false,
        supportsNakedCredit:        false,
        supportsSelectCheckout:     false,
        supportsCustomActivity:     false,
      });
      pairingStatus = 'ready';
      lastError     = null;
      console.log('[clover] ✓ Device ready');
      break;
    }

    case 'DISCOVERY_RESPONSE': {
      // Shouldn't normally arrive, but handle defensively
      pairingStatus = 'ready';
      lastError     = null;
      console.log('[clover] ✓ Device ready (DISCOVERY_RESPONSE received)');
      break;
    }

    case 'PAIRING_RESPONSE': {
      const respCode = (payload.pairingState || payload.code || '').toUpperCase();
      if (respCode === 'PAIRED' || respCode === 'OK') {
        pairingStatus     = 'paired';
        pairingCodeToShow = null;
        pairedAt          = Date.now();
        retryCount        = 0;
        lastError         = null;
        if (payload.authenticationToken) saveToken(payload.authenticationToken);
        console.log('[clover] ✓ Pairing successful — waiting for device DISCOVERY_REQUEST…');
        // Do NOT initiate DISCOVERY_REQUEST — the device sends it to us.
        // We respond with DISCOVERY_RESPONSE when it arrives (see case below).
        if (pendingPairCb) { pendingPairCb.resolve({ status: 'paired' }); pendingPairCb = null; }
      } else if (respCode === 'FAILED' || respCode === 'FAIL') {
        pairingStatus     = 'disconnected';
        pairingCodeToShow = null;
        clearToken();
        console.log('[clover] ✗ Pairing failed — try again');
        if (pendingPairCb) { pendingPairCb.reject(new Error('Pairing failed. Try again.')); pendingPairCb = null; }
      }
      // Other states (INITIAL etc.) — device is still initialising, wait for PAIRING_CODE
      break;
    }

    case 'FINISH_OK': {
      // A MANUAL_REFUND is started with TX_START and finishes HERE, carrying a
      // `credit` object — only LINKED refunds come back as REFUND_RESPONSE.
      // Without this branch the device refunds the customer, the bridge keeps
      // waiting, the 90s timer fires, and the POS tells staff the refund failed
      // and to run it again on the terminal → customer refunded TWICE.
      if (pendingRefund) {
        clearTimeout(pendingRefund.timer);
        const credit = parseMaybeJson(payload.credit || payload.refund) || {};
        logPayload('FINISH_OK (manual refund)', payload);
        pendingRefund.resolve({
          ok:       true,
          refundId: credit.id || null,
          // CREDIT amounts come back negative — report the magnitude so callers
          // don't have to care which refund path ran.
          amount:   credit.amount != null ? Math.abs(credit.amount) : null,
          cardType: credit.cardTransaction?.cardType || null,
          last4:    credit.cardTransaction?.last4    || null,
          card:     cardDetails(credit, credit),
          result:   'SUCCESS',
        });
        pendingRefund = null;
        break;
      }
      if (!pendingSale) break;
      clearTimeout(pendingSale.timer);
      const payment = parseMaybeJson(payload.payment) || {};
      logPayload('FINISH_OK (sale)', payload);
      pendingSale.resolve({
        ok:        true,
        paymentId: payment.id,
        amount:    payment.amount,
        cardType:  payment.cardTransaction?.cardType || null,
        last4:     payment.cardTransaction?.last4    || null,
        // Full card/auth detail set for the printed receipt.
        card:      cardDetails(payment, payment),
        result:    'SUCCESS',
      });
      pendingSale = null;
      break;
    }

    case 'FINISH_CANCEL': {
      const pending = pendingSale || pendingRefund;
      if (!pending) break;
      clearTimeout(pending.timer);
      pending.reject(Object.assign(
        new Error('Payment was cancelled on the terminal.'),
        { code: 'PAYMENT_CANCELLED' }
      ));
      if (pendingSale)  pendingSale  = null;
      if (pendingRefund) pendingRefund = null;
      break;
    }

    case 'FINISH_FAIL': {
      console.error('[clover] FINISH_FAIL:', JSON.stringify(payload));
      const pending = pendingSale || pendingRefund;
      if (!pending) break;
      clearTimeout(pending.timer);
      const reason = payload.reason || payload.message || payload.result || 'Payment failed on terminal.';
      pending.reject(Object.assign(new Error(reason), { code: 'PAYMENT_FAILED' }));
      if (pendingSale)   pendingSale   = null;
      if (pendingRefund) pendingRefund = null;
      break;
    }

    case 'REFUND_RESPONSE': {
      logPayload('REFUND_RESPONSE', payload);
      if (!pendingRefund) break;
      clearTimeout(pendingRefund.timer);
      const result = (payload.result || '').toUpperCase();
      if (result === 'SUCCESS' || result === 'APPROVED') {
        const refund = parseMaybeJson(payload.refund) || {};
        pendingRefund.resolve({
          ok:       true,
          refundId: refund.id   || null,
          amount:   refund.amount || null,
          card:     cardDetails(refund, refund),
          result:   'SUCCESS',
        });
      } else {
        pendingRefund.reject(Object.assign(
          new Error(payload.reason || payload.message || 'Refund declined on terminal.'),
          { code: 'REFUND_FAILED' }
        ));
      }
      pendingRefund = null;
      break;
    }

    case 'REMOTE_ERROR': {
      console.error('[clover] REMOTE_ERROR:', JSON.stringify(payload));
      const pendingAny = pendingSale || pendingRefund;
      if (pendingAny) {
        clearTimeout(pendingAny.timer);
        pendingAny.reject(Object.assign(
          new Error(payload.message || payload.cause || 'Remote error from Clover device.'),
          { code: 'REMOTE_ERROR' }
        ));
        pendingSale   = null;
        pendingRefund = null;
      }
      break;
    }
  }
}

// ── Express ───────────────────────────────────────────────────────────────

const app = express();

// Allow the POS browser (any localhost port) to call this service
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
  next();
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Ping / status ─────────────────────────────────────────────────────────

app.get('/clover/ping', (req, res) => {
  res.json({ ok: isLinked(), status: pairingStatus, device: WSS_URL,
             message: isLinked() ? null : notReadyMessage() });
});

// Make sure the terminal is there. Body { force: true } drops the current
// connection first — the Reconnect button. Keeps the saved pairing either way.
app.post('/clover/connect', async (req, res) => {
  const ticket = { cancelled: false };
  res.on('close', () => { if (!res.writableEnded) ticket.cancelled = true; });
  if (req.body?.force) {
    if (pendingSale || pendingRefund || starting) {
      return res.status(409).json({ ok: false, message: 'A transaction is in progress on the terminal.' });
    }
    dropSocket();
  }
  const ok = await ensureReady(ticket);
  if (ticket.cancelled) return;
  res.status(ok ? 200 : 503).json({ ok, code: ok ? undefined : 'NOT_PAIRED', status: pairingStatus,
                                    message: ok ? null : notReadyMessage() });
});

app.get('/clover/pair/status', (req, res) => {
  res.json({
    status:      pairingStatus,
    paired:      isLinked(),
    pairingCode: pairingCodeToShow || null,  // 4-digit code for user to enter on Clover
    message:     lastError,                  // why no code is coming
  });
});

// ── Pairing ───────────────────────────────────────────────────────────────

// Step 1 — POS calls this to initiate pairing. Connect if not already connected.
// After this returns, the Clover screen will show a 6-digit code.
app.post('/clover/pair/start', async (req, res) => {
  if (await linkAnswers()) {
    return res.json({ ok: true, status: 'paired', message: 'Already paired.' });
  }
  // Disconnect cleanly before reconnecting
  dropSocket();
  retryCount        = 0;
  authToken         = null;
  pairingCodeToShow = null;

  // Wait up to 20s for PAIRING_CODE from device
  const timer = setTimeout(() => {
    pendingPairCb = null;
    res.json({ ok: true, status: 'connecting', pairingCode: null,
               message: 'Connecting… check the Clover screen for a code.' });
  }, 20_000);

  pendingPairCb = {
    resolve: (result) => {
      clearTimeout(timer);
      res.json({ ok: true, ...result });
    },
    reject: (err) => {
      clearTimeout(timer);
      res.status(500).json({ ok: false, message: err.message });
    },
  };

  connect();
});

// Step 2 — User reads the code from the Clover screen and submits it here.
app.post('/clover/pair/code', (req, res) => {
  const code = String(req.body?.code || '').trim();
  if (!code) return res.status(400).json({ ok: false, message: 'code is required.' });

  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return res.status(503).json({ ok: false, message: 'Not connected to device. Start pairing first.' });
  }
  if (pairingStatus !== 'awaiting_code') {
    return res.json({ ok: true, status: pairingStatus, message: 'Already in state: ' + pairingStatus });
  }

  wsSend('PAIRING_CODE', { code });
  pairingStatus = 'connecting'; // waiting for PAIRING_RESPONSE

  const timer = setTimeout(() => {
    pendingPairCb = null;
    res.status(504).json({ ok: false, message: 'Timed out waiting for device. Try pairing again.' });
  }, 15_000);

  pendingPairCb = {
    resolve: (outcome) => {
      clearTimeout(timer);
      if (outcome === 'awaiting_code') {
        res.status(401).json({ ok: false, message: 'Code was incorrect. Check the Clover screen and try again.' });
      } else {
        res.json({ ok: true, status: 'paired', message: 'Paired successfully!' });
      }
    },
    reject: () => {
      clearTimeout(timer);
      res.status(500).json({ ok: false, message: 'Pairing failed.' });
    },
  };
});

// Forget pairing (force re-pair next time)
app.post('/clover/pair/forget', (req, res) => {
  clearToken();
  dropSocket();
  res.json({ ok: true, message: 'Pairing forgotten. Restart the service to re-pair.' });
});

// ── Display order on Clover screen ────────────────────────────────────────

app.post('/clover/display-order', (req, res) => {
  if (pairingStatus !== 'paired') {
    return res.status(503).json({ ok: false, message: 'Clover not paired.' });
  }

  const { subtotal, tax, total, lineItems = [] } = req.body;
  const toCents = v => Math.round(parseFloat(v) * 100);

  wsSend('SHOW_ORDER_SCREEN', {
    order: {
      lineItems: lineItems.map((item, i) => ({
        id:            String(i + 1),
        name:          String(item.name || '').substring(0, 64),
        price:         toCents(item.price),
        quantity:      String(item.quantity || 1),
        unitQty:       1000,
        unitName:      'unit',
        discounts:     [],
        modifications: [],
      })),
    },
    subtotal: toCents(subtotal),
    tax:      toCents(tax),
    total:    toCents(total),
  });

  res.json({ ok: true });
});

// ── Sale ──────────────────────────────────────────────────────────────────

app.post('/clover/sale', async (req, res) => {
  const { amount, externalPaymentId, cardEntryMethods = CLOVER_CARD_ENTRY.ALL } = req.body;

  if (!amount || typeof amount !== 'number' || amount <= 0) {
    return res.status(400).json({ ok: false, message: '"amount" must be a positive integer (cents).' });
  }
  if (!externalPaymentId) {
    return res.status(400).json({ ok: false, message: '"externalPaymentId" is required.' });
  }
  if (!await claimTerminal(res)) return;

  // Normalize the requested entry methods. A caller that sends only the base bits
  // (an older POS build sent 8 for manual / 15 for all) gets the KIOSK mask and the
  // supplied-flag added here, so the device can't silently fall back to its defaults.
  const entryMethods = normalizeCardEntry(cardEntryMethods);

  const timer = setTimeout(() => {
    pendingSale = null;
    wsSend('CANCEL_PAYMENT', {});
    res.status(504).json({ ok: false, code: 'TIMEOUT', message: 'Payment timed out after 90 seconds.' });
  }, 90_000);

  pendingSale = {
    resolve: result => res.json(result),
    reject:  err    => {
      const status = err.code === 'PAYMENT_CANCELLED' ? 422 : 500;
      res.status(status).json({ ok: false, code: err.code || 'ERROR', message: err.message });
    },
    timer,
  };

  wsSend('TX_START', {
    payIntent: {
      action:            'SALE',
      amount,
      tipAmount:         0,
      tippableAmount:    amount,
      taxAmount:         0,
      externalPaymentId,
      // Deprecated on PayIntent (TransactionSettings below is authoritative) —
      // kept for older device firmware that still reads it.
      cardEntryMethods:  entryMethods,
      disableCashback:   true,
      tipMode:           'NO_TIP',
      transactionSettings: {
        // false = device can retry on chip-read failure (insert→retry flow)
        disableRestartTransactionOnFailure: false,
        promptForSignature:                 false,
        signatureEntryLocation:             'NONE',
        signatureThreshold:                 0,
        // Suppress Clover's own receipt prompt — POS prints the receipt instead
        disablePrinting:                    true,
        disableReceiptSelection:            true,
        // Manual (keyed) entry is enabled ONLY through cardEntryMethods — there is
        // no allowManualCardEntry field in TransactionSettings (an earlier build set
        // one; the device silently ignored it).
        cardEntryMethods:                   entryMethods,
      },
    },
  });

  const manualOn = (entryMethods & 8) ? 'manual ON' : 'manual off';
  console.log(`[clover] TX_START → ${amount}¢  id:${externalPaymentId}  ` +
              `cardEntryMethods:${entryMethods} (requested ${cardEntryMethods}, ${manualOn})`);
});

// ── Cancel ────────────────────────────────────────────────────────────────

app.post('/clover/cancel', (req, res) => {
  wsSend('CANCEL_PAYMENT', {});
  if (starting) { starting.cancelled = true; starting = null; }
  if (pendingSale) {
    clearTimeout(pendingSale.timer);
    pendingSale.reject(Object.assign(new Error('Cancelled by POS.'), { code: 'CANCELLED_BY_POS' }));
    pendingSale = null;
  }
  res.json({ ok: true });
});

// ── Refund ────────────────────────────────────────────────────────────────
//
//  POST /clover/refund
//  Body: { amount: <cents>, paymentId: "<clover_payment_id>" }
//
//  If paymentId is supplied → REFUND_REQUEST (linked to original payment, preferred)
//  If paymentId is missing  → TX_START MANUAL_REFUND (standalone, works without original ID)

app.post('/clover/refund', async (req, res) => {
  const { amount, paymentId } = req.body;

  if (!amount || typeof amount !== 'number' || amount <= 0) {
    return res.status(400).json({ ok: false, message: '"amount" must be a positive integer (cents).' });
  }
  if (!await claimTerminal(res)) return;

  const timer = setTimeout(() => {
    pendingRefund = null;
    wsSend('CANCEL_PAYMENT', {});
    res.status(504).json({ ok: false, code: 'TIMEOUT', message: 'Refund timed out after 90 seconds.' });
  }, 90_000);

  pendingRefund = {
    resolve: result => res.json(result),
    reject:  err    => {
      const status = err.code === 'PAYMENT_CANCELLED' ? 422 : 500;
      res.status(status).json({ ok: false, code: err.code || 'ERROR', message: err.message });
    },
    timer,
  };

  if (paymentId) {
    // Linked refund — ties back to the original payment record on Clover
    console.log(`[clover] REFUND_REQUEST → ${amount}¢  paymentId:${paymentId}`);
    wsSend('REFUND_REQUEST', {
      paymentId,
      amount,
      fullRefund: false,
    });
  } else {
    // Manual refund — no original payment ID (e.g. keyed-in transaction or ID not stored).
    //
    // TWO things make this a refund instead of a sale, and Clover's own SDK does BOTH
    // (CloverConnector.manualRefund):
    //   builder.setAmount(-Math.abs(amount)).setTransactionType(TransactionType.CREDIT)
    //
    // `transactionType` is what the device actually switches on: PAYMENT = charge the
    // card, CREDIT = refund it. Omit it and the device defaults to PAYMENT, so a "$1
    // refund" CHARGES the customer $1. The amount must be negative as well.
    //
    // NB: `action` is an Android *Intent action string* (clover.intent.action.PAY), not
    // a transaction type — an earlier build sent action:'MANUAL_REFUND', which the
    // device simply ignored, leaving it a plain sale.
    const externalId = 'REFUND-' + Date.now();
    const creditAmount = -Math.abs(amount);
    console.log(`[clover] TX_START CREDIT (manual refund) → ${creditAmount}¢  id:${externalId}`);
    wsSend('TX_START', {
      payIntent: {
        transactionType:   'CREDIT',
        amount:            creditAmount,
        externalPaymentId: externalId,
        tipAmount:         0,
        taxAmount:         0,
        cardEntryMethods:  CLOVER_CARD_ENTRY.ALL,
        transactionSettings: {
          disablePrinting:         true,
          disableReceiptSelection: true,
        },
      },
    });
  }
});

// ── Start ─────────────────────────────────────────────────────────────────

const port = parseInt(PORT);
app.listen(port, () => {
  console.log('');
  console.log('┌─────────────────────────────────────────────┐');
  console.log('│  Clover Local Pay  (Network Pay Display)    │');
  console.log(`│  http://localhost:${port}                      │`);
  console.log('└─────────────────────────────────────────────┘');
  console.log(`→ Device: ${WSS_URL}`);
  console.log(`→ POS ID: ${CLOVER_POS_ID}`);
  console.log('');
  loadToken();
  connect();
  setInterval(heartbeat, HEARTBEAT_MS);
}).on('error', err => {
  // Usually the previous bridge still letting go of the port. Exit: the POS
  // starts a fresh one a moment later.
  console.error('[clover] Could not start the bridge:', err.message);
  process.exit(1);
});
