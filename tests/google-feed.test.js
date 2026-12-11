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
const mainSrc  = read('electron-app/main.js');
const readmeSrc = read('README.md');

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

/* The REAL "is this a drug" rule, so the feed is proved to ask db.js rather
   than keep a second copy of it. */
const DBDin = new Function(
  slice(dbSrc, '  function hasDin', '  function canSyncShopProduct', 'hasDin') +
  '; return { hasDin };')();

/* The REAL narcotic rule (gotcha 13: 'N' has never meant "no"). */
const WebcatParser = new Function(
  slice(webcatSrc, '  function narcoticClass', '  function _upc', 'isNarcotic') +
  '; return { narcoticClass, isNarcotic };')();

/* The feed's pure core, with the two real rules injected. */
let FAKE_DB = {};
const DB = {
  effectivePrice: DBPrice.effectivePrice,
  hasDin: DBDin.hasDin,
  queryCatalogProducts: o => (FAKE_DB.queryCatalogProducts || (() => ({ rows: [], pages: 1 })))(o),
  queryCustomProducts:  o => (FAKE_DB.queryCustomProducts  || (() => ({ rows: [], pages: 1 })))(o),
};
const GF = new Function('DB', 'WebcatParser',
  slice(feedSrc, '  const INVENTORY_COLUMNS', '  function _b64(', 'feed core') +
  `; return { INVENTORY_COLUMNS, STORE_COLUMNS, PRODUCT_COLUMNS, INVENTORY_FILE, STORE_FILE,
              PRODUCT_FILE, localTimestamp, availabilityFor, productAvailability,
              cleanTitle, isShouting, productId, productKey, gtinFor,
              fillTemplate, priceFor, excludedReason, feedRow, productRow, buildInventory,
              buildProducts, buildStore, toDelimited, LOCAL_INVENTORY_COLUMNS,
              inventoryColumns, verifyAddresses, applyLinkColumn };`)(DB, WebcatParser);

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
/* Since 2.1.50 the Merchant Center ID is a PROVIDER-route column, so it is
   demanded there and nowhere else — the merchant route has no such column,
   and requiring one would block the only route a single shop can use. */
ok('no merchant id is refused on the provider route', /Merchant Center ID/.test(
  GF.buildInventory({ storeCode: '1', categories: ['Vitamins'], route: 'provider' }).error));
ok('but not on the merchant route',
  !GF.buildInventory({ storeCode: '1', categories: ['Vitamins'] }).error);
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

console.log('\n12. the product feed (the PRIMARY source, 2.1.48)');
/* Google's LOCAL product data spec: id, title, description and image_link are
   required for anything sold in a store; link is optional for a free local
   listing; and the id must be the same id the inventory file uses. */
check('product columns, in order', GF.PRODUCT_COLUMNS,
  ['id', 'title', 'description', 'image_link', 'availability', 'price', 'brand', 'gtin', 'condition']);
check('the product file has its own name', GF.PRODUCT_FILE, 'pos_products.txt');
const PCTX = { imageTemplate: 'https://shop.example.com/p/{source}-{pid}-{hash16}.jpg', currency: 'CAD',
  photoHashes: new Map([['catalog:7', 'de652c622c235822aaaabbbbccccdddd'], ['custom:3', '0123456789abcdef0000']]) };
const pbase = extra => base(Object.assign({ product_id: 7, description: 'Vitamin D 1000 IU' }, extra));

const prow = GF.productRow(pbase(), PCTX).row;
ok('a good product yields a product row', !!prow);
['id', 'title', 'description', 'image_link', 'price', 'gtin'].forEach(c =>
  ok(`required field ${c} is filled`, String(prow[c] || '').length > 0));
check('the id is the SAME id the inventory row uses', prow.id, GF.feedRow(pbase(), CTX).row.id);
check('the gtin is the same too', prow.gtin, GF.feedRow(pbase(), CTX).row.gtin);
check('the photo address is built from the template',
  prow.image_link, 'https://shop.example.com/p/catalog-7-de652c622c235822.jpg');
check('the price is the till price, never a cost', prow.price, '12.99 CAD');
check("McKesson's cost alone is still not a price",
  GF.productRow(pbase({ suggested_retail: null, regular_unit_price: 7 }), PCTX).skip, 'no retail price');
check('condition is stated', prow.condition, 'new');
check('no landing page is invented when no template is set', prow.link, undefined);
check('a product with no name is left out',
  GF.productRow(pbase({ description: '' }), PCTX).skip, 'no product name');
check('a product with no barcode is left out',
  GF.productRow(pbase({ gtin_unit: '', upc_unit: '', upc: '' }), PCTX).skip, 'no barcode (GTIN/UPC)');
check('a product with no photo in the POS is left out, not given a dead URL',
  GF.productRow(pbase({ product_id: 99 }), PCTX).skip, 'no photo in the POS');
check('behind the counter is refused here too',
  GF.productRow(pbase({ schedule_flag: 'btc' }), PCTX).skip, 'behind the counter');
check('a narcotic is refused here too',
  GF.productRow(pbase({ narcotic_indicator: 'N' }), PCTX).skip, 'narcotic or controlled');
check('a custom product is keyed on its own row id',
  GF.productRow(base({ custom_product_id: 3, mckesson_item_no: null, description: 'Soap', sku: 'SOAP1' }),
    PCTX).row.image_link, 'https://shop.example.com/p/custom-3-0123456789abcdef.jpg');

console.log('\n   the URL template refuses to guess');
check('a blank template yields nothing', GF.fillTemplate('', { id: 'MK-1' }), '');
check('an unfilled placeholder yields nothing',
  GF.fillTemplate('https://x.test/{unknown}', { id: 'MK-1' }), '');
/* 2.1.53, from a real feed Google received: 42 products went out with the
   literal text "{hash16}" in their image_link, because the leftover-
   placeholder check was /\{[a-z_]+\}/ and [a-z_] cannot match the digits in
   "hash16". Testing for the brace itself cannot be outwitted by a name. */
check('a placeholder this build does not know voids the URL',
  GF.fillTemplate('https://x.test/{hash16}.jpg', { id: 'MK-1' }), '');
check('even when its name contains digits',
  GF.fillTemplate('https://x.test/c-191-{hash99}.jpg', { id: 'MK-1' }), '');
check('a known placeholder with no value voids it too, not a truncated URL',
  GF.fillTemplate('https://x.test/{source}-{pid}-{hash16}.jpg', { source: 'catalog', pid: '191' }), '');
ok('and nothing with a brace in it is ever returned',
  !['{a}', '{hash16}', 'a{', '}b'].some(frag =>
    GF.fillTemplate(`https://x.test/${frag}.jpg`, { id: 'MK-1', hash16: 'abc' }).includes(frag)));
check('a non-https template yields nothing',
  GF.fillTemplate('http://x.test/{id}.jpg', { id: 'MK-1' }), '');
check('not a URL at all yields nothing', GF.fillTemplate('{id}.jpg', { id: 'MK-1' }), '');
check('values are percent-encoded',
  GF.fillTemplate('https://x.test/{id}.jpg', { id: 'MK 1/2' }), 'https://x.test/MK%201%2F2.jpg');
check('every placeholder is filled',
  GF.fillTemplate('https://x.test/{source}/{pid}/{id}/{gtin}/{sku}',
    { source: 'catalog', pid: '7', id: 'MK-1', gtin: '009', sku: 'S1' }),
  'https://x.test/catalog/7/MK-1/009/S1');
/* A host that names a photo with its hash, so a changed picture gets a new
   address, cannot be addressed without the hash. */
check('the hash and its first 16 characters are available',
  GF.fillTemplate('https://x.test/{hash16}-{hash}.jpg',
    { hash: 'abcdef0123456789aaaa', hash16: 'abcdef0123456789' }),
  'https://x.test/abcdef0123456789-abcdef0123456789aaaa.jpg');
check('the real shape of a Supabase-style photo URL comes out right',
  GF.productRow(pbase(), PCTX).row.image_link.endsWith('catalog-7-de652c622c235822.jpg'), true);

console.log('\n   the link column appears only when every row has one');
FAKE_DB = { queryCatalogProducts: () => ({ rows: [pbase({ category: 'Skin' })], pages: 1 }) };
const withLink = GF.buildProducts({ categories: ['Skin'], imageTemplate: PCTX.imageTemplate,
  linkTemplate: 'https://shop.example.com/product/{id}', photoHashes: PCTX.photoHashes });
ok('link is a column when it is set', withLink.columns.includes('link'));
check('and it is the last column', withLink.columns.at(-1), 'link');
check('the row carries it', withLink.rows[0].link, 'https://shop.example.com/product/MK-123456');
const noLink = GF.buildProducts({ categories: ['Skin'], imageTemplate: PCTX.imageTemplate,
  photoHashes: PCTX.photoHashes });
ok('and never a column when it is not', !noLink.columns.includes('link'));
check('no photo address means no product feed at all, with a reason',
  GF.buildProducts({ categories: ['Skin'] }).error,
  'No photo address is set, and Google will not take a product without a picture.');
check('nothing is published that nobody ticked',
  GF.buildProducts({ categories: [], imageTemplate: PCTX.imageTemplate, photoHashes: PCTX.photoHashes }).rows.length, 0);
FAKE_DB = { queryCatalogProducts: () => ({ rows: [pbase({ category: 'Skin', brand: '' })], pages: 1 }) };
check('a missing brand is counted, not a reason to drop the product',
  GF.buildProducts({ categories: ['Skin'], imageTemplate: PCTX.imageTemplate, photoHashes: PCTX.photoHashes }).noBrand, 1);

console.log('\n13. the rejection is on the screen, not only in Merchant Center');
ok('the page names the error Google actually returns',
  /Invalid target customer/.test(setSrc) && /No permission to upload data for this/.test(setSrc));
ok('and says the file itself is not at fault', /with nothing wrong with the file/.test(setSrc));
ok('the Merchant Center ID box says whose ID it is',
  /target_customer_id<\/code>, which Google defines as the/.test(setSrc));
ok('the page offers the merchant-own route as well',
  /Local product inventory<\/strong> data source/.test(setSrc) && /product feed/.test(setSrc));
ok('there is a box to confirm Merchant Center accepted it', setSrc.includes('id="gf-authorized"'));
ok('it is saved with the rest, in one write (gotcha 4)',
  /Config\.setMany\(\{[\s\S]{0,600}google_feed_authorized/.test(setSrc));
ok('SettingsHealth warns on the route Google actually refuses',
  /c\.google_feed_route === 'provider' && c\.google_feed_authorized !== 'true'/.test(healthSrc));
ok('and says nothing on the merchant route, which has no such refusal (gotcha 11)',
  !/google_sftp_enabled === 'true' && c\.google_feed_authorized/.test(healthSrc));
ok('a successful upload is no longer reported as acceptance',
  !/Uploaded \$\{result\.rows\} inventory rows\./.test(setSrc) &&
  /Delivery is not acceptance/.test(setSrc));
['gf-image', 'gf-link', 'gf-authorized'].forEach(id =>
  ok(`the page really has #${id}`, setSrc.includes(`id="${id}"`)));
['#gf-image', '#gf-link', '#gf-authorized'].forEach(sel =>
  ok(`search points at ${sel}`, setSrc.includes(`sel: '${sel}'`)));
ok('the SFTP handler takes a named file and allows only the two it writes',
  /uploadName !== 'pos_inventory\.txt' && uploadName !== 'pos_products\.txt'/.test(mainSrc));
ok('and writes that name, not a hard-coded one',
  /sftp\.writeFile\(uploadName,/.test(mainSrc));
ok('photos are listed in one query, not one per product (gotcha 21)',
  /function productPhotoHashes\(\)/.test(dbSrc) &&
  (dbSrc.match(/SELECT source, product_id FROM product_photos/g) || []).length === 2);
ok('productPhotoHashes is exported', /productPhotoHashes,/.test(dbSrc));
ok('and it hashes through the one digest, so a URL cannot name another photo (gotcha 22a)',
  /await productPhotoHash\(row\.source, row\.product_id\)/.test(dbSrc));
ok('the feed asks for the hashes, not just which products have a photo',
  /photoHashes: await DB\.productPhotoHashes\(\)/.test(feedCode));

console.log('\n15. the two routes write different column sets (2.1.50)');
/* Local inventory data specification (answer/3061342): id, store_code and
   availability required, price and quantity optional — and it documents no
   target_customer_id, no gtin and no timestamp at all. */
check('the merchant route\'s columns', GF.LOCAL_INVENTORY_COLUMNS,
  ['store_code', 'id', 'availability', 'price', 'quantity']);
ok('the merchant route never sends target_customer_id',
  !GF.LOCAL_INVENTORY_COLUMNS.includes('target_customer_id'));
['gtin', 'timestamp'].forEach(c => ok(`nor ${c}, which that spec does not document`,
  !GF.LOCAL_INVENTORY_COLUMNS.includes(c)));
check('the provider route is unchanged', GF.inventoryColumns('provider'), GF.INVENTORY_COLUMNS);
check('anything else means the merchant route', GF.inventoryColumns(undefined), GF.LOCAL_INVENTORY_COLUMNS);
check('including a junk value', GF.inventoryColumns('nonsense'), GF.LOCAL_INVENTORY_COLUMNS);

FAKE_DB = { queryCatalogProducts: () => ({ rows: [base({ category: 'Skin' })], pages: 1 }) };
const asMerchant = GF.buildInventory({ storeCode: '0001', categories: ['Skin'] });
check('the merchant route needs no Merchant Center ID', asMerchant.rows.length, 1);
check('and says which shape it built', asMerchant.route, 'merchant');
const merchantFile = GF.toDelimited(asMerchant.columns, asMerchant.rows);
check('the file has exactly the five documented columns',
  merchantFile.split('\n')[0], 'store_code\tid\tavailability\tprice\tquantity');
ok('and the refused column appears nowhere in it', !merchantFile.includes('target_customer_id'));
check('a store code is still required',
  GF.buildInventory({ categories: ['Skin'] }).error, 'No store code is set.');
const asProvider = GF.buildInventory({ storeCode: '0001', categories: ['Skin'], route: 'provider' });
check('the provider route still demands a Merchant Center ID',
  GF.buildInventory({ storeCode: '0001', categories: ['Skin'], route: 'provider', merchantId: '' }).error,
  'No Merchant Center ID is set.');
check('the provider route still writes all eight columns', asProvider.columns.length, 8);
check('the rows themselves are identical either way',
  GF.buildInventory({ storeCode: '0001', categories: ['Skin'], merchantId: '1', route: 'provider' }).rows[0].id,
  asMerchant.rows[0].id);

console.log('\n   the page lets you pick, and says what changes');
ok('both routes are offered', /name="gf-route" value="merchant"/.test(setSrc) &&
  /name="gf-route" value="provider"/.test(setSrc));
/* The default has to be the merchant route: it is the only one of the two a
   single shop can use, and the provider shape is the one being refused. */
ok('the merchant route is the default',
  /value="merchant"[\s\S]{0,80}\$\{provider \? '' : 'checked'\}/.test(setSrc) &&
  /const provider = c\.google_feed_route === 'provider';/.test(setSrc));
ok('and the provider route is only checked when it was chosen',
  /value="provider"[\s\S]{0,80}\$\{provider \? 'checked' : ''\}/.test(setSrc));
ok('the choice is saved with the rest (gotcha 4)', /google_feed_route:\s*content/.test(setSrc));
ok('Build the feed now uses the chosen route', /route:\s*content\.querySelector\('input\[name="gf-route"\]:checked'\)/.test(setSrc));
ok('the result says which format it wrote', /local inventory'\} format/.test(setSrc));
ok('the page warns against registering the file twice',
  /under <strong>one<\/strong> source, not two/.test(setSrc) &&
  /the file name is\s*\n?\s*what links a file to a data source/.test(setSrc));
ok('SettingsHealth calls out the provider route',
  /c\.google_feed_route === 'provider'/.test(healthSrc));
ok('the refusal note is shown only on the provider route',
  /id="gf-note-provider" style="display:\$\{provider \? 'block' : 'none'\}/.test(setSrc));
ok('and a short, non-alarming note takes its place on the merchant route',
  /id="gf-note-merchant" style="display:\$\{provider \? 'none' : 'block'\}/.test(setSrc));
ok('target_customer_id is explained inside the provider note, not on the page at large',
  slice(setSrc, 'id="gf-note-provider"', '<label for="gf-merchant">', 'provider note')
    .includes('target_customer_id'));
ok('switching route swaps the notes without re-rendering the page',
  /input\[name="gf-route"\]'\)\.forEach\(radio =>/.test(setSrc) &&
  !/_openTab\('google'/.test(setSrc));
ok('the Merchant Center ID row is hidden on the merchant route',
  /if \(!provider\) merchantRow\.style\.display = 'none';/.test(setSrc));
ok('and stops demanding a Merchant Center ID the merchant route has no use for',
  /!c\.google_merchant_id && c\.google_feed_route === 'provider'/.test(healthSrc));
ok('search can find the route', setSrc.includes("sel: '#gf-route-merchant'") &&
  setSrc.includes('id="gf-route-merchant"'));

console.log('\n14. both feeds go up the one SFTP connection');
ok('the page says one connection serves every feed',
  /One connection serves every feed/.test(setSrc));
ok('and that the file name is what links a file to its source',
  /the file name is what links an uploaded file to a data source/.test(setSrc));
ok('the product feed is registered as a PRIMARY product source',
  /Product sources<\/strong>\s*\n?\s*&rarr; Add product source/.test(setSrc));
ok('the host is the one Google documents, in one place',
  (setSrc.match(/partnerupload\.google\.com:19321/g) || []).length === 1 &&
  /host: 'partnerupload\.google\.com'/.test(mainSrc) && /port: 19321/.test(mainSrc));
ok('the button no longer says it uploads only the inventory',
  !/>Sync inventory now</.test(setSrc) && />Upload the feeds now</.test(setSrc));
ok('the result names both files, so half a sync cannot read as a whole one',
  /rows to pos_products\.txt and \$\{result\.rows\} to pos_inventory\.txt/.test(setSrc));
ok('an empty product feed says so rather than printing a tick',
  /Product feed: nothing/.test(setSrc));
/* buildProducts returns rows as an ARRAY. Printing it straight into the
   result line gave the owner a screen full of "[object Object]" where the
   count should have been (2.1.54). Nothing may interpolate .rows itself. */
ok('the product count is the length, never the array',
  /\$\{p\.rows\.length\} product/.test(setSrc) &&
  !/\$\{p\.rows\} /.test(setSrc) &&
  !/\$\{(res|result)\.products\.rows\}/.test(setSrc));

console.log('\n11. the one builder, not two');
ok('only google-feed.js builds a feed row (naming it in help text is not building one)',
  !/target_customer_id\s*:/.test(setSrc) && !/target_customer_id\s*:/.test(schedSrc));
ok('and the page does explain what that column is',
  setSrc.includes('target_customer_id'));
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
    queryCatalogProducts: () => ({ rows: [base({ category: 'Skin', product_id: 7,
      description: 'Vitamin D 1000 IU' })], pages: 1 }),
  };
  const writes = [];
  const uploads = [];
  const storage = new Map();
  let writeError = false;
  let uploadError = false;
  const app = new Function('DB', 'WebcatParser', 'Config', 'window', 'localStorage',
    feedSrc + '; return GoogleFeed;')(
    { ...DB, getGoogleSelectedProducts: () => [],
      productPhotoHashes: async () => new Map([['catalog:7', 'de652c622c235822aaaabbbbccccdddd']]) },
    WebcatParser, { getAll: async () => settings },
    { electronAPI: {
      savePdfFile: async file => {
        writes.push(file);
        return writeError ? { ok: false, error: 'Folder unavailable' } : { ok: true, path: file.filename };
      },
      googleSftp: async (action, data) => {
        uploads.push({ action, data });
        const fails = uploadError === 'products'
          ? data && data.name === 'pos_products.txt'
          : !!uploadError;
        return fails ? { ok: false, error: 'Network unavailable' } : { ok: true };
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
  check('only the exact generated inventory bytes are uploaded, under their own name', uploads.at(-1), {
    action: 'upload',
    data: { name: 'pos_inventory.txt',
      data: writes.findLast(file => file.filename === 'pos_inventory.txt').base64 },
  });
  ok('store code keeps every digit and leading zero',
    Buffer.from(uploads.at(-1).data.data, 'base64').toString('utf8').includes(settings.google_store_code));
  check('no product feed is written without a photo address',
    writes.some(file => file.filename === 'pos_products.txt'), false);
  ok('successful retry records an upload time', app.syncStatus().lastSuccess > 0);
  check('successful retry clears the previous error', app.syncStatus().error, '');

  /* With a photo address set, the primary product feed rides along: its own
     file, its own upload, and the SAME id as the inventory row, because
     Google joins the two sources on it. */
  settings.google_product_image = 'https://shop.example.com/p/{source}/{pid}.jpg';
  const both = await app.syncNow();
  check('the product feed is written too', both.products.rows.length, 1);
  ok('under its own file name',
    writes.some(file => file.filename === 'pos_products.txt'));
  /* Products go up BEFORE the stock figures that reference them: a local
     inventory row for an id Google has never seen is a row it cannot place. */
  check('the product feed is uploaded first', uploads.at(-2).data.name, 'pos_products.txt');
  check('then the inventory file', uploads.at(-1).data.name, 'pos_inventory.txt');
  const productText = Buffer.from(
    writes.findLast(file => file.filename === 'pos_products.txt').base64, 'base64').toString('utf8');
  const inventoryText = Buffer.from(
    writes.findLast(file => file.filename === 'pos_inventory.txt').base64, 'base64').toString('utf8');
  const idOf = text => text.split('\n')[1].split('\t')[text.split('\n')[0].split('\t').indexOf('id')];
  check('the two files name the product by the same id', idOf(productText), idOf(inventoryText));
  ok('the product row carries the photo address',
    productText.includes('https://shop.example.com/p/catalog/7.jpg'));
  check('a product feed that will not upload is reported, not hidden behind a green inventory',
    (await (async () => {
      uploadError = 'products';
      const r = await app.syncNow();
      uploadError = false;
      return r.syncError;
    })()), 'Product feed: Network unavailable');
}


/* Merchant Center, 2026-12-08, on a product: "Deprecated value [availability]"
   and "Excessive capitalization [title]". Both were ours.

   The LOCAL PRODUCT spec (answer/14779112) does not define availability at
   all, so a product row is read against the ordinary product data rules,
   whose values are in_stock / out_of_stock / preorder / backorder.
   limited_availability is defined ONLY by the LOCAL INVENTORY spec
   (answer/14819809), where it is required and means 1-2 on hand. One
   function was writing it into both files. */
console.log('\n14. the product feed never publishes a value the product spec has not got');

check('1 on hand is limited in the inventory file',  GF.availabilityFor(1), 'limited_availability');
check('2 on hand is limited in the inventory file',  GF.availabilityFor(2), 'limited_availability');
check('1 on hand is in stock in the product file',   GF.productAvailability(1), 'in_stock');
check('2 on hand is in stock in the product file',   GF.productAvailability(2), 'in_stock');
check('0 is out of stock in both',                   GF.productAvailability(0), 'out_of_stock');
check('3 is in stock in both',                       GF.productAvailability(3), 'in_stock');
check('not tracked is still unknown, not a guess',   GF.productAvailability(null), null);

ok('the product file carries none of the four inventory-only values',
  ['limited_availability', 'on_display_to_order'].every(v =>
    [0, 1, 2, 3, 40].every(q => GF.productAvailability(q) !== v)));

check('a real product row with 2 on hand says in stock',
  GF.productRow(pbase({ qty_on_hand: 2 }), PCTX).row.availability,
  'in_stock');
check('the same product in the inventory file still says limited',
  GF.feedRow(pbase({ qty_on_hand: 2 }), CTX).row.availability, 'limited_availability');

ok('the thresholds are not written out twice - productAvailability asks availabilityFor',
  /function productAvailability[\s\S]{0,200}availabilityFor\(/.test(feedSrc));

console.log('\n15. a title is not shouted, and is under Google’s 70 characters');

check('block capitals become a readable name',
  GF.cleanTitle('OPTION+ BLOOD PRESSURE MONITOR'), 'Option+ Blood Pressure Monitor');
check('a name already typed in mixed case is left exactly as it was',
  GF.cleanTitle('Hydrasense Eye Drops'), 'Hydrasense Eye Drops');
check("a mixed-case name with an apostrophe is untouched",
  GF.cleanTitle("Advil Liqui-Gels 72's"), "Advil Liqui-Gels 72's");
check('a measure reads as a measure',
  GF.cleanTitle("TYLENOL EXTRA STRENGTH 500MG 100'S"), "Tylenol Extra Strength 500mg 100's");
check('a unit that is genuinely capitalised stays that way',
  GF.cleanTitle('VITAMIN D3 1000IU TABLETS'), 'Vitamin D3 1000IU Tablets');
check('SPF is not turned into Spf',
  GF.cleanTitle('NEUTROGENA SPF 60 SUNSCREEN 88ML'), 'Neutrogena SPF 60 Sunscreen 88ml');
check('a brand that begins with a digit is not lower-cased',
  GF.cleanTitle('3M NEXCARE BANDAGES'), '3M Nexcare Bandages');
check('a hyphenated name capitalises both halves',
  GF.cleanTitle('AFTER-BITE GEL'), 'After-Bite Gel');
check('a blank name is still blank, so the row is still skipped',
  GF.cleanTitle('   '), '');
check('runs of whitespace are squashed',
  GF.cleanTitle('AURO   DRI  EAR'), 'Auro Dri Ear');

ok('a short all-caps word is not treated as shouting', !GF.isShouting('3M'));
ok('a catalogue line IS treated as shouting', GF.isShouting('HYDRASENSE EYE DROPS 10ML'));
ok('a mixed-case line is not', !GF.isShouting('Hydrasense Eye Drops'));

const longName = 'COMPOUND W SKIN TAG REMOVER FREEZE OFF 8 APPLICATIONS KIT EXTRA LARGE SIZE';
const longOut  = GF.cleanTitle(longName);
ok('a long title is brought under 70 characters', longOut.length < 70);
ok('and is never cut in the middle of a word', !longName.toLowerCase().startsWith('x') &&
  longName.toLowerCase().split(' ').includes(longOut.toLowerCase().split(' ').pop()));
ok('and does not end in a space', longOut === longOut.trim());

const shout = GF.productRow(pbase({ description: 'HYDRASENSE EYE DROPS 10ML' }), PCTX).row;
check('the product row publishes the cleaned title',
  shout.title, 'Hydrasense Eye Drops 10ml');
check('and the description falls back to the cleaned title, not the shouted one',
  shout.description, 'Hydrasense Eye Drops 10ml');
check('a note of its own is still preferred over the title',
  GF.productRow(pbase({ description: 'HYDRASENSE EYE DROPS', notes: 'Saline nasal spray.' }), PCTX).row.description,
  'Saline nasal spray.');

ok('the old 150-character slice is gone',
  !/title\.slice\(0,\s*150\)/.test(feedSrc));
ok('no built title reaches 70 characters',
  (() => {
    FAKE_DB = { queryCatalogProducts: () => ({ rows: [pbase({ description: longName })], pages: 1 }) };
    const built = GF.buildProducts({ categories: ['OTC'],
      imageTemplate: PCTX.imageTemplate, photoHashes: PCTX.photoHashes });
    FAKE_DB = {};
    return built.rows.length === 1 && built.rows[0].title.length < 70;
  })());

console.log('\n16. the stock file is a Local product inventory source, not a supplemental one (2.1.65)');
/* Google's "How to fix: Missing inventory data" (answer/14980864) says to use the
   Local product inventory data source type for local inventory data and NOT a
   supplemental source. 2.1.48 to 2.1.64 said the opposite, on screen and in the
   guide. A supplemental source adds columns to a product feed and is never read
   as stock, so the file uploaded, processed without an error and showed a recent
   timestamp while every product still reported "Missing local inventory data". */
const routeSrc = setSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
ok('the comment stripper left the page markup behind',
  routeSrc.includes('Local product inventory'));
ok('the page names the data source type Google asks for',
  /<strong>Local product inventory<\/strong> data source/.test(routeSrc));
ok('and never sends anyone to a supplemental source for the stock file',
  !/Supplemental sources/.test(routeSrc));
ok('it says plainly that a supplemental source is the wrong type',
  /Not a\s+supplemental source/.test(routeSrc));
ok('and that one fails without reporting any error at all',
  /processes with no error at all/.test(routeSrc));
ok('an install that already has the wrong source is told how to put it right',
  /delete it and add it again under the right type/.test(routeSrc));
ok('the route radio still says which route this is',
  /I do &mdash; my own stock/.test(routeSrc));
ok('the provider route is untouched and still names Point of sale sources',
  /Point of sale sources/.test(routeSrc));
ok('search finds the route setting by the wrong word as well as the right one',
  /supplemental source local product inventory/.test(setSrc));
ok('the guide no longer sends anyone to a supplemental source either',
  !/Supplemental sources/.test(readmeSrc) &&
  /\*\*Local product inventory\*\* data source/.test(readmeSrc));
ok('and the guide names the symptom, so it is recognisable from Merchant Center',
  /Missing local inventory\s+data/.test(readmeSrc));
/* The table lists the stock file first, so comparing indexOf over the whole guide
   says nothing. The claim worth pinning is the ORDER OF THE NUMBERED STEPS, so the
   slice is taken first and asserted to have been found (the indexOf trap, 2.1.21). */
const regSteps = (() => {
  const a = readmeSrc.indexOf('1. In Merchant Center, register each file against');
  const b = readmeSrc.indexOf('2. In POS, open', a);
  return a > 0 && b > a ? readmeSrc.slice(a, b) : '';
})();
ok('the registration steps were found', regSteps.length > 200);
ok('the guide still registers the product source first',
  regSteps.indexOf('`pos_products.txt`') < regSteps.indexOf('`pos_inventory.txt`') &&
  /\*\*Register this one first\*\*/.test(regSteps));
ok('and the stock step is where the supplemental-source warning lives',
  /must not be a\s+supplemental source/.test(regSteps));
ok('the columns themselves did not move — id, store_code and availability are the required three',
  JSON.stringify(GF.LOCAL_INVENTORY_COLUMNS) ===
    JSON.stringify(['store_code', 'id', 'availability', 'price', 'quantity']));
ok('version.js, package.json and the guide all name the same version',
  (() => {
    const v = (read('js/version.js').match(/APP_VERSION = '([^']+)'/) || [])[1];
    const pkg = JSON.parse(read('electron-app/package.json')).version;
    return !!v && v === pkg && readmeSrc.includes('v' + v);
  })());

console.log('\n17. an expired provider request is explained, on the route it belongs to (2.1.66)');

/* Sliced out of the comment-stripped source, so a comment cannot satisfy any of
   this — and each slice is asserted to have been FOUND before it is tested. A
   moved anchor makes indexOf return -1 and the assertions vacuous; that has cost
   this project four releases (2.1.20, 2.1.21, 2.1.51, 2.1.65). */
const provNote = (() => {
  const a = routeSrc.indexOf('id="gf-note-provider"');
  const b = routeSrc.indexOf('<label for="gf-merchant">', a);
  return a > 0 && b > a ? routeSrc.slice(a, b) : '';
})();
ok('the provider note was found', provNote.length > 400);

const merchNote = (() => {
  const a = routeSrc.indexOf('id="gf-note-merchant"');
  const b = routeSrc.indexOf('id="gf-note-provider"', a);
  return a > 0 && b > a ? routeSrc.slice(a, b) : '';
})();
ok('the merchant note was found too', merchNote.length > 200);

ok('the page says picking a provider does not authorise your own upload',
  /does not authorise YOUR\s+upload/.test(provNote));
ok('it names the account the data really goes up under',
  /POS data provider account ID/.test(provNote) &&
  /never under your own SFTP/.test(provNote));
ok("it gives Google's 14-day window",
  /14 days/.test(provNote));
ok('it quotes the expiry email, so the email is recognisable from the inbox',
  /haven't received\s+the data from your point-of-sales/.test(provNote));
ok('and says plainly not to send the request again',
  /Do not, unless a real provider is genuinely/.test(provNote));
ok('Pointy is named and ruled out rather than left to be guessed at',
  /Pointy is not this POS/.test(provNote));
ok('none of it lands on the merchant route, which has no provider to explain',
  !/Pointy/.test(merchNote) && !/14 days/.test(merchNote));
ok('search finds the route setting by Pointy as well as by the other words',
  /pointy data provider request expired/.test(setSrc));

ok('the guide carries the same warning',
  /Picking a provider in Merchant Center does not authorise your own upload/.test(readmeSrc) &&
  /\*\*14 days\*\*/.test(readmeSrc));
ok('and the guide rules Pointy out too',
  /\*\*Pointy is not this POS\*\*/.test(readmeSrc));
ok('the fault table has a row for the email itself, with the one wrong move named',
  /expired \/ was not received/.test(readmeSrc) &&
  /Do not re-send the request unless a real provider is connected/.test(readmeSrc));
/* The builder's own header has named Pointy since 2.1.23 — a historical note,
   not an instruction — so this strips comments before looking, and asserts the
   stripper left real code behind so it cannot pass by emptying the file. */
const gfCode = read('js/utils/google-feed.js')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
ok('the comment stripper left the feed builder behind',
  gfCode.includes('LOCAL_INVENTORY_COLUMNS'));
ok('the provider-request explanation lives on the page only, never a second copy in the builder',
  !/Pointy|14 days|data provider account/.test(gfCode));


/* ═══ 18 ══════════════════════════════════════════════════════════════════ */
async function checkAddressVerification() {
console.log('\n18. an address is loaded before it is published (2.1.67)');

/* Two products, each with its own photo, so a dead one can be told from a
   live one rather than inferred from a single row. */
const VCTX = { imageTemplate: 'https://shop.example.com/p/{source}-{pid}-{hash16}.jpg',
  linkTemplate: 'https://shop.example.com/product/{id}',
  photoHashes: new Map([['catalog:7', 'aaaaaaaaaaaaaaaa1111'], ['catalog:8', 'bbbbbbbbbbbbbbbb2222']]) };
const IMG7  = 'https://shop.example.com/p/catalog-7-aaaaaaaaaaaaaaaa.jpg';
const IMG8  = 'https://shop.example.com/p/catalog-8-bbbbbbbbbbbbbbbb.jpg';
const twoProducts = () => {
  FAKE_DB = { queryCatalogProducts: () => ({ rows: [
    base({ product_id: 7, mckesson_item_no: '123456', description: 'Vitamin D 1000 IU', category: 'Skin', brand: 'Option+' }),
    base({ product_id: 8, mckesson_item_no: '842393', description: 'Tiger Balm Patches', category: 'Skin', brand: '' }),
  ], pages: 1 }) };
  return GF.buildProducts({ categories: ['Skin'], imageTemplate: VCTX.imageTemplate,
    linkTemplate: VCTX.linkTemplate, photoHashes: VCTX.photoHashes });
};
/* A checker that answers from a set of dead addresses, and records what it
   was asked — the feed must not ask once per product for one shared address. */
const checker = (dead) => { const asked = []; const fn = async (urls) => {
  asked.push(...urls); return new Map(urls.map(u => [u, !dead.includes(u)])); }; fn.asked = asked; return fn; };

const built = twoProducts();
check('the fixture really built two rows', built.rows.length, 2);
ok('and the pre-check build still publishes both addresses unchecked',
  built.rows.every(r => r.image_link && r.link));

let chk = checker([]);
let v = await GF.verifyAddresses(twoProducts(), chk);
check('every address loading leaves both products in place', v.rows.length, 2);
ok('nothing is reported as unreachable', !v.photoUnreachable && !v.linkUnreachable);
ok('and the link column survives', v.columns.includes('link'));
check('each distinct address was asked for exactly once', chk.asked.length, new Set(chk.asked).size);
check('both photos and both pages were asked about', chk.asked.length, 4);

/* THE SIX PRODUCTS MERCHANT CENTER REFUSED ON 2026-12-11. */
v = await GF.verifyAddresses(twoProducts(), checker([IMG8]));
check('a product whose photo will not load is left out', v.rows.length, 1);
check('and it is the one with the dead photo that went', v.rows[0].image_link, IMG7);
check('it is counted as unreachable', v.photoUnreachable, 1);
check('and counted among the reasons on the page, like every other exclusion',
  v.skipped['photo address did not load'], 1);
check('the build counted the brandless row', built.noBrand, 1);
check('and the count is re-made after it goes, so it cannot describe a row that is not there',
  v.noBrand, 0);

/* Every photo failing is a website that is down, not forty products that
   lost their picture overnight. Publishing an empty file would withdraw the
   lot from Google. */
v = await GF.verifyAddresses(twoProducts(), checker([IMG7, IMG8]));
check('no photo loading writes nothing at all', v.rows.length, 0);
ok('and says why, naming both causes', /website is down|photo address is wrong/.test(v.error || ''));
ok('the count is still reported', v.photoUnreachable === 2);

/* THE EIGHT. A dead page costs the column, never the products: Google
   disapproves a row whose page will not open, and link is optional for a
   free local listing. */
v = await GF.verifyAddresses(twoProducts(), checker(['https://shop.example.com/product/MK-842393']));
check('a dead product page keeps every product', v.rows.length, 2);
ok('but the link column is dropped from the file', !v.columns.includes('link'));
ok('and from every row, not just the dead one', v.rows.every(r => !r.link));
check('with the count reported', v.linkUnreachable, 1);
ok('the photos were not blamed for it', !v.photoUnreachable);

/* A check that cannot run must publish as before and SAY so. Falling back
   silently is how this lasted from 2.1.48 to 2.1.66. */
for (const [name, bad] of [['no checker at all', undefined],
                           ['a checker that throws', async () => { throw new Error('offline'); }],
                           ['an answer in a shape this build cannot read', async () => ['yes']]]) {
  v = await GF.verifyAddresses(twoProducts(), bad);
  check(`${name}: both products are still published`, v.rows.length, 2);
  ok(`${name}: and the page is told they were not checked`, !!v.unchecked);
}

v = await GF.verifyAddresses({ error: 'no photo address', rows: [], columns: [] }, checker([]));
check('a build that already failed is left exactly as it was', v.error, 'no photo address');

ok('the write path checks the addresses before it writes the file',
  /verifyAddresses\(\s*buildProducts\(/.test(feedSrc));
ok('and the renderer answers null when it cannot check, never an empty verdict',
  /checkUrls !== 'function'\) return null/.test(feedSrc));
/* One place decides whether the column is written, so the build and the
   check cannot come to different answers about it. */
ok('the link-column rule lives in one function called by both',
  (feedSrc.match(/applyLinkColumn\(/g) || []).length === 3);

ok('the page reports a photo that would not load, and what it cost',
  /photoUnreachable/.test(setSrc) && /did not load/.test(setSrc) &&
  /left out rather than sent to Google as a dead picture/.test(setSrc));
ok('and says a photo only reaches the website through the Website shop tick',
  /only reaches the website when the product is ticked/.test(setSrc));
ok('the page reports a dropped link column without implying products were lost',
  /linkUnreachable/.test(setSrc) && /products[\s\S]{0,40}themselves are unaffected/.test(setSrc));
ok('and says plainly when nothing was checked',
  /published without being checked/.test(setSrc));
ok('the guide carries the fault and what it costs',
  /Broken image link/.test(readmeSrc) && /Product page unavailable/.test(readmeSrc));
}

/* ═══ 19 ══════════════════════════════════════════════════════════════════ */
console.log('\n19. a product with a DIN is a drug, and Google will not take it (2.1.69)');

/* On 2026-12-11 Merchant Center refused four of ours under Healthcare and
   medicines — all open-shelf OTC, all DIN-carrying. Google's Canada rule asks
   for LegitScript or NABP accreditation this pharmacy does not hold, so a DIN
   product cannot be published from this account however ordinary it is. */
check('a DIN product is refused, with a reason that says why',
  GF.excludedReason(base({ din: '02242456' })), 'a drug (has a DIN)');
check('the Gravol that Google actually refused would now never be sent',
  GF.productRow(base({ product_id: 9, description: 'Gravol Ginger Liquid Gel 24', din: '02248000' }), PCTX).skip,
  'a drug (has a DIN)');
ok('an ordinary front-shop product is untouched',
  !GF.excludedReason(base({ din: null })));
check('no DIN column at all is not a drug', GF.excludedReason(base({})), '');
check('a blank DIN is not a drug',          GF.excludedReason(base({ din: '   ' })), '');
/* McKesson writes "none" as a run of zeros, and reading that as a DIN would
   silently withdraw the whole front shop from the feed. */
check('an all-zero DIN is "none", not a drug', GF.excludedReason(base({ din: '0000000' })), '');
check('but a real DIN with a leading zero IS one',
  GF.excludedReason(base({ din: '02242456' })), 'a drug (has a DIN)');

/* It must sit in excludedReason, which runs AFTER the category opt-in as a
   second net — the category walk goes at the catalogue directly, so a rule
   applied only to individually-ticked products would miss exactly the four
   that were refused. */
FAKE_DB = { queryCatalogProducts: () => ({ rows: [
  base({ product_id: 11, mckesson_item_no: '111111', category: 'Cough & Cold', description: 'Betadine Gargle 240ml', din: '02238342' }),
  base({ product_id: 12, mckesson_item_no: '222222', category: 'Cough & Cold', description: 'Tissues 100s' }),
], pages: 1 }) };
let dinBuilt = GF.buildInventory({ merchantId: '1', storeCode: '0001', categories: ['Cough & Cold'] });
check('a drug ticked only by its CATEGORY is still left out', dinBuilt.rows.length, 1);
check('and it is the tissues that went up', dinBuilt.rows[0].id, 'MK-222222');
check('counted by reason, like every other exclusion',
  dinBuilt.skipped['a drug (has a DIN)'], 1);
dinBuilt = GF.buildProducts({ categories: ['Cough & Cold'], imageTemplate: PCTX.imageTemplate,
  photoHashes: new Map([['catalog:11', 'aaaaaaaaaaaaaaaa1111'], ['catalog:12', 'bbbbbbbbbbbbbbbb2222']]) });
check('the product feed leaves it out too, so the two files still agree', dinBuilt.rows.length, 1);
check('with the same reason', dinBuilt.skipped['a drug (has a DIN)'], 1);

ok('the feed asks db.js rather than keeping its own idea of what a drug is',
  /DB\.hasDin\(/.test(feedCode) && !/\bdin\b\s*\|\|/.test(feedCode));
ok('and it is unconditional, so a missing rule throws instead of publishing drugs',
  !/DB\.hasDin \?/.test(feedCode));
/* The website shop has refused DIN products since 2.1.40 for its own reason.
   Two copies of "this is a drug" is how they would drift apart. */
ok('db.js defines it once and both callers use that one',
  (codeOnly(dbSrc).match(/function hasDin/g) || []).length === 1 &&
  (codeOnly(dbSrc).match(/hasDin\(/g) || []).length >= 2);
ok('the guide says what is left out and why',
  /has a DIN|carries a DIN/.test(readmeSrc));
/* Google refused two Health Canada licensed SUPPLEMENTS the same day, and an
   NPN is not a DIN — this rule does not catch them, and the code says so
   rather than leaving a future session to assume it does. */
ok('the code admits the rule does not cover an NPN supplement',
  /NPN/.test(feedSrc));

checkSyncFlow().then(checkAddressVerification).then(() => {
  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exitCode = failed ? 1 : 0;
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
