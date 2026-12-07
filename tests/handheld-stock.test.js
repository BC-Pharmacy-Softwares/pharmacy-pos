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
  /* Checked against the tile and field CALLS, not the raw file: both sources
     now carry comments and help text naming these very things to say why they
     are absent, and a bare substring search matches the explanation. That is
     the trap 2.1.23 and 2.1.25 both fell into. */
  const tiles = Array.from(MAIN_ACTIVITY.matchAll(/\btile\([a-z]+, "([^"]+)"/g), m => m[1]);
  assert.ok(tiles.length >= 9, 'the tile calls were found at all');
  for (const absent of ['Purchase orders', 'Expiry check', 'Recalls', 'Reports']) {
    assert.ok(!tiles.includes(absent), `${absent} is not a tile yet`);
  }
  const shown = Array.from(stripComments(PRODUCT_SCREEN).matchAll(/\bline\(body, "([^"]+)"/g), m => m[1])
    .concat(Array.from(stripComments(PRODUCT_SCREEN).matchAll(/\btile\([a-z]+, "([^"]+)"/g), m => m[1]));
  assert.ok(shown.includes('In stock') && shown.includes('Last received'),
    'the product screen fields were found at all');
  for (const absent of ['On order', 'Nearest expiry', 'Nearest recorded expiry']) {
    assert.ok(!shown.includes(absent), `${absent} is not shown — there is no record behind it`);
  }
  for (const tile of ['Receive stock', 'Add to order', 'Stock count', 'Adjustment', 'Price check',
                      'Print labels', 'Shelf location', 'Low stock', 'Returns', 'Activity']) {
    assert.ok(MAIN_ACTIVITY.includes(`"${tile}"`), `${tile} is a tile`);
  }
  assert.ok(MAIN_ACTIVITY.includes('"Help & setup"'), 'help is reachable from the home screen');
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


test('a tile that needs a product scans for one and lands on that job', () => {
  const src = MAIN_ACTIVITY;
  for (const [tile, job] of [['Stock count', 'count'], ['Adjustment', 'adjust'],
                             ['Price check', 'price'], ['Shelf location', 'location'],
                             ['Returns', 'returns'], ['Add to order', 'order']]) {
    assert.ok(src.includes(`"${tile}", () -> withProduct("${job}")`),
      `${tile} scans first and carries "${job}"`);
  }
  assert.ok(/if \("adjust"\.equals\(job\) \|\| "returns"\.equals\(job\)\) adjustStock\(\);/.test(src),
    'returns reuse the adjustment form rather than a second way to record the same movement');
  assert.ok(/else if \("location"\.equals\(job\)\) editProduct\(\);/.test(src));
  assert.ok(/if \(!"available"\.equals\(item\.optString\("availability"\)\)\) intent = null;/.test(src),
    'a scan that finds nothing drops the job rather than holding it for the next product');
  assert.ok(/intent = null;\n\s+\/\* Returns are an adjustment/.test(src) ||
            /String job = intent;\n\s+intent = null;/.test(src),
    'the job is consumed once, not left to fire again');
});

test('every job tile is enabled from one place', () => {
  assert.ok(/for \(Button job : tiles\) job\.setEnabled\(ready && pending == null\);/.test(MAIN_ACTIVITY),
    'tiles share one rule, so none can be left enabled when the till is away');
  assert.ok(/tiles\.add\(button\);/.test(MAIN_ACTIVITY), 'and every tile joins that list when it is made');
});

test('activity reads the ledger rather than counting anything itself', async () => {
  const DB = await freshDb();
  DB.run(`INSERT INTO custom_products (description, upc, price, qty_threshold)
          VALUES ('Second item', '87654321', 5, 2)`);
  const first = DB.getHandheldProductPage('012345678905');
  const second = DB.getHandheldProductPage('87654321');
  DB.postStock([
    { source: first.source, product_id: first.id, entry_type: 'sale', qty: 2 },
    { source: second.source, product_id: second.id, entry_type: 'receipt', qty: 6 },
  ]);
  const rows = Array.from(DB.getHandheldActivity());
  assert.equal(rows.length, 2, 'movements from every product, not one');
  assert.deepEqual(rows.map(r => r.description).sort(), ['Second item', 'Shelf item']);
  const sale = rows.find(r => r.type === 'sale');
  assert.equal(sale.label, 'Sold');
  assert.equal(sale.qty, -2);
  assert.ok(rows.every(r => r.date), 'each line is dated');

  const code = stripComments(read('js/db.js'));
  const body = code.slice(code.indexOf('function getHandheldActivity'),
                          code.indexOf('function getHandheldLowStock'));
  assert.ok(/getStockMovements\(/.test(body), 'it asks the ledger');
  assert.ok(!/toISOString/.test(body),
    'and builds its window from local parts — toISOString would file an evening run under tomorrow');
});

test('activity and low stock are answered without a barcode', () => {
  const code = stripComments(APP);
  const guard = code.indexOf("!/^\\d{8,14}$/.test(body.barcode)");
  for (const action of ['low-stock', 'activity']) {
    const at = code.indexOf(`if (action === '${action}')`);
    assert.ok(at > 0 && at < guard, `${action} is answered before the barcode guard`);
  }
  assert.ok(BRIDGE.includes("'/activity'"), 'the bridge lets it through');
});


const REPORTS = read('js/screens/reports.js');

test('a product asked for on the handheld reaches the order list', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  const request = { requestId: '33333333-2222-3333-4444-555555555555',
    barcode: '012345678905', source: page.source, id: page.id, qty: 12, note: 'Shelf empty' };

  assert.equal(DB.recordOrderRequest(request, STAFF), 'ok');
  const rows = Array.from(DB.getOrderRequests());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].description, 'Shelf item');
  assert.equal(rows[0].qty, 12);
  assert.equal(rows[0].note, 'Shelf empty');
  assert.equal(rows[0].added_by, 'Pilot Admin');
  assert.equal(rows[0].item_no, '901', 'the McKesson number travels, so the order can be uploaded');
  assert.equal(rows[0].upc, '012345678905');

  assert.equal(DB.recordOrderRequest(request, STAFF), 'ok', 'the same request again is accepted');
  assert.equal(DB.getOrderRequests().length, 1, 'and asks for nothing twice');
  assert.equal(DB.recordOrderRequest({ ...request, qty: 99 }, STAFF), 'conflict');
  assert.equal(DB.recordOrderRequest({ ...request,
    requestId: '44444444-2222-3333-4444-555555555555', barcode: '099999999999' }, STAFF), 'changed');
});

test('an order request leaves the list once it has been ordered', async () => {
  const DB = await freshDb();
  const page = DB.getHandheldProductPage('012345678905');
  DB.recordOrderRequest({ requestId: '55555555-2222-3333-4444-555555555555',
    barcode: '012345678905', source: page.source, id: page.id, qty: 4 }, STAFF);
  assert.equal(DB.getOrderRequests().length, 1);
  DB.markOrderRequestsOrdered(page.source, page.id);
  assert.equal(DB.getOrderRequests().length, 0, 'it is closed, not deleted');
  assert.equal(DB.get('SELECT COUNT(*) AS n FROM order_requests').n, 1,
    'the record of who asked for it survives');
});

test('a request for a product that has since gone is left out of the order', async () => {
  const DB = await freshDb();
  const custom = DB.saveCustomProduct({ description: 'Temp line', upc: '44444444', price: 3 });
  DB.recordOrderRequest({ requestId: '66666666-2222-3333-4444-555555555555',
    barcode: '44444444', source: 'custom', id: custom, qty: 2 }, STAFF);
  assert.equal(DB.getOrderRequests().length, 1);
  DB.run('DELETE FROM custom_products WHERE custom_product_id=?', [custom]);
  assert.equal(DB.getOrderRequests().length, 0,
    'a blank line must never be printed on an order going to a wholesaler');
});

test('the router validates an order request', () => {
  const code = stripComments(APP);
  const start = code.indexOf("if (action === 'add-to-order')");
  assert.ok(start > 0, 'the router no longer handles add-to-order');
  const block = code.slice(start, start + 1400);
  assert.ok(/Number\.isSafeInteger\(body\.qty\).*body\.qty < 1/s.test(block), 'a positive whole quantity');
  assert.ok(/await DB\.flush\(\)/.test(block), 'confirmed on disk before it is reported saved');
  assert.ok(/recordOrderRequest/.test(block));
  assert.ok(BRIDGE.includes("'/add-to-order'"), 'the bridge lets it through');
});

test('handheld lines sit at the top of Order Suggestions and are never hidden', () => {
  const code = stripComments(REPORTS);
  assert.ok(/const requested = DB\.getOrderRequests\(\)\.map/.test(code), 'the screen reads them');
  assert.ok(/const visible\s+= requested\.concat\(visibleComputed\);/.test(code),
    'they come first — somebody stood at the shelf and asked');
  assert.ok(/visibleComputed = hideOrd/.test(code) && !/hideOrd\s*\?\s*requested/.test(code),
    'the recently-ordered filter is applied to the computed rows only');
  assert.ok(/computed = allSuggested\.filter\(i => !i\.product_id \|\| !requestedIds\.has\(i\.product_id\)\)/.test(code),
    'a product asked for by hand replaces its computed suggestion rather than appearing twice');
  assert.ok(/if \(item\.requested\) \{\s*DB\.markOrderRequestsOrdered/.test(code),
    'Mark Ordered closes the request, or it returns to the top for ever');
  assert.ok(/i\.qty_sold \?\? '\u2014'/.test(code),
    'a requested line has no sales history, and says so rather than printing undefined');
  assert.ok(/i\.product_id \|\| i\.requested/.test(code),
    'a custom product asked for by hand can still be marked ordered');
});

test('the phone only ever asks the till, and only for operations it has', () => {
  /* Stated as an allow-list rather than by searching the Java for the word
     "wholesaler" — my first version of this did that and matched the help
     text explaining that the TILL does the uploading. */
  const asked = new Set(Array.from(
    [MAIN_ACTIVITY, PRODUCT_SCREEN, STOCK_ADJUST,
     read('android-handheld/app/src/main/java/ca/pharmacypos/handheld/ScanBatch.java'),
     read('android-handheld/app/src/main/java/ca/pharmacypos/handheld/ProductEditor.java')]
      .join('\n').matchAll(/request\("([a-z-]+)"/g), m => m[1]));
  assert.ok(asked.has('add-to-order'), 'the order request is one of them');
  const routes = new Set(BRIDGE.match(/'\/[a-z-]+'/g).map(r => r.replace(/['/]/g, '')));
  for (const op of asked) {
    assert.ok(routes.has(op), `the phone asks for "${op}", which the bridge must serve`);
  }
  /* The bridge is the only address in the app: no wholesaler endpoint, no
     cloud. Everything goes to the paired till, which does the uploading. */
  const urls = MAIN_ACTIVITY.match(/https?:\/\/[^"\s]+/g) || [];
  assert.deepEqual(urls, [], 'the handheld holds no outside address of its own');
  assert.ok(/@Override public void order\(\) \{ addToOrder\(\); \}/.test(MAIN_ACTIVITY),
    'and the product screen offers it too');
});
