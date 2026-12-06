/* The Google Merchant Center local inventory feed.
   Run:  node tests/google-feed.test.js

   What this guards, in order of how much it would cost to get wrong:
     1. Nothing is published that nobody ticked, and nothing behind the
        counter, narcotic or controlled is published at all.
     2. A feed price is DB.effectivePrice and never McKesson's cost — the
        1.4.10 / 1.4.17 mistake, this time on a public Google listing.
     3. An unknown is left out and counted, never sent as a fact. Google
        requires availability to match the shelf.
     4. The timestamp is local-with-offset, not UTC. Stamping an evening
        run with tomorrow's date is the 1.4.7 bug in a new place. */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const feedSrc  = read('js/utils/google-feed.js');
const dbSrc    = read('js/db.js');
const webcatSrc = read('js/parsers/webcat.js');
const setSrc   = read('js/screens/settings.js');
const healthSrc = read('js/utils/settings-health.js');
const schedSrc = read('js/utils/scheduler.js');
const indexSrc = read('index.html');

let passed = 0, failed = 0;
const check = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n         expected ${JSON.stringify(expected)}\n         actual   ${JSON.stringify(actual)}`); }
};
const ok = (name, cond) => check(name, !!cond, true);

/* These two files are heavily commented, and the comments name the very
   things the code must not do ("never regular_unit_price", "not
   toISOString"). Asserting against the raw text passes or fails on the
   prose, so strip comments before checking what the CODE does. Block
   comments go first, so a URL inside one is never read as a line comment. */
function codeOnly(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
}
const feedCode = codeOnly(feedSrc);

/* A slice that is not found gives indexOf -1 and silently becomes the whole
   file, which is how three tests in this project passed against the wrong
   text (2.1.20, 2.1.21). Every slice is asserted before it is used. */
function slice(src, from, to, label) {
  const i = src.indexOf(from), j = src.indexOf(to);
  if (i < 0 || j < 0 || j <= i) { throw new Error(`slice not found: ${label}`); }
  return src.slice(i, j);
}

/* The REAL price rule, so this test proves the feed uses it — not a copy. */
const DBPrice = new Function('localDateStr',
  slice(dbSrc, '  function saleIsActive', '  function updateCustomProduct', 'effectivePrice') +
  '; return { effectivePrice, saleIsActive };')(d => d.toISOString().slice(0, 10));

/* The REAL narcotic rule (gotcha 13: 'N' has never meant "no"). */
const WebcatParser = new Function(
  slice(webcatSrc, '  function narcoticClass', '  function _upc', 'isNarcotic') +
  '; return { narcoticClass, isNarcotic };')();

/* The feed's pure core, with the two real rules injected. */
let FAKE_DB = {};
const DB = {
  effectivePrice: DBPrice.effectivePrice,
  queryCatalogProducts: o => (FAKE_DB.queryCatalogProducts || (() => ({ rows: [], pages: 1 })))(o),
  queryCustomProducts:  o => (FAKE_DB.queryCustomProducts  || (() => ({ rows: [], pages: 1 })))(o),
};
const GF = new Function('DB', 'WebcatParser',
  slice(feedSrc, '  const INVENTORY_COLUMNS', '  function _b64(', 'feed core') +
  `; return { INVENTORY_COLUMNS, STORE_COLUMNS, INVENTORY_FILE, STORE_FILE, localTimestamp,
              availabilityFor, productId, gtinFor, excludedReason, feedRow, buildInventory,
              buildStore, toDelimited };`)(DB, WebcatParser);

const CTX = { merchantId: '112339909', storeCode: '0001', currency: 'CAD', timestamp: '2026-11-30T05:00:00-08:00' };
const base = extra => Object.assign({
  mckesson_item_no: '123456', gtin_unit: '00064589001926',
  suggested_retail: 12.99, qty_on_hand: 10,
}, extra);

console.log('\n1. the required columns are the ones Google asks for');
check('inventory columns, in order', GF.INVENTORY_COLUMNS,
  ['target_customer_id', 'store_code', 'id', 'gtin', 'availability', 'price', 'quantity', 'timestamp']);
check('store columns, in order', GF.STORE_COLUMNS,
  ['target_customer_id', 'store_code', 'store_address', 'store_name', 'phone_number']);
const row = GF.feedRow(base(), CTX).row;
ok('a good product yields a row', !!row);
['target_customer_id', 'store_code', 'id', 'gtin', 'availability', 'price', 'timestamp']
  .forEach(c => ok(`required field ${c} is filled`, String(row[c] || '').length > 0));

console.log('\n2. the price is the one place, and never a cost');
check('retail price, formatted with the currency', GF.feedRow(base(), CTX).row.price, '12.99 CAD');
check("McKesson's cost alone is not a price",
  GF.feedRow(base({ suggested_retail: null, regular_unit_price: 7 }), CTX).skip, 'no retail price');
check('cost is ignored beside a real retail price',
  GF.feedRow(base({ regular_unit_price: 7 }), CTX).row.price, '12.99 CAD');
check('an override beats the retail price',
  GF.feedRow(base({ price_override: 9.5 }), CTX).row.price, '9.50 CAD');
check('a running sale beats the override',
  GF.feedRow(base({ price_override: 9.5, sale_price: 6, sale_start: '2026-01-01', sale_end: '2099-01-01' }), CTX).row.price,
  '6.00 CAD');
check('a zero price is left out, not sent as free',
  GF.feedRow(base({ suggested_retail: 0 }), CTX).skip, 'no retail price');
check('no tax is added — Google wants the pre-tax price for Canada',
  GF.feedRow(base({ suggested_retail: 10, gst_applicable: 1, pst_applicable: 1 }), CTX).row.price, '10.00 CAD');

console.log('\n3. nothing behind the counter, narcotic or controlled is ever published');
check('behind the counter',        GF.feedRow(base({ schedule_flag: 'btc' }), CTX).skip, 'behind the counter');
check('controlled behind the counter', GF.feedRow(base({ schedule_flag: 'btc_ctrl' }), CTX).skip, 'behind the counter');
check("narcotic_indicator 'N' means narcotic, not no",
  GF.feedRow(base({ narcotic_indicator: 'N' }), CTX).skip, 'narcotic or controlled');
check("narcotic_indicator 'C' is controlled",
  GF.feedRow(base({ narcotic_indicator: 'C' }), CTX).skip, 'narcotic or controlled');
check('a blank narcotic flag is not an exclusion',
  !!GF.feedRow(base({ narcotic_indicator: '' }), CTX).row, true);
check('a discontinued product is left out',
  GF.feedRow(base({ product_status: 'D' }), CTX).skip, 'discontinued');
ok('the exclusion asks WebcatParser rather than testing the letter itself',
  !/narcotic_indicator\s*[!=]==?\s*['"]N['"]/.test(feedCode) && feedCode.includes('WebcatParser.isNarcotic'));

console.log('\n4. stock: the thresholds Google uses, and an unknown is never a claim');
check('0 on hand',    GF.availabilityFor(0),    'out_of_stock');
check('1 on hand',    GF.availabilityFor(1),    'limited_availability');
check('2 on hand',    GF.availabilityFor(2),    'limited_availability');
check('3 on hand',    GF.availabilityFor(3),    'in_stock');
check('40 on hand',   GF.availabilityFor(40),   'in_stock');
check('negative',     GF.availabilityFor(-5),   'out_of_stock');
check('null is unknown, not out of stock',      GF.availabilityFor(null), null);
check('undefined is unknown',                   GF.availabilityFor(undefined), null);
check('empty string is unknown',                GF.availabilityFor(''), null);
check('a product with untracked stock is left out',
  GF.feedRow(base({ qty_on_hand: null }), CTX).skip, 'stock not tracked');
check('quantity is a whole number', GF.feedRow(base({ qty_on_hand: 7.6 }), CTX).row.quantity, '7');
check('quantity never goes negative', GF.feedRow(base({ qty_on_hand: -3 }), CTX).row.quantity, '0');

console.log('\n5. the barcode');
check('gtin is preferred over upc',
  GF.gtinFor({ gtin_unit: '00064589001926', upc_unit: '064589001926' }), '00064589001926');
check('upc is used when there is no gtin', GF.gtinFor({ upc_unit: '064589001926' }), '064589001926');
check('a custom product upc', GF.gtinFor({ upc: '12345678' }), '12345678');
check('an all-zero barcode is absent, not a barcode', GF.gtinFor({ gtin_unit: '0000000000000' }), null);
check('non-digits are stripped', GF.gtinFor({ gtin_unit: ' 0064-5890 ' }), '00645890');
check('no barcode at all', GF.gtinFor({}), null);
check('a product with no barcode is left out', GF.feedRow(base({ gtin_unit: null, upc_unit: null }), CTX).skip,
  'no barcode (GTIN/UPC)');

console.log('\n6. the id is stable and cannot collide across the two tables');
check('catalogue id', GF.productId({ mckesson_item_no: '123456' }), 'MK-123456');
check('custom id',    GF.productId({ custom_product_id: 12 }), 'CP-12');
ok('a custom product whose SKU equals a McKesson item number still differs',
  GF.productId({ mckesson_item_no: '123456' }) !== GF.productId({ custom_product_id: 123456 }));
check('no id at all', GF.productId({}), null);
ok('every id is within Google’s 50 characters', GF.productId({ mckesson_item_no: '1234567890' }).length <= 50);

console.log('\n7. the timestamp is local with an offset, never UTC');
const ts = GF.localTimestamp(new Date(2026, 10, 30, 21, 45, 7));
ok('matches ISO 8601 with an offset', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(ts));
check('carries the local date, not the UTC one', ts.slice(0, 10), '2026-11-30');
check('carries the local clock time', ts.slice(11, 19), '21:45:07');
ok('does not end in Z', !ts.endsWith('Z'));
ok('the module never calls toISOString for a timestamp', !feedCode.includes('toISOString'));

console.log('\n8. opt-in: nothing is published unless a category was ticked');
const cat = (name, rows) => ({ rows: rows.filter(r => r.category === name), pages: 1 });
const STOCK = [
  base({ category: 'Vitamins', mckesson_item_no: 'A1' }),
  base({ category: 'Vitamins', mckesson_item_no: 'A2', gtin_unit: null, upc_unit: null }),
  base({ category: 'Vitamins', mckesson_item_no: 'A3', qty_on_hand: null }),
  base({ category: 'Cough & Cold', mckesson_item_no: 'B1', narcotic_indicator: 'N' }),
  base({ category: 'Cough & Cold', mckesson_item_no: 'B2' }),
  base({ category: 'Rx', mckesson_item_no: 'R1' }),
];
FAKE_DB = { queryCatalogProducts: o => cat(o.category, STOCK) };

const none = GF.buildInventory({ merchantId: '1', storeCode: '1', categories: [] });
check('no categories ticked is an error, not a full dump', none.rows.length, 0);
ok('and says so', /No categories are ticked/.test(none.error));
ok('no merchant id is refused', /Merchant Center ID/.test(
  GF.buildInventory({ storeCode: '1', categories: ['Vitamins'] }).error));
ok('no store code is refused', /store code/.test(
  GF.buildInventory({ merchantId: '1', categories: ['Vitamins'] }).error));

const built = GF.buildInventory({ merchantId: '112339909', storeCode: '0001', categories: ['Vitamins'], timestamp: CTX.timestamp });
check('only the ticked category is looked at', built.considered, 3);
check('only the publishable row is sent', built.rows.map(r => r.id), ['MK-A1']);
check('and the rest are counted by reason', built.skipped,
  { 'no barcode (GTIN/UPC)': 1, 'stock not tracked': 1 });
ok('an unticked category is never published',
  !GF.buildInventory({ merchantId: '1', storeCode: '1', categories: ['Vitamins'] })
     .rows.some(r => r.id === 'MK-R1'));
const two = GF.buildInventory({ merchantId: '1', storeCode: '1', categories: ['Vitamins', 'Cough & Cold'] });
check('two categories, narcotic still dropped', two.rows.map(r => r.id).sort(), ['MK-A1', 'MK-B2']);
check('the narcotic is reported as excluded, not lost', two.skipped['narcotic or controlled'], 1);

const individuallySelected = GF.buildInventory({
  merchantId: '1', storeCode: '1', categories: ['Vitamins'],
  selected: [base({ mckesson_item_no: 'A1' }), base({ mckesson_item_no: 'SELECTED' })],
});
check('individual selection adds to categories and avoids duplicate IDs',
  individuallySelected.rows.map(row => row.id), ['MK-A1', 'MK-SELECTED']);
const removedLast = GF.buildInventory({ merchantId: '1', storeCode: '1', allowEmpty: true });
ok('explicit removal of the last selected product permits an empty feed', !removedLast.error && !removedLast.rows.length);

console.log('\n   it pages, so a big category is not truncated at one page');
const many = Array.from({ length: 300 }, (_, i) => base({ category: 'Big', mckesson_item_no: `P${i}` }));
FAKE_DB = { queryCatalogProducts: o => ({
  rows: many.slice((o.page - 1) * 250, o.page * 250), pages: Math.ceil(many.length / 250) }) };
check('all 300 are published, not the first page only',
  GF.buildInventory({ merchantId: '1', storeCode: '1', categories: ['Big'] }).rows.length, 300);

console.log('\n   custom products are published too');
FAKE_DB = {
  queryCatalogProducts: () => ({ rows: [], pages: 1 }),
  queryCustomProducts:  o => ({ rows: o.category === 'Gifts'
    ? [{ custom_product_id: 4, category: 'Gifts', upc: '0123456789012', price: 3.5, qty_on_hand: 5 }] : [], pages: 1 }),
};
const cust = GF.buildInventory({ merchantId: '1', storeCode: '1', categories: ['Gifts'] });
check('a custom product makes it in', cust.rows.map(r => [r.id, r.price]), [['CP-4', '3.50 CAD']]);

console.log('\n9. the file itself');
const tsv = GF.toDelimited(GF.INVENTORY_COLUMNS, [GF.feedRow(base(), CTX).row]);
const lines = tsv.trim().split('\n');
check('header row first', lines[0], GF.INVENTORY_COLUMNS.join('\t'));
check('one row per product', lines.length, 2);
check('eight tab-separated values', lines[1].split('\t').length, 8);
check('a tab inside a value cannot shift the columns',
  GF.toDelimited(['a', 'b'], [{ a: 'x\ty', b: 'z' }]).trim().split('\n')[1], 'x y\tz');
check('a newline inside a value cannot split the row',
  GF.toDelimited(['a'], [{ a: 'x\ny' }]).trim().split('\n').length, 2);
check('the store file is one row', GF.buildStore({ merchantId: '1', storeCode: '2', address: 'a', name: 'n', phone: 'p' }).length, 1);
check('the files keep the same name every run, so an upload replaces the last',
  [GF.INVENTORY_FILE, GF.STORE_FILE], ['pos_inventory.txt', 'pos_store.txt']);
ok('no date is baked into the filenames', !/\$\{/.test(GF.INVENTORY_FILE + GF.STORE_FILE));

console.log('\n10. wiring');
ok('google-feed.js is loaded by the app', /js\/utils\/google-feed\.js\?v=\d+/.test(indexSrc));
ok('it loads before the scheduler that calls it',
  indexSrc.indexOf('google-feed.js') < indexSrc.indexOf('scheduler.js'));
ok('the Settings page exists in the nav', /id: 'google', label: 'Google Local Listings'/.test(setSrc));
ok('the nav entry is admin + desktop only', /id: 'google'[^}]*admin: true[^}]*desktop: true/.test(setSrc));
ok('the render switch has a case for it', /case 'google':/.test(setSrc));
ok('the page renders only in the desktop app',
  /case 'google':\s*if \(window\.electronAPI\)/.test(setSrc));
ok('the feed folder is a Save Folders row', /id: 'fd-google'/.test(setSrc));
ok('the page does not own its own folder input', !/id="fd-google"/.test(
  slice(setSrc, '  async _renderGoogleFeed', '  async _renderFolders', 'google page')));
ok('the page links to where the folder is changed',
  /data-goto="folders" data-goto-field="#fd-google"/.test(setSrc));
['#gf-merchant', '#gf-store', '#gf-cats', '#gf-run'].forEach(sel =>
  ok(`search points at ${sel}`, setSrc.includes(`sel: '${sel}'`)));
['gf-merchant', 'gf-store', 'gf-cats', 'gf-run', 'gf-save', 'gf-enabled', 'gf-time'].forEach(id =>
  ok(`the page really has #${id}`, setSrc.includes(`id="${id}"`)));
ok('settings are saved in one write, not several racing ones (gotcha 4)',
  /Config\.setMany\(\{[^}]*google_merchant_id/.test(setSrc));
ok('SettingsHealth watches the feed folder', /key: 'google_feed_folder'/.test(healthSrc));
ok('SettingsHealth reports a half-set-up feed', /google_feed_categories/.test(healthSrc));
ok('and says nothing at all until the pharmacy starts setting it up',
  /if \(c\.google_merchant_id \|\| c\.google_feed_enabled === 'true'\)/.test(healthSrc));
ok('"Settings → Google Local Listings" becomes a link (gotcha 11)',
  healthSrc.includes("['Settings → Google Local Listings',"));
ok('the scheduler can write the feed daily', /GoogleFeed\.runNow\(\)/.test(schedSrc));
ok('a failed run stays due for a retry',
  /Google feed failed/.test(schedSrc) &&
  slice(schedSrc, 'Google Local Listings feed', 'Daily report', 'feed block')
    .indexOf("Config.set('google_last_feed'") <
  slice(schedSrc, 'Google Local Listings feed', 'Daily report', 'feed block')
    .indexOf('Google feed failed'));
ok('a Windows path is never written single-backslashed in a template literal (2.1.18)',
  !/`[^`]*[A-Z]:\\[A-Za-z]/.test(slice(setSrc, '  async _renderGoogleFeed', '  async _renderFolders', 'google page')));

console.log('\n11. the one builder, not two');
ok('only google-feed.js builds a feed row',
  !setSrc.includes('target_customer_id') && !schedSrc.includes('target_customer_id'));
ok('the feed never reads regular_unit_price', !feedCode.includes('regular_unit_price'));
ok('the feed asks DB.effectivePrice for every price', feedCode.includes('DB.effectivePrice('));
check('and only once', (feedCode.match(/DB\.effectivePrice\(/g) || []).length, 1);

async function checkSyncFlow() {
  const settings = {
    google_merchant_id: '112339909',
    google_store_code: '000123456789012345678901',
    google_feed_folder: 'test-folder',
    google_feed_categories: '["Skin"]',
  };
  FAKE_DB = {
    queryCatalogProducts: () => ({ rows: [base({ category: 'Skin' })], pages: 1 }),
  };
  const writes = [];
  const uploads = [];
  const storage = new Map();
  let writeError = false;
  let uploadError = false;
  const app = new Function('DB', 'WebcatParser', 'Config', 'window', 'localStorage',
    feedSrc + '; return GoogleFeed;')(
    { ...DB, getGoogleSelectedProducts: () => [] }, WebcatParser, { getAll: async () => settings },
    { electronAPI: {
      savePdfFile: async file => {
        writes.push(file);
        return writeError ? { ok: false, error: 'Folder unavailable' } : { ok: true, path: file.filename };
      },
      googleSftp: async (action, data) => {
        uploads.push({ action, data });
        return uploadError ? { ok: false, error: 'Network unavailable' } : { ok: true };
      },
    }},
    { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  );

  check('ordinary export still writes both files without uploading', (await app.runNow()).ok, true);
  check('ordinary export never opens SFTP', uploads.length, 0);
  writeError = true;
  check('a failed inventory write stops the sync', (await app.syncNow()).ok, false);
  check('a failed write never opens SFTP', uploads.length, 0);
  writeError = false;
  uploadError = true;
  check('a failed upload keeps the feed export available', (await app.syncNow()).ok, true);
  check('a failed first upload does not mark a success', app.syncStatus().lastSuccess, undefined);
  check('a failed upload records the error', app.syncStatus().error, 'Network unavailable');
  uploadError = false;
  const sync = await app.syncNow();
  check('a retry can upload the inventory', sync.upload.ok, true);
  check('only the exact generated inventory bytes are uploaded', uploads.at(-1), {
    action: 'upload', data: writes.findLast(file => file.filename === 'pos_inventory.txt').base64,
  });
  ok('store code keeps every digit and leading zero',
    Buffer.from(uploads.at(-1).data, 'base64').toString('utf8').includes(settings.google_store_code));
  ok('successful retry records an upload time', app.syncStatus().lastSuccess > 0);
  check('successful retry clears the previous error', app.syncStatus().error, '');
}

checkSyncFlow().then(() => {
  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exitCode = failed ? 1 : 0;
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
