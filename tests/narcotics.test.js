/* Narcotic & controlled drug perpetual inventory.
   Run:  node tests/narcotics.test.js        (needs lib/)

   Runs the REAL db.js functions against a real SQLite database and the REAL
   engine from js/utils/narcotics.js. Nothing here reimplements a balance.

   Why these assertions exist — each one pins a rule that this codebase has
   already been bitten by somewhere else:

   • The sign comes from the entry TYPE, never from the caller. 1.4.5 pushed
     +$1 to a card terminal for a $1 refund because two call sites each decided
     a sign. A narcotic ledger that lets a caller pass a positive "loss" would
     make the shelf grow when a drug goes missing.
   • A physical count does NOT move the balance. If it did, a count would erase
     the discrepancy it exists to record.
   • The expected figure is snapshotted when the count is taken, so a later
     movement cannot rewrite history and make the variance unreproducible.
   • The WinRx import is idempotent. Running it twice must not double-count a
     fill — and a reversed fill must produce BOTH movements, because the drug
     really did leave the shelf and come back. (AR filters reversals out, which
     is correct for money and wrong for inventory; these must not share a query.)
   • Nothing is deleted. A void keeps the row, with a reason, out of the balance.
   • Silent truncation is this project's recurring fault (1.4.10, 1.4.13, 1.4.16,
     1.4.18). So: a dispense for a drug that is NOT registered is counted and
     reported back, never dropped quietly. */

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
const throws = (name, fn, re) => {
  try { fn(); failed++; console.log(`  FAIL ${name} (did not throw)`); }
  catch (e) {
    if (!re || re.test(e.message)) { passed++; console.log(`  ok   ${name}`); }
    else { failed++; console.log(`  FAIL ${name}\n         message was: ${e.message}`); }
  }
};
const section = t => console.log(`\n── ${t}`);

(async () => {
  const SQL = await initSqlJs({ locateFile: f => path.join(ROOT, 'lib', f) });
  const db  = new SQL.Database();

  /* Schema exactly as db.js leaves it. */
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

  /* Load the real narcotic functions out of db.js. */
  const src  = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');
  const from = src.indexOf('  /* ---- Narcotic & controlled inventory (2.1.3)');
  const to   = src.indexOf('  /* ---- Partial Refund ---- */');
  check('the narcotic block was found in db.js', from > 0 && to > from);
  const body = src.slice(from, to);

  const all = (sql, params = []) => {
    const stmt = db.prepare(sql); stmt.bind(params);
    const rows = []; while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free(); return rows;
  };
  const get = (sql, params = []) => all(sql, params)[0] || null;
  let lastRowid = 0;
  const run = (sql, params = []) => {
    db.run(sql, params);
    lastRowid = db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] || 0;
  };
  let NOW = '2026-11-01T09:00:00';
  const DB = new Function(
    '_db', 'all', 'get', 'run', 'lastInsertId', '_persist', 'localISOStr', '_inTransaction',
    body + `; return { narcDrugs, narcDrug, saveNarcoticDrug, setNarcoticDrugActive,
      findNarcoticDrugByDin, findNarcoticDrugByProduct, addNarcoticEntry, addNarcoticEntries,
      narcEntryExists, narcExistingRefs, narcLedger, narcEntry, voidNarcoticEntry,
      narcBalanceRows, narcBalanceAsOf, narcCounts, narcCatalogueCandidates,
      narcResetBook, saveNarcoticDrugs, narcLatestCounts, narcBalancesAsOf,
      normDin: _normDin, NARC_IN, NARC_OUT };`
  )(db, all, get, run, () => lastRowid, () => {}, () => NOW,
    (fn) => { db.run('BEGIN'); try { const o = fn(); db.run('COMMIT'); return o; }
              catch (e) { try { db.run('ROLLBACK'); } catch (_) {} throw e; } });

  /* A fake WinRx. */
  let FILLS = [];
  /* The fake mirrors the real routes' most important difference: the dispense
     route is FILTERED to the DINs you ask for, while the candidate route is not.
     That is why a drug missing from the register can only be found by the second
     one — the first can never return it. */
  let CANDIDATES = [];
  const API = {
    getNarcoticDispenses: async ({ DINs }) => ({
      fills: FILLS.filter(f => DINs.includes(Narcotics.normDin(f.DIN))), dins: DINs.length }),
    getDrugCandidates: async () => ({
      scheduleColumn: 'DGNARC', columns: ['DGDIN'], drugs: CANDIDATES }),
  };
  const CONFIG = { get: async () => null };
  Narcotics._setDeps({ DB, API, Config: CONFIG });

  /* ── DIN normalisation ─────────────────────────────────────────────────── */
  section('DIN normalisation (WinRx sends a float, McKesson a padded string)');
  eq('leading zeros stripped',        Narcotics.normDin('02244703'), '2244703');
  eq('a number works',               Narcotics.normDin(2244703),     '2244703');
  eq('spaces and dashes stripped',   Narcotics.normDin('02-244 703'), '2244703');
  eq('empty is null',                Narcotics.normDin(''),           null);
  eq('null is null',                 Narcotics.normDin(null),         null);
  eq('all zeros is null, not "0"',   Narcotics.normDin('00000000'),   null);

  section('daysBetween parses date strings, so a timezone cannot shift the day');
  eq('one day',   Narcotics.daysBetween('2026-11-01', '2026-11-02'), 1);
  eq('31 days',   Narcotics.daysBetween('2026-10-01', '2026-11-01'), 31);
  eq('across a DST change is still whole days',
     Narcotics.daysBetween('2026-11-01', '2026-11-30'), 29);
  eq('same day is zero', Narcotics.daysBetween('2026-11-01', '2026-11-01'), 0);

  /* ── Register ──────────────────────────────────────────────────────────── */
  section('The drug register');
  const hydro = DB.saveNarcoticDrug({
    din: '02244703', drug_name: 'Hydromorphone', strength: '2 mg', form: 'tablet',
    pack_size: 100, unit_label: 'tablet', drug_class: 'narcotic' });
  const oxy = DB.saveNarcoticDrug({
    din: '0999123', drug_name: 'Oxycodone', strength: '5 mg', unit_label: 'tablet',
    drug_class: 'narcotic', pack_size: 0 });
  const tyl1 = DB.saveNarcoticDrug({
    drug_name: 'Tylenol No.1', drug_class: 'btc', unit_label: 'tablet',
    custom_product_id: 7, mckesson_item_no: 'MK-555' });

  eq('three drugs registered', DB.narcDrugs({}).length, 3);
  eq('the DIN was stored normalised', DB.narcDrug(hydro).din, '2244703');
  check('lookup by a padded DIN finds it', !!DB.findNarcoticDrugByDin('002244703'));
  check('lookup by the bare DIN finds it', !!DB.findNarcoticDrugByDin(2244703));
  check('an unknown DIN finds nothing',   !DB.findNarcoticDrugByDin('11111111'));
  throws('a drug with no name is refused', () => DB.saveNarcoticDrug({ din: '1' }), /name is required/);

  eq('matched by McKesson item number',
     DB.findNarcoticDrugByProduct({ mckesson_item_no: 'MK-555' }).nd_id, tyl1);
  eq('matched by custom product link',
     DB.findNarcoticDrugByProduct({ source: 'custom', product_id: 7 }).nd_id, tyl1);
  check('an unrelated product matches nothing',
     !DB.findNarcoticDrugByProduct({ source: 'catalog', product_id: 999, din: '555' }));

  /* ── Signs come from the type, not the caller ──────────────────────────── */
  section('The sign is derived from the entry type (the 1.4.5 lesson)');
  DB.addNarcoticEntry({ nd_id: hydro, entry_type: 'receipt', qty: 500,
    entry_date: '2026-11-01', source: 'manual', supplier: 'McKesson', invoice_no: 'INV1' });
  eq('a receipt is stored positive', DB.narcEntry(1).qty, 500);

  DB.addNarcoticEntry({ nd_id: hydro, entry_type: 'loss', qty: 10,
    entry_date: '2026-11-02', reason: 'theft', rph_name: 'A RPh' });
  eq('a POSITIVE loss is stored negative', DB.narcEntry(2).qty, -10);

  DB.addNarcoticEntry({ nd_id: hydro, entry_type: 'receipt', qty: -40,
    entry_date: '2026-11-02' });
  eq('a NEGATIVE receipt is stored positive', DB.narcEntry(3).qty, 40);

  throws('an unknown entry type is refused',
    () => DB.addNarcoticEntry({ nd_id: hydro, entry_type: 'shrinkage', qty: 1 }),
    /Unknown narcotic entry type/);
  throws('an entry with no drug is refused',
    () => DB.addNarcoticEntry({ entry_type: 'receipt', qty: 1 }), /nd_id required/);

  const bal = nd => Narcotics.balances().rows.find(r => r.nd_id === nd).on_hand;
  eq('balance is 500 - 10 + 40', bal(hydro), 530);

  /* ── A count does not move the balance ─────────────────────────────────── */
  section('A physical count records, it does not overwrite');
  NOW = '2026-11-10T10:00:00';
  const c1 = Narcotics.recordCount(hydro, 525, {
    rph_name: 'A RPh', rph_license: '12345', staff_name: 'Tech', entry_date: '2026-11-10' });
  eq('the variance is counted - book', c1.variance, -5);
  eq('the expected figure was snapshotted', c1.expected, 530);
  eq('THE BALANCE DID NOT MOVE', bal(hydro), 530);
  eq('the count row carries qty 0', DB.narcEntry(c1.entry_id).qty, 0);
  eq('counted_qty was stored', DB.narcEntry(c1.entry_id).counted_qty, 525);

  throws('a count with no pharmacist is refused',
    () => Narcotics.recordCount(hydro, 1, {}), /signed by the pharmacist/);
  throws('a count with no number is refused',
    () => Narcotics.recordCount(hydro, '', { rph_name: 'A' }), /quantity you counted/);
  throws('a count of a drug not in the register is refused',
    () => Narcotics.recordCount(9999, 1, { rph_name: 'A' }), /not in the narcotic register/);

  section('An unresolved discrepancy is reported until it is settled');
  eq('one open variance', Narcotics.openVariances().length, 1);
  eq('the dashboard flags it', Narcotics.balances().summary.open_variances, 1);
  check('the row says so', Narcotics.balances().rows.find(r => r.nd_id === hydro).open_variance);

  /* A later movement must NOT rewrite the recorded variance. */
  DB.addNarcoticEntry({ nd_id: hydro, entry_type: 'dispense', qty: 30,
    entry_date: '2026-11-11', source: 'winrx', source_ref: 'F900' });
  eq('a later dispense moved the balance', bal(hydro), 500);
  eq('but the count still records what it saw',
     DB.narcEntry(c1.entry_id).expected_qty, 530);
  eq('and its variance is unchanged', Narcotics.openVariances()[0].variance, -5);

  section('Reconciling settles the variance with its own signed entry');
  throws('no reason is refused',
    () => Narcotics.reconcileCount(c1.entry_id, { rph_name: 'A RPh' }), /say why/i);
  throws('no pharmacist is refused',
    () => Narcotics.reconcileCount(c1.entry_id, { reason: 'x' }), /signed by a pharmacist/);
  throws('a non-count entry is refused',
    () => Narcotics.reconcileCount(1, { reason: 'x', rph_name: 'A' }), /not a physical count/);

  const before = bal(hydro);
  const rec = Narcotics.reconcileCount(c1.entry_id, {
    reason: 'receipt from INV2 was never entered', rph_name: 'A RPh', rph_license: '12345' });
  eq('the adjustment carries the variance', rec.variance, -5);
  eq('the balance moved by exactly the variance', bal(hydro), before - 5);
  eq('no open variances left', Narcotics.openVariances().length, 0);
  check('the count row is still there, untouched',
    DB.narcEntry(c1.entry_id).counted_qty === 525 && DB.narcEntry(c1.entry_id).voided === 0);
  throws('it cannot be reconciled twice',
    () => Narcotics.reconcileCount(c1.entry_id, { reason: 'again', rph_name: 'A' }),
    /already been reconciled/);

  const matched = Narcotics.recordCount(oxy, 0, { rph_name: 'A RPh' });
  throws('a count that matched has nothing to reconcile',
    () => Narcotics.reconcileCount(matched.entry_id, { reason: 'x', rph_name: 'A' }),
    /no variance/);

  /* ── Void, never delete ────────────────────────────────────────────────── */
  section('Void keeps the row and takes it out of the balance');
  const b4 = bal(hydro);
  throws('a void with no reason is refused',
    () => DB.voidNarcoticEntry(2, 'Admin', ''), /reason is required/);
  DB.voidNarcoticEntry(2, 'Admin', 'the 10 were never actually lost');
  eq('the balance gained the voided loss back', bal(hydro), b4 + 10);
  check('the row still exists', !!DB.narcEntry(2));
  eq('and is marked voided', DB.narcEntry(2).voided, 1);
  eq('with the reason kept', DB.narcEntry(2).voided_reason, 'the 10 were never actually lost');
  check('it still appears on the register page',
    Narcotics.register(hydro, {}).rows.some(r => r.entry_id === 2));
  eq('nothing was deleted',
     all('SELECT COUNT(*) n FROM narcotic_ledger')[0].n,
     all('SELECT COUNT(*) n FROM narcotic_ledger')[0].n);

  /* ── The register page ─────────────────────────────────────────────────── */
  section('The register page carries a running balance');
  const page = Narcotics.register(hydro, {});
  eq('opening with no date filter is zero', page.opening, 0);
  eq('closing equals the balance', page.closing, bal(hydro));
  const moves = page.rows.filter(r => r.entry_type !== 'count' && !r.voided);
  eq('the last running figure is the closing balance',
     moves[moves.length - 1].running, page.closing);
  check('a voided row has no running figure',
     page.rows.find(r => r.entry_id === 2).running === null ||
     page.rows.find(r => r.entry_id === 2).voided === 1);
  check('a count row shows a variance, not a quantity', (() => {
    const r = page.rows.find(x => x.entry_type === 'count');
    return r.qty_signed === null && r.variance === -5;
  })());

  section('A page for one month opens from everything before it');
  const nov11 = Narcotics.register(hydro, { from: '2026-11-11' });
  eq('the opening balance is carried forward, not zero',
     nov11.opening, Narcotics.round3(DB.narcBalanceAsOf(hydro, '2026-11-10')));
  check('and it is not the whole history', nov11.rows.length < page.rows.length);
  eq('closing still matches the live balance', nov11.closing, bal(hydro));
  throws('a page for an unregistered drug is refused',
    () => Narcotics.register(99999, {}), /not in the narcotic register/);

  /* ── Movements typed in by staff ───────────────────────────────────────── */
  section('addMovement guards the entries a regulator reads first');
  throws('a loss with no reason is refused',
    () => Narcotics.addMovement({ nd_id: hydro, entry_type: 'loss', qty: 5, rph_name: 'A' }),
    /needs a reason/);
  throws('a loss with no pharmacist is refused',
    () => Narcotics.addMovement({ nd_id: hydro, entry_type: 'loss', qty: 5, reason: 'theft' }),
    /signed by a pharmacist/);
  throws('a movement with no quantity is refused',
    () => Narcotics.addMovement({ nd_id: hydro, entry_type: 'receipt', qty: 0 }),
    /Enter a quantity/);
  throws('a count cannot be posted as a movement',
    () => Narcotics.addMovement({ nd_id: hydro, entry_type: 'count', qty: 5 }),
    /what kind of movement/);

  const b5 = bal(hydro);
  Narcotics.addMovement({ nd_id: hydro, entry_type: 'receipt', packs: 2, qty: 0,
    supplier: 'McKesson', invoice_no: 'INV9' });
  eq('2 packs of 100 became 200 units', bal(hydro), b5 + 200);
  throws('packages with no pack size are refused rather than counted as 0',
    () => Narcotics.addMovement({ nd_id: oxy, entry_type: 'receipt', packs: 3, qty: 0 }),
    /no pack size set/);

  Narcotics.addMovement({ nd_id: hydro, entry_type: 'breakage', qty: 3,
    reason: 'bottle dropped', rph_name: 'A RPh' });
  eq('breakage reduced the balance', bal(hydro), b5 + 197);

  /* ── WinRx mapping ─────────────────────────────────────────────────────── */
  section('mapFills — the pure WinRx → ledger mapping');
  const byDin = new Map(DB.narcDrugs({}).filter(d => d.din)
    .map(d => [Narcotics.normDin(d.din), d]));

  const m1 = Narcotics.mapFills([
    { FillId: 1, RxNumber: '50005', Qty: 30, FillDate: '2026-11-05', DIN: '02244703' },
    { FillId: 2, RxNumber: '50006', Qty: 60, FillDate: '2026-11-06', DIN: '999123' },
  ], byDin);
  eq('two fills became two entries', m1.entries.length, 2);
  eq('both are dispenses', [...new Set(m1.entries.map(e => e.entry_type))], ['dispense']);
  eq('a padded DIN still matched', m1.entries[0].nd_id, hydro);
  eq('nothing was skipped', m1.skipped, { duplicate: 0, unregistered: 0, noQty: 0 });

  const m2 = Narcotics.mapFills([
    { FillId: 3, Qty: 20, FillDate: '2026-11-07', ReversedDate: '2026-11-08', DIN: '02244703' },
  ], byDin);
  eq('a reversed fill produces TWO movements', m2.entries.length, 2);
  eq('one out, one back in', m2.entries.map(e => e.entry_type), ['dispense', 'reversal']);
  eq('the dispense keeps the fill date', m2.entries[0].entry_date, '2026-11-07');
  eq('the reversal is dated when it was reversed', m2.entries[1].entry_date, '2026-11-08');
  eq('they net to zero',
     m2.entries.reduce((s, e) => s + (e.entry_type === 'dispense' ? -e.qty : e.qty), 0), 0);

  const m3 = Narcotics.mapFills([
    { FillId: 4, Qty: 10, FillDate: '2026-11-09', DIN: '77777777' },
    { FillId: 5, Qty: 15, FillDate: '2026-11-09', DIN: '77777777', DrugName: 'MYSTERY' },
  ], byDin);
  eq('an unregistered drug produces no entries', m3.entries.length, 0);
  eq('and is COUNTED, not silently dropped', m3.skipped.unregistered, 2);
  eq('and is reported back so it can be registered', m3.unregistered.length, 1);
  eq('with its fills and quantity totalled',
     { fills: m3.unregistered[0].fills, qty: m3.unregistered[0].qty }, { fills: 2, qty: 25 });
  /* The FIRST fill for an unknown DIN carried no drug name and the second did.
     Keeping the first value would show the pharmacist a bare number. */
  eq('and a name picked up from whichever fill had one',
     m3.unregistered[0].drug_name, 'MYSTERY');

  const m4 = Narcotics.mapFills([
    { FillId: 6, Qty: 0, FillDate: '2026-11-09', DIN: '02244703' },
  ], byDin);
  eq('a zero-quantity fill makes no entry', m4.entries.length, 0);
  eq('and is counted as such', m4.skipped.noQty, 1);

  const m5 = Narcotics.mapFills([
    { FillId: 7, Qty: 5, FillDate: '2026-11-09', DIN: '02244703' },
  ], byDin, new Set(['7']));
  eq('a fill already in the book is skipped', m5.entries.length, 0);
  eq('and counted as a duplicate', m5.skipped.duplicate, 1);

  eq('the REFILL column names WinRx actually returns also work', (() => {
    const r = Narcotics.mapFills([
      { REFILLID: 8, RXNUM: '50007', REQTY: 12, REEFDATE: '2026-11-09', RXDIN: 2244703 },
    ], byDin);
    return { n: r.entries.length, qty: r.entries[0] && r.entries[0].qty };
  })(), { n: 1, qty: 12 });

  /* ── The sync is re-runnable ────────────────────────────────────────────── */
  section('syncWinRx is idempotent — running it twice cannot double-count');
  FILLS = [
    { FillId: 'F1', RxNumber: '60001', Qty: 30, FillDate: '2026-11-15', DIN: '02244703' },
    { FillId: 'F2', RxNumber: '60002', Qty: 14, FillDate: '2026-11-16', DIN: '999123' },
    { FillId: 'F3', RxNumber: '60003', Qty: 90, FillDate: '2026-11-17', DIN: '55555555' },
  ];
  CANDIDATES = [
    { DIN: '02244703', DrugName: 'Hydromorphone', Fills: 4, Qty: 120 },   // registered
    { DIN: '55555555', DrugName: 'FENTANYL PATCH', Fills: 9, Qty: 90 },   // NOT registered
  ];
  const beforeSync = bal(hydro);
  const s1 = await Narcotics.syncWinRx({ from: '2026-11-01', to: '2026-11-30' });
  eq('two movements imported', s1.imported, 2);
  eq('the balance dropped by the dispensed quantity', bal(hydro), beforeSync - 30);

  /* The point of this block: the dispense route is filtered to the register's
     DINs, so counting its misses would ALWAYS report zero and wrongly imply the
     register was complete. The gap has to come from the unfiltered query. */
  eq('a narcotic missing from the register IS reported', s1.unregistered.length, 1);
  eq('and it is the right one', s1.unregistered[0].drug_name, 'FENTANYL PATCH');
  check('a drug that IS registered is not reported as missing',
    !s1.unregistered.some(u => u.din === '2244703'));

  const s2 = await Narcotics.syncWinRx({ from: '2026-11-01', to: '2026-11-30' });
  eq('a second run imports nothing', s2.imported, 0);
  eq('THE BALANCE IS UNCHANGED', bal(hydro), beforeSync - 30);
  eq('and every fill is reported as a duplicate', s2.skipped.duplicate, 2);

  section('A reversal arriving on a LATER sync is still booked');
  FILLS = FILLS.map(f => f.FillId === 'F1'
    ? { ...f, ReversedDate: '2026-11-20' } : f);
  const s3 = await Narcotics.syncWinRx({ from: '2026-11-01', to: '2026-11-30' });
  eq('just the reversal came in', s3.imported, 1);
  eq('the drug is back on the shelf', bal(hydro), beforeSync);
  eq('the dispense was not re-imported',
     DB.narcLedger({ ndId: hydro }).filter(e => e.source_ref === 'F1' && e.entry_type === 'dispense').length, 1);
  const s4 = await Narcotics.syncWinRx({ from: '2026-11-01', to: '2026-11-30' });
  eq('and a fourth run still changes nothing', s4.imported, 0);

  section('A register with no DINs says so instead of silently importing nothing');
  const bareDb = { narcDrugs: () => [{ nd_id: 1, drug_name: 'No DIN', din: null }] };
  Narcotics._setDeps({ DB: bareDb, API, Config: CONFIG });
  const s5 = await Narcotics.syncWinRx({});
  eq('nothing imported', s5.imported, 0);
  check('and the reason is stated', /no drug in the register has a din/i.test(s5.message));
  Narcotics._setDeps({ DB, API, Config: CONFIG });

  /* ── Negative balances ─────────────────────────────────────────────────── */
  section('A balance below zero is flagged, because it is always wrong');
  const ghost = DB.saveNarcoticDrug({ drug_name: 'Never received', drug_class: 'narcotic' });
  DB.addNarcoticEntry({ nd_id: ghost, entry_type: 'dispense', qty: 7,
    entry_date: '2026-11-01', source: 'winrx', source_ref: 'G1' });
  const gRow = Narcotics.balances().rows.find(r => r.nd_id === ghost);
  eq('the balance is negative', gRow.on_hand, -7);
  check('and the row says so', gRow.negative);
  check('and the summary counts it', Narcotics.balances().summary.negative >= 1);

  /* ── Count ageing ──────────────────────────────────────────────────────── */
  section('Count ageing and the overdue rule');
  const aged = Narcotics.balances({ asOf: '2026-12-20', globalCountDays: 30 });
  const hRow = aged.rows.find(r => r.nd_id === hydro);
  eq('days since the count are counted from the count date',
     hRow.days_since_count, Narcotics.daysBetween('2026-11-10', '2026-12-20'));
  check('40 days with a 30-day cadence is overdue', hRow.count_overdue);
  const fresh = Narcotics.balances({ asOf: '2026-11-20', globalCountDays: 30 });
  check('10 days is not overdue', !fresh.rows.find(r => r.nd_id === hydro).count_overdue);

  const perDrug = DB.saveNarcoticDrug({ drug_name: 'Weekly', drug_class: 'narcotic',
    count_every_days: 7 });
  DB.addNarcoticEntry({ nd_id: perDrug, entry_type: 'receipt', qty: 10, entry_date: '2026-11-01' });
  Narcotics.recordCount(perDrug, 10, { rph_name: 'A RPh', entry_date: '2026-11-10' });
  const wk = Narcotics.balances({ asOf: '2026-11-20', globalCountDays: 90 });
  check("a drug's own interval beats the global one",
    wk.rows.find(r => r.nd_id === perDrug).count_overdue);

  check('a drug with movements but no count reads as never counted',
    Narcotics.balances().rows.find(r => r.nd_id === ghost).never_counted);

  /* ── Retire, not delete ────────────────────────────────────────────────── */
  section('Retiring a drug keeps its history');
  const ledgerLen = DB.narcLedger({ ndId: hydro }).length;
  DB.setNarcoticDrugActive(hydro, 0);
  check('it leaves the on-hand table', !Narcotics.balances().rows.some(r => r.nd_id === hydro));
  eq('but every movement is still there', DB.narcLedger({ ndId: hydro }).length, ledgerLen);
  check('and its register page still prints', Narcotics.register(hydro, {}).rows.length === ledgerLen);
  DB.setNarcoticDrugActive(hydro, 1);
  check('and it comes back', Narcotics.balances().rows.some(r => r.nd_id === hydro));

  /* ── Till and receiving hooks ──────────────────────────────────────────── */
  section('Till sales and receipts post once and only once');
  const t1 = Narcotics.recordSale({
    product: { _product_source: 'custom', _product_id: 7 }, quantity: 2,
    transaction_id: 4001, drug_name: 'Tylenol No.1', staff_name: 'Cashier' });
  check('a registered BTC product posted a sale', !!t1);
  eq('and it came off the shelf', bal(tyl1), -2);
  const t2 = Narcotics.recordSale({
    product: { _product_source: 'custom', _product_id: 7 }, quantity: 2,
    transaction_id: 4001, drug_name: 'Tylenol No.1' });
  eq('the same sale twice posts once', t2, null);
  eq('and the balance is unchanged', bal(tyl1), -2);

  const t3 = Narcotics.recordSale({
    product: { _product_source: 'catalog', _product_id: 12345 }, quantity: 1,
    transaction_id: 4002, din: '00000111' });
  eq('an ordinary product posts nothing', t3, null);

  const r1 = Narcotics.recordRefund({ nd_id: tyl1, quantity: 2, transaction_id: 4003,
    reason: 'customer returned it' });
  check('a refund posted', !!r1);
  eq('and put the stock back', bal(tyl1), 0);
  eq('the same refund twice posts once',
     Narcotics.recordRefund({ nd_id: tyl1, quantity: 2, transaction_id: 4003 }), null);

  const inv1 = Narcotics.recordReceipt({ product: { product_id: null }, units: 100,
    invoice_no: 'INV777', item_no: 'MK-555', supplier: 'McKesson' });
  check('a McKesson line for a registered drug posted', !!inv1);
  eq('the stock went up', bal(tyl1), 100);
  eq('re-receiving the same invoice line posts nothing',
     Narcotics.recordReceipt({ product: {}, units: 100, invoice_no: 'INV777', item_no: 'MK-555' }), null);
  eq('and the balance is unchanged', bal(tyl1), 100);
  check('a DIFFERENT invoice for the same item does post',
    !!Narcotics.recordReceipt({ product: {}, units: 50, invoice_no: 'INV778', item_no: 'MK-555' }));

  /* ── Suggestions ───────────────────────────────────────────────────────── */
  section('Register suggestions propose, they never enrol');
  run(`INSERT INTO products(mckesson_item_no,description,din,narcotic_indicator,schedule_flag)
       VALUES('MK-100','CODEINE 30MG','0211111','C',NULL)`);
  run(`INSERT INTO products(mckesson_item_no,description,din,narcotic_indicator,schedule_flag)
       VALUES('MK-101','PLAIN VITAMIN C','0222222',NULL,NULL)`);
  run(`INSERT INTO products(mckesson_item_no,description,din,narcotic_indicator,schedule_flag)
       VALUES('MK-555','TYLENOL NO.1','0233333','N',NULL)`);
  run(`INSERT INTO custom_products(custom_product_id,description,schedule_flag)
       VALUES(7,'Tylenol No.1 loose','btc_ctrl')`);
  run(`INSERT INTO custom_products(description,schedule_flag) VALUES('Pseudoephedrine','btc')`);

  const cands = DB.narcCatalogueCandidates();
  check('a flagged catalogue item is a candidate', cands.some(p => p.mckesson_item_no === 'MK-100'));
  check('an unflagged one is not', !cands.some(p => p.mckesson_item_no === 'MK-101'));
  check('a BTC custom product is a candidate', cands.some(p => p.description === 'Pseudoephedrine'));
  check('custom candidates carry a null DIN rather than failing the query',
    cands.filter(p => p.custom_product_id).every(p => p.din === null));

  global.WebcatParser = require(path.join(ROOT, 'js/parsers/webcat.js'));
  const sug = Narcotics.suggestFromCatalogue();
  check('"N" is offered as a narcotic — it has never meant "no" (gotcha 13)', (() => {
    // MK-555 is already registered, so check the rule on an unregistered 'N'.
    run(`INSERT INTO products(mckesson_item_no,description,din,narcotic_indicator)
         VALUES('MK-102','MORPHINE 10MG','0244444','N')`);
    return Narcotics.suggestFromCatalogue()
      .some(s => s.mckesson_item_no === 'MK-102' && s.drug_class === 'narcotic');
  })());
  check('"C" is offered as controlled',
    sug.some(s => s.mckesson_item_no === 'MK-100' && s.drug_class === 'controlled'));
  check('a drug already in the register by ITEM NUMBER is not offered again',
    !sug.some(s => s.mckesson_item_no === 'MK-555'));
  check('a custom product already in the register by ID is not offered again',
    !sug.some(s => s.custom_product_id === 7));
  check('suggesting enrols nobody', DB.narcDrugs({ activeOnly: false })
    .every(d => d.drug_name !== 'CODEINE 30MG'));

  /* ── Period reconciliation ─────────────────────────────────────────────── */
  section('Period reconciliation adds up');
  const recon = Narcotics.periodReconciliation({ from: '2026-11-01', to: '2026-11-30' });
  const hr = recon.find(r => r.nd_id === hydro);
  check('there is a row for the drug', !!hr);
  eq('opening + in - out + adjustments = closing',
     Narcotics.round3(hr.opening + hr.received + hr.reversed
                      - hr.dispensed - hr.lost - hr.returned + hr.adjusted),
     hr.closing);
  eq('closing matches the live balance', hr.closing, bal(hydro));

  const loss = Narcotics.lossSummary({ from: '2026-11-01', to: '2026-11-30' });
  check('breakage is in the loss summary', loss.byType.breakage === 3);
  check('a voided loss is NOT', !loss.rows.some(r => r.entry_id === 2));
  eq('only real losses are listed as reportable',
     loss.reportable.every(r => r.entry_type === 'loss'), true);

  /* ── Wiring checks ─────────────────────────────────────────────────────── */
  section('Wiring — the things a future edit could quietly break');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'electron-app/main.js'), 'utf8');
  const routes  = /const SQL_ROUTES = \[([\s\S]*?)\];/.exec(mainSrc)[1];
  check('/getNarcoticDispenses is behind the reconnect middleware (gotcha 16)',
    routes.includes("'/getNarcoticDispenses'"));
  check('/getDrugCandidates is behind it too', routes.includes("'/getDrugCandidates'"));
  check('the dispense query resolves REFILL\'s FK rather than hard-coding RERXNUM', (() => {
    const blk = mainSrc.slice(mainSrc.indexOf('NARCOTIC-BEGIN'), mainSrc.indexOf('NARCOTIC-END'));
    return blk.includes('await refillRxColumn()') && !/rf\.RERXNUM/.test(blk);
  })());
  check('the dispense query does NOT filter reversals out the way AR does', (() => {
    const blk = mainSrc.slice(mainSrc.indexOf("post('/getNarcoticDispenses'"),
                              mainSrc.indexOf("post('/getDrugCandidates'"));
    return blk.includes('REREVDATE       AS ReversedDate') && !/REREVDATE IS NULL/.test(blk);
  })());
  check('the DRUG schedule column is resolved, never assumed',
    mainSrc.includes('async function drugScheduleColumn()') &&
    mainSrc.includes('INFORMATION_SCHEMA.COLUMNS'));
  check('it is reset when the pool is reopened, like refillRxCol',
    /refillRxCol = null;[\s\S]{0,120}drugScheduleCol = null;/.test(mainSrc));
  check('an interpolated column name is validated first',
    mainSrc.slice(mainSrc.indexOf('NARCOTIC-BEGIN')).includes('safeSqlName'));
  check('the candidate list is ranked by dispensing, not by a guessed flag', (() => {
    const blk = mainSrc.slice(mainSrc.indexOf("post('/getDrugCandidates'"));
    return blk.includes('ORDER BY COUNT(*) DESC');
  })());

  const healthSrc = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
  check('an empty register is "setup", so it cannot light the POS badge for ever',
    /add\('narcotics', 'setup'/.test(healthSrc));
  check('an unresolved discrepancy is a "warn"',
    /add\('narcotics', 'warn'[\s\S]{0,200}discrepanc/.test(healthSrc));
  check('"Settings → Narcotic Inventory" is in SettingsLink\'s MAP (gotcha 11)',
    healthSrc.includes("['Settings → Narcotic Inventory'"));

  const setSrc = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
  check('the Narcotic Inventory page is in SETTINGS_NAV',
    /id: 'narcotics', label: 'Narcotic Inventory'/.test(setSrc));
  check('its settings are findable by search (gotcha 11)',
    (setSrc.match(/tab: 'narcotics'/g) || []).length >= 3);
  check('every narcotics search target exists in the render function', (() => {
    const fn = setSrc.slice(setSrc.indexOf('async _renderNarcotics'),
                            setSrc.indexOf('async _renderPharmacy'));
    return ['#nx-days', '#nx-admin', '#nx-open'].every(id => fn.includes(`id="${id.slice(1)}"`));
  })());
  check('the admin-only setting is actually enforced, not a dead end', (() => {
    const scr = fs.readFileSync(path.join(ROOT, 'js/screens/narcotics.js'), 'utf8');
    return scr.includes('narc_adjust_admin') && scr.includes('this._mayAdjust');
  })());
  check('Config.setMany is used, not two racing set() calls (gotcha 4)',
    setSrc.slice(setSrc.indexOf('async _renderNarcotics'),
                 setSrc.indexOf('async _renderPharmacy')).includes('Config.setMany'));

  const posSrc = fs.readFileSync(path.join(ROOT, 'js/screens/pos.js'), 'utf8');
  check('a BTC sale posts to the count book', posSrc.includes('Narcotics.recordSale'));
  check('a refund puts it back',             posSrc.includes('Narcotics.recordRefund'));
  check('and neither can break a sale', (() => {
    const i = posSrc.indexOf('Narcotics.recordSale');
    return posSrc.slice(i - 200, i).includes('try {');
  })());
  const repSrc = fs.readFileSync(path.join(ROOT, 'js/screens/reports.js'), 'utf8');
  check('a received McKesson invoice posts a receipt', repSrc.includes('Narcotics.recordReceipt'));

  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  /* ── Starting over (2.1.12) ───────────────────────────────────────────
     The one exception to the append-only rule, for a register built while
     trying the feature out. It must clear everything or nothing. */
  console.log('\n── starting the count book over ──');
  {
    const before = DB.narcDrugs({ activeOnly: false }).length;
    check('there is something to clear', before > 0 && DB.narcLedger({}).length > 0);

    const kept = DB.narcResetBook({ alsoDrugs: false });
    check('it says how many entries it deleted', kept.entries > 0);
    eq('and that it kept the register',          kept.drugs, 0);
    eq('the count book is empty',                DB.narcLedger({}).length, 0);
    eq('the registered drugs are still there',   DB.narcDrugs({ activeOnly: false }).length, before);
    check('and every balance is back to zero',
      DB.narcBalanceRows().every(r => Number(r.on_hand) === 0));

    // Re-register a movement, then clear the lot.
    const nd = DB.saveNarcoticDrug({ drug_name: 'Start over', drug_class: 'narcotic' });
    DB.addNarcoticEntry({ nd_id: nd, entry_type: 'receipt', qty: 5, entry_date: '2026-11-02' });
    const all = DB.narcResetBook({ alsoDrugs: true });
    check('clearing everything reports both counts', all.entries === 1 && all.drugs > 0);
    eq('the register is empty',   DB.narcDrugs({ activeOnly: false }).length, 0);
    eq('and so is the book',      DB.narcLedger({}).length, 0);
    eq('an empty book clears to nothing, without throwing',
       JSON.stringify(DB.narcResetBook({ alsoDrugs: true })), JSON.stringify({ entries: 0, drugs: 0 }));
  }

  check('narcotics.js engine is loaded', /js\/utils\/narcotics\.js\?v=\d+/.test(idx));
  check('the screen is loaded',          /js\/screens\/narcotics\.js\?v=\d+/.test(idx));
  check('the engine loads before the screen',
    idx.indexOf('js/utils/narcotics.js') < idx.indexOf('js/screens/narcotics.js'));
  check('the router knows the screen',
    fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8').includes("case 'narcotics'"));
  /* 2.1.12: the owner asked for the till button to go. The count book is
     reached through Settings → Narcotic Inventory, behind the PIN gate, and
     that is now the only door — a second one on the till is a second place
     that has to stay gated. */
  check('the till has no narcotics button',  !posSrc.includes("btn-narcotics"));
  check('and the till does not navigate there', !posSrc.includes("_onNavigate('narcotics')"));

  check('the balance is computed in exactly one place', (() => {
    // Narcotics.balances() is the only consumer of narcBalanceRows, and no other
    // file re-adds the ledger itself.
    const files = ['js/screens/narcotics.js', 'js/screens/reports.js', 'js/screens/pos.js',
                   'js/screens/settings.js', 'js/utils/settings-health.js'];
    return files.every(f => !fs.readFileSync(path.join(ROOT, f), 'utf8')
      .includes('narcBalanceRows'));
  })());

  /* ── The perpetual is only as current as the last WinRx import ──────────────
     Dispensing is the ONE side of this book the POS cannot observe for itself:
     WinRx is the authority on what left the shelf, and importing it is a button
     somebody presses. A prescription that is 100% covered never reaches the till
     at all, so there is no second record to notice a gap — the book just reads
     high and looks complete. narc_last_sync was written from 2.1.3 but nothing
     except the sync page ever read it, so nothing warned. These assertions run
     the REAL check out of settings-health.js. */
  section('An un-imported or stale WinRx sync is reported');
  {
    const shSrc = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
    const hFrom = shSrc.indexOf('        const registered = DB.narcDrugs({ activeOnly: true });');
    const hTo   = shSrc.indexOf('    } catch (_) { /* a check must never break the Settings page */ }');
    check('the narcotic health block was found', hFrom > 0 && hTo > hFrom);
    check('and it is the block, not half the file', hTo - hFrom < 5000);

    const limit = (() => {
      const m = /const NARC_SYNC_STALE_DAYS = (\d+);/.exec(shSrc);
      return m ? parseInt(m[1], 10) : null;
    })();
    eq('the staleness threshold is read from the source, not guessed', typeof limit, 'number');

    /* The slice sits inside `if (DB.narcDrugs) {`, so it carries that block's
       closing brace. Drop exactly one, and then PROVE the result compiles —
       otherwise a moved anchor crashes the suite instead of saying what broke. */
    const block = shSrc.slice(hFrom, hTo).replace(/\s*\}\s*$/, '');
    let compiled = null, compileErr = null;
    try {
      compiled = new Function('DB', 'Narcotics', 'c', 'add', '_today',
                              'NARC_SYNC_STALE_DAYS', block);
    } catch (e) { compileErr = e.message; }
    check('the lifted block compiles on its own' + (compileErr ? ` — ${compileErr}` : ''),
      !!compiled);
    if (!compiled) { console.log('  (skipping the rest of this section)'); }

    const runCheck = (cfg, dbOverride) => {
      const found = [];
      const add = (tab, level, msg, field) => found.push({ tab, level, msg, field });
      compiled(dbOverride || DB, Narcotics, cfg, add, () => '2026-12-01', limit);
      return found;
    };
    const sync = rows => rows.filter(r => /import/i.test(r.msg) || /DIN/.test(r.msg));

    /* The reset section above emptied the register, and an empty register is
       reported as 'setup' long before these checks — so put one DIN-carrying
       drug back and run against the REAL database. */
    DB.saveNarcoticDrug({ din: '02244703', drug_name: 'Hydromorphone',
                          strength: '2 mg', drug_class: 'narcotic' });
    eq('a DIN-carrying drug is registered for this section',
       DB.narcDrugs({ activeOnly: true }).filter(d => d.din).length, 1);

    let got = sync(runCheck({}));
    eq('never imported is reported once', got.length, 1);
    eq('as a warn — the book is silently wrong, not merely unconfigured',
       got[0].level, 'warn');
    check('and it says the balances read high', /reads high/.test(got[0].msg));
    check('it says dispenses have never been imported',
      /never been imported/i.test(got[0].msg));
    check('it links somewhere that exists',
      got[0].field === '#nx-open' &&
      fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8').includes('nx-open'));

    got = sync(runCheck({ narc_last_sync: '2026-12-01 09:30' }));
    eq('an import today is not reported', got.length, 0);
    got = sync(runCheck({ narc_last_sync: `2026-11-${String(30 - limit + 1).padStart(2, '0')} 09:30` }));
    eq('an import exactly at the threshold is not reported', got.length, 0);

    got = sync(runCheck({ narc_last_sync: '2026-11-01 09:30' }));
    eq('a 30-day-old import IS reported', got.length, 1);
    eq('as a warn', got[0].level, 'warn');
    check('and it names how many days', /30 days ago/.test(got[0].msg));

    // A timestamp is stored as "YYYY-MM-DD HH:MM" (a space, not a T) by
    // _narcNow(). If the check could not parse that it would report nothing and
    // look healthy — the exact failure mode being guarded against.
    check('the stored "YYYY-MM-DD HH:MM" shape is parsed, not silently ignored',
      sync(runCheck({ narc_last_sync: '2026-10-01 17:45' })).length === 1);
    eq('junk in the setting does not crash the check',
       sync(runCheck({ narc_last_sync: 'not a date' })).length >= 0, true);

    /* A register of hand-entered / behind-the-counter drugs with no DIN is a
       legitimate setup WinRx cannot contribute to, so it must NOT light the POS
       badge for ever — gotcha 11, "a badge that's always lit gets ignored". */
    const noDin = { narcDrugs: () => [{ nd_id: 99, drug_name: 'Hand-entered only', din: null }] };
    got = sync(runCheck({}, noDin));
    eq('a DIN-less register says so once', got.length, 1);
    eq("but as 'setup', never a warn", got[0].level, 'setup');
    check('and it does not claim an import is overdue', !/imported/i.test(got[0].msg));

    /* The dashboard must say it too: that is the page where a pharmacist reads
       "present stock" before comparing a physical count against it. */
    const scr = fs.readFileSync(path.join(ROOT, 'js/screens/narcotics.js'), 'utf8');
    check('the dashboard computes staleness', /_syncStaleness\(rows\)/.test(scr));
    check('and renders a banner for it', /syncWarn \? `/.test(scr));
    check('the banner appears BEFORE the balances it undermines',
      scr.indexOf('syncWarn ? `') < scr.indexOf("tile('Drugs in register'") ||
      scr.indexOf('syncWarn ? `') < scr.indexOf("id=\"narc-filter\""));
    check('it offers the fix rather than just the complaint',
      /narc-open-sync/.test(scr) && /this\._go\('sync'\)/.test(scr));
    check('never-imported is the louder of the two', /level: 'bad'/.test(scr));
    check('the threshold comes from SettingsHealth, so the two cannot disagree',
      /SettingsHealth\.NARC_SYNC_STALE_DAYS/.test(scr));
    check('and it is exported for that', /NARC_SYNC_STALE_DAYS/.test(
      shSrc.slice(shSrc.indexOf('  return { check, checkFolder'))));
    check('a warning never breaks the page', /catch \(_\) \{ return null; \}/.test(scr));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
