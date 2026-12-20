# Website brief — a product page the Google feed can link to

**For the website side (www.pill4.me). Nothing in the POS needs changing to make this work.**

Written 2026-12-09 against POS **2.1.64**. The ask is one route. Everything else here is the
reasoning, so nobody has to re-derive it.

---

## 1. The problem, in one line

Google Merchant Center reports **"Missing product page"** against the POS's local product feed,
and the POS cannot fill that column because **the feed's product id cannot be turned into a
pill4.me URL**.

| | |
|---|---|
| What the feed calls a product | `MK-204508` (McKesson item) or `CP-12` (custom product) |
| What the website serves | `https://www.pill4.me/shop/option-plus-acetaminophen-500mg-tablets` |

The slug is built from the product **name** — shortened, edited and de-duplicated
(`bayer-alka-seltzer-xst-otc`, `compound-w-skin-tag-remover`). There is no rule that gets from
one to the other, so the POS writes **no link at all** rather than guessing. That is deliberate:
a feed row that states something untrue is worse than a row with a field missing.

## 2. The website already has the key

The POS → website sync sends every opted-in product as:

```json
{ "source": "catalog", "id": 53965, "name": "...", "price_cents": 859, "qty_on_hand": 4, ... }
```

(`js/db.js`, `getShopProducts` — the `source`/`id` pair is the sync's primary key.)

The website is already keyed on that pair. Two pieces of existing evidence:

- product photos are stored as `.../product-images/pos/catalog-53965-<16 hex>.jpg`
- product skus come out as `POS-C37788`

So the lookup "give me the product whose (source, id) is (catalog, 53965)" is something the
website can already do. It just has no URL.

## 3. The change — one route

```
GET /shop/p/[source]/[id]          e.g.  /shop/p/catalog/53965
                                         /shop/p/custom/12

  → look the product up by (source, id)
  → 301 redirect to its canonical slug page   (/shop/option-plus-acetaminophen-500mg-tablets)
  → 404 if there is no such product
```

Notes:

- **301, not 302.** A permanent redirect tells Google the slug page is the canonical one, so the
  id URL does not get indexed as a duplicate.
- **Keep it out of `sitemap.xml`.** It is an addressing scheme for the feed, not a page for
  shoppers.
- **404 on an unknown id, not a redirect to the shop index.** Google disapproves a link that
  lands on a category or search page ("Generic page"); a hard 404 is the honest answer and is
  reported as a broken link, which is something somebody can act on.
- A same-domain hop onto the product's own page is fine. Google's "Generic page" rule is about
  *where you land*, not about whether a redirect happened.

**This is the more stable of the two URLs**, which is worth saying because the slug looks like
the more natural choice. Google: *"Whenever you change your URL, your landing page will need to
be evaluated and crawled."* The slug derives from McKesson's product description, which changes
on a catalogue sync. `catalog/53965` never changes.

## 4. Then one setting in the POS

Settings → Products & Checkout → **Google Local Listings** → **Product page address**:

```
https://www.pill4.me/shop/p/{source}/{pid}
```

Then **Build the feed now**, and `pos_products.txt` gains a `link` column.

(The field already exists and is currently empty — config key `google_product_link`. Available
placeholders are `{id}`, `{gtin}`, `{sku}`, `{source}`, `{pid}`, `{hash}`, `{hash16}`.
`{source}`/`{pid}` are exactly the pair in §2.)

## 5. Two things to check before registering the feed

**(a) Every product in the feed needs a page.** The POS writes the `link` column only if *every*
row gets a link — but this template always produces one, so a product whose id route 404s would
go to Google as a dead link. Google: *"If you do not provide a valid link, your products will be
disapproved."*

As of today the sitemap has **86** `/shop/<slug>` pages against **41** feed rows, so the website
is very likely a superset — but confirm it rather than assume. After building the feed, open four
or five `link` values out of `pos_products.txt` in a browser.

**(b) The landing page must match the feed** on title, price, currency and availability. The slug
pages already carry schema.org `Product` markup with CAD prices and an availability value, so this
half looks done; worth one spot-check against a feed row.

## 6. The alternative, which is no work at all

`link` is required **only** *"When using product pages with in-store availability"* — a plain free
local listing does not need one. So it is worth checking in Merchant Center whether that feature
is switched on for this account and whether the pharmacy wants it:

- **off** → the "Missing product page" issue goes away with no website change
- **on** → a shopper who finds the pharmacy on Google can click through to pill4.me

The recommendation is to build the route. The click-through is worth having, and the route is the
smaller half of the work.

## 7. What is NOT this

Other things Merchant Center reports on the same product, which this route does not fix by itself:

- **Pending initial review** — Google's queue after a data source is first registered. Wait.
- **Unverified inventory** — not a feed fault, but not a wait either: the pharmacy requests the
  check in Merchant Center (Settings → Add-ons → Verify your inventory data). Google waives it once
  "product pages with in-store availability" is approved, so do this page's route first.
  [About inventory verification](https://support.google.com/merchants/answer/14684499?hl=en)
- *(Fixed in POS 2.1.64, for the record: "Deprecated value [availability]" and "Excessive
  capitalization [title]" were both ours.)*

---

## Sources

- [Link \[link\]](https://support.google.com/merchants/answer/6324416?hl=en)
- [Missing product page with in-store availability URL](https://support.google.com/merchants/answer/14870412?hl=en)
- [Generic page](https://support.google.com/merchants/answer/6247490?hl=en)
- [Local product data specification](https://support.google.com/merchants/answer/14779112?hl=en)

POS side: `js/utils/google-feed.js` (`fillTemplate`, `productKey`, `productRow`),
`js/db.js` (`getShopProducts`), `js/screens/settings.js` (`#gf-link`).
Background on why the feed is shaped the way it is: **CLAUDE.md gotcha 20**.
