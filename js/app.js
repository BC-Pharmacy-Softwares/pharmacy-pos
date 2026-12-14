/* ============================================================
   app.js — Application controller / router
   Initializes DB, handles screen navigation, wires auto-lock.
   ============================================================ */

(async function main() {
  const container = document.getElementById('screen-container');
  let currentScreen = null;

  // Lets other modules open a screen — e.g. an error message that links
  // straight to the setting that fixes it (SettingsLink.go).
  window.App = { navigate: (screen, params) => navigate(screen, params), current: () => currentScreen };

  function _clear() {
    if (currentScreen?.detach) currentScreen.detach();
    container.innerHTML = '';
    currentScreen = null;
  }

  function navigate(screen, params = {}) {
    _clear();
    let el;
    switch (screen) {
      case 'login': {
        const s = new LoginScreen(staff => navigate('pos'));
        currentScreen = s;
        el = s.render();
        break;
      }
      case 'pos': {
        const s = new POSScreen({ onNavigate: navigate });
        currentScreen = s;
        el = s.render();
        if (params.linkPatient) s.setPatient(params.linkPatient);
        break;
      }
      case 'patient': {
        const s = new PatientScreen({ onNavigate: navigate });
        currentScreen = s;
        el = s.render(params);
        if (params.selectedPatient) {
          // Pre-select patient in the results
          setTimeout(() => s._renderProfile(params.selectedPatient), 100);
        }
        break;
      }
      case 'transaction': {
        const s = new TransactionScreen({ onNavigate: navigate });
        currentScreen = s;
        el = s.render(params);
        break;
      }
      case 'settings': {
        const s = new SettingsScreen({ onNavigate: navigate });
        currentScreen = s;
        el = s.render(params);
        break;
      }
      case 'reports': {
        const s = new ReportsScreen({ onNavigate: navigate });
        currentScreen = s;
        el = s.render(params);
        break;
      }
      case 'narcotics': {
        const s = new NarcoticsScreen({ onNavigate: navigate });
        currentScreen = s;
        el = s.render(params);
        break;
      }
      default:
        navigate('login');
        return;
    }
    container.appendChild(el);
  }

  window.electronAPI?.onHandheldRequest?.(async ({ action, body, staffId }) => {
    const reply = (status, error) => ({ status, body: { error } });
    const staff = DB.getStaff(staffId);
    if (!staff?.active || staff.role !== 'ADMIN') return reply(403, 'An active Administrator must pair this device.');
    if (action === 'receive-order' || action === 'shelf-tags') {
      const labels = action === 'shelf-tags';
      if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.requestId) ||
          !Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100 ||
          body.lines.some(line => !line || typeof line.barcode !== 'string' || !/^\d{8,14}$/.test(line.barcode) ||
            !Number.isSafeInteger(line.id) || line.id < 1 || !['catalog', 'custom'].includes(line.source) ||
            !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 999999)) {
        return reply(400, 'Check the quantities and product lines.');
      }
      if (labels && body.lines.reduce((sum, line) => sum + line.quantity, 0) > 300) {
        return reply(422, 'A label batch can contain up to 300 copies.');
      }
      const result = labels ? DB.queueHandheldShelfTags(body, staff) : DB.recordHandheldReceipt(body, staff);
      if (result === 'changed') return reply(422, 'A product changed or is unavailable. Remove that line and scan it again.');
      if (result !== 'ok') return reply(409, 'Use the original till and administrator to retry this batch.');
      if (!(await DB.flush())) return reply(503, 'Save could not be confirmed. Retry the same batch.');
      if (labels) {
        window.dispatchEvent(new Event('handheld-shelf-tags'));
      }
      return { status: 200, body: { saved: true } };
    }
    /* Reads the low-stock list — no barcode, so it is answered before the
       barcode guard below rather than being given a fake one. */
    if (action === 'low-stock') {
      return { status: 200, body: { rows: DB.getHandheldLowStock() } };
    }
    if (action === 'activity') {
      return { status: 200, body: { rows: DB.getHandheldActivity() } };
    }
    if (typeof body.barcode !== 'string' || !/^\d{8,14}$/.test(body.barcode)) {
      return reply(400, 'Scan a retail UPC or EAN barcode.');
    }
    if (action === 'add-to-order') {
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      if (typeof body.requestId !== 'string' ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.requestId) ||
          !['catalog', 'custom'].includes(body.source) ||
          !Number.isSafeInteger(body.id) || body.id < 1 ||
          !Number.isSafeInteger(body.qty) || body.qty < 1 || body.qty > 999999 ||
          note.length > 200) {
        return reply(400, 'Check the product and the quantity to order.');
      }
      const result = DB.recordOrderRequest({ ...body, note }, staff);
      if (result === 'changed') return reply(422, 'That product is no longer available. Scan it again.');
      if (result !== 'ok') return reply(409, 'Use the original till and administrator to retry this request.');
      if (!(await DB.flush())) return reply(503, 'Save could not be confirmed. Retry the same request.');
      return { status: 200, body: DB.getHandheldProductPage(body.barcode) };
    }
    if (action === 'stock-adjust') {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (typeof body.requestId !== 'string' ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.requestId) ||
          !['catalog', 'custom'].includes(body.source) ||
          !Number.isSafeInteger(body.id) || body.id < 1 ||
          !Number.isSafeInteger(body.qty) || body.qty < 1 || body.qty > 999999 ||
          reason.length > 200) {
        return reply(400, 'Check the product and the number of units.');
      }
      /* The movement types a person may post by hand come from the ONE list in
         db.js — a copy here is how the phone would come to offer a type the
         till refuses, or worse, one it accepts and should not. */
      if (!DB.STOCK_ADJUST_TYPES.includes(body.entry_type)) {
        return reply(400, 'Choose a reason for the adjustment.');
      }
      if (body.entry_type === 'edit' && !reason) {
        return reply(400, 'A manual correction needs a reason.');
      }
      const result = DB.recordHandheldAdjust({ ...body, reason }, staff);
      if (result === 'changed') return reply(422, 'That product is no longer available. Scan it again.');
      if (result !== 'ok') return reply(409, 'Use the original till and administrator to retry this adjustment.');
      if (!(await DB.flush())) return reply(503, 'Save could not be confirmed. Retry the same adjustment.');
      return { status: 200, body: DB.getHandheldProductPage(body.barcode) };
    }
    if (action === 'lookup') {
      const product = DB.getHandheldProduct(body.barcode);
      return product ? { status: 200, body: product } : reply(404, 'Barcode unavailable for handheld inventory.');
    }
    if (action === 'product') return { status: 200, body: DB.getHandheldProductPage(body.barcode) };
    if (action === 'product-save') {
      const input = body.fields;
      if (!input || typeof input !== 'object' || Array.isArray(input)) return reply(400, 'Enter product details.');
      const fields = {};
      for (const key of ['description', 'sku', 'category', 'brand', 'location', 'notes', 'tags', 'sale_start', 'sale_end']) {
        if (typeof input[key] !== 'string' || input[key].length > (key === 'notes' ? 1000 : 160)) {
          return reply(400, 'Check the product text fields and try again.');
        }
        fields[key] = input[key].trim();
      }
      for (const key of ['price', 'unit_cost', 'qty_threshold', 'sale_price']) {
        const value = input[key];
        if (!(key !== 'price' && value === null) && (!Number.isFinite(value) || value < 0 || value > 999999)) {
          return reply(400, 'Enter valid prices and stock thresholds.');
        }
        fields[key] = value;
      }
      for (const key of ['gst_applicable', 'pst_applicable']) {
        if (typeof input[key] !== 'boolean') return reply(400, 'Choose the tax settings.');
        fields[key] = input[key];
      }
      const validDate = value => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
      /* A location containing BTC and notes containing CTRL used to be refused
         here, because they marked a product behind-the-counter. db.js converts
         those markers into a real schedule_flag (2.1.63), which the handheld
         cannot set at all — it is not in the allow-list above — so the text is
         now just text and the shelf can be called what it is called.
         The remaining checks are reported separately: one message covering
         three unrelated faults told staff to check the sale dates when the
         real problem was the location. */
      if (!fields.description) return reply(400, 'Enter a product name.');
      if (!validDate(fields.sale_start) || !validDate(fields.sale_end)) {
        return reply(400, 'Enter sale dates as YYYY-MM-DD, or leave them empty.');
      }
      if (fields.sale_start && fields.sale_end && fields.sale_start > fields.sale_end) {
        return reply(400, 'The sale end date is before the sale start date.');
      }
      const product = DB.saveHandheldProductPage(body, staff, fields);
      if (!product) return reply(409, 'Product changed or already exists. Look up the barcode again.');
      if (!(await DB.flush())) return reply(503, 'Save could not be confirmed. Look up the product before trying again.');
      return { status: 200, body: product };
    }
    if (action !== 'count' || typeof body.requestId !== 'string' ||
        !/^[0-9a-f-]{36}$/.test(body.requestId) || !Number.isSafeInteger(body.id) ||
        !['catalog', 'custom'].includes(body.source) ||
        (body.expected !== null && !Number.isFinite(body.expected)) ||
        !Number.isSafeInteger(body.quantity) || body.quantity < 0 || body.quantity > 999999) {
      return reply(400, 'Enter a valid shelf count.');
    }
    if (DB.recordHandheldCount(body, staff) !== 'ok') {
      return reply(409, 'Stock or product changed. Scan again and confirm the shelf count.');
    }
    if (!(await DB.flush())) return reply(503, 'Save is pending. Retry the same count.');
    return { status: 200, body: { saved: true } };
  });

  // Show loading screen
  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column;gap:16px;
                background:linear-gradient(135deg,#1e3a5f,#0d6efd);color:#fff;">
      <div style="font-size:28px;font-weight:800;">Pharmacy POS</div>
      <div class="spinner" style="border-color:rgba(255,255,255,.3);border-top-color:#fff;width:32px;height:32px;"></div>
      <div id="load-msg" style="font-size:14px;opacity:.8;">Initializing database...</div>
    </div>`;

  try {
    // Unlock config encryption — must happen before any Config.get/set calls.
    // Uses a fixed passphrase; the POS login PIN is the actual access control.
    await Config.unlock('pharmacy-pos-config-v1');

    // Initialize DB
    await DB.init();
    await Tax.loadRates();
    document.getElementById('load-msg').textContent = 'Ready.';

    // Apply saved Brand Kit (falls back to legacy single theme colour)
    const savedKit = await Config.get('brand_kit');
    if (savedKit) {
      applyBrandKit(typeof savedKit === 'string' ? JSON.parse(savedKit) : savedKit);
    } else {
      const savedColour = await Config.get('theme_colour');
      if (savedColour) applyThemeColour(savedColour);
    }

    // Start automated report scheduler (daily + monthly emails)
    Scheduler.start();
    ShopSync.start();

    /* Until 2.1.70 the bridge kept the terminal's address in the install folder,
       which every update deletes. The POS has its own copy; hand it back. */
    Config.getAll().then(c => {
      if ((c.terminal_type || 'clover') !== 'clover' || !c.clover_device_ip) return;
      return window.electronAPI?.restoreCloverEnv?.({
        CLOVER_DEVICE_IP: c.clover_device_ip, CLOVER_DEVICE_PORT: c.clover_device_port,
        CLOVER_POS_ID: c.clover_pos_id, PORT: c.clover_service_port,
      });
    }).catch(e => console.warn('Clover settings restore failed:', e.message));

    // Wire auto-lock
    Auth.setLockCallback(() => navigate('login'));

    // Reset inactivity timer on any user interaction
    ['click','keydown','mousemove','touchstart'].forEach(evt => {
      document.addEventListener(evt, () => Auth.touch(), { passive: true });
    });

    // Start at login
    navigate('login');

  } catch(e) {
    container.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column;
                  gap:16px;padding:32px;text-align:center;">
        <div style="font-size:24px;font-weight:700;color:var(--danger);">Initialization Error</div>
        <div style="max-width:500px;color:var(--text-muted);">${e.message}</div>
        <div style="max-width:500px;font-size:13px;color:var(--text-muted);">
          Make sure you have run <strong>setup.bat</strong> (Windows) or <strong>setup.sh</strong> (Mac/Linux)
          to download required libraries, and that you are serving the app via a local HTTP server
          (not opening index.html directly as a file://).
        </div>
        <button class="btn btn-primary" onclick="location.reload()">Retry</button>
      </div>`;
  }
})();

/* Darken/lighten a hex by a delta per channel (±0–255). */
function _shade(hex, delta) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return '#' + hex.slice(1).match(/.{2}/g)
    .map(c => Math.min(255, Math.max(0, parseInt(c, 16) + delta)).toString(16).padStart(2, '0'))
    .join('');
}

/* Apply a single hex colour as the primary (legacy theme-colour path). */
function applyThemeColour(hex) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return;
  const root = document.documentElement;
  root.style.setProperty('--primary',     hex);
  root.style.setProperty('--primary-dk',  _shade(hex, -38));
  root.style.setProperty('--primary-soft', _shade(hex, 200));
}

/* Global brand colours — readable synchronously by print builders (which emit
   standalone HTML that doesn't inherit the app's CSS variables). */
window.BRAND_KIT = { background:'#f4f3ee', primary:'#1e4031', danger:'#c62f25', warning:'#e9a93c' };

/* Apply a full Brand Kit. kit = { background, primary, danger, warning, extras:[] }.
   Any field omitted falls back to the CSS default. */
function applyBrandKit(kit) {
  if (!kit || typeof kit !== 'object') return;
  ['background','primary','danger','warning','success'].forEach(k => {
    if (kit[k] && /^#[0-9a-f]{6}$/i.test(kit[k])) window.BRAND_KIT[k] = kit[k];
  });
  const root = document.documentElement;
  const set = (v, val) => { if (val && /^#[0-9a-f]{6}$/i.test(val)) root.style.setProperty(v, val); };
  if (kit.primary) {
    set('--primary', kit.primary);
    set('--primary-dk',   _shade(kit.primary, -38));
    set('--primary-soft', _shade(kit.primary, 200));
  }
  set('--bg', kit.background);
  if (kit.background) set('--surface2', _shade(kit.background, 6));
  set('--danger',  kit.danger);
  set('--warning', kit.warning);
  if (kit.success) set('--success', kit.success);
}
