/* tests/btc-flag.test.js — a shelf location is a shelf location (2.1.63).
 *
 * Before schedule_flag existed, a product was marked behind-the-counter by
 * typing BTC into its shelf location or CTRL into its notes, and THREE files
 * tested that text for themselves. A pharmacy whose behind-the-counter shelf
 * is simply called "BTC" therefore had those products refused by the handheld
 * outright, and could not type the location in the first place.
 *
 * The markers are now converted once into a real flag, and nothing reads the
 * text as a flag afterwards.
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
const DB_SRC = read('js/db.js');
const APP = read('js/app.js');
const POS = read('js/screens/pos.js');

const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

async function freshDb() {
  const DB = vm.runInNewContext(DB_SRC + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: f => path.join(ROOT, 'lib', f) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1, clearTimeout() {},
    WebcatParser, localISOStr: () => '2026-12-07T09:00:00',
  });
  await DB.init();
  return DB;
}

/* The REAL migration, lifted by text and run against a database that already
   holds the legacy rows — which is the only situation it exists for, and one
   a fresh init() can never reach. */
function liftMigration() {
  const start = DB_SRC.indexOf("if (!get(`SELECT 1 FROM audit_log WHERE event_type='BTC_FLAG_MIGRATION'`))");
  assert.ok(start > 0, 'the behind-the-counter migration moved — this test is pinned to it');
  const end = DB_SRC.indexOf('    _persist();', start);
  assert.ok(end > start, 'could not find the end of the migration block');
  const block = DB_SRC.slice(start, end);
  assert.ok(/schedule_flag='btc'/.test(block) && /BTC_FLAG_MIGRATION/.test(block),
    'the lifted text is the migration');
  return block;
}

/* Run it against a live DB by handing it that DB's own helpers. */
function runMigration(DB) {
  const fn = new Function('get', 'all', 'run', '_inTransaction', 'logEvent', liftMigration());
  fn(DB.get, DB.all, DB.run,
     (body) => { DB.run('BEGIN'); try { body(); DB.run('COMMIT'); }
                 catch (e) { try { DB.run('ROLLBACK'); } catch (_) {} throw e; } },
     (pin, type, desc) => DB.run(
       `INSERT INTO audit_log(event_time,staff_pin,event_type,description) VALUES('2026-12-07T09:00:00',?,?,?)`,
       [pin, type, desc]));
}

const CASES = [
  ['012345678905', null,            'no location',       false],
  ['012345678912', 'Aisle 3',       'an ordinary aisle', false],
  ['012345678929', 'BTC',           'the BTC shelf',     true],
  ['012345678936', 'BTC 2',         'BTC with a number', true],
  ['012345678943', 'btc shelf',     'lower case btc',    true],
  ['012345678950', 'Behind counter','spelled out',       false],
  ['012345678967', 'ABTCD',         'BTC inside a word', false],
];

/* An install UPGRADING to this release: it has products, and it has not run
   the migration. A fresh init() on an empty database runs it immediately and
   writes the marker (correctly — there is nothing to convert), so the marker
   is cleared here to put the database back in the state the migration exists
   for. Without this the lifted block finds its own marker and does nothing,
   which is exactly how this test first "passed" nothing. */
function seed(DB) {
  DB.run(`DELETE FROM audit_log WHERE event_type='BTC_FLAG_MIGRATION'`);
  CASES.forEach(([upc, location], i) => DB.run(`INSERT INTO products
    (mckesson_item_no, description, upc_unit, product_status, qty_on_hand, qty_threshold,
     suggested_retail, regular_unit_price, unit_cost, location)
    VALUES (?,?,?,'A',20,5,12,4,7,?)`, [String(900 + i), 'Item ' + i, upc, location]));
  DB.run(`INSERT INTO custom_products (description, upc, price, notes)
          VALUES ('Custom', '012345678974', 5, 'CTRL item')`);
}

test('the legacy text becomes a real flag, for exactly the products it used to restrict', async () => {
  const DB = await freshDb();
  seed(DB);
  runMigration(DB);

  for (const [upc, location, label, restricted] of CASES) {
    const flag = DB.get('SELECT schedule_flag f FROM products WHERE upc_unit=?', [upc]).f;
    assert.equal(flag, restricted ? 'btc' : null,
      `${label} (${location}) should ${restricted ? '' : 'NOT '}be flagged`);
  }
  /* LIKE '%BTC%' has no word boundary, so the candidate query alone would have
     caught ABTCD. The re-check against the original patterns is what keeps the
     set identical to what the old code restricted. */
  assert.equal(DB.get(`SELECT schedule_flag f FROM products WHERE upc_unit='012345678967'`).f, null,
    'a product the old rule never restricted must not become restricted now');
  assert.equal(DB.get(`SELECT schedule_flag f FROM custom_products WHERE upc='012345678974'`).f, 'btc',
    'CTRL in the notes of a custom product is converted too');
});

test('it is the less strict tier, and it never clears a flag somebody set', async () => {
  const DB = await freshDb();
  DB.run(`DELETE FROM audit_log WHERE event_type='BTC_FLAG_MIGRATION'`);
  DB.run(`INSERT INTO products (mckesson_item_no, description, upc_unit, product_status,
          location, schedule_flag) VALUES ('950','Already strict','012345678981','A','BTC','btc_ctrl')`);
  DB.run(`INSERT INTO custom_products (description, upc, price, location, schedule_flag)
          VALUES ('Cleared','012345678998',5,'BTC','')`);
  runMigration(DB);

  assert.equal(DB.get(`SELECT schedule_flag f FROM products WHERE upc_unit='012345678981'`).f, 'btc_ctrl',
    'a stricter tier already set is left alone — never downgraded');
  assert.equal(DB.get(`SELECT schedule_flag f FROM custom_products WHERE upc='012345678998'`).f, 'btc',
    'an empty flag counts as unset, so a legacy row still gets one');
});

test('it runs once — its own audit row is the marker', async () => {
  const DB = await freshDb();
  seed(DB);
  runMigration(DB);
  const rows = () => DB.all(`SELECT description FROM audit_log WHERE event_type='BTC_FLAG_MIGRATION'`);
  assert.equal(rows().length, 1, 'one audit row');
  /* Three catalog rows by location, plus the custom product by its notes. */
  assert.match(rows()[0].description, /4 product\(s\)/,
    'and it says how many were converted, so the change is readable afterwards');

  /* An Admin clearing a flag afterwards must keep that decision. */
  DB.run(`UPDATE products SET schedule_flag=NULL WHERE upc_unit='012345678929'`);
  runMigration(DB);
  assert.equal(rows().length, 1, 'a second run does nothing at all');
  assert.equal(DB.get(`SELECT schedule_flag f FROM products WHERE upc_unit='012345678929'`).f, null,
    'the cleared flag stays cleared');
});

test('a NEW install runs it at first launch and has nothing to convert', async () => {
  const DB = await freshDb();
  const rows = DB.all(`SELECT description FROM audit_log WHERE event_type='BTC_FLAG_MIGRATION'`);
  assert.equal(rows.length, 1, 'init() runs it once on a brand-new database');
  assert.match(rows[0].description, /0 product\(s\)/, 'with nothing to convert');
});

test('the handheld no longer refuses a product for its shelf name', async () => {
  const DB = await freshDb();
  seed(DB);
  /* Before the migration the text means nothing, so every one of these is
     ordinary retail — which is the whole point: a shelf name is a shelf name. */
  for (const [upc, location, label] of CASES) {
    assert.equal(DB.getHandheldProductPage(upc).availability, 'available',
      `${label} (${location}) must be reachable from the handheld`);
  }
  const page = DB.getHandheldProductPage('012345678929');
  assert.equal(page.fields.location, 'BTC', 'and the location it shows is the one on the product');
  assert.ok('qty_threshold' in page.fields, 'with the low-stock threshold beside it');
});

test('a real flag still keeps the handheld out', async () => {
  const DB = await freshDb();
  seed(DB);
  runMigration(DB);
  assert.equal(DB.getHandheldProductPage('012345678929').availability, 'unavailable',
    'once converted, the product is restricted by its FLAG — the protection is not lost');
  assert.equal(DB.getHandheldProductPage('012345678912').availability, 'available',
    'and an ordinary product is untouched');
});

test('no file reads the shelf location or the notes as a flag any more', () => {
  for (const [name, src] of [['db.js', DB_SRC], ['app.js', APP], ['pos.js', POS]]) {
    const code = stripComments(src);
    const hits = (code.match(/\/\\bBTC\\b\/i\.test|\/CTRL\/i\.test/g) || []);
    if (name === 'db.js') {
      /* db.js keeps exactly the two inside the migration, which is the one
         place allowed to read the legacy text — and only once. */
      assert.equal(hits.length, 2, 'db.js reads the legacy text only in the migration');
      const mig = liftMigration();
      assert.equal((mig.match(/\/\\bBTC\\b\/i\.test|\/CTRL\/i\.test/g) || []).length, 2,
        'and both of them are inside it');
    } else {
      assert.equal(hits.length, 0, `${name} must not test the text`);
    }
  }
});

test('the save path stops refusing a shelf location, and says what is actually wrong', () => {
  const code = stripComments(APP);
  const start = code.indexOf("action === 'product-save'");
  const block = code.slice(start, code.indexOf("action !== 'count'", start));
  assert.ok(block.length > 400, 'the lifted block is the save handler');

  assert.ok(!/Restricted products must be managed in the POS/.test(block),
    'the lumped message is gone');
  assert.ok(/Enter a product name\./.test(block), 'a missing name says so');
  assert.ok(/sale dates as YYYY-MM-DD/.test(block), 'a bad date says so');
  assert.ok(/sale end date is before the sale start date/.test(block), 'and so does the ordering');
  /* The phone shows the server's error text verbatim (InventoryConnection
     throws ResponseException with it), so these ARE what staff read. */
  assert.ok(block.includes("'location'"), 'location is still an accepted field');
  assert.ok(!/schedule_flag/.test(block),
    'and schedule_flag is still absent from the allow-list, so the phone cannot set it');
});
