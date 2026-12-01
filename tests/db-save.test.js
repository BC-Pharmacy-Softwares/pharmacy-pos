/* The database saver, and the bulk register add.
   Run:  node tests/db-save.test.js        (needs lib/)

   THE BUG THIS PINS (2.1.25). Every _persist() exported the WHOLE SQLite
   database — synchronously, on the UI thread — and then fired an AES encrypt
   plus an IndexedDB write of that whole blob without awaiting it. _persist()
   ran once per run(), i.e. once per INSERT.

   So the register's "Add the ticked drugs", a plain loop over
   saveNarcoticDrug(), exported and re-encrypted the entire database once per
   drug and queued every copy behind the last. Adding a narcotic list hung the
   app for over half an hour and left it unable to take a scan or a keypress.
   Measured off this tree, at a realistic 13.5 MB database: 70 writes queued
   0.9 GB of IndexedDB writes and held ~1.8 GB of buffers; at 500 writes the
   process was killed by the OS.

   So the rules below, each with a test that fails if it is broken:

   • A burst of writes costs ONE save. Not one per write.
   • Two saves never overlap. The next cannot start until the last has finished
     writing — which means waiting for the IndexedDB transaction to COMPLETE,
     not just for put() to be queued. That unawaited put() is what let the
     copies pile up.
   • A write that lands during a save is not lost; it causes exactly one more.
   • flush() resolves once the data is really on disk, so a caller that must
     not lose a write can wait for it.
   • A FAILING write backs off and never retries in a tight loop. A spinning
     renderer is the fault this saver exists to stop, so it must not be the
     way it fails.
   • balances() asks a fixed number of queries, not one per registered drug.  */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const initSqlJs = require(path.join(ROOT, 'lib/sql-wasm.js'));
const Narcotics = require(path.join(ROOT, 'js/utils/narcotics.js'));

let passed = 0, failed = 0;
const check = (name, cond) => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}`); }
};
const eq = (name, actual, expected) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n         expected ${e}\n         actual   ${a}`); }
};
const section = t => console.log(`\n── ${t}`);
const tick = () => new Promise(r => setTimeout(r, 0));
/* "This code must not do X" has to be asked of the CODE. The comments here say
   things like "a loop of DB.saveNarcoticDrug() is what hung the app", and a raw
   search finds that and reports the bug it warns against — which is how two of
   2.1.23's assertions came to be wrong. Strip the comments first, and keep a
   positive assertion on the same stripped text so an over-eager stripper cannot
   quietly empty it and pass. */
const noComments = src => src
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/^[ \t]*\/\/.*$/gm, ' ');

(async () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');

  /* ── The saver, lifted out of db.js ────────────────────────────────────────
     Taken by text so these assertions run against the REAL saver and not a
     copy of it. The slice is asserted found FIRST: indexOf returns -1 for a
     moved anchor, and a slice built from -1 silently becomes most of the file
     and passes for the wrong reason — that has happened three times in this
     project (2.1.20, 2.1.21). */
  section('The saver was found in db.js');
  const from = src.indexOf('  async function _saveToIDB(data) {');
  const to   = src.indexOf('  /* ---- Schema ---- */');
  check('the save block was found', from > 0 && to > from);
  if (from < 0 || to <= from) { console.log('\ncannot continue'); process.exit(1); }
  const body = src.slice(from, to);
  check('and it is the save block, not half the file', body.length < 6000);

  /* A fake IndexedDB that records every write and, crucially, lets the test
     decide WHEN the transaction completes — that is how an overlap is caught. */
  function makeIDB() {
    const st = { writes: [], open: 0, pending: [], fail: false };
    st.idb = {
      transaction() {
        st.open++;
        const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
        const store = { put(v) { tx._value = v; } };
        tx.objectStore = () => store;
        // Finish on the next turn, or when the test says so.
        const finish = () => {
          st.open--;
          if (st.fail) { tx.error = new Error('QuotaExceededError'); tx.onerror && tx.onerror(); }
          else { st.writes.push(tx._value); tx.oncomplete && tx.oncomplete(); }
        };
        if (st.hold) st.pending.push(finish); else setTimeout(finish, 0);
        return tx;
      },
    };
    return st;
  }

  function makeSaver(idbState, opts = {}) {
    const stats = { exports: 0 };
    const fakeDb = { export: () => { stats.exports++; return new Uint8Array([1, 2, 3]); } };
    const Config = { isUnlocked: () => !!opts.encrypt,
                     encryptBytes: async (d) => ({ enc: d }) };
    const api = new Function(
      '_db', 'Config', '_openIDB', 'DB_IDB_STORE', 'DB_IDB_KEY', 'console',
      body + '; return { _persist, flush, _saveToIDB, SAVE_COALESCE_MS, SAVE_RETRY_MS, ' +
             'inFlight: () => _saveInFlight, dirty: () => _dirty };'
    )(fakeDb, Config, async () => idbState.idb, 'store', 'key',
      { error: () => {}, warn: () => {}, log: () => {} });
    return { api, stats };
  }

  /* ── One save for a whole burst ──────────────────────────────────────────── */
  section('A burst of writes costs ONE save (the hang)');
  {
    const idb = makeIDB();
    const { api, stats } = makeSaver(idb);
    for (let i = 0; i < 500; i++) api._persist();      // 500 inserts
    eq('nothing is exported while the burst is still arriving', stats.exports, 0);
    await api.flush();
    eq('500 writes exported the database once', stats.exports, 1);
    eq('and wrote to IndexedDB once', idb.writes.length, 1);
  }

  /* ── Never two at once ───────────────────────────────────────────────────── */
  section('Two saves never overlap, and a save waits for the transaction to COMPLETE');
  {
    const idb = makeIDB();
    idb.hold = true;                                   // transactions finish on command
    const { api, stats } = makeSaver(idb);
    api._persist();
    const done = api.flush();
    await tick();
    eq('one transaction is open', idb.open, 1);
    eq('one export so far', stats.exports, 1);
    api._persist(); api._persist();                    // writes during the save
    await tick(); await tick();
    eq('a second save did NOT start on top of it', idb.open, 1);
    eq('and nothing was exported again yet', stats.exports, 1);
    idb.pending.shift()();                             // first write completes
    await tick(); await tick();
    eq('the first write landed', idb.writes.length, 1);
    /* flush() has NOT resolved yet, and that is the contract: the writes that
       arrived mid-save are still dirty, so "on disk" is not true yet. It
       resolves once they are. */
    eq('one more save started for the writes made during the first', stats.exports, 2);
    eq('and it is the only one open', idb.open, 1);
    idb.hold = false;
    while (idb.pending.length) idb.pending.shift()();
    await done;
    eq('two writes in total, never concurrent', idb.writes.length, 2);
    eq('and no third export was needed', stats.exports, 2);
    eq('nothing left dirty', api.dirty(), false);
  }

  /* ── flush() ─────────────────────────────────────────────────────────────── */
  section('flush() waits for the data to be on disk');
  {
    const idb = makeIDB();
    const { api } = makeSaver(idb);
    api._persist();
    eq('not written yet', idb.writes.length, 0);
    eq('flush() says the data got there', await api.flush(), true);
    eq('written once flush resolves', idb.writes.length, 1);
    eq('and nothing is left dirty', api.dirty(), false);
    eq('flush with nothing to do resolves true', await api.flush(), true);
    eq('and wrote nothing more', idb.writes.length, 1);
  }
  {
    const idb = makeIDB();
    const { api } = makeSaver(idb, { encrypt: true });
    api._persist();
    await api.flush();
    check('the blob is encrypted when the config key is available',
      idb.writes.length === 1 && idb.writes[0] && idb.writes[0].enc);
  }

  /* ── A failing write must not spin ───────────────────────────────────────── */
  section('A failing write backs off instead of spinning (and flush still returns)');
  {
    const idb = makeIDB();
    idb.fail = true;
    const { api, stats } = makeSaver(idb);
    api._persist();
    let resolved = false, said = null;
    const done = api.flush().then(ok => { resolved = true; said = ok; },
                                 () => { resolved = true; said = 'REJECTED'; });
    await Promise.race([done, new Promise(r => setTimeout(r, 300))]);
    check('flush() resolved rather than hanging on a broken store', resolved);
    eq('and it reports FALSE rather than claiming the data is down', said, false);
    check('it never rejects — a throw on a money path would be worse than the fault',
      said !== 'REJECTED');
    const after = stats.exports;
    check('it tried once, it did not retry in a loop', after <= 2);
    eq('the write is still marked dirty, so it is not lost', api.dirty(), true);
    check('the retry is backed off, not immediate', api.SAVE_RETRY_MS >= 1000);
    const before = stats.exports;
    await new Promise(r => setTimeout(r, 200));
    eq('and nothing retried inside that window', stats.exports, before);
  }

  /* ── The source itself ───────────────────────────────────────────────────── */
  section('The saver is wired the only way that works');
  check('_persist() does not export — it only marks dirty',
    /function _persist\(\)\s*\{[^}]*_dirty = true;[^}]*\}/.test(body) &&
    !/function _persist\(\)\s*\{[^}]*_db\.export\(\)/.test(body));
  check('the IndexedDB transaction is awaited to completion',
    /tx\.oncomplete\s*=/.test(body) && /new Promise\(/.test(body));
  check('run() no longer carries its own export', !/function run\(/.test(body));
  {
    const runSrc = src.slice(src.indexOf('  function run(sql, params = []) {'),
                             src.indexOf('  function all(sql, params = []) {'));
    check('the run() slice was found', runSrc.length > 50 && runSrc.length < 1000);
    const runCode = noComments(runSrc);
    check('the stripper left the code behind', /_db\.run\(sql, params\)/.test(runCode));
    check('run() still calls _persist()', /_persist\(\);/.test(runCode));
    check('but run() never exports the database itself', !/export\(\)/.test(runCode));
    check('and it still captures the rowid', /last_insert_rowid/.test(runCode));
  }
  check('flush() is exported from DB', /init, run, all, get, lastInsertId, flush,/.test(src));
  check('the window going away asks for a save',
    /beforeunload/.test(src) && /pagehide/.test(src) && /visibilitychange/.test(src));

  /* ── The bulk register add, against a real database ──────────────────────── */
  section('Adding a whole narcotic list is ONE save');
  const SQL = await initSqlJs({ locateFile: f => path.join(ROOT, 'lib', f) });
  const db  = new SQL.Database();
  db.run(`CREATE TABLE narcotic_drugs (
    nd_id INTEGER PRIMARY KEY AUTOINCREMENT, din TEXT, drug_name TEXT NOT NULL,
    strength TEXT, form TEXT, pack_size REAL, unit_label TEXT,
    drug_class TEXT NOT NULL DEFAULT 'narcotic',
    product_id INTEGER, custom_product_id INTEGER, mckesson_item_no TEXT,
    count_every_days INTEGER, active INTEGER DEFAULT 1, source TEXT DEFAULT 'manual',
    notes TEXT, created_at DATETIME, updated_at DATETIME)`);
  db.run(`CREATE TABLE narcotic_ledger (
    entry_id INTEGER PRIMARY KEY AUTOINCREMENT, nd_id INTEGER NOT NULL,
    entry_date DATETIME NOT NULL, entry_type TEXT NOT NULL, qty REAL NOT NULL DEFAULT 0,
    source TEXT, source_ref TEXT, rx_number TEXT, patient_name TEXT, supplier TEXT,
    invoice_no TEXT, lot_number TEXT, expiry TEXT, counted_qty REAL, expected_qty REAL,
    count_id INTEGER, staff_name TEXT, rph_name TEXT, rph_license TEXT, reason TEXT,
    note TEXT, voided INTEGER DEFAULT 0, voided_at DATETIME, voided_by TEXT,
    voided_reason TEXT, created_at DATETIME)`);
  db.run(`CREATE TABLE products (
    product_id INTEGER PRIMARY KEY AUTOINCREMENT, mckesson_item_no TEXT UNIQUE,
    description TEXT NOT NULL, din TEXT, narcotic_indicator TEXT, schedule_flag TEXT,
    qty_on_hand REAL)`);
  db.run(`CREATE TABLE custom_products (
    custom_product_id INTEGER PRIMARY KEY AUTOINCREMENT, description TEXT NOT NULL,
    schedule_flag TEXT, qty_on_hand REAL)`);

  const nFrom = src.indexOf('  /* ---- Narcotic & controlled inventory (2.1.3)');
  const nTo   = src.indexOf('  /* ---- Partial Refund ---- */');
  check('the narcotic block was found in db.js', nFrom > 0 && nTo > nFrom);
  const nBody = src.slice(nFrom, nTo);

  const all = (sql, params = []) => {
    const stmt = db.prepare(sql); stmt.bind(params);
    const rows = []; while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free(); return rows;
  };
  const get = (sql, params = []) => all(sql, params)[0] || null;
  let lastRowid = 0, persists = 0, queries = 0;
  const countingAll = (sql, params) => { queries++; return all(sql, params); };
  const run = (sql, params = []) => {
    db.run(sql, params);
    lastRowid = db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] || 0;
    persists++;                        // run() persists, so count it as a save
  };
  const DB = new Function(
    '_db', 'all', 'get', 'run', 'lastInsertId', '_persist', 'localISOStr', '_inTransaction',
    nBody + `; return { narcDrugs, narcDrug, saveNarcoticDrug, saveNarcoticDrugs,
      setNarcoticDrugActive, findNarcoticDrugByDin, findNarcoticDrugByProduct,
      addNarcoticEntry, addNarcoticEntries, narcEntryExists, narcExistingRefs,
      narcLedger, narcEntry, voidNarcoticEntry, narcBalanceRows, narcBalanceAsOf,
      narcCounts, narcLatestCounts, narcBalancesAsOf, narcCatalogueCandidates,
      narcResetBook, normDin: _normDin, NARC_IN, NARC_OUT };`
  )(db, countingAll, get, run, () => lastRowid, () => { persists++; }, () => '2026-12-01T09:00:00',
    (fn) => { db.run('BEGIN'); try { const o = fn(); db.run('COMMIT'); return o; }
              catch (e) { try { db.run('ROLLBACK'); } catch (_) {} throw e; } });

  const list = [];
  for (let i = 0; i < 500; i++)
    list.push({ din: String(31000000 + i), drug_name: 'DRUG ' + i, drug_class: 'narcotic',
                source: 'mckesson' });
  persists = 0;
  const res = DB.saveNarcoticDrugs(list);
  eq('all 500 drugs went in', res.added, 500);
  eq('none failed', res.failed.length, 0);
  eq('and the database was saved exactly ONCE', persists, 1);
  eq('they are really in the register', DB.narcDrugs({ activeOnly: true }).length, 500);
  eq('the values were normalised the same way as a single save',
     (() => { const d = DB.findNarcoticDrugByDin('31000007');
              return [d.din, d.drug_class, d.active, d.source]; })(),
     ['31000007', 'narcotic', 1, 'mckesson']);
  eq('a bulk-added drug is byte-identical to the same drug saved singly',
     (() => {
       const one = DB.narcDrug(DB.saveNarcoticDrug(
         { din: '39999999', drug_name: 'Compare me', drug_class: 'narcotic', source: 'mckesson' }));
       const many = DB.narcDrug(DB.saveNarcoticDrugs(
         [{ din: '39999998', drug_name: 'Compare me', drug_class: 'narcotic', source: 'mckesson' }])
         && DB.findNarcoticDrugByDin('39999998').nd_id);
       const strip = r => { const o = { ...r }; delete o.nd_id; delete o.din;
                            delete o.created_at; delete o.updated_at; return o; };
       return JSON.stringify(strip(one)) === JSON.stringify(strip(many));
     })(), true);

  section('The bulk add reports what it could NOT add, rather than a bare count');
  {
    persists = 0;
    const r = DB.saveNarcoticDrugs([
      { drug_name: 'Good one', drug_class: 'narcotic' },
      { drug_name: '', drug_class: 'narcotic' },            // no name
      { drug_name: 'Another good one' },
    ]);
    eq('the good ones went in', r.added, 2);
    eq('the nameless one is reported, not swallowed', r.failed.length, 1);
    check('with a reason a human can act on', /name is required/i.test(r.failed[0].reason));
    eq('still one save', persists, 1);
  }
  {
    const r = DB.saveNarcoticDrugs([]);
    eq('an empty list adds nothing', r.added, 0);
    eq('and does not throw', r.failed.length, 0);
  }

  /* ── balances() is no longer a query per drug ────────────────────────────── */
  section('balances() asks a fixed number of queries, not one per drug');
  {
    // Put a count and a settling adjustment on one drug, so the latest-count
    // figures are really exercised rather than being all-null.
    const nd = DB.narcDrugs({ search: 'DRUG 1' })[0].nd_id;
    DB.addNarcoticEntry({ nd_id: nd, entry_type: 'receipt', qty: 100,
      entry_date: '2026-11-01', rph_name: 'RPh' });
    const cnt = DB.addNarcoticEntry({ nd_id: nd, entry_type: 'count', qty: 0,
      counted_qty: 96, expected_qty: 100, entry_date: '2026-11-20', rph_name: 'RPh' });

    let counts = 0, latest = 0;
    const spy = { ...DB,
      narcCounts: (a) => { counts++; return DB.narcCounts(a); },
      narcLatestCounts: () => { latest++; return DB.narcLatestCounts(); } };
    Narcotics._setDeps({ DB: spy, API: null, Config: { get: async () => null } });

    const registered = DB.narcDrugs({ activeOnly: true }).length;
    queries = 0;
    const b = Narcotics.balances({});
    eq('every registered drug is in the table', b.rows.length, registered);
    check('and that really is hundreds of drugs', registered > 500);
    eq('the newest count is read once for all of them', latest, 1);
    eq('narcCounts() is NOT called per drug any more', counts, 0);
    check('a fixed handful of queries, not one per drug', queries <= 5);

    const row = b.rows.find(r => r.nd_id === nd);
    eq('the drug with a count has its variance', row.last_variance, -4);
    check('and the variance is open until something settles it', row.open_variance === true);
    eq('its balance is the ledger sum, unchanged by the count', row.on_hand, 100);

    DB.addNarcoticEntry({ nd_id: nd, entry_type: 'count_adjust', qty: -4,
      count_id: cnt, entry_date: '2026-11-20', reason: 'counted short', rph_name: 'RPh' });
    const b2 = Narcotics.balances({});
    const row2 = b2.rows.find(r => r.nd_id === nd);
    check('once settled it is no longer open', row2.open_variance === false);
    eq('and the signed adjustment moved the book', row2.on_hand, 96);

    // asOf used to be a second query per drug.
    queries = 0;
    const b3 = Narcotics.balances({ asOf: '2026-11-19' });
    const row3 = b3.rows.find(r => r.nd_id === nd);
    eq('as-of balance is right', row3.on_hand, 100);
    check('and as-of is still a fixed handful of queries', queries <= 5);
  }

  section('The indexes those queries need exist');
  check('count_id is indexed', /idx_narc_led_countid ON narcotic_ledger\(count_id\)/.test(src));
  check('entry_type + nd_id is indexed',
    /idx_narc_led_type ON narcotic_ledger\(entry_type, nd_id\)/.test(src));

  /* ── The screen ──────────────────────────────────────────────────────────── */
  section('The register screen adds in bulk and does not draw an unbounded table');
  {
    const scr = fs.readFileSync(path.join(ROOT, 'js/screens/narcotics.js'), 'utf8');
    const sFrom = scr.indexOf("box.querySelector('#nr-sug-add')");
    const sTo   = scr.indexOf('  _drugModal(ndId) {');
    check('the add handler was found', sFrom > 0 && sTo > sFrom);
    const add = scr.slice(sFrom, sTo);
    const addCode = noComments(add);
    check('the stripper left the handler behind', /addEventListener/.test(addCode));
    check('it calls the bulk save', /DB\.saveNarcoticDrugs\(/.test(addCode));
    check('and never saves one drug at a time in a loop',
      !/DB\.saveNarcoticDrug\(/.test(addCode));
    check('it says what could not be added', /failed\.length/.test(addCode));
    check('it refuses to run with nothing ticked', /Tick the drugs to add first/.test(add));
    // The single-drug modal still uses the single save — that is correct.
    const modal = noComments(scr.slice(sTo, scr.indexOf('  /* ── Register page')));
    check('the one-drug modal still uses the single save',
      /DB\.saveNarcoticDrug\(/.test(modal));

    const dFrom = scr.indexOf('  _drawSuggestions(box, all, note) {');
    check('the suggestion panel was found', dFrom > 0);
    const draw = scr.slice(dFrom, sFrom);
    check('the drawn rows are capped', /const CAP\s*=\s*\d+/.test(draw) &&
      /all\.slice\(0, CAP\)/.test(draw));
    check('and the real total is shown, not just the page',
      /\$\{all\.length\} candidate/.test(draw));
    check('with how many are left to come', /remaining \$\{more\}/.test(draw));
  }

  /* ── The money paths wait for the record ─────────────────────────────────── */
  section('A completed sale and a refund wait for the record to be on disk');
  {
    const pos = fs.readFileSync(path.join(ROOT, 'js/screens/pos.js'), 'utf8');

    const saveFrom = pos.indexOf('  async _saveTransactionMulti(paymentLines, totals) {');
    const saveTo   = pos.indexOf("  /* _saveTransaction (one payment, one method) was removed in 2.1.4.");
    check('the sale path was found', saveFrom > 0 && saveTo > saveFrom);
    const sale = pos.slice(saveFrom, saveTo);
    const saleCode = noComments(sale);
    check('the stripper left the sale path behind', /DB\.createTransaction\(/.test(saleCode));
    check('the sale awaits the flush', /await DB\.flush\(\)/.test(saleCode));
    check('it waits AFTER the payments are written, not before',
      saleCode.indexOf('DB.addPayment(') < saleCode.indexOf('await DB.flush()'));
    check('and before the record is read back for the receipt',
      saleCode.indexOf('await DB.flush()') < saleCode.indexOf('DB.getTransaction(txnId)'));
    check('a refused write is reported to the till', /_setStatus\('error'/.test(saleCode));
    check('but the sale is still returned, not thrown away',
      /return \{ txnId, txn, items, payments, onDisk \}/.test(saleCode));
    check('the sale path never throws on a failed save', !/throw/.test(saleCode));

    const refFrom = pos.indexOf('        const refundTxnId = DB.createRefundTransaction(');
    const refTo   = pos.indexOf('        // ── Step 3: Print refund receipt');
    check('the refund path was found', refFrom > 0 && refTo > refFrom);
    const refund = noComments(pos.slice(refFrom, refTo));
    check('the refund waits for its record too', /await DB\.flush\(\)/.test(refund));
    check('after the narcotic entry, before the receipt',
      refund.indexOf('Narcotics.recordRefund') < refund.indexOf('await DB.flush()'));
    check('and it reports a refused write', /_setStatus\('error'/.test(refund));

    // The caller must be able to await it — an added await inside an async
    // function is only safe if every call site handles the promise.
    const calls = [...pos.matchAll(/_saveTransactionMulti\(/g)].length;
    check('every _saveTransactionMulti call site handles a promise',
      calls >= 3 &&
      /this\._saveTransactionMulti\(\[\{ method: 'NO_CHARGE', amount: 0 \}\], totals\)\.then\(/.test(pos) &&
      [...pos.matchAll(/await this\._saveTransactionMulti\(/g)].length === calls - 2);
  }

  section('flush() is documented as non-throwing, because its callers are money paths');
  check('db.js says so where flush is defined',
    /never rejects/i.test(src.slice(src.indexOf('  function flush()') - 1200,
                                    src.indexOf('  function flush()'))));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
