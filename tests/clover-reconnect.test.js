/* The Clover bridge staying connected (2.1.70).
   Run:  node tests/clover-reconnect.test.js

   Runs the REAL clover-local-pay/server.js, with the network, express and the
   clock replaced: `device` below plays the terminal and can be switched off,
   put to sleep (socket open, nothing answered) or asked to refuse. */

const fs = require('fs'), path = require('path'), os = require('os');
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC  = read('clover-local-pay/server.js');

function boot({ token = 'saved-token', device = 'on', dir } = {}) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'clover-'));
  if (token) fs.writeFileSync(path.join(dir, '.clover-token'), token);

  // ── clock ──
  let now = 1_700_000_000_000, seq = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { const id = ++seq; timers.set(id, { at: now + (ms || 0), fn, every }); return id; };
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  async function advance(ms) {
    const end = now + ms;
    await settle();
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, t] = next;
      now = Math.max(now, t.at);
      if (t.every) t.at = now + t.every; else timers.delete(id);
      t.fn();
      await settle();
    }
    now = end;
  }
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }

  // ── terminal ──
  const st = { device, attempts: 0, sent: [], sockets: [], pongs: true, log: [] };
  class WS extends EventEmitter {
    constructor() {
      super();
      this.readyState = WS.CONNECTING; st.attempts++; st.sockets.push(this);
      setImmediate(() => {
        if (this.readyState !== WS.CONNECTING) return;
        if (st.device === 'on' || st.device === 'mute') { this.readyState = WS.OPEN; this.emit('open'); return; }
        const code = st.device === 'refuse' ? 'ECONNREFUSED' : 'EHOSTUNREACH';
        this.emit('error', Object.assign(new Error('connect ' + code), { code }));
        this.shut();
      });
    }
    shut() { if (this.readyState === WS.CLOSED) return; this.readyState = WS.CLOSED; setImmediate(() => this.emit('close')); }
    terminate() { this.shut(); }
    say(method, payload = {}) { this.emit('message', Buffer.from(JSON.stringify({ method, payload: JSON.stringify(payload) }))); }
    ping() { if (st.device === 'on' && st.pongs) setImmediate(() => this.readyState === WS.OPEN && this.emit('pong')); }
    send(raw) {
      const m = JSON.parse(raw), payload = JSON.parse(m.payload);
      st.sent.push({ method: m.method, payload });
      if (st.device !== 'on' || m.method !== 'PAIRING_REQUEST') return;
      setImmediate(() => {
        if (payload.authenticationToken) {
          this.say('PAIRING_RESPONSE', { pairingState: 'PAIRED', authenticationToken: payload.authenticationToken });
          this.say('DISCOVERY_REQUEST');
        } else this.say('PAIRING_CODE', { pairingCode: '4821' });
      });
    }
  }
  Object.assign(WS, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

  // ── express ──
  const routes = {};
  const app = { use() {}, get: (p, h) => { routes['GET ' + p] = h; }, post: (p, h) => { routes['POST ' + p] = h; },
                listen: (_, cb) => { setImmediate(cb); return { on() { return this; } }; } };
  const express = Object.assign(() => app, { json: () => 0, static: () => 0 });
  function call(route, body = {}) {
    const res = Object.assign(new EventEmitter(), { code: 200, writableEnded: false, data: null,
      status(c) { this.code = c; return this; },
      json(d) { assert.equal(this.writableEnded, false, 'replied twice'); this.data = d; this.writableEnded = true; } });
    routes[route]({ body }, res);
    return res;
  }

  const req = n => ({ ws: WS, express, dotenv: { config() {} }, uuid: { v4: () => 'id' } }[n] || require(n));
  const proc = Object.assign(new EventEmitter(), { env: { CLOVER_DATA_DIR: dir, CLOVER_DEVICE_IP: '192.168.0.155' },
    send() {}, exit(c) { st.exited = c; } });
  const log = { log: (...a) => st.log.push(a.join(' ')), error: (...a) => st.log.push(a.join(' ')) };
  new Function('require', 'process', 'console', 'setTimeout', 'clearTimeout', 'setInterval', 'Date', '__dirname', SRC)(
    req, proc, log, (f, ms) => add(f, ms), id => timers.delete(id), (f, ms) => add(f, ms, ms), FakeDate, dir);

  return { st, call, advance, proc, dir, sock: () => st.sockets.at(-1),
           status: () => call('GET /clover/ping').data,
           sentCount: m => st.sent.filter(x => x.method === m).length };
}
const SALE = { amount: 1350, externalPaymentId: 'x1' };

test('a terminal that is off when the POS opens is picked up when it comes on', async () => {
  const b = boot({ device: 'off' });
  await b.advance(60_000);
  assert.ok(b.st.attempts > 5, `kept trying (${b.st.attempts} attempts)`);
  assert.equal(b.status().ok, false);
  assert.match(b.status().message, /No answer from the Clover at 192\.168\.0\.155/);
  b.st.device = 'on';
  await b.advance(11_000);
  assert.equal(b.status().status, 'ready');
  assert.equal(b.status().message, null);
});

test('it is still trying after a whole night, without filling the log', async () => {
  const b = boot();
  await b.advance(1000);
  b.st.device = 'off'; b.sock().shut();
  await b.advance(12 * 3600_000);
  assert.ok(b.st.log.length < 500, `${b.st.log.length} log lines`);
  b.st.device = 'on';
  await b.advance(11_000);
  assert.equal(b.status().status, 'ready');
  assert.equal(b.sentCount('PAIRING_REQUEST'), 2);
  assert.equal(b.st.sent.at(-2).payload.authenticationToken, 'saved-token', 'no new pairing needed');
});

test('a terminal that goes quiet without closing is noticed', async () => {
  const b = boot();
  await b.advance(10_000);
  b.st.device = 'off';                       // asleep: the socket stays "open"
  await b.advance(30_000);
  assert.equal(b.status().ok, false);
  b.st.device = 'on';
  await b.advance(11_000);
  assert.equal(b.status().ok, true);
});

test('a healthy idle link is left alone; so is a terminal that never answers pings', async () => {
  for (const pongs of [true, false]) {
    const b = boot();
    b.st.pongs = pongs;
    await b.advance(3600_000);
    assert.equal(b.st.attempts, 1);
    assert.equal(b.status().ok, true);
  }
});

test('a sale on a dead link reconnects first, and asks for the card once', async () => {
  const b = boot();
  await b.advance(6000);
  b.sock().ping = () => {};                  // this socket is dead; the terminal is fine
  await b.advance(6000);
  const res = b.call('POST /clover/sale', SALE);
  await b.advance(6000);
  assert.equal(b.st.attempts, 2);
  assert.equal(b.sentCount('TX_START'), 1);
  b.sock().say('FINISH_OK', { payment: JSON.stringify({ id: 'P1', amount: 1350 }) });
  await b.advance(0);
  assert.equal(res.data.paymentId, 'P1');
});

test('a sale with the terminal off says why, in seconds', async () => {
  const b = boot({ device: 'refuse' });
  await b.advance(1000);
  const res = b.call('POST /clover/sale', SALE);
  await b.advance(17_000);
  assert.equal(res.code, 503);
  assert.match(res.data.message, /Network Pay Display is not running/);
  assert.equal(b.sentCount('TX_START'), 0);
});

test('cancelling while it reconnects means the card is never asked for', async () => {
  for (const how of ['cancel', 'gone']) {
    const b = boot({ device: 'off' });
    await b.advance(1000);
    const res = b.call('POST /clover/sale', SALE);
    await b.advance(500);
    if (how === 'cancel') b.call('POST /clover/cancel'); else res.emit('close');
    b.st.device = 'on';
    await b.advance(20_000);
    assert.equal(b.status().ok, true);
    assert.equal(b.sentCount('TX_START'), 0, how);
    const next = b.call('POST /clover/sale', SALE);
    await b.advance(1000);
    assert.equal(b.sentCount('TX_START'), 1, 'the next sale is not blocked');
    assert.equal(next.data, null);
  }
});

test('a second sale while the first is waiting is refused', async () => {
  const b = boot({ device: 'off' });
  await b.advance(1000);
  b.call('POST /clover/sale', SALE);
  assert.equal(b.call('POST /clover/refund', { amount: 100 }).code, 409);
});

test('the heartbeat never cuts a card in progress', async () => {
  const b = boot();
  await b.advance(10_000);
  b.call('POST /clover/sale', SALE);
  await b.advance(100);
  b.st.pongs = false;                        // busy with the card, not answering pings
  await b.advance(60_000);
  assert.equal(b.st.attempts, 1);
});

test('a link lost mid-card warns that it may have been charged — sale and refund', async () => {
  for (const [route, body] of [['POST /clover/sale', SALE], ['POST /clover/refund', { amount: 100 }]]) {
    const b = boot();
    await b.advance(1000);
    const res = b.call(route, body);
    await b.advance(100);
    b.sock().shut();
    await b.advance(100);
    assert.equal(res.data.code, 'DISCONNECTED');
    assert.match(res.data.message, /may have gone through/);
  }
});

test('Reconnect keeps the pairing, and the old socket cannot disturb the new one', async () => {
  const b = boot();
  await b.advance(1000);
  const res = b.call('POST /clover/connect', { force: true });
  await b.advance(3000);
  assert.equal(res.data.ok, true);
  assert.equal(b.status().status, 'ready');
  assert.equal(b.st.attempts, 2);
  await b.advance(60_000);
  assert.equal(b.st.attempts, 2);
});

test('an abandoned pairing does not lose the saved one', async () => {
  const b = boot({ device: 'off' });
  await b.advance(1000);
  b.call('POST /clover/pair/start');         // pressed in frustration, then closed
  await b.advance(30_000);
  b.st.device = 'on';
  b.call('POST /clover/connect', { force: true });
  await b.advance(3000);
  assert.equal(b.status().status, 'ready');
});

test('connected but silent: tries again with a saved pairing, waits for the password without one', async () => {
  const saved = boot({ device: 'mute' });
  await saved.advance(50_000);
  assert.ok(saved.st.attempts >= 2);
  const fresh = boot({ device: 'mute', token: null });
  await fresh.advance(300_000);
  assert.equal(fresh.st.attempts, 1);
});

test('first pairing: the code is shown, and the screen is told when it succeeds', async () => {
  const b = boot({ token: null });
  await b.advance(1000);
  assert.equal(b.call('GET /clover/pair/status').data.pairingCode, '4821');
  b.sock().say('PAIRING_RESPONSE', { pairingState: 'PAIRED', authenticationToken: 'new-token' });
  b.sock().say('DISCOVERY_REQUEST');
  assert.equal(b.call('GET /clover/pair/status').data.paired, true);
  assert.equal(fs.readFileSync(path.join(b.dir, '.clover-token'), 'utf8'), 'new-token');
});

test('an unpaired terminal that cannot be reached says so, not just "not paired"', async () => {
  const b = boot({ token: null, device: 'off' });
  await b.advance(3000);
  assert.match(b.status().message, /No answer from the Clover at 192\.168\.0\.155/);
  b.call('POST /clover/pair/start');
  await b.advance(3000);
  assert.match(b.call('GET /clover/pair/status').data.message, /No answer/);
  b.st.device = 'mute';                      // reachable now, only unpaired
  await b.advance(11_000);
  assert.match(b.status().message, /not paired/);
});

test('the log carries no pairing token or cardholder data, and is dated', async () => {
  const b = boot();
  await b.advance(1000);
  b.sock().say('FINISH_OK', { payment: JSON.stringify({ id: 'P1', cardTransaction: {
    first6: '411111', cardholderName: 'TEST HOLDER', last4: '4242' } }) });
  const log = b.st.log.join('\n');
  assert.match(log, /4242/);
  for (const bad of ['saved-token', '411111', 'TEST HOLDER']) assert.ok(!log.includes(bad), bad);
  assert.ok(b.st.log.every(l => /^\d{4}-\d\d-\d\dT/.test(l)));
});

test('the bridge goes when the POS goes', async () => {
  const b = boot();
  b.proc.emit('disconnect');
  assert.equal(b.st.exited, 0);
});

/* ── main.js: the process around it ── */
function host() {
  const main = read('electron-app/main.js');
  const from = main.indexOf('function getCloverDataDir'), to = main.indexOf('/* ---', main.indexOf('function startCloverBridge'));
  assert.ok(from > 0 && to > from);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clover-host-'));
  const here = path.join(tmp, 'app', 'electron-app'), old = path.join(tmp, 'app', 'clover-local-pay');
  fs.mkdirSync(here, { recursive: true }); fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'server.js'), '');
  const st = { kids: [], waits: [] };
  const spawn = (cmd, args, opts) => { const k = Object.assign(new EventEmitter(), { pid: st.kids.length + 1, opts, kill() { this.killed = true; } }); st.kids.push(k); return k; };
  const api = new Function('app', 'path', 'fs', 'spawn', '__dirname', 'process', 'console', 'setTimeout', 'clearTimeout',
    `let cloverProcess=null, cloverRestartTimer=null, cloverFailures=0;
     const getCloverLogPath=()=>path.join(app.getPath('userData'),'b.log');` + main.slice(from, to) +
    '; return { startCloverBridge, stopCloverBridge, writeCloverEnv };')(
    { isPackaged: false, getPath: () => path.join(tmp, 'user') }, path, fs, spawn, here, { env: {}, execPath: 'exe' },
    { log() {}, warn() {} }, (f, ms) => { st.waits.push({ f, ms }); return st.waits.length; }, () => {});
  return { ...api, st, old, data: path.join(tmp, 'user', 'clover') };
}

test('settings and pairing are kept outside the install folder, and carried over', () => {
  const h = host();
  h.startCloverBridge();
  assert.equal(h.st.kids.length, 0, 'nothing set up, nothing started');
  fs.writeFileSync(path.join(h.old, '.env'), 'CLOVER_DEVICE_IP=192.168.0.155\n');
  fs.writeFileSync(path.join(h.old, '.clover-token'), 'tok');
  h.startCloverBridge();
  assert.equal(h.st.kids.length, 1);
  assert.equal(h.st.kids[0].opts.env.CLOVER_DATA_DIR, h.data);
  assert.equal(h.st.kids[0].opts.stdio[3], 'ipc');
  assert.equal(fs.readFileSync(path.join(h.data, '.clover-token'), 'utf8'), 'tok');
});

test('a bridge that dies is restarted, slower each time; one we stopped is not', () => {
  const h = host();
  h.writeCloverEnv({ CLOVER_DEVICE_IP: '192.168.0.155' });
  h.startCloverBridge();
  h.st.kids[0].emit('exit', 1);
  h.st.waits[0].f();
  h.st.kids[1].emit('exit', 1);
  assert.ok(h.st.waits[1].ms > h.st.waits[0].ms);
  h.st.waits[1].f();
  h.startCloverBridge();                     // Save Clover Device
  h.st.kids[2].emit('exit', null);           // the old one's exit arrives late
  assert.equal(h.st.waits.length, 2, 'a deliberate stop is not a crash');
  h.stopCloverBridge();
  assert.equal(h.st.kids[3].killed, true, 'the replacement is still tracked, so closing the app ends it');
});

test('wiring', () => {
  assert.match(read('electron-app/preload.js'), /restoreCloverEnv:.*'restore-clover-env'/);
  assert.match(read('electron-app/main.js'), /ipcMain\.handle\('restore-clover-env'/);
  assert.match(read('js/app.js'), /restoreCloverEnv\?\.\(/);
  assert.equal(read('js/screens/pos.js').match(/await CloverAPI\.connect\(\{ signal: controller\.signal \}\)/g).length, 2);
  assert.match(read('js/screens/settings.js'), /id="btn-clover-reconnect"/);
  assert.match(read('electron-app/package.json'), /!clover-local-pay\/\.clover-token/);
});
