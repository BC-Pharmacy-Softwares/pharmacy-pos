/* ============================================================
   screens/settings.js — Settings (Admin only)
   ============================================================ */

/* ── Settings navigation ──────────────────────────────────────
   Grouped by what someone is trying to DO, in plain words — not by how
   the code is organised. (The old layout hid the card terminal under
   "API Credentials" and the sign-off folder under "BTC Records".)
     admin:true   → Admin-only; Managers see it, locked
     desktop:true → only exists in the desktop app
     about        → the one line shown at the top of the page          */
const SETTINGS_NAV = [
  { icon: '🏪', group: 'My Pharmacy', pages: [
    { id: 'pharmacy', label: 'Business Details & Branding',
      about: 'Name, address and phone, tax numbers and rates, logo and brand colours.' },
    { id: 'datetime', label: 'Date & Time',
      about: 'The clock and timezone used on receipts, reports and sign-offs.' },
    { id: 'screens', label: 'Screens', desktop: true,
      about: 'How this till opens — full screen, and the customer display on a second monitor.' },
  ]},
  { icon: '👥', group: 'Staff & Pharmacists', pages: [
    { id: 'staff', label: 'Staff & Pharmacists', admin: true,
      about: 'Add staff and set PINs. Edit a pharmacist to add their License # and signature — only staff with a License # appear in the sign-off "Sign as" list.' },
  ]},
  { icon: '💳', group: 'Card Terminal', pages: [
    { id: 'clover', label: 'Card Terminal', admin: true,
      about: 'Choose which terminal takes card payments — Clover, Moneris, or any standalone terminal — and set it up.' },
  ]},
  { icon: '🔗', group: 'WinRx & McKesson', pages: [
    { id: 'sql', label: 'WinRx Connection', desktop: true,
      about: 'Connects to the WinRx database to look up patients and prescriptions.' },
    { id: 'mckesson', label: 'McKesson Login', admin: true,
      about: 'Your PharmaClik login and account numbers — used for orders, invoices and the catalog.' },
    { id: 'catalog', label: 'Catalog Sync',
      about: 'Pull McKesson prices, descriptions and new items into your product list.' },
  ]},
  { icon: '🛒', group: 'Products & Checkout', pages: [
    { id: 'shop', label: 'Website shop', admin: true, desktop: true,
      about: 'Sync selected products and import paid website orders.' },
    { id: 'products', label: 'Products',
      about: 'Your custom products — prices, stock levels and tax flags.' },
    { id: 'handheld', label: 'Handheld Inventory', admin: true, desktop: true,
      about: 'Pair an Android scanner for front-shop inventory.' },
    { id: 'narcotics', label: 'Narcotic Inventory', controlled: true,
      about: 'How often narcotics must be counted, and who may adjust the count book. The register itself lives on the Narcotics screen.' },
    { id: 'quickactions', label: 'Quick Action Buttons',
      about: 'One-tap buttons on the sales screen for common items and discounts.' },
    { id: 'barcode', label: 'Barcode Scanning',
      about: 'How scanned barcodes are read, with a box to test one.' },
    { id: 'google', label: 'Google Local Listings', admin: true, desktop: true,
      about: 'Publish what is on your shelves to Google, so front-shop products show in Search and Maps. Opt in by category or select individual products in Products.' },
  ]},
  { icon: '🖨️', group: 'Printing', pages: [
    { id: 'printer', label: 'Receipt Printer', desktop: true,
      about: 'Which printer receipts are sent to.' },
    { id: 'receipt', label: 'Receipt Design',
      about: 'Everything about how receipts print — paper width, fonts, header and footer messages, and which details appear — with a live preview.' },
    { id: 'shelftags', label: 'Shelf Tags',
      about: 'Print price stickers and shelf labels with barcodes.' },
    { id: 'nametags', label: 'Name Tags',
      about: 'Print staff name badges.' },
  ]},
  { icon: '📧', group: 'Email & Reports', pages: [
    { id: 'emailreports', label: 'Email & Reports',
      about: 'How the POS sends email, who receives each report (including opening & closing sign-offs), and the automatic report schedule.' },
  ]},
  { icon: '📁', group: 'Folders & Backup', pages: [
    { id: 'folders', label: 'Save Folders',
      about: 'Every folder the POS saves files into — all in one place.' },
    { id: 'backup', label: 'Backup & Restore', admin: true,
      about: 'Nightly backup schedule, back up now, export, and restore from a backup.' },
  ]},
];
const SETTINGS_FOOTER = { id: 'updates', label: 'About & Updates',
  about: 'Your version number, and checking for a newer one.' };

/* The page Settings opens on: what's set up, what needs attention. */
const SETTINGS_HOME = { id: 'home', label: 'Overview',
  about: 'What\'s set up, what needs attention, and a shortcut to every section.' };

/* Old tab ids → new, so an old deep link still lands somewhere sensible. */
const SETTINGS_TAB_ALIASES = { api: 'clover', btcfolder: 'folders' };

/* Search index — individual settings, not just pages. `sel` is the field
   to scroll to and flash (blank = just open the page); `k` holds extra
   words people might type. Page and group names are searched too.      */
const SETTINGS_SEARCH = [
  { t: 'Pharmacy name',                     tab: 'pharmacy', sel: '#ph-name',          k: 'business store' },
  { t: 'Branch code',                       tab: 'pharmacy', sel: '#ph-branch' },
  { t: 'Phone & fax',                       tab: 'pharmacy', sel: '#ph-phone',         k: 'telephone number' },
  { t: 'Pharmacy email address',            tab: 'pharmacy', sel: '#ph-email' },
  { t: 'Website',                           tab: 'pharmacy', sel: '#ph-website' },
  { t: 'Address',                           tab: 'pharmacy', sel: '#ph-address',       k: 'street city province postal code location' },
  { t: 'GST registration number',           tab: 'pharmacy', sel: '#ph-gst-number',    k: 'tax business number bn' },
  { t: 'PST registration number',           tab: 'pharmacy', sel: '#ph-pst-number',    k: 'tax' },
  { t: 'GST rate',                          tab: 'pharmacy', sel: '#tax-gst-rate',     k: 'tax percent' },
  { t: 'PST rate',                          tab: 'pharmacy', sel: '#tax-pst-rate',     k: 'tax percent' },
  { t: 'Pharmacy logo',                     tab: 'pharmacy', sel: '#btn-upload-logo',  k: 'image picture receipt' },
  { t: 'Receipt header message',            tab: 'receipt', sel: '#rc-header-msg',     k: 'top text' },
  { t: 'Receipt footer message',            tab: 'receipt', sel: '#rc-footer-msg',     k: 'bottom text thank you' },
  { t: 'Brand colours',                     tab: 'pharmacy', sel: '#sec-brand-kit',    k: 'colors color theme brand kit' },
  { t: 'Date, time & timezone',             tab: 'datetime', sel: '',                  k: 'clock time zone' },

  { t: 'Open the POS full screen',           tab: 'screens',  sel: '#sc-fullscreen', k: 'full screen fullscreen maximise maximize kiosk window f11' },
  { t: 'Customer display on a second screen', tab: 'screens',  sel: '#sc-second',     k: 'customer display second monitor screen dual' },
  { t: 'Pair an Android stock scanner',      tab: 'handheld', sel: '#hh-pair',       k: 'handheld inventory pda barcode shelf count' },
  { t: 'Narcotic count interval',           tab: 'narcotics', sel: '#nx-days',        k: 'controlled narcotic count every days perpetual inventory cadence' },
  { t: 'Who may adjust the narcotic count', tab: 'narcotics', sel: '#nx-admin',       k: 'controlled permission reconcile discrepancy variance' },
  { t: 'Narcotic register / count book',    tab: 'narcotics', sel: '#nx-open',        k: 'controlled drugs narcotics inventory ledger binder count sheet loss theft' },
  { t: 'Google Merchant Center ID',         tab: 'google', sel: '#gf-merchant',      k: 'google merchant center local listings maps search pointy' },
  { t: 'Google store code',                 tab: 'google', sel: '#gf-store',         k: 'google business profile store code local listings' },
  { t: 'What Google publishes (categories)', tab: 'google', sel: '#gf-cats',         k: 'google local listings categories opt in publish shelf' },
  { t: 'Build the Google feed now',         tab: 'google', sel: '#gf-run',           k: 'google local inventory feed merchant center upload export' },
  { t: 'Google has accepted the feed',      tab: 'google', sel: '#gf-authorized',    k: 'google invalid target customer no permission upload data provider authorised rejected' },
  { t: 'Google product photo address',      tab: 'google', sel: '#gf-image',         k: 'google product feed image link photo address primary source picture' },
  { t: 'Google product page address',       tab: 'google', sel: '#gf-link',          k: 'google product feed link landing page url' },
  { t: 'Google feed route (who submits)',   tab: 'google', sel: '#gf-route-merchant', k: 'google point of sale supplemental source local product inventory route provider merchant format pointy data provider request expired rejected' },
  { t: 'Google feed folder',                tab: 'folders', sel: '#fd-google',       k: 'google local inventory feed file folder merchant center' },
  { t: 'Add a staff member',                tab: 'staff', sel: '#new-staff-name',      k: 'employee new user person' },
  { t: 'Staff PIN / change PIN',            tab: 'staff', sel: '#new-staff-pin',       k: 'password login code' },
  { t: 'Staff role (Admin / Manager / Cashier)', tab: 'staff', sel: '#new-staff-role', k: 'permission access' },
  { t: 'Pharmacist License # (CPBC)',       tab: 'staff', sel: '',                     k: 'licence registration rph pharmacist sign as' },
  { t: 'Saved signature',                   tab: 'staff', sel: '',                     k: 'sign-off signoff pharmacist' },
  { t: 'Sign-off mode (PIN or tick)',       tab: 'staff', sel: '',                     k: 'signoff attestation pharmacist' },
  { t: 'Checklist items pre-ticked',        tab: 'staff', sel: '',                     k: 'opening closing default sod eod' },

  { t: 'Choose the card terminal',          tab: 'clover', sel: '#term-type',          k: 'clover moneris standalone square global payments terminal brand debit credit pinpad' },
  { t: 'Moneris terminal IP address',       tab: 'clover', sel: '#mn-host',            k: 'moneris core semi-integrated v400c v400m listening port' },
  { t: 'Moneris message format',            tab: 'clover', sel: '#mn-tmpl-sale',       k: 'moneris request reply template integration' },
  { t: 'Moneris terminal log',              tab: 'clover', sel: '#mn-log-path',        k: 'moneris log diagnostics troubleshoot reply' },
  { t: 'Clover device IP address',          tab: 'clover', sel: '#cl-device-ip',       k: 'card terminal payment debit credit' },
  { t: 'Pair with Clover',                  tab: 'clover', sel: '#btn-clover-pair',    k: 'pairing code terminal' },
  { t: 'Test the card terminal',            tab: 'clover', sel: '#btn-ping-clover',    k: 'clover connection' },
  { t: 'Reconnect the Clover',               tab: 'clover', sel: '#btn-clover-reconnect', k: 'not connecting offline disconnected morning terminal' },
  { t: 'POS station name',                  tab: 'clover', sel: '#cl-pos-id',          k: 'clover' },
  { t: 'Card terminal log',                 tab: 'clover', sel: '#cl-log-path',        k: 'clover bridge log diagnostics troubleshoot card payment receipt details' },
  { t: 'Ask to print or email a receipt',   tab: 'printer', sel: '#sel-receipt-mode',  k: 'after sale receipt print email both none prompt automatic' },

  { t: 'WinRx database connection',         tab: 'sql', sel: '#sql-server',            k: 'sql server patients prescriptions rx' },
  { t: 'WinRx patient document table',      tab: 'sql', sel: '#sql-doc-table',         k: 'documents pickup upload winrx table dtnum' },
  { t: 'WinRx PDF folder (patient documents)', tab: 'folders', sel: '#fd-doc-pdf',     k: 'documents pickup attach winrx pdf folder file not found save folders' },
  { t: 'McKesson username & password',      tab: 'mckesson', sel: '#mk-user',          k: 'pharmaclik login' },
  { t: 'McKesson Account # (orders)',       tab: 'mckesson', sel: '#mk-account',       k: 'pharmaclik ordering' },
  { t: 'McKesson Customer # (invoices & catalog)', tab: 'mckesson', sel: '#mk-customer', k: 'pharmaclik invoice' },
  { t: 'Sync McKesson catalog',             tab: 'catalog', sel: '#btn-sync-now',      k: 'prices update descriptions' },
  { t: 'Import catalog file (WEBCAT)',      tab: 'catalog', sel: '#catalog-file',      k: 'mckesson' },

  { t: 'Products & stock',                  tab: 'products', sel: '#prod-search',      k: 'items inventory price quantity' },
  { t: 'Add a custom product',              tab: 'products', sel: '#btn-add-product',  k: 'new item' },
  { t: 'Export products to CSV',            tab: 'products', sel: '#btn-export-products', k: 'spreadsheet excel' },
  { t: 'Product categories',                tab: 'products', sel: '#prod-category',    k: 'category categorise group department aisle' },
  { t: 'Product brands',                    tab: 'products', sel: '#prod-brand',       k: 'brand manufacturer make' },
  { t: 'Product tags',                      tab: 'products', sel: '#prod-tag',         k: 'tag label fridge seasonal special order' },
  { t: 'Rename a category',                 tab: 'products', sel: '#cat-manage',       k: 'category rename edit' },
  { t: 'Products per page',                 tab: 'products', sel: '#prod-pagesize',    k: 'pagination page size paging browse' },
  { t: 'Quick action buttons',              tab: 'quickactions', sel: '#btn-add-qa',   k: 'shortcut discount one tap' },
  { t: 'Barcode parser profile',            tab: 'barcode', sel: '#barcode-profile',   k: 'scanner scan' },
  { t: 'Test a barcode',                    tab: 'barcode', sel: '#test-barcode',      k: 'scanner scan' },

  { t: 'Receipt printer',                   tab: 'printer', sel: '#sel-printer',       k: 'thermal xprinter' },
  { t: 'Receipt paper width',               tab: 'receipt', sel: '#rc-paper-width',    k: '80mm 58mm size' },
  { t: 'Receipt font & size',               tab: 'receipt', sel: '#rc-font',           k: 'text' },
  { t: 'Receipt title',                     tab: 'receipt', sel: '#rc-title' },
  { t: 'What shows on the receipt',         tab: 'receipt', sel: '#rc-show-patient-name', k: 'phn rx number din staff patient name tax' },
  { t: 'Shelf tags / price stickers',       tab: 'shelftags', sel: '#st-preset',       k: 'labels avery barcode print' },
  { t: 'Staff name tags',                   tab: 'nametags', sel: '#nt-preset',        k: 'badges print' },

  { t: 'Email method (SMTP)',               tab: 'emailreports', sel: '#er-service',   k: 'gmail outlook mail server resend sendgrid brevo mailto' },
  { t: 'SMTP server & password',            tab: 'emailreports', sel: '#er-service',   k: 'email gmail outlook' },
  { t: 'Gmail / Outlook email setup',       tab: 'emailreports', sel: '#er-preset-gmail', k: 'smtp app password quick setup microsoft 365 hotmail' },
  { t: 'Send a test email',                 tab: 'emailreports', sel: '#btn-er-test' },
  { t: 'Report recipients',                 tab: 'emailreports', sel: '#er-sales',     k: 'email accountant who' },
  { t: 'Opening & closing sign-off emails', tab: 'emailreports', sel: '#er-signoff',   k: 'shift checklist sod eod recipients' },
  { t: 'Automatic daily report',            tab: 'emailreports', sel: '#auto-daily-on', k: 'schedule email' },
  { t: 'Automatic monthly report',          tab: 'emailreports', sel: '#auto-monthly-on', k: 'schedule email' },

  { t: 'BTC records folder',                tab: 'folders', sel: '#fd-btc',            k: 'schedule ii controlled path' },
  { t: 'Opening & closing sign-off folder', tab: 'folders', sel: '#fd-shift',          k: 'shift checklist sod eod pdf path' },
  { t: 'Nightly backup folder',             tab: 'folders', sel: '#fd-backup',         k: 'onedrive path' },
  { t: 'Nightly backup schedule',           tab: 'backup', sel: '#auto-backup-enabled', k: 'automatic time' },
  { t: 'Back up now',                       tab: 'backup', sel: '#btn-backup-now' },
  { t: 'Export database',                   tab: 'backup', sel: '#btn-export',         k: 'download sqlite json' },
  { t: 'Restore from a backup',             tab: 'backup', sel: '#import-file',        k: 'import' },
  { t: 'Check for updates',                 tab: 'updates', sel: '#btn-check-update',  k: 'version upgrade about' },
  { t: 'Settings overview — what needs attention', tab: 'home', sel: '',                k: 'home status problems warnings setup' },
];

function _settingsPage(id) {
  for (const g of SETTINGS_NAV) {
    const page = g.pages.find(p => p.id === id);
    if (page) return { page, group: g.group, icon: g.icon };
  }
  if (id === SETTINGS_HOME.id)   return { page: SETTINGS_HOME, group: SETTINGS_HOME.label, icon: '🏠' };
  if (id === SETTINGS_FOOTER.id) return { page: SETTINGS_FOOTER, group: SETTINGS_FOOTER.label, icon: 'ℹ️' };
  return null;
}
function _settingsVisible(page) { return !page.desktop || !!window.electronAPI; }

/* Who may open the narcotic count book, and the PIN unlock, both live in
   Auth — one rule, shared with the register screen, cleared on logout. */
class SettingsScreen {
  constructor({ onNavigate }) {
    this._onNavigate = onNavigate;
    this._el          = null;
    this._activeTab   = 'home';
  }

  render(params = {}) {
    /* Cashier — no settings access at all */
    if (!Auth.isManager()) {
      const el = document.createElement('div');
      el.className = 'pos-screen';
      el.innerHTML = `
        <div class="topbar">
          <button class="btn btn-outline btn-sm" id="btn-back">&#8592; Back</button>
          <span style="font-weight:600;font-size:15px;margin-left:8px;">Settings</span>
        </div>
        <div style="padding:40px;text-align:center;color:var(--text-muted);">
          Settings are restricted to Manager and Admin staff.
        </div>`;
      el.querySelector('#btn-back').addEventListener('click', () => this._onNavigate('pos'));
      return el;
    }

    const roleTitle = Auth.isAdmin() ? 'Settings (Admin)' : 'Settings (Manager)';

    // Deep link: navigate('settings', { tab, field })
    if (params.tab) this._activeTab = SETTINGS_TAB_ALIASES[params.tab] || params.tab;
    if (!_settingsPage(this._activeTab)) this._activeTab = 'home';

    this._el = document.createElement('div');
    this._el.className = 'settings-screen settings-v2';
    this._el.innerHTML = `
      <div class="topbar">
        <button class="btn btn-outline btn-sm" id="btn-back">&#8592; Back</button>
        <span style="font-weight:600;font-size:15px;margin-left:8px;">${roleTitle}</span>
        <span style="margin-left:auto;font-size:12px;color:var(--text-muted);">v${window.APP_VERSION || '?'}</span>
      </div>
      <div class="settings-body">
        <div class="settings-nav">
          <div class="sn-search">
            <input type="search" id="settings-search" placeholder="&#128269; Search settings…" autocomplete="off" />
          </div>
          <div id="sn-groups">${this._navHTML()}</div>
          <div id="sn-results" hidden></div>
        </div>
        <div class="settings-content">
          <div id="settings-intro" class="sn-intro"></div>
          <div id="settings-content"></div>
        </div>
      </div>`;

    this._el.querySelector('#btn-back').addEventListener('click', () => this._onNavigate('pos'));

    // Any setting saved anywhere → re-check the health badges (debounced)
    this._onConfigChanged = () => {
      clearTimeout(this._healthTimer);
      this._healthTimer = setTimeout(() => this._refreshHealth(), 300);
    };
    window.addEventListener('config-changed', this._onConfigChanged);

    // Nav rows and search results share one handler
    this._el.querySelector('.settings-nav').addEventListener('click', (e) => {
      const row = e.target.closest('[data-tab]');
      if (!row) return;
      this._clearSearch();
      this._openTab(row.dataset.tab, row.dataset.sel || '');
    });

    const search = this._el.querySelector('#settings-search');
    search.addEventListener('input', () => this._runSearch(search.value));
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this._clearSearch();
      if (e.key === 'Enter') {
        const first = this._el.querySelector('#sn-results [data-tab]');
        if (first) first.click();
      }
    });

    // Delegated, on any page: cross-page links + "📁 Browse" folder pickers
    this._el.querySelector('#settings-content').addEventListener('click', (e) => {
      const go = e.target.closest('[data-goto]');
      if (go) {
        e.preventDefault();
        this._openTab(go.dataset.goto, go.dataset.gotoField || '');
        return;
      }
      const btn = e.target.closest('[data-browse]');
      if (!btn) return;
      const input = this._el.querySelector(btn.dataset.browse);
      if (!input) return;
      if (!window.electronAPI?.pickFolder) {
        alert('Folder browsing is only available in the desktop app. Type the path manually.');
        return;
      }
      window.electronAPI.pickFolder(input.value.trim()).then(res => {
        if (res && res.ok && res.path) {
          input.value = res.path;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
    });

    this._openTab(this._activeTab, params.field || '');
    return this._el;
  }

  /* Sidebar: Overview first; a group with one page is a single row; bigger
     groups get a heading with their pages indented beneath it. The empty
     .sn-badge spans are filled in by _applyBadges(). */
  _navHTML() {
    const admin = Auth.isAdmin();
    const row = (p, cls, icon) => {
      const locked = p.admin && !admin;
      return `<div class="settings-nav-item ${cls}${p.id === this._activeTab ? ' active' : ''}" data-tab="${p.id}">
          ${icon ? `<span class="sn-icon">${icon}</span>` : ''}<span class="sn-label">${p.label}</span>${locked ? '<span class="sn-lock" title="Admin only">&#128274;</span>' : ''}<span class="sn-badge" data-badge="${p.id}"></span>
        </div>`;
    };
    const groups = SETTINGS_NAV.map((g, gi) => {
      const pages = g.pages.filter(_settingsVisible);
      if (!pages.length) return '';
      if (pages.length === 1) return row(pages[0], 'sn-single', g.icon);
      return `<div class="sn-group"><span class="sn-icon">${g.icon}</span>${g.group}<span class="sn-badge" data-badge-group="${gi}"></span></div>` +
             pages.map(p => row(p, 'sn-sub', '')).join('');
    }).join('');
    return row(SETTINGS_HOME, 'sn-single sn-home', '🏠') + groups +
           '<div class="sn-sep"></div>' + row(SETTINGS_FOOTER, 'sn-single sn-footer', 'ℹ️');
  }

  /* Open a page (and optionally flash one field on it). */
  _openTab(tab, sel = '') {
    tab = SETTINGS_TAB_ALIASES[tab] || tab;
    const found = _settingsPage(tab);
    if (!found || !_settingsVisible(found.page)) return;
    this._activeTab = tab;
    this._refreshHealth();

    this._el.querySelectorAll('.settings-nav .settings-nav-item').forEach(i =>
      i.classList.toggle('active', i.dataset.tab === tab));

    const where = found.group === found.page.label ? found.group : `${found.group} › ${found.page.label}`;
    this._el.querySelector('#settings-intro').innerHTML = `
      <div class="sn-crumb">${found.icon} ${where}</div>
      <div class="sn-about">${found.page.about}</div>`;

    const content = this._el.querySelector('#settings-content');
    const scroller = content.closest('.settings-content');
    if (scroller) scroller.scrollTop = 0;

    /* Block Manager from Admin-only pages */
    if (found.page.admin && !Auth.isAdmin()) {
      content.innerHTML = `
        <div class="settings-section" style="text-align:center;padding:60px 40px;">
          <div style="font-size:40px;margin-bottom:14px;">&#128274;</div>
          <div style="font-weight:700;font-size:16px;margin-bottom:8px;">Admin Access Required</div>
          <div style="color:var(--text-muted);font-size:13px;">
            This section is restricted to <strong>Admin</strong> staff only.<br/>
            Ask your Admin to make changes here.
          </div>
        </div>`;
      return;
    }

    /* Narcotic pages: Admin or a licensed pharmacist, and a PIN to get in. */
    if (found.page.controlled) {
      if (!this._mayOpenControlled()) {
        content.innerHTML = `
          <div class="settings-section" style="text-align:center;padding:60px 40px;">
            <div style="font-size:40px;margin-bottom:14px;">&#128274;</div>
            <div style="font-weight:700;font-size:16px;margin-bottom:8px;">Admin or Pharmacist Only</div>
            <div style="color:var(--text-muted);font-size:13px;max-width:420px;margin:0 auto;">
              The narcotic count book can only be opened by an <strong>Admin</strong>, or by a
              pharmacist &mdash; a staff member with a <strong>License #</strong> on their record.<br/><br/>
              If you are a pharmacist and cannot get in, your License # is missing:
              an Admin can add it in Settings &rarr; Staff &amp; Pharmacists.
            </div>
          </div>`;
        return;
      }
      if (!this._controlledUnlocked()) {
        content.innerHTML = `
          <div class="settings-section" style="text-align:center;padding:60px 40px;">
            <div style="font-size:40px;margin-bottom:14px;">&#128273;</div>
            <div style="font-weight:700;font-size:16px;margin-bottom:8px;">Enter your PIN</div>
            <div style="color:var(--text-muted);font-size:13px;margin-bottom:18px;">
              The narcotic count book is a controlled-drug record, so it asks who is opening it.
            </div>
            <button class="btn btn-primary" id="nx-unlock">&#128273; Unlock</button>
          </div>`;
        /* _openTab, NOT render(): render() builds a WHOLE NEW screen element and
           returns it for the router to insert. Called from here nothing inserts
           it, so the unlocked page was built into an orphan while the lock screen
           stayed on screen — and this._el then pointed at the orphan, so the
           sidebar went dead too. That is why leaving Settings and coming back was
           the only way in (2.1.12). _openTab re-renders into the live page, and
           the gate above now passes. */
        content.querySelector('#nx-unlock').addEventListener('click', async () => {
          if (await this._askControlledPin()) this._openTab(tab, sel);
        });
        return;
      }
    }

    this._renderTab(tab);
    if (sel) this._highlight(sel);
  }

  _staffRow()           { return (typeof Auth !== 'undefined') ? Auth.current() : null; }
  _mayOpenControlled()  { return typeof Auth !== 'undefined' && Auth.isPharmacistOrAdmin(); }
  _controlledUnlocked() { return typeof Auth !== 'undefined' && Auth.controlledUnlocked(); }

  /* Resolves true once the signed-in person re-enters their own PIN. */
  _askControlledPin() {
    return new Promise((resolve) => {
      const staff = this._staffRow();
      if (!staff) { resolve(false); return; }
      const id = staff.staff_id != null ? staff.staff_id : staff.id;

      const modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal" style="max-width:360px;">
          <h3 style="margin-top:0;">&#128273; Narcotic register</h3>
          <p style="font-size:13px;color:var(--text-muted);">
            Signed in as <strong>${String(staff.name || '').replace(/[&<>]/g, '')}</strong>.
            Enter your PIN to open the controlled-drug count book.
          </p>
          <input type="password" id="nx-pin" inputmode="numeric" autocomplete="off"
                 placeholder="PIN" style="width:100%;text-align:center;letter-spacing:6px;font-size:20px;" />
          <div id="nx-pin-err" style="color:var(--danger);font-size:12px;min-height:16px;margin-top:6px;"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
            <button class="btn btn-outline" id="nx-pin-cancel">Cancel</button>
            <button class="btn btn-primary" id="nx-pin-ok">Unlock</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      const input = modal.querySelector('#nx-pin');
      const err   = modal.querySelector('#nx-pin-err');
      input.focus();

      const close = (val) => { modal.remove(); resolve(val); };
      const submit = async () => {
        const pin = input.value.trim();
        if (!pin) { err.textContent = 'Enter your PIN.'; return; }
        const ok = await Auth.verifyPin(parseInt(id, 10), pin);
        if (!ok) {
          err.textContent = 'That PIN is not right.';
          input.value = ''; input.focus();
          try { DB.logEvent(staff.name, 'NARCOTIC_ACCESS', 'Failed PIN at the narcotic register'); } catch (_) {}
          return;
        }
        Auth.controlledUnlock();
        try { DB.logEvent(staff.name, 'NARCOTIC_ACCESS', 'Opened the narcotic register'); } catch (_) {}
        close(true);
      };
      modal.querySelector('#nx-pin-ok').addEventListener('click', submit);
      modal.querySelector('#nx-pin-cancel').addEventListener('click', () => close(false));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter')  { e.preventDefault(); submit(); }
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
      });
    });
  }

  /* Scroll to a field and flash it. Several pages render asynchronously,
     so wait briefly for the element to appear. */
  _highlight(sel) {
    const content = this._el.querySelector('#settings-content');
    const tab = this._activeTab;
    let tries = 0;
    const tick = () => {
      if (this._activeTab !== tab) return;          // user moved on
      const el = content.querySelector(sel);
      if (!el) { if (++tries < 40) setTimeout(tick, 50); return; }
      // A field inside a collapsed <details> would flash where nobody can see it.
      for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
      const box = el.closest('.form-group, .fd-row') || el;
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      box.classList.remove('sn-flash'); void box.offsetWidth; box.classList.add('sn-flash');
      setTimeout(() => box.classList.remove('sn-flash'), 2600);
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !el.disabled) el.focus({ preventScroll: true });
    };
    tick();
  }

  _runSearch(q) {
    const groups  = this._el.querySelector('#sn-groups');
    const results = this._el.querySelector('#sn-results');
    const words   = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) { groups.hidden = false; results.hidden = true; return; }

    const admin = Auth.isAdmin();
    const hits = SETTINGS_SEARCH.filter(s => {
      const f = _settingsPage(s.tab);
      if (!f || !_settingsVisible(f.page)) return false;
      const hay = `${s.t} ${s.k || ''} ${f.page.label} ${f.group}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });

    const safeQ = q.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    groups.hidden  = true;
    results.hidden = false;
    results.innerHTML = hits.length
      ? hits.slice(0, 30).map(s => {
          const f = _settingsPage(s.tab);
          const locked = f.page.admin && !admin;
          const where = f.group === f.page.label ? f.group : `${f.group} › ${f.page.label}`;
          return `<div class="sn-result" data-tab="${s.tab}" data-sel="${s.sel || ''}">
              <div class="sn-r-title">${s.t}${locked ? ' <span class="sn-lock">&#128274;</span>' : ''}</div>
              <div class="sn-r-where">${f.icon} ${where}</div>
            </div>`;
        }).join('')
      : `<div class="sn-empty">No settings match “${safeQ}”.<br>
           Try a word like <em>printer</em>, <em>email</em>, <em>clover</em> or <em>backup</em>.</div>`;
  }

  _clearSearch() {
    const s = this._el.querySelector('#settings-search');
    if (s) s.value = '';
    this._el.querySelector('#sn-groups').hidden  = false;
    this._el.querySelector('#sn-results').hidden = true;
  }

  /* ── Health badges in the sidebar ──────────────────────────────
     Re-checked whenever a page opens and whenever any setting is saved
     (config.js fires 'config-changed'). Folder checks are cached inside
     SettingsHealth, so clicking around doesn't hit the disk each time. */
  async _refreshHealth() {
    if (!this._el || this._detached || typeof SettingsHealth === 'undefined') return;
    let issues;
    try { issues = await SettingsHealth.check(); }
    catch (e) { console.warn('[settings] health check failed:', e.message); return; }
    if (this._el) this._applyBadges(issues);
  }

  _applyBadges(issues) {
    const byPage = {};
    issues.forEach(i => { (byPage[i.tab] = byPage[i.tab] || []).push(i); });
    const paint = (el, list) => {
      const warn = list.filter(i => i.level === 'warn').length;
      el.className   = 'sn-badge' + (warn ? ' sn-badge-warn' : list.length ? ' sn-badge-setup' : '');
      el.textContent = warn ? `⚠${warn > 1 ? ' ' + warn : ''}` : (list.length ? '•' : '');
      el.title       = list.map(i => (i.level === 'warn' ? '⚠ ' : '○ ') + i.msg).join('\n');
    };
    this._el.querySelectorAll('[data-badge]').forEach(el => paint(el, byPage[el.dataset.badge] || []));
    // Group headings only carry real warnings — never an unused optional feature
    this._el.querySelectorAll('[data-badge-group]').forEach(el => {
      const g = SETTINGS_NAV[+el.dataset.badgeGroup];
      paint(el, g.pages.filter(_settingsVisible).flatMap(p => byPage[p.id] || []).filter(i => i.level === 'warn'));
    });
  }

  /* ── Overview — the page Settings opens on ─────────────────── */
  async _renderHome(content) {
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    content.innerHTML = `
      <div class="settings-section" style="max-width:860px;">
        <h3>Settings Overview</h3>
        <div id="home-body" style="font-size:13px;color:var(--text-muted);"><span class="spinner"></span> Checking your setup…</div>
      </div>`;

    let issues = [];
    try { issues = await SettingsHealth.check(); }
    catch (e) { console.warn('[settings] health check failed:', e.message); }
    const body = content.querySelector('#home-body');
    if (this._activeTab !== 'home' || !body) return;        // user moved on
    body.removeAttribute('style');

    const admin = Auth.isAdmin();
    const where = f => f.group === f.page.label ? f.group : `${f.group} › ${f.page.label}`;
    const warn  = issues.filter(i => i.level === 'warn');
    const setup = issues.filter(i => i.level === 'setup');

    const issueRow = i => {
      const f = _settingsPage(i.tab);
      const locked = f && f.page.admin && !admin;
      return `
        <div class="home-issue home-${i.level}">
          <span class="home-issue-icon">${i.level === 'warn' ? '&#9888;' : '&#9675;'}</span>
          <span class="home-issue-msg">${esc(i.msg)}
            ${f ? `<span class="home-issue-where">${f.icon} ${where(f)}</span>` : ''}</span>
          ${locked
            ? '<span class="home-locked">&#128274; Ask an Admin</span>'
            : `<a href="#" class="btn btn-outline btn-sm" data-goto="${i.tab}" data-goto-field="${i.field || ''}">Fix &rarr;</a>`}
        </div>`;
    };

    const tiles = SETTINGS_NAV.map(g => {
      const pages = g.pages.filter(_settingsVisible);
      if (!pages.length) return '';
      const mine = issues.filter(i => pages.some(p => p.id === i.tab));
      const w = mine.filter(i => i.level === 'warn').length;
      const s = mine.length - w;
      const status = w ? `<span class="home-tile-warn">&#9888; ${w} need${w === 1 ? 's' : ''} attention</span>`
                   : s ? `<span class="home-tile-setup">&#9675; ${s} not set up</span>`
                   :     '<span class="home-tile-ok">&#10003; All set</span>';
      const target = (mine.find(i => i.level === 'warn') || mine[0] || {}).tab || pages[0].id;
      const blurb  = pages.length === 1 ? pages[0].about : pages.map(p => p.label).join(' · ');
      return `
        <a href="#" class="home-tile" data-goto="${target}">
          <div class="home-tile-head"><span class="home-tile-icon">${g.icon}</span><strong>${g.group}</strong></div>
          <div class="home-tile-pages">${blurb}</div>
          <div class="home-tile-status">${status}</div>
        </a>`;
    }).join('');

    body.innerHTML = `
      ${warn.length
        ? `<div class="home-banner home-banner-warn">&#9888; ${warn.length} thing${warn.length !== 1 ? 's' : ''} need${warn.length === 1 ? 's' : ''} attention</div>
           <div class="home-list">${warn.map(issueRow).join('')}</div>`
        : `<div class="home-banner home-banner-ok">&#10003; Nothing needs attention${setup.length
             ? ` — ${setup.length} optional feature${setup.length !== 1 ? 's are' : ' is'} not set up yet` : ''}.</div>`}
      <div class="home-grid">${tiles}</div>
      ${setup.length ? `
        <details class="home-optional">
          <summary>Optional features not set up yet (${setup.length})</summary>
          <div class="home-list">${setup.map(issueRow).join('')}</div>
        </details>` : ''}
      <div class="home-tip">Looking for something? Type it into <strong>Search settings</strong> at the top left —
        for example <em>printer</em>, <em>logo</em>, <em>PIN</em> or <em>backup</em>.</div>`;
  }

  _renderTab(tab) {
    this._shopStatusEvents?.abort();
    const content = this._el.querySelector('#settings-content');
    content.onchange = null;
    switch (tab) {
      case 'home':         this._renderHome(content);         break;
      case 'pharmacy':     this._renderPharmacy(content);     break;
      case 'receipt':      this._renderReceipt(content);      break;
      case 'datetime':     this._renderDateTime(content);     break;
      case 'screens':      this._renderScreens(content);      break;
      case 'clover':       this._renderCardTerminal(content); break;
      case 'mckesson':     this._renderMcKesson(content);     break;
      case 'staff':        this._renderStaff(content);        break;
      case 'products':     this._renderProducts(content);     break;
      case 'shop':          this._renderShop(content);          break;
      case 'handheld':     this._renderHandheld(content);    break;
      case 'narcotics':    this._renderNarcotics(content);    break;
      case 'shelftags':    this._renderShelfTags(content);    break;
      case 'nametags':     this._renderNameTags(content);     break;
      case 'quickactions': this._renderQuickActions(content); break;
      case 'catalog':      this._renderCatalog(content);      break;
      case 'sql':     if (window.electronAPI) this._renderSQL(content);     break;
      case 'barcode':      this._renderBarcode(content);      break;
      case 'google':  if (window.electronAPI) this._renderGoogleFeed(content); break;
      case 'printer': if (window.electronAPI) this._renderPrinter(content); break;
      case 'folders':      this._renderFolders(content);      break;
      case 'emailreports': this._renderEmailReports(content); break;
      case 'backup':       this._renderBackup(content);       break;
      case 'updates':      this._renderUpdates(content);      break;
    }
  }

  async _renderHandheld(content) {
    if (!Auth.isAdmin() || !window.electronAPI?.manageHandheld) return;
    content.innerHTML = `
      <h3>Handheld Inventory</h3>
      <details>
        <summary>Install the Android app</summary>
        <p>Scan this QR with your phone’s camera to download the latest PharmAid POS PDA APK.
          Once installed, open PharmAid POS PDA to scan the pairing QR below.</p>
        <img src="assets/handheld-download-qr.png" width="220" height="220"
             alt="Download the latest PharmAid POS PDA APK" />
      </details>
      <h4>Pair a handheld</h4>
      <p>Pair a device on the staff network. Counts are recorded under the current administrator.
        A pairing QR expires after two minutes and the handheld session lasts one hour.</p>
      <label for="hh-address">Windows PC address</label>
      <select class="form-control" id="hh-address"></select>
      <button class="btn btn-primary" id="hh-pair" disabled>Show pairing QR</button>
      <button class="btn btn-outline" id="hh-stop">Disconnect handhelds</button>
      <p role="status" id="hh-status"></p>
      <img id="hh-qr" hidden alt="Handheld inventory pairing QR code" />
    `;
    const select = content.querySelector('#hh-address');
    const status = content.querySelector('#hh-status');
    const pair = content.querySelector('#hh-pair');
    const stop = content.querySelector('#hh-stop');
    const qr = content.querySelector('#hh-qr');
    const manage = async action => {
      if (!Auth.isAdmin()) return;
      pair.disabled = stop.disabled = true;
      qr.hidden = true;
      try {
        const result = await window.electronAPI.manageHandheld(action, {
          address: select.value, staffId: Auth.current().staff_id,
        });
        if (result.addresses) {
          select.replaceChildren(...result.addresses.map(address => new Option(address, address)));
        }
        if (result.qr) {
          qr.src = result.qr;
          qr.hidden = false;
          status.textContent = 'Scan this code from Handheld Inventory on Android.';
        } else {
          status.textContent = result.enabled ? 'Inventory connection is running.' : 'Inventory connection is off.';
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        pair.disabled = select.options.length === 0;
        stop.disabled = false;
      }
    };
    pair.onclick = () => manage('pair');
    stop.onclick = () => manage('disable');
    await manage('status');
  }

  async _renderNarcotics(content) {
    const days  = parseInt(await Config.get('narc_count_days'), 10);
    const adminOnly = (await Config.get('narc_adjust_admin')) === 'true';
    const drugs = DB.narcDrugs ? DB.narcDrugs({ activeOnly: false }) : [];
    let health = { rows: [], summary: { drugs: 0, overdue: 0, open_variances: 0, negative: 0 } };
    try { health = Narcotics.balances({ globalCountDays: days > 0 ? days : null }); } catch (_) {}

    content.innerHTML = `
      <div class="settings-section">
        <h3>Narcotic &amp; controlled inventory</h3>
        <p style="color:var(--text-muted);font-size:13px;line-height:1.6;max-width:760px;">
          The POS keeps a perpetual inventory for the drugs you put in the narcotic register: receipts,
          dispenses imported from WinRx, till sales, losses, and physical counts with their
          discrepancies. Counting, receiving, the register page and the reconciliation report are
          all below, on this page.
        </p>

        <div style="display:flex;gap:10px;flex-wrap:wrap;margin:16px 0;">
          ${[['Drugs in register', health.summary.drugs, false],
             ['Counts due', health.summary.overdue, health.summary.overdue > 0],
             ['Unresolved discrepancies', health.summary.open_variances, health.summary.open_variances > 0],
             ['Negative balances', health.summary.negative, health.summary.negative > 0]]
            .map(([l, v, bad]) => `
            <div style="background:${bad ? '#f8d7da' : 'var(--surface2)'};border:1px solid var(--border);
                  border-radius:var(--radius);padding:10px 14px;min-width:120px;">
              <div style="font-size:11px;text-transform:uppercase;color:${bad ? '#842029' : 'var(--text-muted)'};">${l}</div>
              <div style="font-size:20px;font-weight:700;color:${bad ? '#842029' : 'inherit'};">${v}</div>
            </div>`).join('')}
        </div>

        <div class="form-group">
          <label for="nx-days">Count narcotics every (days)</label>
          <input type="number" id="nx-days" min="1" max="365" value="${days > 0 ? days : Narcotics.DEFAULT_COUNT_DAYS}"
                 style="max-width:140px;" />
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;max-width:700px;">
            A drug that has not been counted within this many days is flagged as due, on the Narcotic
            Register and on the Settings badge. An individual drug can override this in the register.
            This is a reminder interval, not a legal one — check your own provincial requirement.
          </div>
        </div>

        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" id="nx-admin" ${adminOnly ? 'checked' : ''} />
            Only Admins may adjust the count book
          </label>
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;max-width:700px;">
            Anyone can record a count — that is the point of counting. This restricts who may post the
            signed adjustment that changes the balance afterwards. Either way the adjustment needs a
            reason and a pharmacist's name, and it stays on the register page permanently.
          </div>
        </div>

        <div id="nx-status" style="font-size:13px;min-height:18px;margin-bottom:8px;"></div>
        <button class="btn btn-primary" id="nx-save">Save</button>

        ${!Auth.isAdmin() || !(health.summary.drugs || drugs.length) ? '' : `
        <div style="margin-top:22px;border:1px solid #f1c0c4;border-radius:var(--radius);
              padding:12px 14px;max-width:760px;">
          <div style="font-weight:700;font-size:14px;color:#842029;">Start the count book over</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:6px;line-height:1.6;">
            Empties the count book so you can begin again with real opening balances. Use this only
            while <strong>setting the feature up</strong> &mdash; for example if drugs were registered
            from WinRx and their dispenses imported before any opening receipt was entered, which
            leaves every balance negative. <strong>It cannot be undone, and nothing is kept:</strong>
            every receipt, dispense, sale, count and adjustment is deleted.
            <br/><br/>
            Once the book is in real use this is the wrong tool. A single wrong entry is
            <strong>voided</strong> on the Ledger tab, and a balance that does not match the shelf is
            settled by <strong>counting</strong> it and posting the signed adjustment &mdash; both stay
            on the register page, which is what a perpetual inventory is for.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
            <button class="btn btn-outline btn-sm" id="nx-reset-book">Clear the count book &mdash; keep the ${health.summary.drugs} registered drug${health.summary.drugs === 1 ? '' : 's'}</button>
            <button class="btn btn-outline btn-sm" id="nx-reset-all" style="color:#842029;border-color:#f1c0c4;">Clear everything, register included</button>
          </div>
        </div>`}

        ${drugs.length ? '' : `
          <div style="margin-top:18px;background:#fff3cd;color:#664d03;border-radius:var(--radius);
                padding:10px 14px;font-size:13px;max-width:760px;">
            <strong>The narcotic register is empty, so nothing is being counted yet.</strong>
            Add the drugs you keep in the safe on the <strong>Drug Register</strong> tab below — it can
            suggest them from your own WinRx dispensing history and from the McKesson catalogue's
            narcotic flags.
          </div>`}

        <hr style="margin:22px 0 0;" />
        <!-- id kept: every SettingsHealth "Fix →" link and the search entry point at #nx-open,
             which used to be the button that opened a separate screen. -->
        <div id="nx-open" style="margin-top:4px;"></div>
      </div>`;

    /* The register itself, rendered into this page rather than on a screen of
       its own. Reaching here means the page's controlled gate already passed,
       so there is no second PIN prompt. One instance per render; detach()
       drops it. */
    try {
      // Drop the previous instance first: this page re-renders (unlock, reset).
      if (this._narc && this._narc.detach) { try { this._narc.detach(); } catch (_) {} }
      this._narc = new NarcoticsScreen({
        onNavigate: (screen, params) => window.App && window.App.navigate(screen, params),
      });
      this._narc.renderInto(content.querySelector('#nx-open'));
    } catch (e) {
      content.querySelector('#nx-open').innerHTML =
        `<div style="color:var(--danger);font-size:13px;">The narcotic register could not be loaded: ${e.message}</div>`;
    }
    content.querySelector('#nx-save').addEventListener('click', async () => {
      const st = content.querySelector('#nx-status');
      const d  = parseInt(content.querySelector('#nx-days').value, 10);
      if (!(d > 0 && d <= 365)) {
        st.innerHTML = '<span style="color:var(--danger);">Enter a count interval between 1 and 365 days.</span>';
        return;
      }
      // setMany, not two set() calls — concurrent Config.set races (gotcha 4).
      await Config.setMany({
        narc_count_days:   String(d),
        narc_adjust_admin: content.querySelector('#nx-admin').checked ? 'true' : 'false',
      });
      Audit.configChange(`Narcotic inventory settings saved (count every ${d} days)`);
      st.innerHTML = '<span style="color:var(--success);">&#10003; Saved.</span>';
    });

    /* Start over. Admin only — checked here as well as hidden above, because a
       button that is merely absent from the markup is not a permission. */
    const reset = async (alsoDrugs) => {
      if (!Auth.isAdmin()) return;
      const ok = await this._confirmNarcReset(alsoDrugs, {
        drugs: health.summary.drugs,
        entries: DB.narcLedger ? DB.narcLedger({}).length : 0,
      });
      if (!ok) return;
      const who = (this._staffRow() || {}).name || 'Unknown';
      try {
        const res = DB.narcResetBook({ alsoDrugs });
        const what = alsoDrugs
          ? `${res.entries} ledger entr${res.entries === 1 ? 'y' : 'ies'} and ${res.drugs} registered drug${res.drugs === 1 ? '' : 's'}`
          : `${res.entries} ledger entr${res.entries === 1 ? 'y' : 'ies'} (register kept)`;
        try { DB.logEvent(who, 'NARCOTIC_RESET', `Count book cleared: ${what}`); } catch (_) {}
        Audit.configChange(`Narcotic count book cleared: ${what}`);
        this._openTab('narcotics');
      } catch (e) {
        content.querySelector('#nx-status').innerHTML =
          `<span style="color:var(--danger);">Could not clear the count book: ${e.message}</span>`;
      }
    };
    const bBook = content.querySelector('#nx-reset-book');
    const bAll  = content.querySelector('#nx-reset-all');
    if (bBook) bBook.addEventListener('click', () => reset(false));
    if (bAll)  bAll.addEventListener('click',  () => reset(true));
  }

  /* Typing the word is the point: this deletes a controlled-drug record and
     there is no undo, so a mis-click must not be enough. */
  _confirmNarcReset(alsoDrugs, counts) {
    return new Promise((resolve) => {
      const modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal" style="max-width:460px;">
          <h3 style="margin-top:0;color:#842029;">Start the count book over</h3>
          <div style="font-size:13px;line-height:1.6;">
            This permanently deletes <strong>${counts.entries}</strong> ledger
            entr${counts.entries === 1 ? 'y' : 'ies'} &mdash; every receipt, dispense, sale, count,
            adjustment and loss${alsoDrugs
              ? `, and removes all <strong>${counts.drugs}</strong> drug${counts.drugs === 1 ? '' : 's'} from the register`
              : '. The ' + counts.drugs + ' registered drug' + (counts.drugs === 1 ? '' : 's') + ' stay, with no history'}.
            <strong>It cannot be undone.</strong>
            <br/><br/>
            If this book is in real use, close this and void or count instead.
          </div>
          <div class="form-group" style="margin-top:14px;">
            <label for="nx-reset-word">Type <strong>RESET</strong> to confirm</label>
            <input type="text" id="nx-reset-word" autocomplete="off" placeholder="RESET" />
          </div>
          <div id="nx-reset-err" style="color:var(--danger);font-size:12px;min-height:16px;"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
            <button class="btn btn-outline" id="nx-reset-cancel">Cancel</button>
            <button class="btn btn-danger" id="nx-reset-go">Delete it all</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      const input = modal.querySelector('#nx-reset-word');
      input.focus();
      const close = (v) => { modal.remove(); resolve(v); };
      const go = () => {
        if (input.value.trim().toUpperCase() !== 'RESET') {
          modal.querySelector('#nx-reset-err').textContent = 'Type RESET to confirm.';
          return;
        }
        close(true);
      };
      modal.querySelector('#nx-reset-go').addEventListener('click', go);
      modal.querySelector('#nx-reset-cancel').addEventListener('click', () => close(false));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter')  { e.preventDefault(); go(); }
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
      });
    });
  }

  async _renderPharmacy(content) {
    const cfg       = await Config.getAll();
    const logo      = localStorage.getItem('pharmacy_logo_data') || '';

    // Brand Kit (defaults = the brand palette baked into the CSS)
    const BK_DEFAULT = { background:'#f4f3ee', primary:'#1e4031', danger:'#c62f25', warning:'#e9a93c' };
    let bk = { ...BK_DEFAULT };
    try { if (cfg.brand_kit) bk = { ...BK_DEFAULT, ...(typeof cfg.brand_kit === 'string' ? JSON.parse(cfg.brand_kit) : cfg.brand_kit) }; } catch(_) {}

    content.innerHTML = `
      <div class="settings-section">
        <h3>Pharmacy Details</h3>
        <div class="alert alert-info">Used on receipts, reports, and patient communications.</div>

        <div style="display:flex;align-items:center;justify-content:space-between;margin:16px 0 8px;">
          <h4 style="font-size:14px;color:var(--text-muted);margin:0;">Business Info</h4>
          <button class="btn btn-outline btn-sm" id="btn-fetch-api">&#8645; Fetch from API</button>
        </div>
        <div id="fetch-api-status" style="font-size:13px;margin-bottom:10px;"></div>

        <div style="display:grid;grid-template-columns:1fr auto;gap:12px;align-items:end;">
          <div class="form-group" style="margin:0;">
            <label>Pharmacy Name</label>
            <input type="text" id="ph-name" value="${cfg.pharmacy_name||''}" placeholder="e.g. Your Pharmacy Name" />
          </div>
          <div class="form-group" style="margin:0;width:110px;">
            <label>Branch Code</label>
            <input type="text" id="ph-branch" value="${cfg.branch_code||''}" placeholder="e.g. A" maxlength="4" />
          </div>
        </div>
        <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>Phone</label>
            <input type="text" id="ph-phone" value="${cfg.pharmacy_phone||''}" placeholder="(604) 555-0100" />
          </div>
          <div class="form-group">
            <label>Fax</label>
            <input type="text" id="ph-fax" value="${cfg.pharmacy_fax||''}" placeholder="(604) 555-0101" />
          </div>
        </div>
        <div class="form-group">
          <label>Email</label>
          <input type="email" id="ph-email" value="${cfg.pharmacy_email||''}" placeholder="info@yourpharmacy.ca" />
        </div>
        <div class="form-group">
          <label>Website</label>
          <input type="text" id="ph-website" value="${cfg.pharmacy_website||''}" placeholder="www.yourpharmacy.ca" />
        </div>

        <h4 style="margin:16px 0 8px;font-size:14px;color:var(--text-muted);">Address</h4>
        <div class="form-group">
          <label>Street Address</label>
          <input type="text" id="ph-address" value="${cfg.pharmacy_address||''}" placeholder="123 Main Street" />
        </div>
        <div class="form-row" style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>City</label>
            <input type="text" id="ph-city" value="${cfg.pharmacy_city||''}" placeholder="Vancouver" />
          </div>
          <div class="form-group">
            <label>Province</label>
            <input type="text" id="ph-province" value="${cfg.pharmacy_province||''}" maxlength="2" placeholder="e.g. BC, ON, AB" />
          </div>
          <div class="form-group">
            <label>Postal Code</label>
            <input type="text" id="ph-postal" value="${cfg.pharmacy_postal||''}" placeholder="V1A 2B3" maxlength="7" />
          </div>
        </div>

        <h4 style="margin:16px 0 8px;font-size:14px;color:var(--text-muted);">Tax Registration</h4>
        <div class="form-group">
          <label>GST Registration Number</label>
          <input type="text" id="ph-gst-number" value="${cfg.pharmacy_gst_number||''}" placeholder="RT 0001 (e.g. 123456789 RT 0001)" />
        </div>
        <div class="form-group">
          <label>PST Registration Number <span style="font-weight:400;color:var(--text-muted);">(if applicable)</span></label>
          <input type="text" id="ph-pst-number" value="${cfg.pharmacy_pst_number||''}" placeholder="PST-1234-5678" />
        </div>

        <h4 style="margin:16px 0 8px;font-size:14px;color:var(--text-muted);">Tax Rates</h4>
        <div class="alert alert-info" style="font-size:13px;">
          These rates apply to OTC items marked as taxable. Rx prescriptions are always tax-exempt.
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group" style="background:var(--surface2);padding:14px;border-radius:var(--radius);">
            <label style="display:flex;align-items:center;gap:10px;margin-bottom:10px;cursor:pointer;">
              <input type="checkbox" id="tax-gst-enabled" ${cfg.tax_gst_enabled !== 'false' ? 'checked' : ''} style="width:16px;height:16px;" />
              <span style="font-weight:600;">Charge GST</span>
            </label>
            <label style="font-size:13px;">GST Rate (%)</label>
            <input type="number" id="tax-gst-rate" value="${cfg.tax_gst_rate||'5'}"
                   min="0" max="30" step="0.1" style="margin-top:4px;" />
            <div class="text-muted mt-2" style="font-size:12px;">Federal — default 5%</div>
          </div>
          <div class="form-group" style="background:var(--surface2);padding:14px;border-radius:var(--radius);">
            <label style="display:flex;align-items:center;gap:10px;margin-bottom:10px;cursor:pointer;">
              <input type="checkbox" id="tax-pst-enabled" ${cfg.tax_pst_enabled !== 'false' ? 'checked' : ''} style="width:16px;height:16px;" />
              <span style="font-weight:600;">Charge PST</span>
            </label>
            <label style="font-size:13px;">PST Rate (%)</label>
            <input type="number" id="tax-pst-rate" value="${cfg.tax_pst_rate||'7'}"
                   min="0" max="30" step="0.1" style="margin-top:4px;" />
            <div class="text-muted mt-2" style="font-size:12px;">BC Provincial — default 7%</div>
          </div>
        </div>

        <!-- ── Logo (receipts + name badges; header/footer text is on Receipt Design) ── -->
        <h4 style="margin:24px 0 8px;font-size:14px;color:var(--text-muted);">Logo</h4>

        <div class="form-group">
          <label>Pharmacy Logo <span style="font-weight:400;color:var(--text-muted);">— printed on receipts and name badges</span></label>
          <div style="display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap;">
            <div id="logo-preview-box"
                 style="width:180px;min-height:72px;border:2px dashed var(--border);border-radius:var(--radius);
                        display:flex;align-items:center;justify-content:center;overflow:hidden;
                        background:var(--surface2);padding:10px;cursor:pointer;" title="Click to upload">
              ${logo
                ? `<img id="logo-preview-img" src="${logo}" style="max-width:100%;max-height:80px;object-fit:contain;" />`
                : `<span id="logo-placeholder" style="color:var(--text-muted);font-size:12px;text-align:center;line-height:1.5;">
                     &#128247;<br>No logo<br><small>Click to upload</small>
                   </span>`}
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;justify-content:center;">
              <input type="file" id="ph-logo-file" accept="image/png,image/jpeg,image/gif,image/svg+xml" style="display:none;" />
              <button class="btn btn-outline btn-sm" id="btn-upload-logo" style="width:140px;">
                &#128247; Upload Logo
              </button>
              <button class="btn btn-sm" id="btn-remove-logo"
                      style="width:140px;color:var(--danger);border:1px solid var(--danger);background:transparent;
                             border-radius:var(--radius);padding:6px;font-size:13px;cursor:pointer;
                             ${logo ? '' : 'opacity:.4;pointer-events:none;'}">
                Remove Logo
              </button>
              <div class="text-muted" style="font-size:12px;line-height:1.5;">
                PNG or JPG — shown above pharmacy<br>name on receipt.<br>
                Ideal size: 300 × 80 px.
              </div>
            </div>
          </div>
        </div>

        <div style="font-size:12px;color:var(--text-muted);margin:-4px 0 8px;">
          Receipt header &amp; footer messages are under
          <a href="#" data-goto="receipt" data-goto-field="#rc-header-msg">Printing → Receipt Design</a>, next to the live preview.
        </div>

        <!-- Brand Kit -->
        <div class="settings-section-title" id="sec-brand-kit" style="margin-top:28px;">🎨 Brand Kit</div>
        <p style="font-size:13px;color:var(--text-muted);margin:-6px 0 12px;">
          Your brand colours are applied across the app and to print templates (name tags, shelf tags, receipts).
        </p>
        <div style="display:flex;gap:18px;flex-wrap:wrap;" id="brand-kit">
          ${[
            ['background','Background','Page background'],
            ['primary','Color 1 — Primary','Buttons, links, highlights'],
            ['danger','Color 2 — Alerts','Refunds, delete, warnings'],
            ['warning','Color 3 — Accent','Badges, accents'],
          ].map(([key,label,hint]) => `
            <label style="display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;width:96px;text-align:center;">
              <input type="color" class="bk-swatch" data-key="${key}" value="${bk[key]}"
                     style="width:64px;height:64px;border:1px solid var(--border);border-radius:14px;padding:0;cursor:pointer;background:none;" />
              <span style="font-size:12px;font-weight:500;">${label}</span>
              <span style="font-size:10px;color:var(--text-muted);line-height:1.3;">${hint}</span>
              <span class="bk-hex" style="font-size:10px;color:var(--text-muted);font-family:monospace;">${bk[key]}</span>
            </label>`).join('')}
        </div>
        <div style="margin-top:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span style="font-size:13px;color:var(--text-muted);">Live preview:</span>
          <button type="button" class="btn btn-primary" style="pointer-events:none;">Primary</button>
          <button type="button" class="btn btn-danger"  style="pointer-events:none;">Alert</button>
          <span class="badge badge-otc" style="pointer-events:none;">Badge</span>
          <button type="button" class="btn btn-outline btn-sm" id="bk-reset">Reset to brand defaults</button>
        </div>

        <div style="margin-top:20px;">
          <button class="btn btn-primary" id="btn-save-pharmacy">Save Pharmacy Details</button>
          <div id="pharmacy-save-status" style="margin-top:8px;font-size:13px;"></div>
        </div>
      </div>`;

    /* ── Fetch from API ─────────────────────────────────────── */
    content.querySelector('#btn-fetch-api').addEventListener('click', async () => {
      const statusEl = content.querySelector('#fetch-api-status');
      statusEl.textContent = 'Fetching pharmacy info from API…';
      statusEl.style.color = 'var(--text-muted)';
      try {
        const info = await PharmacyDashboardAPI.getPharmacyInfo();
        const fill = (id, val) => { if (val) content.querySelector(id).value = val; };
        fill('#ph-name',     info.pharmacy_name);
        fill('#ph-phone',    info.pharmacy_phone);
        fill('#ph-fax',      info.pharmacy_fax);
        fill('#ph-email',    info.pharmacy_email);
        fill('#ph-website',  info.pharmacy_website);
        fill('#ph-address',  info.pharmacy_address);
        fill('#ph-city',     info.pharmacy_city);
        fill('#ph-province', info.pharmacy_province);
        fill('#ph-postal',   info.pharmacy_postal);
        fill('#ph-gst-number', info.pharmacy_gst_number);
        fill('#ph-pst-number', info.pharmacy_pst_number);
        statusEl.textContent = '✓ Fields filled from API — review and save.';
        statusEl.style.color = 'var(--success)';
      } catch(e) {
        statusEl.innerHTML = `✗ ${e.message}<br><small style="color:var(--text-muted);">
          Make sure your Cloudflare Worker exposes a <code>/getPharmacy</code> endpoint.</small>`;
        statusEl.style.color = 'var(--danger)';
      }
    });

    /* ── Logo upload ─────────────────────────────────────────── */
    let pendingLogo = logo; // tracks the in-memory logo before Save

    const refreshLogoPreview = (dataUrl) => {
      const box = content.querySelector('#logo-preview-box');
      if (dataUrl) {
        box.innerHTML = `<img id="logo-preview-img" src="${dataUrl}"
          style="max-width:100%;max-height:80px;object-fit:contain;" />`;
        content.querySelector('#btn-remove-logo').style.opacity = '1';
        content.querySelector('#btn-remove-logo').style.pointerEvents = 'auto';
      } else {
        box.innerHTML = `<span id="logo-placeholder"
          style="color:var(--text-muted);font-size:12px;text-align:center;line-height:1.5;">
          &#128247;<br>No logo<br><small>Click to upload</small></span>`;
        content.querySelector('#btn-remove-logo').style.opacity = '0.4';
        content.querySelector('#btn-remove-logo').style.pointerEvents = 'none';
      }
    };

    content.querySelector('#logo-preview-box').addEventListener('click', () =>
      content.querySelector('#ph-logo-file').click());
    content.querySelector('#btn-upload-logo').addEventListener('click', () =>
      content.querySelector('#ph-logo-file').click());

    content.querySelector('#ph-logo-file').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 500 * 1024) {
        alert('Logo file is too large (max 500 KB). Please resize the image and try again.');
        return;
      }
      const reader = new FileReader();
      reader.onload = ev => {
        pendingLogo = ev.target.result;
        refreshLogoPreview(pendingLogo);
      };
      reader.readAsDataURL(file);
    });

    content.querySelector('#btn-remove-logo').addEventListener('click', () => {
      pendingLogo = '';
      content.querySelector('#ph-logo-file').value = '';
      refreshLogoPreview('');
    });

    /* ── Brand Kit ───────────────────────────────────────────── */
    const readBrandKit = () => {
      const kit = {};
      content.querySelectorAll('.bk-swatch').forEach(s => { kit[s.dataset.key] = s.value; });
      return kit;
    };
    const liveApplyBrand = () => {
      if (typeof applyBrandKit === 'function') applyBrandKit(readBrandKit());
    };
    content.querySelectorAll('.bk-swatch').forEach(s => {
      s.addEventListener('input', () => {
        const hex = s.closest('label').querySelector('.bk-hex');
        if (hex) hex.textContent = s.value;
        liveApplyBrand();   // preview the whole app instantly
      });
    });
    content.querySelector('#bk-reset')?.addEventListener('click', () => {
      content.querySelectorAll('.bk-swatch').forEach(s => {
        s.value = BK_DEFAULT[s.dataset.key];
        const hex = s.closest('label').querySelector('.bk-hex');
        if (hex) hex.textContent = s.value;
      });
      liveApplyBrand();
    });

    /* ── Save ────────────────────────────────────────────────── */
    content.querySelector('#btn-save-pharmacy').addEventListener('click', async () => {
      // Persist logo separately (not encrypted — not sensitive)
      if (pendingLogo) {
        localStorage.setItem('pharmacy_logo_data', pendingLogo);
      } else {
        localStorage.removeItem('pharmacy_logo_data');
      }

      await Config.setMany({
        pharmacy_name:        content.querySelector('#ph-name').value.trim(),
        branch_code:          content.querySelector('#ph-branch').value.trim(),
        pharmacy_phone:       content.querySelector('#ph-phone').value.trim(),
        pharmacy_fax:         content.querySelector('#ph-fax').value.trim(),
        pharmacy_email:       content.querySelector('#ph-email').value.trim(),
        pharmacy_website:     content.querySelector('#ph-website').value.trim(),
        pharmacy_address:     content.querySelector('#ph-address').value.trim(),
        pharmacy_city:        content.querySelector('#ph-city').value.trim(),
        pharmacy_province:    content.querySelector('#ph-province').value.trim().toUpperCase(),
        pharmacy_postal:      content.querySelector('#ph-postal').value.trim().toUpperCase(),
        pharmacy_gst_number:  content.querySelector('#ph-gst-number').value.trim(),
        pharmacy_pst_number:  content.querySelector('#ph-pst-number').value.trim(),
        tax_gst_enabled:      content.querySelector('#tax-gst-enabled').checked ? 'true' : 'false',
        tax_gst_rate:         content.querySelector('#tax-gst-rate').value.trim(),
        tax_pst_enabled:      content.querySelector('#tax-pst-enabled').checked ? 'true' : 'false',
        tax_pst_rate:         content.querySelector('#tax-pst-rate').value.trim(),
        brand_kit:            JSON.stringify(readBrandKit()),
      });
      // Apply brand kit immediately without page reload
      if (typeof applyBrandKit === 'function') applyBrandKit(readBrandKit());
      await Tax.loadRates();
      Audit.configChange('Pharmacy details updated');
      const status = content.querySelector('#pharmacy-save-status');
      status.textContent = 'Saved.';
      status.style.color = 'var(--success)';
      setTimeout(() => { status.textContent = ''; }, 3000);
    });
  }

  /* ════════════════════════════════════════════════════════════
     Receipt Design — layout, header/footer messages, live preview
     ════════════════════════════════════════════════════════════ */
  async _renderReceipt(content) {
    const cfg = await Config.getAll();

    // Helper: get a setting with a default
    const get = (key, def) => (cfg[key] !== undefined && cfg[key] !== '') ? cfg[key] : def;
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const logoData = localStorage.getItem('pharmacy_logo_data') || '';

    const savedFooterImage = cfg.receipt_footer_image || '';
    let footerImage = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(savedFooterImage) ? savedFooterImage : '';

    content.innerHTML = `
      <div class="settings-section">
        <h3>Receipt Design</h3>
        <p style="color:var(--text-muted);font-size:13px;margin-bottom:20px;">
          Customise how receipts look for your pharmacy. Changes apply to all future receipts.
        </p>

        <div style="display:grid;grid-template-columns:1fr 260px;gap:24px;align-items:start;">

          <!-- ── Left: controls ── -->
          <div>

            <!-- Paper & Font -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:16px;margin-bottom:16px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:12px;text-transform:uppercase;
                          letter-spacing:.04em;color:var(--text-muted);">Paper & Font</div>

              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
                <div class="form-group" style="margin:0;">
                  <label style="font-size:12px;">Paper Width</label>
                  <select id="rc-paper-width" style="margin-top:4px;">
                    <option value="58"  ${get('receipt_paper_width','80')==='58'  ? 'selected':''}>58 mm (narrow)</option>
                    <option value="72"  ${get('receipt_paper_width','80')==='72'  ? 'selected':''}>72 mm</option>
                    <option value="80"  ${get('receipt_paper_width','80')==='80'  ? 'selected':''}>80 mm (standard)</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label style="font-size:12px;">Font Style</label>
                  <select id="rc-font" style="margin-top:4px;">
                    <option value="courier" ${get('receipt_font','courier')==='courier' ? 'selected':''}>Courier (monospace)</option>
                    <option value="arial"   ${get('receipt_font','courier')==='arial'   ? 'selected':''}>Arial (clean)</option>
                    <option value="system"  ${get('receipt_font','courier')==='system'  ? 'selected':''}>System default</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label style="font-size:12px;">Font Size</label>
                  <select id="rc-font-size" style="margin-top:4px;">
                    <option value="10" ${get('receipt_font_size','11')==='10' ? 'selected':''}>Small (10px)</option>
                    <option value="11" ${get('receipt_font_size','11')==='11' ? 'selected':''}>Medium (11px)</option>
                    <option value="12" ${get('receipt_font_size','11')==='12' ? 'selected':''}>Large (12px)</option>
                  </select>
                </div>
              </div>

              <div class="form-group" style="margin-top:12px;margin-bottom:0;">
                <label style="font-size:12px;">Separator Style</label>
                <select id="rc-separator" style="margin-top:4px;max-width:220px;">
                  <option value="dashed" ${get('receipt_separator','dashed')==='dashed'  ? 'selected':''}>- - - - - (dashed)</option>
                  <option value="solid"  ${get('receipt_separator','dashed')==='solid'   ? 'selected':''}>────── (solid)</option>
                  <option value="stars"  ${get('receipt_separator','dashed')==='stars'   ? 'selected':''}>* * * * * (stars)</option>
                  <option value="equals" ${get('receipt_separator','dashed')==='equals'  ? 'selected':''}>= = = = = (equals)</option>
                </select>
              </div>
            </div>

            <!-- Header section -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:16px;margin-bottom:16px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:12px;text-transform:uppercase;
                          letter-spacing:.04em;color:var(--text-muted);">Header</div>
              <div style="display:flex;flex-direction:column;gap:10px;">
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-logo" ${get('receipt_show_logo','true')==='true' ? 'checked':''} />
                  Show pharmacy logo
                </label>
                <div style="display:flex;align-items:center;gap:10px;margin:-4px 0 2px 26px;font-size:12px;color:var(--text-muted);">
                  ${logoData
                    ? `<img src="${logoData}" alt="" style="max-height:28px;max-width:110px;object-fit:contain;background:#fff;border:1px solid var(--border);border-radius:4px;padding:2px;" />`
                    : '<span>No logo uploaded yet.</span>'}
                  <a href="#" data-goto="pharmacy" data-goto-field="#btn-upload-logo">${logoData ? 'Change logo' : 'Upload a logo'} &rarr;</a>
                </div>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-header-msg" ${get('receipt_show_header_msg','true')==='true' ? 'checked':''} />
                  Show custom header message
                </label>
                <div class="form-group" style="margin:-4px 0 0 26px;">
                  <textarea id="rc-header-msg" rows="2" style="resize:vertical;width:100%;font-size:13px;"
                            placeholder="e.g. Free prescription delivery! Ask us about blister packs.">${esc(cfg.receipt_header_msg || '')}</textarea>
                  <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Printed below the address.</div>
                </div>
              </div>
              <div class="form-group" style="margin-top:12px;margin-bottom:0;">
                <label style="font-size:12px;">Receipt Title <span style="font-weight:400;color:var(--text-muted);">(blank = "RECEIPT")</span></label>
                <input type="text" id="rc-title" value="${get('receipt_title','')}"
                       placeholder="RECEIPT" maxlength="40" style="margin-top:4px;max-width:240px;" />
              </div>
            </div>

            <!-- Items & patient -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:16px;margin-bottom:16px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:12px;text-transform:uppercase;
                          letter-spacing:.04em;color:var(--text-muted);">Items & Patient</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-patient-name" ${get('receipt_show_patient_name','true')==='true' ? 'checked':''} />
                  Patient name
                </label>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-patient-phn" ${get('receipt_show_patient_phn','false')==='true' ? 'checked':''} />
                  Patient PHN / ID <small style="color:var(--text-muted);">(privacy)</small>
                </label>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-rx-number" ${get('receipt_show_rx_number','true')==='true' ? 'checked':''} />
                  Rx number on each line
                </label>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-din" ${get('receipt_show_din','false')==='true' ? 'checked':''} />
                  DIN number
                </label>
              </div>
            </div>

            <!-- Totals & footer -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:16px;margin-bottom:16px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:12px;text-transform:uppercase;
                          letter-spacing:.04em;color:var(--text-muted);">Totals & Footer</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-tax-detail" ${get('receipt_show_tax_detail','true')==='true' ? 'checked':''} />
                  GST / PST breakdown
                </label>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-staff" ${get('receipt_show_staff','true')==='true' ? 'checked':''} />
                  Staff name
                </label>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-txn-id" ${get('receipt_show_txn_id','true')==='true' ? 'checked':''} />
                  Transaction ID
                </label>
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px;">
                  <input type="checkbox" id="rc-show-footer-msg" ${get('receipt_show_footer_msg','true')==='true' ? 'checked':''} />
                  Show footer message
                </label>
                <div class="form-group" style="margin:-4px 0 0 26px;">
                  <textarea id="rc-footer-msg" rows="2" style="resize:vertical;width:100%;font-size:13px;"
                            placeholder="e.g. Thank you! Follow us @pharmacy or call (604) 555-0100">${esc(cfg.receipt_footer_msg || '')}</textarea>
                  <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Printed at the bottom of the receipt. Left blank, it prints “Thank you for choosing ${esc(cfg.pharmacy_name || 'your pharmacy')}!”</div>
                </div>
              </div>
            </div>

            <div class="form-group">
              <label for="rc-footer-image">Printed footer image</label>
              <input type="file" id="rc-footer-image" accept="image/png,image/jpeg,image/webp" />
              <button type="button" class="btn btn-outline btn-sm" id="rc-footer-image-remove">Remove image</button>
              <p style="font-size:12px;color:var(--text-muted);">Upload a QR code or image for Google Reviews or a survey. Use the footer message above for your caption.</p>
              <p id="rc-footer-image-status" role="status"></p>
            </div>

            <button class="btn btn-primary" id="btn-save-receipt">Save Receipt Settings</button>
            <div id="receipt-save-status" style="margin-top:8px;font-size:13px;"></div>
          </div>

          <!-- ── Right: live preview ── -->
          <div style="position:sticky;top:16px;">
            <div style="font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.05em;
                        color:var(--text-muted);margin-bottom:8px;">Live Preview</div>
            <div style="border:2px solid var(--border);border-radius:var(--radius);overflow:hidden;
                        background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.1);">
              <iframe id="receipt-preview-frame"
                      style="width:100%;height:480px;border:none;display:block;
                             transform-origin:top left;"
                      scrolling="auto"></iframe>
            </div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:6px;text-align:center;">
              Sample preview — real data will vary
            </div>
          </div>

        </div>
      </div>`;

    /* ── Save ─────────────────────────────────────────────────── */
    const saveBtn  = content.querySelector('#btn-save-receipt');
    const statusEl = content.querySelector('#receipt-save-status');

    const getChecked = id => content.querySelector(id).checked ? 'true' : 'false';
    const getVal     = id => content.querySelector(id).value;

    const saveSettings = async () => {
      // Single atomic write — Config.set called 15× concurrently would race
      // (each does load-modify-save), so only the last would persist.
      await Config.setMany({
        receipt_paper_width:       getVal('#rc-paper-width'),
        receipt_font:              getVal('#rc-font'),
        receipt_font_size:         getVal('#rc-font-size'),
        receipt_separator:         getVal('#rc-separator'),
        receipt_title:             getVal('#rc-title'),
        receipt_show_logo:         getChecked('#rc-show-logo'),
        receipt_show_header_msg:   getChecked('#rc-show-header-msg'),
        receipt_show_patient_name: getChecked('#rc-show-patient-name'),
        receipt_show_patient_phn:  getChecked('#rc-show-patient-phn'),
        receipt_show_rx_number:    getChecked('#rc-show-rx-number'),
        receipt_show_din:          getChecked('#rc-show-din'),
        receipt_show_tax_detail:   getChecked('#rc-show-tax-detail'),
        receipt_show_staff:        getChecked('#rc-show-staff'),
        receipt_show_txn_id:       getChecked('#rc-show-txn-id'),
        receipt_show_footer_msg:   getChecked('#rc-show-footer-msg'),
        receipt_header_msg:        content.querySelector('#rc-header-msg').value.trim(),
        receipt_footer_msg:        content.querySelector('#rc-footer-msg').value.trim(),
        receipt_footer_image:      footerImage,
      });
      statusEl.textContent = '✓ Saved';
      statusEl.style.color = 'var(--success)';
      setTimeout(() => { statusEl.textContent = ''; }, 2500);
    };

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      try {
        await saveSettings();
      } catch {
        statusEl.textContent = 'Could not save receipt settings.';
        statusEl.style.color = 'var(--danger)';
      } finally {
        saveBtn.disabled = false;
      }
    });

    /* ── Live preview ─────────────────────────────────────────── */
    const frame = content.querySelector('#receipt-preview-frame');

    const buildPreviewHtml = () => {
      const paperMm   = parseInt(getVal('#rc-paper-width')) || 80;
      const paperPx   = Math.round(paperMm * 3.78); // 96dpi approx
      const fontMap   = { courier: '"Courier New",Courier,monospace', arial: 'Arial,Helvetica,sans-serif', system: 'system-ui,sans-serif' };
      const fontFam   = fontMap[getVal('#rc-font')] || fontMap.courier;
      const fontSize  = parseInt(getVal('#rc-font-size')) || 11;
      const sepStyle  = getVal('#rc-separator');
      const sepMap    = { dashed:'border-top:1px dashed #000', solid:'border-top:1px solid #000', stars:'border-top:none', equals:'border-top:none' };
      const sepContent= { dashed:'', solid:'', stars:'* * * * * * * * * * * * * *', equals:'= = = = = = = = = = = = = =' };
      const sepCss    = sepMap[sepStyle] || sepMap.dashed;
      const sepTxt    = sepContent[sepStyle] || '';

      const title     = getVal('#rc-title').trim() || 'RECEIPT';
      const showLogo      = content.querySelector('#rc-show-logo').checked;
      const showHeaderMsg = content.querySelector('#rc-show-header-msg').checked;
      const showPatName   = content.querySelector('#rc-show-patient-name').checked;
      const showPatPhn    = content.querySelector('#rc-show-patient-phn').checked;
      const showRxNum     = content.querySelector('#rc-show-rx-number').checked;
      const showTax       = content.querySelector('#rc-show-tax-detail').checked;
      const showStaff     = content.querySelector('#rc-show-staff').checked;
      const showTxnId     = content.querySelector('#rc-show-txn-id').checked;
      const showFooter    = content.querySelector('#rc-show-footer-msg').checked;
      // The real messages, as typed — the preview used to show canned sample text.
      // Mirrors print.js: printed as-is (line breaks aren't kept), and a blank
      // footer prints "Thank you for choosing <pharmacy name>!".
      const headerTxt = esc(content.querySelector('#rc-header-msg').value.trim());
      const footerTxt = esc(content.querySelector('#rc-footer-msg').value.trim())
                     || `Thank you for choosing ${esc(cfg.pharmacy_name || 'YOUR PHARMACY NAME')}!`;

      const logo = localStorage.getItem('pharmacy_logo_data') || '';

      const sep = sepTxt
        ? `<div style="text-align:center;font-size:${fontSize-2}px;letter-spacing:2px;margin:5px 0;color:#555;">${sepTxt}</div>`
        : `<div style="margin:5px 0;border:none;${sepCss};"></div>`;

      return `<!DOCTYPE html><html><head><meta charset="UTF-8">
        <style>
          @page{size:${paperMm}mm auto;margin:0;}
          *{box-sizing:border-box;}
          html{width:${paperPx}px;}
          body{margin:0;padding:6px 8px;background:#fff;width:${paperPx}px;font-family:${fontFam};font-size:${fontSize}px;color:#000;}
          .rh{text-align:center;margin-bottom:6px;}
          .rpn{font-size:${fontSize+2}px;font-weight:bold;letter-spacing:1px;}
          .rhn{font-size:${fontSize-1}px;}
          .rtitle{text-align:center;font-size:${fontSize+1}px;font-weight:bold;letter-spacing:2px;margin:6px 0;}
          .ri{display:flex;justify-content:space-between;margin-bottom:3px;gap:4px;}
          .rin{flex:1;word-break:break-word;}
          .rip{white-space:nowrap;padding-left:4px;}
          .rrx{font-size:${fontSize-1}px;color:#555;margin:-2px 0 3px 6px;}
          .rt{margin-top:4px;}
          .rtl{display:flex;justify-content:space-between;margin-bottom:2px;}
          .rtl.grand{font-weight:bold;}
          .rf{text-align:center;margin-top:8px;font-size:${fontSize-1}px;line-height:1.5;}
          .dim{font-size:${fontSize-1}px;color:#555;}
        </style></head><body>
        <div>
          <div class="rh">
            ${showLogo && logo ? `<img src="${logo}" style="max-width:100%;max-height:36px;display:block;margin:0 auto 4px;" />` : ''}
            <div class="rpn">YOUR PHARMACY NAME</div>
            <div class="rhn">123 Main Street, City, Province</div>
            <div class="rhn">Tel: (555) 123-4567</div>
            <div class="rhn">GST#: 123456789 RT 0001</div>
            ${showHeaderMsg && headerTxt ? `<div class="rhn" style="margin-top:3px;font-style:italic;">${headerTxt}</div>` : ''}
          </div>
          ${sep}
          <div class="rtitle">${title}</div>
          ${sep}
          <div class="dim">
            ${showPatName ? '<div>Patient: <strong>John Smith</strong></div>' : ''}
            ${showPatPhn  ? '<div>PHN: 9876543210</div>' : ''}
            <div>Date: ${new Date().toLocaleString()}</div>
            ${showTxnId   ? '<div>Txn #1042</div>' : ''}
            ${showStaff   ? '<div>Staff: Sarah</div>' : ''}
          </div>
          ${sep}
          <div class="ri"><span class="rin">[Rx] Metformin 500mg [Qty:90]</span><span class="rip">$0.00</span></div>
          ${showRxNum ? '<div class="rrx">Rx# 60004-A</div>' : ''}
          <div class="ri"><span class="rin">Vitamin D 1000IU (x2)</span><span class="rip">$18.99</span></div>
          <div class="ri"><span class="rin">Saline Nasal Spray</span><span class="rip">$8.49</span></div>
          ${sep}
          <div class="rt">
            <div class="rtl"><span>Subtotal</span><span>$27.48</span></div>
            ${showTax ? '<div class="rtl"><span>GST (5%)</span><span>$1.37</span></div>' : ''}
            ${showTax ? '<div class="rtl"><span>PST (7%)</span><span>$1.92</span></div>' : ''}
            <div class="rtl grand"><span>TOTAL</span><span>$30.77</span></div>
            ${sep}
            <div class="rtl"><span>Paid (CASH)</span><span>$35.00</span></div>
            <div class="rtl"><span>Change</span><span>$4.23</span></div>
          </div>
          ${sep}
          <div class="rf">
            ${showFooter ? footerTxt : ''}
            ${footerImage ? `<img src="${footerImage}" alt="Receipt footer" style="display:block;margin:6px auto 0;max-width:36mm;max-height:40mm;" />` : ''}
          </div>
        </div>
      </body></html>`;
    };

    const updatePreview = () => {
      const html = buildPreviewHtml();
      const paperMm = parseInt(getVal('#rc-paper-width')) || 80;
      const paperPx = Math.round(paperMm * 3.78);
      // Scale the preview to fit the 260px-wide panel
      const scale = Math.min(1, 248 / paperPx);
      frame.style.transform = `scale(${scale})`;
      frame.style.transformOrigin = 'top left';
      frame.style.width  = (248 / scale) + 'px';
      frame.style.height = '480px';
      const doc = frame.contentDocument || frame.contentWindow.document;
      doc.open(); doc.write(html); doc.close();
      if (footerImage) {
        const footer = doc.querySelector('img[alt="Receipt footer"]');
        const fit = () => { frame.style.height = Math.max(480, doc.body?.scrollHeight || 0) + 'px'; };
        if (footer?.complete) fit();
        else footer?.addEventListener('load', fit, { once: true });
      }
    };

    // Debounce preview updates
    let _previewTimer = null;
    const schedulePreview = () => {
      clearTimeout(_previewTimer);
      _previewTimer = setTimeout(updatePreview, 200);
    };

    const footerPicker = content.querySelector('#rc-footer-image');
    const removeFooter = content.querySelector('#rc-footer-image-remove');
    const footerStatus = content.querySelector('#rc-footer-image-status');
    removeFooter.disabled = !footerImage;
    removeFooter.onclick = () => {
      footerImage = '';
      footerPicker.value = '';
      removeFooter.disabled = true;
      footerStatus.textContent = 'Image removed from preview. Save to apply.';
      schedulePreview();
    };
    footerPicker.onchange = async () => {
      const file = footerPicker.files[0];
      if (!file) return;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8000000) {
        footerStatus.textContent = 'Choose a PNG, JPEG, or WebP image under 8 MB.';
        footerPicker.value = '';
        return;
      }
      saveBtn.disabled = footerPicker.disabled = removeFooter.disabled = true;
      const url = URL.createObjectURL(file);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const scale = Math.min(1, 576 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/png');
        if (data.length > 1000000) throw new Error('Image is too large.');
        footerImage = data;
        footerStatus.textContent = 'Image added to preview. Save to apply.';
        schedulePreview();
      } catch {
        footerStatus.textContent = 'Could not load this image. Try a smaller PNG.';
      } finally {
        URL.revokeObjectURL(url);
        footerPicker.value = '';
        footerPicker.disabled = saveBtn.disabled = false;
        removeFooter.disabled = !footerImage;
      }
    };

    content.querySelectorAll('select, input[type=checkbox], input[type=text], textarea')
      .forEach(el => el.addEventListener('change', schedulePreview));
    content.querySelectorAll('input[type=text], textarea')
      .forEach(el => el.addEventListener('input', schedulePreview));

    // Initial preview
    updatePreview();
  }

  /* Screens (2.1.58). These two live in a plain JSON file in userData, not in
     the encrypted config: main.js has to read them BEFORE any window exists,
     and the config store belongs to the renderer. */
  async _renderScreens(content) {
    const api = window.electronAPI;
    if (!api?.getDisplayPrefs) {
      content.innerHTML = `<div class="settings-section"><h3>Screens</h3>
        <p class="text-muted">This page needs the desktop app.</p></div>`;
      return;
    }
    const prefs = await api.getDisplayPrefs();
    content.innerHTML = `
      <div class="settings-section">
        <h3>Screens</h3>
        <p class="text-muted" style="font-size:13px;margin-bottom:18px;">
          How this till opens. Both switches take effect straight away as well as next launch.
        </p>

        <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;margin-bottom:16px;">
          <input type="checkbox" id="sc-fullscreen" ${prefs.fullScreen ? 'checked' : ''} />
          <span>
            <strong>Open the POS full screen</strong>
            <span style="display:block;font-size:12px;color:var(--text-muted);margin-top:3px;">
              Press <strong>F11</strong> at any time to leave or return to full screen — useful on a till
              that also runs WinRx, where the taskbar is hidden while full screen is on.
            </span>
          </span>
        </label>

        <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;">
          <input type="checkbox" id="sc-second" ${prefs.customerOnSecondScreen ? 'checked' : ''} />
          <span>
            <strong>Open the customer display on a second screen</strong>
            <span style="display:block;font-size:12px;color:var(--text-muted);margin-top:3px;">
              Opens by itself, full screen, on the monitor facing the customer.
              ${prefs.hasSecondScreen
                ? '<span style="color:var(--success);">A second screen is connected.</span>'
                : '<span style="color:var(--text-muted);">No second screen is connected, so nothing opens by itself — ' +
                  'the 👁 button on the till still opens it in a window.</span>'}
            </span>
          </span>
        </label>

        <div style="margin-top:20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button class="btn btn-outline" id="sc-open">Open customer display now</button>
          <span id="sc-status" style="font-size:13px;"></span>
        </div>
      </div>`;

    const status = content.querySelector('#sc-status');
    const save = async () => {
      const saved = await api.setDisplayPrefs({
        fullScreen: content.querySelector('#sc-fullscreen').checked,
        customerOnSecondScreen: content.querySelector('#sc-second').checked,
      });
      status.style.color = 'var(--success)';
      status.textContent = `✓ Saved — full screen ${saved.fullScreen ? 'on' : 'off'}.`;
    };
    content.querySelector('#sc-fullscreen').addEventListener('change', save);
    content.querySelector('#sc-second').addEventListener('change', save);
    content.querySelector('#sc-open').addEventListener('click', async () => {
      await api.openCustomerDisplay();
      status.style.color = 'var(--text-muted)';
      status.textContent = prefs.hasSecondScreen
        ? 'Opened full screen on the second monitor.'
        : 'Opened in a window — connect a second monitor for full screen.';
    });
  }

  _renderDateTime(content) {
    // Gather system info from the browser
    const tz         = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const locale     = navigator.language;
    const now        = new Date();
    const fmtDate    = d => d.toLocaleDateString(locale, { weekday:'long', year:'numeric', month:'long', day:'numeric' });
    const fmtTime    = d => d.toLocaleTimeString(locale);
    const fmtOffset  = d => {
      const off = -d.getTimezoneOffset();
      const sign = off >= 0 ? '+' : '-';
      const h    = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
      const m    = String(Math.abs(off) % 60).padStart(2, '0');
      return `UTC${sign}${h}:${m}`;
    };

    content.innerHTML = `
      <div class="settings-section">
        <h3>Date &amp; Time</h3>
        <p class="text-muted" style="font-size:13px;margin-bottom:20px;">
          The POS reads time directly from your computer's system clock. All receipts,
          transactions, and reports use the time shown here.
        </p>

        <!-- Live clock card -->
        <div style="background:var(--surface2);border-radius:var(--radius);padding:20px 24px;
                    margin-bottom:20px;display:flex;align-items:center;gap:24px;flex-wrap:wrap;">
          <div style="flex:1;min-width:200px;">
            <div id="dt-clock" style="font-size:36px;font-weight:800;letter-spacing:-1px;font-variant-numeric:tabular-nums;">
              ${fmtTime(now)}
            </div>
            <div id="dt-date" style="font-size:14px;color:var(--text-muted);margin-top:4px;">
              ${fmtDate(now)}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
            <div style="display:flex;gap:10px;align-items:center;">
              <span style="color:var(--text-muted);width:80px;">Timezone</span>
              <strong id="dt-tz">${tz}</strong>
            </div>
            <div style="display:flex;gap:10px;align-items:center;">
              <span style="color:var(--text-muted);width:80px;">UTC Offset</span>
              <strong id="dt-offset">${fmtOffset(now)}</strong>
            </div>
            <div style="display:flex;gap:10px;align-items:center;">
              <span style="color:var(--text-muted);width:80px;">Locale</span>
              <strong>${locale}</strong>
            </div>
          </div>
        </div>

        <!-- Sync status -->
        <div class="alert alert-info" style="font-size:13px;margin-bottom:20px;">
          <strong>&#128274; Synced to system clock.</strong>
          The POS always uses your computer's current time and timezone automatically.
          To change the time or timezone, update it in your <strong>Mac System Settings → General → Date &amp; Time</strong>,
          then click <strong>Sync Now</strong> below to refresh.
        </div>

        <button class="btn btn-primary" id="btn-sync-time">&#8635; Sync Now</button>
        <div id="dt-sync-msg" style="margin-top:10px;font-size:13px;"></div>

        <hr style="margin:24px 0;" />

        <!-- How to change timezone on Mac -->
        <h4 style="margin-bottom:10px;font-size:14px;">How to change your timezone (Mac)</h4>
        <ol style="font-size:13px;color:var(--text-muted);line-height:2;padding-left:18px;margin:0;">
          <li>Open <strong>Apple menu  → System Settings</strong></li>
          <li>Go to <strong>General → Date &amp; Time</strong></li>
          <li>Turn off <em>"Set time zone automatically"</em> if you need to pick manually</li>
          <li>Select your city / timezone from the map or dropdown</li>
          <li>Come back here and click <strong>Sync Now</strong></li>
        </ol>

        <hr style="margin:24px 0;" />

        <!-- Format preview -->
        <h4 style="margin-bottom:12px;font-size:14px;">Format preview</h4>
        <table class="table" style="font-size:13px;max-width:480px;">
          <tbody>
            <tr><td style="color:var(--text-muted);">Receipt timestamp</td>
                <td><strong>${now.toLocaleString(locale)}</strong></td></tr>
            <tr><td style="color:var(--text-muted);">Date only</td>
                <td><strong>${now.toLocaleDateString(locale)}</strong></td></tr>
            <tr><td style="color:var(--text-muted);">Time only</td>
                <td><strong>${now.toLocaleTimeString(locale)}</strong></td></tr>
            <tr><td style="color:var(--text-muted);">Short (reports)</td>
                <td><strong>${now.toLocaleString(locale, { dateStyle:'short', timeStyle:'short' })}</strong></td></tr>
          </tbody>
        </table>
      </div>`;

    // Live clock tick
    const tick = () => {
      const d = new Date();
      const clockEl = content.querySelector('#dt-clock');
      const dateEl  = content.querySelector('#dt-date');
      const tzEl    = content.querySelector('#dt-tz');
      const offEl   = content.querySelector('#dt-offset');
      if (!clockEl) return; // tab was navigated away
      clockEl.textContent = fmtTime(d);
      dateEl.textContent  = fmtDate(d);
      tzEl.textContent    = Intl.DateTimeFormat().resolvedOptions().timeZone;
      offEl.textContent   = fmtOffset(d);
    };
    const tickInterval = setInterval(tick, 1000);
    // Stop ticking when a different tab is selected
    const observer = new MutationObserver(() => {
      if (!content.querySelector('#dt-clock')) clearInterval(tickInterval);
    });
    observer.observe(content, { childList: true });

    content.querySelector('#btn-sync-time').addEventListener('click', () => {
      const msg   = content.querySelector('#dt-sync-msg');
      const d     = new Date();
      const newTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      tick();
      msg.innerHTML = `<span style="color:var(--success);">&#10003; Synced —
        ${d.toLocaleString(navigator.language)} &nbsp;·&nbsp; ${newTz}</span>`;
      setTimeout(() => { if (msg) msg.textContent = ''; }, 5000);
      Audit.configChange(`Date/time sync confirmed — ${newTz}`);
    });
  }

  /* ── Card Terminal (Clover) — was the middle of "API Credentials" ── */
  /* ── Card Terminal (1.4.19) ───────────────────────────────────────────
     The page used to BE the Clover page. It now starts with "which terminal
     do you use?" and shows that terminal's settings underneath. The Clover
     settings themselves (_renderClover) are unchanged — they are simply
     rendered into the lower half when Clover is the terminal in use.      */
  async _renderCardTerminal(content) {
    const current = await Terminal.type();
    const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
                                    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');

    content.innerHTML = `
      <div class="settings-section">
        <h3>Card Terminal</h3>
        <div class="text-muted" style="font-size:13px;margin-bottom:10px;">
          Which terminal takes card payments at this till?
        </div>
        <div id="term-type" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          ${Terminal.all().map(t => `
            <label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;padding:10px 12px;
                          border:2px solid ${t.id === current ? 'var(--primary)' : 'var(--border)'};
                          border-radius:var(--radius);background:${t.id === current ? 'var(--surface2)' : 'transparent'};">
              <input type="radio" name="term-type" value="${t.id}" ${t.id === current ? 'checked' : ''} style="margin-top:3px;" />
              <span>
                <span style="font-weight:700;font-size:14px;">${esc(t.label)}</span>
                <span style="display:block;font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(t.blurb)}</span>
              </span>
            </label>`).join('')}
        </div>
        <div id="term-type-status" style="font-size:12px;margin-top:8px;color:var(--text-muted);"></div>
      </div>
      <div id="term-body"></div>`;

    const body = content.querySelector('#term-body');
    const renderBody = async (t) => {
      if (t === 'clover')       return this._renderClover(body);
      if (t === 'moneris')      return this._renderMoneris(body);
      if (t === 'standalone') {
        body.innerHTML = `
          <div class="settings-section">
            <h3>Standalone terminal</h3>
            <div class="alert alert-info" style="font-size:13px;">
              Nothing to connect. This works with <strong>any</strong> terminal — Moneris, Global Payments,
              Square, a bank terminal — because the POS does not talk to it.
            </div>
            <div style="font-size:13px;line-height:1.7;">
              <strong>At the till:</strong> choose Debit or Credit, tap <em>Add Payment</em>, key the amount into
              the terminal, let the customer pay, then confirm <em>Approved</em> in the POS. Card type, last 4
              digits and auth code are optional and print on the receipt when entered.<br>
              <strong>Refunds:</strong> the POS asks you to refund the card on the terminal and saves the refund
              record once you confirm it was done.<br>
              <strong>End of day:</strong> card totals in the POS reports are what staff confirmed — compare them
              with the terminal's own batch report.
            </div>
          </div>`;
        return;
      }
      body.innerHTML = `
        <div class="settings-section">
          <h3>No card terminal</h3>
          <div class="alert alert-info" style="font-size:13px;">
            Debit, Credit and Manual Card Entry are hidden at the till. Cash, Insurance and AR still work.
          </div>
        </div>`;
    };

    content.querySelectorAll('input[name="term-type"]').forEach(r => {
      r.addEventListener('change', async () => {
        if (!r.checked) return;
        await Config.set('terminal_type', r.value);
        // Re-render so the highlighted card and the lower half both follow.
        await this._renderCardTerminal(content);
        const st = content.querySelector('#term-type-status');
        if (st) {
          st.textContent = `✓ Saved — card payments now use: ${Terminal.info(r.value).label}.`;
          st.style.color = 'var(--success)';
        }
      });
    });

    await renderBody(current);
  }

  /* ── Moneris Core Semi-Integrated ─────────────────────────────────────
     Connection settings are documented by Moneris (terminal IP + Listening
     Port). The MESSAGE FORMAT is not published — it arrives with the
     pharmacy's Moneris integration package — so it is a set of boxes here
     rather than a guess in code, and the log shows every exchange.        */
  async _renderMoneris(content) {
    const cfg = await Config.getAll();
    const D   = MonerisAPI.DEFAULTS;
    const v   = (k) => {
      const x = cfg['moneris_' + k];
      const unset = x === undefined || x === null || (x === '' && k !== 'terminator');
      return String(unset ? D[k] : x)
        .replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
    };
    const host = String(cfg.moneris_host || '').replace(/"/g,'&quot;');

    content.innerHTML = `
      <div class="settings-section">
        <h3>Moneris Core — Semi-Integrated</h3>
        <div class="alert alert-warning" style="font-size:13px;">
          <strong>Beta — needs your Moneris integration details.</strong>
          The connection below is standard, but Moneris does not publish the message format the terminal
          expects; it comes with your integration package from Moneris. Fill in <em>Message format</em> from
          that document, run a small test sale, and check the terminal log — it shows exactly what the
          terminal replied. Until that is confirmed, <strong>Standalone terminal</strong> (above) takes card
          payments on the same device with no setup.
        </div>

        <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;line-height:1.6;">
          On the terminal: switch on integration (Semi-Integrated), choose Ethernet / Wi-Fi / USB, note the
          <strong>Listening Port</strong>, and give the terminal a <strong>static IP address</strong>.
          The POS computer must be on the same network.
        </div>

        <div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>Terminal IP address</label>
            <input type="text" id="mn-host" value="${host}" placeholder="e.g. 192.168.0.60" style="font-family:monospace;" />
          </div>
          <div class="form-group">
            <label>Listening Port</label>
            <input type="text" id="mn-port" value="${v('port')}" placeholder="from the terminal" style="font-family:monospace;" />
          </div>
          <div class="form-group">
            <label>ECR / till ID</label>
            <input type="text" id="mn-ecr" value="${v('ecr')}" style="font-family:monospace;" />
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="btn-mn-save">💾 Save Moneris settings</button>
          <button class="btn btn-outline btn-sm" id="btn-mn-test">Test connection</button>
          <span id="mn-status" style="font-size:13px;"></span>
        </div>
        <div class="text-muted" style="font-size:11px;margin-bottom:16px;">
          Test connection only checks that the terminal answers at that address — it takes no payment.
        </div>

        <details id="mn-format" style="margin-bottom:16px;">
          <summary style="cursor:pointer;font-weight:700;font-size:14px;">Message format (from your Moneris integration document)</summary>
          <div style="margin-top:12px;">
            <div class="text-muted" style="font-size:12px;margin-bottom:10px;">
              Placeholders: <code>{ecr}</code> till ID · <code>{amount}</code> · <code>{ref}</code> the POS's reference
              (for a refund, the original payment's reference when known).
              Use <code>\\n</code> <code>\\r</code> <code>\\x02</code> <code>\\x03</code> for control characters.
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div class="form-group">
                <label>Purchase request</label>
                <input type="text" id="mn-tmpl-sale" value="${v('tmpl_sale')}" style="font-family:monospace;" />
              </div>
              <div class="form-group">
                <label>Refund request</label>
                <input type="text" id="mn-tmpl-refund" value="${v('tmpl_refund')}" style="font-family:monospace;" />
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;">
              <div class="form-group">
                <label>Request ends with</label>
                <input type="text" id="mn-terminator" value="${v('terminator')}" style="font-family:monospace;" />
              </div>
              <div class="form-group">
                <label>Amount as</label>
                <select id="mn-amount-format">
                  <option value="dollars" ${v('amount_format') === 'dollars' ? 'selected' : ''}>13.50 (dollars)</option>
                  <option value="cents"   ${v('amount_format') === 'cents'   ? 'selected' : ''}>1350 (cents)</option>
                </select>
              </div>
              <div class="form-group">
                <label>Wait for reply (s)</label>
                <input type="number" id="mn-timeout" min="10" max="300" value="${v('timeout_s')}" />
              </div>
              <div class="form-group">
                <label>Ignore replies up to (bytes)</label>
                <input type="number" id="mn-ack" min="0" max="16" value="${v('ack_max_len')}" />
              </div>
            </div>
            <div class="text-muted" style="font-size:11px;margin:-4px 0 12px;">
              Terminals usually acknowledge at once with a single byte and send the real result after the card
              is run. Replies no longer than "Ignore replies up to" are treated as that acknowledgement.
            </div>

            <div style="font-weight:600;font-size:13px;margin-bottom:6px;">Reading the reply</div>
            <div class="text-muted" style="font-size:12px;margin-bottom:8px;">
              A JSON reply is read automatically. Otherwise the reply is split on the separator and the
              positions below (counting from 0) say where each value is.
            </div>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;">
              <div class="form-group"><label>Separator</label>
                <input type="text" id="mn-resp-sep" value="${v('resp_sep')}" style="font-family:monospace;" /></div>
              <div class="form-group"><label>Result position</label>
                <input type="number" id="mn-resp-approved-idx" min="0" value="${v('resp_approved_idx')}" /></div>
              <div class="form-group"><label>…equals when approved</label>
                <input type="text" id="mn-resp-approved-value" value="${v('resp_approved_value')}" style="font-family:monospace;" /></div>
              <div class="form-group"><label>Auth code position</label>
                <input type="number" id="mn-resp-auth-idx" min="0" value="${v('resp_auth_idx')}" /></div>
              <div class="form-group"><label>Reference position</label>
                <input type="number" id="mn-resp-ref-idx" min="0" value="${v('resp_ref_idx')}" /></div>
              <div class="form-group"><label>Card number position</label>
                <input type="number" id="mn-resp-last4-idx" min="0" value="${v('resp_last4_idx')}" /></div>
              <div class="form-group"><label>Card type position</label>
                <input type="number" id="mn-resp-card-idx" min="0" value="${v('resp_card_idx')}" /></div>
            </div>
            <div class="text-muted" style="font-size:11px;">
              Only the last 4 digits of a card number are ever kept, whatever the terminal sends.
            </div>

            <div style="margin-top:12px;padding:10px 12px;background:var(--surface2);border-radius:var(--radius);">
              <div style="font-size:12px;font-weight:600;margin-bottom:4px;">What the POS will send for a $13.50 purchase</div>
              <code id="mn-preview" style="font-size:12px;word-break:break-all;"></code>
            </div>
          </div>
        </details>

        <div class="settings-section" style="margin-top:6px;">
          <h4 style="font-size:14px;margin-bottom:6px;">Terminal log</h4>
          <div class="text-muted" style="font-size:12px;margin-bottom:8px;">
            Every message sent to the terminal and every reply, with card numbers removed. This is where
            you see the real reply format after a test sale.
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <code id="mn-log-path" style="font-size:12px;word-break:break-all;">Checking…</code>
            <button class="btn btn-outline btn-sm" id="btn-mn-open-log" style="display:none;">&#128193; Open folder</button>
          </div>
        </div>
      </div>`;

    const $ = sel => content.querySelector(sel);
    const status = (msg, color) => { const el = $('#mn-status'); el.textContent = msg; el.style.color = color; };

    const collect = () => ({
      moneris_host:          $('#mn-host').value.trim(),
      moneris_port:          $('#mn-port').value.trim(),
      moneris_ecr:           $('#mn-ecr').value.trim(),
      moneris_tmpl_sale:     $('#mn-tmpl-sale').value,
      moneris_tmpl_refund:   $('#mn-tmpl-refund').value,
      moneris_terminator:    $('#mn-terminator').value,
      moneris_amount_format: $('#mn-amount-format').value,
      moneris_timeout_s:     $('#mn-timeout').value.trim(),
      moneris_ack_max_len:   $('#mn-ack').value.trim(),
      moneris_resp_sep:            $('#mn-resp-sep').value,
      moneris_resp_approved_idx:   $('#mn-resp-approved-idx').value.trim(),
      moneris_resp_approved_value: $('#mn-resp-approved-value').value.trim(),
      moneris_resp_auth_idx:       $('#mn-resp-auth-idx').value.trim(),
      moneris_resp_ref_idx:        $('#mn-resp-ref-idx').value.trim(),
      moneris_resp_last4_idx:      $('#mn-resp-last4-idx').value.trim(),
      moneris_resp_card_idx:       $('#mn-resp-card-idx').value.trim(),
    });

    /* Shows the exact bytes for a sample sale, control characters visible, so a
       typo in the template is seen here rather than on a declined card. */
    const updatePreview = () => {
      const c = collect();
      const sample = MonerisAPI.buildRequest(c.moneris_tmpl_sale, {
        ecr: c.moneris_ecr || D.ecr,
        amount: MonerisAPI._amount(1350, c.moneris_amount_format),
        ref: 'abc123',
      }) + MonerisAPI._unescape(c.moneris_terminator);
      $('#mn-preview').textContent = sample.replace(/[\x00-\x1f\x7f]/g,
        ch => '\\x' + ch.charCodeAt(0).toString(16).padStart(2, '0'));
    };
    content.querySelectorAll('#mn-format input, #mn-format select, #mn-ecr')
      .forEach(el => el.addEventListener('input', updatePreview));
    updatePreview();

    const validate = (c) => {
      if (!c.moneris_host) return 'Enter the terminal IP address.';
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(c.moneris_host)) return 'The terminal address must be an IP address such as 192.168.0.60.';
      const port = parseInt(c.moneris_port, 10);
      if (!(port > 0 && port < 65536)) return 'Enter the Listening Port shown on the terminal (1–65535).';
      if (!/\{amount\}/.test(c.moneris_tmpl_sale))   return 'The purchase request must contain {amount}.';
      if (!/\{amount\}/.test(c.moneris_tmpl_refund)) return 'The refund request must contain {amount}.';
      return null;
    };

    // One setMany — many concurrent Config.set calls race (CLAUDE.md gotcha 4).
    const save = async () => {
      const c = collect();
      const problem = validate(c);
      if (problem) { status('⚠ ' + problem, 'var(--danger)'); return false; }
      await Config.setMany(c);
      status('✓ Saved.', 'var(--success)');
      return true;
    };

    $('#btn-mn-save').addEventListener('click', save);
    $('#btn-mn-test').addEventListener('click', async () => {
      if (!(await save())) return;
      status('Connecting…', 'var(--text-muted)');
      try {
        const res = await MonerisAPI.ping();
        status((res.ok ? '✓ ' : '✗ ') + res.message, res.ok ? 'var(--success)' : 'var(--danger)');
      } catch (e) {
        status('✗ ' + e.message, 'var(--danger)');
      }
    });

    (async () => {
      const el  = $('#mn-log-path');
      const btn = $('#btn-mn-open-log');
      if (!window.electronAPI?.getTerminalLogPath) {
        el.textContent = 'Only available in the desktop app.';
        return;
      }
      try {
        const info = await window.electronAPI.getTerminalLogPath();
        el.textContent = info?.path || 'Not available.';
        if (info?.dir && btn) {
          btn.style.display = '';
          btn.addEventListener('click', () => window.electronAPI.openFolder(info.dir));
        }
        if (info && info.exists === false) el.textContent += '  (no entries yet — written on the first connection)';
      } catch (e) {
        el.textContent = 'Could not read the log path: ' + e.message;
      }
    })();
  }

  async _renderClover(content) {
    const cfg = await Config.getAll();
    content.innerHTML = `
      <div class="settings-section">
        <h3>Clover Card Terminal</h3>
        <div class="alert alert-info" style="font-size:13px;">
          Enter your Clover device details below and click <strong>Save Clover Device</strong>.
          The payment bridge starts automatically inside the app — no separate service to run.
          Then use <strong>Pair with Device</strong>.
        </div>

        <div class="form-row" style="display:grid;grid-template-columns:2fr 1fr;gap:12px;">
          <div class="form-group">
            <label>Clover Device IP <span style="font-weight:400;color:var(--text-muted);">(from Network Pay Display screen)</span></label>
            <input type="text" id="cl-device-ip" value="${cfg.clover_device_ip||''}"
                   placeholder="e.g. 192.168.0.155" style="font-family:monospace;" />
          </div>
          <div class="form-group">
            <label>Device Port</label>
            <input type="text" id="cl-device-port" value="${cfg.clover_device_port||'12345'}"
                   placeholder="12345" style="font-family:monospace;" />
          </div>
        </div>
        <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>POS Station Name</label>
            <input type="text" id="cl-pos-id" value="${cfg.clover_pos_id||'PharmacyPOS'}"
                   placeholder="PharmacyPOS" />
          </div>
          <div class="form-group">
            <label>Service Port <span style="font-weight:400;color:var(--text-muted);">(default 3001)</span></label>
            <input type="text" id="cl-service-port" value="${cfg.clover_service_port||'3001'}"
                   placeholder="3001" style="font-family:monospace;" />
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">
          <button class="btn btn-primary btn-sm" id="btn-save-clover-device">💾 Save Clover Device</button>
          <span id="clover-device-status" style="font-size:13px;"></span>
        </div>

        <div class="form-group">
          <label>Local Pay Service URL <span style="font-weight:400;color:var(--text-muted);">(auto-set from Service Port)</span></label>
          <div style="display:flex;gap:8px;align-items:flex-start;">
            <input type="text" id="cl-local-url" value="${cfg.clover_local_url||'http://localhost:3001'}"
                   placeholder="http://localhost:3001" style="flex:1;" />
            <button class="btn btn-outline btn-sm" id="btn-ping-clover" style="white-space:nowrap;">Test</button>
          </div>
          <div id="clover-ping-result" style="margin-top:6px;font-size:13px;"></div>
        </div>
        <div class="form-group">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" id="btn-clover-reconnect">&#8635; Reconnect</button>
            <button class="btn btn-primary btn-sm" id="btn-clover-pair">&#128279; Pair with Device</button>
            <span id="clover-pair-status" style="font-size:13px;"></span>
          </div>
          <div class="text-muted mt-2" style="font-size:12px;">
            The POS reconnects by itself whenever the Clover comes back. If it does not, press
            <strong>Reconnect</strong> first — it keeps the pairing. <strong>Pair</strong> is only for a
            new device, or when the Clover asks for a code.<br>
            On the Clover device: open <strong>Network Pay Display</strong> → press <strong>Start</strong>,
            then click Pair here. Enter the manager password on the device — a 4-digit code will appear.
          </div>
        </div>

        <div class="settings-section" style="margin-top:18px;">
          <h4 style="font-size:14px;margin-bottom:6px;">Card terminal log</h4>
          <div class="text-muted" style="font-size:12px;margin-bottom:8px;">
            Everything the payment bridge reports — including what the terminal sends back
            for each card payment. Useful when a card problem needs diagnosing.
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <code id="cl-log-path" style="font-size:12px;word-break:break-all;">Checking…</code>
            <button class="btn btn-outline btn-sm" id="btn-open-clover-log" style="display:none;">&#128193; Open folder</button>
          </div>
        </div>
      </div>`;

    /* Card terminal log path (desktop only) */
    (async () => {
      const el  = content.querySelector('#cl-log-path');
      const btn = content.querySelector('#btn-open-clover-log');
      if (!el) return;
      if (!window.electronAPI?.getCloverLogPath) {
        el.textContent = 'Only available in the desktop app.';
        return;
      }
      try {
        const info = await window.electronAPI.getCloverLogPath();
        el.textContent = info?.path || 'Not available.';
        if (info?.dir && btn) {
          btn.style.display = '';
          btn.addEventListener('click', () => window.electronAPI.openFolder(info.dir));
        }
        if (info && info.exists === false) {
          el.textContent += '  (no entries yet — it is written when the bridge runs)';
        }
      } catch (e) {
        el.textContent = 'Could not read the log path: ' + e.message;
      }
    })();

    /* Save Clover device config → writes .env + restarts the in-app bridge */
    content.querySelector('#btn-save-clover-device')?.addEventListener('click', async () => {
      const statusEl = content.querySelector('#clover-device-status');
      const ip       = content.querySelector('#cl-device-ip').value.trim();
      const dport    = content.querySelector('#cl-device-port').value.trim() || '12345';
      const posId    = content.querySelector('#cl-pos-id').value.trim() || 'PharmacyPOS';
      const sport    = content.querySelector('#cl-service-port').value.trim() || '3001';

      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
        statusEl.textContent = 'Enter a valid device IP (e.g. 192.168.0.155).';
        statusEl.style.color = 'var(--danger)';
        return;
      }

      // Save to app config + keep the service URL in sync
      const svcUrl = `http://localhost:${sport}`;
      await Config.setMany({
        clover_device_ip:   ip,
        clover_device_port: dport,
        clover_pos_id:      posId,
        clover_service_port: sport,
        clover_local_url:   svcUrl,
      });
      content.querySelector('#cl-local-url').value = svcUrl;

      // Write .env + restart the bridge (desktop only)
      if (window.electronAPI?.saveCloverEnv) {
        statusEl.textContent = 'Saving & restarting payment bridge…';
        statusEl.style.color = 'var(--text-muted)';
        try {
          const res = await window.electronAPI.saveCloverEnv({
            CLOVER_DEVICE_IP: ip, CLOVER_DEVICE_PORT: dport,
            CLOVER_POS_ID: posId, PORT: sport,
          });
          if (res?.ok) {
            statusEl.textContent = '✓ Saved. Bridge restarting — wait ~5 s, then Pair with Device.';
            statusEl.style.color = 'var(--success)';
          } else {
            statusEl.textContent = '⚠ Saved config, but bridge restart failed: ' + (res?.error || 'unknown');
            statusEl.style.color = 'var(--warning)';
          }
        } catch(e) {
          statusEl.textContent = '⚠ Saved config, but: ' + e.message;
          statusEl.style.color = 'var(--warning)';
        }
      } else {
        statusEl.textContent = '✓ Saved (browser mode — start the bridge manually).';
        statusEl.style.color = 'var(--success)';
      }
    });

    /* The old page saved this URL with a shared "Save Settings" button at
       the bottom; there's no such button here, so save it as it changes. */
    content.querySelector('#cl-local-url').addEventListener('change', async (e) => {
      await Config.set('clover_local_url', e.target.value.trim());
    });

    content.querySelector('#btn-ping-clover').addEventListener('click', async () => {
      const resultEl = content.querySelector('#clover-ping-result');
      const url = content.querySelector('#cl-local-url').value.trim();
      if (!url) { resultEl.textContent = 'Enter a service URL first.'; resultEl.style.color = 'var(--danger)'; return; }
      resultEl.textContent = 'Testing…';
      resultEl.style.color = 'var(--text-muted)';
      try {
        await Config.set('clover_local_url', url);
        const data = await CloverAPI.ping();
        resultEl.textContent = data.ok ? `✓ Paired and ready (${data.status})` : `⚠ Not connected — ${data.message || data.status}`;
        resultEl.style.color = data.ok ? 'var(--success)' : 'var(--warning)';
      } catch(e) {
        resultEl.textContent = `✗ Cannot reach service: ${e.message}`;
        resultEl.style.color = 'var(--danger)';
      }
    });

    content.querySelector('#btn-clover-reconnect').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const out = content.querySelector('#clover-pair-status');
      btn.disabled    = true;
      out.textContent = 'Reconnecting…';
      out.style.color = 'var(--text-muted)';
      try {
        await CloverAPI.connect({ force: true });
        out.textContent = '✓ Connected';
        out.style.color = 'var(--success)';
      } catch (err) {
        out.textContent = '⚠ ' + err.message;
        out.style.color = 'var(--danger)';
      } finally { btn.disabled = false; }
    });

    content.querySelector('#btn-clover-pair').addEventListener('click', async () => {
      const svcUrl = content.querySelector('#cl-local-url').value.trim() || 'http://localhost:3001';
      await Config.set('clover_local_url', svcUrl);
      this._showCloverPairModal(svcUrl);
    });
  }

  /* ── McKesson Login — was the top of "API Credentials" ── */
  async _renderMcKesson(content) {
    const cfg = await Config.getAll();
    content.innerHTML = `
      <div class="settings-section">
        <h3>McKesson PharmaClik</h3>
        <div class="alert alert-info">Credentials are encrypted with AES-256 and stored locally.</div>
        <div class="form-group">
          <label>Username</label>
          <input type="text" id="mk-user" value="${cfg.mckesson_username||''}" autocomplete="off" />
        </div>
        <div class="form-group">
          <label>Password</label>
          <input type="password" id="mk-pass" value="${cfg.mckesson_password||''}" />
        </div>
        <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>Account # <span style="font-weight:400;color:var(--text-muted);">(for orders)</span></label>
            <input type="text" id="mk-account" value="${cfg.mckesson_account||''}"
                   placeholder="e.g. 123456" autocomplete="off" />
            <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
              WinRx → Supplier → <strong>Acct#</strong>
            </div>
          </div>
          <div class="form-group">
            <label>Customer # <span style="font-weight:400;color:var(--text-muted);">(for invoices &amp; catalog)</span></label>
            <input type="text" id="mk-customer" value="${cfg.mckesson_customer||''}"
                   placeholder="e.g. 1234567" autocomplete="off" />
            <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
              WinRx → Supplier → <strong>Customer#</strong>
            </div>
          </div>
        </div>
        <button class="btn btn-primary" id="btn-save-mckesson">Save McKesson Login</button>
        <div id="mk-save-status" style="margin-top:8px;font-size:13px;"></div>
      </div>`;

    content.querySelector('#btn-save-mckesson').addEventListener('click', async () => {
      await Config.setMany({
        mckesson_username: content.querySelector('#mk-user').value.trim(),
        mckesson_password: content.querySelector('#mk-pass').value,
        mckesson_account:  content.querySelector('#mk-account').value.trim(),
        mckesson_customer: content.querySelector('#mk-customer').value.trim(),
      });
      Audit.configChange('McKesson login updated');
      const status = content.querySelector('#mk-save-status');
      status.textContent = 'Saved.';
      status.style.color = 'var(--success)';
      setTimeout(() => { status.textContent = ''; }, 3000);
    });
  }

  _showCloverPairModal(svcUrl) {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal" style="max-width:420px;">
        <div class="modal-header">
          <h3>Pair with Clover Device</h3>
          <button class="modal-close">&times;</button>
        </div>
        <div class="modal-body">
          <div id="pair-step-start">
            <ol style="padding-left:18px;font-size:13px;line-height:1.8;">
              <li>On the Clover device, open <strong>Network Pay Display</strong></li>
              <li>Tap <strong>Start</strong> (if not already started)</li>
              <li>Tap <strong>Initiate Pairing</strong> on the device</li>
              <li>Enter the <strong>manager password</strong> on the Clover when prompted</li>
              <li>Click <strong>Start Pairing</strong> below — a code will appear here</li>
            </ol>
            <div id="pair-start-err" class="alert alert-danger" style="display:none;margin-top:8px;"></div>
          </div>
          <div id="pair-step-code" style="display:none;">
            <p style="font-size:13px;color:var(--text-muted);margin-bottom:8px;">
              Enter this code on the <strong>Clover device screen</strong>:
            </p>
            <div style="text-align:center;margin:16px 0;">
              <div id="pair-code-display"
                   style="display:inline-block;font-size:48px;font-weight:800;letter-spacing:12px;
                          color:var(--primary);background:rgba(13,110,253,.08);
                          border:2px solid var(--primary);border-radius:12px;
                          padding:12px 28px;min-width:160px;">
                —
              </div>
              <div style="font-size:12px;color:var(--text-muted);margin-top:8px;" id="pair-code-hint">
                Waiting for code from device…
              </div>
            </div>
            <div id="pair-code-err" class="alert alert-danger" style="display:none;margin-top:8px;"></div>
          </div>
          <div id="pair-step-done" style="display:none;text-align:center;padding:20px 0;">
            <div style="font-size:36px;">✓</div>
            <div style="font-size:15px;font-weight:600;color:var(--success);margin-top:8px;">Paired successfully!</div>
            <div style="font-size:13px;color:var(--text-muted);margin-top:4px;">Clover is ready to take payments.</div>
          </div>
        </div>
        <div class="modal-footer" id="pair-footer">
          <button class="btn btn-outline" id="pair-cancel">Cancel</button>
          <button class="btn btn-primary" id="pair-action">Start Pairing</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    let step        = 'start';
    let pollTimer   = null;

    const close = () => { clearInterval(pollTimer); modal.remove(); };
    const stepStart       = modal.querySelector('#pair-step-start');
    const stepCode        = modal.querySelector('#pair-step-code');
    const stepDone        = modal.querySelector('#pair-step-done');
    const startErr        = modal.querySelector('#pair-start-err');
    const codeErr         = modal.querySelector('#pair-code-err');
    const codeDisplay     = modal.querySelector('#pair-code-display');
    const codeHint        = modal.querySelector('#pair-code-hint');
    const actionBtn       = modal.querySelector('#pair-action');
    const footer          = modal.querySelector('#pair-footer');

    modal.querySelector('.modal-close').addEventListener('click', close);
    modal.querySelector('#pair-cancel').addEventListener('click', close);

    const showDone = () => {
      clearInterval(pollTimer);
      step = 'done';
      stepCode.style.display  = 'none';
      stepStart.style.display = 'none';
      stepDone.style.display  = '';
      footer.innerHTML = '<button class="btn btn-primary" id="pair-close-done">Done</button>';
      modal.querySelector('#pair-close-done').addEventListener('click', close);
    };

    // Poll /clover/pair/status while showing code — detect when device confirms pairing
    const startPolling = () => {
      clearInterval(pollTimer);
      pollTimer = setInterval(async () => {
        try {
          const r = await fetch(`${svcUrl}/clover/pair/status`);
          const d = await r.json();
          if (d.paired) { showDone(); return; }
          if (d.pairingCode && codeDisplay.textContent !== d.pairingCode) {
            codeDisplay.textContent = d.pairingCode;
            codeHint.textContent    = 'Type this code on the Clover device screen';
          } else if (!d.pairingCode) {
            codeHint.textContent    = d.message || 'Waiting for code from device…';
          }
        } catch(_) {}
      }, 2000);
    };

    actionBtn.addEventListener('click', async () => {
      if (step !== 'start') return;
      actionBtn.disabled    = true;
      actionBtn.textContent = 'Connecting…';
      startErr.style.display = 'none';
      try {
        const r = await fetch(`${svcUrl}/clover/pair/start`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
        });
        const d = await r.json();
        if (d.status === 'paired') { showDone(); return; }

        // Move to code-display step
        step = 'code';
        stepStart.style.display = 'none';
        stepCode.style.display  = '';
        actionBtn.disabled      = true;
        actionBtn.textContent   = 'Waiting for device…';

        // If code already in response, show it immediately
        if (d.pairingCode) {
          codeDisplay.textContent = d.pairingCode;
          codeHint.textContent    = 'Type this code on the Clover device screen';
        }
        startPolling();

      } catch(e) {
        startErr.style.display = 'block';
        startErr.textContent   = 'Cannot reach the Clover payment bridge. Enter the device IP above and click "Save Clover Device" first (that starts the bridge). If it still fails, the app may need a rebuild.';
        actionBtn.disabled     = false;
        actionBtn.textContent  = 'Start Pairing';
      }
    });
  }

  /* ════════════════════════════════════════════════════════════
     Shelf Tags — printable price stickers / shelf labels
     ════════════════════════════════════════════════════════════ */
  /* ════════════════════════════════════════════════════════════
     Staff Name Tags / Badges — pharmacy name + employee + designation
     Two presets: name-badge label (2⅓×3⅜) and credit-card (3.375×2.125)
     ════════════════════════════════════════════════════════════ */
  async _renderNameTags(content) {
    const cfg   = await Config.getAll();
    const phName = cfg.pharmacy_name || 'Your Pharmacy';
    const logo   = localStorage.getItem('pharmacy_logo_data') || '';
    const staff  = DB.getAllStaff().filter(s => s.active);

    // Badge presets (mm)
    const PRESETS = {
      namebadge:  { name: 'Name-badge label (2⅓" × 3⅜")', w: 85.7, h: 59.3 },
      creditcard: { name: 'Credit-card (3.375" × 2.125")', w: 85.7, h: 54.0 },
    };

    content.innerHTML = `
      <div class="settings-section">
        <h3>Staff Name Tags</h3>
        <p style="color:var(--text-muted);font-size:13px;margin-bottom:16px;">
          Print staff badges with the pharmacy name, employee name, and designation.
          Set each person's designation/title in <strong>Staff Management</strong>.
        </p>

        <div style="display:grid;grid-template-columns:1fr 300px;gap:24px;align-items:start;">
          <div>
            <div style="background:var(--surface2);border-radius:var(--radius);padding:14px;margin-bottom:14px;">
              <div style="font-weight:700;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;">Badge Size</div>
              <select id="nt-preset" style="width:100%;">
                ${Object.entries(PRESETS).map(([k,v]) => `<option value="${k}">${v.name}</option>`).join('')}
              </select>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
                <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" id="nt-logo" ${logo?'checked':''} ${logo?'':'disabled'}/> Show logo
                </label>
                <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" id="nt-license" checked/> Show license # (if any)
                </label>
              </div>
            </div>

            <div style="background:var(--surface2);border-radius:var(--radius);padding:14px;margin-bottom:14px;">
              <div style="font-weight:700;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;">Staff</div>
              ${staff.length ? staff.map(s => `
                <label style="display:flex;align-items:center;gap:10px;padding:6px 0;cursor:pointer;font-size:13px;border-bottom:1px solid var(--border);">
                  <input type="checkbox" class="nt-staff" data-id="${s.staff_id}" />
                  <span style="flex:1;">${s.name}
                    <span style="color:var(--text-muted);font-size:11px;">— ${s.designation || Auth.roleLabel(s.role)}${s.license_number?` · Lic# ${s.license_number}`:''}</span>
                  </span>
                </label>`).join('')
                : '<div style="color:var(--text-muted);font-size:13px;">No staff found.</div>'}
              <div style="font-size:11px;color:var(--text-muted);margin-top:8px;">
                Tip: set the <strong>Designation / Title</strong> for each person in Staff Management.
              </div>
            </div>

            <div style="display:flex;gap:8px;">
              <button class="btn btn-primary" id="nt-print">🖨 Print Selected</button>
              <span id="nt-count" style="align-self:center;font-size:13px;color:var(--text-muted);"></span>
            </div>
          </div>

          <div style="position:sticky;top:16px;">
            <div style="font-weight:600;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Preview</div>
            <div id="nt-preview" style="border:2px solid var(--border);border-radius:var(--radius);
                 background:#fff;padding:10px;display:flex;align-items:center;justify-content:center;min-height:120px;"></div>
          </div>
        </div>
      </div>`;

    const esc = s => String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

    // Build one badge's inner HTML
    const brand = window.BRAND_KIT || { primary:'#1e4031' };
    const badgeHtml = (s, fields, p) => {
      const desig = s.designation || Auth.roleLabel(s.role);
      const showLic = fields.license && s.license_number;
      const nameSize = p.h < 56 ? '17px' : '20px';
      return `
        <div style="height:100%;box-sizing:border-box;display:flex;flex-direction:column;
                    border:2px solid ${brand.primary};border-radius:6px;overflow:hidden;">
          <div style="background:${brand.primary};color:#fff;padding:5px 8px;display:flex;align-items:center;
                      justify-content:center;gap:6px;">
            ${fields.logo && logo ? `<img src="${logo}" style="max-height:16px;max-width:36px;">` : ''}
            <span style="font-size:11px;font-weight:700;letter-spacing:.5px;">${esc(phName).toUpperCase()}</span>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;
                      text-align:center;padding:6px 10px;">
            <div style="font-size:${nameSize};font-weight:800;line-height:1.1;color:#111;">${esc(s.name)}</div>
            <div style="font-size:13px;color:${brand.primary};margin-top:2px;font-weight:600;">${esc(desig)}</div>
            ${showLic ? `<div style="font-size:10px;color:#666;margin-top:1px;">Lic# ${esc(s.license_number)}</div>` : ''}
          </div>
        </div>`;
    };

    const getFields = () => ({
      logo:    content.querySelector('#nt-logo').checked,
      license: content.querySelector('#nt-license').checked,
    });

    const refreshPreview = () => {
      const p = PRESETS[content.querySelector('#nt-preset').value];
      const sample = staff[0] || { name:'Jane Smith', designation:'Pharmacist', role:'MANAGER', license_number:'12345' };
      const scale = 3.0;
      content.querySelector('#nt-preview').innerHTML =
        `<div style="width:${p.w*scale}px;height:${p.h*scale}px;">${badgeHtml(sample, getFields(), p)}</div>`;
    };

    const updateCount = () => {
      const n = content.querySelectorAll('.nt-staff:checked').length;
      content.querySelector('#nt-count').textContent = n ? `${n} selected` : '';
    };

    content.querySelectorAll('input').forEach(el => el.addEventListener('change', () => { refreshPreview(); updateCount(); }));
    content.querySelector('#nt-preset').addEventListener('change', refreshPreview);

    content.querySelector('#nt-print').addEventListener('click', () => {
      const ids = [...content.querySelectorAll('.nt-staff:checked')].map(c => parseInt(c.dataset.id));
      if (!ids.length) { alert('Select at least one staff member.'); return; }
      const fields = getFields();
      const p = PRESETS[content.querySelector('#nt-preset').value];
      const chosen = staff.filter(s => ids.includes(s.staff_id));

      // One badge per page, sized exactly to the label — same model as Shelf Tags
      // so it prints correctly on a thermal label printer (one label per feed).
      /* No break after the LAST badge — a trailing break feeds one blank
         label every run. Same rule as the shelf-tag sheet (gotcha 24b). */
      const pages = chosen.map((s, i) =>
        `<div style="width:${p.w}mm;height:${p.h}mm;overflow:hidden;${
          i === chosen.length - 1 ? '' : 'page-break-after:always;'}">${badgeHtml(s, fields, p)}</div>`
      ).join('');
      const doc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
        @page{size:${p.w}mm ${p.h}mm;margin:0;}
        *{box-sizing:border-box;}
        html,body{margin:0;padding:0;font-family:Arial,sans-serif;color:#000;}
      </style></head><body>${pages}</body></html>`;

      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:-9999px;width:600px;height:800px;border:none;';
      document.body.appendChild(frame);
      frame.contentDocument.open(); frame.contentDocument.write(doc); frame.contentDocument.close();
      setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print();
        setTimeout(() => frame.remove(), 1000); }, 400);
    });

    refreshPreview();
  }

  async _renderShelfTags(content) {
    const esc = text => String(text ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const presetOpts = Object.entries(ShelfTags.PRESETS)
      .map(([k,v]) => `<option value="${k}">${v.name}</option>`).join('');

    content.innerHTML = `
      <div class="settings-section">
        <h3>Shelf Tags / Price Stickers</h3>
        <p style="color:var(--text-muted);font-size:13px;margin-bottom:16px;">
          Generate printable shelf tags with price, barcode, and product info.
          Works on any printer — use Avery label sheets or a thermal label printer.
        </p>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:20px;align-items:start;">

          <!-- LEFT: controls -->
          <div>
            <!-- Label size -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:14px;margin-bottom:14px;">
              <div style="font-weight:700;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;">Label Size</div>
              <select id="st-preset" style="width:100%;">${presetOpts}</select>
              <div style="font-size:11px;color:var(--text-muted);margin-top:6px;">
                Avery sheets print on a normal printer. Thermal = single label on a roll printer.
              </div>
            </div>

            <!-- Fields to show -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:14px;margin-bottom:14px;">
              <div style="font-weight:700;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;">Show on Tag</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                ${[
                  ['name','Product name',true],['price','Price',true],
                  ['barcode','Barcode',true],['unitPrice','Unit price ($/ea)',false],
                  ['sku','SKU / McKesson #',false],['din','DIN',false],
                  ['date','Date printed',false],['border','Border outline',true],
                ].map(([id,label,def]) => `
                  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;">
                    <input type="checkbox" id="st-f-${id}" ${def?'checked':''} /> ${label}
                  </label>`).join('')}
              </div>
              <div style="margin-top:10px;">
                <label for="st-barcode-type" style="font-size:12px;">Barcode format</label>
                <select id="st-barcode-type" style="max-width:240px;margin-top:4px;">
                  <option value="auto">Auto (UPC/EAN or Code 128)</option>
                  <option value="code128">Code 128</option>
                </select>
                <div style="font-size:11px;color:var(--text-muted);margin-top:6px;">Auto uses the retail barcode format where possible. Unit price appears when a pack size is known.</div>
              </div>
            </div>

            <!-- Product selection -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:14px;margin-bottom:14px;">
              <div style="font-weight:700;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;">Products</div>
              <div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
                <button class="btn btn-outline btn-sm" id="st-add-all">+ All custom products</button>
                <button class="btn btn-outline btn-sm" id="st-add-low">+ Low stock items</button>
                <button class="btn btn-outline btn-sm" id="st-clear">Clear</button>
              </div>
              <input type="text" id="st-search" placeholder="Search to add a product…" style="width:100%;" autocomplete="off" />
              <div id="st-search-results" style="display:none;max-height:160px;overflow-y:auto;
                   border:1px solid var(--border);border-radius:var(--radius);margin-top:6px;"></div>
              <div id="st-selected" style="margin-top:10px;max-height:220px;overflow-y:auto;"></div>
              <div id="st-pda-batches" style="margin-top:12px;" aria-live="polite"></div>
            </div>

            <div style="display:flex;gap:8px;">
              <button class="btn btn-primary" id="st-print">🖨 Print Tags</button>
              <button class="btn btn-outline" id="st-pdf">⬇ Save PDF</button>
              <span id="st-count" style="align-self:center;font-size:13px;color:var(--text-muted);"></span>
            </div>
          </div>

          <!-- RIGHT: live preview -->
          <div style="position:sticky;top:16px;">
            <div style="font-weight:600;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Tag Preview</div>
            <div id="st-preview" style="border:2px solid var(--border);border-radius:var(--radius);
                 background:#fff;padding:10px;min-height:120px;display:flex;align-items:center;justify-content:center;">
              <span style="color:var(--text-muted);font-size:12px;">Add a product to preview</span>
            </div>
          </div>

        </div>
      </div>`;

    const selected = []; // {description, price, barcode, sku, din, packSize}

    const getFields = () => ({
      name:      content.querySelector('#st-f-name').checked,
      price:     content.querySelector('#st-f-price').checked,
      barcode:   content.querySelector('#st-f-barcode').checked,
      unitPrice: content.querySelector('#st-f-unitPrice').checked,
      sku:       content.querySelector('#st-f-sku').checked,
      din:       content.querySelector('#st-f-din').checked,
      date:      content.querySelector('#st-f-date').checked,
      border:    content.querySelector('#st-f-border').checked,
      barcodeType: content.querySelector('#st-barcode-type').value,
    });

    const toTag = p => ({
      description: p.description,
      // DB.effectivePrice is the single price rule (sale → override → retail).
      // It NEVER falls back to regular_unit_price — that is McKesson's COST, and
      // a shelf tag is a public price. 1.4.10 removed that fallback from the POS
      // and the low-stock report but missed this third site (CLAUDE.md 1.4.17).
      price:       DB.effectivePrice(p).price,
      barcode:     p.upc || p.upc_unit || p.gtin_unit || '',
      sku:         p.sku || p.mckesson_item_no || '',
      din:         p.din || '',
      packSize:    p.pack_size || null,
      copies:      p.copies || 1,
    });

    const refreshPreview = () => {
      const preview = content.querySelector('#st-preview');
      const presetKey = content.querySelector('#st-preset').value;
      const p = ShelfTags.PRESETS[presetKey];
      const sample = selected[0] || { description:'Sample Product Name 500mg', price:9.99, barcode:'064589001926', sku:'123456', din:'02246789' };
      const fields = getFields();
      if (fields.unitPrice && sample.packSize) sample.unitPrice = ShelfTags.unitPriceStr(sample.price, sample.packSize, 'unit');
      preview.innerHTML = `<div style="width:${p.labelW}mm;height:${p.labelH}mm;max-width:100%;
        background:#fff;">${ShelfTags.buildTagHtml(sample, fields, p)}</div>`;
    };

    const refreshSelected = () => {
      const el = content.querySelector('#st-selected');
      const count = selected.reduce((total, tag) => total + tag.copies, 0);
      content.querySelector('#st-count').textContent = count ? `${count} tag${count === 1 ? '' : 's'}` : '';
      if (!selected.length) { el.innerHTML = ''; refreshPreview(); return; }
      el.innerHTML = selected.map((s,i) => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;
             padding:5px 8px;border-bottom:1px solid var(--border);font-size:13px;">
          <span style="flex:1;">${esc(s.description)}${s.copies > 1 ? ` × ${s.copies}` : ''}</span>
          <span style="color:var(--text-muted);">$${Number(s.price||0).toFixed(2)}</span>
          <button class="btn btn-sm st-rm" data-i="${i}" style="color:var(--danger);background:none;border:none;cursor:pointer;">✕</button>
        </div>`).join('');
      el.querySelectorAll('.st-rm').forEach(b => b.addEventListener('click', () => {
        selected.splice(parseInt(b.dataset.i),1); refreshSelected();
      }));
      refreshPreview();
    };

    const batches = content.querySelector('#st-pda-batches');
    const loaded = new Set();
    const refreshBatches = () => {
      if (!batches.isConnected || !Auth.isAdmin()) return;
      batches.replaceChildren();
      const queue = DB.getHandheldShelfTags();
      if (!queue.length) return;
      const heading = document.createElement('strong');
      heading.textContent = 'From PharmAid POS PDA';
      batches.append(heading);
      queue.forEach(batch => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px';
        const size = document.createElement('span');
        const copies = batch.products.reduce((total, product) => total + product.copies, 0);
        size.textContent = `${batch.products.length} products · ${copies} tags${batch.unavailable ? ` · ${batch.unavailable} unavailable` : ''}`;
        const load = document.createElement('button');
        load.className = 'btn btn-outline btn-sm';
        load.textContent = loaded.has(batch.id) ? 'Added to products' : 'Add to products';
        load.disabled = !copies || loaded.has(batch.id);
        load.onclick = () => {
          selected.push(...batch.products.map(toTag));
          loaded.add(batch.id);
          refreshSelected();
          refreshBatches();
        };
        const clear = document.createElement('button');
        clear.className = 'btn btn-outline btn-sm';
        clear.textContent = 'Remove batch';
        clear.onclick = async () => {
          DB.clearHandheldShelfTags(batch.id);
          const saved = await DB.flush();
          if (!saved) alert('Could not confirm that this batch was removed.');
          refreshBatches();
        };
        row.append(size, load, clear);
        batches.append(row);
      });
    };
    this._shelfTagQueueEvents?.abort();
    this._shelfTagQueueEvents = new AbortController();
    window.addEventListener('handheld-shelf-tags', refreshBatches, { signal: this._shelfTagQueueEvents.signal });
    refreshBatches();

    // Add all / low / clear
    content.querySelector('#st-add-all').addEventListener('click', () => {
      DB.getAllCustomProducts().forEach(p => selected.push(toTag(p)));
      refreshSelected();
    });
    content.querySelector('#st-add-low').addEventListener('click', () => {
      DB.getLowStockProducts().forEach(p => selected.push(toTag(p)));
      refreshSelected();
    });
    content.querySelector('#st-clear').addEventListener('click', () => {
      selected.length = 0;
      loaded.clear();
      refreshSelected();
      refreshBatches();
    });

    // Search
    const searchEl = content.querySelector('#st-search');
    const resEl    = content.querySelector('#st-search-results');
    let _t = null;
    searchEl.addEventListener('input', () => {
      clearTimeout(_t);
      _t = setTimeout(() => {
        const term = searchEl.value.trim();
        if (!term) { resEl.style.display='none'; return; }
        const customs = DB.getAllCustomProducts().filter(p =>
          (p.description||'').toLowerCase().includes(term.toLowerCase()) || (p.upc||'').includes(term));
        const catalog = (DB.searchProducts ? DB.searchProducts(term) : []).slice(0,10);
        const all = [...customs, ...catalog].slice(0,12);
        if (!all.length) { resEl.innerHTML = '<div style="padding:8px;color:var(--text-muted);font-size:13px;">No matches.</div>'; resEl.style.display='block'; return; }
        resEl.innerHTML = all.map((p,i) => `
          <div class="st-res" data-i="${i}" style="padding:7px 10px;cursor:pointer;font-size:13px;
               ${i<all.length-1?'border-bottom:1px solid var(--border);':''}">
            ${esc(p.description)} <span style="color:var(--text-muted);">$${DB.effectivePrice(p).price.toFixed(2)}</span>
          </div>`).join('');
        resEl.style.display = 'block';
        resEl.querySelectorAll('.st-res').forEach(d => d.addEventListener('click', () => {
          selected.push(toTag(all[parseInt(d.dataset.i)]));
          searchEl.value=''; resEl.style.display='none'; refreshSelected();
        }));
      }, 200);
    });

    // Field toggles refresh preview
    content.querySelectorAll('input[type=checkbox], #st-preset, #st-barcode-type')
      .forEach(el => el.addEventListener('change', refreshPreview));

    // Print / PDF
    const buildDoc = () => {
      const fields = getFields();
      const tags = selected.flatMap(s => Array.from({ length: s.copies }, () => ({
        ...s,
        unitPrice: fields.unitPrice && s.packSize ? ShelfTags.unitPriceStr(s.price, s.packSize, 'unit') : '',
      })));
      return ShelfTags.buildSheet(tags, fields, content.querySelector('#st-preset').value);
    };

    content.querySelector('#st-print').addEventListener('click', () => {
      if (!selected.length) { alert('Add at least one product first.'); return; }
      const doc = buildDoc();
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:-9999px;width:900px;height:1200px;border:none;';
      document.body.appendChild(frame);
      frame.contentDocument.open(); frame.contentDocument.write(doc); frame.contentDocument.close();
      setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print();
        setTimeout(() => frame.remove(), 1000); }, 400);
    });

    content.querySelector('#st-pdf').addEventListener('click', async () => {
      if (!selected.length) { alert('Add at least one product first.'); return; }
      const doc = buildDoc();
      if (window.electronAPI?.generateA5Pdf) {
        const b64 = await window.electronAPI.generateA5Pdf(doc);
        if (b64) {
          const a = document.createElement('a');
          a.href = 'data:application/pdf;base64,' + b64;
          a.download = `shelf_tags_${new Date().toISOString().slice(0,10)}.pdf`;
          a.click();
          return;
        }
      }
      // Browser fallback — open print dialog
      const w = window.open('', '_blank');
      w.document.write(doc); w.document.close();
    });

    refreshPreview();
  }

  _showBulkPhotoReview(selected, shown) {
    if (!Auth.isAdmin() || !window.electronAPI?.heroShot) return;
    const queue = selected.map(({ source, id }) => ({
      source, id, original: DB.getProductPhoto(source, id),
      name: shown[source].find(p => (source === 'catalog' ? p.product_id : p.custom_product_id) === id)?.description,
    })).filter(item => item.original);
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal" style="max-width:820px;">
        <div class="modal-header"><h3>Process photos with OpenAI</h3></div>
        <div class="modal-body">
          <p data-photo-status role="status"></p>
          <div data-photo-comparison style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;">
            <div>
              <h4>Saved photo</h4>
              <img data-photo-original alt="Current saved product photo"
                style="display:block;max-width:100%;max-height:300px;" />
            </div>
            <div>
              <h4>Generated preview</h4>
              <div data-photo-stage style="position:relative;width:fit-content;max-width:100%;touch-action:none;" hidden>
                <img data-photo-preview alt="Generated product photo" draggable="false"
                  style="display:block;max-width:100%;max-height:300px;" />
                <div data-photo-selection hidden style="position:absolute;pointer-events:none;border:2px solid #1674c4;
                  box-sizing:border-box;box-shadow:0 0 0 1px white;"></div>
              </div>
              <div data-photo-tools hidden style="margin-top:8px;">
                <button type="button" class="btn btn-outline btn-sm" data-photo-rotate>Rotate 90°</button>
                <button type="button" class="btn btn-outline btn-sm" data-photo-crop>Crop</button>
                <button type="button" class="btn btn-outline btn-sm" data-photo-apply-crop hidden>Apply crop</button>
                <button type="button" class="btn btn-outline btn-sm" data-photo-reset>Reset edits</button>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" data-photo-close>Close</button>
          <button type="button" class="btn btn-outline" data-photo-skip hidden>Skip</button>
          <button type="button" class="btn btn-primary" data-photo-next>Generate next preview</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const status = modal.querySelector('[data-photo-status]');
    const find = name => modal.querySelector(`[data-photo-${name}]`);
    const preview = find('preview');
    const stage = find('stage');
    const original = find('original');
    const selection = find('selection');
    const tools = find('tools');
    const applyCrop = find('apply-crop');
    const next = modal.querySelector('[data-photo-next]');
    const skip = modal.querySelector('[data-photo-skip]');
    let index = 0;
    let saved = 0;
    let draft = null;
    let generated = null;
    let cropping = false;
    let drag = null;
    let bounds = null;
    const endCrop = () => {
      cropping = false;
      drag = bounds = null;
      selection.hidden = applyCrop.hidden = true;
      stage.style.cursor = '';
    };
    const showDraft = data => {
      draft = data;
      preview.src = `data:image/jpeg;base64,${draft}`;
    };
    const transform = async crop => {
      if (!draft || next.disabled) return;
      const controls = tools.querySelectorAll('button');
      next.disabled = skip.disabled = true;
      controls.forEach(button => { button.disabled = true; });
      try {
        const image = await Photo.decode(draft);
        if (!modal.isConnected) return;
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        const canvas = document.createElement('canvas');
        if (crop) {
          const left = Math.floor(crop.left * width);
          const top = Math.floor(crop.top * height);
          canvas.width = Math.max(1, Math.ceil(crop.right * width) - left);
          canvas.height = Math.max(1, Math.ceil(crop.bottom * height) - top);
          canvas.getContext('2d').drawImage(image, left, top, canvas.width, canvas.height,
            0, 0, canvas.width, canvas.height);
        } else {
          canvas.width = height;
          canvas.height = width;
          const ctx = canvas.getContext('2d');
          ctx.translate(height, 0);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(image, 0, 0);
        }
        showDraft(Photo.encode(canvas));
        endCrop();
        status.textContent = 'Preview updated. Choose Keep this photo to save it.';
      } catch {
        status.textContent = 'Could not edit this preview. Your last preview is still available.';
      } finally {
        next.disabled = skip.disabled = false;
        controls.forEach(button => { button.disabled = false; });
      }
    };
    const point = event => {
      const rect = preview.getBoundingClientRect();
      const clamp = value => Math.max(0, Math.min(1, value));
      return { x: clamp((event.clientX - rect.left) / rect.width),
        y: clamp((event.clientY - rect.top) / rect.height) };
    };
    stage.onpointerdown = event => {
      if (!cropping || next.disabled || event.button !== 0) return;
      drag = { ...point(event), id: event.pointerId };
      stage.setPointerCapture(event.pointerId);
      stage.onpointermove(event);
    };
    stage.onpointermove = event => {
      if (!drag || drag.id !== event.pointerId) return;
      const cursor = point(event);
      bounds = { left: Math.min(drag.x, cursor.x), right: Math.max(drag.x, cursor.x),
        top: Math.min(drag.y, cursor.y), bottom: Math.max(drag.y, cursor.y) };
      const width = bounds.right - bounds.left;
      const height = bounds.bottom - bounds.top;
      selection.hidden = !width || !height;
      Object.assign(selection.style, { left: bounds.left * 100 + '%', top: bounds.top * 100 + '%',
        width: width * 100 + '%', height: height * 100 + '%' });
      applyCrop.hidden = width < 0.02 || height < 0.02;
    };
    stage.onpointerup = event => {
      stage.onpointermove(event);
      drag = null;
    };
    stage.onpointercancel = endCrop;
    find('rotate').onclick = () => transform();
    find('crop').onclick = () => {
      endCrop();
      cropping = true;
      stage.style.cursor = 'crosshair';
      status.textContent = 'Drag a box on the generated preview, then click Apply crop.';
    };
    applyCrop.onclick = () => {
      if (bounds && !applyCrop.hidden) transform(bounds);
    };
    find('reset').onclick = () => {
      endCrop();
      showDraft(generated);
      status.textContent = 'Generated preview restored.';
    };
    const describe = () => {
      const current = queue[index];
      endCrop();
      stage.hidden = tools.hidden = true;
      skip.hidden = !current;
      find('comparison').hidden = !current;
      find('comparison').style.display = current ? 'grid' : 'none';
      if (current) original.src = `data:image/jpeg;base64,${current.original}`;
      next.textContent = 'Generate next preview';
      next.hidden = index >= queue.length;
      status.textContent = index < queue.length
        ? `${index + 1} of ${queue.length} · ${queue[index].name || 'Product'} · API charges apply.`
        : `${saved} photos saved. ${selected.length - queue.length} selected products had no photo.`;
    };
    modal.querySelector('[data-photo-close]').onclick = () => modal.remove();
    skip.onclick = () => { draft = generated = null; index++; describe(); };
    next.onclick = async () => {
      if (!Auth.isAdmin()) { status.textContent = 'Sign in as an administrator.'; return; }
      const item = queue[index];
      if (!item) return;
      if (draft) {
        if (DB.getProductPhoto(item.source, item.id) !== item.original) {
          status.textContent = 'The saved photo changed. Skip this product and reopen it to try again.';
          return;
        }
        DB.run('UPDATE product_photos SET jpeg=? WHERE source=? AND product_id=?',
          [draft, item.source, item.id]);
        DB.logEvent(Auth.current()?.name, 'PRODUCT_PHOTO_UPDATE', `${item.source} product ${item.id}`);
        saved++;
        skip.click();
        return;
      }
      next.disabled = skip.disabled = true;
      status.textContent = 'Generating preview…';
      try {
        const result = await window.electronAPI.heroShot('generate', item.original);
        if (!modal.isConnected) return;
        skip.hidden = false;
        if (result.error) { status.textContent = result.error; return; }
        generated = result.photo;
        showDraft(generated);
        stage.hidden = tools.hidden = false;
        status.textContent = `${item.name || 'Product'} · Review the packaging before saving.`;
        next.textContent = 'Keep this photo';
      } catch {
        status.textContent = 'The product photo service is unavailable.';
        skip.hidden = false;
      } finally {
        next.disabled = skip.disabled = false;
      }
    };
    describe();
  }

  async _renderShop(content) {
    const events = new AbortController();
    this._shopStatusEvents = events;
    if (!window.electronAPI?.shopRequest) {
      content.textContent = 'Website shop sync is available in the Windows POS.';
      return;
    }
    content.innerHTML = `
      <div class="settings-section">
        <h3>Website shop</h3>
        <label><input type="checkbox" id="shop-enabled" /> Automatically sync every five minutes</label>
        <div class="form-group"><label for="shop-url">Shop URL</label>
          <input id="shop-url" type="url" /></div>
        <div class="form-group"><label for="shop-key">Sync key</label>
          <input id="shop-key" type="password" autocomplete="off" /></div>
        <button type="button" class="btn btn-primary" id="shop-save" disabled>Save settings</button>
        <button type="button" class="btn btn-outline" id="shop-sync" disabled>Sync now</button>
        <p id="shop-feedback" role="status"></p>
        <p id="shop-status" role="status"></p>
        <p id="shop-checkin" role="status"></p>
        <p style="color:var(--text-muted);font-size:13px;">The POS checks in with the website every 30 seconds while it is open, so
          <strong>Sync now</strong> in the website admin runs a full cycle here within about half a
          minute. The check-in runs whether or not the five-minute schedule above is on.</p>
      </div>`;
    const find = id => content.querySelector('#shop-' + id);
    const enabled = find('enabled');
    const url = find('url');
    const key = find('key');
    const save = find('save');
    const sync = find('sync');
    const feedback = find('feedback');
    const status = find('status');
    const config = await Config.getAll();
    if (events.signal.aborted) return;
    enabled.checked = config.shop_enabled === true;
    url.value = config.shop_url || ShopSync.DEFAULT_URL;
    key.placeholder = config.shop_key ? 'Key saved. Enter a new key to replace it.' : 'Enter the website sync key';
    save.disabled = sync.disabled = false;
    const checkin = find('checkin');
    const showStatus = () => {
      const result = ShopSync.status();
      status.textContent = result ? `${new Date(result.at).toLocaleString()} · ${result.ok ? 'Success' : 'Failed'} · ${result.message}`
        : 'No sync has run yet.';
      /* A check-in that cannot reach the website is deliberately silent — no
         popup, nothing that stops the till — so this line is the only place
         that says the website's Sync now button will not reach this POS. */
      const seen = ShopSync.lastCheckIn();
      checkin.textContent = seen
        ? `Website check-in: ${new Date(seen.at).toLocaleTimeString()} · ${seen.ok ? 'Reachable' : 'Not reachable'} · ${seen.message}`
        : 'Website check-in: waiting for the first check-in.';
    };
    window.addEventListener('shop-sync-status', showStatus, { signal: events.signal });
    showStatus();
    const apply = async syncNow => {
      if (!Auth.isAdmin()) return;
      save.disabled = sync.disabled = true;
      try {
        const shopUrl = ShopSync.shopUrl(url.value.trim());
        const secret = key.value.trim();
        if (secret && !/^[!-~]{1,1024}$/.test(secret)) throw new Error('The sync key contains invalid characters.');
        const saved = await Config.get('shop_key');
        if ((enabled.checked || syncNow) && !secret && !saved) throw new Error('Enter the website sync key.');
        await Config.setMany({ shop_enabled: enabled.checked, shop_url: shopUrl,
          ...(secret ? { shop_key: secret } : {}) });
        if (secret) {
          key.value = '';
          key.placeholder = 'Key saved. Enter a new key to replace it.';
        }
        feedback.textContent = syncNow ? 'Syncing…' : 'Settings saved.';
        if (syncNow) feedback.textContent = (await ShopSync.run({ manual: true })).message;
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        save.disabled = sync.disabled = false;
      }
    };
    save.onclick = () => apply(false);
    sync.onclick = () => apply(true);
  }

  _renderProducts(content) {

    /* ── 1.4.18 ──────────────────────────────────────────────────────────
       Three faults this page had:
         • The McKesson item number was only visible in the grey bar at the top
           of the Edit card — never in the list, and custom products had no
           code of their own at all.
         • The catalogue could not be listed (it required 2 typed characters)
           and silently capped at 80 matches, so a search with 300 hits showed
           80 and said nothing about the rest. Same silent-truncation class as
           1.4.10 / 1.4.13 / 1.4.16: it succeeded and showed less than the truth.
         • The only classifier was schedule_flag — a LEGAL dispensing control
           that drives the counselling popup and the BTC log. Category, brand
           and tags are merchandising, so they are their own fields; BTC must
           never double as "the category".                                   */

    const PAGE_SIZES = [50, 100, 250];

    /* Seeds the Category suggestions on a fresh install. These are only
       suggestions — typing any other value creates it, and Categories in Use
       below the tables renames one across every product that carries it. */
    const DEFAULT_CATEGORIES = [
      'Cough & Cold', 'Pain Relief', 'Vitamins & Supplements', 'First Aid',
      'Baby & Child', 'Diabetes Care', 'Personal Care', 'Home Health', 'Seasonal',
    ];

    const state = {
      term: '', filter: 'all', category: '', brand: '', tag: '',
      photos: '', hasBrand: false, hasTags: false,
      pageSize: 50, customPage: 1, catalogPage: 1,
    };
    // Rows currently on screen, so Edit looks the product up directly instead
    // of re-running the search to find it again.
    let shown = { custom: [], catalog: [] };

    const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
                                    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');

    const stockBadge = (qty, threshold) => {
      if (qty === null || qty === undefined) return '<span style="color:var(--text-muted);font-size:12px;">—</span>';
      const isLow = threshold !== null && threshold !== undefined && qty <= threshold;
      const color = qty === 0 ? 'var(--danger)' : isLow ? '#856404' : 'var(--success)';
      const bg    = qty === 0 ? 'rgba(220,53,69,.1)' : isLow ? 'rgba(255,193,7,.15)' : 'rgba(25,135,84,.1)';
      const label = qty === 0 ? 'Out' : isLow ? 'Low' : 'OK';
      return `<span style="font-weight:700;color:${color};">${qty}</span>
              <span style="font-size:10px;padding:1px 5px;border-radius:3px;background:${bg};color:${color};margin-left:3px;">${label}</span>`;
    };

    const tagChips = (tags) => {
      const list = DB.splitTags(tags);
      if (!list.length) return '';
      return `<div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap;">` +
        list.map(t => `<span style="font-size:10px;padding:1px 6px;border-radius:9px;
          background:var(--surface2);color:var(--text-muted);">${esc(t)}</span>`).join('') + `</div>`;
    };

    /* Always states the real total, never just what fits on the page. */
    const pager = (which, res) => {
      if (res.total === 0) return '';
      const from = (res.page - 1) * res.pageSize + 1;
      const to   = Math.min(res.page * res.pageSize, res.total);
      const btn  = (dir, label, disabled) => `
        <button class="btn btn-sm btn-outline" data-pagedir="${dir}" data-pagefor="${which}"
          ${disabled ? 'disabled style="opacity:.4;"' : ''}>${label}</button>`;
      return `
        <div style="display:flex;align-items:center;gap:10px;justify-content:space-between;
                    margin-top:8px;font-size:12px;color:var(--text-muted);flex-wrap:wrap;">
          <span>Showing <strong>${from}–${to}</strong> of <strong>${res.total.toLocaleString()}</strong></span>
          ${res.pages > 1 ? `
            <span style="display:flex;align-items:center;gap:6px;">
              ${btn('first', '&laquo;', res.page === 1)}
              ${btn('prev',  '&lsaquo; Prev', res.page === 1)}
              <span>Page ${res.page} of ${res.pages}</span>
              ${btn('next',  'Next &rsaquo;', res.page === res.pages)}
              ${btn('last',  '&raquo;', res.page === res.pages)}
            </span>` : ''}
        </div>`;
    };

    const priceCell = (p) => {
      const eff = DB.effectivePrice(p);
      if (eff.isSale) {
        return `<strong style="color:var(--danger);">${Tax.fmt(eff.price)}</strong>
                <div style="font-size:10px;color:var(--text-muted);text-decoration:line-through;">${Tax.fmt(eff.regular)}</div>`;
      }
      return Tax.fmt(eff.price);
    };

    const itemCell = (p, source) => {
      const code = source === 'catalog' ? p.mckesson_item_no : p.sku;
      return `<span style="font-family:monospace;font-size:12px;${code ? '' : 'color:var(--text-muted);'}">${esc(code || '—')}</span>`;
    };

    const shopId = (product, source) => source === 'catalog' ? product.product_id : product.custom_product_id;
    const rowHtml = (p, source) => `
      <tr>
        <td><input type="checkbox" data-shop-source="${source}" data-shop-id="${shopId(p, source)}"
          aria-label="Select ${esc(p.description)} for bulk actions" /></td>
        <td>${itemCell(p, source)}</td>
        <td style="max-width:260px;">
          ${esc(p.description)}
          ${p.sync_to_shop ? '<small> · Sync to shop</small>' : ''}
          ${p.sync_to_google ? '<small> · Google feed</small>' : ''}
          ${tagChips(p.tags)}
        </td>
        <td style="font-size:12px;">${esc(p.brand || '—')}</td>
        <td style="font-size:12px;">${esc(p.category || '—')}</td>
        <td style="font-size:12px;font-family:monospace;">${esc(source === 'catalog' ? (p.upc_unit || p.gtin_unit || '—') : (p.upc || '—'))}</td>
        <td>${priceCell(p)}</td>
        <td style="text-align:center;">${p.gst_applicable ? '✓' : ''}</td>
        <td style="text-align:center;">${p.pst_applicable ? '✓' : ''}</td>
        <td style="text-align:center;">${stockBadge(p.qty_on_hand, p.qty_threshold)}</td>
        <td style="text-align:center;font-size:12px;color:var(--text-muted);">${p.qty_threshold ?? '—'}</td>
        <td style="font-size:12px;color:var(--text-muted);">${esc(p.location || '—')}</td>
        <td style="white-space:nowrap;">
          <button class="btn btn-sm btn-outline" data-action="edit-${source}" data-id="${source === 'catalog' ? p.product_id : p.custom_product_id}" style="margin-right:3px;">&#9998;</button>
          ${source === 'custom' ? `<button class="btn btn-sm btn-danger" data-action="del-custom" data-id="${p.custom_product_id}">&#10005;</button>` : ''}
        </td>
      </tr>`;

    const COLSPAN = 13;

    const productFilters = () => ({
      term: state.term, filter: state.filter, category: state.category,
      brand: state.brand, tag: state.tag, photos: state.photos,
      hasBrand: state.hasBrand, hasTags: state.hasTags,
    });
    const renderList = () => {
      content.querySelector('#products-modal')?.remove();
      content.querySelector('#products-select-page').checked = false;
      const opts = { ...productFilters(), pageSize: state.pageSize };
      const filtering = state.filter !== 'all' || state.term || state.category ||
        state.brand || state.tag || state.photos || state.hasBrand || state.hasTags;

      const custom = DB.queryCustomProducts({ ...opts, page: state.customPage });
      state.customPage = custom.page;
      shown.custom = custom.rows;
      content.querySelector('#custom-list').innerHTML = custom.rows.length === 0
        ? `<tr><td colspan="${COLSPAN}" class="text-muted" style="padding:12px;">
             ${state.filter === 'low' ? 'No low-stock custom products.'
               : filtering
                 ? 'No custom products match these filters.' : 'No custom products yet.'}</td></tr>`
        : custom.rows.map(p => rowHtml(p, 'custom')).join('');
      content.querySelector('#custom-pager').innerHTML = pager('custom', custom);

      const catalog = DB.queryCatalogProducts({ ...opts, page: state.catalogPage });
      state.catalogPage = catalog.page;
      shown.catalog = catalog.rows;
      content.querySelector('#catalog-list').innerHTML = catalog.rows.length === 0
        ? `<tr><td colspan="${COLSPAN}" class="text-muted" style="padding:12px;">
             ${filtering
               ? 'No catalogue products match these filters.'
               : 'The catalogue is empty — sync it from McKesson first.'}</td></tr>`
        : catalog.rows.map(p => rowHtml(p, 'catalog')).join('');
      content.querySelector('#catalog-pager').innerHTML = pager('catalog', catalog);

      const matchNote = content.querySelector('#catalog-count');
      if (matchNote) matchNote.textContent = catalog.total.toLocaleString();

      // ── Row actions ──
      content.querySelectorAll('[data-action="edit-custom"]').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = shown.custom.find(x => x.custom_product_id === parseInt(btn.dataset.id));
          if (p) showProductModal({ ...p, _source: 'custom' });
        });
      });
      content.querySelectorAll('[data-action="edit-catalog"]').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = shown.catalog.find(x => x.product_id === parseInt(btn.dataset.id));
          if (p) showProductModal({ ...p, _source: 'catalog' });
        });
      });
      content.querySelectorAll('[data-action="del-custom"]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!confirm('Delete this custom product?')) return;
          DB.deleteCustomProduct(parseInt(btn.dataset.id));
          renderList();
          refreshFacets();
        });
      });
      content.querySelectorAll('[data-pagedir]').forEach(btn => {
        btn.addEventListener('click', () => {
          const which = btn.dataset.pagefor;
          const key   = which === 'custom' ? 'customPage' : 'catalogPage';
          const res   = which === 'custom'
            ? DB.queryCustomProducts({ ...opts, page: state[key] })
            : DB.queryCatalogProducts({ ...opts, page: state[key] });
          const dir = btn.dataset.pagedir;
          state[key] = dir === 'first' ? 1
                     : dir === 'last'  ? res.pages
                     : dir === 'prev'  ? Math.max(1, res.page - 1)
                     : Math.min(res.pages, res.page + 1);
          renderList();
        });
      });
    };

    /* Filter dropdowns and the Categories box are rebuilt whenever the values
       in use could have changed, so a brand typed on one product immediately
       offers itself on the next. */
    const refreshFacets = () => {
      const f = DB.getProductFacets();
      const fill = (sel, values, label, current) => {
        const el = content.querySelector(sel);
        if (!el) return;
        el.innerHTML = `<option value="">${label}</option>` +
          values.map(v => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('');
      };
      fill('#prod-category', f.categories, 'All categories', state.category);
      fill('#prod-brand',    f.brands,     'All brands',     state.brand);
      fill('#prod-tag',      f.tags,       'All tags',        state.tag);

      const box = content.querySelector('#cat-manage');
      if (box) {
        const counts = DB.getCategoryCounts();
        box.innerHTML = counts.length === 0
          ? `<span class="text-muted" style="font-size:12px;">No categories yet — set one on a product and it appears here.</span>`
          : counts.map(c => `
              <span style="display:inline-flex;align-items:center;gap:6px;background:var(--surface2);
                           border-radius:14px;padding:3px 6px 3px 11px;font-size:12px;margin:0 6px 6px 0;">
                ${esc(c.category)}
                <span style="color:var(--text-muted);">${c.count}</span>
                <button class="btn btn-sm btn-outline" data-rename="${esc(c.category)}"
                  title="Rename this category everywhere"
                  style="padding:0 6px;font-size:11px;line-height:18px;">&#9998;</button>
              </span>`).join('');
        box.querySelectorAll('[data-rename]').forEach(btn =>
          btn.addEventListener('click', () => showRenameModal(btn.dataset.rename)));
      }
    };

    /* window.prompt() is a silent no-op in Electron (CLAUDE.md gotcha 8), so
       renaming gets a real modal. */
    const showRenameModal = (from) => {
      const n = DB.getCategoryCounts().find(c => c.category === from)?.count || 0;
      const modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.id = 'products-modal';
      modal.innerHTML = `
        <div class="modal" style="max-width:420px;">
          <div class="modal-header"><h3>Rename category</h3><button class="modal-close">&times;</button></div>
          <div class="modal-body">
            <p style="font-size:13px;color:var(--text-muted);margin-top:0;">
              <strong>${esc(from)}</strong> is on ${n} product${n !== 1 ? 's' : ''}.
              Renaming changes all of them.
            </p>
            <div class="form-group">
              <label>New name</label>
              <input type="text" id="cr-name" value="${esc(from)}" />
            </div>
            <div id="cr-err" class="alert alert-danger" style="display:none;"></div>
          </div>
          <div class="modal-footer" style="justify-content:space-between;">
            <button class="btn btn-outline" id="cr-cancel">Cancel</button>
            <button class="btn btn-primary" id="cr-save">Rename</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      const close = () => modal.remove();
      modal.querySelector('.modal-close').addEventListener('click', close);
      modal.querySelector('#cr-cancel').addEventListener('click', close);
      modal.querySelector('#cr-save').addEventListener('click', () => {
        const to = modal.querySelector('#cr-name').value.trim();
        const err = modal.querySelector('#cr-err');
        if (!to) { err.style.display = 'block'; err.textContent = 'Enter a name.'; return; }
        if (to === from) { close(); return; }
        DB.renameCategory(from, to);
        if (state.category === from) state.category = to;
        close();
        refreshFacets();
        renderList();
      });
      modal.querySelector('#cr-name').focus();
    };

    const showProductModal = (p = null) => {
      const isNew     = !p;
      const isCatalog = p?._source === 'catalog';
      const photoSource = isCatalog ? 'catalog' : 'custom';
      const photoId = isCatalog ? p.product_id : p?.custom_product_id;
      const photo = p && DB.getProductPhoto(photoSource, photoId);
      const hero = !isNew && Auth.isAdmin() && window.electronAPI?.heroShot;
      let draftPhoto = null;
      const title     = isNew ? 'Add Custom Product' : isCatalog ? `Edit Catalog Product` : 'Edit Custom Product';
      const facets    = DB.getProductFacets();
      const catOpts   = Array.from(new Set([...DEFAULT_CATEGORIES, ...facets.categories]))
                          .sort((a, b) => a.localeCompare(b));

      const modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.id = 'products-modal';
      modal.innerHTML = `
        <div class="modal" style="max-width:580px;">
          <div class="modal-header">
            <h3>${title}</h3>
            <button class="modal-close">&times;</button>
          </div>
          <div class="modal-body">

            ${isNew ? '' : `<div class="form-group">
              <label>Product photo</label>
              <div style="display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                ${photo ? `<img id="mp-photo" src="data:image/jpeg;base64,${esc(photo)}" alt="${esc(p.description)}"
                  style="display:block;max-width:min(100%,280px);max-height:220px;object-fit:contain;" />`
                  : '<span style="color:var(--text-muted);">Add a photo from PharmAid POS PDA.</span>'}
                ${hero && photo ? `<div style="display:flex;flex-direction:column;gap:8px;">
                  <button type="button" class="btn btn-outline" id="mp-photo-rotate">Rotate 90° clockwise</button>
                  <button type="button" class="btn btn-outline" id="mp-hero-run">Update image with OpenAI</button>
                  <button type="button" class="btn btn-outline" id="mp-hero-reset" hidden>Discard preview</button>
                </div>` : ''}
              </div>
              ${hero ? `<p role="status" id="mp-hero-status"></p>
              <details>
                <summary>OpenAI product photo settings</summary>
                <label for="mp-hero-key">OpenAI API key</label>
                <input id="mp-hero-key" type="password" autocomplete="off" />
                <button type="button" class="btn btn-outline" id="mp-hero-key-save">Save encrypted key</button>
                <button type="button" class="btn btn-outline" id="mp-hero-key-remove">Remove key</button>
                <p>Updating a photo sends it to OpenAI for a /heroshot preview. API charges apply.</p>
              </details>` : ''}
            </div>`}

            <!-- Both product types get the SAME card (1.4.17). Only the source
                 line and the price hint differ, because a catalogue price comes
                 from McKesson and a custom one does not. -->
            <div style="background:var(--surface2);border-radius:var(--radius);padding:8px 14px;margin-bottom:14px;font-size:12px;color:var(--text-muted);">
              ${isCatalog
                ? `McKesson# ${esc(p.mckesson_item_no||'—')} &nbsp;·&nbsp; Catalogue price: ${Tax.fmt(p.suggested_retail||0)}`
                  + (p.regular_unit_price ? ` &nbsp;·&nbsp; McKesson cost: ${Tax.fmt(p.regular_unit_price)}` : '')
                  + (p.family_group ? ` &nbsp;·&nbsp; Family group ${esc(p.family_group)}` : '')
                : (isNew ? 'Custom product — added by you, not from the McKesson catalogue'
                         : 'Custom product &nbsp;·&nbsp; not synced from McKesson')}
            </div>

            <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;">
              <div class="form-group">
                <label>Description <span style="color:var(--danger);">*</span></label>
                <input type="text" id="mp-desc" value="${esc(p?.description || '')}" placeholder="Product name" />
              </div>
              <div class="form-group">
                <label>Item # ${isCatalog ? '' : '<span style="font-weight:400;color:var(--text-muted);">(your SKU)</span>'}</label>
                <input type="text" id="mp-sku"
                  value="${esc(isCatalog ? (p.mckesson_item_no || '') : (p?.sku || ''))}"
                  placeholder="${isCatalog ? '' : 'Your own code'}" ${isCatalog ? 'disabled' : ''} />
                ${isCatalog ? `<div style="font-size:11px;color:var(--text-muted);margin-top:3px;">McKesson's — not editable</div>` : ''}
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
              <div class="form-group">
                <label>UPC / Barcode</label>
                <input type="text" id="mp-upc" value="${esc(isCatalog ? (p.upc_unit || p.gtin_unit || '') : (p?.upc || ''))}" placeholder="Optional" />
              </div>
              <div class="form-group">
                <label>Brand</label>
                <input type="text" id="mp-brand" list="mp-brand-list" value="${esc(p?.brand || '')}" placeholder="e.g. Jamieson" />
                <datalist id="mp-brand-list">${facets.brands.map(b => `<option value="${esc(b)}"></option>`).join('')}</datalist>
              </div>
              <div class="form-group">
                <label>Category</label>
                <input type="text" id="mp-category" list="mp-cat-list" value="${esc(p?.category || '')}" placeholder="Choose or type" />
                <datalist id="mp-cat-list">${catOpts.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
              </div>
            </div>

            <div class="form-group">
              <label>Tags <span style="font-weight:400;color:var(--text-muted);">(comma separated)</span></label>
              <input type="text" id="mp-tags" value="${esc(p?.tags || '')}" placeholder="e.g. fridge, front-window, special-order" />
              ${facets.tags.length ? `
                <div style="margin-top:5px;display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                  <span style="font-size:11px;color:var(--text-muted);">In use:</span>
                  ${facets.tags.slice(0, 20).map(t => `
                    <button type="button" class="mp-tag-add" data-tag="${esc(t)}"
                      style="font-size:10px;padding:1px 7px;border-radius:9px;border:1px solid var(--border);
                             background:var(--surface2);color:var(--text-muted);cursor:pointer;">${esc(t)}</button>`).join('')}
                </div>` : ''}
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;align-items:start;">
              <div class="form-group">
                <label>Cost <span style="font-weight:400;color:var(--text-muted);">(what you pay)</span></label>
                <input type="number" id="mp-cost" step="0.01" min="0"
                  value="${p?.unit_cost??''}"
                  placeholder="${isCatalog && p?.regular_unit_price ? Number(p.regular_unit_price).toFixed(2) : '0.00'}" />
                ${isCatalog ? `<div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Blank = McKesson's cost</div>` : ''}
              </div>
              <div class="form-group">
                <label>Selling Price</label>
                <input type="number" id="mp-price" step="0.01" min="0"
                  value="${isCatalog ? (p?.price_override??'') : (p?.price??'')}"
                  placeholder="${isCatalog ? Number(p?.suggested_retail||0).toFixed(2) : '0.00'}" />
                ${isCatalog ? `<div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Blank = catalogue price</div>` : ''}
              </div>
              <div class="form-group">
                <label>Margin</label>
                <div id="mp-margin" style="padding:9px 0;font-weight:700;font-size:15px;">—</div>
                <div style="font-size:11px;color:var(--text-muted);">Price − cost, before tax</div>
              </div>
            </div>

            <!-- In-house promotion: the pharmacy's own sale, not McKesson's -->
            <div class="form-group" style="background:var(--surface2);border-radius:var(--radius);padding:12px 14px;margin-bottom:14px;">
              <label style="font-weight:700;display:block;margin-bottom:8px;">
                In-house promotion <span style="font-weight:400;color:var(--text-muted);">(optional)</span>
              </label>
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
                <div class="form-group" style="margin:0;">
                  <label>Sale Price</label>
                  <input type="number" id="mp-sale-price" step="0.01" min="0"
                    value="${p?.sale_price??''}" placeholder="0.00" />
                </div>
                <div class="form-group" style="margin:0;">
                  <label>Starts</label>
                  <input type="date" id="mp-sale-start" value="${p?.sale_start||''}" />
                </div>
                <div class="form-group" style="margin:0;">
                  <label>Ends</label>
                  <input type="date" id="mp-sale-end" value="${p?.sale_end||''}" />
                </div>
              </div>
              <div id="mp-sale-status" style="font-size:12px;margin-top:8px;color:var(--text-muted);"></div>
            </div>

            <div style="display:flex;gap:20px;margin-bottom:14px;">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="mp-gst" ${p?.gst_applicable?'checked':''} /> GST applicable
              </label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" id="mp-pst" ${p?.pst_applicable?'checked':''} /> PST applicable
              </label>
            </div>

            <hr style="margin:0 0 14px;" />
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
              <div class="form-group">
                <label>Qty on Hand</label>
                <input type="number" id="mp-qty" step="1" min="0"
                  value="${p?.qty_on_hand??''}" placeholder="e.g. 48" />
              </div>
              <div class="form-group">
                <label>Reorder Threshold</label>
                <input type="number" id="mp-threshold" step="1" min="0"
                  value="${p?.qty_threshold??''}" placeholder="e.g. 10" />
                <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Alert when on-hand ≤ this</div>
              </div>
              <div class="form-group">
                <label>Location</label>
                <input type="text" id="mp-location"
                  value="${esc(p?.location || '')}" placeholder="e.g. Aisle 3B" />
              </div>
            </div>

            <div class="form-group">
              <label>Internal Notes</label>
              <textarea id="mp-notes" rows="2" style="resize:vertical;"
                placeholder="Supplier info, storage instructions…">${esc(p?.notes || '')}</textarea>
            </div>

            <!-- Stock movements (2.1.55). The Qty on Hand box above is still the
                 figure; this is where it came from. An adjustment posts as soon
                 as it is confirmed — a movement is its own record, not part of
                 this form — so it does not wait for Save. -->
            ${p ? `
            <details class="form-group" id="mp-stock" style="background:var(--surface2);
                     border-radius:var(--radius);padding:12px 14px;">
              <summary style="cursor:pointer;font-weight:700;">Stock movements</summary>
              <div style="display:grid;grid-template-columns:1.1fr .7fr 1.4fr auto;gap:8px;
                          align-items:end;margin:12px 0 10px;">
                <div class="form-group" style="margin:0;">
                  <label>Adjustment</label>
                  <select id="mp-adj-type">
                    ${DB.STOCK_ADJUST_TYPES.map(t =>
                      `<option value="${t}">${esc(DB.stockLabel(t))}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label>Units</label>
                  <input type="number" id="mp-adj-qty" step="1" min="1" placeholder="e.g. 2" />
                </div>
                <div class="form-group" style="margin:0;">
                  <label>Reason</label>
                  <input type="text" id="mp-adj-reason" maxlength="200"
                         placeholder="Crushed in transit" />
                </div>
                <button type="button" class="btn btn-outline btn-sm" id="mp-adj-post">Post</button>
              </div>
              <div id="mp-adj-msg" style="font-size:12px;margin-bottom:8px;"></div>
              <div id="mp-stock-list" style="max-height:260px;overflow:auto;"></div>
            </details>` : ''}

            <!-- Schedule / Controlled flag. This is a LEGAL control (it drives the
                 counselling popup and the BTC log) — not a merchandising category.
                 Category / Brand / Tags above are for that. -->
            <div class="form-group" style="background:var(--surface2);border-radius:var(--radius);padding:12px 14px;">
              <label style="font-weight:700;display:block;margin-bottom:8px;">
                Schedule / Dispensing Category
              </label>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                ${[
                  ['none',     'None (Regular)',                     '',        'Regular OTC product'],
                  ['btc',      '🟡 BTC — Schedule II',               '#856404', 'Patient name optional'],
                  ['btc_ctrl', '🟠 Controlled BTC',                  '#a04000', 'Patient name required'],
                ].map(([val, label, color, hint]) => `
                  <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;
                                font-size:13px;margin-bottom:6px;">
                    <input type="radio" name="mp-schedule" value="${val}"
                      ${(p?.schedule_flag||'none')===val?'checked':''} style="margin-top:2px;" />
                    <span>
                      <span style="${color?`color:${color};font-weight:600;`:''}">${label}</span>
                      <span style="color:var(--text-muted);font-size:11px;margin-left:6px;">${hint}</span>
                    </span>
                  </label>`).join('')}
              </div>
              <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">
                BTC = sold without Rx, pharmacist counsels patient.
                Controlled BTC = same but patient name is mandatory for every sale.
              </div>
            </div>

            <label title="Restricted and prescription products cannot be synced.">
              <input type="checkbox" id="mp-shop" ${p?.sync_to_shop ? 'checked' : ''}
                ${p && !p.sync_to_shop && !DB.canSyncShopProduct(p, photoSource) ? 'disabled' : ''} />
              Sync to shop
            </label>
            <div id="mp-err" class="alert alert-danger" style="display:none;"></div>
          </div>
          <div class="modal-footer" style="justify-content:space-between;">
            <button class="btn btn-outline" id="mp-cancel">Cancel</button>
            <button class="btn btn-primary" id="mp-save">Save</button>
          </div>
        </div>`;

      document.body.appendChild(modal);
      const close = () => modal.remove();
      modal.querySelector('.modal-close').addEventListener('click', close);
      modal.querySelector('#mp-cancel').addEventListener('click', close);

      // Clicking a tag in "In use" appends it rather than making you retype it.
      modal.querySelectorAll('.mp-tag-add').forEach(btn => btn.addEventListener('click', () => {
        const input = modal.querySelector('#mp-tags');
        const have  = DB.splitTags(input.value).map(t => t.toLowerCase());
        const tag   = btn.dataset.tag;
        if (have.includes(tag.toLowerCase())) return;
        input.value = input.value.trim() ? `${input.value.replace(/,\s*$/, '')}, ${tag}` : tag;
        input.focus();
      }));

      /* Live margin. Falls back to the figures the card shows as placeholders,
         so a catalogue product with neither field filled still shows its real
         McKesson margin rather than a dash. */
      const fallbackCost  = isCatalog ? Number(p?.regular_unit_price || 0) : 0;
      const fallbackPrice = isCatalog ? Number(p?.suggested_retail  || 0) : 0;
      const updateMargin = () => {
        const el = modal.querySelector('#mp-margin');
        if (!el) return;
        const costRaw  = modal.querySelector('#mp-cost').value;
        const priceRaw = modal.querySelector('#mp-price').value;
        const cost  = costRaw  !== '' ? parseFloat(costRaw)  : fallbackCost;
        const price = priceRaw !== '' ? parseFloat(priceRaw) : fallbackPrice;
        if (!(price > 0) || !(cost > 0)) {
          el.textContent = '—';
          el.style.color = 'var(--text-muted)';
          return;
        }
        const diff = Tax.round2(price - cost);
        const pctN = Math.round((diff / price) * 100);
        el.textContent = `${Tax.fmt(diff)} · ${pctN}%`;
        el.style.color = diff < 0 ? 'var(--danger)' : 'var(--success)';
      };
      /* Says plainly whether the sale is running TODAY, so nobody sets one up
         and assumes it is live when the dates say otherwise. */
      const updateSaleStatus = () => {
        const el = modal.querySelector('#mp-sale-status');
        if (!el) return;
        const sp    = parseFloat(modal.querySelector('#mp-sale-price').value);
        const start = modal.querySelector('#mp-sale-start').value;
        const end   = modal.querySelector('#mp-sale-end').value;
        if (!(sp > 0)) {
          el.textContent = 'No promotion — the selling price above is charged.';
          el.style.color = 'var(--text-muted)';
          return;
        }
        if (end && start && end < start) {
          el.textContent = '⚠ The end date is before the start date — this sale will never run.';
          el.style.color = 'var(--danger)';
          return;
        }
        const live = DB.saleIsActive({ sale_price: sp, sale_start: start, sale_end: end });
        if (live) {
          el.textContent = `✓ Running today — ${Tax.fmt(sp)} will be charged${end ? `, until ${end}` : ' until you remove it'}.`;
          el.style.color = 'var(--success)';
        } else if (start && !end) {
          el.textContent = `Scheduled — starts ${start}.`;
          el.style.color = 'var(--text-muted)';
        } else if (end && end < (new Date()).toISOString().slice(0,10)) {
          el.textContent = `Finished on ${end} — the normal price is being charged.`;
          el.style.color = 'var(--text-muted)';
        } else {
          el.textContent = `Scheduled — ${start || 'any time'} to ${end || 'no end date'}.`;
          el.style.color = 'var(--text-muted)';
        }
      };
      ['#mp-cost', '#mp-price'].forEach(sel =>
        modal.querySelector(sel).addEventListener('input', updateMargin));
      ['#mp-sale-price', '#mp-sale-start', '#mp-sale-end'].forEach(sel =>
        modal.querySelector(sel).addEventListener('input', updateSaleStatus));
      updateMargin();
      updateSaleStatus();

      if (hero) {
        const keyInput = modal.querySelector('#mp-hero-key');
        const message = modal.querySelector('#mp-hero-status');
        const runHero = modal.querySelector('#mp-hero-run');
        const resetHero = modal.querySelector('#mp-hero-reset');
        const rotate = modal.querySelector('#mp-photo-rotate');
        let photoBase = photo;
        let quarterTurns = 0;
        const image = modal.querySelector('#mp-photo');
        const saveProduct = modal.querySelector('#mp-save');
        const saveKey = modal.querySelector('#mp-hero-key-save');
        const removeKey = modal.querySelector('#mp-hero-key-remove');
        const request = async (action, value) => {
          if (!Auth.isAdmin()) return { error: 'Sign in as an administrator.' };
          try {
            return await hero(action, value);
          } catch {
            return { error: 'The product photo service is unavailable.' };
          }
        };
        const credential = async (action, key) => {
          saveKey.disabled = removeKey.disabled = true;
          const result = await request(action, key);
          message.textContent = result.error || (result.configured ? 'Encrypted API key saved.' : 'No API key saved.');
          saveKey.disabled = removeKey.disabled = false;
        };
        saveKey.onclick = () => {
          const key = keyInput.value.trim();
          keyInput.value = '';
          credential('save-key', key);
        };
        removeKey.onclick = () => credential('remove');
        if (resetHero) resetHero.onclick = () => {
          draftPhoto = null;
          photoBase = photo;
          quarterTurns = 0;
          image.src = `data:image/jpeg;base64,${photo}`;
          resetHero.hidden = true;
          message.textContent = 'Preview discarded.';
        };
        const setPhotoBusy = busy => {
          runHero.disabled = rotate.disabled = resetHero.disabled = saveProduct.disabled = busy;
        };
        if (rotate) rotate.onclick = async () => {
          setPhotoBusy(true);
          try {
            const original = await Photo.decode(photoBase);
            const turns = (quarterTurns + 1) % 4;
            let rotated = photoBase;
            if (turns) {
              const canvas = document.createElement('canvas');
              const width = original.naturalWidth;
              const height = original.naturalHeight;
              canvas.width = turns % 2 ? height : width;
              canvas.height = turns % 2 ? width : height;
              const context = canvas.getContext('2d');
              context.translate(canvas.width / 2, canvas.height / 2);
              context.rotate(turns * Math.PI / 2);
              context.drawImage(original, -width / 2, -height / 2);
              rotated = Photo.encode(canvas);
            }
            quarterTurns = turns;
            draftPhoto = rotated === photo ? null : rotated;
            image.src = `data:image/jpeg;base64,${rotated}`;
            resetHero.hidden = !draftPhoto;
            message.textContent = draftPhoto ? 'Click Save to keep this photo.' : 'Original orientation restored.';
          } catch {
            message.textContent = 'Could not rotate this photo.';
          } finally {
            setPhotoBusy(false);
          }
        };
        if (runHero) runHero.onclick = async () => {
          setPhotoBusy(true);
          message.textContent = 'Generating preview…';
          const result = await request('generate', draftPhoto || photo);
          setPhotoBusy(false);
          if (result.error) {
            message.textContent = result.error;
            return;
          }
          draftPhoto = photoBase = result.photo;
          quarterTurns = 0;
          image.src = `data:image/jpeg;base64,${draftPhoto}`;
          resetHero.hidden = false;
          message.textContent = 'Check the packaging and label, then click Save to keep this photo.';
        };
      }

      /* Stock movements. Out-types are entered as a plain count of units and
         the LEDGER applies the sign from the type (gotcha 19b) — a form that
         asks for "-2" is a form somebody eventually types "2" into. */
      const stockList = modal.querySelector('#mp-stock-list');
      if (stockList) {
        const qtyEl = modal.querySelector('#mp-qty');
        const msgEl = modal.querySelector('#mp-adj-msg');
        const renderStock = () => {
          const rows = DB.getStockHistory(photoSource, photoId, { limit: 100 });
          if (!rows.length) {
            stockList.innerHTML = `<div style="color:var(--text-muted);font-size:12px;">
              No movements recorded yet.</div>`;
            return;
          }
          stockList.innerHTML = `<table class="table" style="font-size:12px;">
            <thead><tr><th>When</th><th>Movement</th><th style="text-align:right;">Change</th>
              <th style="text-align:right;">On hand</th><th>Reason</th><th>By</th></tr></thead>
            <tbody>${rows.map(r => `<tr>
              <td style="white-space:nowrap;">${esc(String(r.entry_date).replace('T', ' ').slice(0, 16))}</td>
              <td>${esc(DB.stockLabel(r.entry_type))}${r.ref ? ` <span style="color:var(--text-muted);">${esc(String(r.ref))}</span>` : ''}</td>
              <td style="text-align:right;color:${r.qty > 0 ? 'var(--success)' : r.qty < 0 ? 'var(--danger)' : 'var(--text-muted)'};">
                ${r.entry_type === 'count' ? `counted ${r.counted_qty} vs ${r.expected_qty}`
                  : `${r.qty > 0 ? '+' : ''}${r.qty}`}</td>
              <td style="text-align:right;">${r.balance_after ?? ''}</td>
              <td>${esc(r.reason || r.note || '')}</td>
              <td>${esc(r.staff_name || '')}</td>
            </tr>`).join('')}</tbody></table>`;
        };
        renderStock();
        modal.querySelector('#mp-adj-post').addEventListener('click', () => {
          const type   = modal.querySelector('#mp-adj-type').value;
          const units  = parseFloat(modal.querySelector('#mp-adj-qty').value);
          const reason = modal.querySelector('#mp-adj-reason').value.trim();
          msgEl.style.color = 'var(--danger)';
          if (!Number.isFinite(units) || units === 0) { msgEl.textContent = 'Enter the number of units.'; return; }
          if (type === 'edit' && !reason) { msgEl.textContent = 'A manual correction needs a reason.'; return; }
          try {
            DB.postStock({ source: photoSource, product_id: photoId, entry_type: type,
              qty: units, reason: reason || null, staff_name: Auth.current()?.name || null });
          } catch (e) { msgEl.textContent = e.message; return; }
          DB.logEvent(Auth.current()?.name, 'STOCK_ADJUST',
            `${photoSource} ${photoId}: ${DB.stockLabel(type)} ${units}${reason ? ' — ' + reason : ''}`);
          /* Keep the figure on the form in step with the ledger, or Save would
             post the pre-adjustment number back as a second correction. */
          const now = DB.getStockSummary(photoSource, photoId);
          if (qtyEl) qtyEl.value = now.onHand;
          if (p) p.qty_on_hand = now.onHand;
          modal.querySelector('#mp-adj-qty').value = '';
          modal.querySelector('#mp-adj-reason').value = '';
          msgEl.style.color = 'var(--success)';
          msgEl.textContent = `Posted. On hand is now ${now.onHand}.`;
          renderStock();
        });
      }

      modal.querySelector('#mp-save').addEventListener('click', () => {
        const errEl    = modal.querySelector('#mp-err');
        if (draftPhoto && (!Auth.isAdmin() || DB.getProductPhoto(photoSource, photoId) !== photo)) {
          errEl.style.display = 'block';
          errEl.textContent = 'The photo changed or your session ended. Reopen the product before saving.';
          return;
        }
        const priceVal = modal.querySelector('#mp-price').value;
        const price    = priceVal !== '' ? parseFloat(priceVal) : null;
        const costVal  = modal.querySelector('#mp-cost').value;
        const unitCost = costVal !== '' ? parseFloat(costVal) : null;
        const salePriceVal = modal.querySelector('#mp-sale-price').value;
        const salePrice    = salePriceVal !== '' ? parseFloat(salePriceVal) : null;
        const saleStart    = modal.querySelector('#mp-sale-start').value || null;
        const saleEnd      = modal.querySelector('#mp-sale-end').value || null;
        if (salePrice != null && saleStart && saleEnd && saleEnd < saleStart) {
          errEl.style.display = 'block';
          errEl.textContent = 'The promotion end date is before its start date.';
          return;
        }
        const qty      = modal.querySelector('#mp-qty').value !== '' ? parseFloat(modal.querySelector('#mp-qty').value) : null;
        const threshold= modal.querySelector('#mp-threshold').value !== '' ? parseFloat(modal.querySelector('#mp-threshold').value) : null;
        const gst      = modal.querySelector('#mp-gst').checked;
        const pst      = modal.querySelector('#mp-pst').checked;
        const location     = modal.querySelector('#mp-location').value.trim();
        const notes        = modal.querySelector('#mp-notes').value.trim();
        const category     = modal.querySelector('#mp-category').value.trim();
        const brand        = modal.querySelector('#mp-brand').value.trim();
        const tags         = modal.querySelector('#mp-tags').value.trim();
        const sku          = modal.querySelector('#mp-sku').value.trim();
        const scheduleFlag = modal.querySelector('input[name="mp-schedule"]:checked')?.value || 'none';
        const scheduleSave = scheduleFlag === 'none' ? null : scheduleFlag;
        const syncToShop = modal.querySelector('#mp-shop').checked;
        const shopCandidate = { ...p, schedule_flag: scheduleSave, notes, location, category,
          description: modal.querySelector('#mp-desc').value.trim() || p?.description };
        if (syncToShop && !DB.canSyncShopProduct(shopCandidate, photoSource)) {
          errEl.style.display = 'block';
          errEl.textContent = 'Clear Sync to shop for this restricted product.';
          return;
        }
        let savedProductId = photoId;

        if (isCatalog) {
          const desc = modal.querySelector('#mp-desc').value.trim();
          const upc  = modal.querySelector('#mp-upc').value.trim();
          DB.updateCatalogProduct(p.product_id, {
            description: desc || p.description, upc_unit: upc || null,
            price_override: price, unit_cost: unitCost,
            sale_price: salePrice, sale_start: saleStart, sale_end: saleEnd,
            gst_applicable: gst, pst_applicable: pst,
            qty_threshold: threshold, location, notes,
            schedule_flag: scheduleSave,
            category, brand, tags,
          });
        } else {
          const desc = modal.querySelector('#mp-desc').value.trim();
          const upc  = modal.querySelector('#mp-upc').value.trim();
          if (!desc) { errEl.style.display='block'; errEl.textContent='Description is required.'; return; }
          if (p) {
            DB.updateCustomProduct(p.custom_product_id, {
              description: desc, upc, price: price ?? 0, unit_cost: unitCost,
              sale_price: salePrice, sale_start: saleStart, sale_end: saleEnd,
              gst_applicable: gst, pst_applicable: pst,
              qty_threshold: threshold, location, notes,
              schedule_flag: scheduleSave,
              sku, category, brand, tags,
            });
          } else {
            // Before 1.4.17 this passed none of qty / threshold / location / notes,
            // so anything typed into those boxes on ADD was silently discarded.
            savedProductId = DB.saveCustomProduct({ description: desc, upc, price: price ?? 0, unit_cost: unitCost,
              sale_price: salePrice, sale_start: saleStart, sale_end: saleEnd,
              gst_applicable: gst, pst_applicable: pst, created_by: Auth.current()?.name,
              qty_on_hand: qty, qty_threshold: threshold, location, notes,
              schedule_flag: scheduleSave,
              sku, category, brand, tags });
          }
        }
        /* Stock is a ledger MOVEMENT, not a field (2.1.55). The update calls
           above no longer write qty_on_hand, so a new figure typed here posts
           a signed correction instead — the history then says who changed the
           number and by how much, which is the whole point of the ledger.
           A new product's figure becomes its opening balance inside
           DB.saveCustomProduct. */
        if (p && qty !== null && qty !== undefined && qty !== '') {
          const before = p.qty_on_hand ?? 0;
          const after  = Number(qty);
          if (Number.isFinite(after) && after !== before) {
            try {
              DB.postStock({ source: photoSource, product_id: savedProductId,
                entry_type: 'edit', qty: after - before,
                reason: 'Changed on the product card',
                staff_name: Auth.current()?.name || null });
            } catch (e) {
              errEl.style.display = 'block';
              errEl.textContent = 'Stock was not changed: ' + e.message;
              return;
            }
          }
        }
        DB.setShopProduct(photoSource, savedProductId, syncToShop);
        if (draftPhoto) {
          DB.run('INSERT OR REPLACE INTO product_photos (source, product_id, jpeg) VALUES (?,?,?)',
            [photoSource, photoId, draftPhoto]);
          DB.logEvent(Auth.current()?.name, 'PRODUCT_PHOTO_UPDATE', `${photoSource} product ${photoId}`);
        }
        close();
        refreshFacets();
        renderList();
      });

      modal.querySelector('#mp-desc').focus();
    };

    /* Exports EVERY row matching the current filters, not just the page on
       screen — a price list with 50 of 312 rows in it is a trap. */
    const exportCSV = () => {
      const opts = { ...productFilters(), pageSize: 1000000, page: 1 };
      const customs = DB.queryCustomProducts(opts).rows;
      const catalog = DB.queryCatalogProducts(opts).rows;
      const line = (p, source) => {
        const eff    = DB.effectivePrice(p);
        const cost   = p.unit_cost ?? (source === 'catalog' ? p.regular_unit_price : null);
        const margin = (eff.price > 0 && cost > 0) ? Tax.round2(eff.price - cost) : '';
        return [
          source === 'catalog' ? 'Catalogue' : 'Custom',
          source === 'catalog' ? (p.mckesson_item_no || '') : (p.sku || ''),
          p.description, p.brand || '', p.category || '', p.tags || '',
          source === 'catalog' ? (p.upc_unit || p.gtin_unit || '') : (p.upc || ''),
          cost ?? '', eff.regular, eff.isSale ? eff.price : '',
          p.sale_start || '', p.sale_end || '', margin,
          p.gst_applicable ? 'Y' : 'N', p.pst_applicable ? 'Y' : 'N',
          p.qty_on_hand ?? '', p.qty_threshold ?? '', p.location || '',
          p.schedule_flag || '', p.notes || '',
        ];
      };
      const rows = [
        ['Source','Item #','Description','Brand','Category','Tags','UPC','Cost','Price',
         'Sale Price','Sale Starts','Sale Ends','Margin','GST','PST','Qty on Hand',
         'Reorder Threshold','Location','Schedule','Notes'],
        ...customs.map(p => line(p, 'custom')),
        ...catalog.map(p => line(p, 'catalog')),
      ];
      const csv = rows.map(r => r.map(v => `"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');
      _downloadBlob(new Blob([csv], { type: 'text/csv' }), `products_export_${_dateStr()}.csv`);
    };

    const lowCount = DB.getLowStockProducts().length;
    const tableHead = `
      <thead><tr>
        <th scope="col">Select</th><th>Item #</th><th>Description</th><th>Brand</th><th>Category</th><th>UPC</th><th>Price</th>
        <th style="text-align:center;">GST</th><th style="text-align:center;">PST</th>
        <th style="text-align:center;">On Hand</th><th style="text-align:center;">Thr.</th>
        <th>Location</th><th></th>
      </tr></thead>`;

    content.innerHTML = `
      <div class="settings-section">
        <h3>Products</h3>
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px;flex-wrap:wrap;">
          <input type="text" id="prod-search" placeholder="Search name, item #, UPC, DIN or brand…" style="flex:1;min-width:220px;" />
          <button class="btn btn-primary btn-sm" id="btn-add-product">+ Add Custom</button>
          <button class="btn btn-outline btn-sm" id="btn-export-products">&#8659; Export CSV</button>
        </div>
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap;">
          <select id="prod-filter" style="width:170px;">
            <option value="all">Any stock level</option>
            <option value="negative">Negative stock only</option>
            <option value="low">Low / Out of stock ${lowCount>0?`(${lowCount})`:''}</option>
          </select>
          <select id="prod-category" style="width:170px;"><option value="">All categories</option></select>
          <select id="prod-brand"    style="width:170px;"><option value="">All brands</option></select>
          <select id="prod-tag"      style="width:150px;"><option value="">All tags</option></select>
          <select id="prod-photos" aria-label="Product photos">
            <option value="">Any photo status</option>
            <option value="with">With a photo</option>
            <option value="without">Without a photo</option>
          </select>
          <label><input type="checkbox" id="prod-has-brand" /> Has a brand</label>
          <label><input type="checkbox" id="prod-has-tags" /> Has tags</label>
          <span style="flex:1;"></span>
          <label style="font-size:12px;color:var(--text-muted);display:flex;align-items:center;gap:6px;">
            Per page
            <select id="prod-pagesize" style="width:80px;">
              ${PAGE_SIZES.map(n => `<option value="${n}" ${n===state.pageSize?'selected':''}>${n}</option>`).join('')}
            </select>
          </label>
          <button class="btn btn-outline btn-sm" id="btn-clear-filters">Clear filters</button>
        </div>

        <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap;">
          <label><input type="checkbox" id="products-select-page" /> Select visible</label>
          <select id="products-bulk-action" aria-label="Bulk action">
            <option value="">Bulk actions</option>
            <option value="website">Push to website</option>
            <option value="website-remove">Remove from website</option>
            ${Auth.isAdmin() && window.electronAPI?.savePdfFile ? `
              <option value="google">Add to Google feed</option>
              <option value="google-remove">Remove individual Google opt-in</option>` : ''}
            ${Auth.isAdmin() && window.electronAPI?.heroShot ? '<option value="photo">Process photos with OpenAI</option>' : ''}
            <option value="delete">Delete custom products</option>
          </select>
          <button type="button" class="btn btn-outline btn-sm" id="products-bulk-apply">Apply</button>
          <span id="shop-bulk-status" role="status"></span>
        </div>
        ${lowCount > 0 ? `
          <div class="alert alert-warning" style="font-size:13px;margin-bottom:14px;">
            &#9888; <strong>${lowCount} product${lowCount!==1?'s':''}</strong> at or below reorder threshold.
            <a href="#" id="btn-show-low" style="margin-left:8px;">View low stock</a>
          </div>` : ''}

        <h4 style="font-size:13px;color:var(--text-muted);margin-bottom:6px;">Custom Products</h4>
        <div style="overflow-x:auto;margin-bottom:6px;">
          <table class="table" style="font-size:13px;">
            ${tableHead}
            <tbody id="custom-list"></tbody>
          </table>
        </div>
        <div id="custom-pager" style="margin-bottom:20px;"></div>

        <h4 style="font-size:13px;color:var(--text-muted);margin-bottom:6px;">
          McKesson Catalog — <span id="catalog-count">0</span> of
          ${DB.getProductCount().toLocaleString()} items shown
        </h4>
        <div style="overflow-x:auto;margin-bottom:6px;">
          <table class="table" style="font-size:13px;">
            ${tableHead}
            <tbody id="catalog-list"></tbody>
          </table>
        </div>
        <div id="catalog-pager"></div>

        <hr style="margin:22px 0 14px;" />
        <h4 style="font-size:13px;color:var(--text-muted);margin-bottom:8px;">Categories in use</h4>
        <div id="cat-manage" style="margin-bottom:6px;"></div>
        <div style="font-size:11px;color:var(--text-muted);">
          Add a category by typing it on any product. Renaming here changes every product that carries it.
        </div>
      </div>`;

    // Searching or filtering must return to page 1 — otherwise a narrower
    // filter leaves you on page 7 of 2 results and the table looks empty.
    const reset = () => { state.customPage = 1; state.catalogPage = 1; };

    content.querySelector('#prod-search').addEventListener('input', e => {
      state.term = e.target.value; reset(); renderList();
    });
    content.querySelector('#prod-filter').addEventListener('change', e => {
      state.filter = e.target.value; reset(); renderList();
    });
    content.querySelector('#prod-category').addEventListener('change', e => {
      state.category = e.target.value; reset(); renderList();
    });
    content.querySelector('#prod-brand').addEventListener('change', e => {
      state.brand = e.target.value; reset(); renderList();
    });
    content.querySelector('#prod-tag').addEventListener('change', e => {
      state.tag = e.target.value; reset(); renderList();
    });
    content.querySelector('#prod-photos').addEventListener('change', e => {
      state.photos = e.target.value; reset(); renderList();
    });
    content.querySelector('#prod-has-brand').addEventListener('change', e => {
      state.hasBrand = e.target.checked; reset(); renderList();
    });
    content.querySelector('#prod-has-tags').addEventListener('change', e => {
      state.hasTags = e.target.checked; reset(); renderList();
    });
    content.querySelector('#prod-pagesize').addEventListener('change', e => {
      state.pageSize = parseInt(e.target.value, 10) || 50; reset(); renderList();
    });
    content.querySelector('#btn-clear-filters').addEventListener('click', () => {
      state.term = ''; state.filter = 'all'; state.category = ''; state.brand = ''; state.tag = '';
      state.photos = ''; state.hasBrand = false; state.hasTags = false;
      content.querySelector('#prod-photos').value = '';
      content.querySelector('#prod-has-brand').checked = false;
      content.querySelector('#prod-has-tags').checked = false;
      content.querySelector('#prod-search').value = '';
      content.querySelector('#prod-filter').value = 'all';
      reset(); refreshFacets(); renderList();
    });
    const pageSelection = content.querySelector('#products-select-page');
    const bulkSelect = content.querySelector('#products-bulk-action');
    const bulkApply = content.querySelector('#products-bulk-apply');
    const bulkStatus = content.querySelector('#shop-bulk-status');
    pageSelection.onchange = () => {
      content.querySelectorAll('[data-shop-source]').forEach(box => { box.checked = pageSelection.checked; });
    };
    content.onchange = event => {
      if (event.target.matches('[data-shop-source]')) {
        const boxes = [...content.querySelectorAll('[data-shop-source]')];
        pageSelection.checked = boxes.every(box => box.checked);
      }
    };
    bulkApply.onclick = async () => {
      const action = bulkSelect.value;
      const selected = [...content.querySelectorAll('[data-shop-source]:checked')].map(box => ({
        source: box.dataset.shopSource, id: Number(box.dataset.shopId),
      }));
      if (!action || !selected.length) {
        bulkStatus.textContent = 'Select products and choose a bulk action.';
        return;
      }
      if (action === 'photo') {
        this._showBulkPhotoReview(selected, shown);
        return;
      }
      bulkApply.disabled = true;
      try {
        if (action === 'delete') {
          const custom = selected.filter(item => item.source === 'custom');
          if (!custom.length) { bulkStatus.textContent = 'Select at least one custom product to delete.'; return; }
          if (!confirm(`Delete ${custom.length} custom products and their saved photos?`)) return;
          for (const { id } of custom) DB.deleteCustomProduct(id);
          bulkStatus.textContent = `${custom.length} deleted. ${selected.length - custom.length} catalog products skipped.`;
          refreshFacets();
        } else if (action === 'google' || action === 'google-remove') {
          if (!Auth.isAdmin()) return;
          const adding = action === 'google';
          const count = selected.filter(({ source, id }) => DB.setGoogleProduct(source, id, adding)).length;
          const result = count ? await GoogleFeed.runNow({ allowEmpty: !adding }) : null;
          bulkStatus.textContent = `${count} updated, ${selected.length - count} skipped. ` +
            (result?.ok ? `Google feed written with ${result.rows} products.` : result?.error || '') +
            (adding ? '' : ' Category opt-ins still apply.');
        } else {
          const adding = action === 'website';
          const count = selected.filter(({ source, id }) => DB.setShopProduct(source, id, adding)).length;
          const result = count && window.electronAPI?.shopRequest ? await ShopSync.run({ manual: true }) : null;
          bulkStatus.textContent = `${count} updated, ${selected.length - count} skipped. ${result?.message || ''}`;
        }
        renderList();
      } catch {
        bulkStatus.textContent = 'The action did not finish. Check the product list and try again.';
      } finally {
        bulkApply.disabled = false;
      }
    };
    content.querySelector('#btn-add-product').addEventListener('click', () => showProductModal(null));
    content.querySelector('#btn-export-products').addEventListener('click', exportCSV);
    content.querySelector('#btn-show-low')?.addEventListener('click', e => {
      e.preventDefault();
      state.filter = 'low';
      content.querySelector('#prod-filter').value = 'low';
      reset(); renderList();
    });

    refreshFacets();
    renderList();
  }


  _renderStaff(content) {
    const allStaff = DB.getAllStaff();
    content.innerHTML = `
      <div class="settings-section">
        <h3>Staff Management</h3>
        <div style="overflow-x:auto;">
          <table class="table" style="font-size:13px;">
            <thead>
              <tr>
                <th>Name</th>
                <th>Emp ID</th>
                <th>Role</th>
                <th>Email</th>
                <th>Status</th>
                <th style="text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${allStaff.map(s => `
                <tr>
                  <td style="font-weight:600;">${s.name}</td>
                  <td style="font-family:monospace;font-size:12px;">${s.emp_id || '—'}</td>
                  <td><span class="badge badge-${s.role==='ADMIN'?'primary':s.role==='MANAGER'?'warning':'secondary'}" style="font-size:11px;">${Auth.roleLabel(s.role)}</span></td>
                  <td style="font-size:12px;">${s.email || '—'}</td>
                  <td><span class="badge badge-${s.active?'success':'danger'}" style="font-size:11px;">${s.active?'Active':'Inactive'}</span></td>
                  <td style="text-align:right;white-space:nowrap;">
                    <button class="btn btn-sm btn-outline" data-action="edit"       data-id="${s.staff_id}" style="margin-right:4px;">&#9998; Edit</button>
                    <button class="btn btn-sm btn-outline" data-action="pin"        data-id="${s.staff_id}" style="margin-right:4px;">Change PIN</button>
                    ${s.staff_id !== Auth.current()?.staff_id
                      ? `<button class="btn btn-sm btn-${s.active?'danger':'outline'}" data-action="${s.active?'deactivate':'reactivate'}" data-id="${s.staff_id}">${s.active?'Deactivate':'Reactivate'}</button>`
                      : '<span style="font-size:11px;color:var(--text-muted);">(you)</span>'}
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <hr style="margin:16px 0;" />
        <h4 style="margin-bottom:12px;font-size:14px;">Add New Staff</h4>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>Full Name <span style="color:var(--danger);">*</span></label>
            <input type="text" id="new-staff-name" placeholder="Full name" />
          </div>
          <div class="form-group">
            <label>Employee ID</label>
            <input type="text" id="new-staff-empid" placeholder="e.g. EMP-001" />
          </div>
          <div class="form-group">
            <label>PIN (4-8 digits) <span style="color:var(--danger);">*</span></label>
            <input type="password" id="new-staff-pin" placeholder="PIN" maxlength="8" inputmode="numeric" />
          </div>
          <div class="form-group">
            <label>Role</label>
            <select id="new-staff-role">
              <option value="CASHIER">Cashier</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <div class="form-group">
            <label>Email</label>
            <input type="email" id="new-staff-email" placeholder="staff@example.com" />
          </div>
        </div>
        <button class="btn btn-primary" id="btn-add-staff">Add Staff Member</button>
        <div id="staff-msg" style="margin-top:8px;font-size:13px;"></div>
      </div>`;

    content.querySelectorAll('[data-action="edit"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = allStaff.find(x => x.staff_id === parseInt(btn.dataset.id));
        if (s) this._showEditStaffModal(s);
      });
    });

    content.querySelectorAll('[data-action="deactivate"]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!confirm('Deactivate this staff member?')) return;
        DB.deactivateStaff(parseInt(btn.dataset.id));
        Audit.configChange(`Staff deactivated: ID ${btn.dataset.id}`);
        this._renderTab('staff');
      });
    });

    content.querySelectorAll('[data-action="reactivate"]').forEach(btn => {
      btn.addEventListener('click', () => {
        DB.reactivateStaff(parseInt(btn.dataset.id));
        Audit.configChange(`Staff reactivated: ID ${btn.dataset.id}`);
        this._renderTab('staff');
      });
    });

    content.querySelectorAll('[data-action="pin"]').forEach(btn => {
      btn.addEventListener('click', () => this._showChangePINModal(parseInt(btn.dataset.id)));
    });

    content.querySelector('#btn-add-staff').addEventListener('click', async () => {
      const name  = content.querySelector('#new-staff-name').value.trim();
      const pin   = content.querySelector('#new-staff-pin').value;
      const role  = content.querySelector('#new-staff-role').value;
      const empId = content.querySelector('#new-staff-empid').value.trim();
      const email = content.querySelector('#new-staff-email').value.trim();
      const msg   = content.querySelector('#staff-msg');
      msg.textContent = '';
      if (!name) { msg.textContent = 'Name required.'; msg.style.color='var(--danger)'; return; }
      if (!/^\d{4,8}$/.test(pin)) { msg.textContent = 'PIN must be 4-8 digits.'; msg.style.color='var(--danger)'; return; }
      const hashed = await Auth.hashPin(pin);
      const staffId = DB.createStaff(name, hashed, role);
      DB.updateStaff(staffId, { name, role, emp_id: empId||null, email: email||null });
      Audit.configChange(`Staff created: ${name} (${role})${empId?' EMP:'+empId:''}`);
      msg.textContent = `${name} added successfully.`;
      msg.style.color = 'var(--success)';
      this._renderTab('staff');
    });
  }

  _showEditStaffModal(s) {
    const sigMode  = s.signoff_mode || 'pin';
    let   sigDefaults = {};
    try { sigDefaults = JSON.parse(s.checklist_defaults || '{}') || {}; } catch(_) {}
    const eligible = (typeof Checklists !== 'undefined' && Checklists.eligibleDefaultItems)
      ? Checklists.eligibleDefaultItems() : [];

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal" style="max-width:520px;max-height:92vh;display:flex;flex-direction:column;">
        <div class="modal-header">
          <h3>&#9998; Edit Staff — ${s.name}</h3>
          <button class="modal-close">&times;</button>
        </div>
        <div class="modal-body" style="overflow-y:auto;">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group" style="grid-column:span 2;">
              <label>Full Name <span style="color:var(--danger);">*</span></label>
              <input id="es-name" type="text" value="${s.name}" />
            </div>
            <div class="form-group">
              <label>Employee ID</label>
              <input id="es-empid" type="text" value="${s.emp_id||''}" placeholder="e.g. EMP-001" />
            </div>
            <div class="form-group">
              <label>Role</label>
              <select id="es-role">
                <option value="CASHIER" ${s.role==='CASHIER' ?'selected':''}>Cashier</option>
                <option value="MANAGER" ${s.role==='MANAGER' ?'selected':''}>Manager</option>
                <option value="ADMIN"   ${s.role==='ADMIN'   ?'selected':''}>Admin</option>
              </select>
            </div>
            <div class="form-group">
              <label>Email</label>
              <input id="es-email" type="email" value="${s.email||''}" placeholder="staff@example.com" />
            </div>
            <div class="form-group">
              <label>Designation / Title <span style="font-weight:400;color:var(--text-muted);">(for name badge)</span></label>
              <input id="es-designation" type="text" value="${s.designation||''}" placeholder="e.g. Pharmacist, Pharmacy Assistant" />
            </div>
            <div class="form-group">
              <label>License # <span style="font-weight:400;color:var(--text-muted);">(pharmacists)</span></label>
              <input id="es-license" type="text" value="${s.license_number||''}" placeholder="e.g. 12345" />
            </div>
          </div>

          <hr style="margin:14px 0;border:none;border-top:1px solid var(--border);" />
          <div style="font-weight:700;font-size:13px;text-transform:uppercase;letter-spacing:.03em;color:var(--text-muted);margin-bottom:8px;">
            Pharmacist Sign-Off <span style="font-weight:400;text-transform:none;">(for SOD/EOD &amp; counselling sign-offs)</span>
          </div>

          <div class="form-group">
            <label>Saved Signature <span style="font-weight:400;color:var(--text-muted);">— draw once; stamped on sign-off documents</span></label>
            <div style="border:1px dashed var(--border);border-radius:var(--radius);background:#fff;">
              <canvas id="es-sig" style="width:100%;height:120px;display:block;touch-action:none;cursor:crosshair;"></canvas>
            </div>
            <div style="margin-top:6px;">
              <button type="button" class="btn btn-outline btn-sm" id="es-sig-clear">Clear</button>
              <span style="font-size:12px;color:var(--text-muted);margin-left:6px;">You won't redraw this each time — it's stored on the profile.</span>
            </div>
          </div>

          <div class="form-group">
            <label>Sign-off mode</label>
            <label style="display:flex;gap:8px;font-size:13px;align-items:flex-start;cursor:pointer;margin-bottom:4px;">
              <input type="radio" name="es-mode" value="tick" ${sigMode==='tick'?'checked':''} style="margin-top:2px;" />
              <span><b>Tick to attest</b> — fastest. Use when you're signed in as yourself.</span>
            </label>
            <label style="display:flex;gap:8px;font-size:13px;align-items:flex-start;cursor:pointer;">
              <input type="radio" name="es-mode" value="pin" ${sigMode!=='tick'?'checked':''} style="margin-top:2px;" />
              <span><b>Require my PIN</b> — enter your login PIN at sign-off. Use on a shared terminal.</span>
            </label>
          </div>

          <div class="form-group">
            <label>Always pre-check these routine items
              <span style="font-weight:400;color:var(--text-muted);">— regulatory items always start unchecked</span></label>
            <div style="max-height:170px;overflow:auto;border:1px solid var(--border);border-radius:var(--radius);padding:8px;">
              ${eligible.length ? eligible.map(it => `
                <label style="display:flex;gap:8px;font-size:12px;padding:3px 0;cursor:pointer;">
                  <input type="checkbox" class="es-default" data-id="${it.id}" ${sigDefaults[it.id]?'checked':''} />
                  <span>${it.label} <span style="color:var(--text-muted);">(${it.kind==='open'?'SOD':'EOD'})</span></span>
                </label>`).join('') : '<div style="font-size:12px;color:var(--text-muted);">No eligible items.</div>'}
            </div>
          </div>

          <div id="es-error" style="display:none;" class="alert alert-danger"></div>
        </div>
        <div class="modal-footer" style="justify-content:space-between;">
          <button class="btn btn-outline" id="es-cancel">Cancel</button>
          <button class="btn btn-success" id="es-save">Save Changes</button>
        </div>
      </div>`;

    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.modal-close').addEventListener('click', close);
    modal.querySelector('#es-cancel').addEventListener('click', close);
    modal.querySelector('#es-name').focus();

    // Signature pad
    const sigPad = (typeof SignaturePad !== 'undefined')
      ? SignaturePad.attach(modal.querySelector('#es-sig')) : null;
    if (sigPad && s.signature) setTimeout(() => sigPad.load(s.signature), 30);
    modal.querySelector('#es-sig-clear')?.addEventListener('click', () => sigPad && sigPad.clear());

    modal.querySelector('#es-save').addEventListener('click', () => {
      const name  = modal.querySelector('#es-name').value.trim();
      const errEl = modal.querySelector('#es-error');
      if (!name) { errEl.textContent = 'Name is required.'; errEl.style.display='block'; return; }

      const signature = sigPad ? (sigPad.toDataURL() || null) : (s.signature || null);
      const signoff_mode = (modal.querySelector('input[name="es-mode"]:checked')?.value) || 'pin';
      const defaults = {};
      modal.querySelectorAll('.es-default:checked').forEach(c => { defaults[c.dataset.id] = true; });

      DB.updateStaff(s.staff_id, {
        name,
        role:           modal.querySelector('#es-role').value,
        emp_id:         modal.querySelector('#es-empid').value.trim() || null,
        email:          modal.querySelector('#es-email').value.trim() || null,
        designation:    modal.querySelector('#es-designation').value.trim() || null,
        license_number: modal.querySelector('#es-license').value.trim() || null,
        signature,
        signoff_mode,
        checklist_defaults: JSON.stringify(defaults),
      });
      Audit.configChange(`Staff updated: ${name} (ID ${s.staff_id})`);
      close();
      this._renderTab('staff');
    });
  }

  _showChangePINModal(staffId) {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal" style="max-width:360px;">
        <div class="modal-header"><h3>Change PIN</h3><button class="modal-close">&times;</button></div>
        <div class="modal-body">
          <div class="form-group">
            <label>New PIN (4-8 digits)</label>
            <input type="password" id="new-pin" placeholder="New PIN" maxlength="8" inputmode="numeric" />
          </div>
          <div class="form-group">
            <label>Confirm PIN</label>
            <input type="password" id="new-pin2" placeholder="Repeat PIN" maxlength="8" inputmode="numeric" />
          </div>
          <div id="cp-err" class="login-error"></div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" id="cp-cancel">Cancel</button>
          <button class="btn btn-primary" id="cp-save">Update PIN</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const close = () => document.body.removeChild(modal);
    modal.querySelector('.modal-close').addEventListener('click', close);
    modal.querySelector('#cp-cancel').addEventListener('click', close);
    modal.querySelector('#cp-save').addEventListener('click', async () => {
      const pin  = modal.querySelector('#new-pin').value;
      const pin2 = modal.querySelector('#new-pin2').value;
      const err  = modal.querySelector('#cp-err');
      if (!/^\d{4,8}$/.test(pin)) { err.textContent = 'PIN must be 4-8 digits.'; return; }
      if (pin !== pin2)            { err.textContent = 'PINs do not match.'; return; }
      const hashed = await Auth.hashPin(pin);
      DB.updateStaffPin(staffId, hashed);
      Audit.configChange(`PIN changed for staff ID ${staffId}`);
      close();
    });
  }

  async _renderQuickActions(content) {
    const COLOR_OPTIONS = [
      { value: 'default', label: 'Grey',   bg: '#e9ecef', fg: '#212529' },
      { value: 'blue',    label: 'Blue',   bg: '#0d6efd', fg: '#fff'    },
      { value: 'green',   label: 'Green',  bg: '#198754', fg: '#fff'    },
      { value: 'orange',  label: 'Orange', bg: '#fd7e14', fg: '#fff'    },
      { value: 'red',     label: 'Red',    bg: '#dc3545', fg: '#fff'    },
    ];

    const loadActions = async () => {
      const raw = await Config.get('quick_actions_json');
      try { return raw ? JSON.parse(raw) : []; } catch(e) { return []; }
    };
    const saveActions = async acts => Config.set('quick_actions_json', JSON.stringify(acts));
    const colorStyle  = c => {
      const opt = COLOR_OPTIONS.find(o => o.value === c) || COLOR_OPTIONS[0];
      return `background:${opt.bg};color:${opt.fg};`;
    };

    const renderList = async () => {
      const actions = await loadActions();
      const tbody = content.querySelector('#qa-list');
      if (!tbody) return;

      const discountDetail = a => {
        if (a.type !== 'discount') return '—';
        const val = a.discount_type === 'percent'
          ? `${a.discount_value}%` : Tax.fmt(a.discount_value || 0);
        const scope = a.discount_applies === 'last_item' ? 'last item' : 'cart';
        return `${val} off ${scope}${!a.discount_value ? ' (ask)' : ''}`;
      };

      tbody.innerHTML = actions.length === 0
        ? '<tr><td colspan="6" class="text-muted" style="padding:12px;">No quick actions yet. Add one below.</td></tr>'
        : actions.map((a, idx) => `
            <tr>
              <td>
                <span style="display:inline-block;padding:4px 12px;border-radius:6px;font-size:12px;
                             font-weight:600;${colorStyle(a.color)}">${a.label}</span>
              </td>
              <td style="font-size:11px;">
                <span style="padding:2px 7px;border-radius:4px;font-weight:600;
                  background:${a.type==='discount'?'rgba(220,53,69,.1)':'rgba(13,110,253,.1)'};
                  color:${a.type==='discount'?'var(--danger)':'var(--primary)'};">
                  ${a.type === 'discount' ? 'Discount' : 'Product'}
                </span>
              </td>
              <td style="font-size:13px;">${a.type === 'discount' ? discountDetail(a) : (a.description || a.label)}</td>
              <td>${a.type === 'discount' ? '—' : Tax.fmt(a.price || 0)}</td>
              <td style="font-size:12px;color:var(--text-muted);">
                ${a.type === 'discount' ? '—' : [a.gst ? 'GST' : '', a.pst ? 'PST' : ''].filter(Boolean).join(' ') || '—'}
              </td>
              <td style="white-space:nowrap;">
                <button class="btn btn-sm btn-outline" data-action="edit-qa" data-idx="${idx}">Edit</button>
                <button class="btn btn-sm btn-danger"  data-action="del-qa"  data-idx="${idx}" style="margin-left:4px;">Del</button>
              </td>
            </tr>`).join('');

      tbody.querySelectorAll('[data-action="del-qa"]').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this quick action button?')) return;
          const acts = await loadActions();
          acts.splice(parseInt(btn.dataset.idx), 1);
          await saveActions(acts);
          renderList();
        });
      });
      tbody.querySelectorAll('[data-action="edit-qa"]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const acts = await loadActions();
          showModal(acts[parseInt(btn.dataset.idx)], parseInt(btn.dataset.idx));
        });
      });
    };

    const showModal = (existing = null, editIdx = -1) => {
      const selColor   = existing?.color || 'default';
      const selType    = existing?.type  || 'product';
      const discType   = existing?.discount_type   || 'flat';
      const discApply  = existing?.discount_applies || 'cart';
      const discVal    = existing?.discount_value ?? '';

      const modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal" style="max-width:460px;">
          <div class="modal-header">
            <h3>${existing ? 'Edit' : 'Add'} Quick Action</h3>
            <button class="modal-close">&times;</button>
          </div>
          <div class="modal-body">

            <!-- Type toggle -->
            <div class="form-group">
              <label>Type</label>
              <div style="display:flex;gap:8px;margin-top:6px;">
                <label style="cursor:pointer;flex:1;">
                  <input type="radio" name="qa-type" value="product" ${selType==='product'?'checked':''} style="display:none;" />
                  <span class="qa-type-opt" data-val="product"
                    style="display:block;text-align:center;padding:8px;border-radius:6px;font-size:13px;font-weight:600;
                           border:2px solid ${selType==='product'?'var(--primary)':'var(--border)'};
                           background:${selType==='product'?'rgba(13,110,253,.08)':'var(--surface2)'};
                           color:${selType==='product'?'var(--primary)':'var(--text-muted)'};transition:all .15s;">
                    Product / Service
                  </span>
                </label>
                <label style="cursor:pointer;flex:1;">
                  <input type="radio" name="qa-type" value="discount" ${selType==='discount'?'checked':''} style="display:none;" />
                  <span class="qa-type-opt" data-val="discount"
                    style="display:block;text-align:center;padding:8px;border-radius:6px;font-size:13px;font-weight:600;
                           border:2px solid ${selType==='discount'?'var(--danger)':'var(--border)'};
                           background:${selType==='discount'?'rgba(220,53,69,.08)':'var(--surface2)'};
                           color:${selType==='discount'?'var(--danger)':'var(--text-muted)'};transition:all .15s;">
                    Discount
                  </span>
                </label>
              </div>
            </div>

            <!-- Button label (always shown) -->
            <div class="form-group">
              <label>Button Label <span style="font-weight:400;color:var(--text-muted);">(max 18 chars)</span></label>
              <input type="text" id="qa-label" value="${existing?.label || ''}"
                     placeholder="e.g. Senior 10%" maxlength="18" />
            </div>

            <!-- Product fields -->
            <div id="qa-product-fields">
              <div class="form-group">
                <label>Description <span style="font-weight:400;color:var(--text-muted);">(shown on receipt)</span></label>
                <input type="text" id="qa-desc" value="${existing?.description || ''}"
                       placeholder="e.g. Vitamin C 500mg 100 ct" />
              </div>
              <div class="form-group">
                <label>Price <span style="font-weight:400;color:var(--text-muted);">(leave 0 to ask at time of sale)</span></label>
                <input type="number" id="qa-price" value="${existing?.price ?? ''}"
                       step="0.01" min="0" placeholder="0.00" style="max-width:160px;" />
              </div>
              <div style="display:flex;gap:20px;margin-bottom:14px;">
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="qa-gst" ${existing?.gst ? 'checked' : ''} /> GST applicable
                </label>
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="qa-pst" ${existing?.pst ? 'checked' : ''} /> PST applicable
                </label>
              </div>
            </div>

            <!-- Discount fields -->
            <div id="qa-discount-fields" style="display:none;">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
                <div class="form-group" style="margin:0;">
                  <label>Discount Type</label>
                  <select id="qa-disc-type" style="margin-top:6px;">
                    <option value="flat"    ${discType==='flat'   ?'selected':''}>Flat Amount ($)</option>
                    <option value="percent" ${discType==='percent'?'selected':''}>Percentage (%)</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label>Apply To</label>
                  <select id="qa-disc-applies" style="margin-top:6px;">
                    <option value="cart"      ${discApply==='cart'     ?'selected':''}>Whole cart</option>
                    <option value="last_item" ${discApply==='last_item'?'selected':''}>Last item added</option>
                  </select>
                </div>
              </div>
              <div class="form-group">
                <label id="qa-disc-val-label">Amount ($) <span style="font-weight:400;color:var(--text-muted);">(leave 0 to ask at time of sale)</span></label>
                <input type="number" id="qa-disc-value" step="0.01" min="0"
                       value="${discVal}" placeholder="0" style="max-width:160px;" />
              </div>
              <div style="background:rgba(220,53,69,.06);border:1px solid rgba(220,53,69,.2);
                          border-radius:6px;padding:10px 12px;font-size:12px;color:var(--text-muted);">
                Discounts are added as negative line items on the cart. They do not affect tax calculations.
              </div>
            </div>

            <!-- Color picker (always shown) -->
            <hr style="margin:14px 0;" />
            <div class="form-group">
              <label>Button Color</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
                ${COLOR_OPTIONS.map(opt => `
                  <label style="cursor:pointer;" title="${opt.label}">
                    <input type="radio" name="qa-color" value="${opt.value}"
                           ${selColor === opt.value ? 'checked' : ''} style="display:none;" />
                    <span class="qa-color-swatch"
                          style="display:inline-block;padding:7px 16px;border-radius:6px;font-size:13px;
                                 font-weight:600;background:${opt.bg};color:${opt.fg};
                                 border:3px solid ${selColor === opt.value ? '#0d6efd' : 'transparent'};
                                 transition:border-color .15s;">
                      ${opt.label}
                    </span>
                  </label>`).join('')}
              </div>
            </div>
            <div id="qa-preview" style="margin-top:4px;">
              <label style="font-size:12px;color:var(--text-muted);">Preview</label>
              <div style="margin-top:4px;">
                <span id="qa-preview-btn" style="display:inline-block;padding:8px 18px;border-radius:6px;
                      font-size:13px;font-weight:600;${colorStyle(selColor)}">
                  ${existing?.label || 'Button'}
                </span>
              </div>
            </div>
            <div id="qa-err" class="alert alert-danger" style="display:none;margin-top:10px;"></div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline" id="qa-cancel">Cancel</button>
            <button class="btn btn-primary" id="qa-save">Save Button</button>
          </div>
        </div>`;
      document.body.appendChild(modal);

      // Show/hide product vs discount fields
      const applyTypeUI = (type) => {
        modal.querySelector('#qa-product-fields').style.display  = type === 'product'  ? '' : 'none';
        modal.querySelector('#qa-discount-fields').style.display = type === 'discount' ? '' : 'none';
        modal.querySelectorAll('.qa-type-opt').forEach(span => {
          const isActive = span.dataset.val === type;
          const isDisc   = span.dataset.val === 'discount';
          span.style.borderColor  = isActive ? (isDisc ? 'var(--danger)' : 'var(--primary)') : 'var(--border)';
          span.style.background   = isActive ? (isDisc ? 'rgba(220,53,69,.08)' : 'rgba(13,110,253,.08)') : 'var(--surface2)';
          span.style.color        = isActive ? (isDisc ? 'var(--danger)' : 'var(--primary)') : 'var(--text-muted)';
        });
        modal.querySelector('#qa-label').placeholder = type === 'discount' ? 'e.g. Senior 10%' : 'e.g. Vitamin C';
      };
      applyTypeUI(selType);
      modal.querySelectorAll('[name="qa-type"]').forEach(r =>
        r.addEventListener('change', () => applyTypeUI(r.value)));

      // Update discount value label when type changes
      const discTypeEl = modal.querySelector('#qa-disc-type');
      const discValLbl = modal.querySelector('#qa-disc-val-label');
      discTypeEl.addEventListener('change', () => {
        discValLbl.childNodes[0].textContent =
          discTypeEl.value === 'percent' ? 'Percentage (%) ' : 'Amount ($) ';
      });

      // Live preview
      const preview = modal.querySelector('#qa-preview-btn');
      const updatePreview = () => {
        const color = modal.querySelector('[name="qa-color"]:checked')?.value || 'default';
        const label = modal.querySelector('#qa-label').value.trim() || 'Button';
        const opt   = COLOR_OPTIONS.find(o => o.value === color) || COLOR_OPTIONS[0];
        preview.style.cssText = `display:inline-block;padding:8px 18px;border-radius:6px;
          font-size:13px;font-weight:600;background:${opt.bg};color:${opt.fg};`;
        preview.textContent = label;
        modal.querySelectorAll('[name="qa-color"]').forEach(r => {
          const sw = r.parentElement.querySelector('.qa-color-swatch');
          sw.style.borderColor = r.checked ? '#0d6efd' : 'transparent';
        });
      };
      modal.querySelectorAll('[name="qa-color"]').forEach(r => r.addEventListener('change', updatePreview));
      modal.querySelector('#qa-label').addEventListener('input', updatePreview);

      const close = () => modal.remove();
      modal.querySelector('.modal-close').addEventListener('click', close);
      modal.querySelector('#qa-cancel').addEventListener('click', close);
      modal.querySelector('#qa-save').addEventListener('click', async () => {
        const label  = modal.querySelector('#qa-label').value.trim();
        const color  = modal.querySelector('[name="qa-color"]:checked')?.value || 'default';
        const type   = modal.querySelector('[name="qa-type"]:checked')?.value || 'product';
        const errEl  = modal.querySelector('#qa-err');
        if (!label) { errEl.style.display = 'block'; errEl.textContent = 'Button label is required.'; return; }

        let entry;
        if (type === 'discount') {
          const disc_type   = modal.querySelector('#qa-disc-type').value;
          const disc_applies= modal.querySelector('#qa-disc-applies').value;
          const disc_value  = parseFloat(modal.querySelector('#qa-disc-value').value) || 0;
          entry = { id: existing?.id || `qa_${Date.now()}`, label, color, type: 'discount',
                    discount_type: disc_type, discount_applies: disc_applies, discount_value: disc_value };
        } else {
          const desc  = modal.querySelector('#qa-desc').value.trim();
          const price = parseFloat(modal.querySelector('#qa-price').value) || 0;
          const gst   = modal.querySelector('#qa-gst').checked;
          const pst   = modal.querySelector('#qa-pst').checked;
          entry = { id: existing?.id || `qa_${Date.now()}`, label, description: desc || label,
                    price, gst, pst, color, type: 'product' };
        }

        const acts = await loadActions();
        if (editIdx >= 0) acts[editIdx] = entry;
        else acts.push(entry);
        await saveActions(acts);
        close();
        renderList();
      });
      modal.querySelector('#qa-label').focus();
    };

    content.innerHTML = `
      <div class="settings-section">
        <h3>Quick Action Buttons</h3>
        <div class="alert alert-info" style="font-size:13px;">
          These buttons appear on the POS screen under Quick Actions — one tap adds the item to cart instantly.
          Great for consultation fees, bag charges, or any frequently sold product.
        </div>
        <div style="margin-bottom:14px;">
          <button class="btn btn-primary btn-sm" id="btn-add-qa">+ Add Quick Action</button>
        </div>
        <div style="overflow-x:auto;">
          <table class="table" style="font-size:13px;">
            <thead>
              <tr><th>Button</th><th>Type</th><th>Description / Discount</th><th>Price</th><th>Tax</th><th></th></tr>
            </thead>
            <tbody id="qa-list"></tbody>
          </table>
        </div>
      </div>`;

    content.querySelector('#btn-add-qa').addEventListener('click', () => showModal());
    renderList();
  }

  _renderCatalog(content) {
    const count    = DB.getProductCount();
    const lastSync = DB.getLastSyncTime();
    content.innerHTML = `
      <div class="settings-section">
        <h3>McKesson Catalog Sync</h3>
        <div class="alert alert-info">
          Products in database: <strong>${count}</strong>
          ${lastSync ? `&bull; Last synced: ${new Date(lastSync).toLocaleString('en-CA')}` : ''}
        </div>
        ${window.electronAPI ? '' : `<div class="alert alert-warning">
          <strong>Browser version:</strong> SOAP calls to McKesson may be blocked by browser CORS policy.
          If sync fails, use the file upload option below. (The desktop app is not affected.)
        </div>`}
        <div style="background:var(--surface2);padding:14px;border-radius:var(--radius);margin-bottom:14px;">
          <div style="font-size:13px;font-weight:600;margin-bottom:10px;">Sync Options</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="sync-new-items" checked /> Import new items
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="sync-prices" checked /> Update prices
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="sync-descriptions" checked /> Update descriptions
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="sync-tax-flags" checked /> Update GST/PST flags
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="sync-skip-disco" /> Skip discontinued items
            </label>
          </div>
        </div>
        <div style="margin-bottom:12px;">
          <button class="btn btn-primary" id="btn-sync-now">Sync via SOAP API</button>
        </div>
        <div class="sync-status" id="sync-log">Idle</div>
        <hr style="margin:16px 0;" />
        <h4 style="margin-bottom:10px;font-size:14px;">Manual Catalog Upload</h4>
        <p class="text-muted" style="font-size:13px;margin-bottom:10px;">
          If SOAP sync is unavailable, manually download the WEBCAT file from McKesson and upload it here.
        </p>
        <div class="form-group">
          <label>WEBCAT flat file</label>
          <input type="file" id="catalog-file" accept=".txt,.dat,.zip" />
        </div>
        <button class="btn btn-outline" id="btn-import-file">Import from File</button>
      </div>`;

    const log = content.querySelector('#sync-log');
    const appendLog = msg => { log.textContent += '\n' + msg; log.scrollTop = log.scrollHeight; };

    content.querySelector('#btn-sync-now').addEventListener('click', async () => {
      log.textContent = '';
      content.querySelector('#btn-sync-now').disabled = true;
      const opts = {
        newItems:     content.querySelector('#sync-new-items').checked,
        prices:       content.querySelector('#sync-prices').checked,
        descriptions: content.querySelector('#sync-descriptions').checked,
        taxFlags:     content.querySelector('#sync-tax-flags').checked,
        skipDisco:    content.querySelector('#sync-skip-disco').checked,
      };
      appendLog(`Sync options: ${Object.entries(opts).filter(([,v])=>v).map(([k])=>k).join(', ')}`);
      try {
        await McKessonAPI.runCatalogSync(appendLog, opts);
        Audit.configChange('McKesson catalog sync completed');
      } catch(e) {
        appendLog('ERROR: ' + e.message);
      }
      content.querySelector('#btn-sync-now').disabled = false;
    });

    content.querySelector('#btn-import-file').addEventListener('click', async () => {
      const file = content.querySelector('#catalog-file').files[0];
      if (!file) { alert('Select a file first.'); return; }
      log.textContent = '';
      const isZip = file.name.endsWith('.zip');
      let text;
      if (isZip) {
        appendLog('ZIP files: extract the flat file manually and upload the .txt/.dat file.');
        return;
      } else {
        text = await file.text();
      }
      try {
        await McKessonAPI.importFromFile(text, appendLog);
        Audit.configChange(`Catalog imported from file: ${file.name}`);
      } catch(e) {
        appendLog('ERROR: ' + e.message);
      }
    });
  }

  async _renderBarcode(content) {
    const profiles     = BarcodeParser.getProfileNames();
    const activeProfile = await Config.get('barcode_profile') || 'ProPharm Old';
    content.innerHTML = `
      <div class="settings-section">
        <h3>Barcode Parser Profiles</h3>
        <p class="text-muted" style="margin-bottom:12px;font-size:13px;">
          Select the label format that matches your prescription bag barcodes.
          Scan a test barcode below to verify parsing.
        </p>
        <div class="form-group">
          <label>Active Profile</label>
          <select id="barcode-profile">
            ${profiles.map(p => `<option value="${p}"${p===activeProfile?' selected':''}>${p}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-primary" id="btn-save-profile">Save Profile</button>
        <hr style="margin:16px 0;" />
        <h4 style="margin-bottom:10px;font-size:14px;">Test Barcode</h4>
        <div class="input-group">
          <input type="text" id="test-barcode" placeholder="Scan or type a barcode" />
          <button class="btn btn-outline" id="btn-test">Parse</button>
        </div>
        <div id="test-result" style="margin-top:10px;font-size:13px;font-family:monospace;padding:10px;background:var(--surface2);border-radius:var(--radius);display:none;"></div>
        <div id="profile-msg" style="margin-top:8px;font-size:13px;"></div>
      </div>`;

    content.querySelector('#btn-save-profile').addEventListener('click', async () => {
      const profile = content.querySelector('#barcode-profile').value;
      await Config.set('barcode_profile', profile);
      Audit.configChange(`Barcode profile changed to: ${profile}`);
      const msg = content.querySelector('#profile-msg');
      msg.textContent = 'Profile saved.';
      msg.style.color = 'var(--success)';
      setTimeout(() => { msg.textContent = ''; }, 2000);
    });

    content.querySelector('#btn-test').addEventListener('click', async () => {
      const raw     = content.querySelector('#test-barcode').value;
      const profile = content.querySelector('#barcode-profile').value;
      const result  = await BarcodeParser.parse(raw, profile);
      const el      = content.querySelector('#test-result');
      el.style.display = 'block';
      el.textContent = result
        ? `Parsed OK:\n  Rx Number: ${result.rxNumber}\n  Branch Code: ${result.branchCode}`
        : 'Could not parse this barcode with the selected profile.';
    });
  }

  /* ── Save Folders — every folder the POS writes to, on one page ──
     Replaces the old "BTC Records" tab (which also, confusingly, held
     the opening/closing sign-off folder) and pulls in the WinRx inbox
     (was under "API Credentials") and the backup folder (was under
     "Backup"). Admin-only folders stay Admin-only: a Manager sees them
     read-only. */
  /* Google Local Listings — publish what is on the shelf to Search and Maps.
     This is Merchant Center's "Point of sale sources" route (the one that
     used to be Pointy): Google identifies a product by its GTIN, so the feed
     carries no image, title or description. The ordinary Merchant Center
     product feed needs an image for every item and would be unusable here —
     the McKesson catalogue is fixed-width text with no pictures in it.

     Everything about WHAT is published lives in GoogleFeed (one builder,
     gotcha 12). This page only collects the settings and shows the result. */
  async _renderGoogleFeed(content) {
    const c      = await Config.getAll();
    const cats   = DB.getCategoryCounts ? DB.getCategoryCounts() : [];
    let picked   = [];
    try { picked = JSON.parse(c.google_feed_categories || '[]'); } catch (_) { picked = []; }
    const esc    = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const folder = c.google_feed_folder || '';
    const provider = c.google_feed_route === 'provider';
    const sftp = await window.electronAPI?.googleSftp?.('status').catch(() => ({
      error: 'Google SFTP status is unavailable.',
    })) || { error: 'Google SFTP needs the updated desktop app.' };
    const syncStatus = GoogleFeed.syncStatus();
    const lastUpload = syncStatus.lastSuccess
      ? new Date(syncStatus.lastSuccess).toLocaleString()
      : 'None yet';
    /* Standing count, beside the explanation rather than only in the result
       line of a build somebody has to remember to run. */
    const shopGap = DB.googleFeedPhotosNotOnShop ? DB.googleFeedPhotosNotOnShop(picked) : 0;

    content.innerHTML = `
      <div class="settings-section">
        <h3>Google Local Listings</h3>
        <p style="color:var(--text-muted);font-size:13px;line-height:1.6;max-width:780px;">
          Publishes the products you choose, and how many of each are on the shelf, so they can appear
          free of charge on Google Search and Maps. Google recognises a product from its
          <strong>barcode</strong>, so no photographs or descriptions are needed &mdash; which is the only
          reason this is practical with a wholesaler catalogue.
        </p>

        <div style="background:#fff3cd;color:#664d03;border-radius:var(--radius);padding:10px 14px;
              font-size:13px;max-width:780px;line-height:1.6;margin-bottom:18px;">
          <strong>Choose categories below or opt in individual products in Products.</strong> Google's healthcare
          rules for Canada are written around accredited online pharmacies and say nothing about a
          shop counter, so start with ordinary front-shop goods. Prescription items, anything
          behind the counter and anything flagged narcotic or controlled are
          <strong>never</strong> sent, whatever you tick.
        </div>

        <div class="form-group">
          <label>Who sends your stock to Google?</label>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;max-width:700px;">
            The two routes use different file formats, so this changes the columns the POS writes.
          </div>
          <label style="display:flex;align-items:flex-start;gap:8px;padding:3px 0;font-size:13px;max-width:780px;">
            <input type="radio" name="gf-route" value="merchant" id="gf-route-merchant"
                   ${provider ? '' : 'checked'} />
            <span><strong>I do &mdash; my own stock</strong>. Data sources &rarr;
              a <strong>Local product inventory</strong> data source. <strong>Not a
              supplemental source</strong> &mdash; Google's own &ldquo;Missing inventory
              data&rdquo; article says to use the Local product inventory type for this, and a
              supplemental source only adds columns to a product feed, so it is never read as
              stock. No provider
              needed. Writes <code>store_code, id, availability, price, quantity</code>, which is
              what Google's local inventory specification asks for.</span>
          </label>
          <label style="display:flex;align-items:flex-start;gap:8px;padding:3px 0;font-size:13px;max-width:780px;">
            <input type="radio" name="gf-route" value="provider" id="gf-route-provider"
                   ${provider ? 'checked' : ''} />
            <span><strong>An approved data provider does, for me</strong>. Point of sale sources.
              Writes the eight-column POS inventory format plus <code>pos_store.txt</code>.</span>
          </label>
        </div>

        <!-- Shown only on the merchant route. Short, and not a warning: on this
             route there is no target_customer_id and so no refusal to explain.
             A red panel about an error that cannot happen is the badge that is
             always lit, which nobody reads (gotcha 11). -->
        <div id="gf-note-merchant" style="display:${provider ? 'none' : 'block'};
              background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
              padding:10px 14px;font-size:13px;max-width:780px;line-height:1.6;margin-bottom:18px;">
          <strong>Two things Google needs on this route.</strong> Stock figures only top up a
          <strong>product feed</strong>, so register <code>pos_products.txt</code> as a product
          source <em>first</em> &mdash; set a product photo address below and the POS writes it.
          And register the stock file under <strong>one</strong> source, not two: the file name is
          what links a file to a data source.
        </div>

        <!-- Shown only on the provider route, which is the one Google refuses a
             shop outright. Everything about target_customer_id lives here, so
             it is off the screen entirely for a pharmacy not on that route. -->
        <div id="gf-note-provider" style="display:${provider ? 'block' : 'none'};
              background:#f8d7da;color:#58151c;border-radius:var(--radius);padding:10px 14px;
              font-size:13px;max-width:780px;line-height:1.6;margin-bottom:18px;">
          <strong>Google has to authorise this route before a single row is published, and that
          is not automatic.</strong> Point of sale sources is what Google documents for an
          <strong>approved point-of-sale / inventory data provider</strong> sending data on behalf
          of its retailer customers. The <code>target_customer_id</code> column is that retailer's
          Merchant Center ID, and Google emails it to the provider once the retailer picks them.
          A shop uploading for itself has no such authorisation, so Merchant Center answers
          <em>&ldquo;Invalid target customer &mdash; No permission to upload data for this
          customer&rdquo;</em> and publishes nothing &mdash; every row read, then refused on
          permission, with nothing wrong with the file. <strong>If that is what you are seeing,
          switch to &ldquo;I do &mdash; my own stock&rdquo; above.</strong>
          <div style="margin-top:10px;">
            <strong>And picking a provider in Merchant Center does not authorise YOUR
            upload.</strong> That step emails the <em>provider</em> your shop name, your Merchant
            Center ID and a <em>POS data provider account ID</em>, and the data goes up under
            that account &mdash; never under your own SFTP. Google then gives them
            <strong>14 days</strong> to send something; if nothing arrives the request is
            rejected, and Google emails you to say it &ldquo;expired because we haven't received
            the data from your point-of-sales or inventory data provider&rdquo;, inviting you to
            pick the provider again. <strong>Do not, unless a real provider is genuinely
            connected to your stock</strong> &mdash; another 14 days ends the same way.
            <strong>Pointy is not this POS.</strong> It is Google's own Local Inventory app, and
            it reads stock from a till Google supports or from the Pointy box wired to your
            barcode scanner, neither of which is this one.
          </div>
          <label style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;">
            <input type="checkbox" id="gf-authorized" ${c.google_feed_authorized === 'true' ? 'checked' : ''} />
            <span>Merchant Center has accepted this feed &mdash; it reports no
              &ldquo;Invalid target customer&rdquo; issue. Tick this only after reading the
              source's processing results yourself; the POS cannot see them.</span>
          </label>
        </div>

        <div class="form-group">
          <label for="gf-merchant">Merchant Center ID</label>
          <input type="text" id="gf-merchant" value="${esc(c.google_merchant_id || '')}"
                 placeholder="e.g. 112339909" style="max-width:260px;" />
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
            Written into the feed as <code>target_customer_id</code>, which Google defines as the
            Merchant Center ID of the <strong>retailer the data is for</strong>. If a data provider
            submits for you, use the ID Google gave them. Your own ID is top right in Merchant
            Center beside the account name &mdash; but on its own it authorises nothing.
          </div>
        </div>

        <div class="form-group">
          <label for="gf-store">Store code</label>
          <input type="text" id="gf-store" value="${esc(c.google_store_code || '')}"
                 placeholder="e.g. 0001" style="max-width:260px;" />
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;max-width:700px;">
            Must match the store code on your Google Business Profile exactly &mdash;
            <strong>it is case-sensitive</strong>. Find it under Business Profile settings &rarr; Advanced settings &rarr; Store code.
            Your Business Profile has to be claimed and verified
            first, and Google can take up to 24 hours to pass a new or changed code to Merchant Center.
            <strong>It is the Store code field, not the Business Profile ID.</strong> Both sit on
            Business Profile &rarr; Advanced settings; the Business Profile ID is a long number
            Google generated for support, and it is <em>not</em> a store code. If the Store code
            field there is empty, type a short code of your own (for example
            <code>PILL4ME</code>), save it, and put the same text here.
          </div>
        </div>

        <div class="form-group">
          <label>What gets published</label>
          <div id="gf-cats" style="border:1px solid var(--border);border-radius:var(--radius);
                padding:10px 12px;max-width:780px;max-height:260px;overflow:auto;">
            ${cats.length ? cats.map(x => `
              <label style="display:flex;align-items:center;gap:8px;padding:3px 0;font-size:13px;">
                <input type="checkbox" class="gf-cat" value="${esc(x.category)}"
                       ${picked.includes(x.category) ? 'checked' : ''} />
                ${esc(x.category)}
                <span style="color:var(--text-muted);">&mdash; ${x.count} product${x.count === 1 ? '' : 's'}</span>
              </label>`).join('') : `
              <div style="font-size:13px;color:var(--text-muted);">
                No product categories exist yet. Give your front-shop products a category on
                <a href="#" data-goto="products">Products</a> first &mdash; that is how you choose what
                Google sees.
              </div>`}
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:6px;max-width:700px;">
            A product can be included by category or selected individually in Products. It needs a barcode, a selling
            price and a stock figure. Anything missing one of those is left out and counted, never
            guessed at &mdash; Google requires the availability you send to match the shelf.
            <div style="margin-top:8px;">
              <strong>Anything with a DIN is left out, whatever category it is in.</strong> A Drug
              Identification Number means Health Canada licensed it as a drug, and Google will not
              take a drug &mdash; even an ordinary open-shelf one like a Gravol or a Betadine gargle
              &mdash; from a pharmacy that is not accredited by LegitScript or NABP. Ticking a
              category that contains medicines is safe: they are counted out rather than sent and
              disapproved. A natural health product carrying an <strong>NPN</strong> rather than a
              DIN is not caught by this and may still be refused by Google.
            </div>
        </div>

        <div class="form-group">
          <label for="gf-image">Product photo address (product feed)</label>
          <input type="text" id="gf-image" value="${esc(c.google_product_image || '')}"
                 placeholder="https://host/product-images/pos/{source}-{pid}-{hash16}.jpg" style="max-width:520px;" />
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;max-width:700px;">
            Fill this in to write <code>pos_products.txt</code> as well &mdash; the
            <strong>product feed</strong> Google needs before any local stock figure means
            anything. Google will not take a product without a picture, so this is the web address
            of each product's photo. Substituted:
            <code>{source}</code> (catalog or custom) and <code>{pid}</code> (the POS row number)
            &mdash; the pair the website shop is sent photos under;
            <code>{hash16}</code> and <code>{hash}</code> (the first 16 characters of the photo's
            hash, and all 64 &mdash; many sites put it in the file name so a changed photo gets a
            new address); and <code>{id}</code> (the feed id, e.g. MK-002845),
            <code>{gtin}</code>, <code>{sku}</code>.
            <strong>Build the feed, then paste one address from
            <code>pos_products.txt</code> into a browser before you register anything</strong>
            &mdash; if the picture does not load, Google will reject every row.
            Products with no photo in the POS are left out and counted. Leave blank and no
            product feed is written.
            <div style="margin-top:8px;">
              <strong>Every address is now loaded before it is published</strong>, and a product
              whose photo will not open is left out rather than sent to Google as a dead picture.
              <strong>A photo only reaches the website when the product is ticked for
              &ldquo;Website shop&rdquo;</strong> &mdash; that sync is the only thing that uploads
              one, and it is a separate tick from this feed's. So a product opted in here but not
              there has a photo in the POS, an address in the feed and nothing at the far end.
              If products start disappearing from the count above, tick them for Website shop and
              let it sync.
              ${shopGap ? `<div style="margin-top:6px;color:#664d03;"><strong>${shopGap} product${shopGap === 1 ? '' : 's'} in this feed ${shopGap === 1 ? 'has' : 'have'} a photo in the POS but ${shopGap === 1 ? 'is' : 'are'} not ticked for Website shop</strong>, so the website was never sent ${shopGap === 1 ? 'that picture' : 'those pictures'}. If your photo address points at the website, Google will not find ${shopGap === 1 ? 'it' : 'them'}.</div>` : ''}
            </div>
          </div>
        </div>

        <div class="form-group">
          <label for="gf-link">Product page address (optional)</label>
          <input type="text" id="gf-link" value="${esc(c.google_product_link || '')}"
                 placeholder="https://www.example.com/product/{id}" style="max-width:520px;" />
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;max-width:700px;">
            Same placeholders. Optional: Google needs a landing page only for
            &ldquo;product page with in-store availability&rdquo;, not for a free local listing.
            It is written only if every product gets one, and every address is loaded first
            &mdash; if any page will not open, the whole column is left out. Google disapproves a
            row whose page is dead, so one bad address would cost every product; leaving the
            column out costs only a feature a free local listing never needed. Leave this blank
            unless the website really does serve a page per product.
          </div>
        </div>

        <div class="form-group">
          <label>Feed folder</label>
          <div style="font-size:13px;">
            ${folder ? `<code>${esc(folder)}</code>`
                     : '<span style="color:var(--danger);">not set &mdash; the feed cannot be written</span>'}
            &nbsp; <a href="#" data-goto="folders" data-goto-field="#fd-google">Change in Save Folders &rarr;</a>
          </div>
        </div>

        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" id="gf-enabled" ${c.google_feed_enabled === 'true' ? 'checked' : ''} />
            Rebuild the feed automatically every day
          </label>
          <div style="margin-top:8px;display:flex;align-items:center;gap:8px;">
            <label for="gf-time" style="font-size:13px;margin:0;">at</label>
            <input type="time" id="gf-time" value="${esc(c.google_feed_time || '05:00')}" style="max-width:130px;" />
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px;max-width:700px;">
            Google asks for local inventory to be refreshed daily. Pick a time the till is on but
            quiet &mdash; the POS has to be running.
          </div>
        </div>

        <div id="gf-status" style="font-size:13px;min-height:18px;margin-bottom:8px;"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-outline" id="gf-run">Build the feed now</button>
        </div>
        <div id="gf-result" style="font-size:13px;margin-top:12px;max-width:780px;"></div>

        <div style="margin-top:24px;max-width:780px;">
          <h4>Google SFTP upload</h4>
          <p><strong>One connection serves every feed.</strong> A Merchant Center account has a
            single SFTP account &mdash; username, password and fingerprint from
            <strong>Data sources &rarr; SFTP and Google Cloud Storage</strong> &mdash; and
            <em>the file name is what links an uploaded file to a data source</em>. So each file
            the POS writes needs its own source registered under that exact name, and one set of
            credentials here covers both. The POS connects to
            <code>partnerupload.google.com:19321</code>.</p>
          <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px;">
            <tr style="text-align:left;border-bottom:1px solid var(--border);">
              <th style="padding:4px 8px 4px 0;">File the POS uploads</th>
              <th style="padding:4px 8px 4px 0;">Register it here</th>
            </tr>
            <tr style="border-bottom:1px solid var(--border);">
              <td style="padding:6px 8px 6px 0;"><code>pos_products.txt</code> &mdash; the product
                feed, written when a product photo address is set above</td>
              <td style="padding:6px 8px 6px 0;">Data sources &rarr; <strong>Product sources</strong>
                &rarr; Add product source &rarr; file, named <code>pos_products.txt</code></td>
            </tr>
            <tr>
              <td style="padding:6px 8px 6px 0;"><code>pos_inventory.txt</code> &mdash; how many of
                each are on the shelf</td>
              <td style="padding:6px 8px 6px 0;">The source for the route picked at the top of
                this page: a <strong>Local product inventory</strong> data source, or
                Point of sale sources if a provider submits for you.
                <strong>Not a supplemental source.</strong> One registered that way uploads and
                processes with no error at all, and every product still reads
                &ldquo;Missing local inventory data&rdquo;. If yours is already a supplemental
                source, delete it and add it again under the right type.</td>
            </tr>
          </table>
          <p>Products are uploaded <strong>before</strong> stock figures, because a stock row for a
            product Google has not been told about has nothing to attach to. Register the product
            source first for the same reason.</p>
          <div class="form-group">
            <label for="gf-sftp-user">SFTP username</label>
            <input id="gf-sftp-user" type="text" autocomplete="off" value="${esc(sftp.username || '')}" />
          </div>
          <div class="form-group">
            <label for="gf-sftp-password">SFTP password</label>
            <input id="gf-sftp-password" type="password" autocomplete="new-password"
                   placeholder="${sftp.configured ? 'Leave blank to keep saved password' : 'Enter SFTP password'}" />
          </div>
          <div class="form-group">
            <label for="gf-sftp-fingerprint">Server fingerprint (SHA256)</label>
            <input id="gf-sftp-fingerprint" type="text" autocomplete="off" value="${esc(sftp.fingerprint || '')}" />
          </div>
          <label>
            <input type="checkbox" id="gf-sftp-enabled" ${c.google_sftp_enabled === 'true' ? 'checked' : ''} />
            Upload inventory after each daily feed build
          </label>
          <p>Save settings before testing or syncing. If you register a store data source,
            upload <code>pos_store.txt</code> when you set it up or change store details.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="gf-save">Save settings</button>
            <button class="btn btn-outline" id="gf-test">Test saved connection</button>
            <button class="btn btn-outline" id="gf-sync">Upload the feeds now</button>
          </div>
          <p id="gf-sftp-status" role="status"></p>
          <div id="gf-last-upload">Last successful upload: ${esc(lastUpload)}</div>
          ${syncStatus.error ? `<div id="gf-sync-error">Last sync failed: ${esc(syncStatus.error)}</div>` : ''}
        </div>
      </div>`;

    /* Switching route swaps the notes in place rather than re-rendering the
       page, so nothing half-typed in the boxes below is lost. */
    const merchantRow = content.querySelector('#gf-merchant').closest('.form-group');
    content.querySelectorAll('input[name="gf-route"]').forEach(radio =>
      radio.addEventListener('change', () => {
        const isProvider = radio.value === 'provider' && radio.checked;
        content.querySelector('#gf-note-provider').style.display = isProvider ? 'block' : 'none';
        content.querySelector('#gf-note-merchant').style.display = isProvider ? 'none' : 'block';
        merchantRow.style.display = isProvider ? '' : 'none';
      }));
    if (!provider) merchantRow.style.display = 'none';

    const statusEl = content.querySelector('#gf-status');
    const resultEl = content.querySelector('#gf-result');
    const chosen   = () => Array.from(content.querySelectorAll('.gf-cat:checked')).map(el => el.value);

    const sftpStatus = content.querySelector('#gf-sftp-status');
    sftpStatus.textContent = sftp.error || '';
    const sftpUser = content.querySelector('#gf-sftp-user');
    const sftpPassword = content.querySelector('#gf-sftp-password');
    const sftpFingerprint = content.querySelector('#gf-sftp-fingerprint');
    const save = content.querySelector('#gf-save');
    const test = content.querySelector('#gf-test');
    const sync = content.querySelector('#gf-sync');
    const run = content.querySelector('#gf-run');
    const buttons = [save, test, sync, run];
    let savedConnection = sftp.configured;
    let savedUser = sftpUser.value;
    let savedFingerprint = sftpFingerprint.value;
    const connectionChanged = () => sftpPassword.value ||
      sftpUser.value.trim() !== savedUser || sftpFingerprint.value.trim() !== savedFingerprint;

    function withGoogleStatus(button, status, working, action) {
      button.addEventListener('click', async () => {
        buttons.forEach(el => { el.disabled = true; });
        status.textContent = working;
        try {
          status.textContent = await action();
        } catch (e) {
          status.textContent = e.message;
        } finally {
          buttons.forEach(el => { el.disabled = false; });
        }
      });
    }

    withGoogleStatus(save, statusEl, 'Saving…', async () => {
      const rebuildDaily = content.querySelector('#gf-enabled').checked;
      const uploadDaily = content.querySelector('#gf-sftp-enabled').checked;
      if (uploadDaily && !rebuildDaily) throw new Error('Enable daily feed rebuilding to schedule daily uploads.');
      if (connectionChanged()) {
        const value = {
          username: sftpUser.value.trim(),
          fingerprint: sftpFingerprint.value.trim(),
          password: sftpPassword.value,
        };
        const result = await window.electronAPI?.googleSftp?.('save', value);
        if (!result?.ok) throw new Error(result?.error || 'Google SFTP needs the updated desktop app.');
        savedConnection = true;
        savedUser = value.username;
        savedFingerprint = value.fingerprint;
        sftpPassword.value = '';
        sftpPassword.placeholder = 'Leave blank to keep saved password';
        sftpStatus.textContent = 'SFTP connection saved.';
      }
      if (uploadDaily && !savedConnection) throw new Error('Enter the Google SFTP connection details before enabling uploads.');
      await Config.setMany({
        google_merchant_id:     content.querySelector('#gf-merchant').value.trim(),
        google_store_code:      content.querySelector('#gf-store').value.trim(),
        google_feed_categories: JSON.stringify(chosen()),
        google_feed_enabled:    String(rebuildDaily),
        google_feed_time:       content.querySelector('#gf-time').value || '05:00',
        google_sftp_enabled:    String(uploadDaily),
        google_feed_authorized: String(content.querySelector('#gf-authorized').checked),
        google_product_image:   content.querySelector('#gf-image').value.trim(),
        google_product_link:    content.querySelector('#gf-link').value.trim(),
        google_feed_route:      content.querySelector('input[name="gf-route"]:checked').value,
      });
      return 'Google Local Listings settings saved.';
    });

    withGoogleStatus(test, sftpStatus, 'Testing SFTP connection…', async () => {
      if (connectionChanged() || !savedConnection) throw new Error('Save the SFTP connection first.');
      const result = await window.electronAPI.googleSftp('test');
      if (!result.ok) throw new Error(result.error);
      return 'Connected to Google SFTP.';
    });

    withGoogleStatus(sync, sftpStatus, 'Building and uploading the feeds…', async () => {
      if (connectionChanged() || !savedConnection) throw new Error('Save the SFTP connection first.');
      const result = await GoogleFeed.syncNow();
      const error = result.syncError;
      content.querySelector('#gf-sync-error')?.remove();
      if (error) throw new Error(error);
      content.querySelector('#gf-last-upload').textContent = 'Last successful upload: ' + new Date().toLocaleString();
      /* Both files are named, because "it uploaded" meaning only half of it
         went is the silent-success trap this page already exists to avoid. */
      const p = result.products;
      const sentProducts = p && p.rows ? p.rows.length : 0;
      const why = !p ? 'set a product photo address above to write one'
        : p.error ? p.error
        : 'no product qualified — every one was left out, see Build the feed now';
      const sent = sentProducts
        ? `${sentProducts} rows to pos_products.txt and ${result.rows} to pos_inventory.txt`
        : `${result.rows} rows to pos_inventory.txt and no product feed (${why})`;
      return `Delivered ${sent}. Delivery is not acceptance — open Data sources in ` +
        `Merchant Center and read the processing results for each source.`;
    });

    run.addEventListener('click', async () => {
      buttons.forEach(el => { el.disabled = true; });
      resultEl.innerHTML = 'Building…';
      let res;
      try {
        res = await GoogleFeed.runNow({
          merchantId:    content.querySelector('#gf-merchant').value.trim(),
          storeCode:     content.querySelector('#gf-store').value.trim(),
          categories:    chosen(),
          imageTemplate: content.querySelector('#gf-image').value.trim(),
          linkTemplate:  content.querySelector('#gf-link').value.trim(),
          route:         content.querySelector('input[name="gf-route"]:checked').value,
        });
      } catch (e) {
        res = { ok: false, error: e.message };
      } finally {
        buttons.forEach(el => { el.disabled = false; });
      }
      if (!res.ok) {
        const left = res.skipped ? Object.entries(res.skipped)
          .map(([why, n]) => `${n} ${esc(why)}`).join(' &middot; ') : '';
        resultEl.innerHTML =
          `<span style="color:var(--danger);">&#9888; ${esc(res.error)}</span>` +
          (left ? `<div style="color:var(--text-muted);margin-top:4px;">Left out: ${left}</div>` : '');
        return;
      }
      const left = Object.entries(res.skipped || {})
        .map(([why, n]) => `${n} ${esc(why)}`).join(' &middot; ');
      resultEl.innerHTML =
        `<span style="color:var(--success);">&#10003; ${res.rows} product${res.rows === 1 ? '' : 's'} written</span>` +
        ` of ${res.considered} looked at, in the ` +
        `${res.route === 'provider' ? 'POS inventory' : 'local inventory'} format.` +
        `<div style="color:var(--text-muted);margin-top:4px;">${esc(res.inventoryPath || '')}</div>` +
        (left ? `<div style="color:var(--text-muted);margin-top:4px;">Left out: ${left}</div>` : '') +
        (res.storeError && res.route === 'provider'
          ? `<div style="color:#664d03;margin-top:4px;">The store file was not written: ${esc(res.storeError)}</div>` : '') +
        productLine(res.products);
    });

    /* The product feed is a separate file and a separate Merchant Center
       source, so it gets its own line rather than being folded into the
       inventory count — a reader must be able to see that one was written
       and the other was not. */
    function productLine(p) {
      if (!p) return `<div style="color:var(--text-muted);margin-top:8px;">No product feed written &mdash;` +
        ` set a product photo address above to write <code>pos_products.txt</code>.</div>`;
      if (p.error) return `<div style="color:#664d03;margin-top:8px;">Product feed: ${esc(p.error)}</div>`;
      if (!p.rows.length) return `<div style="color:#664d03;margin-top:8px;">Product feed: nothing` +
        ` qualified of ${p.considered} looked at` +
        (Object.keys(p.skipped || {}).length
          ? ` &mdash; ${Object.entries(p.skipped).map(([why, n]) => `${n} ${esc(why)}`).join(' &middot; ')}`
          : '') + `.</div>`;
      const left = Object.entries(p.skipped || {}).map(([why, n]) => `${n} ${esc(why)}`).join(' &middot; ');
      return `<div style="margin-top:8px;"><span style="color:var(--success);">&#10003; ` +
        `${p.rows.length} product${p.rows.length === 1 ? '' : 's'} in the product feed</span>` +
        ` of ${p.considered} looked at.` +
        `<div style="color:var(--text-muted);">${esc(p.path || '')}</div>` +
        (left ? `<div style="color:var(--text-muted);">Left out: ${left}</div>` : '') +
        (p.noBrand ? `<div style="color:#664d03;">${p.noBrand} have no brand &mdash; Google asks for one on a new product.</div>` : '') +
        (p.photoUnreachable ? `<div style="color:#664d03;">${p.photoUnreachable} photo address${p.photoUnreachable === 1 ? '' : 'es'} did not load,` +
          ` so ${p.photoUnreachable === 1 ? 'that product was' : 'those products were'} left out rather than sent to Google as a dead picture.` +
          ` A photo only reaches the website when the product is ticked for <strong>Website shop</strong> too.</div>` : '') +
        (p.linkUnreachable ? `<div style="color:#664d03;">${p.linkUnreachable} product page address did not load, so the` +
          ` <code>link</code> column was left out of the whole file. Google disapproves a row whose page will not open,` +
          ` and the column is all or nothing &mdash; but a page is optional for a free local listing, so the products` +
          ` themselves are unaffected.</div>` : '') +
        (p.unchecked ? `<div style="color:#664d03;">The photo and page addresses were published without being checked &mdash;` +
          ` ${esc(p.unchecked)}. Google refuses a product whose picture will not load, so open one` +
          ` <code>image_link</code> out of the file in a browser.</div>` : '') +
        `</div>`;
    }
  }

  async _renderFolders(content) {
    const cfg      = await Config.getAll();
    const admin    = Auth.isAdmin();
    const canCheck = !!window.electronAPI?.checkFolder;
    const canOpen  = !!window.electronAPI?.openFolder;
    const ROWS = [
      { key: 'btc_records_folder', id: 'fd-btc',
        title: 'BTC / Schedule II Records',
        what: 'One PDF per BTC (behind-the-counter) sale, for your records and audits.',
        ph: 'e.g. C:\\Pharmacy Records\\BTC',
        unset: 'BTC sale records are not being saved as PDFs.' },
      { key: 'shift_records_folder', id: 'fd-shift',
        title: 'Opening & Closing Sign-offs',
        what: 'Start-of-Day and End-of-Day checklist PDFs (<code>OPEN_…</code> / <code>CLOSE_…</code>). Who they are emailed to is set under <a href="#" data-goto="emailreports" data-goto-field="#er-signoff">Email &amp; Reports</a>.',
        ph: 'e.g. C:\\Pharmacy Records\\Shift',
        unset: 'Sign-offs are not being saved as PDFs (they are still kept in Reports → Opening & Closing Logs).' },
      { key: 'winrx_pdf_folder', id: 'fd-doc-pdf',
        title: 'PDF Receipt',
        what: 'WinRx keeps a patient document as a file here and stores only its filename against the patient, so this must be the folder WinRx itself opens documents from — the one named in a &ldquo;File Not Found&rdquo; message. Each Rx pickup confirmation is written here and attached. Check it with <a href="#" data-goto="sql" data-goto-field="#btn-doc-check">WinRx &amp; McKesson → WinRx Connection</a>.',
        ph: 'e.g. D:\\WinRX\\pdf',
        unset: 'Pickup receipts will NOT be attached to the patient in WinRx.' },
      { key: 'google_feed_folder', id: 'fd-google', admin: true,
        title: 'Google Local Listings Feed',
        what: 'Where the POS writes the two files Google reads \u2014 <code>pos_inventory.txt</code> and <code>pos_store.txt</code>. What goes in them is chosen under <a href="#" data-goto="google" data-goto-field="#gf-cats">Products &amp; Checkout &rarr; Google Local Listings</a>.',
        ph: 'e.g. C:\\Pharmacy\\GoogleFeed',
        unset: 'The Google feed has nowhere to be written.' },
      { key: 'auto_backup_folder', id: 'fd-backup', admin: true,
        title: 'Nightly Backup',
        what: 'A copy of the whole database, saved every night. Ideally a OneDrive, network or external-drive folder, so a copy lives off this PC. The schedule is under <a href="#" data-goto="backup" data-goto-field="#auto-backup-enabled">Backup &amp; Restore</a>.',
        ph: 'e.g. D:\\PharmacyBackups',
        unset: 'Nightly backups have nowhere to go.' },
    ];

    const esc  = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const OK   = t => `<span class="fd-ok">&#10003; ${t}</span>`;
    const WARN = t => `<span class="fd-warn">&#9888; ${t}</span>`;
    const val  = r => content.querySelector('#' + r.id)?.value.trim() || '';
    const setStatus = (r, html) => { const el = content.querySelector(`#${r.id}-status`); if (el) el.innerHTML = html; };

    /* Blank → say what isn't happening. Set → ask the desktop app whether
       the folder really exists and can be written to. (Builds without the
       check can't answer, so they just show "Set".) */
    const checkRow = async (r) => {
      const v = val(r);
      if (!v)        { setStatus(r, WARN(`Not set — ${r.unset}`)); return; }
      if (!canCheck) { setStatus(r, OK('Set')); return; }
      setStatus(r, '<span class="fd-checking">Checking…</span>');
      const res = await SettingsHealth.checkFolder(v, { fresh: true });
      if (val(r) !== v) return;                     // path changed meanwhile; the newer check reports
      if (!res)               setStatus(r, OK('Set'));
      else if (!res.exists)   setStatus(r, WARN('Folder not found — check the path, and that the drive or OneDrive is connected.'));
      else if (!res.isDir)    setStatus(r, WARN('That path is a file, not a folder.'));
      // r.readOnly: the POS only reads this one, so "can't write" is not a
      // fault — warning about it invites loosening permissions for nothing.
      else if (!r.readOnly && !res.writable) setStatus(r, WARN('Found, but the POS isn\'t allowed to save files there.'));
      else                    setStatus(r, OK('Folder found'));
    };

    content.innerHTML = `
      <div class="settings-section" style="max-width:680px;">
        <h3>Save Folders</h3>
        ${ROWS.map(r => {
          const v = cfg[r.key] || '';
          const locked = r.admin && !admin;
          return `
            <div class="fd-row">
              <div class="fd-head"><strong>${r.title}</strong><span id="${r.id}-status"></span></div>
              <div class="fd-what">${r.what}</div>
              <div style="display:flex;gap:8px;">
                <input type="text" id="${r.id}" value="${v.replace(/"/g, '&quot;')}" placeholder="${r.ph}"
                       style="font-family:monospace;font-size:13px;flex:1;" ${locked ? 'disabled' : ''} />
                ${locked ? '' : `<button class="btn btn-outline" data-browse="#${r.id}" style="white-space:nowrap;">&#128193; Browse</button>`}
                ${canOpen ? `<button class="btn btn-outline fd-open" data-open="#${r.id}" title="Open this folder in File Explorer">&#128194; Open</button>` : ''}
              </div>
              ${locked ? '<div class="fd-lock">&#128274; Only an Admin can change this folder.</div>' : ''}
            </div>`;
        }).join('')}
        <div style="font-size:12px;color:var(--text-muted);margin:4px 0 14px;">
          Each folder must already exist. Leave a folder blank to turn that kind of saving off.
        </div>
        <button class="btn btn-primary" id="btn-save-folders">Save Folders</button>
        <div id="folders-save-status" style="margin-top:8px;font-size:13px;"></div>
      </div>`;

    // Check every folder now, and again (debounced) as a path is typed or picked
    ROWS.forEach(r => {
      checkRow(r);
      let t = null;
      content.querySelector('#' + r.id).addEventListener('input', () => {
        clearTimeout(t); t = setTimeout(() => checkRow(r), 600);
      });
    });

    // Open in File Explorer (read-only — allowed even on folders a Manager can't change)
    content.querySelectorAll('[data-open]').forEach(btn => btn.addEventListener('click', async () => {
      const r = ROWS.find(x => '#' + x.id === btn.dataset.open);
      const v = val(r);
      if (!v) { setStatus(r, WARN('Set a folder first.')); return; }
      const res = await window.electronAPI.openFolder(v);
      if (!res?.ok) setStatus(r, WARN(`Can't open: ${esc(res?.error || 'unknown error')}`));
    }));

    content.querySelector('#btn-save-folders').addEventListener('click', async () => {
      const updates = {};
      ROWS.forEach(r => {
        if (r.admin && !admin) return;               // never overwrite a folder they can't edit
        updates[r.key] = val(r);
      });
      await Config.setMany(updates);
      Audit.configChange('Save folders updated');
      const msg = content.querySelector('#folders-save-status');
      msg.textContent = '✓ Folders saved.';
      msg.style.color = 'var(--success)';
      setTimeout(() => { msg.textContent = ''; }, 3000);
    });
  }

  async _renderPrinter(content) {
    content.innerHTML = `
      <h2>Receipt Printer</h2>
      <hr />
      <div id="printer-status-banner" class="alert" style="display:none;margin-bottom:12px;"></div>
      <div id="printer-body">
        <span class="spinner"></span> Loading printers…
      </div>`;

    // Only available in the desktop app
    if (!window.electronAPI?.getPrinters) {
      content.querySelector('#printer-body').innerHTML = `
        <div class="alert alert-info">
          Printer selection is only available in the <strong>Pharmacy POS desktop app</strong>.<br>
          In the browser, receipts print via your browser's print dialog.
        </div>`;
      return;
    }

    let printers = [];
    try {
      printers = await window.electronAPI.getPrinters();
    } catch (e) {
      content.querySelector('#printer-body').innerHTML =
        `<div class="alert alert-danger">Could not load printer list: ${e.message}</div>`;
      return;
    }

    const saved = await Config.get('receipt_printer') || '';
    const mode  = await Config.get('receipt_delivery_mode') || 'ask';

    // Sort: default printer first, then alphabetical
    printers.sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.name.localeCompare(b.name));

    const options = [`<option value="">— None (show print dialog each time) —</option>`];
    for (const p of printers) {
      const label = p.name + (p.isDefault ? ' ✓ (Default)' : '');
      options.push(`<option value="${p.name}" ${p.name === saved ? 'selected' : ''}>${label}</option>`);
    }

    content.querySelector('#printer-body').innerHTML = `
      <p class="text-muted" style="font-size:13px;margin-bottom:16px;">
        Choose the printer used for receipts. When a printer is selected,
        receipts print immediately with no dialog.
      </p>
      <div class="form-group" style="max-width:420px;">
        <label>Receipt Printer</label>
        <select id="sel-printer"
                style="width:100%;padding:8px 10px;border:1px solid var(--border);
                       border-radius:var(--radius);background:var(--surface2);
                       color:var(--text);font-size:13px;">
          ${options.join('')}
        </select>
        <div class="text-muted" style="font-size:12px;margin-top:6px;">
          ${printers.length === 0
            ? '⚠ No printers found. Install a printer driver in Windows first.'
            : `${printers.length} printer${printers.length !== 1 ? 's' : ''} found.`}
        </div>
      </div>
      <hr style="margin:18px 0;" />
      <div class="form-group" style="max-width:420px;">
        <label>After a sale</label>
        <select id="sel-receipt-mode"
                style="width:100%;padding:8px 10px;border:1px solid var(--border);
                       border-radius:var(--radius);background:var(--surface2);
                       color:var(--text);font-size:13px;">
          <option value="ask"${mode === 'ask' ? ' selected' : ''}>Ask — Print / Email / Both / None</option>
          <option value="always"${mode === 'always' ? ' selected' : ''}>Always print, don't ask</option>
          <option value="never"${mode === 'never' ? ' selected' : ''}>Never print automatically</option>
        </select>
        <div class="text-muted" style="font-size:12px;margin-top:6px;">
          <strong>Ask</strong> shows a small prompt at the corner of the screen after each sale
          (keys: <strong>P</strong> print, <strong>E</strong> email, <strong>B</strong> both, <strong>Esc</strong> none).
          If nobody chooses within 15 seconds it <strong>prints</strong>, so a receipt is never missed.
          Email is only offered when email is set up in Email &amp; Reports.<br/>
          Refunds always print, whichever option is chosen. Any sale can be reprinted later
          from the POS with <strong>Find Paid Receipt</strong>.
        </div>
      </div>
      <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;">
        <button class="btn btn-primary" id="btn-save-printer">Save</button>
        <button class="btn btn-outline" id="btn-test-print"
                style="${!saved ? 'display:none;' : ''}">&#128438; Test Print</button>
      </div>`;

    const banner = content.querySelector('#printer-status-banner');
    const showMsg = (msg, type = 'success') => {
      banner.className = `alert alert-${type}`;
      banner.textContent = msg;
      banner.style.display = 'block';
      setTimeout(() => { banner.style.display = 'none'; }, 4000);
    };

    content.querySelector('#btn-save-printer').addEventListener('click', async () => {
      const name    = content.querySelector('#sel-printer').value;
      const newMode = content.querySelector('#sel-receipt-mode').value;
      // setMany, not two Config.set calls — those race (CLAUDE.md gotcha 4).
      await Config.setMany({ receipt_printer: name || '', receipt_delivery_mode: newMode });
      const testBtn = content.querySelector('#btn-test-print');
      testBtn.style.display = name ? '' : 'none';
      const modeTxt = newMode === 'always' ? 'prints automatically'
                    : newMode === 'never'  ? 'is not printed automatically'
                    : 'asks Print / Email / Both';
      showMsg(`${name ? `Printer: ${name}` : 'No printer selected — a print dialog will be shown'} · After a sale: ${modeTxt}.`, 'success');
    });

    content.querySelector('#btn-test-print')?.addEventListener('click', async () => {
      const name = content.querySelector('#sel-printer').value;
      if (!name) { showMsg('Select a printer first.', 'warning'); return; }
      const testHtml = `<!DOCTYPE html><html><head><meta charset="UTF-8">
        <style>
          body{margin:0;padding:12px;font-family:'Courier New',monospace;font-size:13px;color:#000;background:#fff;}
          .center{text-align:center;}hr{border-top:1px dashed #000;margin:8px 0;}
        </style></head><body>
        <div class="center"><strong>PHARMACY POS</strong></div>
        <div class="center" style="font-size:11px;">Receipt Printer Test</div>
        <hr />
        <div>Printer: ${name}</div>
        <div>Time: ${new Date().toLocaleString()}</div>
        <hr />
        <div class="center" style="margin-top:8px;">✓ Printer is working correctly</div>
        </body></html>`;
      const result = await window.electronAPI.printReceiptHtml(testHtml, name);
      if (result?.ok) {
        showMsg('Test page sent to printer.', 'success');
      } else {
        showMsg(`Print failed: ${result?.reason || 'unknown error'}`, 'danger');
      }
    });
  }

  async _renderEmailReports(content) {
    const cfg = await Config.getAll();
    const svc = cfg.email_service || 'mailto';
    // No longer offered (they need a relay Worker URL that can't be set); shown only if already chosen
    const LEGACY = { resend: 'Resend', sendgrid: 'SendGrid', brevo: 'Brevo' };

    content.innerHTML = `
      <div class="settings-section">
        <h3>Email &amp; Reports</h3>

        <!-- ── Service selector ── -->
        <div style="background:var(--surface2);border-radius:var(--radius);padding:16px 20px;margin-bottom:20px;">
          <h4 style="margin:0 0 14px;font-size:14px;">Email Method</h4>
          <div class="form-group" style="margin-bottom:0;">
            <select id="er-service">
              <option value="smtp"   ${svc==='smtp'  ?'selected':''}>Send from your email account (SMTP) — recommended</option>
              <option value="mailto" ${svc==='mailto'?'selected':''}>Not set up — can't send automatically</option>
              ${LEGACY[svc] ? `<option value="${svc}" selected>${LEGACY[svc]} — can't send from this version</option>` : ''}
            </select>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin:12px 0 8px;">Quick setup — pick your email provider:</div>
          <div class="er-presets">
            <button type="button" class="btn btn-outline btn-sm er-preset" id="er-preset-gmail"   data-preset="gmail">Gmail</button>
            <button type="button" class="btn btn-outline btn-sm er-preset" id="er-preset-outlook" data-preset="outlook">Outlook.com / Hotmail</button>
            <button type="button" class="btn btn-outline btn-sm er-preset" id="er-preset-m365"    data-preset="m365">Microsoft 365 (work)</button>
            <button type="button" class="btn btn-outline btn-sm er-preset" id="er-preset-other"   data-preset="other">Other</button>
          </div>
          <div id="er-preset-hint" class="alert alert-info" style="font-size:12px;margin:10px 0 0;display:none;"></div>
          <div id="er-mailto-note" class="alert alert-warning" style="font-size:12.5px;margin:12px 0 0;${svc==='mailto'?'':'display:none;'}">
            With email not set up, the POS <strong>cannot</strong> send the daily/monthly reports or the
            opening &amp; closing sign-offs. Pick your email provider above to get started —
            with Gmail it takes a couple of minutes.
          </div>
        </div>

        <!-- ── SMTP settings ── -->
        <div id="er-smtp-section" style="background:var(--surface2);border-radius:var(--radius);padding:16px 20px;margin-bottom:20px;${svc!=='smtp'?'display:none;':''}">
          <h4 style="margin:0 0 14px;font-size:14px;">Your email account</h4>
          <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;">
            <div class="form-group">
              <label>SMTP Host <span style="color:var(--danger);">*</span></label>
              <input type="text" id="er-smtp-host" value="${cfg.smtp_host||''}"
                placeholder="smtp.gmail.com / mail.yourpharmacy.ca" />
            </div>
            <div class="form-group">
              <label>Port</label>
              <input type="number" id="er-smtp-port" value="${cfg.smtp_port||'587'}" placeholder="587" style="width:100%;" />
            </div>
          </div>
          <div class="form-group">
            <label>Encryption</label>
            <select id="er-smtp-enc">
              <option value="starttls" ${(cfg.smtp_encryption||'starttls')==='starttls'?'selected':''}>STARTTLS (port 587 — recommended)</option>
              <option value="ssl"      ${cfg.smtp_encryption==='ssl'     ?'selected':''}>SSL / TLS (port 465)</option>
              <option value="none"     ${cfg.smtp_encryption==='none'    ?'selected':''}>None (port 25 — not recommended)</option>
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group">
              <label>Username / Email <span style="color:var(--danger);">*</span></label>
              <input type="text" id="er-smtp-user" value="${cfg.smtp_username||''}"
                placeholder="reports@yourpharmacy.ca" autocomplete="username" />
            </div>
            <div class="form-group">
              <label>Password <span style="color:var(--danger);">*</span></label>
              <input type="password" id="er-smtp-pass" value="${cfg.smtp_password||''}"
                placeholder="SMTP password or app password" autocomplete="new-password" />
              <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
                Gmail needs an <strong>App Password</strong>, not your normal password — see Quick setup above.
              </div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group">
              <label>From Email</label>
              <input type="email" id="er-smtp-from-email" value="${cfg.email_from_address||cfg.smtp_username||''}"
                placeholder="Same as username, or alias" />
              <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Leave blank to use username.</div>
            </div>
            <div class="form-group">
              <label>Reply-To</label>
              <input type="email" id="er-smtp-reply-to" value="${cfg.email_reply_to||''}"
                placeholder="owner@yourpharmacy.ca (optional)" />
            </div>
          </div>
          <div style="font-size:12px;color:var(--text-muted);">
            After saving, use <strong>Send Test Email</strong> below to check it works.
          </div>
        </div>

        <!-- ── API-based service settings ── -->
        <div id="er-api-section" style="background:var(--surface2);border-radius:var(--radius);padding:16px 20px;margin-bottom:20px;${svc==='mailto'||svc==='smtp'?'display:none;':''}">
          <h4 style="margin:0 0 10px;font-size:14px;">API Settings</h4>
          <div class="alert alert-warning" style="font-size:12.5px;margin:0 0 12px;">
            This service <strong>can't send email from this version</strong> of the POS — it needs a relay
            "Worker URL" that can't be set here. Choose <strong>Send from your email account (SMTP)</strong> above.
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group" style="grid-column:span 2;">
              <label>API Key <span style="color:var(--danger);">*</span></label>
              <input type="password" id="er-apikey" value="${cfg.email_api_key||''}"
                placeholder="Paste your API key here" autocomplete="new-password" />
              <div id="er-apikey-hint" style="font-size:11px;color:var(--text-muted);margin-top:3px;"></div>
            </div>
            <div class="form-group">
              <label>From Email <span style="color:var(--danger);">*</span></label>
              <input type="email" id="er-from-email" value="${cfg.email_from_address||''}"
                placeholder="reports@yourpharmacy.ca" />
              <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Must be verified with your provider.</div>
            </div>
            <div class="form-group">
              <label>Reply-To</label>
              <input type="email" id="er-reply-to" value="${cfg.email_reply_to||''}"
                placeholder="owner@yourpharmacy.ca (optional)" />
            </div>
          </div>
          <div id="er-guide"></div>
        </div>

        <!-- ── Common sender name ── -->
        <div style="background:var(--surface2);border-radius:var(--radius);padding:16px 20px;margin-bottom:20px;">
          <h4 style="margin:0 0 14px;font-size:14px;">Sender &amp; Recipients</h4>
          <div class="form-group">
            <label>Sender Name</label>
            <input type="text" id="er-sender" value="${cfg.email_sender_name||cfg.pharmacy_name||''}"
              placeholder="Pharmacy Name" style="max-width:300px;" />
          </div>
          <hr style="margin:12px 0;" />
          <p style="font-size:12px;color:var(--text-muted);margin:0 0 12px;">
            Comma-separated recipients per report type.
          </p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <div class="form-group">
              <label>Sales, Tax &amp; Method Reports</label>
              <input type="text" id="er-sales" value="${cfg.email_recipients_sales||''}"
                placeholder="accountant@example.com, owner@example.com" />
            </div>
            <div class="form-group">
              <label>Shift Cash Reports</label>
              <input type="text" id="er-shifts" value="${cfg.email_recipients_shifts||''}"
                placeholder="manager@example.com" />
            </div>
            <div class="form-group">
              <label>Order Suggestions</label>
              <input type="text" id="er-orders" value="${cfg.email_recipients_orders||''}"
                placeholder="purchasing@example.com" />
            </div>
            <div class="form-group">
              <label>Products Sold</label>
              <input type="text" id="er-products" value="${cfg.email_recipients_products||''}"
                placeholder="owner@example.com" />
            </div>
            <div class="form-group" style="grid-column:1 / -1;">
              <label>Opening &amp; Closing Sign-offs <span style="font-weight:400;color:var(--text-muted);">(blank = use Sales recipients)</span></label>
              <input type="text" id="er-signoff" value="${cfg.shift_records_recipients||''}"
                placeholder="owner@example.com, rph@example.com" />
            </div>
          </div>
        </div>

        <!-- ── Save & Test ── -->
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button class="btn btn-primary" id="btn-er-save">Save Settings</button>
          <input type="email" id="er-test-addr" placeholder="Test recipient email" style="width:220px;"
            value="${cfg.email_recipients_sales?.split(',')[0]?.trim()||''}" />
          <button class="btn btn-outline" id="btn-er-test">&#9993; Send Test Email</button>
        </div>
        <div id="er-msg" style="margin-top:10px;font-size:13px;min-height:20px;"></div>
      </div>`;

    const smtpSection = content.querySelector('#er-smtp-section');
    const apiSection  = content.querySelector('#er-api-section');
    const msgEl       = content.querySelector('#er-msg');

    /* Resend/SendGrid/Brevo can't send from the desktop app (they need a relay
       Worker URL there is no setting for), so they're no longer offered. A
       pharmacy already set to one still sees it — labelled — with a warning. */
    const mailtoNote = content.querySelector('#er-mailto-note');
    const updateService = (val) => {
      smtpSection.style.display = val === 'smtp'   ? '' : 'none';
      apiSection.style.display  = !['mailto','smtp'].includes(val) ? '' : 'none';
      if (mailtoNote) mailtoNote.style.display = val === 'mailto' ? '' : 'none';
    };
    updateService(svc);
    content.querySelector('#er-service').addEventListener('change', e => updateService(e.target.value));

    /* Quick setup: fill in the SMTP server for common providers, with that
       provider's gotchas (Gmail's App Password; Microsoft retiring password sign-in). */
    const PRESETS = {
      gmail:   { host: 'smtp.gmail.com',        port: '587', enc: 'starttls',
                 hint: '<strong>Gmail:</strong> the username is your full Gmail address. For the password, create an <strong>App Password</strong> — your normal Gmail password will not work. Google Account → Security → turn on <strong>2-Step Verification</strong> → <strong>App passwords</strong> → create one (e.g. "Pharmacy POS") and paste the 16-character code.' },
      outlook: { host: 'smtp-mail.outlook.com', port: '587', enc: 'starttls',
                 hint: '<strong>Outlook.com / Hotmail:</strong> the username is your full address. Microsoft has been switching off password sign-in for other apps — if the test email fails with a sign-in error, this account may not allow it, and Gmail is the simplest alternative.' },
      m365:    { host: 'smtp.office365.com',    port: '587', enc: 'starttls',
                 hint: '<strong>Microsoft 365 (work/school):</strong> your IT administrator must allow <em>SMTP AUTH</em> for this mailbox, and Microsoft is retiring password-only sign-in for it. If the test fails with a sign-in error, ask your IT provider — or use Gmail.' },
      other:   { hint: 'Ask your email or web-hosting provider for their <strong>SMTP server</strong>, <strong>port</strong> and <strong>encryption</strong>, then enter them below.' },
    };
    const presetHint = content.querySelector('#er-preset-hint');
    const showPreset = (key) => {
      content.querySelectorAll('.er-preset').forEach(b => b.classList.toggle('active', b.dataset.preset === key));
      presetHint.innerHTML     = key ? PRESETS[key].hint : '';
      presetHint.style.display = key ? '' : 'none';
    };
    content.querySelectorAll('.er-preset').forEach(btn => btn.addEventListener('click', () => {
      const p = PRESETS[btn.dataset.preset];
      const sel = content.querySelector('#er-service');
      if (sel.value !== 'smtp') { sel.value = 'smtp'; updateService('smtp'); }
      if (p.host) {
        content.querySelector('#er-smtp-host').value = p.host;
        content.querySelector('#er-smtp-port').value = p.port;
        content.querySelector('#er-smtp-enc').value  = p.enc;
      }
      showPreset(btn.dataset.preset);
      content.querySelector('#er-smtp-user').focus();
    }));
    // An account that's already set up: show its provider's tips (only while
    // SMTP is the chosen method — not beside "Not set up")
    const curHost = (cfg.smtp_host || '').trim().toLowerCase();
    const match   = Object.keys(PRESETS).find(k => PRESETS[k].host === curHost);
    if (match && svc === 'smtp') showPreset(match);

    // Auto-fill port when encryption changes
    content.querySelector('#er-smtp-enc')?.addEventListener('change', e => {
      const portMap = { starttls: '587', ssl: '465', none: '25' };
      content.querySelector('#er-smtp-port').value = portMap[e.target.value] || '587';
    });

    const collectConfig = () => ({
      email_service:             content.querySelector('#er-service').value,
      // SMTP
      smtp_host:                 content.querySelector('#er-smtp-host')?.value.trim()      || '',
      smtp_port:                 content.querySelector('#er-smtp-port')?.value.trim()      || '587',
      smtp_encryption:           content.querySelector('#er-smtp-enc')?.value              || 'starttls',
      smtp_username:             content.querySelector('#er-smtp-user')?.value.trim()      || '',
      smtp_password:             content.querySelector('#er-smtp-pass')?.value             || '',
      // API services
      email_api_key:             content.querySelector('#er-apikey')?.value.trim()         || '',
      // Common
      email_from_address:        content.querySelector('#er-smtp-from-email')?.value.trim()
                               || content.querySelector('#er-from-email')?.value.trim()    || '',
      email_reply_to:            content.querySelector('#er-smtp-reply-to')?.value.trim()
                               || content.querySelector('#er-reply-to')?.value.trim()      || '',
      email_sender_name:         content.querySelector('#er-sender').value.trim(),
      email_recipients_sales:    content.querySelector('#er-sales').value.trim(),
      email_recipients_shifts:   content.querySelector('#er-shifts').value.trim(),
      email_recipients_orders:   content.querySelector('#er-orders').value.trim(),
      email_recipients_products: content.querySelector('#er-products').value.trim(),
      shift_records_recipients:  content.querySelector('#er-signoff').value.trim(),
    });

    content.querySelector('#btn-er-save').addEventListener('click', async () => {
      msgEl.textContent = 'Saving…'; msgEl.style.color = 'var(--text-muted)';
      await Config.setMany(collectConfig());
      msgEl.textContent = '✓ Email settings saved.';
      msgEl.style.color = 'var(--success)';
    });

    content.querySelector('#btn-er-test').addEventListener('click', async () => {
      const addr = content.querySelector('#er-test-addr').value.trim();
      if (!addr) { msgEl.textContent = 'Enter a test recipient address.'; msgEl.style.color='var(--danger)'; return; }
      // "mailto" would hand the POS window over to a mail app — never from here
      if (content.querySelector('#er-service').value === 'mailto') {
        msgEl.textContent = 'Email isn\'t set up yet — choose "Send from your email account (SMTP)" first.';
        msgEl.style.color = 'var(--danger)'; return;
      }
      await Config.setMany(collectConfig());
      msgEl.textContent = 'Sending test email…'; msgEl.style.color = 'var(--text-muted)';
      try {
        const result = await EmailAPI.sendTest(addr);
        msgEl.textContent = result.method === 'mailto'
          ? 'Mail client opened — review and send.'
          : `✓ Test email sent to ${addr}. Check your inbox.`;
        msgEl.style.color = 'var(--success)';
      } catch(e) {
        msgEl.innerHTML = SettingsLink.linkify(`✗ ${e.message}`);
        msgEl.style.color = 'var(--danger)';
      }
    });

    /* ── Automated Reports section (appended after save row) ── */
    const autoCfg = await Config.getAll();
    const autoPanel = document.createElement('div');
    autoPanel.innerHTML = `
      <div style="background:var(--surface2);border-radius:var(--radius);padding:16px 20px;margin-top:20px;">
        <h4 style="margin:0 0 14px;font-size:14px;">&#128337; Automated Reports</h4>
        <p style="font-size:12px;color:var(--text-muted);margin:0 0 16px;">
          Automatic reports are sent even when the app is open. Recipients default to the
          Sales &amp; Tax recipients above if the field is left blank.
        </p>

        <!-- Which report sections to include -->
        <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
                    padding:14px 16px;margin-bottom:16px;">
          <div style="font-weight:700;font-size:12px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;">
            Report Sections to Include
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            ${[
              ['summary',   'Sales Summary',          true,  true ],
              ['methods',   'By Payment Method',      true,  false],
              ['tax',       'Tax Breakdown',          true,  false],
              ['products',  'Top Products Sold',      false, false],
              ['btc',       'BTC / Controlled Log',   false, false],
              ['lowstock',  'Low Stock Alert',        false, false],
            ].map(([id,label,def,locked]) => `
              <label style="display:flex;align-items:center;gap:8px;cursor:${locked?'not-allowed':'pointer'};font-size:13px;${locked?'opacity:.7;':''}">
                <input type="checkbox" id="auto-rpt-${id}"
                  ${(autoCfg['auto_rpt_'+id]==='true' || (autoCfg['auto_rpt_'+id]===undefined && def))?'checked':''}
                  ${locked?'disabled checked':''} />
                ${label}${locked?' <span style="font-size:10px;color:var(--text-muted);">(always)</span>':''}
              </label>`).join('')}
          </div>
          <div style="font-size:11px;color:var(--text-muted);margin-top:8px;">
            These sections apply to both daily and monthly emails.
          </div>
        </div>

        <!-- Daily -->
        <div style="border:1px solid var(--border);border-radius:var(--radius);padding:14px 16px;margin-bottom:14px;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
            <label class="toggle-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:600;">
              <input type="checkbox" id="auto-daily-on" ${autoCfg.auto_daily_enabled==='true'?'checked':''} />
              Daily Sales Report
            </label>
          </div>
          <div id="auto-daily-fields" style="${autoCfg.auto_daily_enabled!=='true'?'opacity:.5;pointer-events:none;':''}">
            <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;">
              <div class="form-group" style="margin-bottom:0;">
                <label style="font-size:12px;">Send at (daily)</label>
                <input type="time" id="auto-daily-time" value="${autoCfg.auto_daily_time||'21:00'}"
                       style="width:130px;" />
              </div>
              <div class="form-group" style="margin-bottom:0;flex:1;min-width:200px;">
                <label style="font-size:12px;">Recipients (optional override)</label>
                <input type="text" id="auto-daily-recipients" value="${autoCfg.auto_daily_recipients||''}"
                       placeholder="Uses Sales recipients if blank" />
              </div>
              <button class="btn btn-outline btn-sm" id="btn-send-daily-now" style="white-space:nowrap;">
                &#9993; Send Now
              </button>
            </div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:6px;">
              Sends the previous day's sales summary — so you always get a complete day.
            </div>
          </div>
        </div>

        <!-- Monthly -->
        <div style="border:1px solid var(--border);border-radius:var(--radius);padding:14px 16px;margin-bottom:14px;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
            <label class="toggle-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:600;">
              <input type="checkbox" id="auto-monthly-on" ${autoCfg.auto_monthly_enabled==='true'?'checked':''} />
              Monthly Sales Report
            </label>
          </div>
          <div id="auto-monthly-fields" style="${autoCfg.auto_monthly_enabled!=='true'?'opacity:.5;pointer-events:none;':''}">
            <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;">
              <div class="form-group" style="margin-bottom:0;">
                <label style="font-size:12px;">Send on day of month</label>
                <input type="number" id="auto-monthly-day" min="1" max="28"
                       value="${autoCfg.auto_monthly_day||'1'}" style="width:80px;" />
              </div>
              <div class="form-group" style="margin-bottom:0;flex:1;min-width:200px;">
                <label style="font-size:12px;">Recipients (optional override)</label>
                <input type="text" id="auto-monthly-recipients" value="${autoCfg.auto_monthly_recipients||''}"
                       placeholder="Uses Sales recipients if blank" />
              </div>
              <button class="btn btn-outline btn-sm" id="btn-send-monthly-now" style="white-space:nowrap;">
                &#9993; Send Now
              </button>
            </div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:6px;">
              Sends the previous calendar month's full summary on the chosen day.
            </div>
          </div>
        </div>

        <div style="display:flex;gap:10px;align-items:center;">
          <button class="btn btn-primary btn-sm" id="btn-save-auto">Save Schedule</button>
          <div id="auto-msg" style="font-size:13px;"></div>
        </div>
      </div>`;

    content.querySelector('.settings-section').appendChild(autoPanel);

    /* Toggle enable/disable field dimming */
    const toggleFields = (checkId, fieldsId) => {
      const chk    = content.querySelector('#' + checkId);
      const fields = content.querySelector('#' + fieldsId);
      chk.addEventListener('change', () => {
        fields.style.opacity = chk.checked ? '1' : '0.5';
        fields.style.pointerEvents = chk.checked ? '' : 'none';
      });
    };
    toggleFields('auto-daily-on',   'auto-daily-fields');
    toggleFields('auto-monthly-on', 'auto-monthly-fields');

    const autoMsgEl = content.querySelector('#auto-msg');
    const showAutoMsg = (msg, ok = true) => {
      autoMsgEl.textContent = msg;
      autoMsgEl.style.color = ok ? 'var(--success)' : 'var(--danger)';
      setTimeout(() => { autoMsgEl.textContent = ''; }, 4000);
    };

    /* Save schedule */
    content.querySelector('#btn-save-auto').addEventListener('click', async () => {
      await Config.setMany({
        auto_daily_enabled:     content.querySelector('#auto-daily-on').checked ? 'true' : 'false',
        auto_daily_time:        content.querySelector('#auto-daily-time').value,
        auto_daily_recipients:  content.querySelector('#auto-daily-recipients').value.trim(),
        auto_monthly_enabled:   content.querySelector('#auto-monthly-on').checked ? 'true' : 'false',
        auto_monthly_day:       content.querySelector('#auto-monthly-day').value,
        auto_monthly_recipients: content.querySelector('#auto-monthly-recipients').value.trim(),
        // Report section selection
        auto_rpt_methods:  content.querySelector('#auto-rpt-methods').checked  ? 'true' : 'false',
        auto_rpt_tax:      content.querySelector('#auto-rpt-tax').checked      ? 'true' : 'false',
        auto_rpt_products: content.querySelector('#auto-rpt-products').checked ? 'true' : 'false',
        auto_rpt_btc:      content.querySelector('#auto-rpt-btc').checked      ? 'true' : 'false',
        auto_rpt_lowstock: content.querySelector('#auto-rpt-lowstock').checked ? 'true' : 'false',
      });
      showAutoMsg('✓ Schedule saved.');
    });

    /* Send Daily Now */
    content.querySelector('#btn-send-daily-now').addEventListener('click', async () => {
      const btn = content.querySelector('#btn-send-daily-now');
      btn.disabled = true; btn.textContent = 'Sending…';
      const recipients = content.querySelector('#auto-daily-recipients').value.trim()
                      || content.querySelector('#er-sales').value.trim();
      if (!recipients) { showAutoMsg('No recipients configured.', false); btn.disabled=false; btn.textContent='⊕ Send Now'; return; }
      const yesterday = localDateStr(new Date(Date.now() - 86400000));
      try {
        await Scheduler.sendDailyNow(yesterday, recipients);
        showAutoMsg(`✓ Daily report for ${yesterday} sent.`);
      } catch(e) {
        showAutoMsg(`✗ ${e.message}`, false);
      } finally {
        btn.disabled = false; btn.innerHTML = '&#9993; Send Now';
      }
    });

    /* Send Monthly Now */
    content.querySelector('#btn-send-monthly-now').addEventListener('click', async () => {
      const btn = content.querySelector('#btn-send-monthly-now');
      btn.disabled = true; btn.textContent = 'Sending…';
      const recipients = content.querySelector('#auto-monthly-recipients').value.trim()
                      || content.querySelector('#er-sales').value.trim();
      if (!recipients) { showAutoMsg('No recipients configured.', false); btn.disabled=false; btn.textContent='⊕ Send Now'; return; }
      const now = new Date();
      const year  = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
      const month = now.getMonth() === 0 ? 12 : now.getMonth();
      try {
        await Scheduler.sendMonthlyNow(year, month, recipients);
        const mn = new Date(year, month-1, 1).toLocaleString('en-CA', { month:'long', year:'numeric' });
        showAutoMsg(`✓ Monthly report for ${mn} sent.`);
      } catch(e) {
        showAutoMsg(`✗ ${e.message}`, false);
      } finally {
        btn.disabled = false; btn.innerHTML = '&#9993; Send Now';
      }
    });
  }

  async _renderSQL(content) {
    // Only functional inside the Electron desktop app
    if (!window.electronAPI) {
      content.innerHTML = `
        <div class="settings-section">
          <h3>WinRx Connection (SQL Server)</h3>
          <div class="alert alert-info">
            The WinRx connection can only be set up in the <strong>Pharmacy POS desktop app</strong>.
          </div>
        </div>`;
      return;
    }

    // Load current config
    const cfg      = await window.electronAPI.getSqlConfig();
    const docTable = (await Config.get('doc_table_name'))   || '';
    const pdfDir   = (await Config.get('winrx_pdf_folder')) || '';

    content.innerHTML = `
      <div class="settings-section">
        <h3>WinRx Connection (SQL Server)</h3>
        <div class="alert alert-info" style="font-size:13px;">
          Connect directly to your local WinRx SQL Server. Each pharmacy location can have different
          credentials stored in the app's data folder — no Cloudflare Worker needed.
        </div>

        <div id="sql-status-banner" style="margin-bottom:16px;padding:10px 14px;border-radius:6px;font-size:13px;
             background:${cfg.connected ? 'rgba(25,135,84,.1)' : 'rgba(220,53,69,.08)'};
             border:1px solid ${cfg.connected ? 'rgba(25,135,84,.3)' : 'rgba(220,53,69,.25)'};
             color:${cfg.connected ? 'var(--success)' : 'var(--danger)'};">
          ${cfg.connected
            ? `&#10003; Connected — ${cfg.server} / ${cfg.database}`
            : '&#10007; Not connected — enter credentials below and click Save &amp; Connect'}
        </div>

        <div class="form-group">
          <label>SQL Server <span style="font-weight:400;color:var(--text-muted);">(e.g. HOSTNAME\\SQLEXPRESS)</span></label>
          <input type="text" id="sql-server" value="${cfg.server || ''}"
                 placeholder="SERVER-PC\\SQLEXPRESS" />
        </div>
        <div class="form-group">
          <label>Database</label>
          <input type="text" id="sql-database" value="${cfg.database || 'winrxdata'}"
                 placeholder="winrxdata" />
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div class="form-group">
            <label>Username</label>
            <input type="text" id="sql-user" value="${cfg.user || ''}"
                   placeholder="SQL Server login" autocomplete="username" />
          </div>
          <div class="form-group">
            <label>Password</label>
            <input type="password" id="sql-pass" value="${cfg.password || ''}"
                   placeholder="SQL Server password" autocomplete="new-password" />
          </div>
        </div>

        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:4px;">
          <button class="btn btn-outline" id="btn-sql-test">&#9654; Test Connection</button>
          <button class="btn btn-primary" id="btn-sql-save">&#10003; Save &amp; Connect</button>
          <span id="sql-action-status" style="font-size:13px;"></span>
        </div>
        <div id="sql-test-result" style="margin-top:10px;font-size:13px;display:none;
             padding:8px 12px;border-radius:6px;"></div>

        <hr style="margin:20px 0;" />
        <h3>Patient Documents</h3>
        <p class="text-muted" style="font-size:13px;margin-bottom:12px;">
          WinRx keeps patient documents as files in its own PDF folder and stores only the
          filename against the patient. With that folder set, each Rx pickup confirmation is
          written there and attached to the patient automatically. <strong>Leave it blank
          and nothing is attached</strong> — scanning the printed receipt keeps working either way.
        </p>
        <div class="form-group">
          <label>WinRx PDF folder</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <code id="sql-pdf-folder-show" style="font-size:13px;">${pdfDir
              ? String(pdfDir).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
              : '<span style="color:var(--danger);">not set — nothing is attached</span>'}</code>
            <a href="#" data-goto="folders" data-goto-field="#fd-doc-pdf" style="font-size:13px;">Change in Save Folders &rarr;</a>
          </div>
          <small class="text-muted">
            The folder WinRx opens documents from — the same one named in a
            &ldquo;File Not Found&rdquo; message. It lives with every other folder the POS writes
            to, under Folders &amp; Backup &rarr; Save Folders.
          </small>
        </div>
        <div class="form-group">
          <label>Document table <span style="font-weight:400;color:var(--text-muted);">(leave blank to detect automatically)</span></label>
          <input type="text" id="sql-doc-table" value="${docTable}" placeholder="DOCUMENTS" />
          <small class="text-muted" id="sql-doc-table-status"></small>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button class="btn btn-outline" id="btn-doc-check">&#9654; Check document filing</button>
          <span class="text-muted" style="font-size:12px;">Checks the folder and the table. Files nothing.</span>
        </div>
        <div id="doc-check-result" style="margin-top:10px;font-size:13px;display:none;
             padding:10px 12px;border-radius:6px;background:var(--surface);border:1px solid var(--border);"></div>

        <hr style="margin:20px 0;" />
        <div class="alert alert-info" style="font-size:12px;">
          <strong>Where is this saved?</strong> Credentials are stored in
          <code>%AppData%\\pharmacy-pos\\sql-config.json</code> on this PC. Each computer running
          the app can have its own SQL server connection — ideal for multi-location pharmacies.
        </div>
      </div>`;

    const statusEl  = content.querySelector('#sql-status-banner');
    const resultEl  = content.querySelector('#sql-test-result');
    const actionEl  = content.querySelector('#sql-action-status');

    const getFields = () => ({
      server:   content.querySelector('#sql-server').value.trim(),
      database: content.querySelector('#sql-database').value.trim() || 'winrxdata',
      user:     content.querySelector('#sql-user').value.trim(),
      password: content.querySelector('#sql-pass').value,
    });

    content.querySelector('#btn-sql-test').addEventListener('click', async () => {
      const cfg = getFields();
      if (!cfg.server || !cfg.user) {
        resultEl.style.display = 'block';
        resultEl.style.background = 'rgba(220,53,69,.08)';
        resultEl.style.border = '1px solid rgba(220,53,69,.25)';
        resultEl.style.color = 'var(--danger)';
        resultEl.textContent = 'Enter server and username before testing.';
        return;
      }
      resultEl.style.display = 'block';
      resultEl.style.background = 'rgba(13,110,253,.06)';
      resultEl.style.border = '1px solid rgba(13,110,253,.2)';
      resultEl.style.color = 'var(--text-muted)';
      resultEl.textContent = 'Testing connection…';
      const res = await window.electronAPI.testSqlConnection(cfg);
      resultEl.style.background = res.ok ? 'rgba(25,135,84,.08)' : 'rgba(220,53,69,.08)';
      resultEl.style.border      = res.ok ? '1px solid rgba(25,135,84,.3)' : '1px solid rgba(220,53,69,.25)';
      resultEl.style.color       = res.ok ? 'var(--success)' : 'var(--danger)';
      resultEl.textContent       = (res.ok ? '✓ ' : '✗ ') + res.message;
    });

    content.querySelector('#btn-sql-save').addEventListener('click', async () => {
      const cfg = getFields();
      if (!cfg.server || !cfg.user) {
        actionEl.style.color = 'var(--danger)';
        actionEl.textContent = 'Server and username are required.';
        return;
      }
      actionEl.style.color = 'var(--text-muted)';
      actionEl.textContent = 'Saving and connecting…';
      const res = await window.electronAPI.saveSqlConfig(cfg);
      actionEl.style.color = res.ok ? 'var(--success)' : 'var(--danger)';
      actionEl.textContent = (res.ok ? '✓ ' : '✗ ') + res.message;
      // Update the status banner
      statusEl.style.background = res.ok ? 'rgba(25,135,84,.1)' : 'rgba(220,53,69,.08)';
      statusEl.style.border      = res.ok ? '1px solid rgba(25,135,84,.3)' : '1px solid rgba(220,53,69,.25)';
      statusEl.style.color       = res.ok ? 'var(--success)' : 'var(--danger)';
      statusEl.textContent       = res.ok
        ? `✓ Connected — ${cfg.server} / ${cfg.database}`
        : `✗ Not connected — ${res.message}`;
      if (res.ok) Audit.configChange('SQL connection credentials updated');
    });

    const docTableEl = content.querySelector('#sql-doc-table');
    docTableEl.addEventListener('change', async () => {
      const v = docTableEl.value.trim();
      await Config.set('doc_table_name', v);
      content.querySelector('#sql-doc-table-status').textContent =
        v ? `Saved — documents will be written to ${v}.` : 'Saved — the table will be detected automatically.';
      Audit.configChange(`WinRx document table set to ${v || '(automatic)'}`);
    });

    // The WinRx PDF folder moved to Folders & Backup → Save Folders (2.1.18).

    // Read-only end-to-end check — the two things that stop a document being
    // attached are the folder and the table, and neither showed itself before:
    // a pickup just said "saved (folder)" and nothing reached the patient.
    const docCheckEl = content.querySelector('#doc-check-result');
    content.querySelector('#btn-doc-check').addEventListener('click', async () => {
      docCheckEl.style.display = 'block';
      docCheckEl.textContent   = 'Checking…';
      let r;
      try {
        r = await PharmacyDashboardAPI.checkDocumentFiling();
      } catch (e) {
        docCheckEl.innerHTML = '<span style="color:var(--danger);">Check failed: </span>';
        docCheckEl.firstChild.appendChild(document.createTextNode(e.message));
        return;
      }
      const row = (ok, label, msg) =>
        `<div style="margin:3px 0;"><span style="color:${ok ? 'var(--success)' : 'var(--danger)'};">` +
        `${ok ? '&#10003;' : '&#9888;'}</span> <strong>${label}:</strong> ${msg}</div>`;
      const both = r.folderOk && r.tableOk;
      docCheckEl.innerHTML =
        row(r.folderOk, 'WinRx PDF folder', r.folderMsg) +
        row(r.tableOk,  'Document table',   r.tableMsg) +
        `<div style="margin-top:8px;font-weight:600;color:${both ? 'var(--success)' : 'var(--danger)'};">` +
        (both
          ? 'Pickup documents will be attached to the patient in WinRx.'
          : 'Pickup documents are NOT being attached — fix the item(s) above.') +
        '</div>';
    });
  }

  _renderBackup(content) {
    content.innerHTML = `
      <div class="settings-section">
        <h3>Database Backup</h3>
        <p class="text-muted" style="font-size:13px;margin-bottom:16px;">
          The database is stored in your browser's IndexedDB. Export it here for backup.
          To restore, use the import option.
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
          <button class="btn btn-primary" id="btn-export">&#8659; Export Database (.sqlite)</button>
          <button class="btn btn-outline" id="btn-export-json">&#8659; Export All Data (.json)</button>
        </div>
        <hr style="margin:16px 0;" />

        <h4 style="margin-bottom:10px;font-size:14px;">Automatic Nightly Backup</h4>
        <p class="text-muted" style="font-size:13px;margin-bottom:12px;">
          Saves a <code>.sqlite</code> copy of the database to a folder every night.
          Point this at a OneDrive / network / external-drive folder (ideally on an
          encrypted/BitLocker location) so a copy lives off this PC.
        </p>
        <div class="form-group" style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" id="auto-backup-enabled" style="width:auto;" />
          <label for="auto-backup-enabled" style="margin:0;">Enable automatic nightly backup</label>
        </div>
        <div class="form-group" style="max-width:160px;">
          <label>Time</label>
          <input type="time" id="auto-backup-time" value="23:30" />
        </div>
        <div class="form-group">
          <label>Backup folder</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <code id="auto-backup-folder-show" style="font-size:13px;">(not set)</code>
            <a href="#" data-goto="folders" data-goto-field="#fd-backup" style="font-size:13px;">Change in Save Folders &rarr;</a>
          </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
          <button class="btn btn-primary" id="btn-save-backup">Save Backup Settings</button>
          <button class="btn btn-outline" id="btn-backup-now">&#128190; Back Up Now</button>
        </div>
        <div id="auto-backup-msg" style="margin-top:4px;font-size:13px;"></div>
        <hr style="margin:16px 0;" />
        <h4 style="margin-bottom:10px;font-size:14px;">Import / Restore</h4>
        <div class="alert alert-danger">
          <strong>Warning:</strong> Importing will overwrite your current database.
        </div>
        <div class="form-group">
          <label>Select .sqlite backup file</label>
          <input type="file" id="import-file" accept=".sqlite,.db" />
        </div>
        <button class="btn btn-danger" id="btn-import">Import & Restore</button>
        <div id="backup-msg" style="margin-top:8px;font-size:13px;"></div>
      </div>`;

    // ── Automatic nightly backup: load saved settings + wire controls ──
    (async () => {
      const enabled = (await Config.get('auto_backup_enabled')) === 'true';
      const time    = (await Config.get('auto_backup_time')) || '23:30';
      const folder  = (await Config.get('auto_backup_folder')) || '';
      const cb = content.querySelector('#auto-backup-enabled');
      const tm = content.querySelector('#auto-backup-time');
      const fd = content.querySelector('#auto-backup-folder-show');
      if (cb) cb.checked = enabled;
      if (tm) tm.value = time;
      if (fd) fd.textContent = folder || '(not set)';
    })();

    const backupMsg = content.querySelector('#auto-backup-msg');
    content.querySelector('#btn-save-backup')?.addEventListener('click', async () => {
      const enabled = content.querySelector('#auto-backup-enabled').checked;
      const time    = content.querySelector('#auto-backup-time').value || '23:30';
      // The folder itself lives in Save Folders now (one place for every path)
      const folder  = (await Config.get('auto_backup_folder')) || '';
      if (enabled && !folder) {
        backupMsg.innerHTML = 'Set the backup folder in <a href="#" data-goto="folders" data-goto-field="#fd-backup">Save Folders</a> first.';
        backupMsg.style.color = 'var(--danger)'; return;
      }
      await Config.setMany({
        auto_backup_enabled: enabled ? 'true' : 'false',
        auto_backup_time:    time,
      });
      Audit.configChange('Automatic backup settings updated');
      backupMsg.textContent = enabled
        ? `Saved. Nightly backup at ${time} → ${folder}`
        : 'Saved. Automatic backup is off.';
      backupMsg.style.color = 'var(--success)';
    });

    content.querySelector('#btn-backup-now')?.addEventListener('click', async () => {
      const folder = (await Config.get('auto_backup_folder')) || '';
      if (!folder) {
        backupMsg.innerHTML = 'Set the backup folder in <a href="#" data-goto="folders" data-goto-field="#fd-backup">Save Folders</a> first.';
        backupMsg.style.color = 'var(--danger)'; return;
      }
      backupMsg.textContent = 'Backing up…'; backupMsg.style.color = 'var(--text-muted)';
      try {
        const res = await Scheduler.runBackupNow(folder);
        if (res && res.ok) {
          Audit.configChange('Manual database backup');
          backupMsg.textContent = `✓ Backed up to ${res.path}`; backupMsg.style.color = 'var(--success)';
        } else {
          backupMsg.textContent = 'Backup failed: ' + (res?.error || 'unknown error'); backupMsg.style.color = 'var(--danger)';
        }
      } catch(e) {
        backupMsg.textContent = 'Backup failed: ' + e.message; backupMsg.style.color = 'var(--danger)';
      }
    });

    content.querySelector('#btn-export').addEventListener('click', () => {
      try {
        const exported = DB.exportDb();
        if (!exported) { alert('Cannot export: database not initialised yet.'); return; }
        const blob = new Blob([exported], { type: 'application/octet-stream' });
        _downloadBlob(blob, `pharmacy_pos_backup_${_dateStr()}.sqlite`);
        Audit.configChange('Database exported (sqlite)');
      } catch(e) { alert('Export error: ' + e.message); }
    });

    content.querySelector('#btn-export-json').addEventListener('click', () => {
      try {
        const data = {
          exported_at:   new Date().toISOString(),
          patients:      DB.all('SELECT * FROM patients'),
          transactions:  DB.all('SELECT * FROM transactions'),
          items:         DB.all('SELECT * FROM transaction_items'),
          payments:      DB.all('SELECT * FROM payments'),
          custom_products: DB.all('SELECT * FROM custom_products'),
          staff:         DB.all('SELECT staff_id,name,role,active,created_at FROM staff'),
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        _downloadBlob(blob, `pharmacy_pos_export_${_dateStr()}.json`);
        Audit.configChange('Database exported (JSON)');
      } catch(e) { alert('Export error: ' + e.message); }
    });

    content.querySelector('#btn-import').addEventListener('click', async () => {
      const file = content.querySelector('#import-file').files[0];
      const msg  = content.querySelector('#backup-msg');
      if (!file) { msg.textContent = 'Select a file first.'; msg.style.color='var(--danger)'; return; }
      if (!confirm('This will OVERWRITE your current database. Are you sure?')) return;
      try {
        const buf  = await file.arrayBuffer();
        const data = new Uint8Array(buf);
        // Save to IDB directly
        const idb   = await new Promise((res, rej) => {
          const r = indexedDB.open('PharmacyPOS', 1);
          r.onsuccess = e => res(e.target.result);
          r.onerror   = e => rej(e.target.error);
        });
        const tx    = idb.transaction('sqlite_store', 'readwrite');
        tx.objectStore('sqlite_store').put(data, 'pharmacy_pos_db');
        await new Promise(res => { tx.oncomplete = res; });
        Audit.configChange('Database restored from backup');
        msg.textContent = 'Restored. Reload the page to apply.';
        msg.style.color = 'var(--success)';
      } catch(e) {
        msg.textContent = 'Import failed: ' + e.message;
        msg.style.color = 'var(--danger)';
      }
    });
  }

  detach() {
    this._shopStatusEvents?.abort();
    this._shelfTagQueueEvents?.abort();
    this._detached = true;
    if (this._narc && this._narc.detach) { try { this._narc.detach(); } catch (_) {} }
    this._narc = null;
    if (this._onConfigChanged) window.removeEventListener('config-changed', this._onConfigChanged);
    clearTimeout(this._healthTimer);
  }

  _renderUpdates(content) {
    const REPO = 'BC-Pharmacy-Softwares/pharmacy-pos';
    const current = window.APP_VERSION || '?';

    content.innerHTML = `
      <h3>Software Updates</h3>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:20px;max-width:520px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <div>
            <div style="font-size:13px;color:var(--text-muted);margin-bottom:2px;">Installed version</div>
            <div style="font-size:20px;font-weight:700;color:var(--primary);">v${current}</div>
          </div>
          <button class="btn btn-primary" id="btn-check-update">Check for Updates</button>
        </div>
        <div id="update-status" style="font-size:13px;color:var(--text-muted);min-height:24px;"></div>
        <div id="update-action" style="margin-top:14px;display:none;"></div>
      </div>

      <div style="max-width:520px;margin-top:18px;display:flex;gap:14px;align-items:flex-start;
                  background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:16px;">
        <img src="img/pharmaid-logo.png?v=1" alt="" id="about-pharmaid-logo" width="52" height="52"
             style="flex:none;border-radius:12px;display:block;" />
        <div style="font-size:12px;color:var(--text-muted);line-height:1.55;">
          <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:4px;">pharmaid</div>
          Pharmacy POS is built by pharmaid for Canadian pharmacies — a till that works
          <em>with</em> the dispensary rather than beside it, joining WinRx, McKesson and your card
          terminal so prescriptions, stock and payments stay in step.
          <div style="margin-top:10px;">
            <a href="https://pharmaid.ca" id="about-pharmaid"
               style="color:var(--primary);font-weight:600;text-decoration:none;">pharmaid.ca</a>
          </div>
        </div>
      </div>
      `;

    const statusEl = content.querySelector('#update-status');
    const actionEl = content.querySelector('#update-action');

    // Open in the real browser — a plain link would navigate the POS window
    // away from the running app (same trap as the mailto branch in 1.4.8).
    const logoEl = content.querySelector('#about-pharmaid-logo');
    if (logoEl) logoEl.addEventListener('error', () => { logoEl.style.display = 'none'; });

    content.querySelector('#about-pharmaid').addEventListener('click', (e) => {
      e.preventDefault();
      const url = 'https://pharmaid.ca';
      if (window.electronAPI?.openExternal) window.electronAPI.openExternal(url);
      else window.open(url, '_blank', 'noopener');
    });

    content.querySelector('#btn-check-update').addEventListener('click', async () => {
      statusEl.textContent = 'Checking for updates…';
      statusEl.style.color = 'var(--text-muted)';
      actionEl.style.display = 'none';

      try {
        const resp = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
          headers: { Accept: 'application/vnd.github+json' }
        });
        // GitHub answers 404 when the repo simply has no releases yet — that's a
        // normal state, not a failure. (It also 404s on a private repo, but this
        // one is public, so 404 here always means "nothing published yet".)
        if (resp.status === 404) {
          statusEl.textContent = 'No releases published yet — this is the newest build.';
          return;
        }
        if (!resp.ok) throw new Error(`GitHub API returned ${resp.status}`);
        const data = await resp.json();

        const tag = (data.tag_name || '').replace(/^v/, '');
        const isNewer = _semverGt(tag, current);

        if (!tag) {
          statusEl.textContent = 'No releases published yet.';
        } else if (isNewer) {
          statusEl.textContent = `Update available: v${tag}`;
          statusEl.style.color = 'var(--success, green)';

          // Prefer the NSIS installer ("Pharmacy POS Setup 1.4.3.exe") — the build also
          // produces PharmacyPOS-Portable.exe, which RUNS the new version without
          // upgrading the installed one. Picking that by accident leaves the old build
          // in place and the update silently does nothing.
          const exes  = (data.assets || []).filter(a => /\.exe$/i.test(a.name));
          const asset = exes.find(a => /setup/i.test(a.name))
                     || exes.find(a => !/portable/i.test(a.name))
                     || exes[0];
          const downloadUrl = asset?.browser_download_url || data.html_url;
          const notes = data.body ? data.body.substring(0, 300) : '';

          actionEl.innerHTML = `
            ${notes ? `<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;white-space:pre-wrap;">${notes}</div>` : ''}
            <button class="btn btn-primary" id="btn-download-update">Download v${tag}</button>
            <span style="font-size:12px;color:var(--text-muted);margin-left:10px;">Opens in browser — run the installer when downloaded</span>`;
          actionEl.style.display = 'block';

          actionEl.querySelector('#btn-download-update').addEventListener('click', () => {
            if (window.electronAPI?.openExternal) window.electronAPI.openExternal(downloadUrl);
            else window.open(downloadUrl, '_blank');
          });
        } else {
          statusEl.textContent = `You're up to date. (Latest: v${tag})`;
          statusEl.style.color = 'var(--success, green)';
        }
      } catch (e) {
        statusEl.textContent = 'Could not check for updates: ' + e.message;
        statusEl.style.color = 'var(--danger)';
      }
    });
  }
}

function _downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function _dateStr() {
  return localDateStr();
}

function _semverGt(a, b) {
  const p = v => String(v || '0').split('.').map(n => parseInt(n) || 0);
  const [a1, a2, a3] = p(a);
  const [b1, b2, b3] = p(b);
  return a1 > b1 || (a1 === b1 && a2 > b2) || (a1 === b1 && a2 === b2 && a3 > b3);
}
