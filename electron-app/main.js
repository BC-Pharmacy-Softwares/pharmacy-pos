/**
 * Pharmacy POS — Electron main process
 *
 * Starts a local Express server that:
 *   1. Serves the HTML/JS app files (static)
 *   2. Provides /getPatient, /getRxTx etc. routes that query WinRx SQL Server directly
 *
 * If sql-config.json exists and SQL connects successfully, all patient/Rx lookups
 * go straight to the local WinRx database — no Cloudflare Worker needed.
 *
 * If SQL is not configured, the app falls back to the Cloudflare Worker as usual.
 */

const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const express    = require('express');
const path       = require('path');
const http       = require('http');
const fs         = require('fs');
const nodemailer = require('nodemailer');
const { spawn, execFile } = require('child_process');
const net        = require('net');
const crypto     = require('crypto');

let mainWindow    = null;
let server        = null;
let sqlPool       = null;
let cloverProcess = null;

/* ------------------------------------------------------------------
   Start Clover Local Pay bridge (clover-local-pay/server.js)
   Runs as a background child process — killed when app closes.
------------------------------------------------------------------ */
/* Where the Clover bridge's output is written. Kept in userData so it survives
   reinstalls and is writable in a packaged app. Shown in Settings -> Card Terminal. */
function getCloverLogPath() {
  return path.join(app.getPath('userData'), 'clover-bridge.log');
}

/* ------------------------------------------------------------------
   Generic card-terminal socket (1.4.19) — used by the Moneris Core
   Semi-Integrated driver (js/api/moneris.js). The renderer cannot open a
   TCP socket, so it asks here: connect, write one request, collect the reply.

   Everything sent and received is appended to terminal.log in userData
   with card numbers redacted, because Moneris does not publish the message
   format and the log is how the first real transaction reveals it.
------------------------------------------------------------------ */
function getTerminalLogPath() {
  return path.join(app.getPath('userData'), 'terminal.log');
}

/* TERMINAL-SOCKET-BEGIN  (tests/terminal-socket.test.js extracts this block) */

/* Terminals live on the pharmacy's own network. Refusing anything that is not
   a private IPv4 address means this channel can never be pointed at the
   internet, whatever ends up in the settings box. */
function isPrivateIPv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host || '').trim());
  if (!m) return false;
  const o = m.slice(1).map(Number);
  if (o.some(n => n > 255)) return false;
  return o[0] === 10 || o[0] === 127 ||
         (o[0] === 172 && o[1] >= 16 && o[1] <= 31) ||
         (o[0] === 192 && o[1] === 168) ||
         (o[0] === 169 && o[1] === 254);
}

/* Never let a card number reach the log: any run of 12-19 digits keeps only
   its last 4. Control bytes are shown as \xNN so framing is visible. */
function redactForTerminalLog(text) {
  return String(text ?? '')
    .replace(/\d{12,19}/g, d => '[card ****' + d.slice(-4) + ']')
    .replace(/[\x00-\x1f\x7f]/g, c => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0'));
}

/* Connect, optionally write `data`, and collect the reply.
   The reply is considered complete when the terminal closes the socket, or
   after `idleMs` of silence once something has arrived. A reply of at most
   `ackMaxLen` bytes is treated as a bare acknowledgement (terminals commonly
   ACK at once and answer after the card is run) and waiting continues.
   Resolves — never rejects — with { ok, data?, message?, cancelled? }.
   `hooks.onSocket` receives the live socket so a caller can cancel it.     */
function terminalSocketExchange(netLib, opts, log, hooks) {
  const host      = String(opts.host || '').trim();
  const port      = parseInt(opts.port, 10);
  const timeoutMs = Math.min(Math.max(parseInt(opts.timeoutMs, 10) || 120000, 1000), 300000);
  const idleMs    = Math.min(Math.max(parseInt(opts.idleMs, 10) || 800, 100), 10000);
  const ackMaxLen = Math.max(parseInt(opts.ackMaxLen, 10) || 0, 0);
  const label     = String(opts.label || 'terminal');
  const say       = (line) => { try { log(`[${label}] ${line}`); } catch (_) {} };

  return new Promise((resolve) => {
    if (!isPrivateIPv4(host)) {
      say(`refused: "${host}" is not a local network address`);
      return resolve({ ok: false, message: 'The terminal address must be a local network IP address, e.g. 192.168.0.50.' });
    }
    if (!(port > 0 && port < 65536)) {
      say(`refused: bad port "${opts.port}"`);
      return resolve({ ok: false, message: 'The terminal port must be a number between 1 and 65535.' });
    }

    let done = false, buf = '', idleTimer = null;
    const sock = new netLib.Socket();
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(overall); clearTimeout(idleTimer);
      try { sock.destroy(); } catch (_) {}
      resolve(result);
    };
    const overall = setTimeout(() => {
      say(`timeout after ${timeoutMs}ms` + (buf ? ` — partial reply: ${redactForTerminalLog(buf)}` : ' — no reply'));
      finish({ ok: false, message: 'The terminal did not answer in time. Check the transaction on the terminal before retrying.' });
    }, timeoutMs);

    if (hooks && typeof hooks.onSocket === 'function') {
      hooks.onSocket({ cancel: () => { say('cancelled by the POS'); finish({ ok: false, cancelled: true, message: 'Cancelled' }); } });
    }

    sock.once('error', (err) => {
      say(`error: ${err.code || ''} ${err.message}`);
      const msg = err.code === 'ECONNREFUSED' ? 'The terminal refused the connection — check the port, and that integration is switched on at the terminal.'
                : err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH' || err.code === 'ETIMEDOUT'
                  ? 'The terminal could not be reached — check its IP address and that it is on the same network.'
                : `Terminal connection failed: ${err.message}`;
      finish({ ok: false, message: msg });
    });

    sock.connect(port, host, () => {
      say(`connected ${host}:${port}`);
      if (opts.data === null || opts.data === undefined) {
        return finish({ ok: true, data: '' });               // connection test only
      }
      say(`SEND ${redactForTerminalLog(opts.data)}`);
      sock.write(String(opts.data), 'latin1');
    });

    sock.on('data', (chunk) => {
      buf += chunk.toString('latin1');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (buf.length <= ackMaxLen) {
          say(`ACK  ${redactForTerminalLog(buf)} — still waiting for the result`);
          buf = '';
          return;
        }
        say(`RECV ${redactForTerminalLog(buf)}`);
        finish({ ok: true, data: buf });
      }, idleMs);
    });

    sock.once('close', () => {
      if (done) return;
      if (buf) { say(`RECV ${redactForTerminalLog(buf)} (terminal closed the connection)`); finish({ ok: true, data: buf }); }
      else     { say('terminal closed the connection without replying'); finish({ ok: false, message: 'The terminal closed the connection without replying.' }); }
    });
  });
}
/* TERMINAL-SOCKET-END */

let activeTerminalExchange = null;

function appendTerminalLog(line) {
  try {
    const p = getTerminalLogPath();
    try { if (fs.statSync(p).size > 2 * 1024 * 1024) fs.writeFileSync(p, ''); } catch (_) {}
    fs.appendFileSync(p, `${new Date().toISOString()} ${line}\n`, 'utf8');
  } catch (_) {}
}

function startCloverBridge() {
  const cloverDir = app.isPackaged
    ? path.join(process.resourcesPath, 'app', 'clover-local-pay')
    : path.join(__dirname, '..', 'clover-local-pay');

  const serverJs  = path.join(cloverDir, 'server.js');
  if (!fs.existsSync(serverJs)) {
    console.log('Clover bridge not found — skipping.');
    return;
  }

  // Ensure .env exists — create a blank one if missing so server.js doesn't crash
  const envPath     = path.join(cloverDir, '.env');
  const envExample  = path.join(cloverDir, '.env.example');
  if (!fs.existsSync(envPath)) {
    // Copy from .env.example if available, otherwise write minimal placeholder
    if (fs.existsSync(envExample)) {
      fs.copyFileSync(envExample, envPath);
      console.log('Clover bridge: created .env from .env.example');
    } else {
      fs.writeFileSync(envPath,
        '# Set CLOVER_DEVICE_IP to your Clover terminal IP address\n' +
        'CLOVER_DEVICE_IP=\nCLOVER_DEVICE_PORT=12345\nCLOVER_POS_ID=PharmacyPOS\nPORT=3001\n');
      console.log('Clover bridge: created blank .env');
    }
  }

  // Only start if a real device IP is configured
  const envContent = fs.readFileSync(envPath, 'utf8');
  const ipMatch    = envContent.match(/CLOVER_DEVICE_IP\s*=\s*(\d+\.\d+\.\d+\.\d+)/);
  if (!ipMatch || ipMatch[1] === '192.168.1.100') {
    console.log('Clover bridge: no real device IP in .env — skipping. Configure in Settings → API Credentials → Clover.');
    return;
  }

  // Kill any existing bridge process before (re)starting
  if (cloverProcess) { try { cloverProcess.kill(); } catch(_) {} cloverProcess = null; }

  console.log('Starting Clover Local Pay bridge (in-app, using Electron runtime)...');

  // The bridge used to run with stdio:'ignore', so everything it printed —
  // including the terminal's full payment payload — was discarded, and a card
  // problem could not be diagnosed at all (CLAUDE.md 1.4.12). Send its output to
  // a log file instead, trimmed when it gets large so it cannot grow unbounded.
  let stdioTarget = 'ignore';
  try {
    const logPath = getCloverLogPath();
    try {
      const st = fs.statSync(logPath);
      if (st.size > 2 * 1024 * 1024) fs.truncateSync(logPath, 0);
    } catch (_) { /* no log yet */ }
    const fd = fs.openSync(logPath, 'a');
    fs.writeSync(fd, `\n=== bridge started ${new Date().toISOString()} ===\n`);
    stdioTarget = ['ignore', fd, fd];
  } catch (e) {
    console.warn('Clover bridge: could not open log file —', e.message);
  }

  // Run the bridge with Electron's OWN bundled Node runtime — no separate Node.js
  // install needed. ELECTRON_RUN_AS_NODE=1 makes the app binary behave as plain Node.
  cloverProcess = spawn(process.execPath, [serverJs], {
    cwd:   cloverDir,
    env:   { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: stdioTarget,
    detached: false,
  });

  cloverProcess.on('error', (err) => {
    console.warn('Clover bridge spawn error:', err.message, '— trying system node as fallback');
    try {
      cloverProcess = spawn('node', [serverJs], {
        cwd: cloverDir, env: { ...process.env }, stdio: stdioTarget, detached: false,
      });
      cloverProcess.on('error', e => console.warn('Clover bridge unavailable:', e.message));
    } catch (e) { console.warn('Clover bridge unavailable:', e.message); }
  });

  cloverProcess.on('exit', (code) => {
    console.log('Clover bridge exited with code', code);
    cloverProcess = null;
  });
}

/* ------------------------------------------------------------------
   App file location
   • Packaged → <install>/resources/app/
   • Dev       → parent folder (pharmacy-pos/)
------------------------------------------------------------------ */
function getAppDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app')
    : path.join(__dirname, '..');
}

/* ------------------------------------------------------------------
   Find sql-config.json
   Checks next to the exe first, then the electron-app dev folder.
------------------------------------------------------------------ */
function getSqlConfigPath() {
  const candidates = [
    path.join(app.getPath('userData'), 'sql-config.json'), // %AppData%\pharmacy-pos\
    path.join(process.resourcesPath || __dirname, 'sql-config.json'), // packaged
    path.join(__dirname, 'sql-config.json'),               // dev
  ];
  return candidates.find(p => fs.existsSync(p)) || null;
}

/* ------------------------------------------------------------------
   Connect to WinRx SQL Server
------------------------------------------------------------------ */
/* SQL-POOL-BEGIN  (tests/sql-pool.test.js extracts this block)

   1.4.20 — why this was rewritten.
   The app connected with mssql's GLOBAL pool: `sql.connect(config)`. That call
   IGNORES its config when a global pool already exists and simply hands back
   the live one. Settings -> WinRx Connection -> "Test Connection" did
   `const pool = await sql.connect(config); await pool.close();` — so testing
   the connection CLOSED THE LIVE POOL. `sqlPool` still pointed at the dead
   object, every lookup then failed with "Connection is closed.", Settings
   kept reporting "connected" (it only checked that the variable was set), and
   nothing reconnected until the app was restarted.

   Now: every pool is its own `new ConnectionPool` (a test can never touch the
   live one), the last good config is remembered, and ensureSqlPool() brings a
   closed pool back before a request is answered.                           */
let lastSqlConfig   = null;   // what the live pool was opened with
let refillRxCol     = null;   // REFILL's FK to RX on THIS database (see REFILL-FK)
let drugScheduleCol = null;   // DRUG's schedule/narcotic column, '' = none found (see NARCOTIC)
let sqlReconnecting = null;   // single-flight: one reconnect at a time
let sqlLastFailAt   = 0;      // when the last reconnect attempt failed
const SQL_RETRY_COOLDOWN_MS = 5000;

function sqlDriverConfig(config) {
  return {
    server:   config.server,
    database: config.database,
    user:     config.user,
    password: config.password,
    options: {
      trustServerCertificate: true,
      enableArithAbort:       true,
    },
  };
}

function sqlPoolIsLive() {
  return !!(sqlPool && sqlPool.connected);
}

async function connectSQL(configOverride) {
  // Close existing pool if reconnecting
  if (sqlPool) {
    try { await sqlPool.close(); } catch (_) {}
    sqlPool = null;
  }
  refillRxCol = null;      // another server/database may name its columns differently
  drugScheduleCol = null;

  let config = configOverride;
  if (!config) {
    const configPath = getSqlConfigPath();
    if (!configPath) {
      console.log('sql-config.json not found — running without local SQL (will use Cloudflare Worker)');
      return;
    }
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (e) {
      console.error('Failed to read sql-config.json:', e.message);
      return;
    }
  }

  try {
    const sql  = require('mssql');
    const pool = new sql.ConnectionPool(sqlDriverConfig(config));
    // Without a listener, a connection error on an idle pool is an unhandled
    // 'error' event — which would take the whole app down.
    pool.on('error', (err) => console.error('WinRx SQL pool error:', err && err.message));
    await pool.connect();
    sqlPool       = pool;
    lastSqlConfig = config;
    console.log('✓ Connected to WinRx SQL Server:', config.server, '/', config.database);
  } catch (e) {
    console.error('✗ WinRx SQL connection failed:', e.message);
    sqlPool = null;
    // Keep the config even though this attempt failed: the server may simply
    // be down right now, and ensureSqlPool() should be able to try it again.
    lastSqlConfig = config;
  }
}

/* Make sure there is a live pool, reconnecting if it was closed or lost.
   Concurrent callers share ONE reconnect instead of each opening a pool.
   Returns true when a live pool is available. */
async function ensureSqlPool() {
  if (sqlPoolIsLive()) return true;
  if (!sqlReconnecting) {
    // While the server is down every lookup would otherwise wait out a full
    // connection timeout. After a failed attempt, answer "not connected" at
    // once for a few seconds instead of queueing the till behind retries.
    if (Date.now() - sqlLastFailAt < SQL_RETRY_COOLDOWN_MS) return false;
    console.log('WinRx SQL connection is not live — reconnecting…');
    sqlReconnecting = connectSQL(lastSqlConfig || undefined)
      .catch(() => {})
      .then(() => {
        sqlReconnecting = null;
        if (!sqlPoolIsLive()) sqlLastFailAt = Date.now();
      });
  }
  await sqlReconnecting;
  return sqlPoolIsLive();
}

/* Try a set of credentials WITHOUT touching the live pool. */
async function testSqlConnection(config) {
  let pool = null;
  try {
    const sql = require('mssql');
    pool = new sql.ConnectionPool(sqlDriverConfig(config));
    pool.on('error', () => {});
    await pool.connect();
    return { ok: true, message: `Connected to ${config.server} / ${config.database}` };
  } catch (e) {
    return { ok: false, message: e.message };
  } finally {
    if (pool) { try { await pool.close(); } catch (_) {} }
  }
}
/* SQL-POOL-END */

/* REFILL-FK-BEGIN  (tests/winrx-schema.test.js extracts this block)

   REFILL points at RX through RERXNUM here, but a WinRx schema note from the
   owner says the column is named REFILLRXNUM on some installs and that an
   integration has to detect which one is present. Every Accounts Receivable
   query joins REFILL to RX, so with the other name all of them throw "Invalid
   column name" at once — and /getPatientProfile's only fallback covers the
   DRUG join, not the FK, so the whole AR screen would fail rather than lose a
   drug name. Resolve the name once per connection and reuse it.            */
const REFILL_RX_CANDIDATES = ['RERXNUM', 'REFILLRXNUM'];
let refillFkResolving = null;        // single-flight, like ensureSqlPool()

/* Only ever a name read out of INFORMATION_SCHEMA or the list above, but it is
   interpolated into SQL, so it is checked rather than trusted. */
function safeSqlName(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')) ? String(name) : null;
}

async function refillRxColumn() {
  if (refillRxCol) return refillRxCol;
  if (!refillFkResolving) {
    refillFkResolving = (async () => {
      try {
        const result = await sqlPool.request().query(`
          SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_NAME = 'REFILL'
        `);
        const have = result.recordset.map(r => String(r.COLUMN_NAME || '').toUpperCase());
        const hit  = REFILL_RX_CANDIDATES.find(c => have.includes(c))
          // Neither known name: anything else that reads like an Rx number, so
          // a third spelling is found instead of failing every AR query.
          || have.find(n => n.endsWith('RXNUM') && n !== 'RXNUM');
        refillRxCol = safeSqlName(hit) || REFILL_RX_CANDIDATES[0];
        if (refillRxCol !== REFILL_RX_CANDIDATES[0]) {
          console.log(`WinRx REFILL joins RX on ${refillRxCol} (not ${REFILL_RX_CANDIDATES[0]})`);
        }
      } catch (e) {
        // A read-only login may not be able to read the schema. Assume the name
        // this pharmacy uses rather than refusing to answer at all.
        console.warn(`Could not read REFILL's columns, assuming ${REFILL_RX_CANDIDATES[0]}:`, e.message);
        refillRxCol = REFILL_RX_CANDIDATES[0];
      }
    })().then(() => { refillFkResolving = null; });
  }
  await refillFkResolving;
  return refillRxCol;
}
/* REFILL-FK-END */

/* ------------------------------------------------------------------
   IPC handlers — called from Settings → SQL Connection tab
------------------------------------------------------------------ */
function registerIpcHandlers() {
  // Generate a real PDF from receipt HTML using Chromium's print engine.
  // Uses a temp file (NOT data: URL) so large logos don't hit Chromium's 2MB limit.
  ipcMain.handle('generate-receipt-pdf', async (_, htmlDocument) => {
    const os   = require('os');
    return new Promise((resolve) => {
      let win;
      let tmpFile;
      try {
        tmpFile = path.join(os.tmpdir(), 'pos-rcpt-' + Date.now() + '.html');
        fs.writeFileSync(tmpFile, htmlDocument, 'utf8');

        // 302 px wide = 80 mm at 96 dpi — matches the thermal wrapper width
        win = new BrowserWindow({
          show:   false,
          width:  302,
          height: 800,
          webPreferences: { nodeIntegration: false, contextIsolation: true },
        });

        win.loadFile(tmpFile);

        win.webContents.once('did-finish-load', async () => {
          // Wait for layout/paint to complete before capturing
          await new Promise(r => setTimeout(r, 500));
          /* printToPDF's custom pageSize is in INCHES (Electron 21 changed it
             from microns; webContents.print below is still microns, which is
             why silent printing was fine and the saved PDF was not). The old
             80000 x 2000000 was therefore read as an 80,000-inch page.
             The height follows the measured content, as the silent-print path
             already does — a fixed 2 m roll would attach a mostly blank page
             to the patient's record. */
          let heightIn = 8;
          try {
            const px = await win.webContents.executeJavaScript(
              'Math.ceil(document.documentElement.scrollHeight)');
            if (px > 0) heightIn = (px + 8) / 96;          // +8px so rounding cannot spill a 2nd page
          } catch (_) {}
          heightIn = Math.min(Math.max(heightIn, 2), 200);

          try {
            const pdfBuffer = await win.webContents.printToPDF({
              margins:           { top: 0, bottom: 0, left: 0, right: 0 },
              pageSize:          { width: 80 / 25.4, height: heightIn },  // 80 mm roll, inches
              printBackground:   true,
              landscape:         false,
              preferCSSPageSize: false,
            });
            win.close();
            try { fs.unlinkSync(tmpFile); } catch (_) {}
            resolve(Buffer.from(pdfBuffer).toString('base64'));
          } catch (e) {
            console.error('generate-receipt-pdf printToPDF error:', e.message);
            try { win.close(); } catch (_) {}
            try { fs.unlinkSync(tmpFile); } catch (_) {}
            resolve(null);
          }
        });

        win.webContents.once('did-fail-load', () => {
          console.error('generate-receipt-pdf: page failed to load');
          try { win.close(); } catch (_) {}
          try { fs.unlinkSync(tmpFile); } catch (_) {}
          resolve(null);
        });
      } catch (e) {
        console.error('generate-receipt-pdf error:', e.message);
        try { if (win) win.close(); } catch (_) {}
        try { if (tmpFile) fs.unlinkSync(tmpFile); } catch (_) {}
        resolve(null);
      }
    });
  });

  // Generate an A5 PDF — used for WinRx document inbox folder drop.
  // Uses a temp file (avoids 2 MB data: URL limit) and waits for two
  // animation frames to guarantee Chromium has fully painted the page.
  ipcMain.handle('generate-a5-pdf', async (_, htmlDocument) => {
    const os = require('os');

    return new Promise((resolve) => {
      let win;
      let tmpFile;
      try {
        // Write HTML to temp file so loadFile() can read it
        tmpFile = path.join(os.tmpdir(), 'pos-a5-' + Date.now() + '.html');
        fs.writeFileSync(tmpFile, htmlDocument, 'utf8');
        console.log('generate-a5-pdf: wrote', tmpFile, fs.statSync(tmpFile).size, 'bytes');

        // Use a generous window size — content uses CSS % widths so pixel size
        // doesn't affect layout; we just need the window to exist so Chromium renders
        win = new BrowserWindow({
          show:   false,
          width:  794,   // A5 at 96 dpi = 559 px; use 794 (A4 width) for headroom
          height: 1123,  // A4 height at 96 dpi — content is paginated by @page CSS
          webPreferences: { nodeIntegration: false, contextIsolation: true },
        });

        win.loadFile(tmpFile);

        win.webContents.once('did-finish-load', async () => {
          console.log('generate-a5-pdf: did-finish-load fired');
          try {
            // Wait for two paint frames — more reliable than a fixed timeout
            await win.webContents.executeJavaScript(
              'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'
            );
            // Small extra buffer for any deferred layout
            await new Promise(r => setTimeout(r, 200));

            const pdfBuffer = await win.webContents.printToPDF({
              margins:           { top: 0, bottom: 0, left: 0, right: 0 },  // @page CSS handles margins
              preferCSSPageSize: true,  // use @page{size:A5 portrait} from the HTML
              printBackground:   true,
              landscape:         false,
            });

            console.log('generate-a5-pdf: PDF size', pdfBuffer.length, 'bytes');
            win.close();
            try { fs.unlinkSync(tmpFile); } catch (_) {}
            resolve(Buffer.from(pdfBuffer).toString('base64'));
          } catch (e) {
            console.error('generate-a5-pdf printToPDF error:', e.message);
            try { win.close(); } catch (_) {}
            try { fs.unlinkSync(tmpFile); } catch (_) {}
            resolve(null);
          }
        });

        win.webContents.once('did-fail-load', (ev, code, desc) => {
          console.error('generate-a5-pdf: page failed to load —', code, desc);
          try { win.close(); } catch (_) {}
          try { fs.unlinkSync(tmpFile); } catch (_) {}
          resolve(null);
        });

      } catch (e) {
        console.error('generate-a5-pdf error:', e.message);
        try { if (win) win.close(); } catch (_) {}
        try { if (tmpFile) fs.unlinkSync(tmpFile); } catch (_) {}
        resolve(null);
      }
    });
  });

  // List installed printers available to Chromium
  ipcMain.handle('get-printers', async () => {
    if (!mainWindow) return [];
    try {
      const list = await mainWindow.webContents.getPrintersAsync();
      return list.map(p => ({
        name:      p.name,
        isDefault: p.isDefault || false,
        status:    p.status,          // 0 = idle/ready
      }));
    } catch (e) {
      console.error('get-printers error:', e.message);
      return [];
    }
  });

  // Print receipt HTML silently to a named printer (no dialog)
  ipcMain.handle('print-receipt-html', async (_, { html, printerName, paperMm }) => {
    return new Promise((resolve) => {
      let win;
      try {
        const paperW  = parseInt(paperMm) || 80;          // thermal roll paper width
        // Printable width (matches wrapThermal in print.js) — avoids right-edge clipping
        const widthMm = paperW >= 80 ? 72 : paperW >= 72 ? 64 : 48;
        const widthPx = Math.round(widthMm * 3.7795);     // 96 dpi
        win = new BrowserWindow({
          show:   false,
          width:  widthPx,
          height: 1200,
          webPreferences: { nodeIntegration: false, contextIsolation: true },
        });

        win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));

        win.webContents.once('did-finish-load', async () => {
          // Measure the actual rendered content height so the page is exactly
          // as tall as the receipt — no blank paper fed, content not cut off.
          let contentMm = 150;
          try {
            const px = await win.webContents.executeJavaScript(
              'Math.ceil(document.body.scrollHeight)'
            );
            if (px && px > 0) contentMm = px / 3.7795 + 4;  // +4mm bottom padding for the cut
          } catch (_) {}

          win.webContents.print(
            {
              silent:          true,
              printBackground: true,
              deviceName:      printerName,
              margins:         { marginType: 'none' },     // thermal printers handle their own edges
              // Page sized to the roll width × measured content height (microns)
              pageSize:        { width: widthMm * 1000, height: Math.round(contentMm * 1000) },
            },
            (success, failureReason) => {
              try { win.close(); } catch {}
              resolve({ ok: success, reason: failureReason || null });
            }
          );
        });

        win.webContents.once('did-fail-load', () => {
          try { win.close(); } catch {}
          resolve({ ok: false, reason: 'Page failed to load' });
        });
      } catch (e) {
        try { if (win) win.close(); } catch {}
        resolve({ ok: false, reason: e.message });
      }
    });
  });

  // Send email directly via SMTP (nodemailer) — no Cloudflare Worker needed
  ipcMain.handle('send-email', async (_, { smtpHost, smtpPort, smtpEncryption,
                                           smtpUser, smtpPass,
                                           fromEmail, fromName, replyTo,
                                           to, subject, htmlBody, textBody }) => {
    try {
      const enc = (smtpEncryption || 'starttls').toLowerCase();
      const transporter = nodemailer.createTransport({
        host:   smtpHost,
        port:   parseInt(smtpPort) || 587,
        secure: enc === 'ssl',          // true = TLS on connect (port 465)
        auth:   { user: smtpUser, pass: smtpPass },
        tls:    { rejectUnauthorized: false },   // accept self-signed certs on local servers
      });

      await transporter.sendMail({
        from:    fromName ? `"${fromName}" <${fromEmail || smtpUser}>` : (fromEmail || smtpUser),
        to,
        replyTo: replyTo || undefined,
        subject,
        html:    htmlBody  || undefined,
        text:    textBody  || undefined,
      });

      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // Save a base64-encoded PDF to a local folder path
  // Body: { base64, filename, folderPath }
  // Creates the folder (and monthly subfolder) if it doesn't exist
  ipcMain.handle('save-pdf-file', async (_, { base64, filename, folderPath }) => {
    if (!base64 || !filename || !folderPath) {
      return { ok: false, error: 'base64, filename, and folderPath are all required' };
    }
    try {
      const safeName  = path.basename(filename).replace(/[^a-zA-Z0-9._\-]/g, '_');
      const fullPath  = path.join(folderPath, safeName);
      const buf       = Buffer.from(base64, 'base64');
      fs.writeFileSync(fullPath, buf);
      console.log('[save-pdf-file] Saved:', fullPath, `(${buf.length} bytes)`);
      return { ok: true, path: fullPath };
    } catch (e) {
      console.error('[save-pdf-file] Error:', e.message);
      return { ok: false, error: e.message };
    }
  });

  // List the faxes waiting in the pharmacy's incoming-fax folder. Read-only:
  // it never moves or deletes anything, so the fax service's own folder is
  // left exactly as it was.
  /* The one record of which arriving faxes have already been copied into
     WinRx's folder. The Send button below and the Windows task further down
     BOTH read and write it, so the two can never copy the same fax twice —
     which in WinMail would be two faxes. Keyed on name + size, not on the
     timestamp: a fax service names each arrival uniquely, and a time compared
     between Node and PowerShell is the part that would go wrong. */
  const faxSentLog = () => path.join(app.getPath('userData'), 'fax-sent.log');
  const faxKey     = (name, size) => `${name}|${size}`;
  async function faxSentKeys() {
    try {
      const txt = await fs.promises.readFile(faxSentLog(), 'utf8');
      return new Set(txt.split(/\r?\n/).filter(Boolean));
    } catch (_) { return new Set(); }   // no log yet = nothing has gone across
  }

  ipcMain.handle('list-fax-files', async (_, { folderPath, limit } = {}) => {
    if (!folderPath) return { ok: false, error: 'No folder set', files: [] };
    const cap  = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 500);
    const seen = await faxSentKeys();
    try {
      const names = await fs.promises.readdir(folderPath);
      const files = [];
      for (const name of names) {
        if (!/\.(pdf|tif|tiff|png|jpg|jpeg)$/i.test(name)) continue;
        try {
          const st = await fs.promises.stat(path.join(folderPath, name));
          if (!st.isFile()) continue;
          files.push({ name, path: path.join(folderPath, name), size: st.size,
                       modified: st.mtimeMs, sent: seen.has(faxKey(name, st.size)) });
        } catch (_) { /* a file that vanished mid-listing is not an error */ }
      }
      files.sort((a, b) => b.modified - a.modified);
      return { ok: true, folder: folderPath, total: files.length, files: files.slice(0, cap) };
    } catch (e) {
      return { ok: false, error: e.code === 'ENOENT' ? 'Folder not found' : (e.code || e.message), files: [] };
    }
  });

  /* Hand a received fax to WinRx by COPYING IT INTO THE FOLDER, and nothing
     else. No SQL, deliberately — WinMail watches its inbound fax folder and
     writes its own inbox row when it next refreshes (observed on the real
     system in 2.1.13), so the POS writing a row as well produced a SECOND,
     blank entry for the same fax. This is also why it must not go through
     SQL_ROUTES: a fax must still reach WinRx when WinRx's SQL Server is down
     (the same reasoning that keeps /save-pdf-file out of it, gotcha 17).
     The source is COPIED, never moved. */
  ipcMain.handle('copy-fax-file', async (_, { sourcePath, destFolder, force } = {}) => {
    if (!sourcePath)  return { ok: false, error: 'No fax file chosen' };
    if (!destFolder)  return { ok: false, skipped: true,
      error: 'No WinRx fax folder set — nothing was sent. Settings → WinRx & McKesson → WinRx Inbound Fax.' };
    let st;
    try {
      st = await fs.promises.stat(sourcePath);
      if (!st.isFile()) return { ok: false, error: 'That is not a file' };
    } catch (e) { return { ok: false, error: `Cannot read ${sourcePath}: ${e.code || e.message}` }; }

    const key = faxKey(path.basename(sourcePath), st.size);
    if (!force && (await faxSentKeys()).has(key)) {
      return { ok: false, already: true,
        error: 'That fax is already in WinRx\u2019s fax folder — sending it again would list it twice in WinMail.' };
    }

    const now  = new Date();
    const pad  = (n) => String(n).padStart(2, '0');
    const base = path.basename(sourcePath).replace(/[^a-zA-Z0-9._\-]/g, '_');
    const name = `POSFAX${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
                 `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}_${base}`;
    const dest = path.join(destFolder, name);
    try {
      await fs.promises.copyFile(sourcePath, dest);
      // Recorded after the copy, so a failed copy never marks a fax as sent.
      await fs.promises.appendFile(faxSentLog(), key + '\n').catch(() => {});
      return { ok: true, file: dest, stored: name, folder: destFolder };
    } catch (e) {
      return { ok: false, error: `Could not copy the fax into ${destFolder}: ${e.code || e.message}` };
    }
  });

  /* FAX-SCHEDULE — copy new faxes across every few minutes, with or without
     the POS open. Windows' own Task Scheduler does the repeating; all the POS
     does is write the script it runs and register, query, run or delete the
     task from Settings, so nobody has to open Task Scheduler or a command
     prompt. The script shares fax-sent.log with the Send button above, so the
     two never copy the same fax. The folders are written INTO the script, not
     passed as task arguments — one level of quoting instead of three — so it
     is rewritten whenever the schedule is switched on. No SQL, nothing moved,
     nothing deleted: the same rules as the manual push (gotcha 17). */
  const FAX_TASK      = 'PharmacyPOS Fax to WinRx';
  const faxScriptPath = () => path.join(app.getPath('userData'), 'fax-to-winrx.ps1');
  const faxVbsPath    = () => path.join(app.getPath('userData'), 'fax-to-winrx.vbs');
  const psStr         = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const vbsStr        = (v) => `"${String(v).replace(/"/g, '""')}"`;
  /* The task launches WSCRIPT, not PowerShell. Task Scheduler runs a console
     program in the logged-on session, so `powershell -File …` puts a black
     window on the till every few minutes — `-WindowStyle Hidden` only hides
     it after the console host has already appeared, so it still flashes.
     wscript has no console of its own and starts PowerShell with window style
     0, so nothing is ever drawn.
     shortcut: a locked-down PC may block wscript; then the task fails and
     Send waiting faxes now reports it. Upgrade to a compiled launcher only if
     that actually happens. */
  const faxTaskRun    = () => `wscript.exe "${faxVbsPath()}" //B //Nologo`;
  const faxVbs        = () =>
    "' Written by Pharmacy POS - runs the fax copy with no window on screen.\r\n" +
    'CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File " & ' +
    `Chr(34) & ${vbsStr(faxScriptPath())} & Chr(34), 0, False\r\n`;
  // The same thing as one line the owner can paste into a command prompt.
  const faxTaskCommand = (every) =>
    `schtasks /Create /F /SC MINUTE /MO ${every} /TN "${FAX_TASK}" ` +
    `/TR "${faxTaskRun().replace(/"/g, '\\"')}"`;

  /* The run log. A scheduled task that does nothing looks identical to one
     that is not running at all, so the script says what it did and why on
     every run — this is the only window into it once the console is hidden. */
  const faxRunLogPath = () => path.join(app.getPath('userData'), 'fax-schedule.log');

  const faxScript = (src, dst, log) => [
    '# Written by Pharmacy POS - Settings > WinRx Inbound Fax.',
    '# Copies new faxes into WinRx\'s fax folder. WinMail lists them itself on',
    '# Refresh. Nothing is moved, renamed in the source, or deleted.',
    `$Src = ${psStr(src)}`,
    `$Dst = ${psStr(dst)}`,
    `$Log = ${psStr(log)}`,
    `$Run = ${psStr(faxRunLogPath())}`,
    '',
    'function Say($m) {',
    '  try {',
    "    Add-Content -LiteralPath $Run -Value ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $m)",
    '  } catch { }',
    '}',
    '# Trimmed once per run, not once per line: a backlog can be hundreds of',
    '# copies and each one writes a line.',
    'try {',
    '  if ((Test-Path -LiteralPath $Run) -and ((Get-Item -LiteralPath $Run).Length -gt 262144)) {',
    '    Set-Content -LiteralPath $Run -Value (Get-Content -LiteralPath $Run -Tail 200)',
    '  }',
    '} catch { }',
    '',
    '# A scheduled task does not inherit Explorer\'s drive mappings, so Z:\\... can',
    '# be missing even though it works for the person sitting at the PC. The',
    '# letter is translated back to the share it points at before giving up.',
    'function Reachable($p) {',
    "  if (Test-Path -LiteralPath $p) { return $p }",
    "  if ($p -match '^([A-Za-z]):(\\\\.*)$') {",
    '    try {',
    "      $unc = (Get-ItemProperty -Path ('HKCU:\\Network\\' + $Matches[1]) -Name RemotePath -ErrorAction Stop).RemotePath",
    '      if ($unc) {',
    '        $alt = $unc.TrimEnd(\'\\\') + $Matches[2]',
    "        if (Test-Path -LiteralPath $alt) { Say ('using ' + $alt + ' for ' + $p); return $alt }",
    '      }',
    '    } catch { }',
    '  }',
    '  return $null',
    '}',
    '',
    '$Src = Reachable $Src',
    "if (-not $Src) { Say 'STOP - the incoming fax folder is not reachable from the scheduled task'; exit 1 }",
    '$Dst = Reachable $Dst',
    "if (-not $Dst) { Say 'STOP - the WinRx fax folder is not reachable from the scheduled task'; exit 1 }",
    '',
    '$seen = @{}',
    'if (Test-Path -LiteralPath $Log) { foreach ($l in Get-Content -LiteralPath $Log) { if ($l) { $seen[$l] = 1 } } }',
    '$copied = 0; $already = 0; $failed = 0',
    'foreach ($f in Get-ChildItem -LiteralPath $Src -File) {',
    "  if ($f.Extension -notmatch '^\\.(pdf|tif|tiff|png|jpg|jpeg)$') { continue }",
    "  $key = $f.Name + '|' + $f.Length",
    '  if ($seen.ContainsKey($key)) { $already++; continue }',
    "  $name = 'POSFAX' + (Get-Date).ToString('yyyyMMddHHmmss') + '_' + ($f.Name -replace '[^a-zA-Z0-9._\\-]', '_')",
    '  try {',
    '    Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $Dst $name) -ErrorAction Stop',
    '    Add-Content -LiteralPath $Log -Value $key',
    '    $copied++',
    "    Say ('copied ' + $f.Name + ' -> ' + $name)",
    '  } catch {',
    '    # One unreadable fax must not stop the rest of the run.',
    '    $failed++',
    "    Say ('FAILED ' + $f.Name + ' - ' + $_.Exception.Message)",
    '  }',
    '}',
    "Say ('run finished - ' + $copied + ' copied, ' + $already + ' already sent, ' + $failed + ' failed')",
    '',
  ].join('\r\n');

  const schtasks = (args) => new Promise((resolve) =>
    execFile('schtasks', args, { windowsHide: true }, (err, stdout, stderr) => resolve({
      ok:    !err,
      out:   String(stdout || ''),
      error: err ? (String(stderr || '').trim() || err.message) : '',
    })));

  ipcMain.handle('fax-schedule', async (_, { action, srcFolder, destFolder, minutes } = {}) => {
    const every   = Math.min(Math.max(parseInt(minutes, 10) || 5, 1), 1440);
    const command = faxTaskCommand(every);

    // What the last runs did. Readable anywhere, because a log is the only
    // way to tell a task that ran and copied nothing from one that never ran.
    if (action === 'log') {
      try {
        const txt = await fs.promises.readFile(faxRunLogPath(), 'utf8');
        return { ok: true, lines: txt.split(/\r?\n/).filter(Boolean).slice(-40), path: faxRunLogPath() };
      } catch (_) { return { ok: true, lines: [], path: faxRunLogPath() }; }
    }

    if (process.platform !== 'win32') {
      return { ok: false, unsupported: true, command,
               error: 'Scheduling needs Windows — Task Scheduler is what repeats the job.' };
    }

    if (action === 'status') {
      const r = await schtasks(['/Query', '/TN', FAX_TASK, '/FO', 'LIST']);
      return { ok: true, exists: r.ok, detail: r.out.trim(), command, script: faxScriptPath(),
               windowless: /wscript/i.test(r.out) };
    }
    if (action === 'remove') {
      const r = await schtasks(['/Delete', '/TN', FAX_TASK, '/F']);
      return { ok: r.ok, removed: r.ok, command, error: r.error };
    }
    if (action === 'run') {
      const r = await schtasks(['/Run', '/TN', FAX_TASK]);
      return { ok: r.ok, ran: r.ok, command, error: r.error };
    }

    if (!srcFolder || !destFolder) {
      return { ok: false, command,
               error: 'Set both fax folders first — there is nothing to copy between.' };
    }
    try {
      await fs.promises.writeFile(faxScriptPath(), faxScript(srcFolder, destFolder, faxSentLog()), 'utf8');
      await fs.promises.writeFile(faxVbsPath(), faxVbs(), 'utf8');
    } catch (e) {
      return { ok: false, command, error: `Could not write ${faxScriptPath()}: ${e.code || e.message}` };
    }
    const r = await schtasks(['/Create', '/F', '/SC', 'MINUTE', '/MO', String(every),
                              '/TN', FAX_TASK, '/TR', faxTaskRun()]);
    return { ok: r.ok, created: r.ok, every, command, script: faxScriptPath(), error: r.error };
  });
  /* FAX-SCHEDULE-END */

  // Folder health for Settings → Save Folders: does the folder exist, and can
  // the app really write into it? Uses a real test write — on Windows,
  // access(W_OK) ignores folder permissions. Disconnected network / OneDrive
  // paths can hang, so every step times out.
  ipcMain.handle('check-folder', async (_, folderPath) => {
    const none = { ok: true, exists: false, isDir: false, writable: false };
    if (!folderPath) return none;
    const withTimeout = (p, ms = 4000) => Promise.race([p, new Promise((res, rej) =>
      setTimeout(() => rej(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })), ms))]);
    let st;
    try { st = await withTimeout(fs.promises.stat(folderPath)); }
    catch (e) { return { ...none, error: e.code || e.message }; }
    if (!st.isDirectory()) return { ok: true, exists: true, isDir: false, writable: false };
    const probe = path.join(folderPath, `.pos-write-test-${process.pid}-${Date.now()}`);
    try {
      await withTimeout(fs.promises.writeFile(probe, ''));
      await fs.promises.unlink(probe).catch(() => {});
      return { ok: true, exists: true, isDir: true, writable: true };
    } catch (e) {
      return { ok: true, exists: true, isDir: true, writable: false, error: e.code || e.message };
    }
  });

  // Open a folder in File Explorer. Directories ONLY — shell.openPath would
  // happily launch a file, so a path typed into Settings must never reach it
  // unless it is really a folder.
  ipcMain.handle('open-folder', async (_, folderPath) => {
    try {
      if (!folderPath) return { ok: false, error: 'No folder set' };
      const st = await fs.promises.stat(folderPath);
      if (!st.isDirectory()) return { ok: false, error: 'That path is not a folder' };
      const err = await shell.openPath(folderPath);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: e.code === 'ENOENT' ? 'Folder not found' : e.message };
    }
  });

  // Native folder picker — returns the chosen path (or null if cancelled).
  // 'createDirectory' lets the user make a new folder right in the dialog.
  ipcMain.handle('open-external', (_, url) => {
    shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('pick-folder', async (_, { current } = {}) => {
    try {
      const opts = {
        title: 'Select Folder',
        properties: ['openDirectory', 'createDirectory'],
      };
      if (current) opts.defaultPath = current;
      const result = await dialog.showOpenDialog(mainWindow, opts);
      if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, path: result.filePaths[0] };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // Write the Clover .env from Settings, then restart the in-app bridge.
  // Body: { CLOVER_DEVICE_IP, CLOVER_DEVICE_PORT, CLOVER_POS_ID, PORT }
  // Path to the bridge log, so Settings can show it and offer to open the folder.
  ipcMain.handle('get-clover-log-path', () => {
    try {
      const p = getCloverLogPath();
      return { path: p, dir: path.dirname(p), exists: fs.existsSync(p) };
    } catch (e) { return { path: null, dir: null, exists: false, error: e.message }; }
  });

  /* Card-terminal socket for non-Clover drivers (Moneris). One exchange at a
     time: a terminal can only run one card, and a second request while one is
     pending is always a mistake. */
  ipcMain.handle('terminal-socket', async (_, opts) => {
    if (activeTerminalExchange) {
      return { ok: false, message: 'The terminal is already busy with another transaction.' };
    }
    try {
      return await terminalSocketExchange(net, opts || {}, appendTerminalLog, {
        onSocket: (h) => { activeTerminalExchange = h; },
      });
    } finally {
      activeTerminalExchange = null;
    }
  });

  ipcMain.handle('terminal-socket-cancel', () => {
    if (activeTerminalExchange) { activeTerminalExchange.cancel(); return { ok: true }; }
    return { ok: false };
  });

  ipcMain.handle('get-terminal-log-path', () => {
    try {
      const p = getTerminalLogPath();
      return { path: p, dir: path.dirname(p), exists: fs.existsSync(p) };
    } catch (e) { return { path: null, dir: null, exists: false, error: e.message }; }
  });

  ipcMain.handle('save-clover-env', async (_, vals) => {
    try {
      const cloverDir = app.isPackaged
        ? path.join(process.resourcesPath, 'app', 'clover-local-pay')
        : path.join(__dirname, '..', 'clover-local-pay');
      const envPath = path.join(cloverDir, '.env');
      const content =
        `CLOVER_DEVICE_IP=${vals.CLOVER_DEVICE_IP || ''}\n` +
        `CLOVER_DEVICE_PORT=${vals.CLOVER_DEVICE_PORT || '12345'}\n` +
        `CLOVER_POS_ID=${vals.CLOVER_POS_ID || 'PharmacyPOS'}\n` +
        `PORT=${vals.PORT || '3001'}\n`;
      fs.writeFileSync(envPath, content, 'utf8');
      console.log('[clover] .env updated from Settings:', envPath);

      // Restart the bridge with the new config
      startCloverBridge();
      return { ok: true };
    } catch (e) {
      console.error('[clover] save-clover-env error:', e.message);
      return { ok: false, error: e.message };
    }
  });

  // McKesson PharmaClik SOAP call — runs in Node (no CORS like the browser).
  // Body: { url, soapAction, xml }  → returns { ok, status, body }
  ipcMain.handle('mckesson-soap', async (_, { url, soapAction, xml }) => {
    return new Promise((resolve) => {
      try {
        const https = require('https');
        const u = new URL(url);
        const data = Buffer.from(xml, 'utf8');
        const req = https.request({
          hostname: u.hostname,
          port:     u.port || 443,
          path:     u.pathname + u.search,
          method:   'POST',
          headers: {
            'Content-Type':   'text/xml; charset=utf-8',
            'Content-Length': data.length,
            'SOAPAction':     soapAction ? `"${soapAction}"` : '""',
          },
          timeout: 60000,
          rejectUnauthorized: true,
        }, (res) => {
          let chunks = '';
          res.on('data', c => chunks += c);
          res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300,
                                        status: res.statusCode, body: chunks }));
        });
        req.on('error',   e => resolve({ ok: false, status: 0, body: '', error: e.message }));
        req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0, body: '', error: 'Request timed out' }); });
        req.write(data);
        req.end();
      } catch (e) {
        resolve({ ok: false, status: 0, body: '', error: e.message });
      }
    });
  });

  // Return current config (password masked)
  ipcMain.handle('get-sql-config', () => {
    const configPath = getSqlConfigPath();
    if (!configPath) return { server: '', database: 'winrxdata', user: '', password: '', connected: false };
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return {
        server:    cfg.server   || '',
        database:  cfg.database || 'winrxdata',
        user:      cfg.user     || '',
        password:  cfg.password || '',   // sent back so field isn't blank; stays local
        // A pool object that has been closed is NOT a connection (1.4.20).
        connected: sqlPoolIsLive(),
      };
    } catch (_) {
      return { server: '', database: 'winrxdata', user: '', password: '', connected: false };
    }
  });

  // Test a connection without saving or replacing the live pool
  ipcMain.handle('test-sql-connection', async (_, config) => {
    // Its own pool — see the SQL-POOL block. The old code closed the LIVE pool.
    return testSqlConnection(config || {});
  });

  // Save config to sql-config.json and reconnect live pool
  ipcMain.handle('save-sql-config', async (_, config) => {
    try {
      // Write to userData path (writable in packaged app)
      const savePath = path.join(app.getPath('userData'), 'sql-config.json');
      fs.writeFileSync(savePath, JSON.stringify({
        server:   config.server,
        database: config.database,
        user:     config.user,
        password: config.password,
        options:  { trustServerCertificate: true, enableArithAbort: true },
      }, null, 2));

      // Reconnect with new credentials
      await connectSQL(config);

      if (!sqlPool) return { ok: false, message: 'Config saved but connection failed — check credentials.' };

      // Re-inject the local API URL into the open window
      if (mainWindow) {
        const port = server.address().port;
        mainWindow.webContents.executeJavaScript(
          `window.__WINRX_LOCAL_API__ = 'http://127.0.0.1:${port}';
           console.log('✓ WinRx SQL reconnected — local API active:', window.__WINRX_LOCAL_API__);`
        );
        // Also add SQL routes to the Express app if not already added
        if (_expressApp) addSqlRoutes(_expressApp);
      }

      return { ok: true, message: `Connected to ${config.server} / ${config.database}` };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  });
}

/* ------------------------------------------------------------------
   Map a PATIENT row → PD-compatible field names
   Full mapping of all Pharmacy Dashboard API getPatient response fields.
   Gracefully handles missing columns with null fallback.
------------------------------------------------------------------ */
function mapPatient(p) {
  const fmtDate = v => v instanceof Date ? v.toISOString().split('T')[0] : (v || null);
  return {
    PHN:       String(p.PANUM      || '').trim(),   // WinRx pads PANUM — a padded PHN never matched in AR
    SURNAME:   p.PASURNAME  || '',
    GIVEN:     p.PAGIVEN    || '',
    SEX:       p.PASEX      || null,               // M / F / U
    BIRTHDATE: fmtDate(p.PABIRTH),
    ADDR1:     p.PAADDR1    || null,
    ADDR2:     p.PAADDR2    || null,               // address line 2
    ADDR3:     p.PAADDR3    || null,               // address line 3
    CITY:      p.PACITY     || null,
    PROV:      p.PAPROV     || null,
    PC:        p.PAPC       || null,
    AREA:      p.PAAREA     || null,               // area code (3 digits)
    PHONE:     p.PAHOME     || p.PAPHONE || null,
    CELL:      p.PACELL     || null,
    EMAIL:     p.PAEMAIL    || null,
    ALLERGY:   p.PAALLERGY  || null,
    FACILITY:  p.PAFACIL    || p.PAHOME2 || null,  // facility code
    ROUTE:     p.PAROUTE    || null,               // delivery route
  };
}

/* ------------------------------------------------------------------
   Map a DRUG row → PD-compatible getDrug response fields
------------------------------------------------------------------ */
function mapDrug(d) {
  if (!d) return null;
  return {
    DIN:         d.DGDIN     != null ? Number(d.DGDIN)          : null,
    LocalDIN:    d.DGLDIN    != null ? Number(d.DGLDIN)         : null,
    GenericName: d.DGGNAME   || d.DGDESC  || null,
    TradeName:   d.DGDESC    || null,
    Manufacturer:d.DGMANUF   || d.DGMFR   || null,
    Form:        d.DGFORM    || null,
    PackSize:    d.DGSIZE    != null ? parseFloat(d.DGSIZE)     : null,
    Cost:        d.DGCOST    != null ? parseFloat(d.DGCOST)     : null,
    UnitCost:    d.DGUCOST   != null ? parseFloat(d.DGUCOST)    : null,
    InStock:     d.DGSTOCK   != null ? parseFloat(d.DGSTOCK)    : null,
  };
}

/* ------------------------------------------------------------------
   Add WinRx SQL API routes to Express
   These mirror the Cloudflare Worker endpoints exactly.
------------------------------------------------------------------ */
let sqlRoutesAdded = false;

function addSqlRoutes(expressApp) {
  // save-sql-config calls this on every Save; register the routes only once.
  if (sqlRoutesAdded) return;
  sqlRoutesAdded = true;
  const sql = require('mssql');

  /* Every WinRx route needs a live pool. If it was closed or lost, reconnect
     BEFORE the route runs — and if that fails, say so plainly instead of
     letting each route throw "Connection is closed." (1.4.20). */
  const SQL_ROUTES = ['/getPatient', '/getPatients', '/getRxTx', '/debug-rx', '/getPatientProfile',
    '/getAllBilled', '/getPatientBilled', '/getAllBilledByRx', '/getRxOwners', '/getStore',
    '/getDrug', '/saveDocument', '/list-document-tables', '/schema-search', '/all-tables',
    '/getFaxInbox', '/pushFax',
    '/getNarcoticDispenses', '/getDrugCandidates'];
  expressApp.use(SQL_ROUTES, async (req, res, next) => {
    if (await ensureSqlPool()) return next();
    res.status(503).json({
      error: 'WinRx is not connected and could not be reconnected. Check that the WinRx computer is on, ' +
             'then Settings → WinRx & McKesson → WinRx Connection.',
    });
  });

  /* /ping — health check */
  expressApp.all('/ping', (req, res) => {
    res.json({ ok: true, sql: true, source: 'local-winrx' });
  });

  /* /getPatient — lookup single patient by PHN */
  expressApp.post('/getPatient', async (req, res) => {
    const { PHN } = req.body || {};
    if (!PHN) return res.status(400).json({ error: 'PHN required' });
    try {
      const result = await sqlPool.request()
        .input('phn', sql.VarChar, String(PHN))
        .query(`
          SELECT TOP 1
            PANUM, PAGIVEN, PASURNAME, PABIRTH,
            PAHOME, PAPHONE, PACELL, PAEMAIL,
            PAADDR1, PACITY, PAPROV, PAPC, PAALLERGY
          FROM PATIENT
          WHERE PANUM = @phn
        `);
      if (!result.recordset.length) return res.json({});
      res.json(mapPatient(result.recordset[0]));
    } catch (e) {
      console.error('/getPatient error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getPatients — search by name, phone, or DOB */
  expressApp.post('/getPatients', async (req, res) => {
    const { NAME, PHONE, DOB } = req.body || {};
    try {
      const request = sqlPool.request();
      const conditions = ['1=1'];

      if (NAME) {
        conditions.push(`(PASURNAME LIKE @name + '%' OR PAGIVEN LIKE @name + '%'
          OR (PASURNAME + ' ' + PAGIVEN) LIKE '%' + @name + '%'
          OR (PAGIVEN + ' ' + PASURNAME) LIKE '%' + @name + '%')`);
        request.input('name', sql.VarChar, String(NAME).trim());
      }
      if (PHONE) {
        // Match last 7 digits of either phone field
        const ph = String(PHONE).replace(/\D/g, '').slice(-7);
        conditions.push(`(PAHOME LIKE '%' + @phone + '%'
          OR PACELL LIKE '%' + @phone + '%'
          OR PAPHONE LIKE '%' + @phone + '%')`);
        request.input('phone', sql.VarChar, ph);
      }
      if (DOB) {
        conditions.push(`CONVERT(date, PABIRTH) = @dob`);
        request.input('dob', sql.Date, new Date(DOB));
      }

      const result = await request.query(`
        SELECT TOP 30
          PANUM, PAGIVEN, PASURNAME, PABIRTH,
          PAHOME, PAPHONE, PACELL, PAEMAIL,
          PAADDR1, PACITY, PAPROV, PAPC, PAALLERGY
        FROM PATIENT
        WHERE ${conditions.join(' AND ')}
        ORDER BY PASURNAME, PAGIVEN
      `);
      res.json(result.recordset.map(mapPatient));
    } catch (e) {
      console.error('/getPatients error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getRxTx — fill details + copay for a specific Rx number
     Strategy:
       1. Query RX table directly for patient PHN + drug (always present if Rx exists)
       2. Query TXNS for most recent copay/adjudication (may not exist for new Rx)
       3. Look up PATIENT by PHN separately (TRIM both sides for whitespace safety)
     This way a missing TXNS record never prevents patient auto-link. */
  expressApp.post('/getRxTx', async (req, res) => {
    const { NUM } = req.body || {};
    if (!NUM) return res.status(400).json({ error: 'NUM required' });
    const rxNum = parseFloat(NUM);
    console.log(`/getRxTx: looking up Rx ${rxNum}`);
    try {

      // ── Step 1: Query RX table for patient PHN + drug ───────────
      let rxRow = null;
      try {
        const r1 = await sqlPool.request()
          .input('rxnum', sql.Float, rxNum)
          .query(`
            SELECT TOP 1
              r.RXNUM,
              LTRIM(RTRIM(r.RXPANUM))   AS PHN,
              r.RXQTY                   AS REQTY,
              r.RXDAYS,
              r.RXLIM,
              r.RXSIG,
              r.ORIGDATE,
              CAST(d.DGDIN AS BIGINT)   AS DIN,
              d.DGDESC                  AS DRUG
            FROM RX r
            LEFT JOIN DRUG d ON d.DGDIN = r.RXDIN
            WHERE r.RXNUM = @rxnum
          `);
        if (r1.recordset.length) rxRow = r1.recordset[0];
      } catch (_drugErr) {
        console.warn('/getRxTx: DRUG join failed, retrying without drug:', _drugErr.message);
        try {
          const r1b = await sqlPool.request()
            .input('rxnum', sql.Float, rxNum)
            .query(`
              SELECT TOP 1
                RXNUM,
                LTRIM(RTRIM(RXPANUM)) AS PHN,
                RXQTY                 AS REQTY,
                RXDAYS,
                RXLIM
              FROM RX
              WHERE RXNUM = @rxnum
            `);
          if (r1b.recordset.length) rxRow = r1b.recordset[0];
        } catch (rxErr) {
          console.warn('/getRxTx: RX table query failed:', rxErr.message);
        }
      }

      if (!rxRow) {
        console.log(`/getRxTx: Rx ${rxNum} not found in RX table`);
        return res.json({});
      }
      console.log(`/getRxTx: RX row found — PHN="${rxRow.PHN}", DRUG="${rxRow.DRUG}"`);

      // ── Step 2: Get most recent copay from TXNS ──────────────────
      let txRow = null;
      try {
        const r2 = await sqlPool.request()
          .input('rxnum', sql.Float, rxNum)
          .query(`
            SELECT TOP 1
              AMT     AS RECOPAY,
              ADJDATE AS REEFDATE,
              PLANID
            FROM TXNS
            WHERE RX = @rxnum
            ORDER BY ADJDATE DESC
          `);
        if (r2.recordset.length) txRow = r2.recordset[0];
      } catch (txErr) {
        console.warn('/getRxTx: TXNS query failed (copay will be 0):', txErr.message);
      }

      // ── Step 2b: Get the BILLED quantity from the latest fill ────
      // RX.RXQTY is the prescribed total; the actual dispensed/billed qty per
      // fill lives in REFILL.REQTY. Use the most recent NON-reversed fill
      // (REREVDATE IS NULL). Also grab RECOPAY as a more accurate copay source.
      let fillRow = null;
      try {
        const rfRx = await refillRxColumn();
        const r2b = await sqlPool.request()
          .input('rxnum', sql.Float, rxNum)
          .query(`
            SELECT TOP 1
              REQTY   AS FILLQTY,
              RECOPAY AS FILLCOPAY,
              REEFDATE
            FROM REFILL
            WHERE ${rfRx} = @rxnum AND REREVDATE IS NULL
            ORDER BY REEFDATE DESC
          `);
        if (r2b.recordset.length) fillRow = r2b.recordset[0];
      } catch (fillErr) {
        console.warn('/getRxTx: REFILL query failed (qty falls back to RXQTY):', fillErr.message);
      }

      // ── Step 3: Look up patient by PHN ───────────────────────────
      const phn = rxRow.PHN ? String(rxRow.PHN).trim() : null;
      let patientData = null;
      if (phn) {
        try {
          // Try exact match first, then numeric match (handles leading zero differences)
          const patResult = await sqlPool.request()
            .input('phn', sql.VarChar, phn)
            .query(`
              SELECT TOP 1
                PANUM, PAGIVEN, PASURNAME, PABIRTH,
                PAHOME, PACELL, PAEMAIL,
                PAADDR1, PACITY, PAPROV, PAPC, PAALLERGY
              FROM PATIENT
              WHERE LTRIM(RTRIM(PANUM)) = @phn
                 OR LTRIM(RTRIM(PANUM)) = LTRIM(RTRIM(@phn))
            `);
          if (patResult.recordset.length) {
            const p = patResult.recordset[0];
            const fmtDate = v => v instanceof Date ? v.toISOString().split('T')[0] : null;
            patientData = {
              PHN:       String(p.PANUM    || '').trim(),
              GIVEN:     p.PAGIVEN   || '',
              SURNAME:   p.PASURNAME || '',
              BIRTHDATE: fmtDate(p.PABIRTH),
              PHONE:     p.PAHOME    || p.PACELL || null,
              CELL:      p.PACELL    || null,
              EMAIL:     p.PAEMAIL   || null,
              ADDR1:     p.PAADDR1   || null,
              CITY:      p.PACITY    || null,
              PROV:      p.PAPROV    || null,
              PC:        p.PAPC      || null,
              ALLERGY:   p.PAALLERGY || null,
            };
            console.log(`/getRxTx: patient found — ${patientData.GIVEN} ${patientData.SURNAME}`);
          } else {
            console.warn(`/getRxTx: no patient found for PHN="${phn}" — check RXPANUM vs PANUM format`);
          }
        } catch (patErr) {
          console.warn('/getRxTx: patient lookup error:', patErr.message);
        }
      } else {
        console.warn('/getRxTx: RXPANUM is null/empty — cannot auto-link patient');
      }

      // Billed qty = latest fill's REQTY; fall back to RX.RXQTY (prescribed total) only if no fill found
      const billedQty = (fillRow && fillRow.FILLQTY != null) ? fillRow.FILLQTY : (rxRow.REQTY || 0);

      res.json({
        RECOPAY:   parseFloat(txRow?.RECOPAY)   || 0,
        RECOST:    0,
        REUPCHG:   0,
        RECMPDCHG: 0,
        REFEE:     0,
        REEFDATE:  txRow?.REEFDATE  || null,
        REUSERID:  null,
        PHN:       phn              || null,
        REQTY:     billedQty,
        RXNUM:     rxRow.RXNUM,
        RXDAYS:    rxRow.RXDAYS     || null,
        RXLIM:     rxRow.RXLIM      || null,
        ORIGDATE:  rxRow.ORIGDATE   || null,
        RXSIG:     rxRow.RXSIG      || null,
        PLANID:    txRow?.PLANID    || null,
        DIN:       rxRow.DIN        || null,
        DRUG:      rxRow.DRUG       || null,
        PATIENT:   patientData,
      });
    } catch (e) {
      console.error('/getRxTx error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /debug-rx — diagnostic: show raw RX + TXNS + PATIENT rows for an Rx number
     GET or POST with { NUM: "12345" }  — returns raw rows for troubleshooting */
  expressApp.all('/debug-rx', async (req, res) => {
    const NUM = req.body?.NUM || req.query?.num;
    if (!NUM) return res.json({ error: 'Pass ?num=XXXXX or POST { NUM: "XXXXX" }' });
    const rxNum = parseFloat(NUM);
    const out = { rxNum, rxRow: null, txnsRows: [], patientRow: null, errors: [] };
    try {
      const r1 = await sqlPool.request().input('n', sql.Float, rxNum)
        .query(`SELECT TOP 1 * FROM RX WHERE RXNUM=@n`);
      out.rxRow = r1.recordset[0] || null;
    } catch(e) { out.errors.push('RX query: ' + e.message); }
    try {
      const r2 = await sqlPool.request().input('n', sql.Float, rxNum)
        .query(`SELECT TOP 3 * FROM TXNS WHERE RX=@n ORDER BY ADJDATE DESC`);
      out.txnsRows = r2.recordset;
    } catch(e) { out.errors.push('TXNS query: ' + e.message); }
    if (out.rxRow?.RXPANUM) {
      try {
        const phn = String(out.rxRow.RXPANUM).trim();
        const r3 = await sqlPool.request().input('p', sql.VarChar, phn)
          .query(`SELECT TOP 1 * FROM PATIENT WHERE LTRIM(RTRIM(PANUM))=@p`);
        out.patientRow = r3.recordset[0] || null;
        out.phnSearched = phn;
      } catch(e) { out.errors.push('PATIENT query: ' + e.message); }
    }
    res.json(out);
  });

  /* /getPatientProfile — active Rx list for a patient
     Returns all Pharmacy Dashboard getPatientProfile response fields:
     RXNUM, RXEXTNO, DRUG, DIN, RXSIG, DRLAST, DR1ST, ORIGDATE,
     QTY, RXDAYS, REFILL, QTYFILLED, PREVDATE, PREVQTY, REFLEFT, QTYLEFT */
  expressApp.post('/getPatientProfile', async (req, res) => {
    const { PHN, Stopped } = req.body || {};
    if (!PHN) return res.status(400).json({ error: 'PHN required' });
    const inclStopped = (Stopped || 'N').toUpperCase() === 'Y';
    try {
      const rfRx = await refillRxColumn();
      // Pull from REFILL = actual BILLED/dispensed fills (not every Rx on file).
      // Gives the billed qty (REQTY), real copay (RECOPAY) and fill date (REEFDATE),
      // excluding reversed fills (REREVDATE IS NULL). Most recent first.
      let result;
      try {
        result = await sqlPool.request()
          .input('phn', sql.VarChar, String(PHN))
          .query(`
            SELECT TOP 60
              rf.${rfRx}            AS RXNUM,
              r.RXPANUM             AS PHN,
              rf.REQTY              AS QTY,
              rf.RECOPAY            AS RECOPAY,
              rf.REEFDATE           AS REEFDATE,
              r.RXDAYS,
              r.RXLIM               AS REFILL,
              CAST(d.DGDIN AS BIGINT) AS DIN,
              d.DGDESC              AS DRUG
            FROM REFILL rf
            JOIN RX r ON r.RXNUM = rf.${rfRx}
            LEFT JOIN DRUG d ON d.DGDIN = r.RXDIN
            WHERE r.RXPANUM = @phn AND rf.REREVDATE IS NULL
            ORDER BY rf.REEFDATE DESC
          `);
      } catch (_drugErr) {
        console.warn('/getPatientProfile: DRUG join failed, using basic query:', _drugErr.message);
        result = await sqlPool.request()
          .input('phn', sql.VarChar, String(PHN))
          .query(`
            SELECT TOP 60
              rf.${rfRx}  AS RXNUM,
              r.RXPANUM   AS PHN,
              rf.REQTY    AS QTY,
              rf.RECOPAY  AS RECOPAY,
              rf.REEFDATE AS REEFDATE,
              r.RXLIM     AS REFILL
            FROM REFILL rf
            JOIN RX r ON r.RXNUM = rf.${rfRx}
            WHERE r.RXPANUM = @phn AND rf.REREVDATE IS NULL
            ORDER BY rf.REEFDATE DESC
          `);
      }
      // Shape each row to match PD API response fields
      const rows = result.recordset.map(row => ({
        RXNUM:    String(row.RXNUM    || ''),
        PHN:      row.PHN             || null,
        DRUG:     row.DRUG            || `Rx ${row.RXNUM}`,
        DIN:      row.DIN             || null,
        RXSIG:    row.RXSIG           || null,
        ORIGDATE: row.ORIGDATE        || null,
        QTY:      row.QTY             || 0,
        RXDAYS:   row.RXDAYS          || null,
        REFILL:   row.REFILL          || 0,
        REFLEFT:  row.REFLEFT         || 0,
        RECOPAY:  parseFloat(row.RECOPAY) || 0,
        REEFDATE: row.REEFDATE        || null,
        PLANID:   row.PLANID          || null,
      }));
      res.json(rows);
    } catch (e) {
      console.error('/getPatientProfile error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getAllBilled — patient copay billed totals across ALL patients (AR dashboard).
     Sums REFILL.RECOPAY (patient portion only) grouped by patient, optionally since
     a cutoff date. Insurance is never included — RECOPAY is the patient's portion. */
  expressApp.post('/getAllBilled', async (req, res) => {
    const { Cutoff, AsOf } = req.body || {};
    try {
      const rfRx  = await refillRxColumn();
      const reqst = sqlPool.request();
      reqst.input('cutoff', sql.Date, Cutoff ? new Date(Cutoff) : null);
      reqst.input('asof',   sql.Date, AsOf   ? new Date(AsOf)   : null);
      const result = await reqst.query(`
        SELECT
          LTRIM(RTRIM(r.RXPANUM)) AS PHN,
          COUNT(*)                AS Fills,
          SUM(rf.RECOPAY)         AS Billed
        FROM REFILL rf
        JOIN RX r ON r.RXNUM = rf.${rfRx}
        WHERE rf.REREVDATE IS NULL AND rf.RECOPAY > 0
          AND (@cutoff IS NULL OR rf.REEFDATE >= @cutoff)
          AND (@asof   IS NULL OR rf.REEFDATE <= @asof)
        GROUP BY LTRIM(RTRIM(r.RXPANUM))
        HAVING SUM(rf.RECOPAY) > 0
        ORDER BY SUM(rf.RECOPAY) DESC
      `);
      res.json(result.recordset.map(row => ({
        PHN:    String(row.PHN || '').trim(),
        fills:  row.Fills || 0,
        billed: parseFloat(row.Billed) || 0,
      })));
    } catch (e) {
      console.error('/getAllBilled error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getPatientBilled — every billed copay fill for ONE patient, for Accounts
     Receivable. Unlike /getPatientProfile (TOP 60, for the POS pick list) there is
     NO row cap: a chronic / blister-pack patient's oldest fills were being cut off,
     hiding exactly the debts that matter most. Dates are filtered in SQL.
     Also returns every Rx number the patient owns (billed or not), so the POS can
     credit a copay to whoever the prescription belongs to. */
  expressApp.post('/getPatientBilled', async (req, res) => {
    const { PHN, Cutoff, AsOf } = req.body || {};
    if (!PHN) return res.status(400).json({ error: 'PHN required' });
    try {
      const phn  = String(PHN).trim();
      const rfRx = await refillRxColumn();
      const fills = await sqlPool.request()
        .input('phn',    sql.VarChar, phn)
        .input('cutoff', sql.Date, Cutoff ? new Date(Cutoff) : null)
        .input('asof',   sql.Date, AsOf   ? new Date(AsOf)   : null)
        .query(`
          SELECT rf.${rfRx} AS RXNUM, rf.RECOPAY AS RECOPAY, rf.REEFDATE AS REEFDATE
          FROM REFILL rf
          JOIN RX r ON r.RXNUM = rf.${rfRx}
          WHERE r.RXPANUM = @phn AND rf.REREVDATE IS NULL AND rf.RECOPAY > 0
            AND (@cutoff IS NULL OR rf.REEFDATE >= @cutoff)
            AND (@asof   IS NULL OR rf.REEFDATE <= @asof)
          ORDER BY rf.REEFDATE
        `);
      const owned = await sqlPool.request()
        .input('phn', sql.VarChar, phn)
        .query(`SELECT RXNUM FROM RX WHERE RXPANUM = @phn`);
      res.json({
        fills: fills.recordset.map(r => ({
          RXNUM: String(r.RXNUM), RECOPAY: parseFloat(r.RECOPAY) || 0, REEFDATE: r.REEFDATE,
        })),
        rxNumbers: owned.recordset.map(r => String(r.RXNUM)),
      });
    } catch (e) {
      console.error('/getPatientBilled error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getAllBilledByRx — the AR dashboard's billed side: one row per patient per Rx
     (copays summed, first fill date) across ALL patients, so the dashboard runs
     the very same reconciliation as each patient's own page. */
  expressApp.post('/getAllBilledByRx', async (req, res) => {
    const { Cutoff, AsOf } = req.body || {};
    try {
      const rfRx = await refillRxColumn();
      const result = await sqlPool.request()
        .input('cutoff', sql.Date, Cutoff ? new Date(Cutoff) : null)
        .input('asof',   sql.Date, AsOf   ? new Date(AsOf)   : null)
        .query(`
          SELECT LTRIM(RTRIM(r.RXPANUM)) AS PHN, rf.${rfRx} AS RXNUM,
                 COUNT(*) AS Fills, SUM(rf.RECOPAY) AS Billed, MIN(rf.REEFDATE) AS FirstFill
          FROM REFILL rf
          JOIN RX r ON r.RXNUM = rf.${rfRx}
          WHERE rf.REREVDATE IS NULL AND rf.RECOPAY > 0
            AND (@cutoff IS NULL OR rf.REEFDATE >= @cutoff)
            AND (@asof   IS NULL OR rf.REEFDATE <= @asof)
          GROUP BY LTRIM(RTRIM(r.RXPANUM)), rf.${rfRx}
        `);
      res.json(result.recordset.map(r => ({
        PHN: String(r.PHN || '').trim(), RXNUM: String(r.RXNUM),
        Fills: r.Fills || 0, Billed: parseFloat(r.Billed) || 0, FirstFill: r.FirstFill,
      })));
    } catch (e) {
      console.error('/getAllBilledByRx error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getRxOwners — which patient (PHN) each Rx number belongs to. Lets AR credit a
     copay to the prescription's owner even when the sale was linked to someone else
     (a parent picking up a child's Rx) or to nobody. Body: { RX: ['50005', …] } */
  expressApp.post('/getRxOwners', async (req, res) => {
    const list = [...new Set(((req.body || {}).RX || [])
      .map(v => String(v).trim()).filter(v => /^\d+$/.test(v)))];
    const out = {};
    try {
      for (let i = 0; i < list.length; i += 500) {            // SQL Server allows ~2100 params per query
        const chunk = list.slice(i, i + 500);
        const reqst = sqlPool.request();
        chunk.forEach((v, j) => reqst.input('r' + j, sql.Float, Number(v)));
        const result = await reqst.query(
          `SELECT RXNUM, LTRIM(RTRIM(RXPANUM)) AS PHN FROM RX WHERE RXNUM IN (${chunk.map((_, j) => '@r' + j).join(',')})`);
        result.recordset.forEach(r => { out[String(r.RXNUM)] = String(r.PHN || '').trim(); });
      }
      res.json(out);
    } catch (e) {
      console.error('/getRxOwners error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getStore — pharmacy branch info
     Returns all Pharmacy Dashboard getStore response fields:
     Branch, Address, Phone, AreaCode, PostalCode, Province, Country */
  expressApp.post('/getStore', async (req, res) => {
    try {
      const result = await sqlPool.request()
        .query(`
          SELECT TOP 1
            BRID, BRDESC, BRADDR1, BRPROV, BRPC, BRPHONE, BREMAIL
          FROM BRANCH
        `);
      if (!result.recordset.length) return res.json({});
      const b = result.recordset[0];
      res.json({
        Branch:     b.BRDESC  || '',
        Address:    b.BRADDR1 || '',
        ADDR1:      b.BRADDR1 || '',
        Phone:      b.BRPHONE || '',
        PHONE:      b.BRPHONE || '',
        PostalCode: b.BRPC    || '',
        PC:         b.BRPC    || '',
        Province:   b.BRPROV  || '',
        PROV:       b.BRPROV  || '',
        EMAIL:      b.BREMAIL || '',
      });
    } catch (e) {
      console.error('/getStore error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* /getDrug — lookup drug by DIN (matches PD getDrug endpoint)
     Returns: DIN, LocalDIN, GenericName, TradeName, Manufacturer, Form, PackSize, Cost, InStock, UnitCost */
  expressApp.post('/getDrug', async (req, res) => {
    const { DIN } = req.body || {};
    try {
      const request = sqlPool.request();
      let query;
      if (DIN) {
        request.input('din', sql.Float, parseFloat(DIN));
        query = `SELECT TOP 1 * FROM DRUG WHERE DGDIN = @din`;
      } else {
        // No DIN — return first few for diagnostics
        query = `SELECT TOP 20 * FROM DRUG ORDER BY DGDIN`;
      }
      const result = await request.query(query);
      if (!result.recordset.length) return res.json({});
      res.json(mapDrug(result.recordset[0]));
    } catch (e) {
      console.error('/getDrug error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* DOC-TABLE-BEGIN  (tests/winrx-schema.test.js extracts this block)

     Find the WinRx table that holds patient documents, and file a document
     into it.

     WinRx does NOT store the document in the database. It stores a FILE on
     disk under a base folder, and the table row holds the file's path
     RELATIVE to that folder — WinRx's own scanner writes rows like
     `BatchScan\2026-11\0005399_RCPT6047053644.pdf`. Opening a row makes
     WinRx look for <base folder>\<that value>, and it says "File Not Found"
     when nothing is there.

     1.4.22 inserted the PDF itself as base64 into the biggest text column and
     put a description in the filename column, which produced a row that
     WinRx listed and then could not open. So this writes the PDF into the
     folder WinRx reads (Settings -> WinRx Connection -> WinRx PDF folder)
     and inserts the FILENAME. With no folder set, nothing is inserted at all.

     Earlier still (<= 1.4.21) the table was never found: WinRx keys the
     patient as DTNUM and the rule only accepted PANUM / PHN / PATPHN.     */
  const DOC_TABLE_NAME = 'DOCUMENTS';     // WinRx's own — preferred when present
  const DOC_KEYWORDS   = ['DOC','NOTE','ATTACH','RECEIPT','CONSULT','COUNSEL','LOG','FILE'];

  /* A patient key: PANUM (PATIENT), DTNUM (DOCUMENTS), or anything named …PHN… */
  function _isPhnCol(name) {
    const n = String(name || '').toUpperCase();
    return n.includes('PANUM') || n.includes('PHN') || n === 'DTNUM';
  }

  /* The column WinRx reads as the file's path. On DOCUMENTS that is DTNAME —
     the "Filename" column in WinRx's document list. */
  function _isNameCol(name) {
    const n = String(name || '').toUpperCase();
    return n.includes('NAME') || n.includes('FILE') || n.includes('PATH') ||
           n.includes('DESC') || n.includes('TITLE');
  }

  async function _docTableColumns(name) {
    const result = await sqlPool.request()
      .input('tbl', sql.VarChar, String(name))
      .query(`
        SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = @tbl
        ORDER BY ORDINAL_POSITION
      `);
    return result.recordset.map(r => ({
      col: r.COLUMN_NAME, type: r.DATA_TYPE, max: r.CHARACTER_MAXIMUM_LENGTH,
    }));
  }

  /* Returns { tableInfo, candidates } — tableInfo is null when nothing fits.
     `cols` comes back for an override so the error can say what is missing. */
  async function _discoverDocTable(overrideName) {
    // Caller named a table (Settings -> WinRx Connection): use exactly that one.
    if (overrideName) {
      const cols = await _docTableColumns(overrideName);
      return { tableInfo: cols.length ? _mapCols(overrideName, cols) : null, candidates: [], cols };
    }

    // Every base table with BOTH a patient column and a filename column.
    const schema = await sqlPool.request().query(`
      SELECT c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.CHARACTER_MAXIMUM_LENGTH
      FROM INFORMATION_SCHEMA.COLUMNS c
      JOIN INFORMATION_SCHEMA.TABLES t
        ON t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE = 'BASE TABLE'
      ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION
    `);

    const tables = {};
    for (const row of schema.recordset) {
      if (!tables[row.TABLE_NAME]) tables[row.TABLE_NAME] = [];
      tables[row.TABLE_NAME].push({
        col: row.COLUMN_NAME, type: row.DATA_TYPE, max: row.CHARACTER_MAXIMUM_LENGTH,
      });
    }

    const candidates = [];
    for (const [tbl, cols] of Object.entries(tables)) {
      const hasPhn  = cols.some(c => _isPhnCol(c.col));
      const hasName = cols.some(c => _isNameCol(c.col));
      // A document row also carries a type or a date; without either this is
      // some other table that merely has a name beside a patient number.
      const hasMeta = cols.some(c => /TYPE|DATE/i.test(c.col));
      if (hasPhn && hasName && hasMeta) candidates.push({ tbl, cols });
    }

    // DOCUMENTS first, then anything else that reads like a document table.
    const tier = t => t.toUpperCase() === DOC_TABLE_NAME ? 0
      : (DOC_KEYWORDS.some(k => t.toUpperCase().includes(k)) ? 1 : 2);
    candidates.sort((a, b) => tier(a.tbl) - tier(b.tbl));

    const tableInfo = candidates.length ? _mapCols(candidates[0].tbl, candidates[0].cols) : null;
    return { tableInfo, candidates: candidates.map(c => c.tbl) };
  }

  function _mapCols(tbl, cols) {
    const find = (...keys) => cols.find(c => keys.some(k => c.col.toUpperCase().includes(k)))?.col || null;
    return {
      tbl,
      phnCol:  (cols.find(c => _isPhnCol(c.col))  || {}).col || null,
      nameCol: (cols.find(c => _isNameCol(c.col)) || {}).col || null,   // the path WinRx opens
      typeCol: find('TYPE'),
      dateCol: find('DATE'),
      noteCol: find('NOTE','COMMENT','REMARK'),
      userCol: find('USER','STAFF','TECH'),
    };
  }
  /* DOC-TABLE-END */

  /* /saveDocument — attach an already-written file to a patient in WinRx.

     Takes the FILENAME the caller wrote into WinRx's PDF folder, not the file
     itself: WinRx opens <its PDF folder>\<this value>. Sending the document
     as base64 produced a row that listed but would not open. */
  expressApp.post('/saveDocument', async (req, res) => {
    const { PHN, DocumentType, DocumentName, Note, UserId, TableOverride } = req.body || {};
    if (!PHN || !DocumentName) {
      return res.status(400).json({ ok: false, error: 'PHN and DocumentName are required' });
    }

    const docType  = String(DocumentType || 'RCPT').slice(0, 4).toUpperCase();
    // A path, relative to WinRx's PDF folder. Keep it relative and keep it
    // inside that folder — '..' or a drive letter would file the row against
    // something outside it.
    const docName  = String(DocumentName).replace(/^[\\/]+/, '').slice(0, 255);
    const note     = String(Note || '').slice(0, 255);
    const userId   = String(UserId || 'POS').slice(0, 20);
    const phn      = String(PHN).trim();
    if (/\.\./.test(docName) || /^[A-Za-z]:/.test(docName)) {
      return res.status(400).json({ ok: false, error: 'DocumentName must be relative to the WinRx PDF folder' });
    }

    let tableInfo = null;
    let candidates = [];
    let overrideCols = null;
    try {
      const found  = await _discoverDocTable(TableOverride || null);
      tableInfo    = found.tableInfo;
      candidates   = found.candidates;
      overrideCols = found.cols || null;
    } catch (schemaErr) {
      return res.status(500).json({ ok: false, error: `Schema discovery failed: ${schemaErr.message}`, candidates: [] });
    }

    if (!tableInfo || !tableInfo.phnCol || !tableInfo.nameCol) {
      const where = 'Settings → WinRx & McKesson → WinRx Connection';
      let error;
      if (TableOverride && !tableInfo) {
        error = `WinRx has no table called "${TableOverride}". Clear or correct the document table in ${where}.`;
      } else if (TableOverride) {
        const missing = [
          !tableInfo.phnCol  && 'a patient column (PANUM, DTNUM or …PHN)',
          !tableInfo.nameCol && 'a filename column',
        ].filter(Boolean).join(', and ');
        error = `Table "${TableOverride}" has no ${missing}. Pick another in ${where}` +
                (overrideCols && overrideCols.length
                  ? ` — its columns are: ${overrideCols.map(c => c.col).join(', ')}.` : '.');
      } else {
        error = `No patient document table found in WinRx (looked for ${DOC_TABLE_NAME}, then any ` +
                `table with a patient column and a filename column). Name it in ${where}.`;
      }
      return res.status(500).json({ ok: false, error, candidates });
    }

    try {
      const { tbl, phnCol, nameCol, typeCol, dateCol, noteCol, userCol } = tableInfo;
      const insertCols = [phnCol, nameCol];
      const insertVals = ['@phn', '@docName'];
      // One column can match two rules; listing it twice makes SQL Server
      // reject the whole INSERT.
      const add = (col, val) => {
        if (col && !insertCols.some(c => c.toUpperCase() === col.toUpperCase())) {
          insertCols.push(col); insertVals.push(val);
        }
      };
      add(typeCol, '@docType');
      add(dateCol, '@docDate');
      if (note) add(noteCol, '@note');
      add(userCol, '@userId');

      const request = sqlPool.request();
      request.input('phn',     sql.VarChar(20),  phn);
      request.input('docName', sql.VarChar(255), docName);
      request.input('docType', sql.VarChar(10),  docType);
      request.input('docDate', sql.DateTime,     new Date());
      request.input('note',    sql.VarChar(255), note);
      request.input('userId',  sql.VarChar(20),  userId);

      /* NEVER LEAVE A TEXT COLUMN NULL IN A WinRx TABLE. WinRx's own screens
         are VB/WinForms and read columns with Conversions.ToString(), which
         throws "Conversion from type 'DBNull' to type 'String' is not valid"
         on the FIRST null it meets — killing the whole screen before it
         paints, not just that row. One partial POS row took WinMail's Fax
         Inbox tab down in 2.1.10; /pushFax was fixed in 2.1.11 and this is
         the same partial insert into a different WinRx table, so it gets the
         same treatment. Identity and computed columns are skipped (writing
         either fails the insert) and numeric and date columns are left alone:
         a 0 in a column whose meaning we do not know is a worse lie than a
         blank. */
      let blanks = 0;
      for (const c of await _tableColumns(tbl)) {
        if (!_isWritableText(c)) continue;
        if (insertCols.some(x => x.toUpperCase() === c.col.toUpperCase())) continue;
        const p = `blank${blanks++}`;
        request.input(p, sql.VarChar(8000), '');
        insertCols.push(c.col); insertVals.push(`@${p}`);
      }

      await request.query(`INSERT INTO ${tbl} (${insertCols.join(', ')}) VALUES (${insertVals.join(', ')})`);
      res.json({ ok: true, table: tbl, filename: docName, blanks });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message, table: tableInfo?.tbl, candidates });
    }
  });

  /* /list-document-tables — which document table would be used, and how its
     columns map. Settings shows this so a pharmacy can see the answer without
     filing a document into a real patient's record. */
  expressApp.all('/list-document-tables', async (req, res) => {
    try {
      const override = req.body?.TableOverride || req.query?.table || null;
      const { tableInfo, candidates } = await _discoverDocTable(override);
      res.json({
        recommended: tableInfo?.tbl || null,
        phnCol:      tableInfo?.phnCol  || null,
        nameCol:     tableInfo?.nameCol || null,
        typeCol:     tableInfo?.typeCol || null,
        dateCol:     tableInfo?.dateCol || null,
        candidates,
      });
    } catch (e) {
      res.status(500).json({ error: e.message, candidates: [] });
    }
  });

  /* /schema-search — find any table whose name contains a keyword.
     Usage: GET /schema-search?q=consult   or   GET /schema-search?q=log
     Returns every matching table with all its column names + types. */
  expressApp.get('/schema-search', async (req, res) => {
    const term = String(req.query.q || '').trim();
    if (!term) return res.status(400).json({ error: 'q parameter required, e.g. ?q=consult' });
    try {
      const result = await sqlPool.request().query(`
        SELECT c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE,
               c.CHARACTER_MAXIMUM_LENGTH, c.ORDINAL_POSITION
        FROM INFORMATION_SCHEMA.COLUMNS c
        JOIN INFORMATION_SCHEMA.TABLES t
          ON t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE = 'BASE TABLE'
        WHERE c.TABLE_NAME LIKE '%${term.replace(/'/g, '')}%'
        ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION
      `);
      // Group by table for readability
      const grouped = {};
      for (const row of result.recordset) {
        if (!grouped[row.TABLE_NAME]) grouped[row.TABLE_NAME] = [];
        grouped[row.TABLE_NAME].push({
          column: row.COLUMN_NAME,
          type:   row.DATA_TYPE + (row.CHARACTER_MAXIMUM_LENGTH ? `(${row.CHARACTER_MAXIMUM_LENGTH})` : ''),
        });
      }
      res.json({ term, tables: grouped, count: Object.keys(grouped).length });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  /* /all-tables — list every table in the WinRx database (names only) */
  expressApp.get('/all-tables', async (req, res) => {
    try {
      const result = await sqlPool.request().query(`
        SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_NAME
      `);
      res.json(result.recordset.map(r => r.TABLE_NAME));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  /* FAX-INBOX-BEGIN ─────────────────────────────────────────────────────────
     WinRx's inbound fax inbox. READ ONLY — this reads rows, it never writes one.

     The pharmacy's fax line already drops incoming faxes on the PC, and the aim
     is to make them show up in WinRx's fax inbox. WinRx almost certainly stores
     a fax the way 1.4.23 proved it stores a document: the file sits in a folder
     and the row only names it — there is no blob column. Two things have to be
     known before a row can be written, and only a genuine fax can supply them:
     the folder WinRx reads, and whether its viewer needs Guid / SRFaxID to tie
     the row to an SRFax record or is content with a row plus a file.

     So this route reads a real one: the newest rows, the table's actual column
     list, and every folder those rows point at. Gotcha 15 — read a real payload
     before building the writer; 1.4.11 and 1.4.12 were spent guessing at
     Clover's.

     The column names in docs/data-mapping-reference.md §2 are the owner's
     third-party notes, NOT WinRx documentation, so nothing here assumes one:
     whatever INFORMATION_SCHEMA reports is what gets read.                   */
  const FAX_TABLE_NAME = 'WINMAIL_RECEIVED';     // WinRx's own, per the notes
  const FAX_KEYWORDS   = ['WINMAIL', 'FAX'];

  /* A table name reaches the query by interpolation, so only ever use one that
     INFORMATION_SCHEMA handed back, and only a plain identifier. */
  function _isPlainIdent(name) {
    return /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(String(name || ''));
  }

  async function _tableColumns(name) {
    const result = await sqlPool.request()
      .input('tbl', sql.VarChar, String(name))
      .query(`
        SELECT c.COLUMN_NAME, c.DATA_TYPE, c.CHARACTER_MAXIMUM_LENGTH,
               COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME)),
                              c.COLUMN_NAME, 'IsIdentity') AS IsIdentity,
               COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME)),
                              c.COLUMN_NAME, 'IsComputed') AS IsComputed
        FROM INFORMATION_SCHEMA.COLUMNS c
        WHERE c.TABLE_NAME = @tbl
        ORDER BY c.ORDINAL_POSITION
      `);
    return result.recordset.map(r => ({
      col: r.COLUMN_NAME, type: r.DATA_TYPE, max: r.CHARACTER_MAXIMUM_LENGTH,
      identity: r.IsIdentity === 1, computed: r.IsComputed === 1,
    }));
  }

  /* A column an empty string can safely be written into. Identity and
     computed columns would fail the insert; numeric and date columns are left
     alone deliberately. Used by BOTH WinRx writers — /pushFax and
     /saveDocument — because both insert a partial row into a WinRx table. */
  function _isWritableText(c) {
    if (!c || c.identity || c.computed) return false;
    return /^(char|nchar|varchar|nvarchar|text|ntext)$/.test(String(c.type || '').toLowerCase());
  }

  /* Returns { table, cols, candidates } — table is null when nothing fits. */
  async function _discoverFaxTable(overrideName) {
    if (overrideName) {
      if (!_isPlainIdent(overrideName)) return { table: null, cols: [], candidates: [], bad: true };
      const cols = await _tableColumns(overrideName);
      return { table: cols.length ? overrideName : null, cols, candidates: [] };
    }

    const where = FAX_KEYWORDS.map(k => `c.TABLE_NAME LIKE '%${k}%'`).join(' OR ');
    const schema = await sqlPool.request().query(`
      SELECT c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.CHARACTER_MAXIMUM_LENGTH
      FROM INFORMATION_SCHEMA.COLUMNS c
      JOIN INFORMATION_SCHEMA.TABLES t
        ON t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE = 'BASE TABLE'
      WHERE ${where}
      ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION
    `);

    const tables = {};
    for (const row of schema.recordset) {
      if (!_isPlainIdent(row.TABLE_NAME)) continue;
      if (!tables[row.TABLE_NAME]) tables[row.TABLE_NAME] = [];
      tables[row.TABLE_NAME].push({
        col: row.COLUMN_NAME, type: row.DATA_TYPE, max: row.CHARACTER_MAXIMUM_LENGTH,
      });
    }

    /* WINMAIL_RECEIVED first; a …LOG table is a record OF faxes, not the inbox,
       so it sorts last rather than being offered as the answer. */
    const tier = (t) => {
      const u = t.toUpperCase();
      if (u === FAX_TABLE_NAME) return 0;
      if (u.includes('LOG')) return 3;
      if (u.includes('WINMAIL') && u.includes('RECEIV')) return 1;
      return 2;
    };
    const names = Object.keys(tables).sort((a, b) => tier(a) - tier(b) || a.localeCompare(b));
    const table = names[0] || null;
    return { table, cols: table ? tables[table] : [], candidates: names };
  }

  /* A whole fax body would be dragged into the UI by SELECT *. Read a preview
     of anything text-shaped and only the SIZE of anything binary. */
  function _faxSelectExpr(c) {
    const type = String(c.type || '').toLowerCase();
    if (/image|binary/.test(type)) return { expr: `DATALENGTH([${c.col}]) AS [${c.col} bytes]`, as: `${c.col} bytes` };
    if (/text|xml/.test(type) || c.max === -1) {
      return { expr: `LEFT(CAST([${c.col}] AS nvarchar(4000)), 400) AS [${c.col}]`, as: c.col };
    }
    return { expr: `[${c.col}]`, as: c.col };
  }

  /* EntryDate is varchar(20) in the notes, so ordering by it would sort text
     ("9" after "10"). Prefer an integer id, and say which column was used. */
  function _faxOrderBy(cols) {
    const isInt = (c) => /int/i.test(String(c.type || ''));
    const intId = cols.find(c => /^ID$/i.test(c.col) && isInt(c))
               || cols.find(c => /ID$/i.test(c.col) && isInt(c));
    if (intId) return { expr: `[${intId.col}] DESC`, by: intId.col };
    const realDate = cols.find(c => /date|time/i.test(String(c.type || '')));
    if (realDate) return { expr: `[${realDate.col}] DESC`, by: realDate.col };
    const textDate = cols.find(c => /date|time/i.test(c.col));
    if (textDate) return { expr: `[${textDate.col}] DESC`, by: `${textDate.col} (sorted as text)` };
    return { expr: null, by: null };
  }

  /* Any Windows path in a fax row names the folder WinRx reads — the same way
     "D:\\WinRX\\pdf  Not Found" gave up the document folder in 1.4.23. */
  function _faxFolders(rows) {
    const seen = new Map();
    for (const row of rows || []) {
      for (const val of Object.values(row || {})) {
        if (typeof val !== 'string') continue;
        const v = val.trim();
        if (!/^(?:[A-Za-z]:[\\/]|\\\\)/.test(v)) continue;
        const dir = v.replace(/[\\/][^\\/]*$/, '');
        if (!dir || /^[A-Za-z]:$/.test(dir) || /^\\{1,2}$/.test(dir)) continue;
        seen.set(dir, (seen.get(dir) || 0) + 1);
      }
    }
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([folder, count]) => ({ folder, count }));
  }
  /* FAX-INBOX-END */

  /* /getFaxInbox — read WinRx's inbound fax inbox. READ ONLY.
     Body or query: { Limit, TableOverride }. */
  expressApp.all('/getFaxInbox', async (req, res) => {
    const src      = Object.assign({}, req.query || {}, req.body || {});
    const limit    = Math.min(Math.max(parseInt(src.Limit || src.limit, 10) || 5, 1), 50);
    const override = String(src.TableOverride || '').trim() || null;

    let found;
    try {
      found = await _discoverFaxTable(override);
    } catch (e) {
      return res.status(500).json({ ok: false, error: `Schema discovery failed: ${e.message}` });
    }

    if (found.bad) {
      return res.status(400).json({ ok: false, error: 'The table name must be a plain name, e.g. WINMAIL_RECEIVED.' });
    }
    if (!found.table) {
      return res.status(404).json({
        ok: false,
        error: override
          ? `WinRx has no table called "${override}".`
          : `No fax inbox table found in WinRx — looked for ${FAX_TABLE_NAME}, then any table ` +
            'named like WINMAIL… or FAX…. This WinRx may not use the SRFax fax module.',
        candidates: found.candidates || [],
      });
    }

    const { table, cols, candidates } = found;
    const order  = _faxOrderBy(cols);
    const picked = cols.map(_faxSelectExpr);
    try {
      const result = await sqlPool.request()
        .input('limit', sql.Int, limit)
        .query(`SELECT TOP (@limit) ${picked.map(p => p.expr).join(', ')} FROM [${table}]` +
               (order.expr ? ` ORDER BY ${order.expr}` : ''));
      const rows = result.recordset || [];
      res.json({
        ok: true,
        table,
        candidates,
        orderedBy: order.by,
        columns: cols.map((c, i) => ({
          col:  c.col,
          as:   picked[i].as,
          type: c.type + (c.max > 0 ? `(${c.max})` : (c.max === -1 ? '(max)' : '')),
        })),
        rows,
        folders: _faxFolders(rows),
      });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message, table, candidates });
    }
  });

  /* FAX-PUSH-BEGIN ──────────────────────────────────────────────────────────
     File one fax the pharmacy has already received into WinRx's fax inbox.

     Order matters, and it is the opposite way round from how 1.4.22 got it
     wrong: the FILE goes into WinRx's fax folder FIRST, and only then is a row
     written naming it. A row written before the file is exactly the entry that
     lists in WinRx and then says "File Not Found".

     The one thing that cannot be guessed is whether that column holds a bare
     filename or a full path, so this does not guess: it reads the newest
     existing row and copies whatever shape WinRx itself wrote
     (_faxNameShape). With no rows to learn from it uses a bare name and says
     so in the reply.

     The source file is COPIED, never moved — the pharmacy's own fax file is
     never at risk.                                                           */

  /* Which discovered column plays which part. FILENAME is the file; NAME is
     the sender's name — reading them the wrong way round would file the fax
     under a person's name and show the filename as the sender. */
  function _mapFaxCols(cols) {
    const up   = (c) => String(c.col).toUpperCase();
    const exact = (...names) => cols.find(c => names.includes(up(c)))  || null;
    const loose = (re)        => cols.find(c => re.test(up(c)))        || null;
    const fileCol = exact('FILENAME', 'FILEPATH') || loose(/FILE|PATH/);
    return {
      fileCol,
      phnCol:    exact('FAXPHN') || loose(/PHN|PANUM/),
      faxNumCol: loose(/FAXNUM|FROMFAX|SENDER/),
      nameCol:   exact('NAME'),
      pagesCol:  loose(/PAGES/),
      dateCol:   exact('ENTRYDATE') || loose(/DATE|TIME/),
      unreadCol: loose(/UNREAD/),
      noteCol:   exact('NOTE') || loose(/NOTE|COMMENT/),
      guidCol:   loose(/GUID/),
      msgCol:    loose(/MESSAGE/),
    };
  }

  /* 'full'   — WinRx stores D:\WinRX\fax\abc.pdf
     'sub'    — WinRx stores 2026-11\abc.pdf  (relative, with a subfolder)
     'bare'   — WinRx stores abc.pdf
     'unknown'— nothing in the table to learn from. */
  function _faxNameShape(sample) {
    const v = String(sample == null ? '' : sample).trim();
    if (!v) return 'unknown';
    if (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(v)) return 'full';
    if (/[\\/]/.test(v)) return 'sub';
    return 'bare';
  }

  /* A varchar date column wants a string; a datetime column wants a Date. */
  function _faxDateValue(col, now) {
    const type = String(col && col.type || '').toLowerCase();
    if (/char/.test(type)) {
      const p = (n) => String(n).padStart(2, '0');
      const s = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ` +
                `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
      const max = col.max > 0 ? col.max : s.length;
      return { value: s.slice(0, max), asText: true };
    }
    return { value: now, asText: false };
  }
  /* A fax in the inbox that is not tied to a patient is a fax nobody can find
     again, so the push refuses to file one. WinRx pads PANUM, hence the trim
     (the same trap as every other patient lookup in this file). */
  async function _resolveFaxPatient(phn) {
    const clean = String(phn == null ? '' : phn).trim();
    if (!clean) return { ok: false, error: 'A patient PHN is required — a fax filed against no patient cannot be found again.' };
    const r = await sqlPool.request()
      .input('phn', sql.VarChar(20), clean)
      .query(`
        SELECT TOP 1 LTRIM(RTRIM(PANUM)) AS PANUM, PASURNAME, PAGIVEN
        FROM PATIENT
        WHERE LTRIM(RTRIM(PANUM)) = @phn
      `);
    if (!r.recordset.length) {
      return { ok: false, error: `No patient in WinRx has PHN ${clean}. Check the number on the fax.` };
    }
    const row     = r.recordset[0];
    const surname = String(row.PASURNAME || '').trim();
    const given   = String(row.PAGIVEN   || '').trim();
    const label   = [surname, given].filter(Boolean).join(', ') || clean;
    return { ok: true, phn: row.PANUM || clean, surname, given, label };
  }

  /* FAX-PUSH-END */

  /* ERX was ruled out on 2026-11-29 (2.1.13) and the code that filed into it is
     gone (2.1.13). Its ~80 columns are a structured prescription with no
     filename, path or image column anywhere, so a scanned fax cannot live
     there; the full list, read off the real database, is in
     docs/data-mapping-reference.md §1. Re-check after a WinRx upgrade with the
     existing /schema-search route rather than rebuilding a writer for it. */

  /* /pushFax — put one received fax in WinRx's fax folder and write the inbox
     row for it. This is now the ESCAPE HATCH ONLY (`fax_inbox_write_row`): on
     this pharmacy's install WinMail imports the folder itself and writes a
     better row than we can, so the POS normally just hands over the file
     through the `copy-fax-file` IPC and never comes here. A PHN is optional —
     ERX was ruled out (2.1.13) and there is nothing a patient number changes
     about where the fax goes.
     Body: { SourcePath, FaxFolder, PHN, FaxNumber, Name, Note, Pages,
             TableOverride, DryRun } */
  expressApp.post('/pushFax', async (req, res) => {
    const b          = req.body || {};
    const sourcePath = String(b.SourcePath || '').trim();
    const override   = String(b.TableOverride || '').trim() || null;
    const dryRun     = b.DryRun === true || b.DryRun === 'true';
    const phnWanted  = String(b.PHN == null ? '' : b.PHN).trim();
    const faxFolder  = String(b.FaxFolder || '').trim();

    if (!sourcePath) return res.status(400).json({ ok: false, error: 'SourcePath is required' });
    // No WinRx fax folder means nothing is filed at all — same gate as the
    // document folder in 1.4.23, so an install that has not set it is
    // unchanged.
    if (!faxFolder) {
      return res.json({ ok: false, skipped: true,
        error: 'No WinRx fax folder set — nothing was filed. Settings → WinRx & McKesson → WinRx Inbound Fax.' });
    }

    let st;
    try { st = await fs.promises.stat(sourcePath); }
    catch (e) { return res.status(400).json({ ok: false, error: `Cannot read ${sourcePath}: ${e.code || e.message}` }); }
    if (!st.isFile()) return res.status(400).json({ ok: false, error: 'SourcePath is not a file' });

    let found;
    try { found = await _discoverFaxTable(override); }
    catch (e) { return res.status(500).json({ ok: false, error: `Schema discovery failed: ${e.message}` }); }
    if (found.bad)    return res.status(400).json({ ok: false, error: 'The table name must be a plain name, e.g. WINMAIL_RECEIVED.' });
    if (!found.table) {
      return res.status(404).json({ ok: false, candidates: found.candidates || [],
        error: 'No fax inbox table found in WinRx.' });
    }

    const { table, cols } = found;
    const m = _mapFaxCols(cols);
    if (!m.fileCol) {
      return res.status(500).json({ ok: false, table, columns: cols.map(c => c.col),
        error: `${table} has no filename column, so a fax cannot be attached to it. ` +
               `Its columns are: ${cols.map(c => c.col).join(', ')}.` });
    }

    /* The patient comes first: resolved and confirmed to exist in WinRx before
       a single byte is copied, so a refusal leaves nothing behind. With no PHN
       the fax is going to the general inbox precisely BECAUSE nobody knows
       whose it is, so there is nothing to resolve. */
    let patient = { ok: true, phn: '', label: '', unassigned: true };
    if (phnWanted) {
      try {
        patient = await _resolveFaxPatient(phnWanted);
      } catch (e) {
        return res.status(500).json({ ok: false, table, error: `Could not look the patient up in WinRx: ${e.message}` });
      }
      if (!patient.ok) return res.status(400).json({ ok: false, table, error: patient.error });
      if (!m.phnCol) {
        return res.status(500).json({ ok: false, table, columns: cols.map(c => c.col),
          error: `${table} has no patient column, so a fax cannot be tied to a patient. ` +
                 `Its columns are: ${cols.map(c => c.col).join(', ')}.` });
      }
    }

    // Learn the shape WinRx itself writes, from the newest existing row.
    let shape = 'unknown', sample = null;
    try {
      const order = _faxOrderBy(cols);
      const q = await sqlPool.request().query(
        `SELECT TOP 1 [${m.fileCol.col}] AS v FROM [${table}]` + (order.expr ? ` ORDER BY ${order.expr}` : ''));
      sample = q.recordset.length ? q.recordset[0].v : null;
      shape  = _faxNameShape(sample);
    } catch (_) { /* an unreadable sample is not a reason to refuse — fall back to a bare name */ }

    const stamp    = new Date();
    const pad      = (n) => String(n).padStart(2, '0');
    const base     = path.basename(sourcePath).replace(/[^a-zA-Z0-9._\-]/g, '_');
    const destName = `POSFAX${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}` +
                     `${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}_${base}`;
    const destPath = path.join(faxFolder, destName);
    // 'sub' is reported but not imitated — WinRx's own subfolder convention is
    // its business, and a bare name in the same folder still opens.
    const stored   = shape === 'full' ? destPath : destName;

    if (dryRun) {
      return res.json({ ok: true, dryRun: true, table, shape, sample,
        patient: { phn: patient.phn, label: patient.label, unassigned: !!patient.unassigned },
        wouldCopyTo: destPath, wouldStore: stored,
        columns: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v ? v.col : null])) });
    }

    // FILE FIRST. A row that names a file which is not there is the broken
    // entry 1.4.23 had to clean up by hand.
    try { await fs.promises.copyFile(sourcePath, destPath); }
    catch (e) {
      return res.status(500).json({ ok: false,
        error: `Could not copy the fax into ${faxFolder}: ${e.code || e.message}. Nothing was filed.` });
    }

    try {
      const insertCols = [];
      const insertVals = [];
      const request    = sqlPool.request();
      let   n          = 0;
      const add = (col, type, value) => {
        if (!col) return;
        if (insertCols.some(c => c.toUpperCase() === col.col.toUpperCase())) return;  // one column, one value
        const key = `p${++n}`;
        request.input(key, type, value);
        insertCols.push(col.col);
        insertVals.push(`@${key}`);
      };

      add(m.fileCol, sql.VarChar(300), stored);
      // No PHN means nobody knows whose fax this is yet; the column is left to
      // the blanket blank below rather than being given a made-up number.
      if (patient.phn) add(m.phnCol, sql.VarChar(20), patient.phn);   // WinRx's own PANUM, trimmed
      if (b.FaxNumber) add(m.faxNumCol, sql.VarChar(50),  String(b.FaxNumber).trim().slice(0, 50));
      // Staff read this column in the inbox list, so it carries the patient
      // unless the caller gave something more specific.
      add(m.nameCol, sql.VarChar(50),
          String(b.Name ? String(b.Name).trim() : (patient.label || 'Unassigned fax')).slice(0, 50));
      add(m.pagesCol,  sql.VarChar(5),  String(parseInt(b.Pages, 10) || 1).slice(0, 5));
      const d = _faxDateValue(m.dateCol, stamp);
      add(m.dateCol,   d.asText ? sql.VarChar(30) : sql.DateTime, d.value);
      add(m.unreadCol, sql.Int, 1);                                    // 1 = new, so staff see it
      add(m.noteCol,   sql.VarChar(200), String(b.Note || 'Filed by Pharmacy POS').slice(0, 200));
      add(m.guidCol,   sql.VarChar(36),  crypto.randomUUID());
      add(m.msgCol,    sql.VarChar(500),
          (patient.phn ? `Incoming fax for ${patient.label} (PHN ${patient.phn})`
                       : 'Incoming fax — no patient assigned yet').slice(0, 500));

      /* NEVER leave a text column NULL. 2.1.10 filled only the columns it
         understood and left the rest — including SRFaxID, SRFaxFileName and,
         because the page sends no sender, FAXNUM. WinRx's own fax inbox reads
         those with Conversions.ToString(), which throws "Conversion from type
         'DBNull' to type 'String' is not valid" on the FIRST null it meets,
         before the grid paints. One row from this POS therefore took WinMail's
         entire Fax Inbox tab down on load (DisplayInbox, frmMain.cs:1473).

         WinRx's own SRFax writer always populates them, so it never null-
         checks. A row we write has to look structurally like one of its own:
         every writable text column gets at least an empty string. Identity and
         computed columns are skipped — writing either fails the insert — and
         numeric and date columns are left alone, because a 0 or an epoch in a
         column whose meaning we do not know is a worse lie than a blank. */
      for (const c of cols) {
        if (!_isWritableText(c)) continue;
        if (insertCols.some(x => x.toUpperCase() === c.col.toUpperCase())) continue;
        add(c, sql.VarChar(8000), '');
      }

      const stmt = `INSERT INTO [${table}] (${insertCols.join(', ')}) VALUES (${insertVals.join(', ')})`;
      await request.query(stmt);
      res.json({ ok: true, table, file: destPath, stored, shape, sample, statement: stmt,
                 patient: { phn: patient.phn, label: patient.label, unassigned: !!patient.unassigned } });
    } catch (e) {
      // The row failed, so the copy is an orphan — take it back out.
      await fs.promises.unlink(destPath).catch(() => {});
      res.status(500).json({ ok: false, table, error: e.message,
        hint: /permission|denied/i.test(e.message)
          ? 'The POS SQL login is read-only. It needs INSERT on this one table — see SQL-SETUP.md.'
          : undefined });
    }
  });

  /* /save-pdf-file — write a base64 PDF to a folder on disk.
     Body: { base64, filename, folderPath }
     The folder must already exist (WinRx document inbox folder). */
  expressApp.post('/save-pdf-file', async (req, res) => {
    const { base64, filename, folderPath } = req.body || {};
    if (!base64 || !filename || !folderPath) {
      return res.status(400).json({ ok: false, error: 'base64, filename, and folderPath are required' });
    }
    try {
      const fs   = require('fs');
      const path = require('path');
      const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fullPath  = path.join(folderPath, safeName);
      const buf = Buffer.from(base64, 'base64');
      fs.writeFileSync(fullPath, buf);
      res.json({ ok: true, path: fullPath });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  /* NARCOTIC-BEGIN ─────────────────────────────────────────────────────────
     Narcotic & controlled drug inventory. READ ONLY — both routes only SELECT.

     The POS keeps the count book (narcotic_drugs + narcotic_ledger); WinRx is
     where the dispensing happened, so it is the authority on what left the
     shelf. These two routes are the only things the book needs from it:
     the fills for a known set of DINs, and help building the register.

     What is NOT assumed here: that WinRx marks a narcotic in any particular
     column. docs/winrx-schema.md lists DRUG's columns from the owner's
     third-party notes and none of them is a schedule flag, so guessing one and
     filtering on it would silently leave drugs out of the register — the
     failure mode this project keeps hitting (1.4.10, 1.4.13, 1.4.16, 1.4.18:
     the query succeeds and shows less than the truth). Instead
     /getDrugCandidates ranks by what the pharmacy has ACTUALLY DISPENSED, which
     needs no schema knowledge at all, and reports any schedule-ish column it
     finds as extra information for the pharmacist to judge. Either way a human
     confirms every drug before it enters the register.                      */

  const DRUG_SCHEDULE_CANDIDATES = ['DGNARC', 'DGSCHED', 'DGSCHEDULE', 'DGNARCOTIC',
                                    'DGCLASS', 'DGTYPE', 'DGCONTROL', 'DGTC'];
  // drugScheduleCol lives at module scope beside refillRxCol so that reopening
  // the pool against another database re-resolves it.
  let drugScheduleResolving = null;  // single-flight, like refillRxColumn()

  /* Resolve once per connection, the same way 1.4.22 resolves REFILL's FK. A
     read-only login may not see INFORMATION_SCHEMA, in which case the answer is
     "no column" and the candidate list still works — it just carries no flag. */
  async function drugScheduleColumn() {
    if (drugScheduleCol !== null) return drugScheduleCol;
    if (!drugScheduleResolving) {
      drugScheduleResolving = (async () => {
        try {
          const result = await sqlPool.request().query(`
            SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
            FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'DRUG'
          `);
          const cols = result.recordset.map(r => ({
            name: String(r.COLUMN_NAME || '').toUpperCase(),
            type: String(r.DATA_TYPE || '').toLowerCase(),
            max:  r.CHARACTER_MAXIMUM_LENGTH,
          }));
          const byName = new Map(cols.map(c => [c.name, c]));
          /* A schedule flag is a short code, so a wide text column with a
             promising name is not one — DGTYPE could as easily be a 50-char
             description. Require something that can hold a code. */
          const short = c => c && (c.max == null || (c.max > 0 && c.max <= 4) ||
                                   /^(char|nchar|varchar|nvarchar|int|tinyint|smallint)$/.test(c.type));
          const hit = DRUG_SCHEDULE_CANDIDATES.find(n => short(byName.get(n)));
          drugScheduleCol = safeSqlName(hit) || '';
          console.log(drugScheduleCol
            ? `WinRx DRUG schedule column: ${drugScheduleCol}`
            : 'WinRx DRUG has no recognisable schedule column — narcotic candidates ' +
              'will be ranked by dispensing history only.');
        } catch (e) {
          console.warn('Could not read DRUG\'s columns:', e.message);
          drugScheduleCol = '';
        }
      })().then(() => { drugScheduleResolving = null; });
    }
    await drugScheduleResolving;
    return drugScheduleCol;
  }

  /* Which DRUG columns exist, so a SELECT only names real ones. WinRx's DRUG
     layout differs between installs (mapDrug already copes with DGGNAME vs
     DGDESC), and naming a missing column throws for the whole query. */
  async function drugColumnSet() {
    try {
      const r = await sqlPool.request().query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'DRUG'`);
      return new Set(r.recordset.map(x => String(x.COLUMN_NAME || '').toUpperCase()));
    } catch (_) { return null; }
  }

  /* An optional column becomes NULL rather than an error when it is absent. */
  function _optCol(have, name, alias) {
    const safe = safeSqlName(name);
    if (!safe) return `NULL AS ${alias}`;
    if (have && !have.has(safe.toUpperCase())) return `NULL AS ${alias}`;
    return `d.${safe} AS ${alias}`;
  }

  /* /getNarcoticDispenses — fills of the register's DINs in a date range.
     Body: { DINs: ['2244703', …], From: 'YYYY-MM-DD', To: 'YYYY-MM-DD' }

     REREVDATE is returned rather than filtered on: a reversed fill still left
     the shelf and came back, and the count book records both movements. AR
     filters those rows out because no money is owed on a reversal; inventory
     must not, which is why this does not reuse an AR query.                 */
  expressApp.post('/getNarcoticDispenses', async (req, res) => {
    const body = req.body || {};
    const dins = [...new Set((body.DINs || [])
      .map(v => String(v).replace(/\D/g, '').replace(/^0+/, ''))
      .filter(v => v && v.length <= 12))];
    if (!dins.length) return res.json({ fills: [], dins: 0 });

    try {
      const rfRx = await refillRxColumn();
      const have = await drugColumnSet();
      const fills = [];

      // SQL Server allows ~2100 parameters per query; /getRxOwners uses the
      // same 500 chunk. Two of the three params below are the date range.
      for (let i = 0; i < dins.length; i += 500) {
        const chunk = dins.slice(i, i + 500);
        const reqst = sqlPool.request()
          .input('from', sql.Date, body.From ? new Date(body.From) : null)
          .input('to',   sql.Date, body.To   ? new Date(body.To)   : null);
        chunk.forEach((v, j) => reqst.input('d' + j, sql.Float, Number(v)));

        const result = await reqst.query(`
          SELECT rf.REFILLID        AS FillId,
                 rf.${rfRx}         AS RxNumber,
                 rf.REQTY           AS Qty,
                 rf.REEFDATE        AS FillDate,
                 rf.REREVDATE       AS ReversedDate,
                 r.RXDIN            AS DIN,
                 ${_optCol(have, 'DGDESC', 'DrugName')},
                 ${_optCol(have, 'DGFORM', 'Form')},
                 LTRIM(RTRIM(COALESCE(p.PASURNAME, ''))) + ', ' +
                 LTRIM(RTRIM(COALESCE(p.PAGIVEN, '')))   AS PatientName
          FROM REFILL rf
          JOIN RX r          ON r.RXNUM  = rf.${rfRx}
          LEFT JOIN DRUG d   ON d.DGDIN  = r.RXDIN
          LEFT JOIN PATIENT p ON p.PANUM = r.RXPANUM
          WHERE r.RXDIN IN (${chunk.map((_, j) => '@d' + j).join(',')})
            AND (@from IS NULL OR rf.REEFDATE >= @from)
            AND (@to   IS NULL OR rf.REEFDATE <= @to)
          ORDER BY rf.REEFDATE, rf.REFILLID
        `);

        result.recordset.forEach(r => fills.push({
          FillId:       r.FillId == null ? null : String(r.FillId),
          RxNumber:     r.RxNumber == null ? null : String(r.RxNumber),
          Qty:          r.Qty == null ? 0 : parseFloat(r.Qty),
          FillDate:     r.FillDate     || null,
          ReversedDate: r.ReversedDate || null,
          DIN:          r.DIN == null ? null : String(Number(r.DIN)),
          DrugName:     r.DrugName ? String(r.DrugName).trim() : null,
          Form:         r.Form     ? String(r.Form).trim()     : null,
          PatientName:  r.PatientName ? String(r.PatientName).replace(/^,\s*|,\s*$/g, '').trim() || null : null,
        }));
      }
      res.json({ fills, dins: dins.length, refillFk: rfRx });
    } catch (e) {
      console.error('/getNarcoticDispenses error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  /* Which DGTYPE values mean "count this". The owner confirmed the codes on
     THIS database: N = narcotic, C = controlled — the same two letters, with
     the same meanings, as McKesson's WEBCAT narcotic indicator (gotcha 13),
     where `N` has never meant "no". Anything else, including blank, is not
     offered. */
  const NARCOTIC_SCHEDULE_CODES = ['N', 'C'];

  /* /getDrugCandidates — help build the register.
     Body: { Days: 90, Limit: 400, IncludeUnclassified: false }

     Ranked by fills in the window, because that is what the pharmacy really
     keeps on the shelf. Since 2.1.10 the list is also FILTERED to the schedule
     codes above, at the owner's instruction, so the suggestions are narcotics
     and controlled drugs rather than everything dispensed.

     If no schedule column can be resolved there is nothing to filter on, and
     returning the whole dispensing history would be the opposite of what was
     asked — so it returns nothing and says why. `IncludeUnclassified: true`
     asks for the old unfiltered list anyway, for support. */
  expressApp.post('/getDrugCandidates', async (req, res) => {
    const body  = req.body || {};
    const days  = Math.min(1095, Math.max(1, parseInt(body.Days, 10)  || 90));
    const limit = Math.min(2000, Math.max(1, parseInt(body.Limit, 10) || 400));
    const includeUnclassified = body.IncludeUnclassified === true || body.IncludeUnclassified === 'true';
    try {
      const rfRx     = await refillRxColumn();
      const schedCol = await drugScheduleColumn();
      const have     = await drugColumnSet();

      if (!schedCol && !includeUnclassified) {
        return res.json({
          scheduleColumn: null, filtered: false, codes: NARCOTIC_SCHEDULE_CODES,
          columns: have ? [...have].sort() : [], days, limit, drugs: [],
          reason: 'WinRx\'s DRUG table has no column that reads like a schedule flag, so the ' +
                  'suggestions cannot be narrowed to narcotics and controlled drugs. Add the drugs ' +
                  'by hand, or use the McKesson catalogue suggestion.',
        });
      }
      // Only ever a name resolved from INFORMATION_SCHEMA and through safeSqlName.
      const schedFilter = (schedCol && !includeUnclassified)
        ? `AND UPPER(LTRIM(RTRIM(CAST(d.${schedCol} AS varchar(10))))) IN (${
            NARCOTIC_SCHEDULE_CODES.map(c => `'${c}'`).join(', ')})`
        : '';

      const result = await sqlPool.request()
        .input('days',  sql.Int, days)
        .input('limit', sql.Int, limit)
        .query(`
          SELECT TOP (@limit)
                 r.RXDIN                AS DIN,
                 ${_optCol(have, 'DGDESC', 'DrugName')},
                 ${_optCol(have, 'DGFORM', 'Form')},
                 ${_optCol(have, 'DGSIZE', 'PackSize')},
                 ${_optCol(have, schedCol || '', 'ScheduleFlag')},
                 COUNT(*)               AS Fills,
                 SUM(COALESCE(rf.REQTY, 0)) AS Qty,
                 MAX(rf.REEFDATE)       AS LastFill
          FROM REFILL rf
          JOIN RX r        ON r.RXNUM = rf.${rfRx}
          LEFT JOIN DRUG d ON d.DGDIN = r.RXDIN
          WHERE rf.REEFDATE >= DATEADD(day, -@days, CAST(GETDATE() AS DATE))
            AND rf.REREVDATE IS NULL
            AND r.RXDIN IS NOT NULL
            ${schedFilter}
          GROUP BY r.RXDIN${['DGDESC', 'DGFORM', 'DGSIZE', schedCol]
            .filter(c => c && (!have || have.has(String(c).toUpperCase())) && safeSqlName(c))
            .map(c => ', d.' + c).join('')}
          ORDER BY COUNT(*) DESC
        `);

      res.json({
        scheduleColumn: schedCol || null,
        filtered: !!(schedCol && !includeUnclassified),
        codes: NARCOTIC_SCHEDULE_CODES,
        columns: have ? [...have].sort() : [],
        days, limit,
        drugs: result.recordset.map(r => ({
          DIN:          r.DIN == null ? null : String(Number(r.DIN)),
          DrugName:     r.DrugName ? String(r.DrugName).trim() : null,
          Form:         r.Form     ? String(r.Form).trim()     : null,
          PackSize:     r.PackSize == null ? null : parseFloat(r.PackSize),
          ScheduleFlag: r.ScheduleFlag == null ? null : String(r.ScheduleFlag).trim(),
          Fills:        parseInt(r.Fills, 10) || 0,
          Qty:          r.Qty == null ? 0 : parseFloat(r.Qty),
          LastFill:     r.LastFill || null,
        })),
      });
    } catch (e) {
      console.error('/getDrugCandidates error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });
  /* NARCOTIC-END */
}

/* ------------------------------------------------------------------
   Start Express server
------------------------------------------------------------------ */
let _expressApp = null;   // kept so we can add SQL routes on reconnect

function startServer(appDir) {
  return new Promise((resolve, reject) => {
    _expressApp = express();
    _expressApp.use(express.json({ limit: '10mb' })); // parse JSON request bodies (large for base64 PDFs)
    _expressApp.use(express.static(appDir));   // serve the POS HTML/JS files

    // Add SQL API routes if a WinRx connection is configured — even when the
    // first attempt failed (server off at start-up): the routes reconnect on
    // demand, so the app recovers without a restart.
    if (sqlPool || lastSqlConfig) addSqlRoutes(_expressApp);

    server = http.createServer(_expressApp);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    server.on('error', reject);
  });
}

/* ------------------------------------------------------------------
   Create the app window
------------------------------------------------------------------ */
async function createWindow() {
  registerIpcHandlers();
  await connectSQL();

  const appDir = getAppDir();
  let port;
  try {
    port = await startServer(appDir);
  } catch (err) {
    dialog.showErrorBox('Pharmacy POS — Startup Error',
      'Could not start local server:\n' + err.message);
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width:           1440,
    height:          900,
    minWidth:        1100,
    minHeight:       680,
    title:           'Pharmacy POS',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration:  false,
      contextIsolation: true,
      preload:          path.join(__dirname, 'preload.js'),
    },
  });

  // Load via file:// so IndexedDB origin is constant across restarts.
  // (loadURL with a random port changes the origin every launch, wiping the database.)
  mainWindow.loadFile(path.join(appDir, 'index.html'));
  mainWindow.setMenu(null);

  // Inject the SQL API base URL after each page load so pharmacy-dashboard.js
  // routes reads to the local Express server instead of Cloudflare.
  mainWindow.webContents.on('did-finish-load', () => {
    // Always inject so the app knows the correct port even if SQL connects later
    mainWindow.webContents.executeJavaScript(
      `window.__WINRX_LOCAL_PORT__ = ${port};` +
      // Configured counts, not just "connected right now": if WinRx was off at
      // start-up the routes reconnect on demand, so the app must still use them.
      ((sqlPool || lastSqlConfig)
        ? `window.__WINRX_LOCAL_API__ = 'http://127.0.0.1:${port}';
           console.log('✓ WinRx local SQL API active:', window.__WINRX_LOCAL_API__);`
        : `console.log('ℹ SQL not connected — configure in Settings → SQL Connection');`)
    );
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  startCloverBridge();
  createWindow();
});

app.on('window-all-closed', () => {
  if (cloverProcess) { try { cloverProcess.kill(); } catch(_) {} }
  if (server) server.close();
  if (sqlPool) sqlPool.close().catch(() => {});
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
