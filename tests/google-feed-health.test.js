/* The warning that says a product was dropped from the Google feed.
   Run:  node tests/google-feed-health.test.js        (needs lib/)

   Why this exists. 2.1.67 made the feed load every photo address before
   publishing it, so Google stopped disapproving rows for a broken picture —
   but the products now simply VANISH from the feed, and the only place that
   said so was a line on a settings page nobody opens daily. Trading a loud
   failure for a quiet one is this project's oldest fault, so the drop is now
   reported through the ⚠ badge.

   What has to be right:
     • The warning fires on a build that REALLY dropped photos, never on the
       opt-in mismatch alone — the photo address is a template that may point
       anywhere, so a standing "not ticked for Website shop" warning would be
       a badge that is always lit (gotcha 11).
     • It clears once a build publishes every address.
     • The count the POS offers as the fix only counts products the owner
       CAN tick — a DIN or Rx product can never be shop-synced.
     • The status survives: syncNow calls runNow, so a plain overwrite would
       wipe the counts written moments earlier. */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const initSqlJs    = require(path.join(ROOT, 'lib/sql-wasm.js'));
/* The REAL narcotic rule, injected — gotcha 13's 'N' means narcotic, and a
   copy of that letter test here would prove nothing about the shipped one. */
const WebcatParser = require(path.join(ROOT, 'js/parsers/webcat.js'));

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

/* A slice that silently misses makes every assertion over it vacuous — that
   has cost this project five releases (2.1.20, 2.1.21, 2.1.51, 2.1.65). */
const slice = (src, from, to, what) => {
  const a = src.indexOf(from), b = src.indexOf(to, a + 1);
  if (a < 0 || b <= a) { failed++; console.log(`  FAIL could not find the ${what} slice`); return ''; }
  return src.slice(a, b);
};

const dbSrc     = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');
const healthSrc = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
const feedSrc   = fs.readFileSync(path.join(ROOT, 'js/utils/google-feed.js'), 'utf8');
const setSrc    = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');

(async () => {
const SQL = await initSqlJs({ locateFile: f => path.join(ROOT, 'lib', f) });
const db  = new SQL.Database();

db.run(`CREATE TABLE products (
  product_id INTEGER PRIMARY KEY AUTOINCREMENT,
  mckesson_item_no TEXT UNIQUE, description TEXT NOT NULL,
  upc_unit TEXT, gtin_unit TEXT, din TEXT, product_status TEXT,
  narcotic_indicator TEXT,
  schedule_flag TEXT, family_group TEXT, category TEXT, brand TEXT, tags TEXT,
  location TEXT, notes TEXT, qty_on_hand REAL,
  sync_to_google INTEGER NOT NULL DEFAULT 0, sync_to_shop INTEGER NOT NULL DEFAULT 0)`);
db.run(`CREATE TABLE custom_products (
  custom_product_id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL, upc TEXT, sku TEXT, din TEXT,
  narcotic_indicator TEXT,
  schedule_flag TEXT, category TEXT, brand TEXT, tags TEXT,
  location TEXT, notes TEXT, qty_on_hand REAL,
  sync_to_google INTEGER NOT NULL DEFAULT 0, sync_to_shop INTEGER NOT NULL DEFAULT 0)`);
/* isHandheldRetail asks whether the product is on the narcotic register, so
   the register has to exist here — an empty one is the ordinary case. */
db.run(`CREATE TABLE narcotic_drugs (
  nd_id INTEGER PRIMARY KEY AUTOINCREMENT, din TEXT, drug_name TEXT NOT NULL,
  product_id INTEGER, custom_product_id INTEGER, mckesson_item_no TEXT)`);
db.run(`CREATE TABLE product_photos (
  source TEXT NOT NULL, product_id INTEGER NOT NULL, jpeg TEXT NOT NULL,
  PRIMARY KEY(source, product_id))`);

const all = (sql, params = []) => {
  const stmt = db.prepare(sql); stmt.bind(params);
  const rows = []; while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free(); return rows;
};
const get = (sql, params = []) => all(sql, params)[0] || null;
const run = (sql, params = []) => db.run(sql, params);

/* The REAL functions, including the real canSyncShopProduct the count defers
   to — a copy of that rule here would prove nothing about the shipped one. */
const normDin  = slice(dbSrc, '  function _normDin', '\n\n', '_normDin');
const photoSql = slice(dbSrc, '  function _hasPhotoSql', '  function _page', '_hasPhotoSql');
const block    = slice(dbSrc, '  function isHandheldRetail', '  async function productPhotoHash', 'shop/google opt-in');
const DB = new Function('all', 'get', 'run', 'WebcatParser', normDin + photoSql + block +
  `; return { googleFeedPhotosNotOnShop, canSyncShopProduct, isHandheldRetail,
              setShopProduct, setGoogleProduct, getGoogleSelectedProducts };`)(
  all, get, run, WebcatParser);

const addProduct = (o) => {
  run(`INSERT INTO products (mckesson_item_no, description, din, product_status,
        schedule_flag, category, location, notes, sync_to_google, sync_to_shop)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [o.item, o.name, o.din || null, o.status || 'A', o.flag || null, o.category || null,
     o.location || null, o.notes || null, o.google ? 1 : 0, o.shop ? 1 : 0]);
  const id = get('SELECT product_id AS id FROM products WHERE mckesson_item_no=?', [o.item]).id;
  if (o.photo !== false) run('INSERT INTO product_photos VALUES (?,?,?)', ['catalog', id, o.photo || 'JPEGDATA']);
  return id;
};

/* ═══ 1. the count the POS offers as the fix ══════════════════════════════ */
console.log('\n1. which products have a photo the website was never given');

eq('an empty shop with an empty feed counts nothing', DB.googleFeedPhotosNotOnShop([]), 0);

addProduct({ item: '1001', name: 'Tiger Balm Patches', google: true,  shop: false });
eq('a product ticked for Google but not for Website shop is counted',
  DB.googleFeedPhotosNotOnShop([]), 1);

addProduct({ item: '1002', name: 'Gaviscon Liquid', google: true, shop: true });
eq('one already ticked for Website shop is not',
  DB.googleFeedPhotosNotOnShop([]), 1);

addProduct({ item: '1003', name: 'Nivea Roll-On', google: true, shop: false, photo: false });
eq('and neither is one with no photo to upload in the first place',
  DB.googleFeedPhotosNotOnShop([]), 1);

/* A product reaches the feed by CATEGORY as well as by its own tick, so the
   count has to walk the same two doors the feed walks. */
addProduct({ item: '1004', name: 'Tums Chewy Bites', category: 'Antacids', google: false, shop: false });
eq('a category product is invisible until that category is ticked',
  DB.googleFeedPhotosNotOnShop([]), 1);
eq('and counted once it is', DB.googleFeedPhotosNotOnShop(['Antacids']), 2);
eq('a category nobody ticked is still ignored',
  DB.googleFeedPhotosNotOnShop(['Vitamins']), 1);
eq('a blank or repeated category cannot change the answer',
  DB.googleFeedPhotosNotOnShop(['Antacids', 'Antacids', '', '  ', null]), 2);

/* Counting a product the owner CANNOT tick would be advice they cannot act
   on, so the rule is asked of canSyncShopProduct rather than rewritten. */
const FEED = ['Antacids'];   // the ticked category, plus whatever is ticked on its own
eq('the feed as ticked so far holds two uploadable photos the shop lacks',
  DB.googleFeedPhotosNotOnShop(FEED), 2);
addProduct({ item: '1005', name: 'Amoxicillin 500mg', din: '02241497', google: true, shop: false });
eq('a DIN product is left out — it can never be shop-synced', DB.googleFeedPhotosNotOnShop(FEED), 2);
addProduct({ item: '1006', name: 'Discontinued Cream', status: 'D', google: true, shop: false });
eq('and so is a discontinued one, which never reaches the feed either',
  DB.googleFeedPhotosNotOnShop(FEED), 2);
addProduct({ item: '1007', name: 'Codeine Syrup', flag: 'btc', google: true, shop: false });
eq('a behind-the-counter product is left out too',
  DB.googleFeedPhotosNotOnShop(FEED), 2);
check('the count really defers to canSyncShopProduct rather than copying it',
  /canSyncShopProduct\(product, source\)/.test(dbSrc.slice(dbSrc.indexOf('function googleFeedPhotosNotOnShop'))));

/* Ticking the product for the shop is the fix, so it must clear the count. */
run('UPDATE products SET sync_to_shop=1 WHERE mckesson_item_no=?', ['1001']);
eq('ticking it for Website shop clears it from the count', DB.googleFeedPhotosNotOnShop(['Antacids']), 1);

/* gotcha 21: one query per table, never one per product. */
for (let i = 0; i < 200; i++) addProduct({ item: `9${i}`, name: `BULK ${i}`, google: true, shop: false });
let queries = 0;
const counting = new Function('all', 'get', 'run', 'WebcatParser', normDin + photoSql + block +
  '; return { googleFeedPhotosNotOnShop };')(
  (sql, p) => { queries++; return all(sql, p); }, get, run, WebcatParser);
const bulk = counting.googleFeedPhotosNotOnShop(['Antacids']);
eq('200 more products are still two queries, not two hundred', queries, 2);
check(`and the count is right (${bulk})`, bulk === 201);

/* ═══ 2. the warning ══════════════════════════════════════════════════════ */
console.log('\n2. the warning fires on a real drop, and on nothing else');

const healthBlock = slice(healthSrc,
  "    if (c.google_merchant_id || c.google_feed_enabled === 'true') {",
  "    if (c.auto_backup_enabled !== 'true')", 'google health');
check('the lifted health block compiles', (() => {
  try { new Function('c', 'add', 'DB', 'window', 'GoogleFeed', healthBlock); return true; }
  catch (_) { return false; }
})());

const runHealth = (cfg, status, gapCount) => {
  const out = [];
  const add = (tab, level, msg, field) => out.push({ tab, level, msg, field });
  const fakeGF = { syncStatus: () => status };
  new Function('c', 'add', 'DB', 'window', 'GoogleFeed', healthBlock)(
    cfg, add,
    { getGoogleSelectedProducts: () => [], googleFeedPhotosNotOnShop: () => gapCount },
    { GoogleFeed: fakeGF }, fakeGF);
  return out.filter(i => i.field === '#gf-image');
};
const ON = { google_feed_enabled: 'true', google_store_code: 'A2B4',
  google_feed_categories: '["Antacids"]', google_feed_route: 'merchant' };

eq('a build that dropped nothing says nothing', runHealth(ON, { photoUnreachable: 0 }, 5).length, 0);
eq('a feed that has never been built says nothing', runHealth(ON, {}, 5).length, 0);
/* THE POINT OF THE WHOLE RELEASE: the opt-in mismatch alone is not a fault.
   The photo address is a template that may point anywhere, so warning on it
   would light the badge for ever on a perfectly good setup (gotcha 11). */
eq('products not ticked for Website shop are NOT on their own a warning',
  runHealth(ON, { photoUnreachable: 0 }, 12).length, 0);

const dropped = runHealth(ON, { photoUnreachable: 6 }, 4);
eq('a build that dropped six photos warns once', dropped.length, 1);
eq('and it is a warn, which is what the badge counts', dropped[0].level, 'warn');
check('it says how many were left out', /6 products were left out/.test(dropped[0].msg));
check('it names the cause in the owner\'s words', /photo address did not load/.test(dropped[0].msg));
check('it offers the Website shop tick as the fix, with its own count',
  /4 products in the feed are not ticked for Website shop/.test(dropped[0].msg));
check('and says why that matters rather than just naming a setting',
  /only thing that uploads a photo/.test(dropped[0].msg));
eq('Fix → lands on the photo address field', dropped[0].field, '#gf-image');
check('that field really exists on the page', /id="gf-image"/.test(setSrc));

const one = runHealth(ON, { photoUnreachable: 1 }, 1);
check('one product reads as one, not "1 products were"', /1 product was left out/.test(one[0].msg));
check('and so does one shop tick', /1 product in the feed is not ticked/.test(one[0].msg));

const noGap = runHealth(ON, { photoUnreachable: 3 }, 0);
check('with nothing to tick, the warning does not invent a fix',
  /3 products were left out/.test(noGap[0].msg) && !/Website shop/.test(noGap[0].msg));

eq('a pharmacy that has never touched Google is left alone',
  runHealth({}, { photoUnreachable: 6 }, 4).length, 0);
eq('junk in the stored status is not read as a drop',
  runHealth(ON, { photoUnreachable: 'lots' }, 4).length, 0);
/* An older build has no GoogleFeed on window at the moment check() runs. */
check('a missing GoogleFeed does not throw', (() => {
  try {
    const out = [];
    new Function('c', 'add', 'DB', 'window', healthBlock)(
      ON, (t, l, m, f) => out.push({ f }),
      { getGoogleSelectedProducts: () => [], googleFeedPhotosNotOnShop: () => 2 }, {});
    return out.filter(i => i.f === '#gf-image').length === 0;
  } catch (_) { return false; }
})());

/* ═══ 3. the status the warning reads ═════════════════════════════════════ */
console.log('\n3. the counts survive the sync that follows the build');

const statusBlock = slice(feedSrc, "  const SYNC_STATUS_KEY", '  let syncing = false;', 'status');
let store = {};
const GF = new Function('localStorage', statusBlock + '; return { syncStatus, recordStatus };')({
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
});

eq('an unwritten status reads as empty', GF.syncStatus(), {});
GF.recordStatus({ lastBuild: 111, photoUnreachable: 6, linkUnreachable: 8 });
eq('the build records what the address check found',
  GF.syncStatus(), { lastBuild: 111, photoUnreachable: 6, linkUnreachable: 8 });

/* THE CLOBBER. syncNow calls runNow, so writing the whole blob would wipe
   the counts recorded moments earlier and the badge would never light. */
GF.recordStatus({ error: '', lastSuccess: 222 });
eq('the upload result merges in and leaves the counts alone',
  GF.syncStatus(),
  { lastBuild: 111, photoUnreachable: 6, linkUnreachable: 8, error: '', lastSuccess: 222 });
GF.recordStatus({ lastBuild: 333, photoUnreachable: 0, linkUnreachable: 0 });
eq('a later clean build clears the counts and keeps the upload result',
  GF.syncStatus(),
  { lastBuild: 333, photoUnreachable: 0, linkUnreachable: 0, error: '', lastSuccess: 222 });

store = {};
const broken = new Function('localStorage', statusBlock + '; return { syncStatus, recordStatus };')({
  getItem: () => null,
  setItem: () => { throw new Error('QuotaExceededError'); },
});
check('a store that refuses the write does not fail the feed build',
  (() => { try { broken.recordStatus({ photoUnreachable: 1 }); return true; } catch (_) { return false; } })());

/* The DAILY build calls runNow directly when the SFTP upload is off, so a
   status written only in syncNow would miss the run that matters. */
const schedSrc = fs.readFileSync(path.join(ROOT, 'js/utils/scheduler.js'), 'utf8');
check('the scheduler really can reach runNow without syncNow',
  /upload \? await GoogleFeed\.syncNow\(\) : await GoogleFeed\.runNow\(\)/.test(schedSrc));
const runNowBody = slice(feedSrc, '  async function runNow', '  const SYNC_STATUS_KEY', 'runNow');
check('so runNow is where the counts are recorded', /recordStatus\(\{/.test(runNowBody));
check('and it records both counts and when',
  /photoUnreachable:/.test(runNowBody) && /linkUnreachable:/.test(runNowBody) && /lastBuild:/.test(runNowBody));
const syncNowBody = slice(feedSrc, '  async function syncNow', '  return {\n    INVENTORY_COLUMNS', 'syncNow');
check('syncNow no longer writes the blob behind recordStatus\'s back',
  !/setItem/.test(syncNowBody) && /recordStatus\(\{ error, lastSuccess \}\)/.test(syncNowBody));
check('nothing else in the feed writes the key directly',
  (feedSrc.match(/localStorage\.setItem/g) || []).length === 1);

/* ═══ 4. the page says it too ═════════════════════════════════════════════ */
console.log('\n4. the page carries the same count');

const pageSlice = slice(setSrc, 'async _renderGoogleFeed', 'Product page address', 'Google feed page');
check('the page asks the same DB helper, keeping no second count of its own',
  /DB\.googleFeedPhotosNotOnShop\(picked\)/.test(pageSlice));
check('and shows it beside the Website shop explanation',
  /not ticked for Website shop/.test(pageSlice) && /shopGap \?/.test(pageSlice));
check('an older DB without the helper renders rather than throwing',
  /DB\.googleFeedPhotosNotOnShop \? DB\.googleFeedPhotosNotOnShop\(picked\) : 0/.test(pageSlice));

/* The browse filter and the count must agree about what "has a photo" means. */
check('"has a photo" is defined once and shared',
  (dbSrc.match(/function _hasPhotoSql/g) || []).length === 1 &&
  (dbSrc.match(/_hasPhotoSql\(/g) || []).length === 3);
check('and no second copy of the photo EXISTS clause survives',
  (dbSrc.match(/FROM product_photos AS photo/g) || []).length === 1);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exitCode = failed ? 1 : 0;
})();
