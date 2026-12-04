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
