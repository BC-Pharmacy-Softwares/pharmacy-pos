/* ============================================================
   settings-health.js — "Is the POS set up properly?" + deep links

   SettingsHealth.check() → a list of problems. Used by the Settings
     sidebar badges, the Settings Overview page, and the ⚠ count on
     the POS "⚙ Settings" button.
       level 'warn'  — something is silently not working: records not
                       saved, email can't send, backups off, sign-offs
                       can't use a pharmacist's PIN/signature.
       level 'setup' — an optional feature simply isn't configured.
     Keep 'warn' for real problems: it is what shows on the POS button,
     and a badge that is always on gets ignored.

   SettingsLink turns a "Settings → …" phrase inside an error message
     into a link that opens that exact setting (and flashes the field).
   ============================================================ */

const SettingsHealth = (() => {
  const FOLDERS = [
    { key: 'shift_records_folder', field: '#fd-shift',  name: 'Opening & closing sign-off folder' },
    { key: 'btc_records_folder',   field: '#fd-btc',    name: 'BTC records folder' },
    { key: 'auto_backup_folder',   field: '#fd-backup', name: 'Nightly backup folder' },
    { key: 'winrx_pdf_folder',     field: '#fd-doc-pdf', name: 'PDF Receipt folder' },
    { key: 'google_feed_folder',   field: '#fd-google', name: 'Google feed folder' },
  ];

  /* How old a WinRx dispense import may be before it is reported. The count
     cadence defaults to 30 days, but a PERPETUAL inventory is meant to be
     current: a week of dispenses missing from the book is a week of balances
     that read high, and it is the figure a pharmacist compares a physical
     count against. Deliberately not a setting — a knob to turn this warning
     off is a knob to hide an incomplete narcotic record. */
  const NARC_SYNC_STALE_DAYS = 7;

  /* Today, from LOCAL parts. Never toISOString() — that is the 1.4.7 bug that
     filed every evening sign-off under the next day. */
  function _today() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /* Ask the desktop app whether a folder exists and can be written to.
     Cached ~60 s so clicking around Settings doesn't hit the disk each time.
     Returns null when it can't tell (browser, or a build without the IPC). */
  const _cache = new Map();                      // path → { at, res }
  async function checkFolder(p, { fresh = false } = {}) {
    if (!p || !window.electronAPI?.checkFolder) return null;
    const hit = _cache.get(p);
    if (!fresh && hit && Date.now() - hit.at < 60000) return hit.res;
    let res = null;
    try { res = await window.electronAPI.checkFolder(p); } catch (_) {}
    _cache.set(p, { at: Date.now(), res });
    return res;
  }

  /* Can the POS actually send email? Only SMTP works from the desktop app:
     Resend/SendGrid/Brevo need a Worker URL there is no setting for. */
  function emailProblem(c) {
    const svc = c.email_service || 'mailto';
    if (svc === 'mailto') return 'Email is not set up — reports and sign-offs are not being emailed.';
    if (svc === 'smtp') {
      return (c.smtp_host && c.smtp_username && c.smtp_password)
        ? '' : 'SMTP email details are incomplete — emails will fail.';
    }
    return c.worker_url ? '' : `Email is set to ${svc}, which can't send from this version — choose SMTP instead.`;
  }

  async function check({ fresh = false } = {}) {
    const c   = await Config.getAll();
    const out = [];
    const add = (tab, level, msg, field = '') => out.push({ tab, level, msg, field });

    if (!c.pharmacy_name)
      add('pharmacy', 'warn', 'Pharmacy name is missing — it prints on receipts and sign-offs.', '#ph-name');

    const staff = (DB.getAllStaff ? DB.getAllStaff() : []).filter(s => s.active);
    if (!staff.some(s => s.license_number))
      add('staff', 'warn', 'No pharmacist has a License # — sign-offs can only be typed by hand, with no PIN or saved signature.');

    // 1.4.19: the check follows whichever terminal is selected. A standalone
    // terminal needs no setup, and "No card terminal" is a choice, not a fault.
    const termType = c.terminal_type || 'clover';
    if (termType === 'clover' && !c.clover_device_ip) {
      add('clover', 'setup', 'Card terminal is not set up.', '#cl-device-ip');
    } else if (termType === 'moneris' && !(c.moneris_host && c.moneris_port)) {
      add('clover', 'setup', 'The Moneris terminal address is not set.', '#mn-host');
    }

    if (window.electronAPI?.getSqlConfig) {
      try {
        const sq = await window.electronAPI.getSqlConfig();
        if (!sq?.connected) add('sql', 'warn', 'WinRx is not connected — patient and prescription lookups won\'t work.', '#sql-server');
      } catch (_) {}
    }

    if (!c.mckesson_username || !c.mckesson_password) {
      add('mckesson', 'setup', 'McKesson login is not entered.', '#mk-user');
    } else {
      if (!c.mckesson_account)  add('mckesson', 'warn', 'McKesson Account # is missing — order uploads will fail.', '#mk-account');
      if (!c.mckesson_customer) add('mckesson', 'warn', 'McKesson Customer # is missing — invoices and catalog sync will fail.', '#mk-customer');
    }

    if (window.electronAPI && !c.receipt_printer)
      add('printer', 'setup', 'No receipt printer chosen — the print dialog appears for every receipt.', '#sel-printer');

    const em = emailProblem(c);
    if (em) add('emailreports', 'warn', em, '#er-service');
    if (!c.shift_records_recipients && !c.email_recipients_sales)
      add('emailreports', 'warn', 'No one is set to receive opening & closing sign-offs.', '#er-signoff');

    if (!c.shift_records_folder) add('folders', 'warn',  'Opening & closing sign-offs are not being saved as PDFs.', '#fd-shift');
    if (!c.btc_records_folder)   add('folders', 'warn',  'BTC sale records are not being saved as PDFs.', '#fd-btc');
    if (!c.winrx_pdf_folder)     add('folders', 'setup', 'PDF Receipt folder is not set — receipts are not attached to the patient in WinRx.', '#fd-doc-pdf');

    /* Narcotic count book (2.1.3). An empty register is 'setup' — a pharmacy
       not using the feature must not light the POS badge for ever (gotcha 11).
       Once drugs ARE registered, each of these is the book quietly disagreeing
       with the shelf, which is exactly what 'warn' is for. */
    try {
      if (DB.narcDrugs) {
        const registered = DB.narcDrugs({ activeOnly: true });
        if (!registered.length) {
          add('narcotics', 'setup',
            'No narcotics are being counted — the drug register is empty.', '#nx-open');
        } else {
          const days = parseInt(c.narc_count_days, 10);
          const { rows, summary } = Narcotics.balances({ globalCountDays: days > 0 ? days : null });
          if (summary.open_variances)
            add('narcotics', 'warn',
              `${summary.open_variances} narcotic count discrepanc${summary.open_variances === 1 ? 'y has' : 'ies have'} ` +
              'not been resolved.', '#nx-open');
          if (summary.negative)
            add('narcotics', 'warn',
              `${summary.negative} narcotic balance${summary.negative === 1 ? ' is' : 's are'} below zero — ` +
              'more has been recorded leaving than ever came in.', '#nx-open');
          const neverWithMoves = rows.filter(r => r.never_counted && r.move_count > 0).length;
          if (neverWithMoves)
            add('narcotics', 'warn',
              `${neverWithMoves} narcotic${neverWithMoves === 1 ? '' : 's'} ha${neverWithMoves === 1 ? 's' : 've'} ` +
              `movements recorded but ha${neverWithMoves === 1 ? 's' : 've'} never been counted against the shelf.`,
              '#nx-open');
          const overdue = summary.overdue - neverWithMoves;
          if (overdue > 0)
            add('narcotics', 'warn',
              `${overdue} narcotic count${overdue === 1 ? ' is' : 's are'} overdue.`, '#nx-days');

          /* THE PERPETUAL IS ONLY AS CURRENT AS THE LAST WinRx IMPORT, and that
             import is a button somebody has to press. `narc_last_sync` was
             written from 2.1.3 but nothing except the sync page ever read it, so
             a pharmacy that never pressed Import saw a book that looked complete
             while every balance read HIGH — and there is no second source to
             notice it: a prescription that is 100% covered never reaches the
             till at all, so the POS has no record of it either. Dispensing is
             the one side of the perpetual the POS cannot observe for itself.
             Silently showing less than the truth is this project's recurring
             fault (1.4.10, 1.4.13, 1.4.16, 1.4.18), and on a narcotic count book
             it is a regulatory problem rather than a cosmetic one. */
          const withDin  = registered.filter(d => d.din);
          const lastSync = String(c.narc_last_sync || '').slice(0, 10);
          if (!withDin.length) {
            /* A register of hand-entered or behind-the-counter drugs with no
               DINs is a legitimate setup that WinRx cannot contribute to, so
               this is 'setup', not 'warn' — a badge that is always lit gets
               ignored (gotcha 11). */
            add('narcotics', 'setup',
              'No registered narcotic has a DIN, so WinRx fills cannot be matched — the book ' +
              'shows only what is entered by hand.', '#nx-open');
          } else if (!lastSync) {
            add('narcotics', 'warn',
              'WinRx dispenses have never been imported, so nothing dispensed has come off the ' +
              'narcotic book — every balance reads high.', '#nx-open');
          } else {
            const since = Narcotics.daysBetween(lastSync, _today());
            if (since != null && since > NARC_SYNC_STALE_DAYS)
              add('narcotics', 'warn',
                `WinRx dispenses were last imported ${since} days ago — anything dispensed since ` +
                'then is still sitting on the narcotic book.', '#nx-open');
          }
        }
      }
    } catch (_) { /* a check must never break the Settings page */ }

    /* Google Local Listings. Reported only once the pharmacy has started
       setting it up. A shop that never touches
       this must not carry a badge for it for ever (gotcha 11). Each of these
       is the feature switched on and silently publishing nothing, which is
       exactly what 'warn' is for. */
    if (c.google_merchant_id || c.google_feed_enabled === 'true') {
      let gCats = [];
      try { gCats = JSON.parse(c.google_feed_categories || '[]'); } catch (_) {}
      if (!c.google_merchant_id && c.google_feed_route === 'provider')
        add('google', 'warn', 'Google Local Listings has no Merchant Center ID — nothing can be published.', '#gf-merchant');
      if (!c.google_store_code)
        add('google', 'warn', 'Google Local Listings has no store code — Google cannot tell which shop the stock is in.', '#gf-store');
      if (!gCats.length && !DB.getGoogleSelectedProducts?.().length)
        add('google', 'warn', 'No categories or individual products are selected for Google.', '#gf-cats');
      if (c.google_feed_enabled === 'true' && !c.google_feed_folder)
        add('folders', 'warn', 'The daily Google feed is on but has no folder to write to.', '#fd-google');
      /* Point of sale sources is Google's route for an APPROVED data provider
         submitting for its retailer customers, so a shop uploading for itself
         is refused with "Invalid target customer — No permission to upload data
         for this customer" and publishes nothing. The POS cannot read Merchant
         Center's processing results, so uploading nightly into a refusal is
         silent failure (1.4.10 / 2.1.1). Clears when the owner confirms Merchant
         Center has accepted it, so it is not a badge that is lit for ever. */
      /* Only the PROVIDER route is warned about, and only while it is in use.
         It is the one Google refuses a shop outright, and the tick box clears
         it once Merchant Center really has accepted the feed. On the merchant
         route there is no target_customer_id and no refusal to warn about, so
         warning there would be a badge that is always lit (gotcha 11) — a run
         that fails is still reported on the page and in the sync result. */
      if (c.google_feed_route === 'provider' && c.google_feed_authorized !== 'true')
        add('google', 'warn', 'Google Local Listings is on the Point of sale route, which Google accepts only from an approved data provider — it may be publishing nothing.', '#gf-route-merchant');

      /* A PRODUCT DROPPED FROM THE FEED FOR A PHOTO THAT WOULD NOT LOAD.
         2.1.67 made the feed check every address before publishing it, which
         stopped Google disapproving those rows — but the products now simply
         vanish from the feed, and the only place that says so is a line on
         this page. That is the silent-failure trap in a new shape, so it is
         reported where the owner actually looks: the ⚠ badge.

         Grounded in a build that REALLY dropped photos, never on the opt-in
         mismatch alone. The photo address is a template that may point
         anywhere — this pharmacy serves its pictures from a storage host
         rather than from the shop's own domain — so "in the feed but not
         ticked for Website shop" is not by itself a fault, and warning on it
         would be a badge that is always lit (gotcha 11). It clears as soon as
         one build publishes every address.

         The shop-tick count rides along as the likely FIX rather than as the
         trigger: the shop sync is the only thing that uploads a photo, so a
         product ticked here and not there has a picture in the POS and
         nothing at the far end. Read off the code, not confirmed against the
         till, which is why it is worded as the first thing to check. */
      const feedStatus = (window.GoogleFeed && GoogleFeed.syncStatus) ? GoogleFeed.syncStatus() : {};
      const dropped = Number(feedStatus.photoUnreachable) || 0;
      if (dropped > 0) {
        const gap = DB.googleFeedPhotosNotOnShop ? DB.googleFeedPhotosNotOnShop(gCats) : 0;
        add('google', 'warn',
          `${dropped} product${dropped === 1 ? '' : 's'} ${dropped === 1 ? 'was' : 'were'} left out of the last Google feed because ${dropped === 1 ? 'its' : 'their'} photo address did not load.` +
          (gap ? ` ${gap} product${gap === 1 ? '' : 's'} in the feed ${gap === 1 ? 'is' : 'are'} not ticked for Website shop, which is the only thing that uploads a photo — start there.` : ''),
          '#gf-image');
      }
    }

    if (c.auto_backup_enabled !== 'true') add('backup', 'warn', 'Nightly backup is off.', '#auto-backup-enabled');
    else if (!c.auto_backup_folder)       add('folders', 'warn', 'Nightly backup is on but has no folder to save to.', '#fd-backup');

    // Folders that are set: do they still exist, and can we write to them?
    const res = await Promise.all(FOLDERS.map(f => checkFolder(c[f.key], { fresh })));
    FOLDERS.forEach((f, i) => {
      const r = res[i];
      if (!r || !c[f.key]) return;
      if (!r.exists || !r.isDir) add('folders', 'warn', `${f.name} not found: ${c[f.key]}`, f.field);
      else if (!r.writable)      add('folders', 'warn', `${f.name}: the POS isn't allowed to save files there (${c[f.key]})`, f.field);
    });

    return out;
  }

  /* canEmail() — exported so the POS can decide whether to OFFER emailing a
     receipt. One definition of "email works", not two (CLAUDE.md 1.4.14). */
  async function canEmail() {
    try { return !emailProblem(await Config.getAll()); } catch (_) { return false; }
  }

  return { check, checkFolder, canEmail, emailProblem, FOLDERS, NARC_SYNC_STALE_DAYS };
})();


const SettingsLink = (() => {
  // Longest phrases first, so "… → McKesson Login" wins over a shorter prefix
  const MAP = [
    ['Settings → Email & Reports → Opening & Closing Sign-offs', 'emailreports', '#er-signoff'],
    ['Settings → Folders & Backup → Save Folders',               'folders',      ''],
    ['Settings → WinRx & McKesson → McKesson Login',             'mckesson',     '#mk-user'],
    ['Settings → WinRx & McKesson → WinRx Connection',           'sql',          '#sql-server'],
    ['Settings → Folders & Backup',                              'folders',      ''],
    ['Settings → Email & Reports',                               'emailreports', '#er-service'],
    ['Settings → Card Terminal',                                 'clover',       '#term-type'],
    ['Settings → Narcotic Inventory',                            'narcotics',    '#nx-open'],
    ['Settings → Google Local Listings',                         'google',       '#gf-merchant'],
  ];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const canOpen = () => typeof Auth !== 'undefined' && Auth.isManager();   // cashiers can't open Settings

  function find(text) {
    const s = String(text ?? '');
    for (const [phrase, tab, field] of MAP) {
      const i = s.indexOf(phrase);
      if (i !== -1) return { i, phrase, tab, field };
    }
    return null;
  }

  /* Plain text → safe HTML, with the first "Settings → …" phrase made
     clickable. `field` overrides which field gets highlighted. */
  function linkify(text, field) {
    const s = String(text ?? '');
    const m = find(s);
    if (!m || !canOpen()) return esc(s);
    return esc(s.slice(0, m.i)) +
      `<a href="#" class="settings-link" data-settings-tab="${m.tab}" data-settings-field="${esc(field ?? m.field)}">${esc(m.phrase)}</a>` +
      esc(s.slice(m.i + m.phrase.length));
  }

  /* Open Settings at a page (and field) from anywhere. Holds an in-progress
     POS cart first — the same thing auto-lock does — and closes popups. */
  function go(tab, field = '') {
    if (!window.App?.navigate) return;
    const cur = window.App.current?.();
    if (cur && typeof cur._holdCart === 'function') cur._holdCart();
    document.querySelectorAll('.modal-overlay').forEach(m => m.remove());
    window.App.navigate('settings', { tab, field });
  }

  /* For alert()-style errors: offer to jump straight to the setting. */
  function alertOrGo(text, field) {
    const m = find(text);
    if (!m || !canOpen()) { alert(text); return; }
    if (confirm(`${text}\n\nOpen that setting now?`)) go(m.tab, field ?? m.field);
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-settings-tab]');
    if (!a) return;
    e.preventDefault();
    go(a.dataset.settingsTab, a.dataset.settingsField || '');
  });

  return { linkify, go, alertOrGo };
})();
