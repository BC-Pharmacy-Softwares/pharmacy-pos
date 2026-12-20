const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');
const WebcatParser = require('../js/parsers/webcat.js');

test('shop retries acknowledgment without repeating the sale and hides opted-out products', async () => {
  const dbSource = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
  const DB = vm.runInNewContext(dbSource + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: filename => path.join(__dirname, '../lib', filename) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    WebcatParser,
    localDateStr: () => '2026-12-04',
    localISOStr: () => '2026-12-04T12:00:00',
  });
  const sql = await DB.init();
  try {
    DB.run(`INSERT INTO products (description, product_status, qty_on_hand, suggested_retail, regular_unit_price)
      VALUES ('Shop product', 'A', 10, 4, 2), ('Controlled product', 'A', 8, 5, 3)`);
    DB.run("UPDATE products SET narcotic_indicator='C' WHERE product_id=2");
    assert.equal(DB.setShopProduct('catalog', 1, true), true);
    assert.equal(DB.setShopProduct('catalog', 2, true), false);
    const order = {
      id: 'order-1', order_no: 'A123', created_at: '2026-12-04T12:30:00Z', status: 'paid',
      fulfillment: 'pickup', subtotal_cents: 1000, discount_cents: 100, shipping_cents: 200,
      tax_cents: 55, total_cents: 1155, clover_payment_id: 'payment-1', last4: '4242',
      lines: [
        { pos_source: 'catalog', pos_id: 1, name: 'Shop product', qty: 2, unit_cents: 400, gst: true },
        { pos_id: null, name: 'Website item', qty: 1, unit_cents: 200, gst: true },
      ],
    };
    const requests = [];
    let failAck = true;
    let acked = false;
    const api = { shopRequest: async (url, key, action, body) => {
      assert.equal(url, 'https://www.pill4.me');
      assert.equal(key, 'test-key');
      requests.push({ action, body });
      if (action === 'orders') return { data: { orders: acked ? [] : [order] } };
      if (action === 'ack') {
        assert.deepEqual([...body.ids], [order.id]);
        if (failAck) return { error: 'Acknowledgment timed out.' };
        acked = true;
      }
      return { data: { ok: true } };
    } };
    DB.flush = async () => true;
    const storage = new Map();
    const syncSource = fs.readFileSync(path.join(__dirname, '../js/utils/shop-sync.js'), 'utf8');
    const ShopSync = vm.runInNewContext(syncSource + '\nShopSync;', {
      DB, URL, Event, console: { warn() {} },
      Config: { getAll: async () => ({ shop_enabled: false, shop_key: 'test-key' }) },
      localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
      window: { electronAPI: api, dispatchEvent() {} },
    });
    await ShopSync.run();
    assert.equal(requests.length, 0);
    assert.equal((await ShopSync.run({ manual: true })).ok, false);
    assert.deepEqual(requests.map(result => result.action), ['orders', 'ack']);
    assert.equal(DB.get('SELECT qty_on_hand FROM products WHERE product_id=1').qty_on_hand, 8);

    failAck = false;
    assert.equal((await ShopSync.run({ manual: true })).ok, true);
    assert.deepEqual(requests.slice(2).map(result => result.action), ['orders', 'ack', 'orders', 'products']);
    assert.equal(DB.get('SELECT qty_on_hand FROM products WHERE product_id=1').qty_on_hand, 8);
    assert.equal(DB.get('SELECT COUNT(*) AS count FROM transactions').count, 1);
    assert.equal(DB.get('SELECT COUNT(*) AS count FROM transaction_items').count, 4);
    assert.equal(DB.get("SELECT amount FROM payments WHERE method='ONLINE' AND clover_payment_id='payment-1'").amount, 11.55);
    const outgoing = requests.at(-1).body.items[0];
    assert.equal(outgoing.price_cents, 400);
    assert.equal(outgoing.qty_on_hand, 8);

    DB.setShopProduct('catalog', 1, false);
    assert.equal((await ShopSync.run({ manual: true })).ok, true);
    assert.equal(JSON.stringify(requests.at(-1).body.items), '[{"source":"catalog","id":1,"sync":false}]');
    await ShopSync.run({ manual: true });
    assert.equal(requests.at(-1).action, 'orders');
  } finally {
    sql.close();
  }
});

/* ── 2.1.46 ────────────────────────────────────────────────────────────────
   Product photos on the website, and the 30-second check-in that lets the
   website's own Sync now button start a cycle here.

   The two things most worth pinning: a photo that will not upload must never
   fail the sync it rides on (the website re-asks until it lands), and a
   check-in that cannot reach the website must do nothing at all — no popup,
   no saved sync status, nothing that can stop the till.                    */

const crypto = require('node:crypto');

function loadDb() {
  const dbSource = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
  return vm.runInNewContext(dbSource + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: filename => path.join(__dirname, '../lib', filename) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    WebcatParser,
    crypto: crypto.webcrypto,
    TextEncoder,
    localDateStr: () => '2026-12-04',
    localISOStr: () => '2026-12-04T12:00:00',
  });
}

function loadSync(DB, api, { config = {}, photo } = {}) {
  const storage = new Map();
  const events = [];
  const syncSource = fs.readFileSync(path.join(__dirname, '../js/utils/shop-sync.js'), 'utf8');
  const ShopSync = vm.runInNewContext(syncSource + '\nShopSync;', {
    DB, URL, Event, console: { warn() {} },
    Photo: photo || { MAX_CHARS: 280000, recompress: async () => { throw new Error('not expected'); } },
    Config: { getAll: async () => ({ shop_key: 'test-key', ...config }) },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    setInterval: () => 1,
    window: { electronAPI: api, dispatchEvent: event => events.push(event.type) },
  });
  return { ShopSync, storage, events };
}

const PHOTO = '/9j/' + 'A'.repeat(60);
const PHOTO_HASH = crypto.createHash('sha256').update(PHOTO).digest('hex');

async function seedShop(DB) {
  DB.run(`INSERT INTO products (description, product_status, qty_on_hand, suggested_retail, regular_unit_price)
    VALUES ('With photo', 'A', 5, 4, 2), ('No photo', 'A', 5, 4, 2), ('Dropped', 'A', 5, 4, 2)`);
  assert.equal(DB.setShopProduct('catalog', 1, true), true);
  assert.equal(DB.setShopProduct('catalog', 2, true), true);
  assert.equal(DB.setShopProduct('catalog', 3, true), true);
  DB.run('INSERT INTO product_photos VALUES (?,?,?)', ['catalog', 1, PHOTO]);
  DB.flush = async () => true;
}

test('a product carries the hash of its stored photo, and nothing else', async () => {
  const DB = loadDb();
  const sql = await DB.init();
  try {
    await seedShop(DB);
    const items = await DB.getShopProducts('https://www.pill4.me');
    const withPhoto = items.find(item => item.id === 1);
    const without = items.find(item => item.id === 2);
    // The hash the website compares against is the SHA-256 of the stored base64.
    assert.equal(withPhoto.photo_hash, PHOTO_HASH);
    assert.equal(PHOTO_HASH.length, 64);
    // Null is a value the website acts on — it removes the POS photo — so a
    // product with no photo must say null and never leave the field out.
    assert.equal(without.photo_hash, null);
    assert.equal('photo_hash' in without, true);
    // Rotating the photo changes the hash; re-reading an unchanged one does not.
    assert.equal((await DB.productPhotoHash('catalog', 1)), PHOTO_HASH);
    DB.run('UPDATE product_photos SET jpeg=? WHERE source=? AND product_id=?', [PHOTO + 'B', 'catalog', 1]);
    assert.notEqual(await DB.productPhotoHash('catalog', 1), PHOTO_HASH);
    DB.run('DELETE FROM product_photos WHERE source=? AND product_id=?', ['catalog', 1]);
    assert.equal(await DB.productPhotoHash('catalog', 1), null);

    // A listing being withdrawn carries no photo field at all: leaving photo_hash
    // out tells the website to leave the photos it has alone.
    DB.run('INSERT INTO product_photos VALUES (?,?,?)', ['catalog', 1, PHOTO]);
    DB.rememberShopListings('https://www.pill4.me',
      [{ source: 'catalog', id: 3, sync: true }], false);
    DB.setShopProduct('catalog', 3, false);
    const hidden = (await DB.getShopProducts('https://www.pill4.me')).find(item => item.sync === false);
    assert.equal(hidden.id, 3);
    assert.equal('photo_hash' in hidden, false);
  } finally {
    sql.close();
  }
});

test('photos the website asks for are uploaded, and a bad one never fails the sync', async () => {
  const DB = loadDb();
  const sql = await DB.init();
  try {
    await seedShop(DB);
    let needed = [{ source: 'catalog', id: 1 }];
    let photoReply = { ok: true, url: 'https://www.pill4.me/img/1.jpg' };
    let vanish = false;
    const sent = [];
    const api = { shopRequest: async (url, key, action, body) => {
      if (action === 'orders') return { data: { orders: [] } };
      if (action === 'products') {
        if (vanish) DB.run('DELETE FROM product_photos WHERE source=? AND product_id=?', ['catalog', 1]);
        return { data: { ok: true, need_photos: needed } };
      }
      if (action === 'photo') {
        sent.push(body);
        if (photoReply instanceof Error) return { error: photoReply.message };
        return { data: photoReply };
      }
      return { data: { ok: true } };
    } };
    const { ShopSync, storage } = loadSync(DB, api);

    let result = await ShopSync.run({ manual: true });
    assert.equal(result.ok, true);
    assert.equal(sent.length, 1);
    // The body is exactly what the endpoint documents, and the hash is the one
    // already sent with the product — not one recomputed at upload time, which
    // could describe a different photo.
    assert.deepEqual(Object.keys(sent[0]).sort(), ['id', 'jpeg', 'photo_hash', 'source']);
    assert.equal(sent[0].source, 'catalog');
    assert.equal(sent[0].id, 1);
    assert.equal(sent[0].photo_hash, PHOTO_HASH);
    assert.equal(sent[0].jpeg, PHOTO);
    assert.match(result.message, /1 photo uploaded, 0 failed\./);

    // "Already there" is a success, not a failure.
    photoReply = { ok: true, unchanged: true };
    result = await ShopSync.run({ manual: true });
    assert.match(result.message, /1 photo uploaded, 0 failed\./);

    // A refused photo is counted and shown, and the sync still succeeds —
    // the website asks again next cycle, so nothing here has to remember it.
    photoReply = new Error('Website photo request failed (HTTP 413).');
    result = await ShopSync.run({ manual: true });
    assert.equal(result.ok, true);
    assert.match(result.message, /0 photos uploaded, 1 failed\./);
    assert.equal(JSON.parse(storage.get('pos_shop_sync_status')).ok, true);

    // A reply that is not ok is a failure even with HTTP 200.
    photoReply = { ok: false };
    result = await ShopSync.run({ manual: true });
    assert.match(result.message, /0 photos uploaded, 1 failed\./);

    // The same photo named twice in one cycle is sent once.
    photoReply = { ok: true };
    needed = [{ source: 'catalog', id: 1 }, { source: 'catalog', id: 1 }];
    sent.length = 0;
    result = await ShopSync.run({ manual: true });
    assert.equal(sent.length, 1);
    assert.match(result.message, /1 photo uploaded, 0 failed\./);

    // A photo the website asks for that this cycle never offered is not ours to
    // answer, and must not be counted as a failure for ever.
    needed = [{ source: 'catalog', id: 2 }, { source: 'custom', id: 99 }, null];
    sent.length = 0;
    result = await ShopSync.run({ manual: true });
    assert.equal(sent.length, 0);
    assert.equal(result.ok, true);
    assert.equal(/uploaded/.test(result.message), false);

    // Nothing asked for means nothing said about photos.
    needed = [];
    result = await ShopSync.run({ manual: true });
    assert.equal(/uploaded/.test(result.message), false);
    assert.match(result.message, /products sent/);

    // The photo disappearing between the product batch and the upload is a
    // counted failure, not a silent skip and not a thrown sync. Deleted from
    // inside the products reply, which is exactly when that race happens.
    needed = [{ source: 'catalog', id: 1 }];
    sent.length = 0;
    vanish = true;
    result = await ShopSync.run({ manual: true });
    assert.equal(sent.length, 0);
    assert.equal(result.ok, true);
    assert.match(result.message, /0 photos uploaded, 1 failed\./);
    assert.equal(await DB.productPhotoHash('catalog', 1), null);
  } finally {
    sql.close();
  }
});

test('an oversized photo is re-compressed before it is sent, under the one photo rule', async () => {
  const DB = loadDb();
  const sql = await DB.init();
  try {
    DB.run(`INSERT INTO products (description, product_status, qty_on_hand, suggested_retail, regular_unit_price)
      VALUES ('Huge photo', 'A', 5, 4, 2)`);
    DB.setShopProduct('catalog', 1, true);
    const huge = '/9j/' + 'A'.repeat(300000);
    DB.run('INSERT INTO product_photos VALUES (?,?,?)', ['catalog', 1, huge]);
    DB.flush = async () => true;
    const hugeHash = crypto.createHash('sha256').update(huge).digest('hex');
    const sent = [];
    const api = { shopRequest: async (url, key, action, body) => {
      if (action === 'orders') return { data: { orders: [] } };
      if (action === 'products') return { data: { ok: true, need_photos: [{ source: 'catalog', id: 1 }] } };
      if (action === 'photo') sent.push(body);
      return { data: { ok: true } };
    } };
    let asked = null;
    const { ShopSync } = loadSync(DB, api, { photo: { MAX_CHARS: 280000,
      recompress: async jpeg => { asked = jpeg; return '/9j/small'; } } });
    const result = await ShopSync.run({ manual: true });
    assert.equal(asked, huge);
    assert.equal(sent[0].jpeg, '/9j/small');
    // The hash stays the one the product carried, so the website does not ask
    // again for a photo it has just been given.
    assert.equal(sent[0].photo_hash, hugeHash);
    assert.match(result.message, /1 photo uploaded, 0 failed\./);
  } finally {
    sql.close();
  }
});

test('the website can start a sync, and a failed check-in is a non-event', async () => {
  const DB = loadDb();
  const sql = await DB.init();
  try {
    await seedShop(DB);
    let sync = false;
    let pollFails = false;
    const actions = [];
    const api = { shopRequest: async (url, key, action) => {
      actions.push(action);
      if (action === 'poll') {
        return pollFails ? { error: 'Website poll request failed (HTTP 500).' } : { data: { sync } };
      }
      if (action === 'orders') return { data: { orders: [] } };
      return { data: { ok: true } };
    } };
    // The five-minute schedule is OFF: the website's button must still work.
    const { ShopSync, storage, events } = loadSync(DB, api, { config: { shop_enabled: false } });

    assert.equal(ShopSync.CHECK_IN_MS, 30000);
    let seen = await ShopSync.checkIn();
    assert.deepEqual(actions, ['poll']);
    assert.equal(seen.ok, true);
    assert.equal(storage.has('pos_shop_sync_status'), false);  // sync: false does nothing at all

    sync = true;
    await ShopSync.checkIn();
    assert.deepEqual(actions.slice(1), ['poll', 'orders', 'products']);
    assert.equal(JSON.parse(storage.get('pos_shop_sync_status')).ok, true);

    // A failed check-in writes no sync status, throws nothing, and is reported
    // only where somebody has gone looking for it.
    pollFails = true;
    storage.delete('pos_shop_sync_status');
    actions.length = 0;
    seen = await ShopSync.checkIn();
    assert.equal(seen.ok, false);
    assert.match(seen.message, /HTTP 500/);
    assert.deepEqual(actions, ['poll']);
    assert.equal(storage.has('pos_shop_sync_status'), false);
    assert.equal(ShopSync.lastCheckIn().ok, false);
    // The Settings line is refreshed when reachability changes, not twice a minute.
    const before = events.length;
    await ShopSync.checkIn();
    assert.equal(events.length, before);

    // No key saved: the POS does not call the website at all.
    const quiet = loadSync(DB, api, { config: { shop_key: undefined } });
    actions.length = 0;
    assert.equal(await quiet.ShopSync.checkIn(), null);
    assert.deepEqual(actions, []);
  } finally {
    sql.close();
  }
});

test('a website request that lands mid-sync queues exactly one more cycle', async () => {
  const DB = loadDb();
  const sql = await DB.init();
  try {
    await seedShop(DB);
    const actions = [];
    let release;
    let hold = null;
    const api = { shopRequest: async (url, key, action) => {
      actions.push(action);
      if (action === 'orders') {
        if (hold) { const wait = hold; hold = null; await wait; }
        return { data: { orders: [] } };
      }
      if (action === 'poll') return { data: { sync: true } };
      return { data: { ok: true } };
    } };
    const { ShopSync } = loadSync(DB, api, { config: { shop_enabled: true } });

    hold = new Promise(resolve => { release = resolve; });
    const inFlight = ShopSync.run({ manual: true });
    await new Promise(setImmediate);
    assert.deepEqual(actions, ['orders']);

    // Two check-ins arrive while that sync is still going.
    const first = ShopSync.checkIn();
    await new Promise(setImmediate);
    const second = ShopSync.requestSync();
    await new Promise(setImmediate);
    assert.deepEqual(actions, ['orders', 'poll']);   // no second cycle started

    release();
    await Promise.all([inFlight, first, second]);
    // The queued cycle is drained by the finishing run and is nobody's promise
    // to await, so settle the event loop before reading what it did.
    for (let tick = 0; tick < 50; tick++) await new Promise(setImmediate);
    // Exactly ONE more cycle, however many times it was asked for while busy.
    assert.deepEqual(actions, ['orders', 'poll', 'products', 'orders', 'products']);
  } finally {
    sql.close();
  }
});

test('the photo rules live in one place and the sync is wired to use them', () => {
  const photoSource = fs.readFileSync(path.join(__dirname, '../js/utils/photo.js'), 'utf8');
  const Photo = vm.runInNewContext(photoSource + '\nPhoto;', {});
  assert.equal(Photo.MAX_CHARS, 280000);
  assert.deepEqual([...Photo.QUALITIES], [0.9, 0.8, 0.7, 0.6, 0.45]);
  // The ladder stops at the first quality that fits, highest first.
  const asked = [];
  const canvas = { toDataURL: (type, quality) => { asked.push(quality); return 'x,' + 'j'.repeat(quality > 0.75 ? 400 : 10); } };
  assert.equal(Photo.encode(canvas, 100), 'j'.repeat(10));
  assert.deepEqual(asked, [0.9, 0.8, 0.7]);
  assert.equal(Photo.encode(canvas, 1000), 'j'.repeat(400));
  // Nothing oversized is ever returned — it throws instead.
  assert.throws(() => Photo.encode({ toDataURL: () => 'x,' + 'j'.repeat(400) }, 10), /storage limit/);

  const strip = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const settings = strip(fs.readFileSync(path.join(__dirname, '../js/screens/settings.js'), 'utf8'));
  assert.match(settings, /Photo\.encode\(canvas\)/);
  assert.equal(settings.includes('Photo.encode'), true);
  // One quality ladder and one size cap in the app, not three copies of them.
  assert.equal(settings.includes('280000'), false);
  assert.equal(settings.includes('0.45'), false);
  assert.equal(settings.includes("toDataURL('image/jpeg'"), false);

  const sync = strip(fs.readFileSync(path.join(__dirname, '../js/utils/shop-sync.js'), 'utf8'));
  assert.equal(sync.includes('Photo.MAX_CHARS'), true);
  assert.equal(sync.includes('Photo.recompress'), true);
  assert.equal(sync.includes('toDataURL'), false);
  // The hash is computed once, in db.js, and never a second time in the sync.
  assert.equal(sync.includes('SHA-256'), false);
  const db = strip(fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8'));
  assert.equal(db.split("crypto.subtle.digest('SHA-256'").length - 1, 1);

  const index = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.match(index, /js\/utils\/photo\.js\?v=\d+/);
});

test('the IPC handler knows both new operations and uses the right method for each', () => {
  const main = fs.readFileSync(path.join(__dirname, '../electron-app/main.js'), 'utf8');
  const block = main.slice(main.indexOf("ipcMain.handle('shop-request'"), main.indexOf("const heroKeyPath"));
  assert.notEqual(block.length, 0);
  assert.match(block, /photo: \['POST', 'photo'\]/);
  assert.match(block, /poll: \['GET', 'poll'\]/);
  assert.match(block, /orders: \['GET', 'orders'\]/);
  // The method comes from the table, never from the operation's name — poll is
  // the second GET, and the old `operation === 'orders'` test would have POSTed it.
  assert.equal(block.includes("operation === 'orders' ? 'GET' : 'POST'"), false);
  assert.match(block, /body: method === 'GET' \? undefined/);
  // An unknown operation is still refused before anything is sent.
  assert.match(block, /Object\.hasOwn\(endpoints, operation\)/);

  const settings = fs.readFileSync(path.join(__dirname, '../js/screens/settings.js'), 'utf8');
  assert.match(settings, /ShopSync\.lastCheckIn\(\)/);
  const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.match(app, /ShopSync\.start\(\)/);
  const sync = fs.readFileSync(path.join(__dirname, '../js/utils/shop-sync.js'), 'utf8');
  assert.match(sync, /setInterval\(checkIn, CHECK_IN_MS\)/);
});

test('the shop is sent the full GTIN, not McKesson\'s UPC without its check digit', async () => {
  const dbSource = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
  const DB = vm.runInNewContext(dbSource + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: filename => path.join(__dirname, '../lib', filename) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    WebcatParser,
    localDateStr: () => '2026-12-20',
    localISOStr: () => '2026-12-20T12:00:00',
  });
  const sql = await DB.init();
  try {
    DB.run(`INSERT INTO products (description, product_status, upc_unit, gtin_unit, sync_to_shop) VALUES
      ('After Bite', 'A', '0004422401704', '00044224017048', 1),
      ('No GTIN', 'A', '0005680000123', NULL, 1),
      ('No barcode', 'A', NULL, NULL, 1)`);
    DB.run("INSERT INTO custom_products (description, upc, sync_to_shop) VALUES ('Own item', '064589001926', 1)");
    const sent = Object.fromEntries((await DB.getShopProducts('https://www.pill4.me')).map(i => [i.name, i.upc]));
    assert.deepEqual(sent, {
      'After Bite': '00044224017048', 'No GTIN': '0005680000123', 'No barcode': null, 'Own item': '064589001926',
    });
  } finally { sql.close(); }
});
