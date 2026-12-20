/* ============================================================
   db.js — SQLite database via sql.js, persisted in IndexedDB
   ============================================================ */

const DB_IDB_KEY = 'pharmacy_pos_db';
const DB_IDB_STORE = 'sqlite_store';
const DB_IDB_NAME  = 'PharmacyPOS';

const DB = (() => {
  let _db      = null;
  let _SQL     = null;
  let _lastRowid = 0;
  let _unloadHooked = false;

  /* ---- Persistence via IndexedDB ---- */
  function _openIDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_IDB_NAME, 1);
      req.onupgradeneeded = e => e.target.result.createObjectStore(DB_IDB_STORE);
      req.onsuccess = e => resolve(e.target.result);
      req.onerror   = e => reject(e.target.error);
    });
  }

  async function _readRawFromIDB() {
    try {
      const idb  = await _openIDB();
      const tx   = idb.transaction(DB_IDB_STORE, 'readonly');
      const store = tx.objectStore(DB_IDB_STORE);
      return new Promise((resolve) => {
        const req = store.get(DB_IDB_KEY);
        req.onsuccess = e => resolve(e.target.result || null);
        req.onerror   = () => resolve(null);
      });
    } catch { return null; }
  }

  // Returns the DB bytes ready for sql.js. Decrypts if the stored blob is
  // encrypted; if it's a legacy plaintext SQLite file it is returned as-is
  // (it will be re-saved encrypted on the next _persist — automatic migration).
  async function _loadFromIDB() {
    const raw = await _readRawFromIDB();
    if (!raw) return null;
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (!Config.isEncryptedBlob(bytes)) {
      // Legacy plaintext DB — load directly; next save will encrypt it.
      return bytes;
    }
    // Try the stable dedicated DB key first.
    try {
      return await Config.decryptBytes(bytes);
    } catch (_) { /* fall through to recovery */ }

    // Recovery: earlier builds encrypted the DB under the *config* key, which
    // could be derived from any of these passphrases depending on login flow.
    // (Notably a login path called Config.unlock(null) → passphrase "null".)
    const candidates = ['null', 'pharmacy-pos-config-v1', 'default_pos_2024'];
    for (const pass of candidates) {
      try {
        const key = await Config.deriveKeyFromPassphrase(pass);
        const plain = await Config.decryptBytesWith(key, bytes);
        console.warn(`DB recovered using legacy key ("${pass}"); will re-save under the stable key.`);
        return plain;  // end-of-init _persist() re-encrypts under the stable DB key
      } catch (_) { /* try next */ }
    }
    // Last resort: the currently-unlocked config key, if any.
    try {
      if (Config.isUnlocked()) {
        const k = await Config.deriveKeyFromPassphrase('pharmacy-pos-config-v1');
        return await Config.decryptBytesWith(k, bytes);
      }
    } catch (_) {}

    console.error('DB decrypt failed with all known keys.');
    throw new Error('Could not decrypt the database (wrong key/passphrase).');
  }

  async function _saveToIDB(data) {
    // Encrypt at rest when the config key is available (it always is after
    // app startup unlock). Fall back to plaintext only if not yet unlocked.
    let toStore = data;
    if (Config.isUnlocked()) {
      toStore = await Config.encryptBytes(data);
    }
    const idb   = await _openIDB();
    // WAIT for the transaction to finish. Returning as soon as put() is queued
    // let the next save start while this one was still writing, which is how
    // a run of writes came to hold a dozen copies of the whole database at
    // once. One save completes before the next begins.
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(DB_IDB_STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(tx.error || new Error('IDB transaction aborted'));
      tx.objectStore(DB_IDB_STORE).put(toStore, DB_IDB_KEY);
    });
  }

  /* ---- Saving: ONE save at a time, coalescing a burst of writes ----------
     THE WHOLE DATABASE IS REWRITTEN BY EVERY SAVE. _db.export() copies the
     entire SQLite file (a pharmacy with the McKesson catalogue and a year of
     audit rows is well over 10 MB), then it is AES-encrypted and written to
     IndexedDB as one blob.

     So a save must never be done per INSERT. Until 2.1.25 _persist() did
     exactly that, synchronously, and fired the encrypt + write off unawaited:
     adding a few hundred drugs to the narcotic register in one loop exported
     the database a few hundred times on the UI thread and queued a few
     hundred whole-database writes behind each other. That is gigabytes of
     buffers held at once — the renderer spent half an hour thrashing and then
     answered nothing, no scan and no keypress. Reproduced off this tree: 70
     writes against a 13.5 MB database queued 0.9 GB and held ~1.8 GB; at 500
     writes the process was killed by the OS.

     Now a write only marks the database dirty. A single saver runs shortly
     after the burst stops, exports ONCE, and the next save cannot start until
     this one has finished writing. A loop of 500 inserts costs one save.

     Durability is unchanged in kind — the old code never awaited its write
     either, so a kill straight after a sale always risked it. The window is
     now a fraction of a second longer, and flush() closes it where a caller
     wants to be sure.                                                        */
  const SAVE_COALESCE_MS = 250;
  const SAVE_RETRY_MS    = 3000;   // after a failed write, don't hammer it
  let _saveTimer    = null;   // burst still arriving
  let _saveInFlight = false;  // an export/encrypt/write is running right now
  let _dirty        = false;  // writes have happened since that save started
  let _saveWaiters  = [];     // flush() callers

  function _persist() {
    _dirty = true;
    if (_saveTimer || _saveInFlight) return;  // already covered
    _saveTimer = setTimeout(_runSave, SAVE_COALESCE_MS);
  }

  async function _runSave() {
    _saveTimer = null;
    if (_saveInFlight) return;                 // the running save will re-run
    if (!_dirty || !_db) { _wake(); return; }
    _saveInFlight = true;
    _dirty = false;
    let failed = false;
    try {
      await _saveToIDB(_db.export());         // one export per save
    } catch (e) {
      console.error('DB save failed; it will be retried', e);
      _dirty = true;                          // don't lose it silently
      failed = true;
    }
    _saveInFlight = false;

    if (failed) {
      /* Back off, and release flush() rather than retrying from it. A broken
         IndexedDB (quota, a corrupt store) would otherwise be retried in a
         tight loop by a waiting flush() — a spinning renderer, which is the
         fault this whole saver exists to stop. */
      _wake(false);
      _saveTimer = setTimeout(_runSave, SAVE_RETRY_MS);
      return;
    }
    if (_dirty) {
      // More writes landed while we were saving. Go again — straight away if
      // somebody is waiting on flush(), otherwise let the burst settle.
      if (_saveWaiters.length) _runSave();
      else _saveTimer = setTimeout(_runSave, SAVE_COALESCE_MS);
    } else {
      _wake(true);
    }
  }

  function _wake(ok) {
    const w = _saveWaiters;
    _saveWaiters = [];
    w.forEach(fn => { try { fn(ok); } catch(_) {} });
  }

  /* Await the database being on disk, and SAY WHETHER IT GOT THERE: resolves
     true once written, false if the last attempt failed (the data stays dirty
     and is retried, so false means "not down yet", not "lost").

     It never rejects. A caller is a money path — a completed sale, a refund —
     and a throw there would turn a recorded sale into an error on the screen,
     which is worse than the thing being guarded against. The boolean is what
     the till reports.

     For anyone who must not lose the write just made, and for the window
     going away. */
  function flush() {
    if (!_dirty && !_saveInFlight) return Promise.resolve(true);
    if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
    return new Promise(resolve => { _saveWaiters.push(resolve); _runSave(); });
  }

  /* ---- Schema ---- */
  const SCHEMA = `
    CREATE TABLE IF NOT EXISTS handheld_counts (
      request_id TEXT PRIMARY KEY,
      request_body TEXT NOT NULL,
      staff_id INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patients (
      patient_id   INTEGER PRIMARY KEY AUTOINCREMENT,
      phn          TEXT UNIQUE NOT NULL,
      surname      TEXT NOT NULL,
      given_name   TEXT NOT NULL,
      dob          TEXT,
      phone        TEXT,
      cell         TEXT,
      email        TEXT,
      address      TEXT,
      city         TEXT,
      province     TEXT,
      postal_code  TEXT,
      allergies    TEXT,
      created_at   DATETIME DEFAULT (datetime('now')),
      updated_at   DATETIME DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS transactions (
      transaction_id   INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id       INTEGER REFERENCES patients(patient_id),
      transaction_date DATETIME NOT NULL,
      transaction_type TEXT NOT NULL,
      status           TEXT NOT NULL DEFAULT 'PENDING',
      subtotal         REAL,
      gst_amount       REAL,
      pst_amount       REAL,
      total_amount     REAL,
      amount_paid      REAL DEFAULT 0,
      balance_owing    REAL,
      staff_pin        TEXT,
      notes            TEXT,
      clover_order_id  TEXT,
      created_at       DATETIME DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS transaction_items (
      item_id          INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id   INTEGER REFERENCES transactions(transaction_id),
      item_type        TEXT NOT NULL,
      rx_number        TEXT,
      branch_code      TEXT,
      din              TEXT,
      upc              TEXT,
      description      TEXT NOT NULL,
      quantity         INTEGER DEFAULT 1,
      unit_price       REAL,
      gst_applicable   INTEGER DEFAULT 0,
      pst_applicable   INTEGER DEFAULT 0,
      line_total       REAL
    );
    CREATE TABLE IF NOT EXISTS payments (
      payment_id        INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id    INTEGER REFERENCES transactions(transaction_id),
      payment_date      DATETIME NOT NULL,
      amount            REAL NOT NULL,
      method            TEXT NOT NULL,
      clover_payment_id TEXT,
      staff_pin         TEXT,
      notes             TEXT
    );
    CREATE TABLE IF NOT EXISTS products (
      product_id          INTEGER PRIMARY KEY AUTOINCREMENT,
      mckesson_item_no    TEXT UNIQUE,
      description         TEXT NOT NULL,
      upc_unit            TEXT,
      gtin_unit           TEXT,
      din                 TEXT,
      suggested_retail    REAL,
      regular_unit_price  REAL,
      gst_applicable      INTEGER DEFAULT 0,
      pst_applicable      INTEGER DEFAULT 0,
      narcotic_indicator  TEXT,
      product_status      TEXT,
      last_synced         DATETIME
    );
    CREATE TABLE IF NOT EXISTS custom_products (
      custom_product_id INTEGER PRIMARY KEY AUTOINCREMENT,
      description       TEXT NOT NULL,
      upc               TEXT,
      price             REAL,
      gst_applicable    INTEGER DEFAULT 1,
      pst_applicable    INTEGER DEFAULT 0,
      created_by        TEXT,
      created_at        DATETIME DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS web_orders (
      order_id TEXT PRIMARY KEY, order_no TEXT NOT NULL, recorded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_listings (
      shop_url TEXT NOT NULL, source TEXT NOT NULL, product_id INTEGER NOT NULL,
      PRIMARY KEY (shop_url, source, product_id)
    );
    CREATE TABLE IF NOT EXISTS handheld_receipts (
      request_id TEXT PRIMARY KEY,
      request_body TEXT NOT NULL,
      staff_id INTEGER NOT NULL
    );
    /* Products the handheld asked for, waiting on the Orders screen (2.1.59).
       Deliberately NOT a purchase order: the till already turns Order
       Suggestions into a PharmaClik upload, so the phone adds lines to that
       list rather than the POS growing a second way to order. request_id is
       the primary key, so a reply lost on the way back to the phone can be
       retried without asking for the same product twice. */
    CREATE TABLE IF NOT EXISTS order_requests (
      request_id TEXT PRIMARY KEY,
      source     TEXT NOT NULL CHECK(source IN ('catalog', 'custom')),
      product_id INTEGER NOT NULL,
      qty        REAL NOT NULL,
      note       TEXT,
      added_by   TEXT,
      added_at   DATETIME NOT NULL,
      ordered_at DATETIME
    );
    CREATE TABLE IF NOT EXISTS handheld_adjustments (
      request_id TEXT PRIMARY KEY,
      request_body TEXT NOT NULL,
      staff_id INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS handheld_shelf_tags (
      request_id TEXT PRIMARY KEY,
      request_body TEXT NOT NULL,
      staff_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT (datetime('now')),
      cleared INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS product_photos (
      source TEXT NOT NULL CHECK(source IN ('catalog', 'custom')),
      product_id INTEGER NOT NULL,
      jpeg TEXT NOT NULL,
      PRIMARY KEY(source, product_id)
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      log_id         INTEGER PRIMARY KEY AUTOINCREMENT,
      event_time     DATETIME NOT NULL,
      staff_pin      TEXT,
      event_type     TEXT,
      description    TEXT,
      transaction_id INTEGER,
      ip_address     TEXT
    );
    CREATE TABLE IF NOT EXISTS staff (
      staff_id   INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      pin        TEXT NOT NULL,
      role       TEXT NOT NULL DEFAULT 'CASHIER',
      active     INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shifts (
      shift_id        INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id        INTEGER,
      staff_name      TEXT,
      opened_at       DATETIME NOT NULL,
      closed_at       DATETIME,
      opening_float   REAL DEFAULT 0,
      closing_counted REAL,
      closing_notes   TEXT,
      status          TEXT DEFAULT 'OPEN'
    );
    CREATE TABLE IF NOT EXISTS cash_movements (
      movement_id     INTEGER PRIMARY KEY AUTOINCREMENT,
      shift_id        INTEGER NOT NULL,
      movement_date   DATETIME NOT NULL,
      movement_type   TEXT NOT NULL,
      amount          REAL NOT NULL,
      reason          TEXT,
      staff_name      TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_products_upc   ON products(upc_unit);
    CREATE INDEX IF NOT EXISTS idx_products_gtin  ON products(gtin_unit);
    CREATE INDEX IF NOT EXISTS idx_custom_upc     ON custom_products(upc);
    CREATE INDEX IF NOT EXISTS idx_txn_patient    ON transactions(patient_id);
    CREATE INDEX IF NOT EXISTS idx_items_txn      ON transaction_items(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_payments_txn   ON payments(transaction_id);
  `;

  /* ---- Init ---- */
  async function init() {
    if (!window.initSqlJs) throw new Error('sql.js not loaded. Run setup.bat first.');
    _SQL = await initSqlJs({ locateFile: f => `lib/${f}` });
    const saved = await _loadFromIDB();
    if (saved) {
      _db = new _SQL.Database(saved);
    } else {
      _db = new _SQL.Database();
    }
    _db.run(SCHEMA);
    // Add columns introduced after initial schema (ALTER TABLE ignores errors if column exists)
    [
      "ALTER TABLE staff ADD COLUMN emp_id TEXT",
      "ALTER TABLE staff ADD COLUMN email  TEXT",
      "ALTER TABLE staff ADD COLUMN phone  TEXT",
      // Product inventory fields
      "ALTER TABLE products ADD COLUMN qty_on_hand  REAL",
      "ALTER TABLE products ADD COLUMN qty_threshold REAL",
      "ALTER TABLE products ADD COLUMN location      TEXT",
      "ALTER TABLE products ADD COLUMN notes         TEXT",
      "ALTER TABLE products ADD COLUMN price_override REAL",
      "ALTER TABLE products ADD COLUMN mckesson_ordered_at DATETIME",
      "ALTER TABLE custom_products ADD COLUMN qty_on_hand   REAL",
      "ALTER TABLE custom_products ADD COLUMN qty_threshold REAL",
      "ALTER TABLE custom_products ADD COLUMN location      TEXT",
      "ALTER TABLE custom_products ADD COLUMN notes         TEXT",
      // Phase 2 additions
      "ALTER TABLE staff ADD COLUMN license_number TEXT",
      "ALTER TABLE transactions ADD COLUMN rph_signoff TEXT",
      // Phase 3 additions — Schedule flags + BTC log
      "ALTER TABLE products ADD COLUMN sync_to_google INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE custom_products ADD COLUMN sync_to_google INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE products ADD COLUMN sync_to_shop INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE custom_products ADD COLUMN sync_to_shop INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE products ADD COLUMN schedule_flag TEXT",
      "ALTER TABLE custom_products ADD COLUMN schedule_flag TEXT",
      // Staff designation/title (for name badges; independent of role)
      "ALTER TABLE staff ADD COLUMN designation TEXT",
      // Sign-off personalization: stored signature (PNG data-URL), sign-off mode
      // ('tick' | 'pin'), and per-staff checklist default-checks (JSON map of item id → true)
      "ALTER TABLE staff ADD COLUMN signature TEXT",
      "ALTER TABLE staff ADD COLUMN signoff_mode TEXT",
      "ALTER TABLE staff ADD COLUMN checklist_defaults TEXT",
      // Real drug name kept internally (BTC log + WinRx pickup doc); `description`
      // holds the patient-facing privacy label ("Rx #...") for Rx items.
      "ALTER TABLE transaction_items ADD COLUMN drug_name TEXT",
      // Unique human-friendly AR account number per patient (e.g. AR-0001)
      "ALTER TABLE patients ADD COLUMN ar_account_no TEXT",
      // 1.4.11: card/auth details returned by the Clover terminal, as JSON
      // (brand, last 4, entry method, auth code, reference, EMV app label/AID).
      // Last 4 only — never the full PAN.
      "ALTER TABLE payments ADD COLUMN card_details TEXT",
      // 1.4.17: what the pharmacy PAYS for an item, so margin can be shown.
      // Catalogue products already receive McKesson's cost in regular_unit_price;
      // unit_cost is the pharmacy's own figure and wins when both are present.
      "ALTER TABLE products ADD COLUMN unit_cost REAL",
      "ALTER TABLE custom_products ADD COLUMN unit_cost REAL",
      // 1.4.17: in-house promotions — the pharmacy's own sale price and the dates
      // it runs between (YYYY-MM-DD, inclusive; blank end = runs until removed).
      // Same shape as McKesson's Special Unit Price / Special Start+End Date, so
      // catalogue promotions can later populate these same columns.
      "ALTER TABLE products ADD COLUMN sale_price REAL",
      "ALTER TABLE products ADD COLUMN sale_start TEXT",
      "ALTER TABLE products ADD COLUMN sale_end   TEXT",
      "ALTER TABLE custom_products ADD COLUMN sale_price REAL",
      "ALTER TABLE custom_products ADD COLUMN sale_start TEXT",
      "ALTER TABLE custom_products ADD COLUMN sale_end   TEXT",
      // 1.4.18: classification that is NOT the BTC schedule flag. schedule_flag is a
      // legal dispensing control (counselling popup, BTC log) and must not double as
      // a merchandising category — so category/brand/tags are their own columns.
      // tags is a comma-separated list, stored lower-case via _normTags.
      "ALTER TABLE products ADD COLUMN category TEXT",
      "ALTER TABLE products ADD COLUMN brand    TEXT",
      "ALTER TABLE products ADD COLUMN tags     TEXT",
      "ALTER TABLE custom_products ADD COLUMN category TEXT",
      "ALTER TABLE custom_products ADD COLUMN brand    TEXT",
      "ALTER TABLE custom_products ADD COLUMN tags     TEXT",
      // 1.4.18: a custom product's own code. Catalogue products have
      // mckesson_item_no; items the pharmacy stocks itself had no code at all.
      "ALTER TABLE custom_products ADD COLUMN sku TEXT",
      // 1.4.18: WEBCAT positions 91-94. The parser has always read this and thrown
      // it away; stored now so the catalogue can be bulk-categorised later without
      // re-downloading it. It is McKesson's own 4-char code, not a readable name.
      "ALTER TABLE products ADD COLUMN family_group TEXT",
      // 1.4.9: PHNs imported from WinRx could carry its CHAR padding ("9876543210   "),
      // which broke AR's PHN matching. Trim them — unless that would clash with a record.
      "UPDATE patients SET phn = TRIM(phn) WHERE phn != TRIM(phn) AND TRIM(phn) NOT IN (SELECT phn FROM patients)",
    ].forEach(sql => { try { _db.run(sql); } catch(_) {} });

    // BTC / Schedule II dispensing log
    _db.run(`CREATE TABLE IF NOT EXISTS btc_log (
      log_id          INTEGER PRIMARY KEY AUTOINCREMENT,
      log_type        TEXT NOT NULL DEFAULT 'sale',  -- 'sale' or 'received'
      sale_date       DATETIME NOT NULL,
      drug_name       TEXT NOT NULL,
      din             TEXT,
      quantity        INTEGER DEFAULT 1,
      price           REAL,
      pharmacist_name TEXT,
      counselled      INTEGER DEFAULT 1,
      patient_name    TEXT,
      patient_phone   TEXT,
      transaction_id  INTEGER,
      schedule_flag   TEXT DEFAULT 'btc',
      supplier        TEXT,                          -- for 'received' entries
      lot_number      TEXT,                          -- for 'received' entries
      notes           TEXT,
      created_at      DATETIME DEFAULT (datetime('now'))
    )`);
    // Add columns to existing installs
    [
      "ALTER TABLE btc_log ADD COLUMN log_type TEXT DEFAULT 'sale'",
      "ALTER TABLE btc_log ADD COLUMN supplier TEXT",
      "ALTER TABLE btc_log ADD COLUMN lot_number TEXT",
      "ALTER TABLE btc_log ADD COLUMN notes TEXT",
    ].forEach(sql => { try { _db.run(sql); } catch(_) {} });

    // Shift checklists (Start-of-Day / End-of-Day sign-offs)
    _db.run(`CREATE TABLE IF NOT EXISTS shift_checklists (
      checklist_id   INTEGER PRIMARY KEY AUTOINCREMENT,
      kind           TEXT NOT NULL,                 -- 'open' or 'close'
      checklist_date DATETIME NOT NULL,
      shift_id       INTEGER,
      completed_by   TEXT,
      rph_name       TEXT,
      rph_license    TEXT,
      data           TEXT,                          -- JSON: checked items, temps, metrics, notes
      pdf_path       TEXT,
      created_at     DATETIME DEFAULT (datetime('now'))
    )`);

    // Accounts Receivable entries — patient-side credits that didn't come through
    // the POS till (online / payment link / e-transfer / cheque), plus typed
    // adjustments. "Paid" for AR = POS payments + these entries.
    //   entry_type: 'payment' | 'write_off' | 'correction' | 'credit'
    //   amount: positive reduces what the patient owes; a negative entry reverses a prior one.
    _db.run(`CREATE TABLE IF NOT EXISTS ar_entries (
      ar_id        INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id   INTEGER REFERENCES patients(patient_id),
      entry_date   DATETIME NOT NULL,
      amount       REAL NOT NULL,
      entry_type   TEXT NOT NULL DEFAULT 'payment',
      method       TEXT,                          -- online / payment_link / etransfer / cheque / cash / other
      reference    TEXT,                          -- external confirmation/ref (for de-dup)
      rx_number    TEXT,                          -- optional: targeted fill
      branch_code  TEXT,
      reason       TEXT,                          -- required for write_off (bad-debt reason)
      note         TEXT,
      staff_name   TEXT,
      created_at   DATETIME DEFAULT (datetime('now'))
    )`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_ar_patient ON ar_entries(patient_id)`);

    /* ---- Narcotic & controlled drug inventory (2.1.3) ----------------------
       Two tables, and the split between them matters:

       narcotic_drugs is the REGISTER — the explicit list of drugs this pharmacy
       keeps a count on. Nothing is counted because the app guessed it was a
       narcotic; a drug is in the book because a human put it there. WinRx and
       the McKesson catalogue only ever SUGGEST candidates (see
       Narcotics.suggest*), and `source` records which suggestion a row came
       from so an audit can tell a confirmed entry from an imported one.

       narcotic_ledger is the COUNT BOOK, and it is APPEND-ONLY. Nothing is ever
       UPDATEd or DELETEd: a mistake is corrected by a new entry, and a wrong
       entry is marked `voided` with a reason and who did it. That is the whole
       point of a perpetual inventory — a balance you can re-derive from the
       movements, and a discrepancy that stays visible after it is resolved.

       qty is SIGNED: positive is stock in, negative is stock out. The balance
       is SUM(qty) over non-voided entries and is computed in exactly ONE place,
       Narcotics.balances() — same rule as AR (gotcha 12), which went wrong
       precisely because two places calculated it.                            */

    _db.run(`CREATE TABLE IF NOT EXISTS narcotic_drugs (
      nd_id            INTEGER PRIMARY KEY AUTOINCREMENT,
      din              TEXT,              -- normalised, no leading zeros (Narcotics.normDin)
      drug_name        TEXT NOT NULL,
      strength         TEXT,
      form             TEXT,
      pack_size        REAL,              -- units per package, for receipt conversion
      unit_label       TEXT,              -- 'tablet' | 'mL' | 'patch' | 'g'
      drug_class       TEXT NOT NULL DEFAULT 'narcotic',
                       -- 'narcotic' | 'controlled' | 'targeted' | 'btc'
      product_id       INTEGER,           -- products.product_id  (BTC / OTC side)
      custom_product_id INTEGER,          -- custom_products.custom_product_id
      mckesson_item_no TEXT,
      count_every_days INTEGER,           -- overrides the global count cadence
      active           INTEGER DEFAULT 1,
      source           TEXT DEFAULT 'manual',   -- 'manual' | 'winrx' | 'mckesson'
      notes            TEXT,
      created_at       DATETIME DEFAULT (datetime('now')),
      updated_at       DATETIME DEFAULT (datetime('now'))
    )`);
    _db.run(`CREATE TABLE IF NOT EXISTS narcotic_ledger (
      entry_id      INTEGER PRIMARY KEY AUTOINCREMENT,
      nd_id         INTEGER NOT NULL REFERENCES narcotic_drugs(nd_id),
      entry_date    DATETIME NOT NULL,   -- when the movement happened (LOCAL, not UTC)
      entry_type    TEXT NOT NULL,
          -- in : receipt | reversal | refund | transfer_in | count_adjust(+)
          -- out: dispense | sale | loss | breakage | expiry | return | transfer_out
          -- zero: count   (records counted vs expected; never moves the balance)
      qty           REAL NOT NULL DEFAULT 0,   -- SIGNED. 0 for 'count'.
      source        TEXT,                -- 'winrx' | 'mckesson' | 'pos' | 'manual'
      source_ref    TEXT,                -- REFILLID / invoice no / txn # — de-dup key
      rx_number     TEXT,
      patient_name  TEXT,
      supplier      TEXT,
      invoice_no    TEXT,
      lot_number    TEXT,
      expiry        TEXT,
      counted_qty   REAL,                -- 'count' only: what was physically counted
      expected_qty  REAL,                -- 'count' only: the book balance at that moment
      count_id      INTEGER,             -- 'count_adjust' only: the count it settles
      staff_name    TEXT,
      rph_name      TEXT,
      rph_license   TEXT,
      reason        TEXT,
      note          TEXT,
      voided        INTEGER DEFAULT 0,
      voided_at     DATETIME,
      voided_by     TEXT,
      voided_reason TEXT,
      created_at    DATETIME DEFAULT (datetime('now'))
    )`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_narc_led_drug ON narcotic_ledger(nd_id)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_narc_led_date ON narcotic_ledger(entry_date)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_narc_led_dedup ON narcotic_ledger(source, source_ref, entry_type)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_narc_drugs_din ON narcotic_drugs(din)`);
    // narcCounts() and narcLatestCounts() look a count's settling adjustment up
    // by count_id, and pick the newest count per drug. Without these two the
    // ledger was scanned end to end for each, once per drug.
    _db.run(`CREATE INDEX IF NOT EXISTS idx_narc_led_countid ON narcotic_ledger(count_id)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_narc_led_type ON narcotic_ledger(entry_type, nd_id)`);
    [
      "ALTER TABLE narcotic_drugs ADD COLUMN count_every_days INTEGER",
      "ALTER TABLE narcotic_drugs ADD COLUMN custom_product_id INTEGER",
    ].forEach(sql => { try { _db.run(sql); } catch(_) {} });

    /* ── Stock ledger (2.1.55) ─────────────────────────────────────────────
       THE record of front-shop stock movement, and the ONLY place
       products.qty_on_hand / custom_products.qty_on_hand ever change.

       Until now stock was a bare number: adjustStock() ran
       `SET qty_on_hand = qty_on_hand + ?` from the till, from receiving and
       from the handheld, and wrote nothing down. "Why does this say 3?" had
       no answer, and everything that needs one — damage, expiry, supplier
       returns, cycle counts, last received, units sold — had nowhere to live.

       qty is SIGNED and the sign comes from the entry TYPE, never from the
       caller (gotcha 19b: a caller that picks its own sign is how 1.4.5
       charged a customer for a refund). The three correction types in
       STOCK_SET are the deliberate exception and carry the caller's sign.

       qty_on_hand stays the on-hand figure every other screen reads; it is a
       PROJECTION of this ledger written only by _writeStock, so the two
       cannot drift (gotcha 12). balance_after is stored on the row, so the
       history reads back without re-summing the table per row (gotcha 21).

       Unlike the narcotic book (gotcha 19) a front-shop count DOES move the
       number: the shelf count has always set it, and this is stock control,
       not a regulatory perpetual inventory. A count writes a zero-qty 'count'
       row recording counted vs expected AND a signed 'count_adjust' for the
       difference, so the variance stays visible and reproducible after it is
       applied.                                                             */
    const _hadStockLedger = _db.exec(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_ledger'").length > 0;
    _db.run(`CREATE TABLE IF NOT EXISTS stock_ledger (
      entry_id      INTEGER PRIMARY KEY AUTOINCREMENT,
      source        TEXT NOT NULL,       -- 'catalog' | 'custom' (which product table)
      product_id    INTEGER NOT NULL,
      entry_date    DATETIME NOT NULL,   -- LOCAL time, never toISOString() (the 1.4.7 bug)
      entry_type    TEXT NOT NULL,
          -- in  : receipt | return_in | found | transfer_in
          -- out : sale | damage | expiry | theft | supplier_return | transfer_out
          -- set : opening | count_adjust | edit     (signed by the caller)
          -- zero: count    (records counted vs expected; the adjust moves stock)
      qty           REAL NOT NULL DEFAULT 0,
      balance_after REAL,
      ref_type      TEXT,                -- 'txn' | 'invoice' | 'handheld' | 'order'
      ref           TEXT,                -- txn #, invoice no, request id
      counted_qty   REAL,                -- 'count' only
      expected_qty  REAL,                -- 'count' only
      unit_cost     REAL,                -- what a received unit cost, when known
      supplier      TEXT,
      staff_name    TEXT,
      reason        TEXT,
      note          TEXT,
      created_at    DATETIME DEFAULT (datetime('now'))
    )`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_stock_led_prod ON stock_ledger(source, product_id, entry_id)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_stock_led_date ON stock_ledger(entry_date)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_stock_led_ref  ON stock_ledger(ref_type, ref)`);
    _db.run(`CREATE INDEX IF NOT EXISTS idx_stock_led_type ON stock_ledger(entry_type, entry_date)`);

    /* An install upgrading to this release already has stock on the shelf and
       no record of how it got there. One 'opening' row per tracked product
       makes the ledger agree with qty_on_hand from the first day — without it
       the next adjustment reads as though the stock appeared from nowhere.
       Runs once, when the table is created, in ONE transaction (gotcha 21). */
    if (!_hadStockLedger) {
      const _opened = localISOStr();
      _db.run('BEGIN');
      try {
        [['catalog', 'products', 'product_id'],
         ['custom', 'custom_products', 'custom_product_id']].forEach(([src, table, idCol]) => {
          _db.run(`INSERT INTO stock_ledger(source,product_id,entry_date,entry_type,qty,
                   balance_after,reason)
                   SELECT ?, ${idCol}, ?, 'opening', qty_on_hand, qty_on_hand,
                          'Stock on hand when the ledger started'
                   FROM ${table} WHERE qty_on_hand IS NOT NULL AND qty_on_hand <> 0`,
            [src, _opened]);
        });
        _db.run('COMMIT');
      } catch (_) { try { _db.run('ROLLBACK'); } catch(__) {} }
    }

    /* BEHIND-THE-COUNTER MARKERS BECOME REAL FLAGS (2.1.63).
       Before schedule_flag existed, a product was marked behind-the-counter by
       typing BTC into its shelf location or CTRL into its notes, and pos.js,
       db.js and app.js each tested that text themselves. That overloaded a
       free-text shelf name with a compliance meaning: a pharmacy whose
       behind-the-counter shelf is simply CALLED "BTC" had those products
       refused by the handheld altogether, and could not type the location in
       the first place. So the text is converted ONCE into the real flag, and
       nothing reads it as a flag afterwards — the shelf name goes back to
       being a shelf name.

       Only ever ADDS a flag, never clears one, and runs once: the audit row it
       writes is its own marker, so an Admin who later clears a flag keeps that
       decision. 'btc' (name optional), not 'btc_ctrl' — the legacy convention
       never distinguished the two, and guessing the stricter tier would put a
       name-required prompt in front of staff for products nobody classified. */
    if (!get(`SELECT 1 FROM audit_log WHERE event_type='BTC_FLAG_MIGRATION'`)) {
      const _legacy = `(schedule_flag IS NULL OR schedule_flag='')
        AND (notes LIKE '%CTRL%' OR location LIKE '%BTC%')`;
      let moved = 0;
      _inTransaction(() => {
        [['products', 'product_id'], ['custom_products', 'custom_product_id']].forEach(([table, idCol]) => {
          /* LIKE is SQLite's case-insensitive match for ASCII, but it has no
             word boundary, so "ABTCD" would match where the old regex did not.
             Re-check each candidate against the same patterns the old code
             used, so exactly the products that WERE restricted stay restricted. */
          all(`SELECT ${idCol} AS id, notes, location FROM ${table} WHERE ${_legacy}`).forEach(row => {
            if (!/CTRL/i.test(row.notes || '') && !/\bBTC\b/i.test(row.location || '')) return;
            run(`UPDATE ${table} SET schedule_flag='btc' WHERE ${idCol}=?`, [row.id]);
            moved++;
          });
        });
        logEvent(null, 'BTC_FLAG_MIGRATION',
          `Behind-the-counter markers in shelf location / notes converted to a product flag: ${moved} product(s).`);
      });
    }

    _persist();

    /* The saver coalesces a burst, so a close could land inside the window.
       Best effort — beforeunload cannot await a promise, but asking for the
       save here means it is already running by the time the window goes. */
    if (!_unloadHooked && typeof window !== 'undefined') {
      _unloadHooked = true;
      const save = () => { try { flush(); } catch(_) {} };
      window.addEventListener('beforeunload', save);
      window.addEventListener('pagehide', save);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') save();
      });
    }
    return _db;
  }

  /* ---- Helpers ---- */
  function run(sql, params = []) {
    _db.run(sql, params);
    // Capture the rowid straight away: export() resets last_insert_rowid(), and
    // the saver exports on its own schedule now, so it could land between this
    // write and the caller reading the id.
    const res = _db.exec('SELECT last_insert_rowid()');
    _lastRowid = res[0]?.values[0]?.[0] || 0;
    _persist();   // marks dirty; the coalescing saver does the rest
  }

  function all(sql, params = []) {
    const stmt = _db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }

  function get(sql, params = []) {
    const rows = all(sql, params);
    return rows[0] || null;
  }

  function lastInsertId() {
    return _lastRowid;
  }

  /* ---- Staff ---- */
  function getStaffByPin(pin) {
    return all('SELECT * FROM staff WHERE active=1');
  }
  function getAllStaff() {
    return all('SELECT * FROM staff ORDER BY name');
  }
  function getStaff(staffId) {
    return get('SELECT * FROM staff WHERE staff_id=?', [staffId]);
  }
  function createStaff(name, hashedPin, role) {
    run('INSERT INTO staff(name,pin,role) VALUES(?,?,?)', [name, hashedPin, role]);
    return lastInsertId();
  }
  function updateStaff(staffId, fields) {
    // Build a dynamic UPDATE so optional columns (designation, license_number) are included when present
    const cols = ['name=?','role=?','emp_id=?','email=?','phone=?'];
    const vals = [fields.name, fields.role, fields.emp_id||null, fields.email||null, fields.phone||null];
    if (fields.designation !== undefined)    { cols.push('designation=?');    vals.push(fields.designation||null); }
    if (fields.license_number !== undefined) { cols.push('license_number=?'); vals.push(fields.license_number||null); }
    if (fields.signature !== undefined)          { cols.push('signature=?');          vals.push(fields.signature||null); }
    if (fields.signoff_mode !== undefined)       { cols.push('signoff_mode=?');       vals.push(fields.signoff_mode||null); }
    if (fields.checklist_defaults !== undefined) { cols.push('checklist_defaults=?'); vals.push(fields.checklist_defaults||null); }
    vals.push(staffId);
    run(`UPDATE staff SET ${cols.join(',')} WHERE staff_id=?`, vals);
  }
  function updateStaffPin(staffId, hashedPin) {
    run('UPDATE staff SET pin=? WHERE staff_id=?', [hashedPin, staffId]);
  }
  function deactivateStaff(staffId) {
    run('UPDATE staff SET active=0 WHERE staff_id=?', [staffId]);
  }
  function reactivateStaff(staffId) {
    run('UPDATE staff SET active=1 WHERE staff_id=?', [staffId]);
  }
  function hasAnyStaff() {
    return (get('SELECT COUNT(*) as c FROM staff WHERE active=1')?.c || 0) > 0;
  }

  /* ---- Patients ---- */
  /* Patients are matched on PHN, so the PHN must be stored cleanly:
       • trimmed — WinRx pads PHNs with spaces, and a padded one never matched in AR;
       • every missing field → null — sql.js refuses to bind `undefined`, which made
         the POS "quick customer" (only PHN / name / phone) fail outright;
       • an existing record is found even if its stored PHN was padded or typed with
         spaces/dashes, and its PHN is cleaned on update. */
  function upsertPatient(p) {
    const phn = String(p.phn ?? '').trim();
    const v   = k => (p[k] === undefined ? null : p[k]);
    const existing = _findPatientRow(phn);
    if (existing) {
      run(`UPDATE patients SET phn=?,surname=?,given_name=?,dob=?,phone=?,cell=?,email=?,
           address=?,city=?,province=?,postal_code=?,allergies=?,updated_at=?
           WHERE patient_id=?`,
        [phn, v('surname') ?? '', v('given_name') ?? '', v('dob'), v('phone'), v('cell'), v('email'),
         v('address'), v('city'), v('province'), v('postal_code'), v('allergies'), localISOStr(),
         existing.patient_id]);
      return existing.patient_id;
    }
    run(`INSERT INTO patients(phn,surname,given_name,dob,phone,cell,email,address,city,province,postal_code,allergies)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      [phn, v('surname') ?? '', v('given_name') ?? '', v('dob'), v('phone'), v('cell'), v('email'),
       v('address'), v('city'), v('province'), v('postal_code'), v('allergies')]);
    return lastInsertId();
  }
  /* Exact PHN first; otherwise ignore surrounding/inner spaces, dashes and case
     ("9876 543 210", a WinRx-padded "9876543210   "). Exact wins, so updating the
     tolerant match to the clean PHN can never collide with another record. */
  function _findPatientRow(phn) {
    const clean = String(phn ?? '').trim();
    if (!clean) return null;
    return get('SELECT * FROM patients WHERE phn=?', [clean])
        || get(`SELECT * FROM patients
                WHERE UPPER(REPLACE(REPLACE(TRIM(phn),' ',''),'-','')) = ?
                ORDER BY patient_id LIMIT 1`, [clean.replace(/[\s-]/g, '').toUpperCase()]);
  }
  function getPatient(patientId) {
    return get('SELECT * FROM patients WHERE patient_id=?', [patientId]);
  }
  function getPatientByPhn(phn) {
    return _findPatientRow(phn);
  }
  function searchPatients(term) {
    const t = `%${term}%`;
    return all(`SELECT * FROM patients WHERE surname LIKE ? OR given_name LIKE ? OR phn LIKE ? OR phone LIKE ? OR cell LIKE ?
                ORDER BY surname, given_name LIMIT 50`, [t,t,t,t,t]);
  }

  /* ---- Transactions ---- */
  function createTransaction(t) {
    run(`INSERT INTO transactions(patient_id,transaction_date,transaction_type,status,subtotal,gst_amount,pst_amount,total_amount,amount_paid,balance_owing,staff_pin,notes,clover_order_id)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [t.patient_id,t.transaction_date,t.transaction_type,t.status,
       t.subtotal,t.gst_amount,t.pst_amount,t.total_amount,
       t.amount_paid||0,t.balance_owing,t.staff_pin,t.notes||null,
       t.clover_order_id||null]);
    return lastInsertId();
  }
  function updateTransactionStatus(txnId, status, amountPaid, balanceOwing) {
    run('UPDATE transactions SET status=?,amount_paid=?,balance_owing=? WHERE transaction_id=?',
      [status, amountPaid, balanceOwing, txnId]);
  }
  function getTransaction(txnId) {
    return get('SELECT * FROM transactions WHERE transaction_id=?', [txnId]);
  }
  function getTransactionsForPatient(patientId) {
    return all('SELECT * FROM transactions WHERE patient_id=? ORDER BY transaction_date DESC', [patientId]);
  }
  function getTransactionsForDate(date) {
    return all(`
      SELECT t.*, p.given_name, p.surname, p.phn
      FROM transactions t
      LEFT JOIN patients p ON p.patient_id = t.patient_id
      WHERE date(t.transaction_date) = date(?)
      ORDER BY t.transaction_date DESC
    `, [date]);
  }
  function reverseTransaction(txnId) {
    run("UPDATE transactions SET status='REVERSED' WHERE transaction_id=?", [txnId]);
  }
  function saveRphSignoff(txnId, rphInfo) {
    run("UPDATE transactions SET rph_signoff=? WHERE transaction_id=?",
      [JSON.stringify(rphInfo), txnId]);
  }

  /* ---- BTC / Controlled Substance Log ---- */
  function addBtcLog(entry) {
    run(`INSERT INTO btc_log(sale_date,drug_name,din,quantity,price,pharmacist_name,
         counselled,patient_name,patient_phone,transaction_id,schedule_flag)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [entry.sale_date||localISOStr(), entry.drug_name, entry.din||null,
       entry.quantity||1, entry.price||null, entry.pharmacist_name||null,
       entry.counselled?1:0, entry.patient_name||null, entry.patient_phone||null,
       entry.transaction_id||null, entry.schedule_flag||'btc']);
    return lastInsertId();
  }
  function getBtcLog(fromDate, toDate) {
    return all(`SELECT * FROM btc_log
      WHERE date(sale_date) BETWEEN date(?) AND date(?)
      ORDER BY sale_date ASC`, [fromDate, toDate]);
  }
  function getBtcLogAll() {
    return all('SELECT * FROM btc_log ORDER BY sale_date ASC');
  }
  /* ---- Shift checklists (SOD / EOD) ---- */
  function addShiftChecklist(c) {
    run(`INSERT INTO shift_checklists(kind,checklist_date,shift_id,completed_by,rph_name,rph_license,data,pdf_path)
         VALUES(?,?,?,?,?,?,?,?)`,
      [c.kind, c.checklist_date||localISOStr(), c.shift_id||null, c.completed_by||null,
       c.rph_name||null, c.rph_license||null, JSON.stringify(c.data||{}), c.pdf_path||null]);
    return lastInsertId();
  }
  function getShiftChecklists(fromDate, toDate) {
    return all(`SELECT * FROM shift_checklists
      WHERE date(checklist_date) BETWEEN date(?) AND date(?)
      ORDER BY checklist_date DESC`, [fromDate, toDate]);
  }
  function getShiftChecklistsAll(limit = 500) {
    return all(`SELECT * FROM shift_checklists ORDER BY checklist_date DESC LIMIT ?`, [limit]);
  }
  function getShiftChecklist(checklistId) {
    return get('SELECT * FROM shift_checklists WHERE checklist_id=?', [checklistId]);
  }
  /* Stamp the on-disk PDF path once the file has actually been written. */
  function setShiftChecklistPdf(checklistId, pdfPath) {
    run('UPDATE shift_checklists SET pdf_path=? WHERE checklist_id=?', [pdfPath || null, checklistId]);
  }

  function addBtcReceived(entry) {
    run(`INSERT INTO btc_log(log_type,sale_date,drug_name,din,quantity,pharmacist_name,
         supplier,lot_number,notes,schedule_flag)
         VALUES('received',?,?,?,?,?,?,?,?,?)`,
      [entry.received_date||localISOStr(), entry.drug_name, entry.din||null,
       entry.quantity, entry.received_by||null,
       entry.supplier||null, entry.lot_number||null,
       entry.notes||null, entry.schedule_flag||'btc']);
    return lastInsertId();
  }

  /* ---- Narcotic & controlled inventory (2.1.3) ---------------------------
     SQL only. Every balance figure the app shows comes from narcBalanceRows()
     below and is interpreted by Narcotics.* — there is deliberately no second
     place that adds up a running balance.                                   */

  /* A DIN is 8 digits in WinRx but arrives from McKesson, a scan or a typed box
     with leading zeros, spaces or as a number. Compare them normalised, the way
     AR.normRx does for Rx numbers. */
  function _normDin(din) {
    const d = String(din == null ? '' : din).replace(/\D/g, '').replace(/^0+/, '');
    return d || null;
  }


  function narcDrugs({ activeOnly = true, search = '', drugClass = '' } = {}) {
    const where = [], params = [];
    if (activeOnly) where.push('active = 1');
    if (drugClass)  { where.push('drug_class = ?'); params.push(drugClass); }
    if (search) {
      where.push('(LOWER(drug_name) LIKE ? OR din LIKE ? OR LOWER(COALESCE(strength,\'\')) LIKE ?)');
      const t = `%${search.toLowerCase()}%`;
      params.push(t, `%${_normDin(search) || search}%`, t);
    }
    return all(`SELECT * FROM narcotic_drugs
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY drug_name, strength`, params);
  }

  function narcDrug(ndId) {
    return get('SELECT * FROM narcotic_drugs WHERE nd_id=?', [ndId]);
  }

  function findNarcoticDrugByDin(din) {
    const d = _normDin(din);
    if (!d) return null;
    return get('SELECT * FROM narcotic_drugs WHERE din=? AND active=1', [d]);
  }

  /* Match a till product to a register drug. Tries the explicit product link
     first, then the item number, then the DIN — a BTC product may carry any of
     the three depending on whether it came from the catalogue or was typed in. */
  function findNarcoticDrugByProduct({ source, product_id, mckesson_item_no, din } = {}) {
    if (product_id && source === 'catalog') {
      const hit = get('SELECT * FROM narcotic_drugs WHERE product_id=? AND active=1', [product_id]);
      if (hit) return hit;
    }
    if (product_id && source === 'custom') {
      const hit = get('SELECT * FROM narcotic_drugs WHERE custom_product_id=? AND active=1', [product_id]);
      if (hit) return hit;
    }
    if (mckesson_item_no) {
      const hit = get('SELECT * FROM narcotic_drugs WHERE mckesson_item_no=? AND active=1', [mckesson_item_no]);
      if (hit) return hit;
    }
    return findNarcoticDrugByDin(din);
  }

  const NARC_DRUG_COLS = ['din','drug_name','strength','form','pack_size','unit_label',
    'drug_class','product_id','custom_product_id','mckesson_item_no','count_every_days',
    'active','source','notes'];

  /* The register is metadata, so it IS editable — unlike the ledger. Editing a
     drug's name or pack size never changes a recorded movement. */
  function _narcDrugRow(d) {
    const v = {
      din: _normDin(d.din), drug_name: d.drug_name, strength: d.strength || null,
      form: d.form || null,
      pack_size: d.pack_size == null || d.pack_size === '' ? null : parseFloat(d.pack_size),
      unit_label: d.unit_label || null, drug_class: d.drug_class || 'narcotic',
      product_id: d.product_id || null, custom_product_id: d.custom_product_id || null,
      mckesson_item_no: d.mckesson_item_no || null,
      count_every_days: d.count_every_days == null || d.count_every_days === ''
        ? null : parseInt(d.count_every_days, 10),
      active: d.active === 0 || d.active === false ? 0 : 1,
      source: d.source || 'manual', notes: d.notes || null,
    };
    if (!v.drug_name) throw new Error('A drug name is required.');
    return v;
  }

  function saveNarcoticDrug(d) {
    const v = _narcDrugRow(d);
    if (d.nd_id) {
      run(`UPDATE narcotic_drugs SET ${NARC_DRUG_COLS.map(c => c + '=?').join(',')},
           updated_at=? WHERE nd_id=?`,
        [...NARC_DRUG_COLS.map(c => v[c]), localISOStr(), d.nd_id]);
      return d.nd_id;
    }
    run(`INSERT INTO narcotic_drugs(${NARC_DRUG_COLS.join(',')})
         VALUES(${NARC_DRUG_COLS.map(() => '?').join(',')})`,
      NARC_DRUG_COLS.map(c => v[c]));
    return lastInsertId();
  }

  /* Add many register drugs at once — the register's "Add the ticked drugs".
     One transaction and ONE save, for the reason written above _persist():
     a loop of saveNarcoticDrug() used to rewrite the whole database per drug,
     which is what wedged the app when a whole narcotic list was ticked.
     Returns what went in and what did not, so the screen can say so rather
     than reporting a count that quietly swallowed failures. */
  function saveNarcoticDrugs(list) {
    const rows = [], failed = [];
    (list || []).forEach((d, i) => {
      try { rows.push(_narcDrugRow(d)); }
      catch (e) { failed.push({ index: i, drug_name: d && d.drug_name, reason: e.message }); }
    });
    if (!rows.length) { return { added: 0, failed }; }
    let added = 0;
    _inTransaction(() => {
      const sql = `INSERT INTO narcotic_drugs(${NARC_DRUG_COLS.join(',')})
                   VALUES(${NARC_DRUG_COLS.map(() => '?').join(',')})`;
      for (const v of rows) {
        try { _db.run(sql, NARC_DRUG_COLS.map(c => v[c])); added++; }
        catch (e) { failed.push({ drug_name: v.drug_name, reason: e.message }); }
      }
    });
    _persist();
    return { added, failed };
  }

  function setNarcoticDrugActive(ndId, active) {
    run('UPDATE narcotic_drugs SET active=?, updated_at=? WHERE nd_id=?',
      [active ? 1 : 0, localISOStr(), ndId]);
  }

  const NARC_IN  = ['receipt','reversal','refund','transfer_in','count_adjust'];
  const NARC_OUT = ['dispense','sale','loss','breakage','expiry','return','transfer_out'];

  /* Append a movement. qty is stored SIGNED, and the sign is derived from the
     entry type rather than trusted from the caller — a 1.4.5-class bug (a
     refund sent as a positive amount charged the customer) is exactly what
     happens when two call sites each decide a sign. 'count_adjust' is the one
     type that may go either way, so it keeps the sign it was given. */
  function addNarcoticEntry(e) {
    const type = String(e.entry_type || '');
    if (!NARC_IN.includes(type) && !NARC_OUT.includes(type) && type !== 'count')
      throw new Error(`Unknown narcotic entry type: ${type}`);
    if (!e.nd_id) throw new Error('nd_id required');

    const mag = Math.abs(parseFloat(e.qty) || 0);
    let qty;
    if (type === 'count')             qty = 0;
    else if (type === 'count_adjust') qty = parseFloat(e.qty) || 0;
    else                              qty = NARC_OUT.includes(type) ? -mag : mag;

    run(`INSERT INTO narcotic_ledger(nd_id,entry_date,entry_type,qty,source,source_ref,
         rx_number,patient_name,supplier,invoice_no,lot_number,expiry,
         counted_qty,expected_qty,count_id,staff_name,rph_name,rph_license,reason,note)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [e.nd_id, e.entry_date || localISOStr(), type, qty,
       e.source || 'manual', e.source_ref == null ? null : String(e.source_ref),
       e.rx_number || null, e.patient_name || null, e.supplier || null,
       e.invoice_no || null, e.lot_number || null, e.expiry || null,
       e.counted_qty == null ? null : parseFloat(e.counted_qty),
       e.expected_qty == null ? null : parseFloat(e.expected_qty),
       e.count_id || null,
       e.staff_name || null, e.rph_name || null, e.rph_license || null,
       e.reason || null, e.note || null]);
    return lastInsertId();
  }

  /* Bulk append for the WinRx sync — one transaction, one persist. Hundreds of
     fills through addNarcoticEntry would be hundreds of full DB exports. */
  function addNarcoticEntries(entries) {
    if (!entries.length) return 0;
    let n = 0;
    _inTransaction(() => {
      for (const e of entries) {
        const type = String(e.entry_type || '');
        if (!NARC_IN.includes(type) && !NARC_OUT.includes(type) && type !== 'count') continue;
        const mag = Math.abs(parseFloat(e.qty) || 0);
        const qty = type === 'count' ? 0
          : type === 'count_adjust' ? (parseFloat(e.qty) || 0)
          : (NARC_OUT.includes(type) ? -mag : mag);
        _db.run(`INSERT INTO narcotic_ledger(nd_id,entry_date,entry_type,qty,source,source_ref,
                 rx_number,patient_name,supplier,invoice_no,lot_number,expiry,
                 staff_name,rph_name,rph_license,reason,note)
                 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [e.nd_id, e.entry_date || localISOStr(), type, qty,
           e.source || 'manual', e.source_ref == null ? null : String(e.source_ref),
           e.rx_number || null, e.patient_name || null, e.supplier || null,
           e.invoice_no || null, e.lot_number || null, e.expiry || null,
           e.staff_name || null, e.rph_name || null, e.rph_license || null,
           e.reason || null, e.note || null]);
        n++;
      }
    });
    _persist();
    return n;
  }

  /* De-dup key for imported movements. The WinRx sync is re-runnable, so a fill
     already in the book must not be counted twice: REFILLID is unique per fill,
     and a McKesson receipt is keyed by invoice + item. */
  function narcEntryExists(source, sourceRef, entryType) {
    if (!source || sourceRef == null) return false;
    return !!get(`SELECT entry_id FROM narcotic_ledger
      WHERE source=? AND source_ref=? AND entry_type=?`,
      [source, String(sourceRef), entryType]);
  }

  function narcExistingRefs(source, entryType) {
    return all(`SELECT DISTINCT source_ref FROM narcotic_ledger
      WHERE source=? AND entry_type=? AND source_ref IS NOT NULL`, [source, entryType])
      .map(r => String(r.source_ref));
  }

  function narcLedger({ ndId, from, to, includeVoided = true, limit = 0 } = {}) {
    const where = [], params = [];
    if (ndId) { where.push('l.nd_id = ?'); params.push(ndId); }
    if (from) { where.push('date(l.entry_date) >= date(?)'); params.push(from); }
    if (to)   { where.push('date(l.entry_date) <= date(?)'); params.push(to); }
    if (!includeVoided) where.push('l.voided = 0');
    return all(`SELECT l.*, d.drug_name, d.strength, d.unit_label, d.drug_class
      FROM narcotic_ledger l JOIN narcotic_drugs d ON d.nd_id = l.nd_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY l.entry_date ASC, l.entry_id ASC
      ${limit ? 'LIMIT ' + parseInt(limit, 10) : ''}`, params);
  }

  function narcEntry(entryId) {
    return get('SELECT * FROM narcotic_ledger WHERE entry_id=?', [entryId]);
  }

  /* The ledger is append-only: a wrong entry is marked void, never removed, and
     the reason and the person stay on the row. The balance ignores voided rows;
     the printed register still shows them, struck through. */
  function voidNarcoticEntry(entryId, by, reason) {
    if (!reason) throw new Error('A reason is required to void a ledger entry.');
    run(`UPDATE narcotic_ledger SET voided=1, voided_at=?, voided_by=?, voided_reason=?
         WHERE entry_id=? AND voided=0`, [localISOStr(), by || null, reason, entryId]);
  }

  /* THE ONE exception to "the ledger is append-only" (gotcha 19a): starting the
     count book over. This is for a register built while trying the feature out —
     drugs suggested from WinRx, dispenses imported with no opening receipts, so
     every balance is negative — NOT for correcting a book in use. A wrong entry
     in a live book is voided, and a wrong balance is settled with a signed
     count_adjust; both of those stay on the register page, which is the point of
     a perpetual inventory. So this empties the book wholesale or not at all: it
     takes no date range and no single drug, because a partial delete would leave
     a book that reads as complete and is not. Caller must gate it on Admin and a
     typed confirmation, and log it. */
  function narcResetBook({ alsoDrugs = false } = {}) {
    const entries = (get('SELECT COUNT(*) AS n FROM narcotic_ledger') || {}).n || 0;
    const drugs   = (get('SELECT COUNT(*) AS n FROM narcotic_drugs')  || {}).n || 0;
    _inTransaction(() => {
      // Ledger first: narcotic_ledger.nd_id references narcotic_drugs.
      _db.run('DELETE FROM narcotic_ledger');
      if (alsoDrugs) _db.run('DELETE FROM narcotic_drugs');
    });
    _persist();
    return { entries, drugs: alsoDrugs ? drugs : 0 };
  }

  /* THE balance query. Narcotics.balances() is its only caller. */
  function narcBalanceRows() {
    return all(`SELECT d.*,
        COALESCE(SUM(CASE WHEN l.voided=0 THEN l.qty ELSE 0 END), 0) AS on_hand,
        MAX(CASE WHEN l.voided=0 AND l.entry_type='count' THEN l.entry_date END) AS last_count_at,
        MAX(CASE WHEN l.voided=0 THEN l.entry_date END)                 AS last_move_at,
        COUNT(CASE WHEN l.voided=0 AND l.entry_type<>'count' THEN 1 END) AS move_count
      FROM narcotic_drugs d
      LEFT JOIN narcotic_ledger l ON l.nd_id = d.nd_id
      WHERE d.active = 1
      GROUP BY d.nd_id
      ORDER BY d.drug_name, d.strength`);
  }

  /* Balance as it stood at the end of a given day — for a count sheet dated in
     the past, and for the year-end report. */
  function narcBalanceAsOf(ndId, asOf) {
    const r = get(`SELECT COALESCE(SUM(qty),0) AS bal FROM narcotic_ledger
      WHERE nd_id=? AND voided=0 AND date(entry_date) <= date(?)`, [ndId, asOf]);
    return r ? (parseFloat(r.bal) || 0) : 0;
  }

  /* The newest count per drug, with the adjustment that settled it (if any).
     A count with no settling adjustment and a non-zero variance is an OPEN
     discrepancy — that is what the dashboard and SettingsHealth flag. */
  function narcCounts({ ndId, from, to } = {}) {
    const where = ["l.entry_type='count'", 'l.voided=0'], params = [];
    if (ndId) { where.push('l.nd_id=?'); params.push(ndId); }
    if (from) { where.push('date(l.entry_date) >= date(?)'); params.push(from); }
    if (to)   { where.push('date(l.entry_date) <= date(?)'); params.push(to); }
    return all(`SELECT l.*, d.drug_name, d.strength, d.unit_label, d.drug_class,
        (SELECT COALESCE(SUM(a.qty),0) FROM narcotic_ledger a
           WHERE a.count_id = l.entry_id AND a.voided=0) AS settled_qty,
        (SELECT COUNT(*) FROM narcotic_ledger a
           WHERE a.count_id = l.entry_id AND a.voided=0) AS settled_n
      FROM narcotic_ledger l JOIN narcotic_drugs d ON d.nd_id = l.nd_id
      WHERE ${where.join(' AND ')}
      ORDER BY l.entry_date DESC, l.entry_id DESC`, params);
  }

  /* The newest count per drug, for EVERY drug, in one query. balances() used to
     call narcCounts() once per registered drug: 70 drugs meant 70 queries, each
     running two correlated sub-queries over the whole ledger, and the dashboard
     is re-rendered on every tab change. Same figures, one pass. */
  function narcLatestCounts() {
    const rows = all(`SELECT l.nd_id, l.entry_id, l.entry_date, l.counted_qty, l.expected_qty,
        (SELECT COUNT(*) FROM narcotic_ledger a
           WHERE a.count_id = l.entry_id AND a.voided = 0) AS settled_n
      FROM narcotic_ledger l
      WHERE l.entry_type = 'count' AND l.voided = 0
        AND l.entry_id = (SELECT a.entry_id FROM narcotic_ledger a
                          WHERE a.nd_id = l.nd_id AND a.entry_type = 'count' AND a.voided = 0
                          ORDER BY a.entry_date DESC, a.entry_id DESC LIMIT 1)`);
    const m = new Map();
    rows.forEach(r => m.set(r.nd_id, r));
    return m;
  }

  /* Book balance for every drug as it stood at the end of a day — the batched
     form of narcBalanceAsOf, for the same reason as narcLatestCounts. */
  function narcBalancesAsOf(asOf) {
    const rows = all(`SELECT nd_id, COALESCE(SUM(qty),0) AS bal FROM narcotic_ledger
      WHERE voided = 0 AND date(entry_date) <= date(?) GROUP BY nd_id`, [asOf]);
    const m = new Map();
    rows.forEach(r => m.set(r.nd_id, parseFloat(r.bal) || 0));
    return m;
  }

  /* Catalogue + custom products that LOOK like a narcotic, for the register's
     suggestion list. Candidates only — Narcotics.suggestFromCatalogue filters
     these and a human confirms each one before it enters the register. */
  function narcCatalogueCandidates() {
    const cat = all(`SELECT product_id, mckesson_item_no, description, din,
        narcotic_indicator, schedule_flag, qty_on_hand
        FROM products
        WHERE (narcotic_indicator IS NOT NULL AND TRIM(narcotic_indicator) <> '')
           OR schedule_flag IN ('btc','btc_ctrl')
        ORDER BY description`);
    // custom_products has no DIN column, and adding one with nowhere in Settings
    // to type it would be another dead-end setting (the 1.4.8 "Worker URL"
    // class). A hand-entered BTC product is matched by its custom_product_id
    // link on the register row instead.
    const cus = all(`SELECT custom_product_id, description, schedule_flag, qty_on_hand
        FROM custom_products WHERE schedule_flag IN ('btc','btc_ctrl')
        ORDER BY description`)
      .map(r => ({ ...r, din: null, product_id: null, narcotic_indicator: null,
                   mckesson_item_no: null }));
    return [...cat, ...cus];
  }

  /* ---- Partial Refund ---- */
  function createRefundTransaction(originalTxnId, items, staffName) {
    const orig = getTransaction(originalTxnId);
    if (!orig) return null;
    const now      = localISOStr();
    const subtotal = -Math.abs(items.reduce((s,i)=>s+(i.line_total||0),0));
    const txnId    = createTransaction({
      patient_id:       orig.patient_id,
      transaction_date: now,
      transaction_type: 'REFUND',
      status:           'PAID',
      subtotal,
      gst_amount:       0,
      pst_amount:       0,
      total_amount:     subtotal,
      amount_paid:      subtotal,
      balance_owing:    0,
      staff_pin:        staffName||null,
      notes:            `Refund for Txn #${originalTxnId}`,
    });
    items.forEach(item => {
      addTransactionItem({
        ...item,
        transaction_id: txnId,
        quantity:       -(Math.abs(item.quantity||1)),
        unit_price:     -Math.abs(item.unit_price||0),
        line_total:     -Math.abs(item.line_total||0),
      });
    });
    return txnId;
  }

  /* ---- Transaction Items ---- */
  function addTransactionItem(i) {
    run(`INSERT INTO transaction_items(transaction_id,item_type,rx_number,branch_code,din,upc,description,drug_name,quantity,unit_price,gst_applicable,pst_applicable,line_total)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [i.transaction_id,i.item_type,i.rx_number||null,i.branch_code||null,
       i.din||null,i.upc||null,i.description,i.drug_name||null,i.quantity||1,
       i.unit_price,i.gst_applicable?1:0,i.pst_applicable?1:0,i.line_total]);
    return lastInsertId();
  }
  function getItemsForTransaction(txnId) {
    return all('SELECT * FROM transaction_items WHERE transaction_id=?', [txnId]);
  }

  /* ---- Payments ---- */
  function addPayment(p) {
    // card_details: JSON blob from the Clover terminal (see the ALTER above).
    // Accepts an object or an already-stringified blob.
    let card = p.card_details ?? null;
    if (card && typeof card === 'object') {
      try { card = JSON.stringify(card); } catch(_) { card = null; }
    }
    run(`INSERT INTO payments(transaction_id,payment_date,amount,method,clover_payment_id,staff_pin,notes,card_details)
         VALUES(?,?,?,?,?,?,?,?)`,
      [p.transaction_id,p.payment_date,p.amount,p.method,
       p.clover_payment_id||null,p.staff_pin||null,p.notes||null,card]);
    return lastInsertId();
  }
  function getPaymentsForTransaction(txnId) {
    return all('SELECT * FROM payments WHERE transaction_id=? ORDER BY payment_date', [txnId]);
  }

  /* ---- Products ---- */
  function findProductByBarcode(barcode) {
    // Match exact first, then fall back to leading-zero-stripped comparison
    // (scanners often omit leading zeros that are stored in EAN-13/UPC-A fields)
    return get(
      `SELECT * FROM products
       WHERE (upc_unit=? OR gtin_unit=?
           OR LTRIM(upc_unit,'0')=LTRIM(?,'0')
           OR LTRIM(gtin_unit,'0')=LTRIM(?,'0'))
         AND product_status!=? LIMIT 1`,
      [barcode, barcode, barcode, barcode, 'D']
    );
  }
  function findCustomProductByBarcode(barcode) {
    return get(
      `SELECT * FROM custom_products
       WHERE upc=? OR LTRIM(upc,'0')=LTRIM(?,'0') LIMIT 1`,
      [barcode, barcode]
    );
  }
  /* NB the Add Product form collects qty / threshold / location / notes / cost,
     but before 1.4.17 this function ignored all of them — you typed them in and
     they vanished on save (they only stuck when EDITING an existing product). */
  function saveCustomProduct(p) {
    const n = v => (v === undefined || v === '' ? null : v);
    if (p.upc) {
      const existing = findCustomProductByBarcode(p.upc);
      if (existing) {
        run(`UPDATE custom_products SET description=?,price=?,unit_cost=?,gst_applicable=?,
             pst_applicable=?,qty_threshold=?,location=?,notes=?,
             schedule_flag=?,sale_price=?,sale_start=?,sale_end=?,
             sku=?,category=?,brand=?,tags=? WHERE upc=?`,
          [p.description, p.price, n(p.unit_cost), p.gst_applicable?1:0, p.pst_applicable?1:0,
           n(p.qty_threshold), p.location||null, p.notes||null,
           p.schedule_flag||null, n(p.sale_price), p.sale_start||null, p.sale_end||null,
           p.sku||null, p.category||null, p.brand||null, _normTags(p.tags), p.upc]);
        /* Stock is a movement, never a field (2.1.55): a figure supplied for a
           barcode that already exists is a correction, and is recorded as one. */
        _stockFromField('custom', existing.custom_product_id, p.qty_on_hand, p.created_by);
        return existing.custom_product_id;
      }
    }
    run(`INSERT INTO custom_products
         (description,upc,price,unit_cost,gst_applicable,pst_applicable,created_by,
          qty_threshold,location,notes,schedule_flag,sale_price,sale_start,sale_end,
          sku,category,brand,tags)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [p.description, p.upc||null, p.price, n(p.unit_cost), p.gst_applicable?1:0,
       p.pst_applicable?1:0, p.created_by||null, n(p.qty_threshold),
       p.location||null, p.notes||null, p.schedule_flag||null,
       n(p.sale_price), p.sale_start||null, p.sale_end||null,
       p.sku||null, p.category||null, p.brand||null, _normTags(p.tags)]);
    const newId = lastInsertId();
    /* The row is created with no stock and the figure typed on the form
       becomes its OPENING balance, so the ledger explains the number from the
       product's first day rather than from its first adjustment. */
    _stockFromField('custom', newId, p.qty_on_hand, p.created_by, 'opening');
    return newId;
  }

  /* A quantity that arrived as a form FIELD, turned into the movement it
     really is. Used by the three places a person can type a stock figure
     straight onto a product; everything else posts a movement directly. */
  function _stockFromField(source, id, value, staffName, type) {
    if (value === undefined || value === null || value === '') return;
    const want = parseFloat(value);
    if (!Number.isFinite(want)) return;
    const have = _stockOnHand(source, id);
    if (want === have) return;
    _writeStock({ source, product_id: id,
      entry_type: type === 'opening' && have === 0 ? 'opening' : 'edit',
      qty: want - have, staff_name: staffName || null,
      reason: type === 'opening' && have === 0
        ? 'Stock on hand when the product was added'
        : 'Changed on the product card' });
  }
  function getAllCustomProducts() {
    return all('SELECT * FROM custom_products ORDER BY description');
  }
  function deleteCustomProduct(id) {
    run("DELETE FROM product_photos WHERE source='custom' AND product_id=?", [id]);
    run('DELETE FROM custom_products WHERE custom_product_id=?', [id]);
  }

  /* ---- Catalog upsert (WEBCAT sync) ---- */

  /* Run fn() inside a transaction, rolling back on error.
     Without the rollback a thrown statement leaves the transaction OPEN, and
     every later write then fails with "cannot start a transaction within a
     transaction" until the app restarts (CLAUDE.md 1.4.10). */
  function _inTransaction(fn) {
    _db.run('BEGIN');
    try {
      const out = fn();
      _db.run('COMMIT');
      return out;
    } catch (e) {
      try { _db.run('ROLLBACK'); } catch(_) {}
      throw e;
    }
  }

  const PRODUCT_COLS = ['mckesson_item_no','description','upc_unit','gtin_unit','din',
    'suggested_retail','regular_unit_price','gst_applicable','pst_applicable',
    'narcotic_indicator','product_status','family_group','last_synced'];

  function _productValues(p, now) {
    return [p.mckesson_item_no, p.description, p.upc_unit, p.gtin_unit, p.din,
            p.suggested_retail, p.regular_unit_price, p.gst_applicable?1:0,
            p.pst_applicable?1:0, p.narcotic_indicator, p.product_status,
            p.family_group ?? null, now];
  }

  function upsertProducts(products) {
    const now = localISOStr();
    const stmt = _db.prepare(`
      INSERT INTO products(${PRODUCT_COLS.join(',')})
      VALUES(${PRODUCT_COLS.map(() => '?').join(',')})
      ON CONFLICT(mckesson_item_no) DO UPDATE SET
        description=excluded.description,
        upc_unit=excluded.upc_unit,
        gtin_unit=excluded.gtin_unit,
        din=excluded.din,
        suggested_retail=excluded.suggested_retail,
        regular_unit_price=excluded.regular_unit_price,
        gst_applicable=excluded.gst_applicable,
        pst_applicable=excluded.pst_applicable,
        narcotic_indicator=excluded.narcotic_indicator,
        product_status=excluded.product_status,
        family_group=excluded.family_group,
        last_synced=excluded.last_synced
    `);
    try {
      _inTransaction(() => {
        for (const p of products) stmt.run(_productValues(p, now));
      });
    } finally { stmt.free(); }
    _persist();
  }

  /* opts: { newItems, prices, descriptions, taxFlags }
     newItems=false means "update what we already stock, don't add the rest". */
  function upsertProductsSelective(products, opts = {}) {
    const now = localISOStr();
    const { newItems = true, prices = true, descriptions = true, taxFlags = true } = opts;

    // Columns to refresh on an existing row, as [column, value-getter] pairs so
    // the UPDATE branch can build matching placeholders. Previously this branch
    // string-replaced "excluded." away, producing self-assignments like
    // `suggested_retail=suggested_retail` and binding 10 values into 2
    // placeholders — it threw `column index out of range` every time.
    const updatable = [];
    if (prices) {
      updatable.push(['suggested_retail',   p => p.suggested_retail]);
      updatable.push(['regular_unit_price', p => p.regular_unit_price]);
    }
    if (descriptions) {
      updatable.push(['description', p => p.description]);
      updatable.push(['upc_unit',    p => p.upc_unit]);
      updatable.push(['gtin_unit',   p => p.gtin_unit]);
      updatable.push(['din',         p => p.din]);
    }
    if (taxFlags) {
      updatable.push(['gst_applicable', p => p.gst_applicable?1:0]);
      updatable.push(['pst_applicable', p => p.pst_applicable?1:0]);
    }
    // Always kept in step with the catalogue.
    updatable.push(['narcotic_indicator', p => p.narcotic_indicator]);
    updatable.push(['product_status',     p => p.product_status]);
    updatable.push(['family_group',       p => p.family_group ?? null]);
    updatable.push(['last_synced',        () => now]);

    if (newItems) {
      const setClause = updatable.map(([c]) => `${c}=excluded.${c}`).join(', ');
      const stmt = _db.prepare(`
        INSERT INTO products(${PRODUCT_COLS.join(',')})
        VALUES(${PRODUCT_COLS.map(() => '?').join(',')})
        ON CONFLICT(mckesson_item_no) DO UPDATE SET ${setClause}`);
      try {
        _inTransaction(() => {
          for (const p of products) stmt.run(_productValues(p, now));
        });
      } finally { stmt.free(); }
    } else {
      // Update existing rows only — no INSERT, so unstocked items stay out.
      const stmt = _db.prepare(
        `UPDATE products SET ${updatable.map(([c]) => `${c}=?`).join(', ')}
         WHERE mckesson_item_no=?`);
      try {
        _inTransaction(() => {
          for (const p of products) {
            stmt.run([...updatable.map(([, get]) => get(p)), p.mckesson_item_no]);
          }
        });
      } finally { stmt.free(); }
    }
    _persist();
  }

  function getProductCount() {
    return get('SELECT COUNT(*) as c FROM products')?.c || 0;
  }
  function getLastSyncTime() {
    return get('SELECT MAX(last_synced) as t FROM products')?.t || null;
  }

  /* ---- Product queries ---- */
  function searchProducts(term, limit = 80) {
    const t = `%${term}%`;
    return all(`SELECT * FROM products WHERE (description LIKE ? OR upc_unit LIKE ? OR din LIKE ? OR mckesson_item_no LIKE ?)
                AND product_status != 'D' ORDER BY description LIMIT ?`, [t, t, t, t, limit]);
  }

  /* ─────────────────────────────────────────────────────────────────────
     Paged product browsing (1.4.18).

     searchProducts above caps at 80 rows and says nothing about the ones it
     dropped, and the Products page could not list the catalogue at all — it
     required a search term. Both are the same silent-truncation fault we keep
     finding: the query succeeds and quietly shows less than the truth.

     queryProducts returns { rows, total, page, pages, pageSize } so the caller
     can always state "Showing 1-50 of 312". total is counted with the SAME
     WHERE clause as rows, so the two can never disagree.                    */

  /* Tags are a comma-separated list. Stored lower-case, de-duplicated and
     without blanks so that a tag typed as "Fridge , fridge" is one tag. */
  function _normTags(s) {
    if (!s) return null;
    const seen = [];
    String(s).split(',').forEach(raw => {
      const t = raw.trim().toLowerCase().replace(/\s+/g, ' ');
      if (t && !seen.includes(t)) seen.push(t);
    });
    return seen.length ? seen.join(',') : null;
  }
  function splitTags(s) {
    return s ? String(s).split(',').map(t => t.trim()).filter(Boolean) : [];
  }

  /* One WHERE builder per table, so a filter cannot be applied to the rows and
     forgotten on the count. `cols` names the searchable text columns. */
  function _productWhere(opts, cols, extra) {
    const where = [], params = [];
    if (extra) where.push(extra);
    const term = (opts.term || '').trim();
    if (term) {
      where.push('(' + cols.map(c => `${c} LIKE ?`).join(' OR ') + ')');
      cols.forEach(() => params.push(`%${term}%`));
    }
    if (opts.filter === 'low') {
      where.push('qty_threshold IS NOT NULL AND qty_on_hand IS NOT NULL AND qty_on_hand <= qty_threshold');
    }
    if (opts.filter === 'negative') where.push('qty_on_hand < 0');
    if (opts.hasBrand) where.push("TRIM(COALESCE(brand,'')) != ''");
    if (opts.hasTags) where.push("TRIM(COALESCE(tags,''), ', ' || CHAR(9,10,13)) != ''");
    if (opts.category) { where.push('category = ?'); params.push(opts.category); }
    if (opts.brand)    { where.push('brand = ?');    params.push(opts.brand); }
    if (opts.tag) {
      // ','||tags||',' so "cold" cannot match "cold-chain"
      where.push("(','||LOWER(COALESCE(tags,''))||',') LIKE ?");
      params.push(`%,${String(opts.tag).trim().toLowerCase()},%`);
    }
    return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
  }

  /* "This product has a photo", in ONE place. The browse filter and the
     Google-feed count below both ask it, and a second copy is how the two
     would start disagreeing about which products have a picture. */
  function _hasPhotoSql(table) {
    const catalog = table === 'products';
    const source = catalog ? 'catalog' : 'custom';
    const id = catalog ? 'products.product_id' : 'custom_products.custom_product_id';
    return `EXISTS (SELECT 1 FROM product_photos AS photo
        WHERE photo.source='${source}' AND photo.product_id=${id} AND photo.jpeg != '')`;
  }

  function _page(table, opts, cols, extra) {
    const pageSize = Math.max(1, parseInt(opts.pageSize, 10) || 50);
    if (opts.photos === 'with' || opts.photos === 'without') {
      const exists = _hasPhotoSql(table);
      const photoCondition = opts.photos === 'with' ? exists : `NOT ${exists}`;
      extra = extra ? `${extra} AND ${photoCondition}` : photoCondition;
    }
    const w = _productWhere(opts, cols, extra);
    const total = get(`SELECT COUNT(*) as c FROM ${table} ${w.sql}`, w.params)?.c || 0;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    // Clamp, so deleting the last row of page 7 does not strand the user on an
    // empty page with no way back.
    const page   = Math.min(Math.max(1, parseInt(opts.page, 10) || 1), pages);
    const rows   = all(`SELECT * FROM ${table} ${w.sql} ORDER BY description LIMIT ? OFFSET ?`,
                       [...w.params, pageSize, (page - 1) * pageSize]);
    return { rows, total, page, pages, pageSize };
  }

  function queryCatalogProducts(opts = {}) {
    return _page('products', opts,
      ['description', 'upc_unit', 'gtin_unit', 'din', 'mckesson_item_no', 'brand'],
      "COALESCE(product_status,'A') != 'D'");
  }
  function queryCustomProducts(opts = {}) {
    return _page('custom_products', opts,
      ['description', 'upc', 'sku', 'brand'], null);
  }

  /* Values already in use, for the filter dropdowns and the brand autocomplete.
     Read from BOTH tables so a brand entered on a custom product still offers
     itself when editing a catalogue one. */
  function getProductFacets() {
    const col = (name) => {
      const out = [];
      ['products', 'custom_products'].forEach(t => {
        all(`SELECT DISTINCT ${name} as v FROM ${t} WHERE ${name} IS NOT NULL AND TRIM(${name}) != ''`)
          .forEach(r => { if (!out.includes(r.v)) out.push(r.v); });
      });
      return out.sort((a, b) => String(a).localeCompare(String(b)));
    };
    const tags = [];
    ['products', 'custom_products'].forEach(t => {
      all(`SELECT DISTINCT tags as v FROM ${t} WHERE tags IS NOT NULL AND TRIM(tags) != ''`)
        .forEach(r => splitTags(r.v).forEach(tag => { if (!tags.includes(tag)) tags.push(tag); }));
    });
    return { categories: col('category'), brands: col('brand'), tags: tags.sort() };
  }

  /* Categories in use, with how many products carry each — so the owner can see
     what a rename would affect before doing it. */
  function getCategoryCounts() {
    const counts = {};
    ['products', 'custom_products'].forEach(t => {
      all(`SELECT category as c, COUNT(*) as n FROM ${t}
           WHERE category IS NOT NULL AND TRIM(category) != '' GROUP BY category`)
        .forEach(r => { counts[r.c] = (counts[r.c] || 0) + r.n; });
    });
    return Object.keys(counts).sort((a, b) => a.localeCompare(b))
      .map(c => ({ category: c, count: counts[c] }));
  }

  /* Rename a category everywhere at once. Returns how many rows changed, so the
     caller can report it rather than claiming success blindly. */
  function renameCategory(from, to) {
    const f = (from || '').trim();
    const t = (to || '').trim();
    if (!f || !t || f === t) return 0;
    let n = 0;
    _inTransaction(() => {
      ['products', 'custom_products'].forEach(tbl => {
        n += (get(`SELECT COUNT(*) as c FROM ${tbl} WHERE category = ?`, [f])?.c || 0);
        _db.run(`UPDATE ${tbl} SET category = ? WHERE category = ?`, [t, f]);
      });
    });
    _persist();
    return n;
  }
  /* ─────────────────────────────────────────────────────────────────────
     THE one place a product's selling price is decided. POS, shelf tags and
     reports must all call this — two price calculations is how the old app
     came to show two different AR balances (gotcha 12), and the shelf tags
     already drifted once by falling back to McKesson's cost.

     Order: an ACTIVE in-house sale wins, then a manual price override, then
     the catalogue's suggested retail (or a custom product's own price).
     NEVER regular_unit_price — that is cost.
     Returns { price, isSale, saleEnds, regular }.                           */
  function saleIsActive(p, today) {
    if (!p || !(p.sale_price > 0)) return false;
    const d = today || localDateStr(new Date());
    if (p.sale_start && d < p.sale_start) return false;   // not started
    if (p.sale_end   && d > p.sale_end)   return false;   // finished
    return true;
  }

  function effectivePrice(p, today) {
    if (!p) return { price: 0, isSale: false, saleEnds: null, regular: 0 };
    const regular = p.price_override != null ? p.price_override
                  : (p.price != null ? p.price
                  : (p.suggested_retail || 0));
    if (saleIsActive(p, today)) {
      return { price: p.sale_price, isSale: true, saleEnds: p.sale_end || null, regular };
    }
    return { price: regular || 0, isSale: false, saleEnds: null, regular: regular || 0 };
  }

  function updateCustomProduct(id, p) {
    /* qty_on_hand is deliberately NOT here (2.1.55): stock changes only through
       the ledger, so that the on-hand figure always has a movement behind it. */
    run(`UPDATE custom_products SET description=?,upc=?,price=?,unit_cost=?,gst_applicable=?,
         pst_applicable=?,qty_threshold=?,location=?,notes=?,schedule_flag=?,
         sale_price=?,sale_start=?,sale_end=?,sku=?,category=?,brand=?,tags=?
         WHERE custom_product_id=?`,
      [p.description, p.upc||null, p.price, p.unit_cost??null, p.gst_applicable?1:0,
       p.pst_applicable?1:0, p.qty_threshold??null, p.location||null,
       p.notes||null, p.schedule_flag??null,
       p.sale_price??null, p.sale_start||null, p.sale_end||null,
       p.sku||null, p.category||null, p.brand||null, _normTags(p.tags), id]);
  }

  function updateCatalogProduct(id, p) {
    /* qty_on_hand is deliberately NOT here (2.1.55) — see updateCustomProduct. */
    const sets = ['price_override=?','unit_cost=?','gst_applicable=?','pst_applicable=?',
                  'qty_threshold=?','location=?','notes=?','schedule_flag=?',
                  'sale_price=?','sale_start=?','sale_end=?',
                  'category=?','brand=?','tags=?'];
    const vals = [p.price_override??null, p.unit_cost??null, p.gst_applicable?1:0, p.pst_applicable?1:0,
                  p.qty_threshold??null, p.location||null, p.notes||null,
                  p.schedule_flag??null,
                  p.sale_price??null, p.sale_start||null, p.sale_end||null,
                  p.category||null, p.brand||null, _normTags(p.tags)];
    if (p.description !== undefined) { sets.push('description=?'); vals.push(p.description||null); }
    if (p.upc_unit    !== undefined) { sets.push('upc_unit=?');    vals.push(p.upc_unit||null); }
    vals.push(id);
    run(`UPDATE products SET ${sets.join(',')} WHERE product_id=?`, vals);
  }

  function exportDb() {
    return _db ? _db.export() : null;
  }

  /* ── Stock ledger API (2.1.55) ──────────────────────────────────────── */

  const STOCK_IN  = ['receipt', 'return_in', 'found', 'transfer_in'];
  const STOCK_OUT = ['sale', 'damage', 'expiry', 'theft', 'supplier_return', 'transfer_out'];
  const STOCK_SET = ['opening', 'count_adjust', 'edit'];
  const STOCK_TYPES = [...STOCK_IN, ...STOCK_OUT, ...STOCK_SET, 'count'];
  const STOCK_LABELS = {
    receipt: 'Received',            return_in: 'Customer return',
    found: 'Found on shelf',        transfer_in: 'Transfer in',
    sale: 'Sold',                   damage: 'Damaged',
    expiry: 'Expired',              theft: 'Loss or theft',
    supplier_return: 'Returned to supplier', transfer_out: 'Transfer out',
    opening: 'Opening balance',     count_adjust: 'Count adjustment',
    edit: 'Manual correction',      count: 'Shelf count',
  };
  /* What a person may post by hand. Receiving, sales and counts post
     themselves from the screen that performs them, so offering them here
     would be a second way to record the same movement. */
  const STOCK_ADJUST_TYPES = ['damage', 'expiry', 'theft', 'supplier_return',
                              'found', 'return_in', 'edit'];

  function stockLabel(type) { return STOCK_LABELS[type] || type; }

  function _stockTable(source) {
    return source === 'custom'
      ? { table: 'custom_products', idColumn: 'custom_product_id' }
      : { table: 'products',        idColumn: 'product_id' };
  }

  function _stockOnHand(source, id) {
    const { table, idColumn } = _stockTable(source);
    const row = get(`SELECT qty_on_hand FROM ${table} WHERE ${idColumn}=?`, [id]);
    if (!row) throw new Error('That product is no longer in the POS.');
    return row.qty_on_hand || 0;
  }

  /* THE one writer. It takes no transaction and no save of its own, so a
     caller already inside one (a sale, a handheld receipt) calls it directly
     and everyone else goes through postStock(). Nothing else may write
     qty_on_hand — tests/stock-ledger.test.js fails if anything does. */
  function _writeStock(e) {
    const type = String(e.entry_type || '');
    if (!STOCK_TYPES.includes(type)) throw new Error(`Unknown stock entry type: ${type}`);
    const source = e.source === 'custom' ? 'custom' : 'catalog';
    const id = Number(e.product_id);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('A stock entry needs a product.');
    const { table, idColumn } = _stockTable(source);
    const raw = parseFloat(e.qty) || 0;
    const qty = type === 'count' ? 0
      : STOCK_SET.includes(type) ? raw
      : STOCK_OUT.includes(type) ? -Math.abs(raw)
      : Math.abs(raw);
    const after = _stockOnHand(source, id) + qty;
    if (qty !== 0) run(`UPDATE ${table} SET qty_on_hand=? WHERE ${idColumn}=?`, [after, id]);
    run(`INSERT INTO stock_ledger(source,product_id,entry_date,entry_type,qty,balance_after,
         ref_type,ref,counted_qty,expected_qty,unit_cost,supplier,staff_name,reason,note)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [source, id, e.entry_date || localISOStr(), type, qty, after,
       e.ref_type || null, e.ref == null ? null : String(e.ref),
       e.counted_qty == null ? null : parseFloat(e.counted_qty),
       e.expected_qty == null ? null : parseFloat(e.expected_qty),
       e.unit_cost == null ? null : parseFloat(e.unit_cost),
       e.supplier || null, e.staff_name || null, e.reason || null, e.note || null]);
    return after;
  }

  /* Bulk: ONE transaction and ONE save for the whole batch, whether it is a
     one-line adjustment or a 300-line invoice. A `for` loop around a
     single-row helper that saves is the fault 2.1.25 was spent removing. */
  function postStock(entries) {
    const list = Array.isArray(entries) ? entries : [entries];
    if (!list.length) return 0;
    const out = _inTransaction(() => list.map(e => _writeStock(e)));
    _persist();
    return out.length;
  }

  /* A shelf count is three facts — what was counted, what the book said, and
     the correction that settles the difference — written as two rows in one
     transaction so the variance survives being applied. */
  function _writeStockCount(e) {
    const expected = _stockOnHand(e.source, e.product_id);
    const counted = parseFloat(e.counted_qty);
    if (!Number.isFinite(counted)) throw new Error('Enter the counted quantity.');
    _writeStock({ ...e, entry_type: 'count', qty: 0, counted_qty: counted, expected_qty: expected });
    if (counted !== expected) {
      _writeStock({ ...e, entry_type: 'count_adjust', qty: counted - expected,
        counted_qty: null, expected_qty: null,
        reason: e.reason || `Shelf count: ${expected} counted as ${counted}` });
    }
    return { expected, counted };
  }

  function postStockCount(e) {
    const out = _inTransaction(() => _writeStockCount(e));
    _persist();
    return out;
  }

  function getStockHistory(source, id, opts = {}) {
    const limit = Math.min(Math.max(parseInt(opts.limit) || 200, 1), 2000);
    return all(`SELECT * FROM stock_ledger WHERE source=? AND product_id=?
                ORDER BY entry_id DESC LIMIT ?`,
      [source === 'custom' ? 'custom' : 'catalog', id, limit]);
  }

  /* Last received and units sold, read straight off the ledger. Before it
     there was no honest answer to either: transaction_items carries no
     product link, so "sold in the last 30 days" could only be matched on the
     description text. */
  function getStockSummary(source, id, days = 30) {
    const src = source === 'custom' ? 'custom' : 'catalog';
    const d = new Date(Date.now() - (parseInt(days) || 30) * 86400000);
    const p = n => String(n).padStart(2, '0');
    const since = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    const one = (sql, args) => get(sql, args) || {};
    return {
      onHand: _stockOnHand(src, id),
      lastReceived: one(`SELECT entry_date, qty FROM stock_ledger
        WHERE source=? AND product_id=? AND entry_type='receipt'
        ORDER BY entry_id DESC LIMIT 1`, [src, id]).entry_date || null,
      soldUnits: Math.abs(one(`SELECT COALESCE(SUM(qty),0) AS q FROM stock_ledger
        WHERE source=? AND product_id=? AND entry_type='sale'
          AND date(entry_date) >= date(?)`, [src, id, since]).q || 0),
      lastCounted: one(`SELECT entry_date FROM stock_ledger
        WHERE source=? AND product_id=? AND entry_type='count'
        ORDER BY entry_id DESC LIMIT 1`, [src, id]).entry_date || null,
      days: parseInt(days) || 30,
    };
  }

  /* Every movement in a date range, for the Reports tab. */
  function getStockMovements(fromDate, toDate, opts = {}) {
    const where = ['date(l.entry_date) BETWEEN date(?) AND date(?)'];
    const args = [fromDate, toDate];
    if (opts.type && STOCK_TYPES.includes(opts.type)) { where.push('l.entry_type=?'); args.push(opts.type); }
    return all(`SELECT l.*,
        COALESCE(p.description, c.description) AS description,
        COALESCE(p.mckesson_item_no, c.sku)    AS item_no
      FROM stock_ledger l
      LEFT JOIN products p
        ON l.source='catalog' AND p.product_id = l.product_id
      LEFT JOIN custom_products c
        ON l.source='custom'  AND c.custom_product_id = l.product_id
      WHERE ${where.join(' AND ')}
      ORDER BY l.entry_id DESC LIMIT 5000`, args);
  }

  function getHandheldProduct(barcode) {
    const catalog = findProductByBarcode(barcode);
    const product = catalog || findCustomProductByBarcode(barcode);
    const source = catalog ? 'catalog' : 'custom';
    if (!isHandheldRetail(product, source)) return null;
    const id = catalog ? product.product_id : product.custom_product_id;
    return { id, source, description: product.description, quantity: product.qty_on_hand,
      price: effectivePrice(product).price };
  }

  /* A shelf location is a shelf location. The behind-the-counter marker is
     schedule_flag, which the handheld can never set (it is not in the field
     allow-list in app.js) and the migration above has already filled in from
     the legacy text. */
  function isHandheldRetail(product, source) {
    if (!product || product.schedule_flag || WebcatParser.narcoticClass(product.narcotic_indicator)) return false;
    const catalog = source === 'catalog';
    const linkedColumn = catalog ? 'product_id' : 'custom_product_id';
    return !get(`SELECT 1 FROM narcotic_drugs WHERE ${linkedColumn}=?
      OR (mckesson_item_no IS NOT NULL AND mckesson_item_no=?)
      OR (din IS NOT NULL AND din<>'0' AND din=?)`,
      [(catalog ? product.product_id : product.custom_product_id) ?? null, product.mckesson_item_no ?? null,
        product.din ? _normDin(product.din) : null]);
  }

  /* A Drug Identification Number means Health Canada licensed this as a DRUG.
     THE ONE PLACE that decides it, because two callers now act on it and a
     second copy is how they would come to disagree (gotcha 12): the website
     shop has refused DIN products since 2.1.40, and the Google feed since
     2.1.69. An all-zero DIN is McKesson's way of writing "none". */
  function hasDin(product) {
    return !!String(product && product.din || '').replace(/^0+$/, '').trim();
  }

  function canSyncShopProduct(product, source) {
    // The catalog has no dependable Rx/OTC field for DIN-linked records.
    const rxLabel = /\b(?:rx|prescription)\b/i;
    return !!product && product.product_status !== 'D' &&
      !hasDin(product) &&
      ![product.family_group, product.category, product.description].some(value => rxLabel.test(value || '')) &&
      isHandheldRetail(product, source);
  }

  function setShopProduct(source, id, enabled) {
    if (!['catalog', 'custom'].includes(source)) return false;
    const table = source === 'catalog' ? 'products' : 'custom_products';
    const column = source === 'catalog' ? 'product_id' : 'custom_product_id';
    const product = get(`SELECT * FROM ${table} WHERE ${column}=?`, [id]);
    if (!product) return false;
    const allowed = enabled && canSyncShopProduct(product, source);
    run(`UPDATE ${table} SET sync_to_shop=? WHERE ${column}=?`, [allowed ? 1 : 0, id]);
    return !enabled || allowed;
  }

  function setGoogleProduct(source, id, enabled) {
    if (!['catalog', 'custom'].includes(source)) return false;
    const table = source === 'catalog' ? 'products' : 'custom_products';
    const column = source === 'catalog' ? 'product_id' : 'custom_product_id';
    const product = get(`SELECT * FROM ${table} WHERE ${column}=?`, [id]);
    if (!product || (enabled && !canSyncShopProduct(product, source))) return false;
    run(`UPDATE ${table} SET sync_to_google=? WHERE ${column}=?`, [enabled ? 1 : 0, id]);
    return true;
  }

  function getGoogleSelectedProducts() {
    return [...all('SELECT * FROM products WHERE sync_to_google=1')
      .filter(product => canSyncShopProduct(product, 'catalog')),
      ...all('SELECT * FROM custom_products WHERE sync_to_google=1')
        .filter(product => canSyncShopProduct(product, 'custom'))];
  }

  /* HOW MANY PRODUCTS THE GOOGLE FEED PUBLISHES HAVE A PHOTO THE WEBSITE HAS
     NEVER BEEN GIVEN, which is the likeliest reason Merchant Center answers
     "Broken image link" (2026-12-11, six products).

     The two opt-ins are independent and nothing joins them: `getShopProducts`
     reads `sync_to_shop=1` and is the only thing that ever uploads a photo,
     while the Google feed opts in by category plus `sync_to_google`. So a
     product ticked for Google and not for the shop has a picture in the POS,
     an address in the feed, and nothing at the far end.

     ONE query per table, never one per product (gotcha 21). Whether a product
     COULD be shop-synced at all is asked of `canSyncShopProduct` rather than
     re-written as SQL here — a DIN or Rx product can never be ticked, so
     counting it would be advice the owner cannot act on. */
  function googleFeedPhotosNotOnShop(categories) {
    const cats = [...new Set((categories || [])
      .map(c => String(c || '').trim()).filter(Boolean))];
    let count = 0;
    for (const [source, table] of [['catalog', 'products'], ['custom', 'custom_products']]) {
      const inCats = cats.length ? ` OR category IN (${cats.map(() => '?').join(',')})` : '';
      /* Discontinued rows never reach the feed, so they must not reach this
         count either — the catalogue browse excludes them the same way. */
      const live = table === 'products' ? ` AND COALESCE(product_status,'A') != 'D'` : '';
      const rows = all(
        `SELECT * FROM ${table}
          WHERE COALESCE(sync_to_shop,0)=0 AND (sync_to_google=1${inCats})${live}
            AND ${_hasPhotoSql(table)}`, cats);
      count += rows.filter(product => canSyncShopProduct(product, source)).length;
    }
    return count;
  }

  /* SHA-256 hex of the stored base64 JPEG, which is what the website
     compares against. Null when the product has no photo — the website
     reads that as "remove the POS photo", so it must mean "no photo"
     and never "could not work it out". */
  async function productPhotoHash(source, id) {
    const jpeg = getProductPhoto(source, id);
    if (jpeg === null) return null;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jpeg));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }

  /* Async because of the photo hash above. The website shop sync is the
     only caller, and it has to send the hash in the same item as the
     price and stock so the two can never describe different photos. */
  async function getShopProducts(url) {
    const active = new Map();
    for (const [source, table, column] of [['catalog', 'products', 'product_id'],
      ['custom', 'custom_products', 'custom_product_id']]) {
      for (const product of all(`SELECT * FROM ${table} WHERE sync_to_shop=1`)) {
        const id = product[column];
        if (!canSyncShopProduct(product, source)) {
          setShopProduct(source, id, false);
          continue;
        }
        const hasSale = product.sale_price > 0;
        active.set(`${source}:${id}`, { source, id, sync: true,
          // GTIN first: McKesson's upc_unit has no check digit (2.1.73).
          name: product.description, upc: product.gtin_unit || product.upc_unit || product.upc || null,
          sku: source === 'custom' ? product.sku || null : null,
          price_cents: Math.round(effectivePrice(product).regular * 100),
          sale_price_cents: hasSale ? Math.round(product.sale_price * 100) : null,
          sale_start: hasSale ? product.sale_start || null : null,
          sale_end: hasSale ? product.sale_end || null : null,
          qty_on_hand: product.qty_on_hand == null ? null : Math.trunc(product.qty_on_hand),
          gst: !!product.gst_applicable, category: product.category || null, brand: product.brand || null });
      }
    }
    for (const item of active.values()) {
      item.photo_hash = await productPhotoHash(item.source, item.id);
    }
    const hidden = all('SELECT source, product_id AS id FROM shop_listings WHERE shop_url=?', [url])
      .filter(item => !active.has(`${item.source}:${item.id}`))
      .map(item => ({ ...item, sync: false }));
    return [...active.values(), ...hidden];
  }

  function rememberShopListings(url, items, published) {
    for (const { source, id, sync } of items) {
      if (!published && sync) {
        run('INSERT OR IGNORE INTO shop_listings VALUES (?,?,?)', [url, source, id]);
      } else if (published && !sync) {
        run('DELETE FROM shop_listings WHERE shop_url=? AND source=? AND product_id=?', [url, source, id]);
      }
    }
  }

  function recordWebOrder(order, date) {
    if (get('SELECT 1 FROM web_orders WHERE order_id=?', [order.id])) return false;
    const dollars = cents => cents / 100;
    _db.run('BEGIN');
    try {
      const transaction_id = createTransaction({ patient_id: null, transaction_date: date, transaction_type: 'WEB',
        status: 'PAID', subtotal: dollars(order.subtotal_cents - order.discount_cents + order.shipping_cents),
        gst_amount: dollars(order.tax_cents), pst_amount: 0, total_amount: dollars(order.total_cents),
        amount_paid: dollars(order.total_cents), balance_owing: 0, staff_pin: null,
        notes: `Website order #${order.order_no} · ${order.fulfillment}` });
      const addLine = (description, quantity, unitCents, gst, upc, itemType = 'CUSTOM') => {
        addTransactionItem({ transaction_id, item_type: itemType, description, quantity, upc,
          unit_price: dollars(unitCents), line_total: dollars(unitCents * quantity), gst_applicable: gst });
      };
      for (const line of order.lines) {
        addLine(line.name, line.qty, line.unit_cents, line.gst, line.upc,
          line.pos_id != null && line.pos_source === 'catalog' ? 'OTC' : 'CUSTOM');
        if (line.pos_id != null) {
          _writeStock({ source: line.pos_source, product_id: line.pos_id, entry_type: 'sale',
            qty: line.qty, ref_type: 'txn', ref: transaction_id,
            staff_name: 'Website', note: `Website order #${order.order_no}` });
        }
      }
      if (order.shipping_cents) addLine('Shipping', 1, order.shipping_cents, true);
      if (order.discount_cents) addLine('Website discount', 1, -order.discount_cents, false);
      addPayment({ transaction_id, payment_date: date, method: 'ONLINE', amount: dollars(order.total_cents),
        clover_payment_id: order.clover_payment_id,
        card_details: order.last4 ? { last4: order.last4 } : null });
      run('INSERT INTO web_orders VALUES (?,?,?)', [order.id, order.order_no, localISOStr()]);
      _db.run('COMMIT');
      return true;
    } catch (error) {
      _db.run('ROLLBACK');
      throw error;
    }
  }

  function getHandheldProductPage(barcode) {
    const item = getHandheldProduct(barcode);
    if (!item) {
      const canonical = barcode.replace(/^0+/, '');
      const exists = get(`SELECT 1 FROM products WHERE LTRIM(upc_unit,'0')=? OR LTRIM(gtin_unit,'0')=?
        UNION ALL SELECT 1 FROM custom_products WHERE LTRIM(upc,'0')=? LIMIT 1`, Array(3).fill(canonical));
      return { availability: exists ? 'unavailable' : 'missing' };
    }
    const row = item.source === 'catalog' ? get('SELECT * FROM products WHERE product_id=?', [item.id])
      : get('SELECT * FROM custom_products WHERE custom_product_id=?', [item.id]);
    const fields = {
      description: row.description, price: effectivePrice(row).regular,
      unit_cost: row.unit_cost ?? null, qty_threshold: row.qty_threshold ?? null,
      gst_applicable: Boolean(row.gst_applicable), pst_applicable: Boolean(row.pst_applicable),
      sku: row.sku || '', category: row.category || '', brand: row.brand || '',
      location: row.location || '', notes: row.notes || '', tags: row.tags || '',
      sale_price: row.sale_price ?? null, sale_start: row.sale_start || '', sale_end: row.sale_end || '',
    };
    const photo = getProductPhoto(item.source, item.id);
    /* `stock` sits OUTSIDE `fields` deliberately: saveHandheldProductPage
       compares every key of `fields` against what the phone was shown, and a
       figure that moves on its own (a sale at the till) would make every save
       fail as a stale edit. */
    return { availability: 'available', ...item, fields, photo,
             stock: getHandheldStock(item.source, item.id) };
  }

  /* What the handheld's product screen shows under the price: the facts that
     only exist because there is a ledger (2.1.55). Deliberately NOT here:
     on order, nearest expiry — there is no purchase order or expiry record to
     read, and a figure invented for a screen is worse than a missing row. */
  function getHandheldStock(source, id) {
    const summary = getStockSummary(source, id, 30);
    return {
      ...summary,
      /* The handheld offers exactly the movement types the till does, taken
         from the ONE list in this file. A copy in the Android app is how the
         phone would come to offer a type the POS refuses. */
      adjustTypes: STOCK_ADJUST_TYPES.map(t => ({ value: t, label: stockLabel(t) })),
      movements: getStockHistory(source, id, { limit: 20 }).map(r => ({
        date: r.entry_date, type: r.entry_type, label: stockLabel(r.entry_type),
        qty: r.qty, balance: r.balance_after, reason: r.reason || '',
        staff: r.staff_name || '',
        counted: r.counted_qty ?? null, expected: r.expected_qty ?? null,
      })),
    };
  }

  /* The Activity tile: what has moved across the whole shop lately, newest
     first. It reads the ledger rather than counting anything itself, so the
     phone and the Reports tab can never tell different stories. */
  function getHandheldActivity(limit = 60) {
    const to = localISOStr().slice(0, 10);
    const d = new Date(Date.now() - 30 * 86400000);
    const p = n => String(n).padStart(2, '0');
    const from = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    return getStockMovements(from, to).slice(0, Math.max(1, limit)).map(r => ({
      date: r.entry_date, description: r.description || 'Unknown product',
      label: stockLabel(r.entry_type), type: r.entry_type, qty: r.qty,
      balance: r.balance_after, staff: r.staff_name || '', reason: r.reason || '',
      counted: r.counted_qty ?? null, expected: r.expected_qty ?? null,
    }));
  }

  /* Open requests, newest first, with what the Orders screen needs to show a
     line. A request whose product has since been deleted is left out rather
     than printed as a blank row on an order going to a wholesaler. */
  function getOrderRequests() {
    return all(`SELECT r.*,
        COALESCE(p.description, c.description) AS description,
        COALESCE(p.mckesson_item_no, c.sku)    AS item_no,
        COALESCE(p.upc_unit, p.gtin_unit, c.upc) AS upc
      FROM order_requests r
      LEFT JOIN products p
        ON r.source='catalog' AND p.product_id = r.product_id
      LEFT JOIN custom_products c
        ON r.source='custom'  AND c.custom_product_id = r.product_id
      WHERE r.ordered_at IS NULL
        AND COALESCE(p.description, c.description) IS NOT NULL
      ORDER BY r.added_at DESC, r.rowid DESC`);
  }

  function markOrderRequestsOrdered(source, id) {
    run(`UPDATE order_requests SET ordered_at=? WHERE ordered_at IS NULL AND source=? AND product_id=?`,
      [localISOStr(), source === 'custom' ? 'custom' : 'catalog', id]);
  }

  function removeOrderRequest(requestId) {
    run('DELETE FROM order_requests WHERE request_id=?', [requestId]);
  }

  /* Asked for from the handheld. Same idempotency as a receipt: the same
     request id with the same body is accepted and changes nothing. */
  function recordOrderRequest(body, staff) {
    const request = JSON.stringify([body.barcode, body.source, body.id, body.qty, body.note || '']);
    const existing = get('SELECT * FROM order_requests WHERE request_id=?', [body.requestId]);
    if (existing) {
      const same = JSON.stringify([body.barcode, existing.source, existing.product_id,
        existing.qty, existing.note || '']);
      return existing.added_by === staff.name && same === request ? 'ok' : 'conflict';
    }
    const product = getHandheldProduct(body.barcode);
    if (!product || product.id !== body.id || product.source !== body.source) return 'changed';
    run(`INSERT INTO order_requests(request_id,source,product_id,qty,note,added_by,added_at)
         VALUES(?,?,?,?,?,?,?)`,
      [body.requestId, product.source, product.id, body.qty,
       body.note || null, staff.name, localISOStr()]);
    logEvent(staff.name, 'HANDHELD_ORDER_REQUEST',
      `${product.description} (${body.barcode}): ${body.qty} requested`);
    return 'ok';
  }

  function getHandheldLowStock(limit = 200) {
    return getLowStockProducts().slice(0, Math.max(1, limit)).map(p => ({
      source: p.source, id: p.id, description: p.description,
      barcode: p.upc || '', onHand: p.qty_on_hand ?? null,
      threshold: p.qty_threshold ?? null, location: p.location || '',
    }));
  }

  /* An adjustment posted from the handheld. Unlike a count (which asserts what
     the shelf holds and so must be refused when the figure moved under it),
     this is RELATIVE — two units damaged are two units damaged whatever the
     till did meanwhile — so there is no expected-quantity check, only the
     request id that stops the same post being applied twice. */
  function recordHandheldAdjust(body, staff) {
    const request = JSON.stringify([body.barcode, body.source, body.id,
      body.entry_type, body.qty, body.reason || '']);
    const existing = get('SELECT * FROM handheld_adjustments WHERE request_id=?', [body.requestId]);
    if (existing) {
      return existing.staff_id === staff.staff_id && existing.request_body === request ? 'ok' : 'conflict';
    }
    const product = getHandheldProduct(body.barcode);
    if (!product || product.id !== body.id || product.source !== body.source) return 'changed';
    _db.run('BEGIN');
    try {
      _writeStock({ source: product.source, product_id: product.id,
        entry_type: body.entry_type, qty: body.qty, ref_type: 'handheld',
        ref: body.requestId, staff_name: staff.name,
        reason: body.reason || null, note: 'Posted on the handheld' });
      run('INSERT INTO handheld_adjustments VALUES (?,?,?)',
        [body.requestId, request, staff.staff_id]);
      logEvent(staff.name, 'HANDHELD_STOCK_ADJUST',
        `${product.description} (${body.barcode}): ${stockLabel(body.entry_type)} ${body.qty}` +
        (body.reason ? ` — ${body.reason}` : ''));
      _db.run('COMMIT');
      return 'ok';
    } catch (error) {
      _db.run('ROLLBACK');
      throw error;
    }
  }

  function saveHandheldProductPage(body, staff, fields) {
    const current = getHandheldProductPage(body.barcode);
    const creating = body.id === null;
    if (creating ? current.availability !== 'missing' :
      current.availability !== 'available' || current.id !== body.id || current.source !== body.source ||
      !Object.keys(current.fields).every(key => current.fields[key] === body.expected?.[key]) ||
      current.photo !== (body.expectedPhoto ?? null)) return null;
    _db.run('BEGIN');
    try {
      let { id, source } = current;
      if (creating) {
        id = saveCustomProduct({ ...fields, upc: body.barcode, created_by: staff.name });
        source = 'custom';
      } else if (source === 'custom') {
        const row = get('SELECT * FROM custom_products WHERE custom_product_id=?', [id]);
        updateCustomProduct(id, { ...row, ...fields });
      } else {
        const row = get('SELECT * FROM products WHERE product_id=?', [id]);
        updateCatalogProduct(id, { ...row, ...fields, price_override: fields.price === current.fields.price
          ? row.price_override : fields.price });
      }
      if (typeof body.photo === 'string') {
        run('INSERT OR REPLACE INTO product_photos VALUES (?,?,?)', [source, id, body.photo]);
      } else if (body.photo === null) {
        run('DELETE FROM product_photos WHERE source=? AND product_id=?', [source, id]);
      }
      logEvent(staff.name, creating ? 'HANDHELD_PRODUCT_ADD' : 'HANDHELD_PRODUCT_EDIT',
        `${fields.description} (${body.barcode})`);
      _db.run('COMMIT');
    } catch (error) {
      _db.run('ROLLBACK');
      throw error;
    }
    return getHandheldProductPage(body.barcode);
  }

  /* Which products have a photo at all, as ONE query. Google's local product
     data spec is blunt about it — "If you have no image of the item, you
     cannot submit the item" — so the product feed has to know, for every
     product it is about to write, whether a photo exists. Asking per product
     would be a query per row on a table the catalogue fills (gotcha 21). */
  function productPhotoKeys() {
    return new Set(all('SELECT source, product_id FROM product_photos')
      .map(row => `${row.source}:${row.product_id}`));
  }

  /* Every photo's hash, keyed 'source:id', in ONE pass. A website that stores
     a photo under a name containing its hash — which is how a static host
     makes a changed photo a new URL — cannot be addressed without it, so the
     Google product feed needs the hash as well as the fact a photo exists.
     Same digest as productPhotoHash: one rule, so a URL built here can never
     name a different photo from the one the shop was sent (gotcha 22a). */
  async function productPhotoHashes() {
    const out = new Map();
    for (const row of all('SELECT source, product_id FROM product_photos')) {
      const hash = await productPhotoHash(row.source, row.product_id);
      if (hash) out.set(`${row.source}:${row.product_id}`, hash);
    }
    return out;
  }

  function getProductPhoto(source, id) {
    return get('SELECT jpeg FROM product_photos WHERE source=? AND product_id=?', [source, id])?.jpeg ?? null;
  }

  function resolveHandheldBatch(lines) {
    const items = new Map();
    for (const line of lines) {
      const product = getHandheldProduct(line.barcode);
      const key = `${line.source}:${line.id}`;
      if (!product || product.id !== line.id || product.source !== line.source || items.has(key)) return null;
      items.set(key, { product, line });
    }
    return items;
  }

  function queueHandheldShelfTags(body, staff) {
    const request = JSON.stringify(body.lines.map(({ barcode, source, id, quantity }) =>
      ({ barcode, source, id, quantity })));
    const existing = get('SELECT * FROM handheld_shelf_tags WHERE request_id=?', [body.requestId]);
    if (existing) return existing.staff_id === staff.staff_id && existing.request_body === request ? 'ok' : 'conflict';
    if (!resolveHandheldBatch(body.lines)) return 'changed';
    run('INSERT INTO handheld_shelf_tags (request_id, request_body, staff_id) VALUES (?,?,?)',
      [body.requestId, request, staff.staff_id]);
    return 'ok';
  }

  function getHandheldShelfTags() {
    return all('SELECT request_id, request_body FROM handheld_shelf_tags WHERE cleared=0 ORDER BY rowid')
      .map(batch => {
        const saved = JSON.parse(batch.request_body);
        const products = saved.flatMap(line => {
          const product = getHandheldProduct(line.barcode);
          if (!product || product.id !== line.id || product.source !== line.source) return [];
          const row = line.source === 'catalog' ? get('SELECT * FROM products WHERE product_id=?', [line.id])
            : get('SELECT * FROM custom_products WHERE custom_product_id=?', [line.id]);
          return [{ ...row, copies: line.quantity }];
        });
        return { id: batch.request_id, products, unavailable: saved.length - products.length };
      });
  }

  function clearHandheldShelfTags(id) {
    run('UPDATE handheld_shelf_tags SET cleared=1 WHERE request_id=?', [id]);
  }

  function recordHandheldReceipt(body, staff) {
    const request = JSON.stringify(body.lines.map(line => [line.barcode, line.source, line.id, line.quantity]).sort());
    const existing = get('SELECT * FROM handheld_receipts WHERE request_id=?', [body.requestId]);
    if (existing) return existing.staff_id === staff.staff_id && existing.request_body === request ? 'ok' : 'conflict';

    const items = resolveHandheldBatch(body.lines);
    if (!items) return 'changed';

    _db.run('BEGIN');
    try {
      for (const { product, line } of items.values()) {
        _writeStock({ source: product.source, product_id: product.id, entry_type: 'receipt',
          qty: line.quantity, ref_type: 'handheld', ref: body.requestId,
          staff_name: staff.name, reason: 'Received on the handheld' });
        logEvent(staff.name, 'HANDHELD_RECEIVE',
          `${product.description} (${line.barcode}): +${line.quantity} · receipt ${body.requestId}`);
      }
      run('INSERT INTO handheld_receipts VALUES (?,?,?)', [body.requestId, request, staff.staff_id]);
      _db.run('COMMIT');
    } catch (error) {
      _db.run('ROLLBACK');
      throw error;
    }
    return 'ok';
  }

  function recordHandheldCount(body, staff) {
    const request = JSON.stringify([body.barcode, body.id, body.source, body.expected, body.quantity]);
    const existing = get('SELECT * FROM handheld_counts WHERE request_id=?', [body.requestId]);
    if (existing) return existing.staff_id === staff.staff_id && existing.request_body === request ? 'ok' : 'conflict';
    const product = getHandheldProduct(body.barcode);
    if (!product || product.id !== body.id || product.source !== body.source ||
        product.quantity !== body.expected) return 'conflict';

    _db.run('BEGIN');
    try {
      _writeStockCount({ source: product.source, product_id: product.id,
        counted_qty: body.quantity, ref_type: 'handheld', ref: body.requestId,
        staff_name: staff.name, reason: 'Shelf count on the handheld' });
      run('INSERT INTO handheld_counts VALUES (?,?,?)', [body.requestId, request, staff.staff_id]);
      logEvent(staff.name, 'HANDHELD_COUNT',
        `${product.description} (${body.barcode}): ${product.quantity ?? 'untracked'} → ${body.quantity}`);
      _db.run('COMMIT');
      return 'ok';
    } catch (error) {
      _db.run('ROLLBACK');
      throw error;
    }
  }

  function getLowStockProducts() {
    const catalog = all(`SELECT product_id as id,'catalog' as source, description, upc_unit as upc,
      -- regular_unit_price is McKesson's COST, not a retail price, so it is not
      -- part of the price chain (CLAUDE.md 1.4.10).
      COALESCE(price_override, suggested_retail) as price,
      qty_on_hand, qty_threshold, location
      FROM products WHERE qty_threshold IS NOT NULL AND qty_on_hand IS NOT NULL
        AND qty_on_hand <= qty_threshold ORDER BY description`);
    const custom = all(`SELECT custom_product_id as id,'custom' as source, description, upc,
      price, qty_on_hand, qty_threshold, location
      FROM custom_products WHERE qty_threshold IS NOT NULL AND qty_on_hand IS NOT NULL
        AND qty_on_hand <= qty_threshold ORDER BY description`);
    return [...catalog, ...custom];
  }

  /* ---- Reports ---- */
  function getSalesSummary(fromDate, toDate) {
    return get(`SELECT
      COUNT(*) as txn_count,
      COALESCE(SUM(CASE WHEN status!='REVERSED' THEN total_amount ELSE 0 END),0) as gross_sales,
      COALESCE(SUM(CASE WHEN status!='REVERSED' THEN gst_amount   ELSE 0 END),0) as total_gst,
      COALESCE(SUM(CASE WHEN status!='REVERSED' THEN pst_amount   ELSE 0 END),0) as total_pst,
      COALESCE(SUM(CASE WHEN status!='REVERSED' THEN subtotal     ELSE 0 END),0) as total_subtotal,
      COALESCE(SUM(CASE WHEN status='REVERSED'  THEN total_amount ELSE 0 END),0) as voided_amount,
      COUNT(CASE WHEN status='REVERSED' THEN 1 END) as voided_count
      FROM transactions WHERE date(transaction_date) BETWEEN date(?) AND date(?)`,
      [fromDate, toDate]);
  }

  // Inventory value on hand. No acquisition-cost column exists, so this is a
  // RETAIL valuation (qty × selling price). Labelled as such in the report.
  function getInventoryValuation() {
    const cat = get(`SELECT COUNT(*) AS c,
        COALESCE(SUM(COALESCE(price_override, regular_unit_price, suggested_retail, 0) * COALESCE(qty_on_hand,0)),0) AS v
        FROM products WHERE COALESCE(qty_on_hand,0) > 0`);
    const cus = get(`SELECT COUNT(*) AS c,
        COALESCE(SUM(COALESCE(price,0) * COALESCE(qty_on_hand,0)),0) AS v
        FROM custom_products WHERE COALESCE(qty_on_hand,0) > 0`);
    return { items: (cat?.c||0) + (cus?.c||0), retailValue: (cat?.v||0) + (cus?.v||0) };
  }

  // Total collected (POS payments + manual AR entries) within a date range.
  function getTotalCollectedInRange(fromDate, toDate) {
    const pos = get(`SELECT COALESCE(SUM(p.amount),0) AS t
        FROM payments p JOIN transactions tr ON p.transaction_id = tr.transaction_id
        WHERE tr.status != 'REVERSED' AND date(p.payment_date) BETWEEN date(?) AND date(?)`,
      [fromDate, toDate])?.t || 0;
    const man = get(`SELECT COALESCE(SUM(amount),0) AS t FROM ar_entries
        WHERE date(entry_date) BETWEEN date(?) AND date(?)`, [fromDate, toDate])?.t || 0;
    return { pos, manual: man, total: pos + man };
  }
  function getSalesByMethod(fromDate, toDate) {
    return all(`SELECT p.method, COALESCE(SUM(p.amount),0) as total, COUNT(*) as count
      FROM payments p JOIN transactions t ON p.transaction_id=t.transaction_id
      WHERE date(t.transaction_date) BETWEEN date(?) AND date(?) AND t.status!='REVERSED'
      GROUP BY p.method ORDER BY total DESC`, [fromDate, toDate]);
  }
  function getSoldProducts(fromDate, toDate) {
    return all(`SELECT ti.description, ti.din, ti.item_type, ti.upc,
      COALESCE(SUM(ti.quantity),0) as qty_sold,
      COALESCE(SUM(ti.line_total),0) as total_revenue
      FROM transaction_items ti JOIN transactions t ON ti.transaction_id=t.transaction_id
      WHERE date(t.transaction_date) BETWEEN date(?) AND date(?) AND t.status!='REVERSED'
      GROUP BY ti.description, ti.din ORDER BY qty_sold DESC`, [fromDate, toDate]);
  }
  function getTransactionsInRange(fromDate, toDate) {
    return all(`SELECT * FROM transactions WHERE date(transaction_date) BETWEEN date(?) AND date(?)
      ORDER BY transaction_date DESC`, [fromDate, toDate]);
  }

  /* Search all transactions that contain a specific Rx number */
  function searchTransactionsByRx(rxNumber) {
    return all(`
      SELECT t.*,
             ti.rx_number, ti.description AS rx_description, ti.branch_code,
             p.given_name, p.surname, p.phn
      FROM transactions t
      JOIN transaction_items ti ON ti.transaction_id = t.transaction_id
      LEFT JOIN patients p ON p.patient_id = t.patient_id
      WHERE ti.item_type = 'RX' AND ti.rx_number = ?
      ORDER BY t.transaction_date DESC
      LIMIT 50
    `, [String(rxNumber).replace(/^0+/, '') || String(rxNumber)]);
  }

  /* Link (or unlink) a patient to an existing transaction */
  function linkPatientToTransaction(txnId, patientId) {
    run(`UPDATE transactions SET patient_id = ? WHERE transaction_id = ?`,
        [patientId || null, txnId]);
  }

  /* ---- Accounts Receivable — local (POS) side ----
     Billed comes from WinRx; js/utils/ar.js does ALL the reconciliation. These only
     return raw POS facts: which Rx lines were sold, and how each sale was paid.
     (1.4.9 replaced getPatientARSummary / getPosPaidForPatient / getPosRxPaidAmount /
     getPosRxPaidByRx — they counted a copay "charged to AR" as collected, credited
     money by linked patient instead of Rx owner, and disagreed on refunds.) */

  // Every non-reversed sale in a date window with its payment mix, plus its Rx lines.
  // paid_ar = amount charged to the patient's account (method AR) — NOT money collected.
  function getArPosData(from, to) {
    const cond = ["t.status != 'REVERSED'"], params = [];
    if (from) { cond.push('date(t.transaction_date) >= date(?)'); params.push(from); }
    if (to)   { cond.push('date(t.transaction_date) <= date(?)'); params.push(to); }
    const where = cond.join(' AND ');
    const txns = all(`
      SELECT t.transaction_id, t.patient_id, t.transaction_date, t.transaction_type, t.total_amount, t.notes,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.transaction_id AND UPPER(p.method) != 'AR'), 0) AS paid_other,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.transaction_id AND UPPER(p.method)  = 'AR'), 0) AS paid_ar,
        COALESCE((SELECT SUM(ti.line_total) FROM transaction_items ti WHERE ti.transaction_id = t.transaction_id AND ti.item_type = 'RX'), 0) AS rx_total
      FROM transactions t WHERE ${where}`, params);
    const lines = all(`
      SELECT ti.transaction_id, ti.rx_number, ti.line_total
      FROM transaction_items ti JOIN transactions t ON t.transaction_id = ti.transaction_id
      WHERE ti.item_type = 'RX' AND ${where}`, params);
    return { txns, lines };
  }

  // Payment mix of one sale — a refund inherits the mix of the sale it refunds.
  function getTxnPaymentMix(txnId) {
    return get(`
      SELECT t.transaction_id, t.transaction_type, t.total_amount, t.notes,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.transaction_id AND UPPER(p.method) != 'AR'), 0) AS paid_other,
        COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id = t.transaction_id AND UPPER(p.method)  = 'AR'), 0) AS paid_ar
      FROM transactions t WHERE t.transaction_id = ?`, [txnId]);
  }

  function getPatientsForAR() {
    return all('SELECT patient_id, phn, given_name, surname, ar_account_no FROM patients');
  }
  function getArEntriesAll() {
    return all('SELECT * FROM ar_entries');
  }

  function addArEntry(e) {
    run(`INSERT INTO ar_entries(patient_id,entry_date,amount,entry_type,method,reference,rx_number,branch_code,reason,note,staff_name)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [e.patient_id, e.entry_date || localISOStr(), e.amount, e.entry_type || 'payment',
       e.method || null, e.reference || null, e.rx_number || null, e.branch_code || null,
       e.reason || null, e.note || null, e.staff_name || null]);
    return lastInsertId();
  }

  function getArEntries(patientId) {
    return all('SELECT * FROM ar_entries WHERE patient_id=? ORDER BY entry_date DESC, ar_id DESC', [patientId]);
  }
  function getArEntry(arId) {
    return get('SELECT * FROM ar_entries WHERE ar_id=?', [arId]);
  }
  function updateArEntry(arId, f) {
    const cols = [], vals = [];
    ['entry_date','amount','entry_type','method','reference','rx_number','reason','note'].forEach(k => {
      if (f[k] !== undefined) { cols.push(`${k}=?`); vals.push(f[k] === '' ? null : f[k]); }
    });
    if (!cols.length) return;
    vals.push(arId);
    run(`UPDATE ar_entries SET ${cols.join(',')} WHERE ar_id=?`, vals);
  }
  function deleteArEntry(arId) {
    run('DELETE FROM ar_entries WHERE ar_id=?', [arId]);
  }

  // Sum of manual entries that reduce what the patient owes (all types count;
  // reversals are stored as negative amounts so they net out).
  function getArManualPaid(patientId, asOf) {
    const dc = asOf ? ' AND date(entry_date) <= date(?)' : '';
    const params = asOf ? [patientId, asOf] : [patientId];
    return get(`SELECT COALESCE(SUM(amount),0) AS total FROM ar_entries WHERE patient_id=?${dc}`, params)?.total || 0;
  }

  // De-dup guard for external payments (online/e-transfer reference numbers).
  function getArEntryByReference(reference) {
    if (!reference) return null;
    return get('SELECT * FROM ar_entries WHERE reference=?', [reference]);
  }

  /* ---- AR account numbers (human-friendly per-patient ID) ---- */
  function setPatientArAccount(patientId, acct) {
    run('UPDATE patients SET ar_account_no=? WHERE patient_id=?', [acct || null, patientId]);
  }
  function getPatientByArAccount(acct) {
    if (!acct) return null;
    return get('SELECT * FROM patients WHERE ar_account_no=?', [String(acct).trim()]);
  }
  // Next sequential account number, format AR-0001.
  function getNextArAccountNo() {
    const rows = all("SELECT ar_account_no AS a FROM patients WHERE ar_account_no LIKE 'AR-%'");
    let max = 0;
    rows.forEach(r => { const n = parseInt(String(r.a).replace(/\D/g, '')); if (n > max) max = n; });
    return 'AR-' + String(max + 1).padStart(4, '0');
  }

  // Bad-debt write-offs in a date range — for the year-end accountant report.
  function getArWriteOffs(fromDate, toDate) {
    return all(`SELECT a.*, p.given_name, p.surname, p.phn
                FROM ar_entries a LEFT JOIN patients p ON p.patient_id = a.patient_id
                WHERE a.entry_type='write_off' AND date(a.entry_date) BETWEEN date(?) AND date(?)
                ORDER BY a.entry_date`, [fromDate, toDate]);
  }

  /* ---- Shifts ---- */
  /* Never stack two OPEN shifts — getActiveShift() only ever returns the
     newest, so an accidental second one would orphan the first forever
     (its End-of-Day sign-off could then never be filed). */
  function openShift(staffId, staffName, openingFloat) {
    const existing = getActiveShift();
    if (existing) return existing.shift_id;
    run(`INSERT INTO shifts(staff_id,staff_name,opened_at,opening_float,status)
         VALUES(?,?,?,?,'OPEN')`, [staffId||null, staffName||null, localISOStr(), openingFloat||0]);
    return lastInsertId();
  }
  /* Any shift left OPEN from a previous calendar day. */
  function getStaleShifts() {
    return all(`SELECT * FROM shifts WHERE status='OPEN' AND date(opened_at) < date(?)
      ORDER BY opened_at`, [localDateStr()]);
  }
  function closeShift(shiftId, countedCash, notes) {
    run(`UPDATE shifts SET closed_at=?,closing_counted=?,closing_notes=?,status='CLOSED'
         WHERE shift_id=?`, [localISOStr(), countedCash, notes||null, shiftId]);
  }
  function getActiveShift() {
    return get("SELECT * FROM shifts WHERE status='OPEN' ORDER BY opened_at DESC LIMIT 1");
  }
  function getShiftHistory(limit = 30) {
    return all('SELECT * FROM shifts ORDER BY opened_at DESC LIMIT ?', [limit]);
  }
  function recordCashMovement(shiftId, type, amount, reason, staffName) {
    run(`INSERT INTO cash_movements(shift_id,movement_date,movement_type,amount,reason,staff_name)
         VALUES(?,?,?,?,?,?)`, [shiftId, localISOStr(), type, amount, reason||null, staffName||null]);
    return lastInsertId();
  }
  function getCashMovements(shiftId) {
    return all('SELECT * FROM cash_movements WHERE shift_id=? ORDER BY movement_date', [shiftId]);
  }
  function getShiftSummary(shiftId) {
    const shift = get('SELECT * FROM shifts WHERE shift_id=?', [shiftId]);
    if (!shift) return null;
    const endTime = shift.closed_at || localISOStr();
    const txnSummary = get(`
      SELECT
        COUNT(*) as txn_count,
        COALESCE(SUM(CASE WHEN status!='REVERSED' THEN total_amount ELSE 0 END),0) as total_sales,
        COALESCE(SUM(CASE WHEN status='REVERSED'  THEN total_amount ELSE 0 END),0) as voided_amount,
        COUNT(CASE WHEN status='REVERSED' THEN 1 END) as voided_count
      FROM transactions
      WHERE transaction_date >= ? AND transaction_date <= ?`,
      [shift.opened_at, endTime]);
    const byMethod = all(`
      SELECT p.method, COALESCE(SUM(p.amount),0) as total, COUNT(*) as count
      FROM payments p JOIN transactions t ON p.transaction_id=t.transaction_id
      WHERE t.transaction_date >= ? AND t.transaction_date <= ? AND t.status!='REVERSED'
      GROUP BY p.method ORDER BY total DESC`,
      [shift.opened_at, endTime]);
    const movements  = getCashMovements(shiftId);
    const cashIn     = movements.filter(m => m.movement_type === 'CASH_IN').reduce((s,m) => s+m.amount, 0);
    const cashOut    = movements.filter(m => m.movement_type === 'CASH_OUT').reduce((s,m) => s+m.amount, 0);
    const cashSales  = byMethod.find(m => m.method === 'CASH')?.total || 0;
    const expectedCash = Math.round(((shift.opening_float||0) + cashSales + cashIn - cashOut) * 100) / 100;
    return { shift, txnSummary, byMethod, movements, cashIn, cashOut, cashSales, expectedCash };
  }

  /* ---- Audit log ---- */
  function logEvent(staffPin, eventType, description, transactionId) {
    run(`INSERT INTO audit_log(event_time,staff_pin,event_type,description,transaction_id)
         VALUES(?,?,?,?,?)`,
      [localISOStr(), staffPin||null, eventType, description, transactionId||null]);
  }

  return {
    init, run, all, get, lastInsertId, flush,
    getStaffByPin, getAllStaff, getStaff, createStaff, updateStaff, updateStaffPin, deactivateStaff, reactivateStaff, hasAnyStaff,
    upsertPatient, getPatient, getPatientByPhn, searchPatients,
    createTransaction, updateTransactionStatus, getTransaction,
    getTransactionsForPatient, getTransactionsForDate, reverseTransaction, saveRphSignoff,
    addBtcLog, getBtcLog, getBtcLogAll, addBtcReceived, createRefundTransaction,
    // Narcotic & controlled inventory (2.1.3)
    narcDrugs, narcDrug, saveNarcoticDrug, saveNarcoticDrugs, setNarcoticDrugActive,
    findNarcoticDrugByDin, findNarcoticDrugByProduct,
    addNarcoticEntry, addNarcoticEntries, narcEntryExists, narcExistingRefs,
    narcLedger, narcEntry, voidNarcoticEntry, narcBalanceRows, narcBalanceAsOf, narcCounts,
    narcLatestCounts, narcBalancesAsOf,
    narcCatalogueCandidates, narcResetBook,
    normDin: _normDin, NARC_IN, NARC_OUT,
    addShiftChecklist, getShiftChecklists, getShiftChecklistsAll, getShiftChecklist, setShiftChecklistPdf,
    addTransactionItem, getItemsForTransaction,
    addPayment, getPaymentsForTransaction,
    findProductByBarcode, findCustomProductByBarcode, saveCustomProduct,
    getAllCustomProducts, deleteCustomProduct, updateCustomProduct,
    effectivePrice, saleIsActive,
    queryCatalogProducts, queryCustomProducts, getProductFacets, splitTags, normTags: _normTags,
    getCategoryCounts, renameCategory,
    exportDb, updateCatalogProduct, getHandheldProduct, recordHandheldCount, getLowStockProducts, searchProducts,
    // Stock ledger (2.1.55)
    postStock, postStockCount, getStockHistory, getStockSummary, getStockMovements,
    stockLabel, STOCK_IN, STOCK_OUT, STOCK_SET, STOCK_TYPES, STOCK_ADJUST_TYPES, STOCK_LABELS,
    setGoogleProduct, getGoogleSelectedProducts, googleFeedPhotosNotOnShop, hasDin, canSyncShopProduct, setShopProduct, getShopProducts, productPhotoHash, productPhotoKeys, productPhotoHashes, rememberShopListings, recordWebOrder,
    getHandheldProductPage, getProductPhoto, saveHandheldProductPage, recordHandheldReceipt,
    getHandheldStock, getHandheldLowStock, getHandheldActivity, recordHandheldAdjust,
    getOrderRequests, recordOrderRequest, markOrderRequestsOrdered, removeOrderRequest,
    queueHandheldShelfTags, getHandheldShelfTags, clearHandheldShelfTags,
    upsertProducts, upsertProductsSelective, getProductCount, getLastSyncTime,
    getSalesSummary, getInventoryValuation, getTotalCollectedInRange, getSalesByMethod, getSoldProducts, getTransactionsInRange,
    searchTransactionsByRx, linkPatientToTransaction,
    getArPosData, getTxnPaymentMix, getPatientsForAR, getArEntriesAll, addArEntry, getArEntries,
    getArManualPaid, getArEntryByReference, getArEntry, updateArEntry, deleteArEntry, getArWriteOffs,
    setPatientArAccount, getPatientByArAccount, getNextArAccountNo,
    logEvent,
    openShift, closeShift, getActiveShift, getShiftHistory, getStaleShifts,
    recordCashMovement, getCashMovements, getShiftSummary,
  };
})();
