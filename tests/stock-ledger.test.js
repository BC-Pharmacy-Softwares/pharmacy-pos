/* tests/stock-ledger.test.js — the front-shop stock ledger (2.1.55).
 *
 * Runs the real db.js against a real SQLite database. The point of the
 * ledger is that qty_on_hand always has a movement behind it, so most of
 * these assertions are about the ONE-writer rule rather than arithmetic:
 * two places that can change stock is how the old app came to disagree
 * with itself about a balance (gotchas 12 and 19).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');
const WebcatParser = require('../js/parsers/webcat.js');

const SRC = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
const POS = fs.readFileSync(path.join(__dirname, '../js/screens/pos.js'), 'utf8');
const REPORTS = fs.readFileSync(path.join(__dirname, '../js/screens/reports.js'), 'utf8');
const SETTINGS = fs.readFileSync(path.join(__dirname, '../js/screens/settings.js'), 'utf8');

/* Strip comments before scanning source. Twice now a test of mine has
   "passed" by matching the comment that says never to do the thing
   (2.1.23, 2.1.25), so every scan below also asserts something positive —
   otherwise an over-eager stripper would empty the text and prove nothing. */
const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

async function freshDb() {
  const DB = vm.runInNewContext(SRC + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: file => path.join(__dirname, '../lib', file) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    WebcatParser,
    localISOStr: () => '2026-12-06T10:00:00',
  });
  await DB.init();
  DB.run(`INSERT INTO products
    (mckesson_item_no, description, upc_unit, product_status, qty_on_hand, suggested_retail, regular_unit_price)
    VALUES ('777', 'Shelf item', '012345678905', 'A', 20, 12, 5)`);
  const id = DB.get("SELECT product_id AS id FROM products WHERE mckesson_item_no='777'").id;
  return { DB, id };
}

const onHand = (DB, id) =>
  DB.get('SELECT qty_on_hand AS q FROM products WHERE product_id=?', [id]).q;
const ledgerSum = (DB, id) =>
  DB.get("SELECT COALESCE(SUM(qty),0) AS q FROM stock_ledger WHERE source='catalog' AND product_id=?", [id]).q;
/* getStockHistory returns rows from db.js's own vm realm, so an array built
   with ITS Array.prototype fails a strict deepEqual on the prototype rather
   than the data (the 2.1.46 trap). Copy into this realm on the way out. */
const rows = (DB, id) => Array.from(DB.getStockHistory('catalog', id)).reverse();

test('the sign comes from the entry type, never from the caller', async () => {
  const { DB, id } = await freshDb();

  DB.postStock({ source: 'catalog', product_id: id, entry_type: 'sale', qty: 3 });
  assert.equal(onHand(DB, id), 17, 'a positive qty on an out-type still leaves the shelf');

  DB.postStock({ source: 'catalog', product_id: id, entry_type: 'sale', qty: -2 });
  assert.equal(onHand(DB, id), 15, 'a negative qty on an out-type is not re-inverted into stock in');

  DB.postStock({ source: 'catalog', product_id: id, entry_type: 'receipt', qty: -10 });
  assert.equal(onHand(DB, id), 25, 'a negative qty on an in-type still arrives');

  for (const type of DB.STOCK_OUT) {
    assert.ok(!DB.STOCK_IN.includes(type), `${type} cannot be both in and out`);
  }
  assert.ok(DB.STOCK_OUT.includes('damage') && DB.STOCK_OUT.includes('expiry') &&
            DB.STOCK_OUT.includes('theft') && DB.STOCK_OUT.includes('supplier_return'),
    'damage, expiry, loss and supplier returns all take stock off the shelf');
});

test('corrections keep the sign they were given', async () => {
  const { DB, id } = await freshDb();
  for (const type of DB.STOCK_SET) {
    const before = onHand(DB, id);
    DB.postStock({ source: 'catalog', product_id: id, entry_type: type, qty: -4 });
    assert.equal(onHand(DB, id), before - 4, `${type} is signed by its caller`);
    DB.postStock({ source: 'catalog', product_id: id, entry_type: type, qty: 4 });
    assert.equal(onHand(DB, id), before, `${type} goes both ways`);
  }
});

test('qty_on_hand is the ledger, and balance_after is recorded on the row', async () => {
  const { DB, id } = await freshDb();
  DB.postStock([
    { source: 'catalog', product_id: id, entry_type: 'sale', qty: 5 },
    { source: 'catalog', product_id: id, entry_type: 'receipt', qty: 12 },
    { source: 'catalog', product_id: id, entry_type: 'damage', qty: 1 },
  ]);
  assert.equal(onHand(DB, id), 26);

  /* The fresh database has no opening row (nothing was on the shelf before
     the table existed), so the sum is short by the seeded 20. What must
     hold is that every movement since agrees with the figure. */
  assert.equal(ledgerSum(DB, id), 6);
  const history = rows(DB, id);
  assert.deepEqual(Array.from(history, r => r.qty), [-5, 12, -1]);
  assert.deepEqual(Array.from(history, r => r.balance_after), [15, 27, 26]);
  assert.equal(history.at(-1).balance_after, onHand(DB, id),
    'the last row states the figure the rest of the POS reads');
});

test('a bad entry is refused rather than guessed at', async () => {
  const { DB, id } = await freshDb();
  assert.throws(() => DB.postStock({ source: 'catalog', product_id: id, entry_type: 'shrinkage', qty: 1 }),
    /Unknown stock entry type/);
  assert.throws(() => DB.postStock({ source: 'catalog', product_id: 9999, entry_type: 'sale', qty: 1 }),
    /no longer in the POS/);
  assert.throws(() => DB.postStock({ source: 'catalog', entry_type: 'sale', qty: 1 }),
    /needs a product/);
  assert.equal(onHand(DB, id), 20, 'nothing moved');
  assert.equal(DB.getStockHistory('catalog', id).length, 0, 'and nothing was written');
});

test('a batch is one transaction — a bad line takes the whole batch with it', async () => {
  const { DB, id } = await freshDb();
  assert.throws(() => DB.postStock([
    { source: 'catalog', product_id: id, entry_type: 'receipt', qty: 5 },
    { source: 'catalog', product_id: id, entry_type: 'nonsense', qty: 5 },
  ]));
  assert.equal(onHand(DB, id), 20, 'the good line rolled back with the bad one');
  assert.equal(DB.getStockHistory('catalog', id).length, 0);
});

test('a count records the variance as well as applying it', async () => {
  const { DB, id } = await freshDb();
  const out = DB.postStockCount({ source: 'catalog', product_id: id, counted_qty: 17,
    staff_name: 'Counter' });
  assert.equal(out.expected, 20);
  assert.equal(out.counted, 17);
  assert.equal(onHand(DB, id), 17, 'a front-shop count does move the number');

  const history = rows(DB, id);
  assert.equal(history.length, 2, 'the count and the correction that settles it');
  assert.equal(history[0].entry_type, 'count');
  assert.equal(history[0].qty, 0, 'the count row itself never moves stock');
  assert.equal(history[0].counted_qty, 17);
  assert.equal(history[0].expected_qty, 20, 'the book figure is snapshotted at the moment of counting');
  assert.equal(history[1].entry_type, 'count_adjust');
  assert.equal(history[1].qty, -3);

  /* The variance has to stay readable after later movements, or it stops
     being reproducible — the reason a count snapshots `expected` at all. */
  DB.postStock({ source: 'catalog', product_id: id, entry_type: 'receipt', qty: 40 });
  const settled = rows(DB, id)[0];
  assert.equal(settled.expected_qty - settled.counted_qty, 3);
});

test('a count that matches the book writes no correction', async () => {
  const { DB, id } = await freshDb();
  DB.postStockCount({ source: 'catalog', product_id: id, counted_qty: 20 });
  const history = rows(DB, id);
  assert.equal(history.length, 1);
  assert.equal(history[0].entry_type, 'count');
  assert.equal(onHand(DB, id), 20);
  assert.throws(() => DB.postStockCount({ source: 'catalog', product_id: id, counted_qty: 'lots' }),
    /counted quantity/);
});

test('a stock figure typed onto a product becomes a movement', async () => {
  const { DB } = await freshDb();
  const id = DB.saveCustomProduct({ description: 'New line', upc: '55555555', price: 4, qty_on_hand: 9 });
  assert.equal(DB.get('SELECT qty_on_hand AS q FROM custom_products WHERE custom_product_id=?', [id]).q, 9);
  const opening = DB.getStockHistory('custom', id);
  assert.equal(opening.length, 1);
  assert.equal(opening[0].entry_type, 'opening', 'a new product opens, it is not corrected');
  assert.equal(opening[0].qty, 9);
  assert.equal(opening[0].balance_after, 9);

  /* Saving the same barcode again with a different figure is a correction. */
  DB.saveCustomProduct({ description: 'New line', upc: '55555555', price: 4, qty_on_hand: 6 });
  const after = DB.getStockHistory('custom', id);
  assert.equal(after.length, 2);
  assert.equal(after[0].entry_type, 'edit');
  assert.equal(after[0].qty, -3);
  assert.equal(DB.get('SELECT qty_on_hand AS q FROM custom_products WHERE custom_product_id=?', [id]).q, 6);

  /* And an unchanged figure writes nothing, or every save of an unrelated
     field would file a zero-unit correction. */
  DB.saveCustomProduct({ description: 'New line', upc: '55555555', price: 5, qty_on_hand: 6 });
  assert.equal(DB.getStockHistory('custom', id).length, 2);
});

test('the product update functions cannot set stock at all', async () => {
  const { DB, id } = await freshDb();
  DB.updateCatalogProduct(id, { qty_on_hand: 500, qty_threshold: 4, location: 'Aisle 2' });
  assert.equal(onHand(DB, id), 20, 'the figure was ignored, not applied behind the ledger');
  assert.equal(DB.get('SELECT location AS l FROM products WHERE product_id=?', [id]).l, 'Aisle 2',
    'the rest of the update still saved');

  const customId = DB.saveCustomProduct({ description: 'Other', upc: '66666666', price: 2 });
  DB.updateCustomProduct(customId, { description: 'Other', price: 2, qty_on_hand: 77 });
  assert.equal(DB.get('SELECT qty_on_hand AS q FROM custom_products WHERE custom_product_id=?', [customId]).q, null);
});

test('summary answers "last received" and "sold recently" from the ledger', async () => {
  const { DB, id } = await freshDb();
  DB.postStock([
    { source: 'catalog', product_id: id, entry_type: 'sale', qty: 2, entry_date: '2026-12-01T09:00:00' },
    { source: 'catalog', product_id: id, entry_type: 'sale', qty: 3, entry_date: '2026-12-05T09:00:00' },
    { source: 'catalog', product_id: id, entry_type: 'sale', qty: 9, entry_date: '2026-01-02T09:00:00' },
    { source: 'catalog', product_id: id, entry_type: 'receipt', qty: 6, entry_date: '2026-12-02T09:00:00' },
    { source: 'catalog', product_id: id, entry_type: 'damage', qty: 4, entry_date: '2026-12-05T10:00:00' },
  ]);
  const s = DB.getStockSummary('catalog', id, 30);
  assert.equal(s.onHand, onHand(DB, id));
  assert.equal(s.lastReceived, '2026-12-02T09:00:00');
  assert.equal(s.soldUnits, 5, 'sales only, reported as a positive count, and the old one left out');
  assert.equal(s.lastCounted, null);
  DB.postStockCount({ source: 'catalog', product_id: id, counted_qty: 1 });
  assert.ok(DB.getStockSummary('catalog', id).lastCounted, 'a count is dated');
});

test('movements can be read back across products for a date range', async () => {
  const { DB, id } = await freshDb();
  DB.postStock({ source: 'catalog', product_id: id, entry_type: 'damage', qty: 1,
    entry_date: '2026-12-04T09:00:00', reason: 'Crushed' });
  DB.postStock({ source: 'catalog', product_id: id, entry_type: 'sale', qty: 1,
    entry_date: '2026-11-01T09:00:00' });
  const all = DB.getStockMovements('2026-12-01', '2026-12-31');
  assert.equal(all.length, 1);
  assert.equal(all[0].description, 'Shelf item', 'the product name travels with the movement');
  assert.equal(all[0].item_no, '777');
  assert.equal(DB.getStockMovements('2026-12-01', '2026-12-31', { type: 'sale' }).length, 0);
  assert.equal(DB.getStockMovements('2026-11-01', '2026-12-31').length, 2);
});

test('an upgrading install gets an opening balance for the stock already on the shelf', async () => {
  /* The real backfill, lifted out of db.js by text and run against a real
     database — the block only executes when the table is created, which a
     fresh test database never exercises. */
  const start = SRC.indexOf('if (!_hadStockLedger) {');
  assert.ok(start > 0, 'the backfill block moved — this test is pinned to it');
  const close = '\n    }';
  const end = SRC.indexOf(close + '\n', SRC.indexOf('catch (_)', start));
  assert.ok(end > start, 'could not find the end of the backfill block');
  const block = SRC.slice(start, end + close.length);
  assert.ok(/INSERT INTO stock_ledger/.test(block) && /'opening'/.test(block),
    'the lifted text is the backfill');

  const SQL = await initSqlJs({ locateFile: file => path.join(__dirname, '../lib', file) });
  const _db = new SQL.Database();
  _db.run(`CREATE TABLE products (product_id INTEGER PRIMARY KEY, qty_on_hand REAL)`);
  _db.run(`CREATE TABLE custom_products (custom_product_id INTEGER PRIMARY KEY, qty_on_hand REAL)`);
  _db.run(`CREATE TABLE stock_ledger (entry_id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT, product_id INTEGER, entry_date DATETIME, entry_type TEXT,
    qty REAL, balance_after REAL, reason TEXT)`);
  _db.run(`INSERT INTO products VALUES (1, 14), (2, NULL), (3, 0)`);
  _db.run(`INSERT INTO custom_products VALUES (1, 7)`);

  vm.runInNewContext(block, { _db, _hadStockLedger: false,
    localISOStr: () => '2026-12-06T10:00:00' });

  const got = _db.exec('SELECT source, product_id, entry_type, qty, balance_after FROM stock_ledger ORDER BY entry_id');
  assert.deepEqual(JSON.parse(JSON.stringify(got[0].values)), [
    ['catalog', 1, 'opening', 14, 14],
    ['custom', 1, 'opening', 7, 7],
  ], 'one row per tracked product; an untracked or empty product opens nothing');
});

test('nothing but the ledger writes qty_on_hand', async () => {
  const code = stripComments(SRC);
  assert.ok(code.includes('function _writeStock'), 'the stripper did not empty the file');

  const writes = code.match(/qty_on_hand\s*=\s*\?/g) || [];
  assert.equal(writes.length, 1, 'exactly one UPDATE sets qty_on_hand, and it is _writeStock');
  const writer = code.slice(code.indexOf('function _writeStock'), code.indexOf('function postStock'));
  assert.ok(/qty_on_hand=\?/.test(writer), 'that one write lives in _writeStock');

  assert.ok(!/qty_on_hand\s*=\s*COALESCE/.test(code), 'the old blind increment is gone');
  assert.ok(!/\badjustStock\b/.test(code), 'adjustStock is gone, not left as a second way in');
  assert.equal(typeof require('node:util'), 'object');

  for (const [name, text] of [['pos.js', POS], ['reports.js', REPORTS], ['settings.js', SETTINGS]]) {
    assert.ok(!/\bDB\.adjustStock\b/.test(stripComments(text)), `${name} no longer bypasses the ledger`);
  }
});

test('the sale posts once, and a stock failure cannot fail the sale', () => {
  const code = stripComments(POS);
  const start = code.indexOf('const stockMoves = []');
  assert.ok(start > 0, 'the sale no longer collects its stock movements');
  const block = code.slice(start, start + 1400);

  assert.equal((block.match(/DB\.postStock\(/g) || []).length, 1,
    'one post for the whole cart, not one per line');
  assert.ok(block.indexOf('for (const item of this._cart)') < block.indexOf('DB.postStock('),
    'the cart is walked first and posted after');
  assert.ok(/try\s*\{\s*DB\.postStock/.test(block), 'the post is wrapped — a sale is a money path');
  assert.ok(/STOCK_POST_FAILED/.test(block), 'and a failure is logged rather than swallowed');
  assert.ok(/ref_type:\s*'txn'/.test(block) && /ref:\s*txnId/.test(block),
    'the movement points back at the sale that caused it');
});

test('a received invoice posts once for the whole invoice', () => {
  const code = stripComments(REPORTS);
  const start = code.indexOf('self._showInvoiceReview(rows,');
  assert.ok(start > 0, 'the invoice review moved');
  const block = code.slice(start, start + 1600);
  assert.equal((block.match(/DB\.postStock\(/g) || []).length, 1);
  assert.ok(block.indexOf('DB.postStock(') < block.indexOf('applied.forEach'),
    'the whole invoice is posted before the per-line work, in one transaction');
  assert.ok(/entry_type:\s*'receipt'/.test(block) && /supplier:\s*'McKesson'/.test(block));
});

test('the product card offers adjustments and shows the history', () => {
  const code = stripComments(SETTINGS);
  assert.ok(/id="mp-stock-list"/.test(code), 'the card has somewhere to show movements');
  assert.ok(/DB\.getStockHistory\(photoSource, photoId/.test(code));
  assert.ok(/DB\.STOCK_ADJUST_TYPES\.map/.test(code), 'the reasons come from the one list in db.js');
  assert.ok(!/STOCK_ADJUST_TYPES\s*=/.test(code), 'and are not a second copy of it');
  assert.ok(/entry_type:\s*'edit'/.test(code), 'a typed figure posts a correction');
  assert.ok(/STOCK_ADJUST/.test(code), 'adjustments are audited');

  /* The form must not ask for a negative number: the type carries the sign. */
  assert.ok(/id="mp-adj-qty"[^>]*min="1"/.test(code.replace(/\s+/g, ' ')),
    'units are entered as a positive count');
});
