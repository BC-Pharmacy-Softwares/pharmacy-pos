# AGENTS.md — Project Context & Work Log

> **For Codex:** Read this first. It captures what this project is, what's been built,
> the conventions to follow, and key lessons learned. **Update this file** whenever you
> complete meaningful work (add to the Work Log, bump the version, note new gotchas).
> Keep it accurate — a future session relies on it to continue seamlessly.

---

## What This Project Is

A **Pharmacy POS** — a Windows desktop app (Electron) for a Canadian pharmacy.
Vanilla JS front-end + SQLite (sql.js/WASM), packaged as a Windows `.exe`.
Integrates with **WinRx** (dispensing system, via SQL Server) and **McKesson PharmaClik**
(wholesaler, via SOAP web services). Card payments support **Clover**, configurable
**Moneris Core Semi-Integrated (beta)**, and **standalone** terminals.

The user (pharmacy owner) runs the **installed `.exe`** on Windows. The developer machine
is a Mac (this repo). **Codex cannot run the app** — the user tests on Windows and reports back.

---

## Critical Workflow Facts

- **User runs the packaged `.exe`**, NOT from source. So:
  - Changes to **`js/`, `css/`, `index.html`** live in `resources/app/` → take effect after rebuild (or manual file copy into the install folder).
  - Changes to **`electron-app/main.js`, `preload.js`** are sealed in `app.asar` → **require a rebuild**.
  - **When in doubt: rebuild.** Build command on Windows: `cd electron-app && BUILD-WINDOWS.bat`
- **Codex is on Mac, cannot run/preview the app.** Ignore "preview server" hook nudges — verify by `node --check` on edited JS files instead.
- After editing any `js/*.js`, **bump its `?v=N` query string in `index.html`** so the app doesn't serve a cached old copy.

---

## Versioning (started this convention)

- **Single source of truth:** `js/version.js` → `window.APP_VERSION`
- **Must stay in sync with** `electron-app/package.json` `"version"` (that names the installer `.exe`).
- Shown in-app on the **login screen** and **Settings top-right**.
- Scheme: `MAJOR.MINOR.PATCH`. Most builds = PATCH bump.
- **Current source version: 2.1.47**
- When making a build, bump both files and note it in the Work Log below.

---

## Architecture / Key Files

```
pharmacy-pos/
├── index.html              # loads all JS (with ?v= cache-busting)
├── js/
│   ├── version.js          # APP_VERSION
│   ├── db.js               # SQLite schema + all DB functions
│   ├── config.js           # encrypted config store (AES); Config.get/set/setMany
│   ├── auth.js             # PIN login, lockout, roles
│   ├── app.js              # router
│   ├── screens/
│   │   ├── login.js        # PIN pad + first-run setup
│   │   ├── pos.js          # MAIN sales screen, payments, BTC popup, refunds (largest file)
│   │   ├── patient.js
│   │   ├── transaction.js
│   │   ├── narcotics.js    # register, ledger, WinRx import, counts and reconciliation
│   │   ├── settings.js     # ALL settings tabs (largest file)
│   │   └── reports.js      # reports + McKesson order/receive + BTC log
│   ├── api/
│   │   ├── mckesson.js     # SOAP: catalog/upload/invoices (via electronAPI.mckessonSoap)
│   │   ├── terminal.js     # selects Clover, Moneris or standalone
│   │   ├── clover.js       # talks to local Clover bridge
│   │   ├── moneris.js      # configurable Moneris Core adapter (beta)
│   │   ├── pharmacy-dashboard.js  # WinRx lookups (via local SQL API or Cloudflare worker)
│   │   └── email.js
│   ├── utils/
│   │   ├── print.js        # receipts, A5 docs, Code128 barcode
│   │   ├── shelf-tags.js   # shelf price tags + EAN/UPC barcodes
│   │   ├── scheduler.js    # scheduled report emails, backups and Google feed
│   │   ├── ar.js           # accounts receivable calculations
│   │   ├── narcotics.js    # count-book rules, movements and import health
│   │   ├── tax.js, audit.js, report-print.js
│   └── parsers/            # barcode.js, webcat.js (McKesson catalog format)
├── electron-app/
│   ├── main.js             # Electron main: SQL conn, IPC handlers, Clover bridge spawn, McKesson SOAP, PDF/print
│   ├── preload.js          # exposes window.electronAPI.* to renderer
│   ├── package.json        # version + electron-builder config
│   └── icon.ico            # pharmacy logo (6 PNG-frame sizes incl 256)
├── clover-local-pay/
│   └── server.js           # WebSocket bridge to Clover Network Pay Display
├── README.md               # full user & setup guide
├── SQL-SETUP.md            # how to make the read-only SQL login
└── AGENTS.md               # this file
```

---

## Key Lessons / Gotchas (don't re-learn these)

1. **McKesson uses TWO numbers** (from WinRx → Supplier screen):
   - **Account #** (e.g. 123456) → used for **order upload** (`AccountNumber`)
   - **Customer #** (e.g. 1234567) → used for **invoices & catalog** (`CustomerNumber`)
   - Config keys: `mckesson_account`, `mckesson_customer`. Mixing them up gives the
     confusing fault **"Invalid User Type"**.
2. **McKesson SOAP needs the correct SOAPAction** or the TIBCO ESB returns its WSDL instead
   of a result. Actions: `UploadOrderOp`, `AllNew`, `InvoiceByDate`, `getInvoices`, `getCatalog`.
   Element structure is case-sensitive (e.g. `ItemIDType`, `Action_Type` with underscore for ByDate).
   All SOAP runs through `window.electronAPI.mckessonSoap` (Node, no CORS).
3. **WinRx barcode** on receipts encodes only `RCPT{PHN}` in the bars; the human-readable
   label is `RCPT{PHN} - {GIVEN} {SURNAME} {DD-Mon-YYYY}`. Encoding the whole label breaks scanning.
   Parse DOB as a local date string (not `new Date()`) to avoid timezone day-shift.
4. **Config.set race condition:** calling `Config.set` many times concurrently (Promise.all)
   races — each does load-modify-save. Use **`Config.setMany({...})`** for multiple keys.
5. **Clover bridge** now runs IN-APP via `ELECTRON_RUN_AS_NODE=1` + `process.execPath`
   (no separate Node install, no shortcut). Device config is entered in Settings →
   written to `clover-local-pay/.env` via `electronAPI.saveCloverEnv` → bridge restarts.
6. **savePdfFile / mckessonSoap / saveCloverEnv** are IPC handlers in `main.js` exposed via
   `preload.js` → renderer calls `window.electronAPI.*`. New IPC = edit BOTH main.js and preload.js + rebuild.
7. **icon.ico** must be a real multi-size ICO with a 256×256 frame or electron-builder fails.
   Built via Python PIL writing PNG-compressed frames.
8. **`window.prompt()` does NOT work in Electron** (Chromium disables it → silent no-op/undefined).
   Never use it. Use an in-app modal. `alert()`/`confirm()` DO work. (This silently broke Hold + Email receipt.)
9. **DB encryption key MUST be stable & independent of the config/login passphrase.** The config key
   (`Config._cryptoKey`) changes mid-session (login flows call `unlock(...)`), so encrypting the DB with it
   locks you out next launch. Use `Config.getDbKey()` (fixed string + salt). `_loadFromIDB` has a recovery
   path that tries legacy keys then re-saves under the stable key. Don't reintroduce `Config.unlock(null)`.
10. **`??` vs `0`:** `a ?? b` keeps `a` when it's `0` (only falls back on null/undefined). Bit us on Rx copay
    (`getRxTx` 0 clobbered a good RECOPAY). Use `> 0` checks for prices, not `??`.

---

## What's Been Built (feature state)

- **Till and shifts:** Staff sign in with a PIN and open a shift with a cash float. Scan
  a retail UPC or an Rx barcode, or add an item manually. The Rx path uses WinRx for copays
  and patient details. The cart supports discounts, price changes, held carts, quotes and a
  customer display. Opening and closing checklists capture temperatures and pharmacist sign-off.
- **Checkout and refunds:** Cash rounding, credit/debit, insurance, patient account, split
  tenders and zero-dollar pickups. The POS records line items and payments, adjusts tracked
  stock and waits for local persistence before handing off to the receipt flow. If persistence
  fails, the app reports it and retries. Staff can print, email or retrieve receipts and process
  returns, including partial and supported terminal refunds.
- **Patient records:** WinRx patient/Rx lookups, allergy alerts, statements, aging and write-offs.
  Customer-facing Rx lines use prescription numbers. With the PDF Receipt folder and document
  filing configured, pickup receipt PDFs can be attached in WinRx.
- **Stock and records:** McKesson catalog, orders, invoices and reviewed receiving; manual
  receiving, stock alerts, tax flags, promotions and shelf tags. BTC counselling and sales
  records sit alongside a separate narcotic perpetual register with WinRx dispense imports,
  physical counts and signed reconciliation. Open the register through Settings → Products &
  Checkout → Narcotic Inventory and confirm an eligible Admin or pharmacist PIN. The app warns
  when dispensing has never been imported or the last successful import is over seven days old.
- **Back office:** Searchable Settings with setup health checks, sales/tax/shift/BTC/AR reports,
  scheduled email reports, SQLite export/restore and nightly backups, staff name badges, and
  opt-in Google Local Listings feeds. Check for Updates links to the Windows installer download.

**Integration limits:**
- WinRx supplies dispensing data and McKesson supplies wholesaler ordering. The POS has no DUR
  or drug-interaction checking. Release installation is manual.
- Clover is the verified integrated terminal. Moneris Core is beta with an unconfirmed
  terminal message format. Standalone mode records a payment confirmed by staff on the device.
- Inbound WinRx fax handling was removed in 2.1.24. The pharmacy uses a separate fax app.

**Open / not done:**
- Cash drawer trigger: NOT implemented. Drawer connects via receipt printer (Xprinter XP-80) RJ11 port,
  opens via ESC/POS kick `1B 70 00 19 FA`. Options: (A) printer-driver auto-kick (no code),
  (B) app-triggered raw kick (needs raw printing on Windows). Awaiting user's printer test result + connection type (USB/Ethernet/Serial).
- McKesson invoice download returned "Invalid User Type" until Customer# fix — confirm stable.

---

## Work Log (newest first — append new entries here)

### 2026-12-05 — Daily Google SFTP inventory sync (POS 2.1.47)
- Google Local Listings can test a saved SFTP connection and upload inventory on demand or
  after the daily feed build. The app encrypts the password with the OS credential store,
  checks Google's SSH fingerprint, and retries failed scheduled runs while the till is running.
- Register the inventory filename in Merchant Center. The optional store file stays a manual upload.
  The Windows installer and a live Merchant Center upload still need verification.

### 2026-12-04 — Website photos and sync requests (POS 2.1.46)
- Website sync sends saved product photos to the shop and accepts sync requests from the website.

### 2026-12-04 — Bulk photo review tools (POS 2.1.45)
- Shows the saved photo alongside the generated preview and supports local rotate, crop and reset before saving.

### 2026-12-04 — Printed receipt footer image (POS 2.1.44)
- Receipt Design accepts a PNG, JPEG or WebP footer image for a review or survey QR, with a preview and remove action. An uploaded image prints beneath the receipt footer message.

### 2026-12-04 — Unknown barcode popup in receiving (Android 0.1.10)
- Receive order shows a popup for genuinely missing POS products and keeps the existing receipt draft.

### 2026-12-04 — Product bulk actions (POS 2.1.43)
- Products can sync selected rows to the website, opt individual items into the Google feed,
  review OpenAI photo previews one at a time, and delete selected custom products.
- Google individual opt-ins are additive to category opt-ins. The Products action
  writes the configured feed files for Merchant Center to pick up.

### 2026-12-04 — Handheld refresh (POS 2.1.42, Android 0.1.9)
- Adds Refresh connection to retry an interrupted connection or open the QR scanner when pairing is needed. Uses the existing POS product lookup.

### 2026-12-04 — Manual website sync (POS 2.1.41)
- Sync now runs on demand with the automatic five-minute schedule off.

### 2026-12-04 — Website shop sync (POS 2.1.40)
- Adds per-product opt-in and bulk controls, plus encrypted shop credentials in Settings.
- Imports paid orders once as ONLINE sales, confirms local persistence before acknowledgment,
  then publishes opted-in stock and hides removed listings. The Windows installer needs rebuilding.
- Uses till retail pricing. McKesson regular_unit_price is a cost field. DIN products stay
  excluded because the local catalog lacks a reliable prescription classification.

### 2026-12-04 — Product filters (POS 2.1.39)
- Products can combine negative stock, photo presence, brand presence and tag presence with existing search and facets. Both lists and CSV export use the same filters.

### 2026-12-04 — Product photo rotation (POS 2.1.38)
- Admins can rotate product photos clockwise in the product card and save the preview. Rotation runs locally.
- This release includes Android 0.1.8 and its dedicated Add product action.

### 2026-12-04 — Unknown barcode action (Android 0.1.8)
- Gives unused barcodes a dedicated Add product button beneath lookup and brings it into view. Restricted or inactive products still use the unavailable result.

### 2026-12-04 — Product photo action (POS 2.1.37)
- The product card places **Update image with OpenAI** beside the existing photo for admins, with a preview and discard action.

### 2026-12-04 — OpenAI product photo previews (POS 2.1.37)
- Admins can save an OS-encrypted OpenAI key and run /heroshot on a product photo uploaded from the PDA. The product card previews the result before saving it to the existing repository. Rebuild the Windows installer for the new IPC handlers.

### 2026-12-04 — PDA camera capture (Android 0.1.7)
- Product editing can take a photo with the Android camera or select one from the gallery.
  Camera images use the existing product-photo save flow. The APK works with POS 2.1.36.

### 2026-12-03 — PDA Help & setup (POS 2.1.36, Android 0.1.6)
- Added an offline in-app guide for pairing, product lookup, shelf counts, receiving and shelf tags. Updated both READMEs to explain which inventory the PDA changes and how catalogue matching works.

### 2026-12-03 — Branded PDA interface (POS 2.1.35, Android 0.1.5)
- Applied the POS green, cream and gold palette and added the PharmAid mark and connection status to the PDA header. Grouped the existing workflows in cards and styled the buttons, text fields and scan lists for touch.

### 2026-12-03 — PDA shelf-tag batches and desktop product photos (POS 2.1.34, Android 0.1.4)
- Clarified PDA actions and added a shelf-tag scan mode with copy counts. The Windows Shelf Tags screen loads queued PDA batches and uses current POS prices. The Windows product editor shows photos saved by the PDA. Compact labels keep space for product names.


### 2026-12-03 — PDA order receiving (POS 2.1.33, Android 0.1.3)
- Added a batch receiving draft with repeated unit scans, quantity review and a single confirmation. POS commits all lines together, audits each increase and deduplicates receipt retries. The PDA retains an unconfirmed receipt for the same till. Case conversion is manual.


### 2026-12-03 — PDA retail product editor (POS 2.1.32, Android 0.1.2)
- Added retail product details, editing, creation for unused barcodes, and one optional product photo stored in POS database exports. Existing stock-count and controlled-product checks apply. Photos can be used by a future catalog integration.


### 2026-12-03 — PharmAid POS PDA branding and pairing diagnostics (POS 2.1.31, Android 0.1.1)
- Applied the desktop app icon and the PharmAid POS PDA name to the Android pilot. The phone connects directly to the till's LAN address and distinguishes invalid QR, certificate, and network errors. Certificate pinning remains enabled. Pairing still needs verification on the staff network.

### 2026-12-03 — Android download QR and release packaging (2.1.30)
- Handheld Inventory has a separate download QR for the Android pilot APK. Tagged releases build both the Windows installer and Android APK before publishing either download.

### 2026-12-03 — Windows installer build (2.1.29)
- Built the Windows x64 NSIS installer locally from main at 75f3746, including the Android handheld inventory pilot. Verified packaged runtime assets. Installation and a live phone-to-till test remain pending.

### 2026-12-03 — Android handheld inventory pilot (2.1.28)
- Android companion scans a pairing QR and retail UPC/EAN codes for product lookup and shelf counts.
  The POS hosts a separate certificate-pinned HTTPS listener and confirms that a count reached local
  persistence. An inventory request ID makes count retries idempotent. See
  [Android build and Windows pilot setup](android-handheld/README.md).
- Sessions are authorized by an Admin and expire after one hour. Controlled products and patient
  data stay outside the handheld API. Built and verified the 2.46 MB Android debug APK. The
  Windows installer still needs rebuilding and a live phone-to-till test.

### 2026-12-02 — POS feature review (2.1.27)
- Reconciled this overview and the staff guide with the current checkout, terminal, inventory,
  reporting and WinRx flows. See [CLAUDE.md](CLAUDE.md) for the detailed release history.
- Documentation only. App version and installer are unchanged.

### 1.3.0
- **Database encryption at rest + recovery (Option 1):** the SQLite blob is now AES-GCM encrypted
  in IndexedDB. Uses a **dedicated, stable DB key** derived from a fixed string + salt (`Config.getDbKey`),
  **independent of the login/config passphrase** — see the lesson below. `db.js` `_saveToIDB` encrypts,
  `_loadFromIDB` decrypts; legacy plaintext DBs auto-migrate (no `PEDB` magic header → load as-is, re-saved encrypted).
  New `config.js`: `getDbKey`, `deriveKeyFromPassphrase`, `encryptBytesWith/decryptBytesWith`, `isEncryptedBlob`.
  Recommend pairing with **BitLocker** (key is in source → protects against file/backup theft, not source-level attacker).
- **CRITICAL fix — "Could not decrypt the database" lockout:** first DB-encryption build tied the DB key to the
  *config* key, which **mutates mid-session** — `login.js` called `Config.unlock(null)` (passphrase "null") after PIN
  login, so saves were encrypted under a different key than startup tried. Fix: (1) dedicated stable DB key (above);
  (2) `_loadFromIDB` recovery tries legacy keys `['null','pharmacy-pos-config-v1','default_pos_2024']` then re-saves
  under the stable key; (3) `login.js` no longer calls `unlock(null)` (`if (pp) await Config.unlock(pp)`).
- **Electron `prompt()` fixes:** `window.prompt()` is disabled in Electron/Chromium → silently no-ops. Replaced with
  in-app modals: **Hold cart reason** (`_askHoldReason`) and **Email receipt address** (`_askEmailAddress`).
  This was the real cause of earlier "Hold not working". (`alert`/`confirm` still work.)
- **Nightly DB backup:** Settings → Backup → "Automatic Nightly Backup" (enable + time + folder + Back Up Now).
  Scheduler (`scheduler.js` `runBackupNow` + `_check`) writes a plaintext `.sqlite` (restorable via Import) to the
  folder once/day (`auto_last_backup` guard). Reuses the `save-pdf-file` IPC (auto `YYYY-MM/` subfolders). One file
  per day (overwrites within the same day); no auto-prune. Point folder at OneDrive/BitLocker location.
- **EOD/SOD checklists rebuilt to the PODSA regulation form** (`docs/eod-template-reference.md` = source of truth).
  New engine in `checklists.js`: section regulatory badges, per-item legal citations (notes), **RPh-initials** fields,
  **Yes/No** dropdowns (narcotic/wholesaler order received), **cold-chain temp log** (current/min/max + ranges +
  out-of-range auto-flags excursion, **required**), editable **daily metrics**, header (RPh on duty/tech/closing time),
  and a sign-off with **CPBC #**. PDF output matches.
- **Two-signature model + stored signatures + sign-off modes:**
  - Anyone (tech) can complete the checklist; the **Pharmacist on Duty counter-sign is the required gate** (removed the
    hard block that stopped non-RPh from ticking RPh items — pharmacist attestation covers them).
  - Per-staff **stored signature** (draw once, `staff.signature`), **`signoff_mode`** (`'tick'` | `'pin'`, default pin),
    and **`checklist_defaults`** (JSON: routine items to pre-check). New `db.js` columns + `getStaff`; `Auth.verifyPin`
    (session-safe bcrypt check); reusable `js/utils/signature-pad.js`.
  - Sign-off popups (EOD/SOD `checklists.js` + in-sale counselling `pos.js` `_showRphSignatureModal`) get a **"Sign as"
    pharmacist picker** → auto-fills name/CPBC/signature, gates by mode (PIN re-entry = **same login PIN** via verifyPin,
    or tick attestation), stamps stored signature on the PDF. Draw pad kept as manual fallback.
  - **Checklist default pre-checks**: routine (non-regulatory) items only — regulatory/PODSA/RPh/Yes-No/temp items
    ALWAYS start unchecked (`Checklists.eligibleDefaultItems`, `itemId`, `isRegulatory`). Set in Staff edit.
- **Rx popup copay = $0 fix:** `_showPendingRxPrompt` add handler used `rxData?.unit_price ?? r.copay` — `??` keeps a
  fetched **0** (doesn't fall back). Now honors the displayed copay (RECOPAY) when >0 and only calls `getRxTx` for
  "price on add" (copay 0) rows. (`_showPatientProfileModal` was already fine — uses `r.copay` directly.)
  NB: if a "price on add" row still lands $0 after this, `getRxTx` returns empty for that Rx/branch while
  `getPatientProfile` got a copay — a WinRx query mismatch to reconcile later.
- **Drug-name privacy:** Rx items no longer show the medication name **anywhere on screen** (cart, receipt,
  customer display, scan-selection popups all show `Rx #<num> [Qty:n]`). The real name is kept on the cart item as
  `item.drug_name` (NOT displayed) and persisted to a new `transaction_items.drug_name` column. Used ONLY for the
  legal **BTC log** (`item.drug_name || item.description`) and the internal **WinRx pickup docs** — `print.js`
  `buildItemRows(items, revealRx)` / `generateReceiptHTML(..., revealRx)` take a `revealRx` flag; `generateReceiptBase64`
  + `generateFolderDocBase64` pass `true` (real name), the customer receipt (`printReceipt`) passes false (privacy label).
- **Counselling checkboxes still OPTIONAL on the RPh sign-off** (user not yet decided to require them).

### 1.2.0
- **Retail polish batch ("Phase A"):**
  - **Cart quantity stepper** — OTC/Custom cart lines have −/+ to change qty (Rx stays 1 = per-fill copay). `_changeItemQty`.
  - **Hold cart with reason** — ⏸ Hold button parks the cart with a label to localStorage `pos_held_carts` (multiple). Top-bar "Held" button + count badge. `_holdCartWithReason`, `_showHeldCartsModal`, `_getHeldCarts/_setHeldCarts/_refreshHeldCount`. (Separate from the auto-lock single-cart hold which uses `pos_held_cart`.)
  - **Print Quote** — 📄 Quote button prints a "QUOTE / ESTIMATE" (items+amounts, no payment) for delivery/patient. `_printQuote` (hidden-iframe print).
  - **Empty-cart tiles** — when cart is empty: "⏸ Resume Held Cart" (count, shows only if held) + "📋 Find Paid Receipt". Rendered inside `_updateDisplay` empty branch.
  - **Find Paid Receipt** — enter txn# → shows details → 🖨 Reprint + ✉ Email Receipt. `_showFindReceiptModal`, `_emailReceipt` (uses Print.generateReceiptHTML + EmailAPI.send; prompts for address, prefills patient.email).
- **Staff Name Tags** — Settings → Name Tags. Two presets (name-badge 2⅓×3⅜, credit-card 3.375×2.125). Pharmacy name+logo + employee name + designation + optional license#. `_renderNameTags`. Added **Designation/Title + License#** fields to Staff edit; `DB.updateStaff` now dynamic (includes designation/license_number); `staff.designation` column added.
- **Settings nav regrouped** into 5 sections w/ headers: Pharmacy Setup / Connections / Products & Pricing / Printing & Labels / Records & Reports. Header rows use `['__hdr__','Label']` sentinel in the nav array.
- **📁 Browse buttons** on all folder-path fields (WinRx doc inbox, BTC, Shift records). IPC `pick-folder` (dialog.showOpenDialog openDirectory+createDirectory) in main.js + `electronAPI.pickFolder` in preload. Wired via delegated handler on `[data-browse]` (value = input selector).
- **Patient Rx popups — billed-only + date filter:** both `_showPatientProfileModal` and `_showPendingRxPrompt` default to "Today", filter Today/Week/All/date-picker, select-all-shown, running total. `getPatientProfile` now queries **REFILL** (actual billed fills: REQTY, RECOPAY, REEFDATE, excl. REREVDATE) instead of RX (all on file) — so only billed Rx show, with billed qty + real fill date.
- **Fixed invisible buttons:** `var(--accent)` was undefined in CSS → replaced with `var(--primary)` (3 spots in pos.js).

### 1.1.0
- **Billed-qty fix:** Rx qty now pulls the latest non-reversed fill's `REFILL.REQTY` (billed),
  not `RX.RXQTY` (prescribed total). Key WinRx schema: REFILL table keyed by `RERXNUM`,
  fill date `REEFDATE`, reversed fills have `REREVDATE` set. Copay still from TXNS.AMT
  (REFILL.RECOPAY available if we ever want exact per-fill copay). TXNS has NO qty column.
- **Patient Rx popup — date-wise selection:** Today / This Week / All / date-picker filter,
  "select all shown", running total in footer. Defaults to Today for same-day pickup billing.
- **Silent print margins fix:** receipts laid out to PRINTABLE width (80mm→72mm, 58→48) and
  page sized to measured content height with margins:none — fixes right-edge clipping on the XP-80.
- **Opening (SOD) + EOD checklists integrated:** trigger on shift open/close; two-signature model
  (completed-by + RPh counter-sign w/ license), RPh-only items gated to pharmacist login,
  cold-chain temps, auto-filled EOD metrics; saves PDF to "Shift Records" folder + emails a copy.
  Templates in js/utils/checklists.js (BC/NAPRA wording — make editable for other provinces later).
- Confirmed: patient NEVER sees drug cost or markup (RECOST/REUPCHG) — only copay + qty.
- BUILD-WINDOWS.bat now also `npm install`s the Clover bridge deps so they're always bundled.
- Stale Clover "(npm start)" error message → points to "Save Clover Device".

### 1.0.0
- Set up versioning: `js/version.js` + shown on login & settings. package.json stays in sync.
- Created AGENTS.md (this file), README.md (full guide), SQL-SETUP.md.
- Clover device config moved into Settings (writes .env + restarts bridge in-app).
- Clover bridge auto-starts inside the .exe (ELECTRON_RUN_AS_NODE) — no more shortcut/.bat.
- McKesson: full integration working after Account#/Customer# split fix.
  Catalog (getCatalog), upload (UploadOrderOp), invoices (AllNew/InvoiceByDate/getInvoices) all via Electron SOAP bridge.
- McKesson invoice receive: OTC/BTC/Rx classification + review screen (Rx skipped); shelf-tag popup after receive.
- Phases 1–3 complete (see feature state above).

*(When you finish work, add a new dated entry above this line. Bump the version if you made a build.)*

---

## How a New Session Should Start

1. Read this file top to bottom.
2. Check **Current version** and the **Work Log** for the latest state.
3. Check **Open / not done** for what's pending.
4. Remember: user is on Windows running the `.exe`; you're on Mac and can't run it.
   Verify edits with `node --check`, bump `?v=` in index.html, and tell the user when a rebuild is needed.
5. When done, **update the Work Log and version** here.
