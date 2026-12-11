/* ============================================================
   utils/google-feed.js — Google Merchant Center local inventory feed

   Publishes what is on the shelf to Google, so front-shop products appear
   in free local listings on Search and Maps. This is the "Point of sale
   sources" route in Merchant Center (Data sources → Point of sale sources),
   the one that used to be branded Pointy: Google identifies the product
   from its GTIN, so the feed carries no image, title or description.

   WHO MAY ACTUALLY SEND THIS FILE (answered 2026-12-06, 2.1.48). Google's
   Merchant API says it plainly: "Use the LFP sub-API if you are an approved
   third-party data provider submitting local data on behalf of merchants. If
   you are a merchant submitting your own local inventory directly, use the
   Inventories sub-API instead." Point of sale sources IS the provider route:
   target_customer_id is the RETAILER's Merchant Center ID, and Google emails
   it to the provider once that retailer picks them in Merchant Center. A shop
   uploading for itself holds no such authorisation, and Merchant Center
   answers "Invalid target customer — No permission to upload data for this
   customer" and publishes nothing — which is exactly what this pharmacy got
   on all 41 rows. NOTHING IN THIS FILE IS WRONG, and no value of
   target_customer_id fixes it; the fix is an authorisation in Merchant
   Center. The merchant's own route (Supplemental sources → local inventory)
   carries no target_customer_id, but it only supplements a PRIMARY product
   feed, and a primary feed requires image_link for every item — which a
   fixed-width wholesaler catalogue with no pictures cannot satisfy. Read
   gotcha 20 before changing a column here.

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

  /* THE SAME STOCK, IN THE OTHER ROUTE'S SHAPE. A merchant sending its own
     figures registers a supplemental local inventory source, and the LOCAL
     INVENTORY DATA SPECIFICATION (answer/3061342) is a different and shorter
     list: id, store_code and availability required, price and quantity
     optional — and it documents **no target_customer_id, no gtin and no
     timestamp** at all. Sending the provider shape to that source is sending
     a column Google never asked for, carrying the very value it refused us.
     The rows are identical; only the columns written differ. */
  const LOCAL_INVENTORY_COLUMNS = ['store_code', 'id', 'availability', 'price', 'quantity'];

  /* 'merchant' = your own supplemental local inventory source (the default:
     it is the only one of the two a single shop can use). 'provider' = Point
     of sale sources, for a pharmacy whose approved data provider submits on
     its behalf — see gotcha 20 before choosing it. */
  function inventoryColumns(route) {
    return route === 'provider' ? INVENTORY_COLUMNS : LOCAL_INVENTORY_COLUMNS;
  }

  /* Store feed (answer/7677622) — maps a store code to a postal address.
     Only needed when the store code is ours rather than the one already in
     the Business Profile, but it is cheap to write and harmless to send. */
  const STORE_COLUMNS = [
    'target_customer_id', 'store_code', 'store_address', 'store_name', 'phone_number',
  ];

  /* The PRIMARY product data source, for a merchant submitting its own
     stock (Data sources → Product sources → Add product source). Columns
     from Google's LOCAL product data specification (answer/14779112), which
     is a shorter list than the online one: id, title, description and
     image_link are required for everything sold in a store; gtin is required
     for a new product that has one; brand is required for a new product;
     price is recommended here and required in the local inventory source;
     and LINK IS OPTIONAL for free local listings — it is required only for
     "product page with in-store availability". So the column is written only
     when a link template is set, rather than being filled with a guess.

     The id is the SAME id as the inventory file's: "Use the same ID values
     in both your product data and local inventory data." That is why both
     files ask productId() and neither builds its own. */
  const PRODUCT_COLUMNS = [
    'id', 'title', 'description', 'image_link', 'availability', 'price',
    'brand', 'gtin', 'condition',
  ];

  const INVENTORY_FILE = 'pos_inventory.txt';
  const STORE_FILE     = 'pos_store.txt';
  const PRODUCT_FILE   = 'pos_products.txt';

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

  /* The LOCAL PRODUCT spec (answer/14779112) does not define availability at
     all, so a product row is read against the ordinary product data rules,
     whose supported values are in_stock / out_of_stock / preorder /
     backorder. limited_availability belongs to the LOCAL INVENTORY spec
     (answer/14819809) and ONLY there - sending it in the product file is
     what Merchant Center reports as "Deprecated value [availability]".
     The thresholds still live in availabilityFor; this only folds the one
     value the product file may not carry, so the two files can never
     disagree about what is on the shelf. */
  function productAvailability(qty) {
    const a = availabilityFor(qty);
    return a === 'limited_availability' ? 'in_stock' : a;
  }

  /* Google's local product spec, verbatim: "do not use BLOCK CAPITALS", and
     the title is "Text (string), fewer than 70 characters". The McKesson
     catalogue is written in capitals throughout, so every title this POS
     published was shouting and was up to 150 characters long - Merchant
     Center reports it as "Excessive capitalization [title]".
     Only a title that really IS block capitals is rewritten. A name somebody
     typed in mixed case is left exactly as typed, because a rewrite there
     could only make it worse. */
  const TITLE_KEEP_UPPER = new Set([
    'SPF', 'UV', 'IU', 'USP', 'NPN', 'DIN', 'HD', 'AM', 'PM', 'XL', 'XXL', 'XS',
  ]);
  /* Units that follow a number and belong in lower case. An allow-list, not
     "lowercase whatever follows a digit": that rule turned the brand 3M into
     3m. A suffix this does not recognise is left exactly as it was. */
  const TITLE_UNITS = new Set([
    'MG', 'G', 'KG', 'MCG', 'UG', 'ML', 'L', 'CL', 'DL', 'MM', 'CM',
    'OZ', 'LB', 'CT', 'PK', 'EA', 'X', 'S', "'S", 'MM',
  ]);
  const TITLE_MAX = 69;                      // "fewer than 70 characters"

  function isShouting(s) {
    const letters = s.replace(/[^A-Za-z]/g, '').length;
    if (letters < 4) return false;           // "3M" is not shouting
    return s.replace(/[^A-Z]/g, '').length / letters >= 0.7;
  }

  /* A token starting with a digit is a measure - 500MG, 100'S, 12X - and a
     measure reads correctly in lower case, except for the units that are
     genuinely capitalised (1000IU). A token that merely CONTAINS a digit may
     be part of the name (D3, B12), so it is capitalised like any word. */
  function titlePart(part) {
    if (!part) return part;
    if (TITLE_KEEP_UPPER.has(part)) return part;
    const m = part.match(/^([0-9][0-9.,]*)(.*)$/);
    if (m) return m[1] + (TITLE_UNITS.has(m[2].toUpperCase()) ? m[2].toLowerCase() : m[2]);
    return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
  }

  function cleanTitle(raw) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (isShouting(s)) {
      s = s.split(' ')
           .map(w => w.split(/([-/])/).map(titlePart).join(''))
           .join(' ');
    }
    if (s.length > TITLE_MAX) {
      const cut = s.slice(0, TITLE_MAX);
      const sp  = cut.lastIndexOf(' ');
      s = (sp > 20 ? cut.slice(0, sp) : cut).trim();   // never cut mid-word
    }
    return s;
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

  /* Which row in which table a product came from, in the shape the website
     shop uses for photos ({source, id}) — so an image URL template can name
     the same photo the shop was sent in 2.1.46. */
  function productKey(p) {
    if (p.custom_product_id != null) return { source: 'custom',  pid: String(p.custom_product_id) };
    if (p.product_id != null)        return { source: 'catalog', pid: String(p.product_id) };
    return null;
  }

  /* A URL built from the owner's template. The POS cannot know the address of
     a photo on somebody else's website, so it does not guess one: a template
     that is blank, that still holds an unfilled placeholder, or that does not
     come out as an https URL yields '' and the row is skipped and counted.
     Values are percent-encoded — an id with a space in it would otherwise
     produce a URL Google rejects for every row at once. */
  function fillTemplate(tpl, info) {
    const t = String(tpl || '').trim();
    if (!t) return '';
    /* A placeholder the template asks for but this product has no value for
       would leave a truncated address — 'catalog-191-.jpg' — which is a dead
       URL published as a fact, the same fault as the unfilled one below. */
    let missing = false;
    const out = t.replace(/\{(id|gtin|sku|source|pid|hash16|hash)\}/g, (_, k) => {
      const v = String(info[k] ?? '').trim();
      if (!v) missing = true;
      return encodeURIComponent(v);
    });
    if (missing) return '';
    /* ANY brace left means a placeholder this version does not know — a
       misspelling, or a template written for a newer build. 2.1.48's check
       was /\{[a-z_]+\}/, which cannot match {hash16} because of the digits,
       so 42 products reached Google with the literal text "{hash16}" in
       their image_link. Testing for the brace itself cannot be outwitted by
       a placeholder name, and a real URL percent-encodes braces anyway. */
    if (/[{}]/.test(out)) return '';
    if (!/^https:\/\/[^\s"']+$/i.test(out)) return '';
    return out;
  }

  /* Products that must never be published, whatever category they sit in.
     This runs AFTER the category opt-in, as a second net — not instead of it.
     Returns a reason, or '' when the product may be published. */
  function excludedReason(p) {
    const flag = String(p.schedule_flag || '').trim().toLowerCase();
    if (flag === 'btc' || flag === 'btc_ctrl') return 'behind the counter';
    /* A DIN means Health Canada licensed this as a DRUG, and on 2026-12-11
       Merchant Center refused four of ours under Healthcare and medicines —
       Gravol Ginger, Gravol Natural Source, Betadine Spray, Betadine Gargle,
       every one an open-shelf OTC product. Google's Canada rule asks for
       LegitScript or NABP accreditation, which this pharmacy does not hold,
       so a product with a DIN cannot be published from this account however
       ordinary it is. The website shop has refused them since 2.1.40 for its
       own reason (no dependable Rx/OTC field); the Google feed was the only
       route still sending them, because the CATEGORY opt-in walks the
       catalogue directly while `getGoogleSelectedProducts` was already
       filtered. Asks DB so there is one definition of "this is a drug".
       NOTE this does NOT catch a natural health product carrying an NPN
       rather than a DIN — Magnesium Citrate and Coenzyme Q10 were refused
       the same day and would still go up. Those are an appeal, not a rule
       (docs/google-healthcare-appeal.md). */
    if (DB.hasDin(p)) return 'a drug (has a DIN)';
    // gotcha 13: 'N' means narcotic, it has never meant "no". Ask the one
    // helper that knows, never re-test the letter here.
    if (WebcatParser.isNarcotic(p.narcotic_indicator)) return 'narcotic or controlled';
    if (String(p.product_status || '').trim().toUpperCase() === 'D') return 'discontinued';
    return '';
  }

  /* Rule 2, in ONE function so the file holds a single call to the till's
     price rule however many feeds are built from it. Returns Google's
     "8.59 CAD" shape, or '' when no retail price has been set — McKesson's
     cost must never stand in for one (gotcha 13). */
  function priceFor(p, currency) {
    const price = Number(DB.effectivePrice(p).price || 0);
    return price > 0 ? `${price.toFixed(2)} ${currency || 'CAD'}` : '';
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

    const price = priceFor(p, ctx.currency);
    if (!price) return { skip: 'no retail price' };

    return { row: {
      target_customer_id: ctx.merchantId,
      store_code:         ctx.storeCode,
      id,
      gtin,
      availability:       avail,
      price,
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
    const route = opts.route === 'provider' ? 'provider' : 'merchant';
    const out = { rows: [], considered: 0, skipped: {}, categories: categories.slice(),
      route, columns: inventoryColumns(route) };
    /* A Merchant Center ID is a column of the PROVIDER shape only. Demanding
       one on the merchant route would block the one route a shop can use. */
    if (route === 'provider' && !ctx.merchantId) {
      out.error = 'No Merchant Center ID is set.'; return out;
    }
    if (!ctx.storeCode) { out.error = 'No store code is set.'; return out; }
    const selected = opts.selected || [];
    if (!categories.length && !selected.length && !opts.allowEmpty) {
      out.error = 'No categories are ticked and no products are selected for Google.';
      return out;
    }

    eachSelectedProduct(categories, selected, product => {
      out.considered++;
      const result = feedRow(product, ctx);
      if (result.row) out.rows.push(result.row);
      else out.skipped[result.skip] = (out.skipped[result.skip] || 0) + 1;
    });
    return out;
  }

  /* ONE walk over the ticked categories and the individually selected
     products, de-duplicated by feed id, shared by both builders. Two copies
     of this is how the product file and the inventory file would come to
     disagree about which products exist — and Google matches them by id. */
  function eachSelectedProduct(categories, selected, fn) {
    const seen = new Set();
    const visit = product => {
      const id = productId(product);
      if (id) { if (seen.has(id)) return; seen.add(id); }
      fn(product);
    };
    for (const category of categories) {
      for (const q of ['queryCatalogProducts', 'queryCustomProducts']) {
        let page = 1, pages = 1;
        do {
          const res = DB[q]({ category, page, pageSize: 250 });
          pages = res.pages || 1;
          for (const product of res.rows) visit(product);
          page++;
        } while (page <= pages);
      }
    }
    for (const product of selected || []) visit(product);
  }

  /* A row of the PRIMARY product feed. Same exclusions, same id, same price
     rule and the same GTIN as the inventory row — deliberately, because the
     two files describe the same products to the same account and Google
     joins them on id. */
  function productRow(p, ctx) {
    const why = excludedReason(p);
    if (why) return { skip: why };

    const id = productId(p);
    if (!id) return { skip: 'no product id' };

    const gtin = gtinFor(p);
    if (!gtin) return { skip: 'no barcode (GTIN/UPC)' };

    const title = cleanTitle(p.description);
    if (!title) return { skip: 'no product name' };

    const key = productKey(p) || { source: '', pid: '' };
    const info = { id, gtin, source: key.source, pid: key.pid,
      sku: p.sku || p.mckesson_item_no || '' };

    /* "If you have no image of the item, you cannot submit the item." The
       hash is here because a host that stores a photo under a name containing
       it — the usual way a changed picture becomes a new URL — cannot be
       addressed without it. */
    const photoHash = ctx.photoHashes ? ctx.photoHashes.get(`${key.source}:${key.pid}`) : undefined;
    if (ctx.photoHashes && !photoHash) return { skip: 'no photo in the POS' };
    info.hash = photoHash || '';
    info.hash16 = (photoHash || '').slice(0, 16);
    const image = fillTemplate(ctx.imageTemplate, info);
    if (!image) return { skip: 'no photo address' };

    const price = priceFor(p, ctx.currency);
    if (!price) return { skip: 'no retail price' };

    const avail = productAvailability(p.qty_on_hand);
    if (!avail) return { skip: 'stock not tracked' };

    const row = {
      id,
      title,
      description: String(p.notes || '').trim() || title,
      image_link:  image,
      availability: avail,
      price,
      brand:       String(p.brand || '').trim(),
      gtin,
      condition:   'new',
    };
    const link = fillTemplate(ctx.linkTemplate, info);
    if (link) row.link = link;
    return { row };
  }

  /* The primary product feed. Returns { columns, rows, considered, skipped,
     noBrand } or { error }. 'link' only becomes a column when every written
     row has one, so an optional attribute is never sent blank. */
  function buildProducts(opts = {}) {
    const categories = (opts.categories || []).filter(c => String(c || '').trim());
    const selected   = opts.selected || [];
    const ctx = {
      imageTemplate: opts.imageTemplate || '',
      linkTemplate:  opts.linkTemplate  || '',
      currency:      opts.currency || 'CAD',
      photoHashes:   opts.photoHashes,
    };
    const out = { columns: PRODUCT_COLUMNS.slice(), rows: [], considered: 0, skipped: {}, noBrand: 0 };
    if (!ctx.imageTemplate) {
      out.error = 'No photo address is set, and Google will not take a product without a picture.';
      return out;
    }
    eachSelectedProduct(categories, selected, product => {
      out.considered++;
      const result = productRow(product, ctx);
      if (!result.row) { out.skipped[result.skip] = (out.skipped[result.skip] || 0) + 1; return; }
      if (!result.row.brand) out.noBrand++;
      out.rows.push(result.row);
    });
    applyLinkColumn(out);
    return out;
  }

  /* 'link' is all or nothing: Google says a row without a valid one is
     disapproved, so the column is written only when EVERY row has one.
     verifyAddresses can delete links after the fact, so the decision lives
     here rather than twice (gotcha 12's rule, in a small place). */
  function applyLinkColumn(out) {
    const at = out.columns.indexOf('link');
    if (out.rows.length && out.rows.every(r => r.link)) {
      if (at < 0) out.columns.push('link');
    } else {
      if (at >= 0) out.columns.splice(at, 1);
      out.rows.forEach(r => { delete r.link; });
    }
  }

  /* THE ADDRESSES ARE CHECKED BEFORE THEY ARE PUBLISHED, and this is the one
     place that decides what a dead one costs.

     Both addresses are built from a template against a website this POS does
     not own, so until now the feed asserted two facts it had no grounds for.
     On 2026-12-11 Merchant Center answered: six products refused for a photo
     that would not load, eight for a page that would not. Rule (c) of gotcha
     20 has said since 2.1.23 that an unknown is left out and counted, never
     sent as a fact, and an address nobody has checked is exactly that.

     `check` takes a list of addresses and answers a Map url -> true/false.
     It is injected so this is testable without a network, and so a build with
     no desktop bridge behind it degrades to the old behaviour rather than to
     nothing. A dead PHOTO drops its product, because Google will not take a
     product without a picture anyway. A dead PAGE drops the link COLUMN and
     keeps every product, because link is optional for a free local listing -
     losing the online product-page feature is cheaper than losing the rows. */
  async function verifyAddresses(built, check) {
    if (!built || built.error || !built.rows.length) return built;
    if (typeof check !== 'function') { built.unchecked = 'they were not checked'; return built; }

    const wanted = [...new Set([...built.rows.map(r => r.image_link),
      ...built.rows.map(r => r.link)].filter(Boolean))];
    let verdict = null;
    try { verdict = await check(wanted); } catch (_) { verdict = null; }
    /* Not reachable, no bridge, or an answer in a shape this build does not
       understand: publish as before and SAY the addresses are unchecked. A
       silent fall-back to the old behaviour is how this fault lasted from
       2.1.48 to now. */
    if (!(verdict instanceof Map)) { built.unchecked = 'they could not be checked'; return built; }
    const good = url => verdict.get(url) === true;

    const kept = built.rows.filter(r => good(r.image_link));
    const lost = built.rows.length - kept.length;
    /* Every photo failing is a website that is down or a template that is
       wrong - not forty products that lost their picture overnight. Writing
       an empty product feed would withdraw the lot from Google, which is far
       worse than leaving yesterday's in place, so it refuses instead. */
    if (lost && !kept.length) {
      built.rows = [];
      built.photoUnreachable = lost;
      built.error = 'Not one photo address loaded, so nothing was written and the last product feed stays as it is. Either the website is down or the Product photo address is wrong.';
      return built;
    }
    if (lost) {
      built.photoUnreachable = lost;
      built.skipped['photo address did not load'] =
        (built.skipped['photo address did not load'] || 0) + lost;
      built.rows = kept;
      /* Counted during the build, so it describes rows that have since gone. */
      built.noBrand = kept.filter(r => !r.brand).length;
    }
    built.linkUnreachable = built.rows.filter(r => r.link && !good(r.link)).length;
    if (built.linkUnreachable) built.rows.forEach(r => { delete r.link; });
    applyLinkColumn(built);
    return built;
  }

  /* The renderer's half: null whenever the check cannot run, which
     verifyAddresses reads as "unchecked" rather than as "every address is
     bad". Packaged desktop only - the browser build has no bridge. */
  async function checkUrlsVia(urls) {
    if (!window.electronAPI || typeof window.electronAPI.checkUrls !== 'function') return null;
    const res = await window.electronAPI.checkUrls(urls);
    if (!res || !res.ok || !Array.isArray(res.results)) return null;
    return new Map(res.results.map(r => [r.url, !!r.ok]));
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
    const imageTpl   = (opts.imageTemplate ?? c.google_product_image) || '';
    const linkTpl    = (opts.linkTemplate  ?? c.google_product_link)  || '';
    let categories   = opts.categories;
    if (!categories) {
      try { categories = JSON.parse(c.google_feed_categories || '[]'); } catch (_) { categories = []; }
    }

    if (!folder) return { ok: false, error: 'No feed folder is set — there is nowhere to write the file.' };
    if (!window.electronAPI?.savePdfFile) return { ok: false, error: 'Writing the feed needs the desktop app.' };

    const selected = DB.getGoogleSelectedProducts();
    const route = (opts.route ?? c.google_feed_route) === 'provider' ? 'provider' : 'merchant';
    const built = buildInventory({ merchantId, storeCode, categories, selected, route,
      allowEmpty: opts.allowEmpty });
    if (built.error) return { ok: false, error: built.error };
    if (!built.rows.length && !opts.allowEmpty) {
      return { ok: false, error: 'Nothing qualified for the feed — no opted-in product has a barcode, a price and a stock figure.', skipped: built.skipped, considered: built.considered };
    }

    const inventory = _b64(toDelimited(built.columns, built.rows));
    const inv = await window.electronAPI.savePdfFile({
      base64:     inventory,
      filename:   INVENTORY_FILE,
      folderPath: folder,
    });
    if (!inv || !inv.ok) return { ok: false, error: (inv && inv.error) || 'The inventory file could not be written.' };

    /* The store feed carries target_customer_id and exists to map a
       provider's own store code to an address. On the merchant route the shop
       comes from the linked Business Profile, so there is nothing to send. */
    const store = route === 'provider' ? await window.electronAPI.savePdfFile({
      base64:   _b64(toDelimited(STORE_COLUMNS, buildStore({
        merchantId, storeCode,
        address: c.pharmacy_address || '',
        name:    c.pharmacy_name    || '',
        phone:   c.pharmacy_phone   || '',
      }))),
      filename:   STORE_FILE,
      folderPath: folder,
    }) : { ok: true, path: null, skipped: true };

    /* The primary product feed, written only when a photo address is set:
       a product source is a separate thing to register in Merchant Center
       and most installs will not have one. A failure here never stops the
       inventory file, which is the one that changes every day. */
    let products = null;
    if (imageTpl) {
      products = await verifyAddresses(
        buildProducts({ categories, selected, imageTemplate: imageTpl,
          linkTemplate: linkTpl, photoHashes: await DB.productPhotoHashes() }),
        opts.checkUrls || checkUrlsVia);
      if (!products.error && products.rows.length) {
        const file = await window.electronAPI.savePdfFile({
          base64:     _b64(toDelimited(products.columns, products.rows)),
          filename:   PRODUCT_FILE,
          folderPath: folder,
        });
        products.path  = file && file.ok ? file.path : null;
        products.error = file && file.ok ? null : ((file && file.error) || 'not written');
        if (products.path && opts.upload) {
          products.upload = await window.electronAPI.googleSftp('upload',
            { name: PRODUCT_FILE, data: _b64(toDelimited(products.columns, products.rows)) });
        }
      }
    }

    /* WHAT THE ADDRESS CHECK FOUND, KEPT so SettingsHealth can warn about it
       afterwards. The result line on the page says it already, but the page
       is opened now and then while the ⚠ badge is seen every day, and a
       product silently dropped from the feed is exactly the kind of quiet
       failure this project keeps paying for.
       Recorded HERE and not in syncNow because the daily scheduled build
       calls runNow directly whenever the SFTP upload is switched off
       (scheduler.js), so a status written only in syncNow would miss the
       nightly run entirely — which is the run that matters. */
    recordStatus({
      lastBuild:        Date.now(),
      photoUnreachable: (products && products.photoUnreachable) || 0,
      linkUnreachable:  (products && products.linkUnreachable)  || 0,
    });

    const upload = opts.upload
      ? await window.electronAPI.googleSftp('upload', { name: INVENTORY_FILE, data: inventory })
      : null;
    return {
      ok: true,
      upload,
      products,
      inventoryPath: inv.path,
      route,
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

  /* MERGE, never replace. runNow records what the address check found and
     syncNow records the upload's outcome — and syncNow CALLS runNow, so a
     plain setItem of { error, lastSuccess } would wipe the counts written
     moments earlier. One writer, so neither can clobber the other.
     A store that refuses the write must not fail the feed build: the counts
     are a report, and losing them is better than losing the file. */
  function recordStatus(patch) {
    try {
      localStorage.setItem(SYNC_STATUS_KEY, JSON.stringify({ ...syncStatus(), ...patch }));
    } catch (_) { /* nothing to do, and nothing worth failing a build for */ }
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
      /* A product feed that failed to upload is reported too. It is a
         separate file and a separate Merchant Center source, so letting it
         fail behind a green inventory upload is the silent-success trap. */
      const productError = result.ok && result.products && result.products.upload &&
        !result.products.upload.ok ? `Product feed: ${result.products.upload.error}` : '';
      const error = result.ok
        ? (result.upload.ok ? productError : result.upload.error)
        : result.error;
      result.syncError = error;
      const lastSuccess = error ? syncStatus().lastSuccess : Date.now();
      recordStatus({ error, lastSuccess });
      return result;
    } finally {
      syncing = false;
    }
  }

  return {
    INVENTORY_COLUMNS, LOCAL_INVENTORY_COLUMNS, STORE_COLUMNS, PRODUCT_COLUMNS, inventoryColumns,
    INVENTORY_FILE, STORE_FILE, PRODUCT_FILE,
    localTimestamp, availabilityFor, productAvailability, cleanTitle, isShouting,
    productId, productKey, gtinFor, excludedReason,
    fillTemplate, priceFor, feedRow, productRow, buildInventory, buildProducts,
    verifyAddresses, applyLinkColumn, recordStatus,
    buildStore, toDelimited, runNow, syncNow, syncStatus,
  };
})();
