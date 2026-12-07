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
    const staff = { staff_id: 1, name: 'Pilot Admin' };
    const page = DB.getHandheldProductPage('012345678905');
    const edit = { barcode: '012345678905', source: page.source, id: page.id,
      expected: page.fields, expectedPhoto: null, photo: '/9j/2Q==' };
    const saved = DB.saveHandheldProductPage(edit, staff, { ...page.fields, brand: 'PharmAid' });
    assert.equal(saved.fields.brand, 'PharmAid');
    assert.equal(saved.photo, edit.photo);
    assert.equal(DB.getProductPhoto('catalog', page.id), edit.photo);
    assert.equal(saved.quantity, 8);
    assert.equal(DB.saveHandheldProductPage(edit, staff, page.fields), null);
    const newProduct = { barcode: '98765432', id: null };
    assert.equal(DB.getHandheldProductPage(newProduct.barcode).availability, 'missing');
    const added = DB.saveHandheldProductPage(newProduct, staff, { ...page.fields, description: 'New shelf item' });
    assert.equal(added.source, 'custom');
    assert.equal(DB.saveHandheldProductPage({ ...newProduct, barcode: '098765432' }, staff, page.fields), null);
    assert.equal(DB.getHandheldProductPage(newProduct.barcode).fields.description, 'New shelf item');
    const count = { requestId: 'example-id', barcode: '012345678905', id: item.id,
      source: item.source, expected: item.quantity, quantity: 6 };

    DB.postStock({ source: item.source, product_id: item.id, entry_type: 'sale', qty: 1 });
    assert.equal(DB.recordHandheldCount(count, staff), 'conflict');
    assert.equal(DB.getHandheldProduct(count.barcode).quantity, 7);

    count.expected = 7;
    assert.equal(DB.recordHandheldCount(count, staff), 'ok');
    assert.equal(DB.getHandheldProduct(count.barcode).quantity, 6);
    DB.postStock({ source: item.source, product_id: item.id, entry_type: 'sale', qty: 1 });
    assert.equal(DB.recordHandheldCount(count, staff), 'ok');
    assert.equal(DB.getHandheldProduct(count.barcode).quantity, 5);
    assert.equal(DB.recordHandheldCount({ ...count, quantity: 10 }, staff), 'conflict');
    assert.equal(DB.get("SELECT count(*) AS total FROM audit_log WHERE event_type='HANDHELD_COUNT'").total, 1);

    DB.run("UPDATE products SET narcotic_indicator='C'");
    assert.equal(DB.getHandheldProduct(count.barcode), null);
    assert.equal(DB.getHandheldProductPage(count.barcode).availability, 'unavailable');
    assert.equal(DB.saveHandheldProductPage({ barcode: count.barcode, id: null }, staff, page.fields), null);
    DB.run("INSERT INTO narcotic_drugs (drug_name, custom_product_id) VALUES ('Registered',1)");
    assert.equal(DB.getHandheldProduct('12345678'), null);
    const first = DB.getHandheldProduct(newProduct.barcode);
    const otherBarcode = '23456789';
    const other = DB.saveHandheldProductPage({ barcode: otherBarcode, id: null }, staff,
      { ...page.fields, description: 'Another shelf item' });
    const receipt = { requestId: 'receipt-1', lines: [
      { barcode: newProduct.barcode, id: first.id, source: first.source, quantity: 2 },
      { barcode: otherBarcode, id: other.id, source: other.source, quantity: 4 },
    ] };
    const invalid = { ...receipt, lines: [...receipt.lines, {
      barcode: count.barcode, id: item.id, source: item.source, quantity: 3,
    }] };
    assert.equal(DB.recordHandheldReceipt(invalid, staff), 'changed');
    assert.equal(DB.getHandheldProduct(newProduct.barcode).quantity, null);
    assert.equal(DB.recordHandheldReceipt(receipt, staff), 'ok');
    DB.postStock({ source: other.source, product_id: other.id, entry_type: 'sale', qty: 1 });
    assert.equal(DB.recordHandheldReceipt(receipt, staff), 'ok');
    assert.equal(DB.recordHandheldReceipt({ ...receipt, lines: receipt.lines.slice(0, 1) }, staff), 'conflict');
    assert.equal(DB.getHandheldProduct(newProduct.barcode).quantity, 2);
    assert.equal(DB.getHandheldProduct(otherBarcode).quantity, 3);
    assert.equal(DB.get("SELECT count(*) AS total FROM audit_log WHERE event_type='HANDHELD_RECEIVE'").total, 2);
    assert.equal(DB.queueHandheldShelfTags(invalid, staff), 'changed');
    assert.equal(DB.queueHandheldShelfTags(receipt, staff), 'ok');
    assert.equal(DB.queueHandheldShelfTags(receipt, staff), 'ok');
    const queue = DB.getHandheldShelfTags();
    assert.equal(queue.length, 1);
    assert.deepEqual(Array.from(queue[0].products, product => product.copies), [2, 4]);
    assert.equal(DB.getHandheldProduct(otherBarcode).quantity, 3);
    DB.clearHandheldShelfTags(receipt.requestId);
    assert.equal(DB.queueHandheldShelfTags(receipt, staff), 'ok');
    assert.equal(DB.getHandheldShelfTags().length, 0);
  } finally {
    sql.close();
  }
});
