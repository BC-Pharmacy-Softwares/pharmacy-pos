const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');
const WebcatParser = require('../js/parsers/webcat.js');

test('handheld uses live stock, protects controlled items, and saves a count once', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
  const DB = vm.runInNewContext(source + '\nDB;', {
    initSqlJs: () => initSqlJs({ locateFile: file => path.join(__dirname, '../lib', file) }),
    window: { initSqlJs, addEventListener() {} },
    document: { addEventListener() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    WebcatParser,
    localISOStr: () => '2026-12-03T12:00:00',
  });
  const sql = await DB.init();
  try {
    DB.run(`INSERT INTO products
      (mckesson_item_no, description, upc_unit, product_status, qty_on_hand, suggested_retail, regular_unit_price)
      VALUES ('123', 'Shelf item', '012345678905', 'A', 8, 12, 5)`);
    DB.run(`INSERT INTO custom_products (upc, description, price) VALUES ('12345678','Custom item',3)`);
    const item = DB.getHandheldProduct('012345678905');
    assert.equal(item.quantity, 8);
    assert.equal(item.price, 12);
    assert.equal(DB.getHandheldProduct('12345678').source, 'custom');
    const count = { requestId: 'example-id', barcode: '012345678905', id: item.id,
      source: item.source, expected: item.quantity, quantity: 6 };
    const staff = { staff_id: 1, name: 'Pilot Admin' };

    DB.adjustStock(item.source, item.id, -1);
    assert.equal(DB.recordHandheldCount(count, staff), 'conflict');
    assert.equal(DB.getHandheldProduct(count.barcode).quantity, 7);

    count.expected = 7;
    assert.equal(DB.recordHandheldCount(count, staff), 'ok');
    assert.equal(DB.getHandheldProduct(count.barcode).quantity, 6);
    DB.adjustStock(item.source, item.id, -1);
    assert.equal(DB.recordHandheldCount(count, staff), 'ok');
    assert.equal(DB.getHandheldProduct(count.barcode).quantity, 5);
    assert.equal(DB.recordHandheldCount({ ...count, quantity: 10 }, staff), 'conflict');
    assert.equal(DB.get("SELECT count(*) AS total FROM audit_log WHERE event_type='HANDHELD_COUNT'").total, 1);

    DB.run("UPDATE products SET narcotic_indicator='C'");
    assert.equal(DB.getHandheldProduct(count.barcode), null);
    DB.run("INSERT INTO narcotic_drugs (drug_name, custom_product_id) VALUES ('Registered',1)");
    assert.equal(DB.getHandheldProduct('12345678'), null);
  } finally {
    sql.close();
  }
});
