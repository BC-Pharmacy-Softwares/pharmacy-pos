/* tests/handheld-stock.test.js — the handheld's stock screens (2.1.56).
 *
 * The phone shows figures a pharmacist acts on, so the rules worth pinning
 * are about what it is allowed to show and post: no invented facts, no second
 * copy of the movement types, and an adjustment that cannot be applied twice.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');
const WebcatParser = require('../js/parsers/webcat.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('js/app.js');
const BRIDGE = read('electron-app/handheld.js');
const MAIN_ACTIVITY = read('android-handheld/app/src/main/java/ca/pharmacypos/handheld/MainActivity.java');
const PRODUCT_SCREEN = read('android-handheld/app/src/main/java/ca/pharmacypos/handheld/ProductScreen.java');
const STOCK_ADJUST = read('android-handheld/app/src/main/java/ca/pharmacypos/handheld/StockAdjust.java');

const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

const STAFF = { staff_id: 1, name: 'Pilot Admin' };

async function freshDb() {
  const DB = vm.runInNewContext(read('js/db.js') + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: file => path.join(ROOT, 'lib', file) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    WebcatParser,
    localISOStr: () => '2026-12-07T09:00:00',
  });
  await DB.init();
  DB.run(`INSERT INTO products
    (mckesson_item_no, description, upc_unit, product_status, qty_on_hand, qty_threshold,
     suggested_retail, regular_unit_price, unit_cost)
    VALUES ('901', 'Shelf item', '012345678905', 'A', 20, 5, 12, 4, 7)`);
  return DB;
}

test('the product page carries the stock facts the screen shows', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  assert.equal(page.availability, 'available');
  assert.ok(page.stock, 'the page carries a stock block');
  assert.equal(page.fields.stock, undefined,
    'and it is NOT inside fields — saveHandheldProductPage compares every key of fields, ' +
    'so a figure that moves on its own would make every save read as a stale edit');
  assert.equal(page.stock.onHand, 20);
  assert.equal(page.stock.soldUnits, 0);
  assert.equal(page.stock.lastReceived, null);
  assert.equal(page.stock.lastCounted, null);
  assert.deepEqual(Array.from(page.stock.movements), [], 'a fresh product has no history');

  /* The facts the mockup asked for that the POS cannot answer are absent,
     not guessed: there is no purchase order or expiry record behind them. */
  assert.equal(page.stock.onOrder, undefined);
  assert.equal(page.stock.nearestExpiry, undefined);
});

test('a save still works while the stock figure moves underneath it', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  DB.postStock({ source: page.source, product_id: page.id, entry_type: 'sale', qty: 4 });
  const saved = DB.saveHandheldProductPage(
    { barcode: '012345678905', source: page.source, id: page.id,
      expected: page.fields, expectedPhoto: null },
    STAFF, { ...page.fields, brand: 'PharmAid' });
  assert.ok(saved, 'the edit was accepted even though stock changed between read and save');
  assert.equal(saved.stock.onHand, 16, 'and the reply carries the new figure');
});

test('the movement types come from the POS, and only the ones a person may post', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  const sent = Array.from(page.stock.adjustTypes, t => t.value);
  assert.deepEqual(sent, Array.from(DB.STOCK_ADJUST_TYPES),
    'the phone is sent exactly the list db.js holds');
  for (const t of page.stock.adjustTypes) {
    assert.equal(t.label, DB.stockLabel(t.value));
  }
  assert.ok(!sent.includes('sale') && !sent.includes('receipt') && !sent.includes('count'),
    'sales, receipts and counts post themselves from the screen that performs them');
});

test('an adjustment posts one movement and cannot be applied twice', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  const request = { requestId: '11111111-2222-3333-4444-555555555555',
    barcode: '012345678905', source: page.source, id: page.id,
    entry_type: 'damage', qty: 2, reason: 'Crushed in transit' };

  assert.equal(DB.recordHandheldAdjust(request, STAFF), 'ok');
  const after = DB.getHandheldProductPage('012345678905');
  assert.equal(after.stock.onHand, 18, 'the type decided the sign — units entered positive went out');

  const rows = Array.from(DB.getStockHistory(page.source, page.id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].entry_type, 'damage');
  assert.equal(rows[0].qty, -2);
  assert.equal(rows[0].ref, request.requestId, 'the movement points back at the request');
  assert.equal(rows[0].staff_name, 'Pilot Admin');
  assert.equal(rows[0].reason, 'Crushed in transit');

  assert.equal(DB.recordHandheldAdjust(request, STAFF), 'ok', 'a repeat of the same request is accepted');
  assert.equal(DB.getHandheldProductPage('012345678905').stock.onHand, 18, 'and changes nothing');
  assert.equal(DB.getStockHistory(page.source, page.id).length, 1);
});

test('an adjustment is refused when it is not the one that was sent', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  const request = { requestId: '11111111-2222-3333-4444-555555555555',
    barcode: '012345678905', source: page.source, id: page.id,
    entry_type: 'damage', qty: 2, reason: '' };
  assert.equal(DB.recordHandheldAdjust(request, STAFF), 'ok');
  assert.equal(DB.recordHandheldAdjust({ ...request, qty: 9 }, STAFF), 'conflict',
    'the same id with a different body is a different adjustment');
  assert.equal(DB.recordHandheldAdjust({ ...request, requestId: '99999999-2222-3333-4444-555555555555' },
    { staff_id: 2, name: 'Someone else' }), 'ok');
  assert.equal(DB.recordHandheldAdjust(
    { ...request, requestId: '88888888-2222-3333-4444-555555555555', barcode: '099999999999' },
    STAFF), 'changed', 'an unknown barcode is reported, not posted somewhere');
});

test('an adjustment does not demand that the figure stayed still', async () => {
  /* A count asserts what the shelf holds and must be refused if stock moved
     under it. An adjustment is relative — two damaged are two damaged — so a
     sale landing in between must not throw the pharmacist back to the scanner. */
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  DB.postStock({ source: page.source, product_id: page.id, entry_type: 'sale', qty: 7 });
  assert.equal(DB.recordHandheldAdjust({ requestId: '22222222-2222-3333-4444-555555555555',
    barcode: '012345678905', source: page.source, id: page.id,
    entry_type: 'damage', qty: 1, reason: '' }, STAFF), 'ok');
  assert.equal(DB.getHandheldProductPage('012345678905').stock.onHand, 12);
});

test('last received and units sold reach the screen', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  DB.postStock([
    { source: page.source, product_id: page.id, entry_type: 'receipt', qty: 10,
      entry_date: '2026-12-02T08:00:00' },
    { source: page.source, product_id: page.id, entry_type: 'sale', qty: 3,
      entry_date: '2026-12-05T08:00:00' },
  ]);
  const stock = DB.getHandheldProductPage('012345678905').stock;
  assert.equal(stock.lastReceived, '2026-12-02T08:00:00');
  assert.equal(stock.soldUnits, 3);
  assert.equal(stock.onHand, 27);
  assert.equal(Array.from(stock.movements).length, 2);
  assert.equal(Array.from(stock.movements)[0].label, 'Sold', 'newest first, with the till’s own wording');
});

test('the low-stock list is what the POS already counts as low', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  assert.deepEqual(Array.from(DB.getHandheldLowStock()), [], 'nothing is low yet');
  DB.postStock({ source: page.source, product_id: page.id, entry_type: 'sale', qty: 16 });
  const rows = Array.from(DB.getHandheldLowStock());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].description, 'Shelf item');
  assert.equal(rows[0].barcode, '012345678905', 'the barcode travels so the row can be opened');
  assert.equal(rows[0].onHand, 4);
  assert.equal(rows[0].threshold, 5);
});

test('the router validates an adjustment and keeps no copy of the type list', () => {
  const code = stripComments(APP);
  const start = code.indexOf("if (action === 'stock-adjust')");
  assert.ok(start > 0, 'the router no longer handles stock-adjust');
  const block = code.slice(start, start + 1800);

  assert.ok(/DB\.STOCK_ADJUST_TYPES\.includes\(body\.entry_type\)/.test(block),
    'the allowed types are asked of db.js');
  assert.ok(!/'damage'|'expiry'|'theft'|'supplier_return'/.test(code),
    'and are not written out a second time in app.js');
  assert.ok(/entry_type === 'edit' && !reason/.test(block), 'a manual correction needs a reason');
  assert.ok(/Number\.isSafeInteger\(body\.qty\).*body\.qty < 1/s.test(block),
    'units are a positive whole number');
  assert.ok(/await DB\.flush\(\)/.test(block), 'the post is confirmed on disk before it is reported saved');
  assert.ok(block.indexOf('DB.recordHandheldAdjust') < block.indexOf('await DB.flush()'));

  const lowStart = code.indexOf("if (action === 'low-stock')");
  assert.ok(lowStart > 0 && lowStart < code.indexOf("!/^\\d{8,14}$/.test(body.barcode)"),
    'low-stock is answered before the barcode guard, since it has no barcode');
});

test('the bridge accepts the two new operations and nothing else new', () => {
  const routes = BRIDGE.match(/'\/[a-z-]+'/g).map(r => r.replace(/'/g, ''));
  for (const route of ['/stock-adjust', '/low-stock']) {
    assert.ok(routes.includes(route), `${route} is reachable`);
  }
  assert.ok(routes.includes('/count') && routes.includes('/product-save'),
    'the existing operations are untouched');
});

test('the handheld offers only jobs this POS can actually do', () => {
  /* The mockup asked for purchase orders, expiry checks, recalls and reports.
     None has a record behind it, so none is a tile — a button that exists to
     explain why it cannot work is worse than no button. */
  for (const absent of ['Purchase order', 'Expiry check', 'Recalls', 'Nearest expiry', 'On order']) {
    assert.ok(!MAIN_ACTIVITY.includes(absent) && !PRODUCT_SCREEN.includes(absent),
      `${absent} is not offered yet`);
  }
  for (const tile of ['Receive stock', 'Shelf tags', 'Low stock', 'Help & setup']) {
    assert.ok(MAIN_ACTIVITY.includes(`"${tile}"`), `${tile} is a tile`);
  }
  assert.ok(/retry = button\(panel, "Retry same count"/.test(MAIN_ACTIVITY),
    'a count awaiting confirmation is still retried with the same request id');
  assert.ok(/submitCount\(null\)/.test(MAIN_ACTIVITY), 'and the retry reuses the pending request');
});

test('the phone keeps no second copy of the movement types', () => {
  for (const [name, src] of [['StockAdjust.java', STOCK_ADJUST], ['ProductScreen.java', PRODUCT_SCREEN],
                             ['MainActivity.java', MAIN_ACTIVITY]]) {
    for (const type of ['"damage"', '"expiry"', '"theft"', '"supplier_return"', '"return_in"', '"found"']) {
      assert.ok(!src.includes(type), `${name} does not hard-code ${type}`);
    }
  }
  assert.ok(/adjustTypes/.test(STOCK_ADJUST), 'the list is read from the POS reply');
  assert.ok(/"edit"\.equals\(entryType\)/.test(STOCK_ADJUST),
    'the one type with a rule of its own is checked by name, which is the exception that proves it');
  assert.ok(/static boolean available\(JSONObject page\)/.test(STOCK_ADJUST) &&
    /StockAdjust\.available\(page\)/.test(PRODUCT_SCREEN),
    'an older POS that sends no list hides the button rather than failing on submit');
});

test('the product screen shows units as a positive count', () => {
  assert.ok(/positive/.test(STOCK_ADJUST), 'the form says so');
  assert.ok(!/setText\("-"/.test(STOCK_ADJUST) && !/"-" \+/.test(STOCK_ADJUST),
    'and never offers a negative figure to type');
  assert.ok(/Untracked/.test(PRODUCT_SCREEN),
    'an untracked product is named, not shown as a zero');
  assert.ok(/Cost not set/.test(PRODUCT_SCREEN),
    'a margin is left blank rather than computed against a cost nobody entered');
  assert.ok(/replace\('T', ' '\)/.test(PRODUCT_SCREEN) && !/SimpleDateFormat|new Date\(/.test(PRODUCT_SCREEN),
    'the POS’s local timestamp is shown as stored, never re-parsed into a timezone');
});
