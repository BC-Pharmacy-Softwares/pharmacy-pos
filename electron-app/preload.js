/**
 * preload.js — Electron context bridge
 * Exposes safe IPC methods to the renderer (Settings screen) for SQL config management.
 * contextIsolation: true means the renderer cannot access Node APIs directly.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  shopRequest: (url, key, operation, body) => ipcRenderer.invoke('shop-request', url, key, operation, body),
  heroShot: (action, value) => ipcRenderer.invoke('heroshot', action, value),
  manageHandheld: (action, options) => ipcRenderer.invoke('handheld-manage', action, options),
  onHandheldRequest: handler => ipcRenderer.on('handheld-request', async (_, request) => {
    try {
      ipcRenderer.send('handheld-response', request.id, await handler(request));
    } catch {
      ipcRenderer.send('handheld-response', request.id, { status: 503, body: { error: 'Inventory is unavailable.' } });
    }
  }),

  /** Returns current SQL config (password redacted) */
  getSqlConfig: () => ipcRenderer.invoke('get-sql-config'),

  /** Test a connection without saving — returns { ok, message } */
  testSqlConnection: (config) => ipcRenderer.invoke('test-sql-connection', config),

  /** Save config to sql-config.json and reconnect — returns { ok, message } */
  saveSqlConfig: (config) => ipcRenderer.invoke('save-sql-config', config),

  /** Render a full HTML document to PDF and return base64 string (or null on failure) */
  generateReceiptPdf: (htmlDocument) => ipcRenderer.invoke('generate-receipt-pdf', htmlDocument),

  /** Render an HTML document to A5 PDF (148×210mm) — for WinRx document inbox */
  generateA5Pdf: (htmlDocument) => ipcRenderer.invoke('generate-a5-pdf', htmlDocument),

  /** Returns list of installed printers: [{ name, isDefault, status }] */
  getPrinters: () => ipcRenderer.invoke('get-printers'),

  /** Print a standalone HTML document silently to the named printer — returns { ok, reason } */
  printReceiptHtml: (html, printerName, paperMm) => ipcRenderer.invoke('print-receipt-html', { html, printerName, paperMm }),

  /** Send email directly via nodemailer (no Cloudflare Worker) — returns { ok, error? } */
  sendEmail: (params) => ipcRenderer.invoke('send-email', params),

  /** Save a base64 PDF to a local folder path — returns { ok, path?, error? } */
  googleSftp: (action, value) => ipcRenderer.invoke('google-sftp', action, value),
  checkUrls: (urls) => ipcRenderer.invoke('check-urls', urls),
  savePdfFile: (params) => ipcRenderer.invoke('save-pdf-file', params),

  /** Make a McKesson PharmaClik SOAP call (runs in Node, no CORS) — returns { ok, status, body } */
  mckessonSoap: (params) => ipcRenderer.invoke('mckesson-soap', params),

  /** Write Clover .env from Settings and restart the bridge — returns { ok, error? } */
  saveCloverEnv: (vals) => ipcRenderer.invoke('save-clover-env', vals),
  /** Same values, used at start-up only if the bridge has no device IP — returns { ok, restored } */
  restoreCloverEnv: (vals) => ipcRenderer.invoke('restore-clover-env', vals),
  /** Where the Clover bridge writes its log — { path, dir, exists } */
  getCloverLogPath: () => ipcRenderer.invoke('get-clover-log-path'),
  /** Card-terminal socket (Moneris): { host, port, data|null, timeoutMs, idleMs, ackMaxLen, label }
      → { ok, data?, message?, cancelled? }. Local-network addresses only. */
  terminalSocket: (opts) => ipcRenderer.invoke('terminal-socket', opts),
  /** Stop waiting on the terminal exchange in progress — returns { ok } */
  terminalSocketCancel: () => ipcRenderer.invoke('terminal-socket-cancel'),
  /** Where the terminal socket writes its log — { path, dir, exists } */
  getTerminalLogPath: () => ipcRenderer.invoke('get-terminal-log-path'),

  /** Open the native folder picker — returns { ok, path?, canceled? } */
  pickFolder: (current) => ipcRenderer.invoke('pick-folder', { current }),

  /** Does a folder exist, and can the app write to it? — returns { ok, exists, isDir, writable, error? } */
  checkFolder: (folderPath) => ipcRenderer.invoke('check-folder', folderPath),

  /** Open a folder in File Explorer (folders only, never files) — returns { ok, error? } */
  openFolder: (folderPath) => ipcRenderer.invoke('open-folder', folderPath),

  // Screens — how this till opens (2.1.58)
  getDisplayPrefs: () => ipcRenderer.invoke('get-display-prefs'),
  setDisplayPrefs: (prefs) => ipcRenderer.invoke('set-display-prefs', prefs),
  openCustomerDisplay: () => ipcRenderer.invoke('open-customer-display'),

  /** Open a URL in the system default browser */
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
});
