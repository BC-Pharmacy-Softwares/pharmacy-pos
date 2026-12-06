/* ============================================================
   utils/google-feed.js — Google Merchant Center local inventory feed

   Publishes what is on the shelf to Google, so front-shop products appear
   in free local listings on Search and Maps. This is the "Point of sale
   sources" route in Merchant Center (Data sources → Point of sale sources),
   the one that used to be branded Pointy: Google identifies the product
   from its GTIN, so the feed carries no image, title or description.

   GoogleFeed.buildInventory() is the ONLY place a feed row is built — the
   same rule as AR (gotcha 12) and the narcotic balance (gotcha 19). A second
   row builder is how the feed and the till come to disagree about a price.

   THREE RULES THIS FILE EXISTS TO HOLD:

   1. NOTHING IS PUBLISHED UNLESS SOMEBODY TICKED ITS CATEGORY. The feed is
      opt-in per category and empty by default. Google's Healthcare &
      medicines policy frames both over-the-counter and prescription
      listings in Canada around accredited ONLINE pharmacies, and says
      nothing about a bricks-and-mortar store; prescription opioid
      painkillers are suspended "upon detection and without prior warning".
      An opt-out list would publish a new McKesson category the day it
      appears in the catalogue. An opt-in list cannot.

   2. A PRICE COMES FROM DB.effectivePrice AND NOWHERE ELSE. It is never
      regular_unit_price — that is McKesson's COST (gotcha 13), and this
      project has already printed cost as a public shelf price once (1.4.17).
      Google wants the price EXCLUDING tax for Canada, which is how the POS
      stores it, so nothing is added here.

   3. AN UNKNOWN IS NEVER PUBLISHED AS A FACT. No GTIN, no price, or a
      qty_on_hand nobody maintains means the row is left out and counted,
      not sent with a guess. Google requires availability to match what is
      on the shelf, and a wrong "in stock" sends a customer across town.
   ============================================================ */

const GoogleFeed = (() => {

  /* Google's own column names, in the order they are written. From the
     inventory feed spec (support.google.com/merchants/answer/7677785):
     target_customer_id, store_code, id, gtin, availability, price and
     timestamp are required; quantity is optional. */
  const INVENTORY_COLUMNS = [
    'target_customer_id', 'store_code', 'id', 'gtin',
    'availability', 'price', 'quantity', 'timestamp',
  ];

  /* Store feed (answer/7677622) — maps a store code to a postal address.
     Only needed when the store code is ours rather than the one already in
     the Business Profile, but it is cheap to write and harmless to send. */
  const STORE_COLUMNS = [
    'target_customer_id', 'store_code', 'store_address', 'store_name', 'phone_number',
  ];

  const INVENTORY_FILE = 'pos_inventory.txt';
  const STORE_FILE     = 'pos_store.txt';

  /* ISO 8601 with a real UTC offset, built from LOCAL parts.
     Deliberately not toISOString(): that is UTC, and an evening upload would
     be stamped with tomorrow's date. The same mistake filed every closing
     sign-off after 5 PM under the next day until 1.4.7. */
  function localTimestamp(d) {
    const p   = n => String(n).padStart(2, '0');
    const off = -d.getTimezoneOffset();              // minutes east of UTC
    const sgn = off >= 0 ? '+' : '-';
    const oh  = p(Math.floor(Math.abs(off) / 60));
    const om  = p(Math.abs(off) % 60);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` +
           `T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sgn}${oh}:${om}`;
  }

  /* Google's four values. 3+ is in stock, 1-2 is limited, 0 is out of stock —
     the same thresholds Google applies when it is given a quantity.
     null means "we do not track this product's stock", which is NOT the same
     as out_of_stock and must not be published as it. */
  function availabilityFor(qty) {
    if (qty === null || qty === undefined || qty === '' || isNaN(Number(qty))) return null;
    const n = Number(qty);
    if (n <= 0) return 'out_of_stock';
    if (n < 3)  return 'limited_availability';
    return 'in_stock';
  }

  /* A stable id, unique across the two product tables. Prefixed because a
     custom product's SKU is hand-typed and could collide with a McKesson
     item number. Whatever is chosen here must never change for a product:
     Google keys its inventory on it. */
  function productId(p) {
    if (p.mckesson_item_no) return `MK-${String(p.mckesson_item_no).trim()}`;
    if (p.custom_product_id != null) return `CP-${p.custom_product_id}`;
    return null;
  }

  /* GTIN, digits only. gtin_unit first — the WEBCAT spec says the GTIN field
     has replaced the UPC and is preferred (gotcha 13). An all-zero value is
     absent, not a barcode. */
  function gtinFor(p) {
    for (const v of [p.gtin_unit, p.upc_unit, p.upc]) {
      const d = String(v ?? '').replace(/\D/g, '');
      if (d && !/^0+$/.test(d)) return d;
    }
    return null;
  }

  /* Products that must never be published, whatever category they sit in.
     This runs AFTER the category opt-in, as a second net — not instead of it.
     Returns a reason, or '' when the product may be published. */
  function excludedReason(p) {
    const flag = String(p.schedule_flag || '').trim().toLowerCase();
    if (flag === 'btc' || flag === 'btc_ctrl') return 'behind the counter';
    // gotcha 13: 'N' means narcotic, it has never meant "no". Ask the one
    // helper that knows, never re-test the letter here.
    if (WebcatParser.isNarcotic(p.narcotic_indicator)) return 'narcotic or controlled';
    if (String(p.product_status || '').trim().toUpperCase() === 'D') return 'discontinued';
    return '';
  }

  /* THE row builder. Returns { row } or { skip: '<reason>' } — never a row
     with a blank required field, and never a silent drop. */
  function feedRow(p, ctx) {
    const why = excludedReason(p);
    if (why) return { skip: why };

    const id = productId(p);
    if (!id) return { skip: 'no product id' };

    const gtin = gtinFor(p);
    if (!gtin) return { skip: 'no barcode (GTIN/UPC)' };

    const avail = availabilityFor(p.qty_on_hand);
    if (!avail) return { skip: 'stock not tracked' };

    // Rule 2: the single price rule. 0 means no retail price has been set —
    // McKesson's cost must never stand in for one.
    const price = Number(DB.effectivePrice(p).price || 0);
    if (!(price > 0)) return { skip: 'no retail price' };

    return { row: {
      target_customer_id: ctx.merchantId,
      store_code:         ctx.storeCode,
      id,
      gtin,
      availability:       avail,
      price:              `${price.toFixed(2)} ${ctx.currency || 'CAD'}`,
      quantity:           String(Math.max(0, Math.floor(Number(p.qty_on_hand)))),
      timestamp:          ctx.timestamp,
    }};
  }

  /* Build every row for the ticked categories. Reports what it left out and
     why — a feed that silently publishes 40 of 400 products is the
     silent-success trap this project keeps paying for (1.4.10 / 1.4.23). */
  function buildInventory(opts = {}) {
    const categories = (opts.categories || []).filter(c => String(c || '').trim());
    const ctx = {
      merchantId: String(opts.merchantId || '').trim(),
      storeCode:  String(opts.storeCode  || '').trim(),
      currency:   opts.currency || 'CAD',
      timestamp:  opts.timestamp || localTimestamp(new Date()),
    };
    const out = { rows: [], considered: 0, skipped: {}, categories: categories.slice() };
    if (!ctx.merchantId) { out.error = 'No Merchant Center ID is set.'; return out; }
    if (!ctx.storeCode)  { out.error = 'No store code is set.';         return out; }
    const selected = opts.selected || [];
    if (!categories.length && !selected.length && !opts.allowEmpty) {
      out.error = 'No categories are ticked and no products are selected for Google.';
      return out;
    }

    const note = why => { out.skipped[why] = (out.skipped[why] || 0) + 1; };

    const includedIds = new Set();
    const include = product => {
      const id = productId(product);
      if (id && includedIds.has(id)) return;
      if (id) includedIds.add(id);
      out.considered++;
      const result = feedRow(product, ctx);
      if (result.row) out.rows.push(result.row); else note(result.skip);
    };

    for (const category of categories) {
      for (const q of ['queryCatalogProducts', 'queryCustomProducts']) {
        let page = 1, pages = 1;
        do {
          const res = DB[q]({ category, page, pageSize: 250 });
          pages = res.pages || 1;
          for (const product of res.rows) include(product);
          page++;
        } while (page <= pages);
      }
    }
    for (const product of selected) include(product);
    return out;
  }

  function buildStore(opts = {}) {
    return [{
      target_customer_id: String(opts.merchantId || '').trim(),
      store_code:         String(opts.storeCode  || '').trim(),
      store_address:      String(opts.address    || '').trim(),
      store_name:         String(opts.name       || '').trim(),
      phone_number:       String(opts.phone      || '').trim(),
    }];
  }

  /* Tab-delimited, header row first. A tab or newline inside a value would
     shift every later column on that row, so they become spaces. */
  function toDelimited(columns, rows) {
    const clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    return [columns.join('\t')]
      .concat(rows.map(r => columns.map(c => clean(r[c])).join('\t')))
      .join('\n') + '\n';
  }


  function _b64(text) {
    // UTF-8 safe, and the file is plain ASCII in practice.
    return btoa(unescape(encodeURIComponent(text)));
  }

  /* Read the settings, build both files and write them into the feed folder.
     Returns { ok, inventoryPath, storePath, rows, considered, skipped } or
     { ok:false, error }. Never throws: it runs from a timer. */
  async function runNow(opts = {}) {
    const c          = await Config.getAll();
    const merchantId = (opts.merchantId ?? c.google_merchant_id) || '';
    const storeCode  = (opts.storeCode  ?? c.google_store_code)  || '';
    const folder     = (opts.folder     ?? c.google_feed_folder) || '';
    let categories   = opts.categories;
    if (!categories) {
      try { categories = JSON.parse(c.google_feed_categories || '[]'); } catch (_) { categories = []; }
    }

    if (!folder) return { ok: false, error: 'No feed folder is set — there is nowhere to write the file.' };
    if (!window.electronAPI?.savePdfFile) return { ok: false, error: 'Writing the feed needs the desktop app.' };

    const built = buildInventory({ merchantId, storeCode, categories, selected: DB.getGoogleSelectedProducts(), allowEmpty: opts.allowEmpty });
    if (built.error) return { ok: false, error: built.error };
    if (!built.rows.length && !opts.allowEmpty) {
      return { ok: false, error: 'Nothing qualified for the feed — no opted-in product has a barcode, a price and a stock figure.', skipped: built.skipped, considered: built.considered };
    }

    const inventory = _b64(toDelimited(INVENTORY_COLUMNS, built.rows));
    const inv = await window.electronAPI.savePdfFile({
      base64:     inventory,
      filename:   INVENTORY_FILE,
      folderPath: folder,
    });
    if (!inv || !inv.ok) return { ok: false, error: (inv && inv.error) || 'The inventory file could not be written.' };

    const store = await window.electronAPI.savePdfFile({
      base64:   _b64(toDelimited(STORE_COLUMNS, buildStore({
        merchantId, storeCode,
        address: c.pharmacy_address || '',
        name:    c.pharmacy_name    || '',
        phone:   c.pharmacy_phone   || '',
      }))),
      filename:   STORE_FILE,
      folderPath: folder,
    });

    const upload = opts.upload
      ? await window.electronAPI.googleSftp('upload', inventory)
      : null;
    return {
      ok: true,
      upload,
      inventoryPath: inv.path,
      storePath:     store && store.ok ? store.path : null,
      storeError:    store && store.ok ? null : ((store && store.error) || 'not written'),
      rows:          built.rows.length,
      considered:    built.considered,
      skipped:       built.skipped,
    };
  }

  const SYNC_STATUS_KEY = 'pos_google_sync_status';
  function syncStatus() {
    try { return JSON.parse(localStorage.getItem(SYNC_STATUS_KEY)) || {}; }
    catch (_) { return {}; }
  }

  let syncing = false;
  async function syncNow() {
    if (syncing) return { ok: false, error: 'Google inventory sync is already running.' };
    syncing = true;
    try {
      let result;
      try {
        if (!window.electronAPI?.googleSftp) throw new Error('Google SFTP needs the updated desktop app.');
        result = await runNow({ upload: true });
      } catch (e) {
        result = { ok: false, error: e.message };
      }
      const error = result.ok ? (result.upload.ok ? '' : result.upload.error) : result.error;
      const lastSuccess = error ? syncStatus().lastSuccess : Date.now();
      localStorage.setItem(SYNC_STATUS_KEY, JSON.stringify({ error, lastSuccess }));
      return result;
    } finally {
      syncing = false;
    }
  }

  return {
    INVENTORY_COLUMNS, STORE_COLUMNS, INVENTORY_FILE, STORE_FILE,
    localTimestamp, availabilityFor, productId, gtinFor, excludedReason,
    feedRow, buildInventory, buildStore, toDelimited, runNow, syncNow, syncStatus,
  };
})();
