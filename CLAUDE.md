# CLAUDE.md — Project Context & Work Log

> **For Claude:** Read this first. It captures what this project is, what's been built,
> the conventions to follow, and key lessons learned. **Update this file** whenever you
> complete meaningful work (add to the Work Log, bump the version, note new gotchas).
> Keep it accurate — a future session relies on it to continue seamlessly.

---

## What This Project Is

A **Pharmacy POS** — a Windows desktop app (Electron) for a Canadian pharmacy.
Vanilla JS front-end + SQLite (sql.js/WASM), packaged as a Windows `.exe`.
Integrates with **WinRx** (dispensing system, via SQL Server) and **McKesson PharmaClik**
(wholesaler, via SOAP web services), and **Clover** (card terminal, via local WebSocket bridge).

The user (pharmacy owner) runs the **installed `.exe`** on Windows. The developer machine
is a Mac (this repo). **Claude cannot run the app** — the user tests on Windows and reports back.

---

## Critical Workflow Facts

- **User runs the packaged `.exe`**, NOT from source. So:
  - Changes to **`js/`, `css/`, `index.html`** live in `resources/app/` → take effect after rebuild (or manual file copy into the install folder).
  - Changes to **`electron-app/main.js`, `preload.js`** are sealed in `app.asar` → **require a rebuild**.
  - **When in doubt: rebuild.** Build command on Windows: `cd electron-app && BUILD-WINDOWS.bat`
- **Releases are built by GitHub (since 1.4.9).** Pushing a tag `v<version>` runs
  `.github/workflows/release.yml` on a Windows runner: it checks the tag matches `js/version.js` +
  `electron-app/package.json`, downloads `lib/` (git-ignored), `npm ci`s both packages, builds the
  **Setup exe only**, and publishes the GitHub Release that **Settings → About & Updates → Check for
  Updates** reads. So a release from the Mac is: bump both version files → **update the README banner
  + footer version** → commit → push `main` → `git tag v<ver> && git push origin v<ver>`.
  `BUILD-WINDOWS.bat` still works as a manual fallback.
  **Don't skip the tag.** 1.4.20 was committed, versioned and documented but never tagged, so the
  workflow never ran and `/releases/latest` served 1.4.19 — including to the in-app updater — until it
  was noticed weeks later. A release that is not tagged did not happen.
  **The link to give anyone who needs the app:**
  `https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases/latest` (always the newest).
- **Claude is on Mac, cannot run/preview the app.** Ignore "preview server" hook nudges — verify by `node --check` on edited JS files instead.
- After editing any `js/*.js`, **bump its `?v=N` query string in `index.html`** so the app doesn't serve a cached old copy.

---

## Versioning (started this convention)

- **Single source of truth:** `js/version.js` → `window.APP_VERSION`
- **Must stay in sync with** `electron-app/package.json` `"version"` (that names the installer `.exe`).
- Shown in-app on the **login screen** and **Settings top-right**.
- Scheme: `MAJOR.MINOR.PATCH`. Most builds = PATCH bump.
- **Current version: 2.1.73**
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
│   │   ├── settings.js     # ALL settings tabs (largest file)
│   │   ├── reports.js      # reports + McKesson order/receive + BTC log
│   │   └── narcotics.js    # narcotic count book: on hand, counts, receive/adjust, register page, WinRx sync, reconciliation
│   ├── api/
│   │   ├── mckesson.js     # SOAP: catalog/upload/invoices (via electronAPI.mckessonSoap)
│   │   ├── clover.js       # talks to local clover bridge
│   │   ├── terminal.js     # WHICH card terminal is in use (clover/moneris/standalone/none) — the POS asks this, not CloverAPI
│   │   ├── moneris.js      # Moneris Core Semi-Integrated driver (message format is configurable, NOT hard-coded)
│   │   ├── pharmacy-dashboard.js  # WinRx lookups (via local SQL API or Cloudflare worker)
│   │   └── email.js
│   ├── utils/
│   │   ├── photo.js        # THE one place a product photo is re-encoded (gotcha 22)
│   │   ├── print.js        # receipts, A5 docs, Code128 barcode
│   │   ├── shelf-tags.js   # shelf price tags + EAN/UPC barcodes
│   │   ├── scheduler.js    # automated daily/monthly report emails
│   │   ├── settings-health.js  # SettingsHealth (setup checks) + SettingsLink (error → setting deep links)
│   │   ├── ar.js           # THE Accounts Receivable reconciliation (one place — gotcha 12)
│   │   ├── narcotics.js    # THE narcotic balance engine (one place — gotcha 19)
│   │   ├── tax.js, audit.js, report-print.js
│   └── parsers/            # barcode.js, webcat.js (McKesson catalog format)
├── electron-app/
│   ├── main.js             # Electron main: SQL conn, IPC handlers, Clover bridge spawn, McKesson SOAP, PDF/print
│   ├── preload.js          # exposes window.electronAPI.* to renderer
│   ├── package.json        # version + electron-builder config
│   └── icon.ico            # pharmacy logo (6 PNG-frame sizes incl 256)
├── clover-local-pay/
│   └── server.js           # WebSocket bridge to Clover Network Pay Display
├── .github/workflows/
│   └── release.yml         # tag v<ver> → builds the Windows installer → publishes the GitHub Release
├── README.md               # full user & setup guide
├── SQL-SETUP.md            # how to make the read-only SQL login
└── CLAUDE.md               # this file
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
11. **Settings nav is data-driven — adding a setting means touching THREE things** (top of `settings.js`):
    `SETTINGS_NAV` (which group/page, `admin`/`desktop` flags, the one-line `about`), `SETTINGS_SEARCH`
    (one entry per findable setting: `t`, `tab`, `sel` = the field's `#id`, `k` = extra keywords), and the
    `_renderTab` switch. A setting missing from `SETTINGS_SEARCH` still works but **can't be found by search**.
    Also: **Reports reuses `.settings-nav` / `.settings-body` / `.settings-nav-item`** — new Settings styles must be
    scoped under `.settings-v2` or they leak into Reports. Error messages that say "Settings → X" must use the new
    names (Card Terminal, WinRx & McKesson → McKesson Login, Folders & Backup, Email & Reports) — and any NEW
    "Settings → …" phrase must be added to `SettingsLink`'s `MAP` in `settings-health.js`, or it won't become a link.
    New "is this set up?" checks go in `SettingsHealth.check()`. Use level **`warn`** only for things that are
    silently failing (records not saved, email can't send, backups off) — `warn` is what the POS ⚙ button counts,
    and a badge that's always lit gets ignored. Optional/unused features are **`setup`**.
12. **AR rules (1.4.9) — `js/utils/ar.js` `_reconcile()` is the ONLY place AR is computed** (patient page,
    statements, dashboard, the payment screen's "Current balance"). Don't add a second calculation — that is
    how the old app came to show two different balances. The rules: *collected* = money actually taken
    (`payments.method = 'AR'` is a charge, not a payment; a refund inherits its sale's payment mix via the
    `Refund for Txn #N` note); a copay belongs to **the Rx's owner in WinRx** (`/getRxOwners`), not the
    sale's linked patient; Rx numbers compare via `AR.normRx` (no leading zeros), PHNs via `AR.normPhn`;
    unmatched POS money becomes credit, never dropped. **`/getPatientProfile` is `TOP 60` — it's for the POS
    pick list only; AR must use `/getPatientBilled` (uncapped).**
13. **WEBCAT catalogue files mix record types — ALWAYS check position 1.** `P` = product (396 chars),
    `S` = specials/promotions (345 chars, a completely different layout, spec §2.4.2.2). Both carry the item
    number at 2–7, so parsing an `S` row as a product **overwrites the real product** via
    `ON CONFLICT(mckesson_item_no) DO UPDATE` — description becomes `REG00120…`, DIN/GTIN/prices go NULL.
    Three more field traps in the same spec (§2.4.2.1), all of which bit us:
    **GST/PST `F` = "Forced" means the tax APPLIES** (only `N`/blank are untaxed);
    **narcotic `N` = "narcotic, non-controlled" — it does NOT mean "no"** (`C` = controlled, blank = neither),
    so never write `narcotic_indicator !== 'N'` — use `WebcatParser.isNarcotic()` / `.narcoticClass()`;
    and **`regular_unit_price` is McKesson's unit COST**, never a retail price — don't put it in a price
    `COALESCE`. The UPC is three fields (104, 105–111, 112–116), and the spec says prefer GTIN anyway.
    Tests: `node tests/webcat.test.js` (needs `lib/`).
14. **`lib/sql-wasm.js`, `lib/sql-wasm.wasm`, `lib/bcrypt.min.js` are git-ignored** (the setup scripts
    download them). Any build from a fresh checkout — e.g. the release workflow — must download them first
    (sql.js 1.10.2, bcryptjs 2.4.3) or the app ships without its database engine and won't start.
    **This bit for real on 2.1.63.** The release workflow has downloaded them since 1.4.9, but
    **`BUILD-WINDOWS.bat` never did** — so a local build from a clone produced an installer that
    installs perfectly and then opens on *"sql.js not loaded. Run setup.bat first."* Nothing failed;
    the build was simply incomplete, which is the worst shape a build fault can take. Fixed in
    2.1.63's follow-up: the bat downloads them like the workflow does, and **both paths now check
    `resources/app/lib/sql-wasm.wasm` is really in the package afterwards** rather than trusting the
    electron-builder filters. The three URLs now live in **three** files (`setup.bat`,
    `BUILD-WINDOWS.bat`, `release.yml`) — `tests/packaged-binaries.test.js` fails if they drift.

15. **Card terminals go through `Terminal` (`js/api/terminal.js`), and the Moneris message format is a
    SETTING, not code.** Config `terminal_type` = `clover` (default — existing installs are unchanged) |
    `moneris` | `standalone` | `none`. `Terminal.mode()` is `auto` / `manual` / `off`; a selected but
    unconfigured terminal is `off`. Moneris does **not publish** the Core Semi-Integrated wire format
    (it ships with the merchant's integration package), so `moneris.js` builds requests from templates
    and reads replies by configured positions, and `terminal.log` (userData, card numbers redacted)
    records every exchange. **Do not hard-code a guessed format** — 1.4.11/1.4.12 were two releases of
    guessing at Clover's payload before 1.4.13 read a real one. The TCP socket lives in `main.js`
    (`terminal-socket` IPC, private IPv4 only, one exchange at a time). Any new driver must return the
    same shapes: sale → `{ ok, paymentId, amount(cents), cardType, last4, card, result }`,
    refund → `{ ok, refundId, amount, result }` — `payments.clover_payment_id` holds the reference for
    whichever terminal took the payment (the column name is historical). Never read more than the last 4.

16. **Never use mssql's global `sql.connect()` — always `new sql.ConnectionPool(cfg)`.** The global
    `connect(config)` IGNORES its config when a global pool already exists and returns the live one, so
    "open a second connection to test, then close it" closes the app's only connection. A closed pool
    answers every query with **"Connection is closed."** (`ECONNCLOSED`) and never recovers by itself.
    Also: `!!sqlPool` is not "connected" — use `sqlPoolIsLive()` (`pool.connected`). All WinRx routes sit
    behind `ensureSqlPool()` (reconnect on demand, single-flight, 5 s cool-down); a new route that calls
    `sqlPool.request()` MUST be added to `SQL_ROUTES` — `tests/sql-pool.test.js` fails if it is not.

17. **Writing into one of WinRx's OWN tables: NEVER leave a text column NULL.** WinRx's screens
    are VB/WinForms and read columns with `Conversions.ToString()`, which throws
    `InvalidCastException: 'DBNull' to 'String'` on the first null — killing the whole screen before
    it paints, not just that row. 2.1.10's fax writer filled only the columns it mapped and left
    `SRFAXID`, `SRFAXFILENAME` and `FAXNUM` null; **one POS row took WinMail's Fax Inbox tab down on
    load** (`DisplayInbox`, `frmMain.cs:1473`). WinRx's own writers always populate them, so they
    never null-check. Any row we insert must look structurally like one of WinRx's: `/saveDocument`
    writes `''` into every writable text column, through the one rule `_isWritableText`
    (`_tableColumns` supplies the identity/computed flags), skipping identity and computed columns.
    **Any new INSERT into a WinRx table must do the same, or it is a screen waiting to die.**
    **`/saveDocument` is now the ONLY thing this POS writes into WinRx.** The inbound-fax feature was
    **deleted in 2.1.24** — the pharmacy runs a standalone application for faxes — so `copy-fax-file`,
    `fax-schedule`, `list-fax-files`, `/getFaxInbox`, `/pushFax`, the Settings page, the `fax_pushes`
    table and `tests/fax-inbox.test.js` are all gone. Don't rebuild it from this file; `git log` has
    the history if it is ever wanted back. What that feature proved and is still worth knowing:
    WinRx stores an inbound fax the way it stores a document (a file in a folder plus a row naming
    it), **WinMail writes that row itself** from watching its fax folder, so a POS row as well meant
    one fax listed twice with the POS's entry blank.
    **`ERX` IS NOT A FAX TRAY AND CANNOT BE MADE ONE.** Read off this pharmacy's database on
    2026-11-29: its ~80 columns are a structured prescription (`XDRUG`, `XDIN`, `XSIG`, `XDOSE`,
    `XROUTE`, `XFREQ`, `XQTY`, `XREFILLS`, `XDRSURNAME`, `XPHN`, `XSTATUS`, `XASSIGNEDUSER`) with
    **no filename, path, image or blob column anywhere**, and **`XFAX` is the sender's fax NUMBER**,
    not a file. The full list is in `docs/data-mapping-reference.md` §1. Re-check after a WinRx
    upgrade with `/schema-search`; do not build a writer for it on a guess.
    **This install connects as an ADMIN login (`oatwin`), not the read-only `pos_user` of
    `SQL-SETUP.md`, so no GRANT is needed here** — and that also means a POS bug can write anywhere
    in WinRx, which is how 2.1.10 managed to take WinMail down.
    **Do NOT add `/save-pdf-file` to `SQL_ROUTES`** — it only writes a file, and putting it behind
    `ensureSqlPool()` would stop PDFs saving exactly when WinRx is down.

18. **Several Claude sessions can share this checkout, and `git diff -U0` + `git apply --unidiff-zero`
    CANNOT split their work.** Three sessions wrote this tree at once (2.1.1, fax, narcotics), with
    `main.js`, `settings.js`, `pharmacy-dashboard.js`, `settings-health.js` and `index.html` holding
    more than one session's edits. Zero-context hunks give git nothing to verify placement against, so
    dropping some hunks silently misplaces the rest — **and `git apply --check` still passes**. It
    spliced one session's handler into the middle of `_renderBackup`, caught only by `node --check`.
    The sound way, used for both 2.1.1 and 2.1.2: **rebuild each shared file as `HEAD` + your own
    edits**, stage those blobs (`git hash-object -w` + `git update-index --cacheinfo`) so the working
    tree keeps everyone else's work, then extract the staged tree and run `node --check` + the whole
    suite against exactly what is about to be committed. Also: a read-modify-write of a whole file can
    land in the same second as another session's — re-read immediately before writing.

19. **The narcotic count book: a PHYSICAL COUNT NEVER SETS THE BALANCE, and
    `Narcotics.balances()` is the only place a balance is computed** (same rule as AR,
    gotcha 12). A count writes `entry_type='count'` with `qty = 0`, carrying `counted_qty` and the
    `expected_qty` **snapshotted at that moment**; the book is only brought into line by a separate
    signed `count_adjust` that references the count. So the discrepancy stays on the register page
    after it is settled — which is the entire point of a perpetual inventory, and why a count must not
    just overwrite the number. Snapshotting `expected` also matters: recomputing it later would give a
    different answer once more movements land, and the variance would stop being reproducible.
    Three more traps in the same feature:
    **(a) The ledger is append-only.** No UPDATE, no DELETE — a wrong row is `voided` with a reason
    and a name, stays on the printed page struck through, and drops out of the balance. The ONE
    exception is `DB.narcResetBook()` (2.1.12), for a register built while trying the feature out:
    it empties the book **wholesale or not at all** — no date range, no single drug, because a partial
    delete leaves a book that reads as complete and is not — Admin only, the word RESET typed, one
    transaction, audited as `NARCOTIC_RESET`. Correcting a book in USE is still void + count + a
    signed adjustment.
    **(b) The sign comes from the entry TYPE, never the caller** (`NARC_IN` / `NARC_OUT` in `db.js`).
    A caller that picks its own sign is how 1.4.5 charged a customer for a refund.
    **(c) `/getNarcoticDispenses` is filtered to the register's DINs, so it can NEVER report a drug
    that is MISSING from the register.** The "dispensed but not registered" warning therefore has to
    come from the unfiltered `/getDrugCandidates` — asking the filtered query and counting its misses
    always returns zero and quietly implies the register is complete. Caught by a test, not by review.
    Also: a reversed fill is booked as the dispense **and** a reversal, both dated. AR filters
    reversals out (no money is owed); inventory must not, so the two must never share a query.
    **(d) DISPENSING IS THE ONE SIDE OF THE BOOK THE POS CANNOT SEE FOR ITSELF, and the import
    is a button somebody presses.** WinRx is the authority on what left the shelf; the POS
    computes the perpetual from imported movements plus receipts (WinRx has no on-hand column
    anyone has found). So if nobody presses *Import dispenses*, **every balance silently reads
    HIGH and the register looks complete** — and there is no second record to catch it, because
    **a prescription that is 100% covered never reaches the till at all** (owner, 2.1.27:
    "if something is 100% covered, it does not go through POS"). `/getNarcoticDispenses` is
    deliberately free of any money condition — no `TXNS` join, no `RECOPAY` filter — so a
    $0-copay fill imports like any other, and nothing in the till posts an Rx dispense
    (`_pendingBtcLog` only ever carries scanned behind-the-counter *products*), so there is no
    double-count either. `narc_last_sync` was written from 2.1.3 but **only the sync page read
    it**, so nothing warned; 2.1.27 reports a never-run or >7-day-old import as a **`warn`** in
    `SettingsHealth` and as a banner above the balances on the dashboard. A register whose
    drugs have **no DIN** is `setup`, not `warn` — hand-entered and BTC-only registers are a
    legitimate setup WinRx cannot contribute to, and a badge that is always lit gets ignored.


20. **Google Local Listings: ANSWERED on 2026-12-06 — Point of sale sources is NOT open to a shop
    submitting for itself, and the feed is OPT-IN per category.** 2.1.23 to 2.1.47 shipped this
    against an unconfirmed assumption; Merchant Center settled it by refusing all 41 rows with
    **"Invalid target customer — No permission to upload data for this customer"**, 0 affected
    stores. The file parsed; the account is not allowed to send it.
    **The evidence, so nobody re-litigates it.** Google's Merchant API says it outright: *"Use the
    LFP sub-API if you are an approved third-party data provider submitting local data on behalf of
    merchants. If you are a merchant submitting your own local inventory directly, use the
    Inventories sub-API instead."* The partnership page lists **named current data partners**
    (Shopify, Locally, Epicor…) and says *"You must be working with an approved third party data
    provider."* And "How to onboard a retailer" describes the handshake: the **retailer picks the
    provider in Merchant Center**, which *"sends an email to you with the retailer name, Merchant
    Center ID, and POS data provider account ID"* — **that email IS the authorisation**, and
    `target_customer_id` is the ID it carries. So the column was never wrong and **no value of it
    fixes this**: there is no authorisation behind the upload. Do not "fix" this by changing the
    number, and do not reopen the question without new evidence.
    **CONFIRMED FROM THE OTHER SIDE on 2026-12-10 — and it CLOSES the question rather than
    reopening it.** Merchant Center emailed the owner: *"Your request to allow Pointy to provide
    point-of-sales sales and inventory data to show local products on Google has expired because
    we haven't received the data from your point-of-sales or inventory data provider."* So this
    account HAD picked a provider — **Pointy**, which is Google's own Local Inventory app — and
    the request lapsed. Google's onboarding page (answer/15243706) gives the mechanism: *"If you
    don't send data to Google within 14 days from this email's send date, we mark the request
    rejected."* The email says "expired" and the page says "rejected"; same thing, so nobody
    should hunt Merchant Center for an "expired" status. **Nothing could ever have arrived:** the
    Local Inventory app reads stock from a till Google supports (Clover, Square, Lightspeed) or
    from the Pointy box wired to the barcode scanner, and this POS is neither. **The
    authorisation attaches to the PROVIDER's account, not to this account's SFTP** — the email to
    the provider carries a *POS data provider account ID*, and that is what the data goes up
    under. Google does not say so in as many words (both onboarding pages were fetched and
    neither answers it), so that is a conclusion and not a quote — but it is the only reading
    consistent with our own upload being refused from our own SFTP. **A live provider request
    would not have changed that refusal, and re-sending one changes nothing either**, which is
    exactly what the expiry email invites you to do. There IS a Local Inventory app on the Clover
    app market and Canada is supported, but this pharmacy's Clover is a payment terminal only —
    the POS sends it an amount, never a product list — so it holds no catalogue for that app to
    publish. Not checked on the device; inferred from how the bridge works.
    **2026-12-11 — THE MERCHANT ROUTE IS WORKING. The first file of ours Google has ever
    accepted.** The owner sent Merchant Center's own *Needs attention* .csv and four screenshots,
    and they settle three questions this file has carried since 2.1.23. (1) **`pos_products.txt`
    is registered and being read** — it is named in the *Data source* column of every row of the
    All products table, 125 products are in the account, and products show green ✓ *"showing on
    Google but has limited discoverability"*. (2) **The local inventory source is being read
    too**: *Missing local inventory data*, the whole subject of 2.1.65, appears **nowhere** in a
    23-product issue list, while *Unverified inventory* and the *Local inventory ads* traffic
    type do — and *Unverified inventory* is Google's shelf-verification programme, which can only
    be reached once local inventory exists. (3) **The store code must therefore be right**, since
    no row reports an invalid or missing one. Do not re-open any of the three. The 125 are more
    than the ~42 ours writes, so the rest are the website crawl of 2.1.52 — but every one of the
    23 needing attention is an `MK-…`, i.e. ours.
    **THE CEILING IS NOT TECHNICAL, AND THIS IS THE THING TO KNOW BEFORE SPENDING ANOTHER
    RELEASE HERE.** Six of the 23 are refused under Google's **Healthcare and medicines** policy:
    *Prescription drugs* (4 — Gravol Ginger, Gravol Natural Source, Betadine Spray, Betadine
    Gargle), *over-the-counter* (2), *misleading claims* (2 — Magnesium Citrate, Coenzyme Q10).
    Every one is ordinary front-shop stock, and Google's text is *"providers must be certified by
    LegitScript or NABP"*. So gotcha 20(a)'s warning — that the policy is written around
    accredited **online** pharmacies — is now confirmed in practice rather than feared:
    **Google will not take a shop-counter medicine from an uncertified account, and no change to
    this POS alters that.** The only moves are the certification or leaving those products out of
    the feed. Do not "fix" these in code.
    **AND THE FAULT THAT WAS OURS: the feed published two addresses it had never checked**
    (fixed in 2.1.67). *Broken image link* on 6 products, *Product page unavailable* on 8. Both
    the `image_link` and the `link` are built by `fillTemplate` from a template aimed at somebody
    else's website, so the POS asserted as fact two things it had no grounds for — which is
    precisely what rule (c) below forbids. **The likely cause of the dead photos, and a trap
    worth naming: a photo only reaches the website through the WEBSITE SHOP sync.**
    `getShopProducts` reads `WHERE sync_to_shop=1` and is the only caller of `uploadPhotos`,
    while the Google feed opts in by category and `sync_to_google`. Two independent ticks, so a
    product in the feed but not in the shop has a photo in the POS, an address in the feed and
    nothing at the far end. **Not confirmed against the till** — the database is encrypted and
    this is read off the code — but the fix does not depend on which cause it is.
    `verifyAddresses` loads every address before publishing: a dead **photo** drops its product
    (Google will not take a product with no picture anyway), a dead **page** drops the `link`
    COLUMN and keeps every product (link is optional for a free local listing, and the column is
    all or nothing, so one dead page would otherwise cost every row). **Every photo failing
    writes nothing at all** rather than an empty file — that would withdraw the whole catalogue
    from Google over one outage — and a check that cannot run publishes as before while SAYING
    the addresses went unchecked.
    **2.1.68 reports the drop through `SettingsHealth`**, because a product that silently
    vanishes from the feed is a quieter failure than the one 2.1.67 removed. `runNow` records
    `photoUnreachable` / `linkUnreachable` into the `pos_google_sync_status` blob through
    **`recordStatus`, which MERGES** — `syncNow` calls `runNow` and used to overwrite the whole
    blob, so a second writer would wipe the counts every time. It is recorded in `runNow` and not
    `syncNow` because the daily scheduled build calls `runNow` directly whenever the SFTP upload
    is off. The warning fires only on a build that really dropped photos and **never on the
    opt-in mismatch alone** — the photo template may point anywhere, so a standing "not ticked
    for Website shop" warning would be the badge that is always lit (gotcha 11).
    `DB.googleFeedPhotosNotOnShop` supplies that count as the likely **fix**, and asks
    `canSyncShopProduct` rather than re-writing it, so a DIN or Rx product nobody could tick is
    never counted.
    **The merchant's OWN route, which IS open:** a **primary product source** (Data sources →
    Product sources) plus a **Local product inventory data source** — **NOT a supplemental
    source**, which is what this file and the POS said from 2.1.48 to 2.1.64 and what 2.1.65
    corrected. Google's *How to fix: Missing inventory data* (answer/14980864) says to use the
    Local product inventory type; a supplemental source adds columns to a product feed and is
    never read as stock, so the file uploads, processes with **no error at all** and shows a
    recent timestamp while every product reports **"Missing local inventory data"**. The local
    inventory source carries **no `target_customer_id`** — `store_code`, `id`, `quantity`, `price`,
    `availability` — and *"Use the same ID values in both your product data and local inventory
    data"*, which is why `productId()` is asked by both builders and neither invents one.
    **The local INVENTORY spec's required three are `id`, `store_code` and `availability`**
    (answer/14819809); `price` and `quantity` are optional, and `store_code` "must match the
    store codes that you submitted in your Business Profiles" and is **case-sensitive**. The
    attribute is **`id`** — Merchant Center's own banner calls it `[item_id]`, which is loose
    wording and must not be used to "fix" a correct header.
    The **local product data spec** (answer/14779112, not the online one) is shorter than people
    expect: **id, title, description and image_link required**; `gtin` required for a new product
    that has one; `brand` required for a new product; `price` recommended here and required in the
    inventory source; and **`link` is OPTIONAL for a free local listing** — required only for
    "product page with in-store availability". The one genuine blocker is the photo: *"If you have
    no image of the item, you cannot submit the item."* 2.1.48 writes `pos_products.txt` for this
    route, taking each photo's **web address from a template the owner sets** (`{source}`, `{pid}`,
    `{id}`, `{gtin}`, `{sku}`) — the POS cannot know where somebody else's website serves a
    picture, so it asks instead of guessing, and a product with no photo in the POS is skipped and
    counted. Google also wants a claimed, verified Business Profile whose **case-sensitive**
    store code matches the feed.
    **The product minimum is quoted DIFFERENTLY on different Google pages** — "at least 50
    GTIN-identifiable products" on the retailer-onboarding page, but *"At least one physical
    store with at least 11 identifiable products"* on **answer/15222876**, the provider
    get-started page. Both are eligibility for the PARTNERSHIP programme rather than for a shop
    submitting its own data, so neither is confirmed to bind the merchant route. Quote 11 and 50
    as what they are instead of picking one and stating it as fact (this file said 50 flatly, and
    it was repeated to the owner as if settled).
    **Two more things answer/15222876 settles, and both matter if the provider route is ever
    revisited:** a merchant joining it *"must not already be using the local inventory ads feature
    to show their local products on Google"* — the two routes are therefore **mutually
    exclusive**, and self-submitting now would have to be unwound before a provider could take
    over; and the merchant *"must be willing to allow Google to perform in-store inventory
    verifications in a subset of their stores"*, so Google reserves the right to check the shelf
    against the feed. On that route the Business Profile store code is **optional** — a provider
    may send its own codes mapped to addresses in a store feed, which is what `pos_store.txt`
    is for.
    **A successful SFTP upload is NOT acceptance**, and the POS cannot read Merchant Center's
    processing results — so the page says so, and `SettingsHealth` warns while the daily upload
    runs without the owner having confirmed Google accepts it (`google_feed_authorized`). That tick
    box exists because an unknown somebody must look up is better recorded than assumed; it also
    stops the warning being a badge that is lit for ever (gotcha 11).
    Three rules `js/utils/google-feed.js` exists to hold, and a test fails on each:
    **(a) Nothing is published unless somebody ticked its category.** An opt-OUT list would publish
    a new McKesson category the day it appeared in the catalogue. Google's Healthcare & medicines
    policy writes Canada's OTC *and* prescription rules around accredited **online** pharmacies and
    says nothing about a shop counter; prescription opioid painkillers are suspended *"upon
    detection and without prior warning"*. Behind-the-counter, narcotic and controlled rows are
    refused on top of the opt-in, never instead of it.
    **(b) A price is `DB.effectivePrice` and never `regular_unit_price`** — that is McKesson's COST
    (gotcha 13), and 1.4.17 already printed cost as a public shelf price once. Google wants the
    price **excluding tax** for Canada, which is how the POS stores it, so nothing is added.
    **(c) An unknown is left out and counted, never sent as a fact.** No GTIN, no price, or an
    untracked `qty_on_hand` means the row is skipped with a reason on screen. Google requires
    availability to match the shelf, and a wrong "in stock" sends a customer across town.
    **(d) THE TWO FILES ARE TWO SPECIFICATIONS, AND `availability` IS WHERE THEY DIFFER.**
    The **local inventory** spec (answer/14819809) defines it and requires it, with four values:
    `in_stock` · `limited_availability` (1–2 on hand) · `on_display_to_order` ·
    `out_of_stock`. The **local product** spec (answer/14779112) **does not define
    `availability` at all**, so a product row is read against the ordinary product data rules,
    whose values are `in_stock` / `out_of_stock` / `preorder` / `backorder`. One function
    wrote both files, so a product with 1–2 on hand went to Google as `limited_availability`
    in the product feed and was reported as **"Deprecated value [availability]"** (2.1.64).
    `productAvailability()` folds that one value; the thresholds still live only in
    `availabilityFor()`, so the two files can never disagree about the shelf. This is the same
    shape as 2.1.50 — **check WHICH spec a column belongs to before sharing a builder.**
    **(e) A TITLE MUST NOT SHOUT, and is under 70 characters.** The local product spec says
    verbatim *"do not use BLOCK CAPITALS"* and *"Text (string), fewer than 70 characters"* — and
    the McKesson catalogue is written in capitals throughout, so every title published was
    shouting and allowed up to 150 characters. `cleanTitle()` rewrites a name that really IS
    block capitals and leaves a mixed-case one exactly as typed; the **catalogue row is never
    changed**, only what Google is sent. Measures come down (`500MG`→`500mg`) through a unit
    allow-list, never "lowercase whatever follows a digit" — that rule turned the brand `3M`
    into `3m`.
    The timestamp is **local with a UTC offset, never `toISOString()`** — that is the 1.4.7 bug
    (every evening sign-off filed under the next day) waiting to happen again.
    **The POS writes the files; it does not upload them.** Delivery is SFTP or Google Cloud Storage
    from Merchant Center's own tab, which would need a Node dependency and an IPC in `main.js`.


21. **EVERY SAVE REWRITES THE WHOLE DATABASE, so NOTHING may save per row.**
    `_db.export()` copies the entire SQLite file — a pharmacy with the McKesson catalogue
    and a year of audit rows is comfortably over 10 MB — and it is then AES-encrypted and
    written to IndexedDB as one blob. Until 2.1.25 `_persist()` did exactly that on every
    `run()`, i.e. **once per INSERT**, synchronously on the UI thread, and fired the
    encrypt + write off **unawaited** so the copies piled up behind each other. A loop of
    inserts was therefore quadratic in bytes: the register's "Add the ticked drugs" over a
    ticked narcotic list **hung the app for over half an hour and left it unable to take a
    scan or a keypress**. Measured off this tree at 13.4 MB: 500 drugs queued **6.5 GB** of
    IndexedDB writes and held ~13 GB of buffers; node reproducing it was **killed by the OS**.
    Now a write only marks the database dirty; one coalescing saver exports **once** shortly
    after the burst, and **the next save cannot start until the last has finished writing**
    (which means waiting for the IndexedDB transaction to COMPLETE, not just for `put()` to
    be queued — that unawaited `put()` is what let them overlap). So:
    **(a)** anything that writes more than a handful of rows gets a bulk function doing one
    `_inTransaction()` + one `_persist()` — `addNarcoticEntries`, `saveNarcoticDrugs`,
    `upsertProducts`, `narcResetBook` are the pattern. A `for` loop around a `run()`-based
    helper is the bug, every time.
    **(b)** `DB.flush()` awaits the data actually being on disk and **resolves true/false**
    saying whether it got there (false = the store refused it and it is being retried, never
    "lost"). It **never rejects**: its callers are money paths, and a throw there would turn a
    recorded sale into an error on screen, which is worse than the fault being guarded
    against. **A completed sale and a completed refund both await it** (2.1.26) after the
    record is written and before any paperwork, and report a refused write to the till rather
    than failing the sale. The window going away asks for a save too (`beforeunload` /
    `pagehide` / `visibilitychange`). Anything else that must not lose the write it just made
    — a signed narcotic entry, a shift close — should await it the same way.
    **(c)** a FAILED write backs off (`SAVE_RETRY_MS`) and never retries from a waiting
    `flush()`. An immediate retry on a broken store would spin the renderer, which is the
    exact fault this saver exists to stop.
    Also in the same family, and the reason the register page crawled with 70 drugs
    registered: **`Narcotics.balances()` was running a query PER DRUG** (`narcCounts` for the
    newest count, `narcBalanceAsOf` for an as-of figure), each with correlated sub-queries
    over the whole ledger, on a table rebuilt at every tab change. Batched into
    `narcLatestCounts()` / `narcBalancesAsOf()` — one query each, same figures, and the
    arithmetic still lives only in `balances()` (gotcha 19). `narcotic_ledger` gained the
    `count_id` and `(entry_type, nd_id)` indexes those need.
    Tests: `node tests/db-save.test.js`.

22. **Website shop photos: ONE re-encoder (`js/utils/photo.js`), and the hash is the website's
    only way to know a photo changed.** The quality ladder `[0.9, 0.8, 0.7, 0.6, 0.45]` and the
    280000-base64-character cap were written out twice in `settings.js` (the Products card's
    Rotate, the bulk review's rotate/crop) before the shop sync needed a third copy. Three copies
    of a size limit is three chances to store a photo at one size and send it at another, so they
    all go through `Photo.encode` / `Photo.recompress` now, and a test fails if `280000`, `0.45`
    or `toDataURL('image/jpeg'` reappears anywhere in `settings.js`.
    Three rules the sync itself holds:
    **(a) `photo_hash` is computed in ONE place, `DB.productPhotoHash`, and travels in the same
    item as the price and stock** — so the hash can never describe a different photo from the one
    the product row describes. `null` is a VALUE, not a failure: the website reads it as *remove
    the POS photo*. Leaving the field out (which is what a withdrawn listing does) means *leave
    the website's photos alone*. Those three states must stay distinct.
    **(b) One photo that will not upload must never fail the sync it rides on.** The website
    re-asks for a missing photo on every cycle, so there is nothing to remember; failures are
    counted and printed in the result line instead. A photo re-compressed on the way out is still
    sent under the hash the product carried, or the website would ask for it again for ever.
    **(c) The 30-second check-in is how the website's own Sync now button reaches the POS, and a
    failed check-in is a NON-EVENT** — no popup, no saved sync status, nothing that can stop the
    till (Settings → Website shop is the only place it is reported, which is the one concession
    to this project's silent-failure history). A request that lands mid-sync queues exactly one
    more cycle and never starts a second: two cycles at once would re-send orders the first has
    not acknowledged yet. The queue is drained in `run()`'s `finally`, not in `requestSync`,
    because the sync being waited on may have been started by the five-minute timer or by the
    POS's own Sync now button.

23. **Front-shop stock is a LEDGER, and `_writeStock` in `db.js` is the ONLY thing that may
    write `qty_on_hand`.** Until 2.1.55 stock was a bare number: `adjustStock(source,id,delta)`
    ran `SET qty_on_hand = qty_on_hand + ?` from the till, from McKesson receiving, from the
    handheld and from website orders, and the product card set it absolutely — five writers,
    no history, so "why does this say 3?" had no answer and damage, expiry, supplier returns,
    cycle counts, *last received* and *units sold* had nowhere to live. `stock_ledger` is now
    the record of movement and **`qty_on_hand` is a projection of it**, written only by
    `_writeStock`, so the two cannot drift (the gotcha 12 rule). A test fails if a second
    `qty_on_hand=?` appears anywhere in `db.js`, or if `DB.adjustStock` comes back.
    **(a) The sign comes from the entry TYPE, never the caller** (`STOCK_IN` / `STOCK_OUT`),
    the same rule as the narcotic book (19b). `STOCK_SET` — `opening`, `count_adjust`, `edit` —
    is the deliberate exception: a correction is signed by whoever makes it. A form must ask
    for a positive count of units, never a negative number.
    **(b) `_writeStock` takes no transaction and no save**, so a caller already inside one (a
    sale, a handheld receipt) calls it directly; everyone else uses `postStock(entries)`, which
    is ONE transaction and ONE save for the whole batch. A `for` loop around a saving helper is
    the fault 2.1.25 was spent removing (gotcha 21) — an invoice and a cart are exactly that
    shape, and both post once.
    **(c) A front-shop count DOES move the number, unlike the narcotic book.** The shelf count
    has always set it and this is stock control, not a regulatory perpetual inventory. It
    writes a zero-qty `count` row carrying counted vs the expected **snapshotted at that
    moment**, plus a signed `count_adjust` for the difference — so the variance stays
    reproducible after it is applied, which is the half of gotcha 19 that still matters here.
    **(d) The sale path wraps its post.** A stock row must never turn a completed sale into an
    error on the screen (2.1.26), so a failure is logged as `STOCK_POST_FAILED` rather than
    thrown — and rather than swallowed, which is this project's other recurring fault.
    **(e) An install upgrading gets one `opening` row per tracked product**, written once when
    the table is created. Without it the first adjustment reads as though the stock appeared
    from nowhere. Tests: `node tests/stock-ledger.test.js`.

24. **PRINTING: `setWindowOpenHandler` governs EVERY window, and a printed page box needs a
    REAL height.** Two faults of 2.1.58/2.1.59, both fixed in 2.1.60, both worth not repeating.
    **(a) A blanket `return { action: 'deny' }` is not "stop the customer display opening
    twice", it is "nothing in this app may ever open a window".** `ReportPrint.printReport`
    prints by opening a blank window and writing into it — fourteen call sites, every report in
    Reports and every printed page in the narcotic register — so 2.1.58 took all fourteen down
    and the till answered *Pop-up blocked*. Any branch added there must name what it is denying
    and allow the rest; `about:blank` is the app printing, `http(s)` goes to `shell.openExternal`,
    and only `customer-display.html` is routed through `openCustomerDisplay()`.
    **And `printReport` no longer gives up when there is no window** — it prints from an
    off-screen iframe, with the document's own auto-print script stripped and one print triggered
    by the host (the frame's `about:blank` load can beat a `load` listener, so relying on it
    gives either no dialog or two). `main.js` needs a rebuild and `js/` does not, so the renderer
    must not be one shell setting away from losing a print.
    **(b) `height:100%` on a print page box resolves against a `body` with no height and
    computes to AUTO.** With every label inside absolutely positioned the box collapses to zero,
    a zero-height box gets no page break, and the whole sheet prints on page 1 — which is exactly
    what `shelf-tags.js` did until 2.1.60. Give each page box the page's real height in mm, and
    **no break after the last page** or you print a blank sheet (a wasted label on a thermal
    roll). Verify a print change by rendering it through headless Chrome's `--print-to-pdf` and
    counting `/Type /Page` — same Blink path as Electron's `printToPDF`, and the only way to see
    this class of fault from the Mac.
    **(c) A window must not be CONSTRUCTED full screen on Windows.** `fullscreen: true` in the
    `BrowserWindow` options shows the window full screen while its bounds are still the
    constructor's, so the page lays out at the constructor size inside a screen-sized frame —
    "full screen does not fit the screen". Build it hidden, `setFullScreen(true)` on
    `ready-to-show`, then `show()`. Size and minimums come from `screen.getPrimaryDisplay()`,
    never from a number typed into `main.js`: a till is often 1366×768, where a 1440×900 window
    with `minWidth: 1100` can never fit. Tests: `node tests/printing.test.js`,
    `node tests/screens.test.js`.

25. **THE CLOVER LINK: anything a bridge must remember lives in `userData/clover`, and `ws` is
    only ever replaced through `dropSocket()`.** `clover-local-pay/` sits inside the install
    folder, which every update deletes — the device IP and the pairing token were both kept there
    until 2.1.70, so each release silently un-paired the terminal. Every socket handler starts
    `if (sock !== ws) return`, because an old socket's late `close` used to overwrite the state of
    the one that replaced it. Nothing may send a transaction without `claimTerminal()`, and the
    heartbeat must never cut a link with a card in progress. In `main.js`, a child's `exit` may
    only clear `cloverProcess` if it still IS that child. Tests: `node tests/clover-reconnect.test.js`.

---

## What's Been Built (feature state)

**All working for a WinRx + McKesson + Clover pharmacy:**
- Phase 1: secure PIN login + lockout, no plaintext PINs in audit, inventory auto-deduct, allergy banner
- Phase 2: WinRx barcode fix, RPh sign-off (counselling + license), AR payment, discounts (preset/reason), cart hold/resume, receipt layout customization, white-label pharmacy details, app icon
- Phase 3: partial refunds (+ Clover auto-refund), BTC/Controlled substance flag + counselling popup + PDF records + searchable log w/ running balance + CSV; BTC has two tiers (BTC = name optional, Controlled BTC = name required)
- McKesson: catalog sync, order upload, invoice download + auto-receive (with OTC/BTC/Rx review screen — Rx skipped), Receive Stock manual entry, shelf-tag popup after receiving
- Shelf tags: Avery + thermal presets, real UPC/EAN-13 barcodes, live preview
- Reports: sales/tax/method/products/shifts/BTC; daily+monthly automated emails with selectable sections
- Clover: in-app bridge, Settings-based device config, pair, sale, refund, no Clover receipt prompt
- Narcotic & controlled perpetual inventory (2.1.3): explicit drug register, append-only ledger,
  WinRx dispense import, blind physical counts with signed discrepancy resolution, loss/theft,
  printable register page + count sheet + reconciliation
- Settings (1.4.8): task-based navigation + search, Overview with setup health checks, ⚠ badges (sidebar + POS
  button), error messages that deep-link to the fix, real folder checks + Open folder, one Receipt Design page,
  SMTP-only Email with Gmail/Outlook quick setup
- Opening & Closing (SOD/EOD) log viewer in Reports, stale-open-shift warning (1.4.6+)
- AR reconciliation rebuilt (1.4.9): charges to AR stay owing, copays credited to the Rx's owner, no fill cap,
  one calculation everywhere; releases published automatically from a git tag
- Google Local Listings (2.1.23): opt-in-per-category local inventory feed for Merchant Center's
  Point of sale sources, written daily; publishes nothing until a category is ticked
- **Removed in 2.1.24: inbound faxes → WinRx.** The pharmacy runs a standalone application for
  faxes, so the Settings page, both folders, the Windows schedule and everything that wrote into
  WinRx's fax inbox are deleted. `/saveDocument` is the only thing the POS writes into WinRx now.
- Docs: README.md (user guide), SQL-SETUP.md

**Known limits (by design):**
- Tied to WinRx for Rx lookup (other dispensing systems need new SQL mapping)
- Tied to McKesson for ordering (other wholesalers need new integration)
- Card terminals (1.4.19): **Clover** is the only *verified* integrated terminal. **Standalone** mode
  works with any device (staff confirm the payment). **Moneris Core Semi-Integrated** has transport,
  settings, logging and tests but its message format is unconfirmed — no real terminal has been tried.
  The Clover code path was left untouched, as the owner asked.
- No DUR/drug-interaction checking; no auto-update

**Open / not done:**
- Cash drawer trigger: NOT implemented. Drawer connects via receipt printer (Xprinter XP-80) RJ11 port,
  opens via ESC/POS kick `1B 70 00 19 FA`. Options: (A) printer-driver auto-kick (no code),
  (B) app-triggered raw kick (needs raw printing on Windows). Awaiting user's printer test result + connection type (USB/Ethernet/Serial).
- McKesson invoice download returned "Invalid User Type" until Customer# fix — confirm stable.

---

## Work Log (newest first — append new entries here)

### 2026-12-20 — The website gets the full barcode (POS 2.1.73)
**Found while reading After Bite's Merchant Center issues; the owner said "Fix the barcode".**
No `main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up.

- **The shop sync sent McKesson's `upc_unit`, which has no check digit.** Website: `0004422401704`;
  Google feed: `00044224017048`. `getShopProducts` now reads `gtin_unit` first, as the feed's
  `gtinFor` does. A product with no GTIN still sends `upc_unit` as it is: staff can type a full
  code into that box, so a check digit cannot be added safely.
- **CORRECTION — "Unverified inventory" is not something to just wait for**, as
  `docs/website-product-page.md` said. Google (answer/14684499): the merchant REQUESTS the check in
  Settings → Add-ons, and it is not required once "product pages with in-store availability" is
  approved. "Missing product page" still waits on the website route in that doc (404 on 2026-12-20).
- Tests: `tests/shop-sync.test.js`. Not run on Windows. `?v=`: `version.js`(102), `db.js`(62).

### 2026-12-14 — The narcotic count sheet prints as a form (POS 2.1.72)
**Reported: "Narcotic Blind Count sheet is not being printed properly on Letter size paper."**
No `main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up.

- **Page 1 was nearly empty.** `report-print.js` put `page-break-inside: avoid` on every section, so
  a table longer than the space left moved whole to page 2. Reproduced with 70 drugs through
  headless Chrome. This hit EVERY long report, not only this one. Tables now break between rows;
  KPI and signature blocks still stay together.
- **"Write the quantity in the box" — there were no boxes.** A table section that gives `widths`
  prints as a form: borders, fixed columns, taller rows. Drug names on the sheet are escaped too.
- Tests: `tests/printing.test.js` 14. Rendered at 70 and 3 drugs on Letter; **not seen on the
  pharmacy's printer.** `?v=`: `version.js`(101), `narcotics.js`(7 screen), `report-print.js`(3).

### 2026-12-14 — "Not paired" was hiding "not there" (POS 2.1.71)
**Reported after installing 2.1.70: still not connecting; Test and Reconnect both say "The Clover is
not paired".** `server.js` changed → **rebuild.**

- **The message was mine and it misled.** 2.1.70 reported a missing pairing BEFORE a network
  fault, so a terminal that did not answer at all still told staff to press Pair. The network
  reason comes first now, and the Pair window shows it instead of waiting silently for a code.
- **The actual fault that day was the ROUTER, and restarting it fixed it.** The Clover showed the
  right IP (192.168.0.155), yet neither the till (wired, .102) nor the Mac (Wi-Fi) could reach it:
  `Test-NetConnection 192.168.0.155 -Port 12345` on the till said False. So some of the bad
  mornings may have been this, not the retry bug 2.1.70 fixed; nobody can say how many.
  **Run that command on the till FIRST next time** — False means network, and no POS change or
  pairing can help.
- Tests: `tests/clover-reconnect.test.js` 20. `?v=`: `version.js`(100), `settings.js`(116).

### 2026-12-14 — The Clover connects itself in the morning (POS 2.1.70)
**Reported: "our clover integration via Network Pay Display is not stable. sometimes in morning,
its really hard to connect them."** ⚠ `main.js` + `preload.js` + `server.js` changed →
**REBUILD REQUIRED.** Gotcha 25 holds the rules.

- **ROOT CAUSE — a failed connection attempt was never followed by another one.** The `close`
  handler scheduled a retry only if the link had been `paired`/`ready`; a FAILED attempt closes
  from `connecting`, which fell into the branch that did nothing. So a terminal asleep when the
  POS opened, or away longer than 5 s, was lost until the app was restarted. Reproduced by running
  the new test against HEAD: one attempt in 60 s, and no more ever. It now retries for as long as
  the POS is open (2 s rising to 10 s).
- **A sleeping terminal does not close its socket**, and nothing checked. The till believed it was
  ready and the first sale waited 90 s. There is a 5 s ping now, and 20 s of silence means
  reconnect — but only for a terminal that has ever answered a ping, so one that does not support
  them is not cut off for ever, and never while a card is in progress.
- **Every app update deleted the device IP and the pairing** (gotcha 25). Both moved to userData,
  and the POS hands its own saved copy of the IP back at start-up (`restore-clover-env`). **This
  one update will still need ONE pairing**: the old token is in the folder the installer removes.
- **A bridge could outlive the POS.** Save Clover Device killed the old bridge, whose late `exit`
  then nulled the reference to the NEW one, so closing the app left it running with the port and
  the terminal; the next launch's bridge died on the port. Fixed by identity, plus an IPC channel
  the bridge exits on. A bridge that crashes is now restarted; before, it stayed dead.
- **A sale checks the link first** and reconnects if it must, up to 15 s, before anything is sent.
  Cancelling during that wait means the card is never asked for. Failures say which of the causes
  it is. A link lost mid-card now says it **may have gone through**, and the refund message no
  longer tells staff to refund on the Clover without looking first.
- **Settings → Card Terminal → Reconnect**, which keeps the pairing. Pair was the only button, and
  it forgot the saved token, so pressing it in frustration made things worse. The Pair window also
  never showed success: it polled for `paired`, a state that lasts milliseconds before `ready`.
- **The bridge log was not safe to send, though the guide said so.** The `RAW ←` line bypassed the
  redaction and wrote first6, cardholder name, expiry and the pairing token. Redacted now, and
  every line is dated. **Logs written before 2.1.70 still hold it** — don't pass those around.
- **Tests — new `tests/clover-reconnect.test.js`, 19**, the real `server.js` against a simulated
  terminal and clock, plus the real process code out of `main.js`. Also run by hand over real TLS
  WebSockets: late start, drop mid-sale, and a frozen process (noticed in 23 s, back 2 s after it
  woke). All 26 suites green.
- **NOT tried with a real Clover.** Unknown: whether Network Pay Display answers pings (if it does
  not, silence is not detected and only the retry half helps), and whether it restarts by itself
  after the Clover reboots. `clover-bridge.log` will show both — look for "gone quiet".
- **Still possible, and not ours: the router giving the Clover a new IP overnight.** Reserve it.
- **Found, not touched:** `/clover/display-order` still demands `paired`, so the cart has
  effectively never been shown on the Clover's screen.
- `?v=`: `version.js`(99), `clover.js`(7), `pos.js`(100), `settings.js`(115), `app.js`(21).

### 2026-12-11 — A DIN means a drug, and Google will not take one from us (POS 2.1.69)
**Asked, after reading the research on Google's healthcare policy: "Yes, skip DIN".** No
`main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up.

- **WHY, and it is settled rather than guessed.** Google's Merchant Center healthcare policy,
  read on 2026-12-11, allows non-prescription drug listings in Canada only from merchants
  *"accredited by the LegitScript [Healthcare Merchant Certification and Monitoring Program] or
  the National Association of Boards of Pharmacy"* and *"also certified by Google"*. This
  pharmacy holds none of those. **And being a physical shop is not a way out:** Google's local
  inventory page says participants *"must adhere to Shopping ads policies"*, and the listed
  exceptions are all shipping-related, waived because there is nothing to ship. So a DIN product
  cannot be published from this account however ordinary it is — Merchant Center proved it on
  2026-12-11 by refusing Gravol Ginger, Gravol Natural Source, Betadine Spray and Betadine
  Gargle, every one an open-shelf OTC product.
- **THE LEAK WAS THE CATEGORY OPT-IN, and that is the part worth remembering.**
  `getGoogleSelectedProducts()` already filtered individually-ticked products through
  `canSyncShopProduct`, which has refused DIN products since 2.1.40 — so the *individual* route
  was clean and looked like the whole story. But `eachSelectedProduct` walks the catalogue
  through `queryCatalogProducts` for every ticked **category**, with no such filter, so a
  medicine reached the feed by sitting in a ticked category. Two routes into one feed, one of
  them filtered. The rule therefore belongs in `excludedReason`, which that file already
  describes as running *"AFTER the category opt-in, as a second net"*, and a test ticks a
  category to prove it.
- **ONE definition of "this is a drug", in `db.js`.** New `DB.hasDin(product)`, called by both
  `canSyncShopProduct` and the feed's `excludedReason`. The test lifts the real function out of
  `db.js` and injects it, so the feed is proved to ask that one rather than keep a copy — the
  gotcha 12 rule. An **all-zero DIN is McKesson's way of writing "none"**, and reading it as a
  DIN would have silently withdrawn the entire front shop from the feed; a test pins it.
- **The call is unconditional, deliberately.** My first version was `DB.hasDin ? DB.hasDin(p) :
  false`, and the whole suite passed unchanged — because the test's fake DB has no `hasDin`, so
  the rule quietly did nothing. That is this project's recurring fault (silent success) written
  into the fix for a different one. It now throws if the rule is missing, and the fixture
  carries the real one.
- **WHAT THIS DOES NOT COVER, said in the code, the guide and the page rather than left to be
  discovered.** Google refused two Health Canada licensed **supplements** the same day under
  *misleading claims* — Option+ Magnesium Citrate and Option+ Coenzyme Q10. Those carry an
  **NPN**, not a DIN, so this rule does not catch them and they will go up again. They are an
  appeal, not a rule: the POS sends no marketing text at all (the description falls back to the
  product name), so there is no claim in the data to be misleading.
- **`docs/google-healthcare-appeal.md` (commit `a21d095`, not part of this release)** holds the
  drafted appeal, the six product ids and the argument, so it is not rewritten from memory. It
  ends by asking Google to say plainly whether accreditation is required of a licensed physical
  pharmacy submitting only local inventory — either answer is useful, and without the question a
  refusal comes back with no reason.
- **Tests — `tests/google-feed.test.js` 345** (was 328), new section 19, and the behaviour change
  was **run against HEAD**: `excludedReason` on the real Gravol row returns `''` there, i.e. the
  pre-fix tree really does publish it. Covers the reason string, blank / absent / all-zero /
  leading-zero DINs, a drug ticked only by its category being dropped from **both** files with
  the same reason, the one-definition rule, and that the code admits the NPN gap.
  **All 25 suites green.**
- **Not run on Windows.** **First thing on the till:** install this build, press **Build the feed
  now**, and read the *Left out* line — it should now say *N a drug (has a DIN)*. Those products
  can stay ticked; they are counted out rather than sent and disapproved.
- **Still open, and it is not ours:** the two NPN supplements, and whether Google accepts the
  appeal. If it does, this rule may want a switch rather than a deletion — do not simply remove
  it without the accreditation in hand.
- `?v=`: `version.js`(98), `db.js`(61), `google-feed.js`(11), `settings.js`(114).

### 2026-12-11 — A product dropped from the feed now lights the badge (POS 2.1.68)
**Asked, after 2.1.67's report named the gap: "Yes, add it."** No `main.js`/`preload.js` change,
but **rebuild** so `resources/app/` keeps up.

- **WHY THIS IS NOT A TIDY-UP.** 2.1.67 stopped the feed publishing a photo address it had never
  loaded, which stopped Google disapproving those rows — but the products now simply **vanish
  from the feed**, and the only place that said so was a line on a settings page. That is a loud
  failure traded for a quiet one, which is this project's oldest fault (1.4.10, 1.4.13, 1.4.16,
  1.4.18, 2.1.1, 2.1.27). `SettingsHealth` now reports it, so it reaches the ⚠ badge the owner
  sees every day rather than a page they open now and then.
- **IT FIRES ON A BUILD THAT REALLY DROPPED PHOTOS, NEVER ON THE OPT-IN MISMATCH, and that
  judgement is the whole design.** The obvious check — "in the Google feed but not ticked for
  Website shop" — would have been wrong. The photo address is a **template that may point
  anywhere**, and this pharmacy serves its pictures from a Supabase storage host rather than from
  the shop's own domain, so a product can be absent from the shop and have a perfectly good
  address. Warning on that alone is the badge that is always lit, which nobody reads (gotcha 11,
  and 2.1.51 was spent undoing exactly this). The warning is grounded in a measured failure and
  **clears as soon as one build publishes every address**; the shop-tick count rides along as the
  likely **fix**, not as the trigger.
- **THE BUG I FOUND WHILE WIRING IT, and it would have made the whole release do nothing.**
  `syncNow` wrote `localStorage.setItem(KEY, JSON.stringify({ error, lastSuccess }))` — the
  **whole blob** — and `syncNow` CALLS `runNow`. So counts recorded by the build would have been
  wiped by the upload result moments later, every time, and the badge could never have lit. There
  is one writer now, `recordStatus`, which merges. Reproduced against HEAD's own code shape in
  the pre-fix run: after HEAD's `syncNow` the status reads `{"error":"","lastSuccess":222}` and
  the counts are gone.
- **Recorded in `runNow`, not `syncNow`, and that matters.** `scheduler.js` calls
  `syncNow()` only when the SFTP upload is on and **`runNow()` directly when it is off** — so a
  status written in `syncNow` would miss the nightly build entirely, which is the run that
  matters. A test pins that branch in the scheduler rather than trusting the reading.
- **The count only counts products the owner CAN tick.** `googleFeedPhotosNotOnShop` walks both
  doors into the feed (an individual `sync_to_google` tick and a ticked category), wants a photo
  and `sync_to_shop=0` — and then asks the real **`canSyncShopProduct`** rather than re-writing
  its rule in SQL. A DIN, Rx, discontinued or behind-the-counter product can never be shop-synced,
  so counting it would be advice nobody can act on. **One query per table, never one per product**
  (gotcha 21): 200 extra products still cost two queries, measured.
- **"Has a photo" is now defined once.** The browse filter had the `EXISTS … jpeg != ''` clause
  inline and the new count needed the same question; two copies is how the two would come to
  disagree about which products have a picture, so both call `_hasPhotoSql` (gotcha 12's rule in
  a small place). A test fails if a second copy of that clause appears.
- **The Google Local Listings page shows the same count** beside the Website-shop paragraph
  2.1.67 added, reading the same helper — not a second count of its own.
- **Tests — new `tests/google-feed-health.test.js`, 49**, the real `db.js` count on a real SQLite
  database with the real `canSyncShopProduct` and the real `WebcatParser` injected, and the real
  health block lifted out of `settings-health.js` by text and asserted to compile first.
  **41 of the 49 fail against HEAD**, measured rather than asserted: all 16 of the count (the
  function does not exist), 10 of the 18 warning assertions (HEAD raises nothing after a build
  drops six photos), all 10 of the status (including the clobber reproduced above) and all 5 of
  the page and one-place rules. **The 8 that pass pre-fix are meant to** — they assert the
  warning stays SILENT (a clean build, a feed never built, junk in the status, a pharmacy not
  using Google, a missing `GoogleFeed`), and that must hold both before and after. **All 25
  suites green.**
- **Three assertions of mine were wrong rather than the code. Nineteenth time.** All three asked
  the count with `[]` for categories after the fixture had seeded a product that only reaches the
  feed through a **ticked** category, so 1 was the right answer to the question I actually asked
  and 2 was the answer to the one I meant. Named the category list in the fixture instead, and
  added an assertion that states the baseline before the three build on it.
- **Not run on Windows, and the warning has never been seen on a till.** Nothing here can be
  exercised from the Mac beyond the logic. **First things on the till:** install this build and
  press **Build the feed now**. If the result line reports photo addresses that did not load,
  Settings should now show ⚠ on the Google Local Listings page with the same number, and **Fix →**
  should land on the Product photo address box. If it names products not ticked for Website shop,
  tick them, let the shop sync run, and build again — the warning should clear.
- **The cause of the dead photos is still NOT confirmed against the till** (gotcha 20 says so).
  The shop-tick count is the POS's best guess at the fix, worded as the first thing to check
  rather than as the answer; the warning itself is true whatever the cause.
- `?v=`: `version.js`(97), `db.js`(60), `settings-health.js`(17), `google-feed.js`(10),
  `settings.js`(113).

### 2026-12-11 — Google accepted the feed, and then we read what it refused (POS 2.1.67)
**Reported with Merchant Center's own *Needs attention* .csv (23 products) and four
screenshots.** ⚠ `electron-app/main.js` + `preload.js` changed (one new IPC) →
**REBUILD REQUIRED.**

- **FIRST, THE THING NOBODY HAS BEEN ABLE TO SAY SINCE 2.1.23: THE MERCHANT ROUTE WORKS.**
  `pos_products.txt` is named in the *Data source* column of every row of the All products
  table, the account holds 125 products, and products carry a green ✓ *"showing on Google but
  has limited discoverability"*. **No file of ours had ever been accepted before today.** Two
  more questions close with it: *Missing local inventory data* — the whole subject of 2.1.65 —
  appears **nowhere** in a 23-product issue list, while *Unverified inventory* and *Local
  inventory ads* do, and that is Google's shelf-verification programme, which is only reachable
  once local inventory exists; and no row reports a bad store code, so **the store code is
  right**. Steps 1 and 2 of the plan I gave the owner yesterday are both answered yes.
- **THE CEILING IS GOOGLE'S POLICY, NOT OUR CODE, AND THAT IS THE REAL FINDING.** Six of the 23
  are refused under **Healthcare and medicines**: *Prescription drugs* ×4 (Gravol Ginger, Gravol
  Natural Source, Betadine Spray, Betadine Gargle), *over-the-counter* ×2, *misleading claims*
  ×2 (Magnesium Citrate, Coenzyme Q10). Every one is ordinary front-shop stock, and Google's
  own text is *"providers must be certified by LegitScript or NABP"*. Gotcha 20(a) has warned
  since 2.1.23 that the policy is written around accredited **online** pharmacies; it is now
  confirmed rather than feared. **No change to this POS fixes any of them** — the moves are that
  certification or unticking those products. The entry says so rather than letting a future
  session spend a release on it.
- **AND THE HALF THAT WAS OURS: the feed published two addresses it had never checked.**
  *Broken image link* on 6 products, *Product page unavailable* on 8. `fillTemplate` builds both
  the `image_link` and the `link` from a template aimed at somebody else's website, so the POS
  asserted as fact two things it had no grounds for — **which is exactly what rule (c) of gotcha
  20 forbids, and I wrote that rule.** New `verifyAddresses` loads every address before the file
  is written.
- **The two failures cost deliberately different things, and the asymmetry is the design.** A
  dead **photo** drops its product — Google will not take a product with no picture, so a row
  with a broken one is disapproved anyway. A dead **page** drops the `link` COLUMN and keeps
  every product: `link` is optional for a free local listing, and the column is all or nothing
  (*"If you do not provide a valid link, your products will be disapproved"*), so one dead page
  would otherwise cost all 42 rows to save a feature this account never needed.
- **TWO WAYS THIS COULD HAVE BEEN WORSE THAN THE BUG, both guarded.** If **every** photo address
  fails, that is a website that is down or a template that is wrong, not forty products that
  lost their picture overnight — so it writes **nothing** and leaves yesterday's file in place,
  rather than publishing an empty feed that withdraws the whole catalogue from Google. And if
  the check **cannot run** (no desktop bridge, no network, an answer this build cannot read) it
  publishes as before and **says on the page that the addresses went unchecked** — a silent
  fall-back to the old behaviour is how this fault survived from 2.1.48 to 2.1.66.
- **THE LIKELY CAUSE OF THE DEAD PHOTOS IS A TRAP WORTH NAMING, and it is NOT confirmed.** A
  photo only reaches the website through the **Website shop** sync: `getShopProducts` reads
  `WHERE sync_to_shop=1` and is the only caller of `uploadPhotos`, while the Google feed opts in
  by category and `sync_to_google`. **Two independent ticks**, so a product in the feed but not
  in the shop has a photo in the POS, an address in the feed and nothing at the far end. That is
  read off the code, not off the till — the database is encrypted and this is a Mac — so it is
  recorded as the likely cause and the page says it in those terms. **The fix does not depend on
  which cause it is**, which is the point of checking the address rather than guessing at it.
- **The new IPC is the one place an arbitrary address from the renderer is fetched, so it is
  narrow on purpose:** http(s) only, no credentials in the address, HEAD (one GET retry for a
  host that answers 403/405/501, or a working photo would be reported broken), the body thrown
  away unread, an 8-second timeout, 6 connections at a time, 400 addresses at most, and the
  **private network refused outright** through the same `isPrivateIPv4` the terminal socket uses
  — a feed template must never become a way to reach WinRx or the Clover bridge from a settings
  box. The refusal is on the address **as written**: a public name resolving to a private
  address is not caught, and the comment says so instead of implying otherwise.
- **Tests — new `tests/google-url-check.test.js`, 41**, the real block lifted out of `main.js`
  and run against a **real http server over the real fetch** (only the address is swapped past
  the guard, which rightly refuses 127.0.0.1): a 200, a 404, a host that refuses HEAD being
  retried with GET and passing, a host that never answers giving up inside the limit, the body
  never downloaded, and every private/loopback/link-local/file:/data:/sign-in address refused
  while `172.32` and a public name that merely looks local are not. Plus de-duplication, the
  cap, and the concurrency ceiling measured rather than asserted.
  **`tests/google-feed.test.js` 328** (was 292), new section 18: both products kept when the
  addresses load, the six and the eight reproduced as the two distinct outcomes, the brand count
  re-made after a row goes, every photo failing writing nothing, all three
  cannot-check paths still publishing and still reporting, and the link-column rule proved to
  live in one function. **All 24 suites green.**
- **Two assertions of mine were wrong rather than the code. Eighteenth time.** One expected the
  brand count to fall to 0 when both fixture products were brandless, so 2→1 was correct and my
  fixture was the fault; the other matched the page's wording with a `.{0,20}` gap across a
  template expression that is twice that. Both now test the claim — a brandless row that really
  goes, and the sentence a pharmacist reads — rather than a guessed shape.
- **Not run on Windows, and the address check has never met the real website.** It is exercised
  against a local http server here. **First things on the till:** install this build, press
  **Build the feed now**, and read the new lines under the product count — they will say how
  many photo addresses did not load and whether the `link` column was dropped. Then open one
  `image_link` out of `pos_products.txt` in a browser to confirm the check agrees with what you
  see. If the photo count is high, tick those products for **Website shop** and let it sync.
- **Still the next real gap, unchanged:** `SettingsHealth` warns when the store code is blank but
  not when it is a twenty-digit Business Profile ID. Today's evidence says this install's store
  code is now right, so it is no longer urgent here — but it is still a hole.
- `?v=`: `version.js`(96), `google-feed.js`(9), `settings.js`(112).

### 2026-12-10 — The Pointy request expired, and that closes the question (POS 2.1.66)
**Reported with a screenshot of a Merchant Center email: *"Your request to allow Pointy to provide
point-of-sales sales and inventory data to show local products on Google has expired because we
haven't received the data from your point-of-sales or inventory data provider."*** No
`main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up. **Nothing in the feed
or the files changed — this is wording and a record.**

- **THIS IS THE OTHER HALF OF THE HANDSHAKE GOTCHA 20 DESCRIBES, arriving from the far side, and
  it CONFIRMS the closure rather than reopening it.** This account had picked **Pointy** as its
  POS/inventory data provider. Google's onboarding page (answer/15243706) gives the mechanism:
  picking a provider *"sends an email to you with the retailer name, Merchant Center ID, and POS
  data provider account ID"*, and *"If you don't send data to Google within 14 days from this
  email's send date, we mark the request rejected."* Nothing arrived, so it lapsed. The email says
  **expired** and the page says **rejected** — the same thing, which is worth knowing before
  somebody hunts Merchant Center for an "expired" status.
- **Nothing could ever have arrived.** Pointy is Google's own Local Inventory app (gotcha 20 has
  recorded the 2020 absorption since 2.1.23). It reads stock from a till Google supports — Clover,
  Square, Lightspeed — or from the Pointy box wired to the barcode scanner. This POS is neither, so
  the fourteen days were always going to run out. Checked while here: the app is **not**
  discontinued and Canada is supported, so it is a rebrand, not a shutdown.
- **IT DOES NOT REOPEN THE PROVIDER ROUTE, and the entry says why rather than implying it.** The
  authorisation attaches to the **provider's** account — that *POS data provider account ID* in
  the email — not to this account's SFTP. **Google does not say that in as many words**: both
  onboarding pages were fetched and neither answers it, so it is a conclusion and not a quote. It
  is the only reading consistent with our own upload being refused from our own SFTP with
  *"Invalid target customer"*, and with the Merchant API line gotcha 20 already quotes. **A live
  request would not have changed that refusal.**
- **THE ONE WRONG MOVE IS THE ONE THE EMAIL INVITES**, which is why both the page and the guide now
  name it: Google offers to let you select the provider again. That starts another fourteen days
  waiting for data from a provider nothing is connected to, and ends identically.
- **A trap worth naming and NOT ours: the Clover app market carries a Local Inventory on Google
  app.** This pharmacy has a Clover, so it looks like a route. It is not — the Clover here is a
  payment terminal only (the POS sends it an amount, never a product list), so it holds no
  catalogue for that app to publish. **Not checked on the device**; inferred from how the bridge
  works, and recorded as an inference.
- **The warning goes on the PROVIDER panel and nowhere else.** The owner is on the merchant route,
  where there is no provider and so nothing to explain; a permanent note about an impossible
  situation is the badge that is always lit (gotcha 11, and 2.1.51 was spent moving exactly this
  kind of text onto the route it applies to). A test fails if any of it leaks onto the merchant
  note.
- **Tests — `tests/google-feed.test.js` 292** (was 277), one new section, and **10 of the 12 new
  assertions were run against the pre-fix tree and fail on it**. The two that pass pre-fix are
  meant to: *"the provider note was found"* is the guard against the `indexOf` trap and must hold
  both before and after, and *"no second copy in the builder"* is a standing one-place rule, not
  new behaviour. **All 23 suites green.**
- **One assertion of mine was wrong rather than the code, and it is the comment trap this file
  already records four times** (2.1.23, 2.1.25, 2.1.57, 2.1.62). I searched `google-feed.js` for
  the word *Pointy* to prove the builder was untouched — and its header comment has said *"the one
  that used to be branded Pointy"* since 2.1.23. It strips comments first now, with a positive
  assertion so the stripper cannot pass by emptying the file, and tests the real claim: the
  explanation lives on the page and is never copied into the builder. **Seventeenth time.**
- **Not run on Windows, and nothing here needs to be** — no renderer logic changed, only what two
  screens say. **In Merchant Center, in this order:** (1) **do not** re-send the provider request;
  (2) if **Data sources** still shows a Point of sale / provider entry, it is left over from the
  refused attempt and can go — the request and the source are separate things, so the email does
  not say whether one is still there; (3) 2.1.65's three steps are untouched by any of this and
  are still the actual path — the source **type** for `pos_inventory.txt`, the **Store code**
  against Business Profile, and the **Needs attention** .csv.
- **Still the next real gap, unchanged and still not done:** `SettingsHealth` warns when the store
  code is **blank** but not when it is a twenty-digit Business Profile ID, which is the mistake
  2.1.51 found on this very install.
- `?v=`: `version.js`(95), `settings.js`(111). No renderer logic changed — wording and the guide.

### 2026-12-09 — The stock file was being registered in the wrong place (POS 2.1.65)
**Reported with a screenshot of Merchant Center's *Missing local inventory data — Limits
visibility in Canada*, then Google's own fix article.** No `main.js`/`preload.js` change, but
**rebuild** so `resources/app/` keeps up. *Ships with 2.1.64 under the one tag — see that entry.*

- **THE FAULT IS MINE, and it is in what the POS TOLD the owner to do, not in the file.** Google's
  *How to fix: Missing inventory data* (answer/14980864) says under *Data source file formats* to
  use the **Local product inventory** data source type for local inventory data and **not a
  supplemental source**. 2.1.48 introduced the merchant route and 2.1.50 implemented it, and both
  said *"Data sources → Supplemental sources → add local inventory"* — twice on the settings page,
  twice in README §13c, and **in gotcha 20 itself**, which is how it would have been re-derived.
  A supplemental source adds columns to a product feed; it is never read as stock. **So the file
  uploads, processes with no error and shows a recent timestamp, and every product in the account
  still reports "Missing local inventory data"** — silent success, this project's recurring fault
  (1.4.10, 1.4.13, 1.4.16, 1.4.18, 2.1.1, 2.1.27), landing on the one instruction the owner had no
  way to check for himself.
- **The file itself is right, and that was checked before anything was rewritten.** The local
  inventory spec's required attributes are **`[id]`, `[store_code]`, `[availability]`**; the POS
  writes those three plus `price` and `quantity`, both optional. **The attribute is `id`, not
  `item_id`** — Merchant Center's banner writes `[item_id]`, which is loose wording, and "fixing"
  a correct header to match it would have broken the feed. `LOCAL_INVENTORY_COLUMNS` did not move
  and a test pins it.
- **Both places now name the type AND say what the wrong one does**, because "use X, not Y" with
  no symptom attached is not enough to recognise an account that already has Y: the page and the
  guide say that a supplemental source processes without any error at all, and that one already
  registered must be deleted and added again under the right type.
- **TWO MORE CAUSES OF THE SAME BANNER, NOT FIXED HERE BECAUSE NEITHER IS OURS**, and the entry
  says so rather than implying this release closes the issue.
  **(1) The store code.** Google requires it to match the linked Business Profile exactly,
  case-sensitive. 2.1.51 found this install holding `18023747254945183290` — the **Business
  Profile ID** — with the profile's own Store code field **empty**. If that was never corrected,
  no row attaches to any store and nothing else matters. **`SettingsHealth` still warns only when
  the store code is BLANK**, not when it is a twenty-digit number that is plainly the wrong field.
  That is a real gap and the next thing worth doing here.
  **(2) The website crawl.** 2.1.52 recorded that pill4.me's product pages carry schema.org
  markup, so Merchant Center can learn products from the crawl under the website's own skus
  (`POS-C53965`). Those ids can never match a `MK-…` inventory row, so they show this issue for
  ever; Google's page says a product id is case-sensitive and must match exactly, and suggests a
  separate data source for online-only products. Which of the three it is can only be read off
  **Products → Needs attention → download the .csv**, which is on the till.
- **Tests — `tests/google-feed.test.js` 277** (was 261), one new section, and **all eight wording
  assertions were run against the pre-fix tree and fail on it**, so they test the fault rather
  than passing for free: the page names the Local product inventory type, never says Supplemental
  sources, says the wrong type fails silently, says how to put an existing one right, keeps the
  provider route's Point of sale wording untouched, and is findable in search by the wrong word as
  well as the right one; the guide the same, and its numbered steps still register the product
  source first. Plus a new check that `version.js`, `package.json` and the guide's footer all name
  one version. **All 23 suites green.**
- **One assertion of mine was wrong rather than the code, and it is the `indexOf` trap again.** I
  compared `indexOf('Product sources')` against `indexOf('Local product inventory')` over the whole
  guide to prove products are registered first — but §13c's table lists the stock file in its first
  row, so the comparison was never about the steps at all. It now slices the numbered steps out and
  **asserts the slice was found** before testing it (2.1.20, 2.1.21, 2.1.51). Sixteenth time.
- **Not run on Windows, and nothing here can be proved from the Mac** — this release is what two
  screens say. **First things on the till, in this order:** (1) Merchant Center → Data sources →
  look at what type `pos_inventory.txt` is registered as; if it is a supplemental source, delete it
  and add it again as **Local product inventory**. (2) Check the Store code against Business
  Profile → Advanced settings — the **Store code** field, not the Business Profile ID — and allow
  up to 24 hours for it to reach Merchant Center. (3) Products → Needs attention → download the
  .csv and read which ids are listed; `MK-…`/`CP-…` are ours, `POS-…` are the website's.
- `?v=`: `version.js`(94), `settings.js`(110). No renderer logic changed — wording and the guide.

### 2026-12-08 — Two of Google's five product issues were ours (POS 2.1.64)
*Never released on its own: 2.1.64 and 2.1.65 were written in one working tree and ship as the
single commit tagged `v2.1.65`. The version files only ever read 2.1.64 in passing, so no
PC reports it — the same situation as 2.1.48 → 2.1.49, and deliberately not the 1.4.20 one, where
a version was documented and then never tagged at all.*
**Reported with a screenshot of one product's *Needs attention (4)*: Missing product page ·
Pending initial review ×2 · Unverified inventory · Deprecated value [availability] ·
Excessive capitalization [title] — "other error has been fixed but new one".** The domain
issue of the previous release really is gone. No `main.js`/`preload.js` change, but
**rebuild** so `resources/app/` keeps up.

- **Sorted into ours and Google's before anything was written**, because three of the five
  cannot be fixed from this repository and a release that "fixes" them would be a lie.
- **OURS (1) — "Deprecated value [availability]".** `availabilityFor()` was writing
  `limited_availability` into **both** files, and that value exists only in the local
  **inventory** specification. The local **product** specification does not define
  `availability` at all, so Google reads a product row against the ordinary product data
  rules, where the values are `in_stock` / `out_of_stock` / `preorder` / `backorder`.
  Every front-shop product with **1 or 2 on hand** therefore went up carrying a value the
  product feed may not carry. New `productAvailability()` folds just that one value to
  `in_stock`; the inventory file is unchanged, because there the value is correct, required,
  and means what Google's own thresholds say it means. **The thresholds did not move** — it
  calls `availabilityFor()`, so the two files cannot start disagreeing about the shelf
  (gotcha 12's rule, now gotcha 20(d)).
- **OURS (2) — "Excessive capitalization [title]".** Google's local product spec says
  verbatim *"do not use BLOCK CAPITALS"*, and the title is *"Text (string), fewer than 70
  characters"*. The McKesson catalogue is written in capitals throughout and the POS published
  `p.description` as-is with a **150**-character cap, so every title was shouting and some
  were twice the allowed length. New `cleanTitle()`: `OPTION+ BLOOD PRESSURE MONITOR` →
  `Option+ Blood Pressure Monitor`, shortened **at a word** when over 69.
  - **Only a title that really IS block capitals is rewritten** (≥70% of its letters upper, at
    least four letters). A name somebody typed by hand in mixed case is sent exactly as typed —
    a rewrite there could only make it worse.
  - **Measures come down through an allow-list, not a rule.** My first version lower-cased
    anything following a digit, which gave `500mg` and `100's` correctly and then turned the
    brand **`3M` into `3m`**. It now lower-cases only a recognised unit, so `1000IU` and
    `SPF` keep their capitals and an unrecognised suffix is left exactly as it was.
  - **The catalogue row is NOT touched.** This is what Google is sent; Settings → Products
    still shows McKesson's own text, which is what the till and the shelf tags need.
  - `description` falls back to the **cleaned** title rather than the shouted one.
- **NOT OURS (3), and the entry says so rather than implying a fix.** *Pending initial review*
  ×2 is Google's queue after a source is first registered — nothing to do but wait.
  *Unverified inventory* is Google's **inventory verification** programme checking the shelf
  against the feed, which gotcha 20 already records as a condition of local listings; it is not
  a feed fault. *Missing product page* is the `link` column, which is **required only when the
  account is enabled for "product page with in-store availability"** — and the POS deliberately
  writes no link unless a template is set, because **the ids do not map to the website's URLs**:
  the shop serves `/shop/hydrasense-eye-drops` (a name slug) while the feed's id is `MK-…`.
  A template cannot express that, so nothing was guessed. **The website side must say whether a
  product page can be addressed by POS id** before this one can be closed.
- **The answer to that, written up for the website side as `docs/website-product-page.md`
  (2026-12-09).** The website already keys every product on the sync's **`source`/`id` pair**
  (`DB.getShopProducts`) — it is what the photo filenames (`catalog-53965-<hash>.jpg`) and the
  skus (`POS-C37788`) encode — so it needs one route, `GET /shop/p/[source]/[id]`, 301 to the
  canonical slug page and 404 on an unknown id, kept out of the sitemap. Then the POS is **one
  box, no code**: Product page address = `https://www.pill4.me/shop/p/{source}/{pid}`. Probed
  live first: `/shop/by-sku/…`, `/p/…`, `/shop/<sku>` and `/product/<sku>` all **404**, so no id
  route exists today; the sitemap has **86** `/shop/<slug>` pages against 41 feed rows, so the
  pages themselves are very likely a superset. Two traps recorded there: the `link` column is
  **all or nothing**, so one 404ing id would publish a dead link and *"your products will be
  disapproved"*; and `link` is required **only** for "product page with in-store availability",
  so switching that off in Merchant Center closes the issue with no website work at all.
- **Tests — `tests/google-feed.test.js` 261** (was 229), two new sections. Both value sets
  side by side on the same product, the product file proved to carry none of the inventory-only
  values, the thresholds proved to live in one function; and for the title: block capitals
  rewritten, mixed case untouched, `500mg` down but `1000IU` / `SPF` / `3M` kept, hyphens,
  whitespace, a blank name still skipped, the 70-character limit cutting at a word and never
  mid-word, the description fallback, and the old `slice(0, 150)` gone. **All 23 suites green.**
- **Not run on Windows, and nothing of ours has been accepted by Google yet.** Both fixes come
  from Google's published specs read this morning, not from a feed that passed. **First thing on
  the till:** install this build, **Build the feed now**, and open `pos_products.txt` in
  Notepad — no title in block capitals, none 70 characters or longer, and no
  `limited_availability` anywhere in that file (it should still be in `pos_inventory.txt`).
  Then upload and read the processing results.
- `?v=`: `version.js`(93), `google-feed.js`(8).

### 2026-12-07 — A shelf location is a shelf location (POS 2.1.63)
**Reported: "even for APK, unable to see or push Location of Threshold."** No
`main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up. **The APK is
unchanged — this is entirely POS-side.**

- **THE CAUSE, proved against the real `db.js` before anything was changed.** `isHandheldRetail`
  refused any product whose **shelf location contained the word BTC** (or whose notes contained
  CTRL). The lookup then returned nothing, the product screen never opened, and the phone said
  *"This barcode is unavailable for handheld editing."* — so Location and Reorder point could
  not be read, let alone changed. Measured: `BTC`, `BTC 2`, `btc shelf` → **unavailable**;
  `Aisle 3`, `Behind counter`, `ABTCD` → available. And the save side refused such a location
  with *"Check the description and sale dates. Restricted products must be managed in the POS."*
  — a message naming two things that were not the problem.
- **I FIRST SAID THE GUARD "PROTECTS NOTHING", AND THAT WAS WRONG.** `pos.js` read the same text
  at the till to decide the behind-the-counter tier — a legacy convention from before
  `schedule_flag` existed. Deleting the handheld's copy alone would have left the two disagreeing
  about the same product, which is the fault gotcha 12 exists for. The correction was found by
  grepping for the pattern before editing, not by review. **Check every reader of a rule before
  calling it redundant.**
- **THE FIX: convert the markers once, then stop reading text as a flag.** On the first launch
  of this build, every product whose location says BTC or whose notes say CTRL and which has no
  `schedule_flag` gets `schedule_flag='btc'`. After that `pos.js`, `db.js` and `app.js` all read
  the flag and nothing reads the text. The till keeps treating exactly the same products as
  behind-the-counter, and the shelf can be called what it is actually called.
- **The migration only ever ADDS a flag, and runs once.** Its own `BTC_FLAG_MIGRATION` audit row
  is the marker — one mechanism serving as both the guard and the record of what changed, with
  the count in the description. So an Admin who later clears a flag keeps that decision instead
  of having it reimposed at the next launch. `'btc'`, never `'btc_ctrl'`: the legacy convention
  never distinguished the two, and guessing the stricter tier would put a name-required prompt
  in front of staff for products nobody ever classified.
- **`LIKE '%BTC%'` is not `\bBTC\b`.** SQLite's LIKE has no word boundary, so the candidate
  query would also catch `ABTCD` — a product the old rule never restricted. Each candidate is
  re-checked against the original patterns, so the set converted is **exactly** the set that was
  restricted before. A test covers that row specifically.
- **The save path reports the real fault.** One message covering a missing name, a malformed date
  and a reversed date range became three. The phone prints the server's error text verbatim
  (`InventoryConnection` throws with it), so these are what staff actually read — which is also
  why this half needed no new APK.
- **`schedule_flag` is still unreachable from the phone**, as it always was: it is not in
  `app.js`'s field allow-list, and `saveHandheldProductPage` spreads the stored row over the
  incoming fields. So nothing here lets a handheld mark or unmark a restricted product.
- **Tests — new `tests/btc-flag.test.js`, 8 tests**, the real migration lifted out of `db.js` by
  text and run against a database that already holds the legacy rows. Covers the exact converted
  set including `ABTCD`, a custom product by its notes, a stricter flag never downgraded, an
  empty flag counting as unset, run-once with a cleared flag staying cleared, a new install
  having nothing to convert, every shelf name reachable again, a real flag still keeping the
  handheld out, and no file testing the text outside the migration. **All 23 suites green.**
- **Two of my own mistakes, both caught by running the thing rather than reading it.** The first
  harness let `init()` run the migration on the empty database, so the lifted block found its own
  marker and converted nothing — the test "passed" against a no-op until the counts were checked.
  The second was an expected count of 3 where the seed makes 4 (three by location, one by notes).
  **Fifteenth time an expectation of mine was the thing at fault.**
- **Not run on Windows.** **First thing on the till:** open a product whose shelf location says
  BTC — it should now show the behind-the-counter badge from its own flag, and Settings → Products
  should show `schedule_flag` set. Then scan an ordinary product on the handheld and set its
  Shelf location and Low-stock threshold; both should save and show on the product screen.
- `?v=`: `version.js`(92), `db.js`(59), `app.js`(20), `pos.js`(99).

### 2026-12-07 — 2.1.61's build failed on my own check; the exclusion was fine (POS 2.1.62)
**The v2.1.61 release workflow FAILED and published nothing.** The failing step was the
packaging check added in that same release. ⚠ Build config changed → **REBUILD REQUIRED.**

- **The check was wrong, not the packaging.** It grepped `app.asar`'s RAW BYTES for the text
  `pagent` — and `ssh2/lib/agent.js` carries that word in **six error messages** and ships no
  matter what, because `client.js` requires it. So the check could never have passed. Measured
  on a real pack of this tree: a correctly cleaned `app.asar` still holds **9 raw `pagent` byte
  matches**. **Fourteenth time in this project that my own assertion was the thing at fault**,
  and the same shape as 2.1.23, 2.1.25 and 2.1.57 — a text search over source that mentions the
  thing being searched for. It now **lists** the archive (`@electron/asar list`) and looks for
  executable **extensions**, so it cannot be fooled by a word in a comment or a message again.
- **Nothing was published, so nobody could have downloaded a bad build** — the publish job was
  skipped. `v2.1.61` is a tag with no release behind it. That is the check doing its job, which
  is the one good thing here.
- **VERIFIED THIS TIME WITH A REAL ELECTRON-BUILDER PACK, not reasoning.** electron-builder
  24.13.3 was installed in a scratch copy of `electron-app` and `--win dir` run twice:
  - **without** the exclusion → 9257 asar entries, including `ssh2/util/pagent.exe` **and**
    `ssh2/util/build_pagent.bat`;
  - **with** `!node_modules/ssh2/util/**` → **9253 entries, `ssh2/util` gone entirely, zero
    `.exe`/`.dll`/`.node`/`.bat` anywhere in `app.asar`**, and ssh2 itself still packaged
    (29 files), so SFTP is untouched.
- **A MAC PACK CANNOT ANSWER THIS QUESTION, and nearly fooled me.** `--mac dir` strips `.exe`
  on its own, so `pagent.exe` was absent from the mac asar **with or without** the exclusion —
  which would have read as proof and was not. Only a `--win` pack shows what Windows ships.
  Worth remembering: this is a Mac, and the artifact is a Windows installer.
- **The exclusion is now the whole folder**, not just the one file: `ssh2/util` also holds
  `pagent.c` and `build_pagent.bat`, and a `.bat` inside an installer is the same class of
  thing. Nothing in that folder is reachable from this app.
- **A `beforePack` hook was written and then deleted.** It was insurance against a `files`
  negation that does not work — but the pack above proves the negation does work, so the hook
  was a second mechanism for a problem that does not exist.
- **Tests — `tests/packaged-binaries.test.js` 6** (was 5): the new test pins that the check
  lists the archive and never greps its bytes. **All 22 suites green.**
- **Still unsigned, and that is still the real cause of the Defender flag** — see the 2.1.61
  entry. Nothing here changes it.
- `?v=`: `version.js`(91). No renderer logic changed — packaging and CI only.

### 2026-12-07 — Defender flagged 2.1.60; the one unused executable is gone (POS 2.1.61)
**Reported: "v2.1.60 is again being treated as Trojan again."** ⚠ `electron-app/package.json`
build config changed → **REBUILD REQUIRED** (and this one must come off the release workflow,
not a local build, or the thing being tested is not what ships).

- **FIRST, THE ACTUAL CAUSE, read off the build log rather than guessed.** Run 47910721000
  (`v2.1.60`) shows `Sign the installer (Azure Trusted Signing)` — **SKIPPED**. The step is
  gated `if: env.AZ_CLIENT != ''` and the six Azure secrets have never been set, so **every
  release since signing support landed in `90ef2db` has gone out unsigned.** `Wacatac.B!ml` is
  a machine-learning / reputation verdict; an unsigned 84 MB NSIS installer with no download
  history sits in the middle of that model's uncertainty, which is why 2.1.46 passed while
  2.1.45, 2.1.47 and now 2.1.60 did not. **Signing is the only thing that ends this** — it
  gives a stable publisher identity so reputation accrues across releases instead of resetting
  to zero each time. That is the owner's to arrange; nothing in this repository can do it.
- **What this release CAN do: stop shipping an executable the app never runs.** `ssh2` 1.17.0
  bundles **`util/pagent.exe`**, a 50 KB 32-bit Win32 console helper whose only job is to
  broker credentials with PuTTY's Pageant SSH agent. It has been inside every installer since
  2.1.47. The POS authenticates its one SFTP connection with a **password** —
  `client.connect({ … password: saved.password … })`, no `agent`, no `privateKey` — so the
  code that spawns it (`agent.js`, `spawn(EXEPATH, …)`, reached only when a `PageantAgent` is
  constructed) can never run. Excluded from the package.
- **This is a real reduction, NOT a proven fix, and the difference matters.** 2.1.45 was
  flagged **before** `ssh2` was ever a dependency, so `pagent.exe` cannot be the whole story
  and may not be any of it. What can be said plainly: an unused embedded PE that brokers SSH
  credentials is exactly the shape of thing these heuristics react to, and we should not be
  shipping it either way. Anyone reading this later should not record it as the answer.
- **Checked properly rather than assumed: it is the ONLY binary in the whole package.** A real
  `npm ci --omit=dev` of `electron-app/package-lock.json` was run and the tree searched for
  `*.exe` / `*.dll` / `*.node` / `*.so` / `*.dylib` — **one hit, `ssh2/util/pagent.exe`**. The
  Clover bridge, which `extraResources` copies in whole (the root exclusion is `!/node_modules/**`,
  which is root-only), is `dotenv` + `express` + `uuid` + `ws` — all pure JavaScript.
- **The exclusion is VERIFIED IN THE BUILD, not trusted.** An electron-builder `files` negation
  that stops matching fails silently, which is this project's recurring fault in a new place.
  New workflow step **No unused executable in the package** greps `app.asar` for `pagent`
  (asar keeps its file list as plain text in the header) and **fails the build** if it is
  there, then warns about any `.exe`/`.dll`/`.node` under `resources/app`. A negation listed
  before its glob is ignored, so the test pins the order too.
- **Tests — new `tests/packaged-binaries.test.js`, 5 tests**, and the first fails against the
  pre-fix `package.json`: the exclusion is present and ordered after the glob, the SFTP connect
  uses a password and never an agent or a key, no dependency known to carry native code has
  been added, the Clover bridge is still pure JS, and the workflow still reports signing status
  with the runbook in place. **All 22 suites green.**
- **Clearing 2.1.60 itself is a separate action and needs the owner**: submit that exact
  installer to <https://www.microsoft.com/en-us/wdsi/filesubmission> as **Software developer**,
  with the dispute text in `docs/defender-false-positive.md`. Published 2.1.60 hash:
  `sha256:2a019ed82c65d9b45e8b5e6783efab0ebcd3b1b87c65683ce00a8e4f53c6d30e`.
- **Do NOT roll back to 2.1.59 while waiting** — that is the build where no report will print
  (see 2.1.60). If 2.1.61 is flagged too, submit it and keep 2.1.60 on the till rather than
  2.1.59.
- `?v=`: `version.js`(90). No renderer logic changed — this is packaging only.

### 2026-12-07 — Reports could not print, and a tag sheet was one page (POS 2.1.60)
**Reported from the floor, with a screenshot of the narcotic count sheet behind a
`pharmacy-pos — Pop-up blocked. Please allow pop-ups for this app to print reports.` dialog:
"Tried Printing Narcotic blank, pop up not working, needs fixing; when application opens, Full
screen does not fit the screen; tried printing Shelf tags that instead of going to next page,
everything was on same page" — and the generated PDF attached.** All three are mine, and two of
them are 2.1.58's. ⚠ `electron-app/main.js` changed → **REBUILD REQUIRED.**

- **PRINTING — 2.1.58's window-open handler denied EVERY pop-up, so NOTHING in the app could
  print a report.** That release intercepted `window.open` so the 👁 button and the automatic
  customer screen would open one window instead of two, and ended `return { action: 'deny' }`
  with no other branch. But `ReportPrint.printReport` prints by opening a blank window and
  writing the document into it, and it has **fourteen call sites** — every report in Reports and
  every printed page in the narcotic register. From 2.1.58 until now all fourteen answered
  *Pop-up blocked*. The narcotic blank count sheet is just the one somebody pressed. **A window
  handler written for one window silently governed every window**, which is the same shape as
  2.1.11 (a fax row took WinMail's whole inbox tab down) — a change scoped to one feature landing
  on everything that shares the mechanism.
- **Fixed in both halves, deliberately.** `main.js` now allows a plain `window.open` (it arrives
  as `about:blank`), still routes the customer display through the one opener and denies it to
  Electron, and sends a real `http(s)` address to the system browser rather than into a POS
  window with no address bar. **And `report-print.js` no longer gives up:** a blocked pop-up now
  prints from an off-screen iframe instead of raising an alert. That matters because `main.js`
  lives in `app.asar` and needs a rebuild while `js/` is a file copy — but mostly because a
  report refusing to print on the shell's say-so is this project's recurring fault, and the
  renderer should not be one setting away from losing a regulatory record again.
- **The iframe copy has the auto-print script STRIPPED and is printed by the host.** The document
  prints itself on `load`, which is not dependable in a frame written into with `document.write`
  — the frame's own `about:blank` load can beat the listener. Stripping it and triggering once
  gives one dialog, never two and never none. The pop-up path is untouched and keeps the script.
- **SHELF TAGS — the page box had no height, so every label printed on page 1.** `buildSheet`
  wrapped each page in `height:100%`, which resolves against a `body` with no height of its own
  and so computed to **auto** — and because every label inside is absolutely positioned, the box
  collapsed to **zero**. A zero-height box gets no page break, so `page-break-after:always` did
  nothing and all the sheets landed on top of each other. The owner's PDF is the proof: 41 tags,
  `/MediaBox [0 0 612 792]`, **one page**. Each page box is now a real page high (279.4 mm, or
  the roll's own height), with **no break after the last one** — a trailing break prints a blank
  sheet, and on a thermal roll that is a wasted label every time.
- **FULL SCREEN — the window was constructed already full screen, which Windows does not size
  reliably.** `fullscreen: prefs.fullScreen` in the `BrowserWindow` constructor shows the window
  full screen while its bounds are still the constructor's, so the page lays out at 1440×900
  inside a screen-sized frame. It is now built hidden at a size **taken from the display**, goes
  full screen on `ready-to-show`, and is shown after that — one resize for Chromium to react to.
  The customer display was built the same way and got the same treatment.
- **And the window was bigger than the screen even without that.** 1440×900 with `minWidth: 1100`
  was typed into `main.js`; a till is often 1366×768 or a scaled 1080p panel, where that window
  hangs off the edge and F11 drops you onto a window whose corners you cannot reach. Both the
  size and the minimums are clamped to the display's work area now. A `minWidth` the display
  cannot satisfy is a window that can never fit.
- **A window that never becomes ready is still shown after 6 s.** Opening late is bad; never
  opening at all, with no window to report from, is worse.
- **Verified against REAL CHROMIUM, not reasoned about.** The shelf sheet was rendered through
  headless Chrome's `--print-to-pdf`, which is the same Blink print path as Electron's
  `printToPDF` with `preferCSSPageSize`. Before the fix: 25 tags at 10 a sheet → **1 page**
  (reproducing the owner's PDF exactly). After: **3 pages**, carrying products 1–10, 11–20 and
  21–25, with the thermal presets at their own page size (113.04 pt = 40 mm ✓) and the
  exactly-full cases (10, 30, 80) each one page with no blank trailing sheet.
- **Tests — new `tests/printing.test.js`, 12 tests**, and **ten of the twelve were run against
  the pre-fix tree and fail on it**, so they test the faults rather than passing for free. The
  handler allows a print window while still routing the customer display first and links to the
  browser; the real `printReport` on a fake DOM with `window.open` returning null (and throwing)
  printing from an iframe exactly once with the auto-print script gone, and the window path
  unchanged when a window does open; no `Pop-up blocked` string left anywhere. Plus the real
  `buildSheet`: three pages for 25 tags, each page's own labels, no break after the last, the
  exactly-full sheets, the thermal roll's height, and a single tag. `tests/screens.test.js` 10
  (was 8) re-pins the window rules it used to pin the other way round. **All 21 suites green.**
- **Not run on Windows, and the full-screen half is the one that needs it.** Electron window
  behaviour is reasoned from the API; nothing here can be exercised on the Mac. **First things on
  the till, in this order:** (1) install this build — on ≤2.1.59 nothing can print a report;
  (2) Settings → Narcotic Inventory → Physical count → **Print a blank count sheet** — a print
  dialog, not the pop-up message; (3) print shelf tags for about 25 products on Avery 5163 and
  check the PDF is three pages; (4) look at the POS window on open, and press F11.
- **Found and fixed in the same release, one file over: staff name tags fed a blank label on
  every run.** `settings.js` built each badge with an unconditional `page-break-after:always`,
  including the last — the same trailing-break fault, with a real height so it never had the
  collapse. Not reported; found by grepping for the pattern after fixing the shelf sheet.
- `?v=`: `version.js`(89), `shelf-tags.js`(4), `report-print.js`(2), `settings.js`(109).

### 2026-12-07 — The handheld asks for stock; the till orders it (POS 2.1.59, Android 0.1.13)
**Asked: "in APK Products would be added to 'Order Suggestions' then pushed to wholesaler from
POS", then "once done, test and push it live".** ⚠ `electron-app/handheld.js` changed (one new
operation) → **REBUILD REQUIRED.** *Ships together with 2.1.58, which was committed but never
tagged — see the note at the end.*

- **This is deliberately NOT a purchase order.** The owner's shape is better than the one I
  proposed: the till already turns Order Suggestions into a PharmaClik upload, so the phone adds
  a LINE to that list rather than the POS growing a second way to order. No `purchase_orders`
  entity, no second upload path, and the wholesaler still only ever hears from the till.
- **New `order_requests`**, keyed on the request id, so a reply lost on the way back to the phone
  is safe to retry and cannot ask for the same product twice. It keeps who asked and when.
- **The Orders screen merges them in.** Requested lines sit at the **top** and the
  recently-ordered filter never hides them: somebody stood at the shelf and asked, which outranks
  a sales average. A product asked for by hand **replaces** its computed suggestion rather than
  appearing twice, and *Mark Ordered* closes the request — without that it would come back to the
  top for ever after the order had gone. A requested line has no sales history and prints `—`
  rather than `undefined`.
- **A request whose product has since been deleted is left out**, because a blank line on an order
  going to a wholesaler is worse than a missing one.
- **Android:** an *Add to order* tile (scan, units, optional note) and the same action on the
  product screen. Ten tiles now, in four rows.
- **Tests — `tests/handheld-stock.test.js` 23** (was 17): the request recorded with its McKesson
  number and barcode so the upload can use it, idempotent on the request id, a changed body
  refused, an unknown barcode reported, closing a request keeping the record of who asked, a
  deleted product dropping out, the router's validation, and the Orders screen's ordering,
  de-duplication and Mark Ordered. **All 20 suites green.**
- **One assertion of mine was wrong, and it was a badly conceived one rather than a slip.** It
  searched the Java for the word "wholesaler" to prove the phone never contacts one — and matched
  the help text explaining that the TILL does the uploading. It is now an allow-list: every
  `request("…")` the phone makes must be a route the bridge serves, and the app holds no `http`
  address of its own. That tests the claim instead of the prose. Thirteenth time an expectation
  was the thing at fault.
- **2.1.58 was committed and never tagged** (the Screens release — both windows full screen). It
  goes out with this tag. That is the 1.4.20 trap caught early rather than weeks later: a release
  that is not tagged did not happen, and `/releases/latest` would still have served 2.1.57.
- **Not compiled and not run on Windows.** Still no JDK or Android SDK here. The Orders screen
  changes in particular want one real look — the merged table is the busiest screen in Reports.
- **Still parked, at the owner's word ("we would build narcotic counter later"):** the narcotic
  inventory count on the handheld. The design notes from that discussion are worth keeping —
  `narcotic_drugs` has **no barcode column**, so bottles cannot be scanned until the register
  learns a code; `isHandheldRetail` deliberately refuses every narcotic today; the count must stay
  blind and must NOT set the balance; counts are in units with `pack_size` for packs; and the PDF
  must list what was NOT counted or it reads as complete.
- `?v=`: `version.js`(88), `db.js`(58), `app.js`(19), `reports.js`(33).
  Android `versionName 0.1.13`, `versionCode 14`.

### 2026-12-07 — Both screens open by themselves, full screen (POS 2.1.58)
**Asked: "Can we open both screens, POS and Customer Screen, both in Full Screen when open the
application"** — and, in the same message, whether orders can be placed from the APK, which is
answered at the bottom of this entry and NOT built here.
⚠ `main.js` + `preload.js` changed (three new IPC handlers) → **REBUILD REQUIRED.**

- **What it did before.** The POS opened at 1440×900 and the customer display only existed when
  somebody pressed the 👁 button, which called `window.open(...)` from the renderer and got
  Electron's default 800×500 window.
- **Now:** the POS opens full screen, and on a till with a **second monitor** the customer display
  opens by itself, full screen, on that monitor. It needs no relationship to the POS window —
  they talk over `BroadcastChannel('pos-cart')`, same `file://` origin, so a window main.js
  creates receives the cart exactly as one `window.open` created did.
- **ON A SINGLE-MONITOR TILL NOTHING OPENS BY ITSELF**, and the customer display keeps its old
  800×500 window. A full-screen customer screen on one monitor would cover the POS, which is a
  worse default than the one being replaced.
- **F11 leaves full screen, on both windows.** A full-screen window with `autoHideMenuBar` and no
  shortcut is a trap, and this till also runs WinRx — the taskbar is hidden while full screen is
  on. The Screens page says so, because nothing on screen otherwise would.
- **The 👁 button and the automatic screen open the SAME window.** `setWindowOpenHandler` routes
  the renderer's `window.open` through the one opener and denies the default; without it, pressing
  👁 with a customer screen already up would stack a second copy on the first.
- **The two switches live in `display-prefs.json` in userData, NOT in the encrypted config.**
  main.js must read them before any window exists, and `Config` belongs to the renderer. Only an
  explicit `false` turns one off, so a file written by an older build keeps the defaults rather
  than reading a missing key as off, and a corrupt file falls back to the defaults instead of
  stopping the app before it has a window to report from.
- **Saving applies to the window already open**, not just the next launch — a switch whose effect
  nobody can see is the 1.4.8 "Worker URL" dead end in a smaller shape.
- **Settings → My Pharmacy → Screens**, wired the house way (gotcha 11): `SETTINGS_NAV`, two
  `SETTINGS_SEARCH` entries, the `_renderTab` case and the renderer. Desktop only, and the browser
  build says so rather than throwing.
- **Tests — new `tests/screens.test.js`, 9 tests.** The real preference reader lifted out of
  `main.js` and run against real files (defaults, an explicit false, a missing key, a corrupt
  file), plus the window decisions asserted against the source: full screen only with an external
  display, no automatic open without one, one window for both routes, F11 on both, the save
  applying immediately, and the three-part settings wiring. **All 20 suites green.**
- **One of my own assertions was wrong rather than the code, and it is the same realm trap as
  2.1.46 and 2.1.55**: `deepEqual` on an object built inside the `vm` compared prototypes, not
  data. Copied out with a spread. Third time for this exact fault — **when a lifted function
  returns an object or an array, copy it into this realm before comparing.**
- **Not run on Windows, and this is a release that wants one real look** — full screen, a second
  monitor, and F11. Nothing here can be exercised on the Mac; Electron window behaviour is
  reasoned from the API.
- **THE SECOND QUESTION — "can we place an order using the APK?" — NOT BUILT, and here is the
  honest state.** The POS has no purchase order record of any kind. What exists is Reports →
  Order Suggestions: a list built from low stock that becomes a McKesson TXT upload, with nothing
  stored afterwards. So a handheld "place an order" has nowhere to put a draft, nothing to show
  as *On order*, and nothing to receive against later. It needs `purchase_orders` +
  `purchase_order_lines` first — scan on the phone, review and send on the till, receive against
  the order when it arrives — which is phase 3 and the next real piece of work.
- `?v=`: `version.js`(87), `settings.js`(108).

### 2026-12-07 — The handheld grid, and every tile mapped to the POS (POS 2.1.57, Android 0.1.12)
**Asked, pointing at the mockup's twelve tiles: "this had a lot of options we are not working on
them?" then "make the grid and have maps everything in to the POS".** ⚠ `electron-app/handheld.js`
changed (one new operation) → **REBUILD REQUIRED.**

- **The fair half of the question: five of those tiles already WORKED and were simply one tap
  deeper.** Stock count, Adjustment, Price check, Shelf location and Returns all existed behind a
  lookup, so the phone did the job and the home screen did not say so. They are tiles now, and a
  tile that needs a product **scans for one first and lands straight on that job** — the scan
  carries the intent, so "Adjustment" opens the adjustment form rather than dropping somebody on
  a screen to navigate again. A scan that finds nothing drops the job rather than holding it for
  the next barcode.
- **Returns reuse the adjustment form**, because *Returned to supplier* and *Customer return* are
  already two of its reasons. A separate flow would be a second way to record one movement, which
  is the fault gotchas 12 and 23 both exist to prevent.
- **New Activity tile** — every movement across the shop in the last 30 days, newest first, with
  who made it. `getHandheldActivity` reads `getStockMovements`, so the phone and the Reports tab
  cannot tell different stories, and its window is built from LOCAL date parts: `toISOString()`
  there would file an evening run under tomorrow, which is the 1.4.7 bug.
- **Nine tiles, and THREE DELIBERATELY ABSENT: purchase orders, expiry checks, recalls.** The POS
  holds no purchase order, no expiry date and no lot number, so each could only open a page
  explaining itself — and a grid where some tiles apologise teaches staff to distrust the rest.
  They arrive with the records behind them. The owner was told this plainly rather than being
  given placeholders.
- **Every tile is enabled from one list.** `tiles` collects them as they are built and `refresh()`
  sets them together; naming nine buttons individually only creates the one somebody forgets to
  disable when the till goes away.
- **Tests — `tests/handheld-stock.test.js` 17** (was 13): each scan-first tile carrying the right
  job, returns reusing the adjustment form, the intent consumed once, a failed lookup clearing it,
  one enabling rule, activity reading the ledger and covering more than one product, and the new
  action answered before the barcode guard. All 19 suites green.
- **One of my own assertions was wrong rather than the code, and it is the trap this file already
  records twice.** The absent-tile check searched the raw Java for "Purchase order" — which now
  appears in the comment and the help text that EXPLAIN why there is no such tile. It matches the
  `tile(...)` calls now, with a positive assertion that the calls were found at all so the regex
  cannot pass by matching nothing. Twelfth time; 2.1.23 and 2.1.25 were the same shape.
- **Not compiled here, and not run on Windows.** Same position as 2.1.56: no JDK and no Android
  SDK on this Mac, so the Java has had a brace-and-literal balance pass and a read. 2.1.56's APK
  did build on the runner, which is some evidence the structure is sound. **Run the Handheld
  Android pilot workflow before tagging** — `release.yml` needs that job, so a Java error blocks
  the Windows installer too.
- `?v=`: `version.js`(86), `db.js`(57), `app.js`(18). Android `versionName 0.1.12`, `versionCode 13`.

### 2026-12-07 — The handheld gets a home screen and a product screen (POS 2.1.56, Android 0.1.11)
**Asked, after the stock ledger landed: "Yes, start it" — phase 2 of the inventory list, the
handheld screens the owner mocked up.** ⚠ `electron-app/handheld.js` changed (two new
operations) → **REBUILD REQUIRED**; it is packaged inside `app.asar`.

- **This is the release the ledger was built for.** *Last received*, *units sold in the last 30
  days* and the movement list could not be rendered at all before 2.1.55 — `transaction_items`
  carries no product link, so per-product sales could only be matched on description text.
- **The home screen is now the job list.** Scan / look up, then a two-column grid: Receive stock ·
  Shelf tags · Low stock · Help & setup. **There is deliberately no tile for purchase orders,
  expiry checks or recalls**, which the mockup showed: the POS keeps no record behind any of them,
  and a button whose only job is to explain why it cannot work is worse than no button. A test
  fails if one appears.
- **New `ProductScreen.java`** — opened by a lookup. Price, in stock, reorder point, unit cost,
  gross margin, location, last received, units sold in 30 days, last counted, the photo, and the
  recent movements with the till's own wording. **The mockup's *On order* and *Nearest expiry* are
  absent rather than guessed.** A margin is left as *Cost not set* rather than computed against a
  cost nobody entered, an untracked product reads *Untracked* and never `0`, and the POS's local
  timestamp is printed as stored — re-parsing it into a `Date` on the phone would hand back the
  timezone shift the POS has avoided since 1.4.7.
- **New `StockAdjust.java`** — damage, expiry, loss or theft, supplier return, found, customer
  return, manual correction. **Units are entered as a positive count and the TYPE carries the
  sign** (gotcha 23a); a form that accepts "-2" is one somebody eventually types "2" into.
- **The movement types are sent BY THE POS, not hard-coded in Java.** `getHandheldStock` ships
  `adjustTypes` straight from `STOCK_ADJUST_TYPES`, so the phone can never offer a movement the
  till refuses — and a test fails if any of those strings appears in the Android sources. An older
  POS sends no list, so the button hides itself rather than failing on submit.
- **`stock` sits OUTSIDE `fields` in the product page, and that is load-bearing.**
  `saveHandheldProductPage` compares every key of `fields` with what the phone was shown and
  refuses a stale edit; a figure that moves on its own — a sale at the till — would otherwise make
  every product save fail. A test sells four units between the read and the save to prove it.
- **An adjustment is RELATIVE, so it does not check the expected quantity** — two damaged are two
  damaged whatever the till did meanwhile. A count is the opposite and still refuses when the
  figure moved under it. Both are keyed on a request id, so a reply lost on the way back is safe
  to retry and cannot post twice (`handheld_adjustments`, the same shape as `handheld_receipts`).
- **Low stock** reads the POS's existing `getLowStockProducts`, so the phone and the Settings page
  can never disagree about what is low. A row with no barcode is shown and disabled rather than
  dropped from a list the pharmacy is using to decide what to order.
- **The count flow was moved, not rewritten.** It lives on the product screen now, but the
  `pending` / *Retry same count* state machine is untouched and still reuses the same request id;
  the retry button appears on the home screen only when a count is unconfirmed.
- **Tests — new `tests/handheld-stock.test.js`, 13 tests.** The real `db.js` on real SQLite: the
  page's stock block and what is deliberately not in it, a save surviving a sale landing
  mid-edit, the type list matching db.js exactly and excluding sale/receipt/count, an adjustment
  posting one signed movement and being idempotent, a conflicting body refused, an unknown
  barcode reported, last received and units sold, and the low-stock shape. Plus the router's
  validation and that it keeps no copy of the type list, the bridge's new routes, and the Android
  sources for the absent tiles and the absent hard-coded types. **All 19 suites green.**
- **THE APK IN THIS RELEASE HAS NOT BEEN COMPILED HERE.** This Mac has no JDK and no Android SDK —
  `/usr/bin/javac` is the macOS stub. The Java was checked by a brace/literal balance pass and by
  review, which catches a mangled edit but not a missing symbol. The GitHub **Handheld Android
  pilot** workflow is the real check, and `release.yml` needs it: if the APK does not compile the
  whole release fails to publish, Windows installer included. **Run that workflow before tagging.**
- **Not run on Windows either.** **First things on the till and the phone:** install the POS build,
  pair the handheld, scan a front-shop item — the product screen should show its figures with at
  least an *Opening balance* movement. Then post a Damaged adjustment of 1 and check it on the
  phone, on the product card in Settings → Products, and in the audit log.
- **Still to come:** purchase orders as an editable entity, expiry and lot records, multiple
  barcodes, pack-size conversion, product activation, stock transfers. The handheld tiles for them
  arrive with the records, not before.
- `?v=`: `version.js`(85), `db.js`(56), `app.js`(17). Android `versionName 0.1.11`, `versionCode 12`.

### 2026-12-06 — Front-shop stock becomes a ledger (POS 2.1.55)
**Asked, after a gap analysis of fifteen inventory features the owner mocked up for the
handheld: "Yes, start it."** This is phase 1 of that list — the foundation six of those
features sit on. No `main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up.

- **WHY THIS FIRST.** Stock adjustment, damaged inventory, expiry, supplier returns, cycle
  counting and inventory history are not six features, they are one: a record of movement.
  Built separately they would have become six ways to change `qty_on_hand`, which is how the
  old app came to show two different AR balances (gotcha 12). The handheld mockup's *Last
  received*, *Sold in last 30 days* and *Stock discrepancies* could not be rendered from the
  old schema **at all** — `transaction_items` carries no product link, so per-product sales
  could only be matched on description text.
- **`stock_ledger`, built like `narcotic_ledger`** — signed qty, local timestamps, the movement
  types front-shop stock actually has, `ref_type`/`ref` pointing back at the sale, invoice or
  handheld batch that caused it, and `balance_after` stored on the row so history reads back
  without re-summing the table per line. Gotcha 23 holds the rules.
- **Five writers became one.** `adjustStock` is **deleted**, not deprecated — a second way in is
  the whole problem. The till, McKesson invoice receiving, manual Receive Stock, handheld
  receipts, handheld counts, website orders and the product card all post movements now.
  `updateCatalogProduct` / `updateCustomProduct` no longer carry `qty_on_hand` at all, and
  `saveCustomProduct` turns a figure typed on the Add form into an **opening balance** rather
  than writing it. A test fails if a second `qty_on_hand=?` ever appears in `db.js`.
- **Two call sites became bulk** (gotcha 21). A cart and a received invoice are each a burst of
  writes; both now collect and post **once** — one transaction, one save — where before they
  were a loop around a per-row write.
- **The sale's post is wrapped, and the failure is LOGGED.** A sale is a money path: a stock row
  must not turn a completed sale into an error on screen (2.1.26). It writes
  `STOCK_POST_FAILED` to the audit log instead of failing the sale or going quiet.
- **Counts keep their variance.** The handheld shelf count behaves exactly as before — it still
  sets the number — but now writes the count (counted vs expected, snapshotted) and the
  correction that settles it as two rows, so the discrepancy is still readable afterwards.
- **On the product card: Stock movements.** The history, and seven adjustments — damaged,
  expired, loss or theft, returned to supplier, found, customer return, manual correction.
  Units are entered as a positive count and the type carries the sign; a manual correction
  demands a reason. An adjustment posts on **Post**, not on Save, and the Qty on Hand box is
  re-read from the ledger straight after so Save cannot post the stale figure back as a second
  correction. README §4j documents it in the same release.
- **Tests — new `tests/stock-ledger.test.js`, 16 tests**, the real `db.js` on a real SQLite
  database: the sign surviving a caller that passes it backwards, corrections keeping theirs,
  `balance_after` agreeing with what the rest of the POS reads, an unknown type or product
  refused with nothing written, a bad line rolling back its whole batch, the count's two rows
  and the variance surviving later movements, a typed figure becoming an opening balance then a
  correction then nothing when unchanged, the update functions unable to set stock, the summary
  answering *last received* and *sold recently*, the **real backfill block lifted out of
  `db.js` by text** and run against a database that already has stock, and the one-writer rule
  across four files. All 18 suites green.
- **Three of my own expectations were wrong, not the code.** Two `deepEqual`s compared arrays
  built with db.js's own `Array.prototype` from the other `vm` realm (the 2.1.46 trap, and the
  second time it has cost a run), and my slice of the backfill block stopped one brace short —
  the `indexOf` trap again, caught because the test asserts its slice compiles. Eleventh time.
  `tests/product-browse.test.js` needed the real stock writer and a `stock_ledger` table rather
  than a stub, since `saveCustomProduct` now records an opening balance.
- **Not run on Windows.** **First things on the till:** open any front-shop product on the
  Products page — **Stock movements** should show one *Opening balance* row matching its Qty on
  Hand. Then ring one OTC sale and reopen it: a *Sold* line with the transaction number. Then
  post a Damaged adjustment and check the figure and the audit log.
- **Still to come on this list** (unchanged by this release): purchase orders as an editable
  entity, expiry and lot records, multiple barcodes per product, pack-size conversion, product
  activation, and the handheld screens themselves — which are phase 2 and read off this ledger.
- `?v=`: `version.js`(84), `db.js`(55), `pos.js`(98), `settings.js`(107), `reports.js`(32).

### 2026-12-06 — The product count printed the array (POS 2.1.54)
**Reported with a screenshot of the result line reading
"✓ [object Object],[object Object],… products in the product feed of 41 looked at".**
One-line display fault; the files themselves were correct. No `main.js`/`preload.js` change, but
**rebuild** so `resources/app/` keeps up.

- `buildProducts` returns `rows` as an **array**, and the result line interpolated `${p.rows}`
  instead of `${p.rows.length}` — so forty-one objects were stringified across six lines of the
  settings page. The sync line above it had it right (`p.rows.length`), which is how the two came
  to disagree. A test now fails if `${p.rows}` is interpolated anywhere.
- **Nothing was wrong with the feed.** The same run wrote 41 rows to `pos_inventory.txt` in the
  local inventory format and 41 to `pos_products.txt`, and reported 41 with no brand — all of
  which is true and useful.
- **Tests — `tests/google-feed.test.js` 229.** All 17 suites green.
- `?v=`: `version.js`(83), `settings.js`(106).

### 2026-12-06 — 42 products went to Google with "{hash16}" in the URL (POS 2.1.53)
**The owner downloaded the file Merchant Center had actually received and sent it.** It is the
best evidence this feature has ever had, and it showed a bug of mine. No `main.js`/`preload.js`
change, but **rebuild** so `resources/app/` keeps up.

- **What the file showed.** 42 rows, every column right — ids `MK-…`, 14-digit GTINs, prices in
  `8.59 CAD`, availability matching the shelf — and every `image_link` reading
  `…/pos/catalog-191-{hash16}.jpg`. **The placeholder was published as literal text.** Two
  separate faults put it there.
- **FAULT ONE: the till was on ≤2.1.51, which does not know `{hash16}`** (added in 2.1.52). Not a
  bug; the owner had the right template and an older build.
- **FAULT TWO, and this one is mine: the guard that exists to catch exactly that did not fire.**
  `fillTemplate` ended with `if (/\{[a-z_]+\}/i.test(out)) return '';` — and **`[a-z_]` cannot
  match the digits in `hash16`**, so the check sailed past the one placeholder name that contains
  any. Rule (c) of gotcha 20 says an unknown is left out and counted, never sent as a fact; a URL
  with `{hash16}` in it is precisely an unknown sent as a fact, and 42 of them went to Google.
  **The check is now `/[{}]/`** — testing for the brace itself cannot be outwitted by a
  placeholder's name, and a real URL percent-encodes braces anyway.
- **A second hole in the same function, found while fixing the first.** A placeholder the build
  *does* know but this product has no value for was substituted with nothing, leaving
  `catalog-191-.jpg` — no brace, so it passed, and a dead URL is as wrong as a literal one. A
  template now voids the whole address if **any** placeholder comes out empty, and the row is
  skipped and counted like any other unknown.
- **`hash16` now precedes `hash` in the alternation.** It matched anyway — the engine backtracks —
  but a reader should not have to work that out.
- **Also confirmed from the same file, which is worth recording:** `{source}-{pid}` is right.
  `MK-204508 OPTION+ BLOOD PRESSURE MONITOR` came out `catalog-50658`, and the pharmacy's live
  shop serves that product's photo as `catalog-50658-de652c622c235822.jpg`. So only the hash
  suffix was ever missing. **And every one of the 42 has a photo in the POS**, which answers the
  open question from earlier in the day.
- **Still wrong in that file, and NOT this release's bug:** `brand` is empty on all 42 rows.
  Google asks for a brand on a new product; the POS leaves it blank when the catalogue has none,
  counts it, and prints the count on the page. Filling brands is data entry in Products.
- **Tests — `tests/google-feed.test.js` 228** (was 224): a placeholder this build does not know
  voids the URL, including one whose name contains digits (the exact regression), a known
  placeholder with no value voids it rather than truncating, and nothing containing a brace is
  ever returned. All 17 suites green.
- **Not run on Windows.** **First thing on the till: install this build.** On ≤2.1.51 the template
  cannot work, and on 2.1.52 it works but a future typo would publish itself. After installing,
  Build the feed now and read one `image_link` out of `pos_products.txt` — it must end in sixteen
  hex characters, and it must load in a browser.
- `?v=`: `version.js`(82), `google-feed.js`(7).

### 2026-12-06 — The photo address needs the photo's hash (POS 2.1.52)
**Reported, with the feed folder open: "these were generated by POS not the product feed".**
Correct, and expected — `pos_products.txt` is only written once a product photo address is set.
But looking at the pharmacy's live shop to find what that address should be turned up a real
gap. No `main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up.

- **Read off www.pill4.me, not guessed.** Its shop serves product photos as
  `…/storage/v1/object/public/product-images/pos/catalog-53965-ef19ebebe69eb5c9.jpg` — that is
  `{source}-{pid}-` **plus sixteen hex characters**, the usual way a host makes a changed picture
  a new URL. 2.1.48's template offered `{source}`, `{pid}`, `{id}`, `{gtin}`, `{sku}` and **no
  way to express that suffix**, so the one site the feature exists for could not be addressed at
  all. A template that cannot describe the real host is a feature that only works in a test.
- **New `{hash}` and `{hash16}`**, fed by **`DB.productPhotoHashes()`** — every photo's SHA-256
  in one pass, keyed `source:id`, through the **same `productPhotoHash`** the website shop sends
  (gotcha 22a), so an address built here can never name a different photo from the one the shop
  was given. It replaces `productPhotoKeys()` in the feed: the map says both *whether* there is
  a photo and *which*, which is one fact rather than two that can disagree.
- **The page now says to test one address before registering anything.** If the picture does not
  load, Google rejects every row, and that is a thirty-second check against a long wait for a
  processing report.
- **Found while in there, and NOT acted on — the website already has what Google crawls.** Its
  product pages carry full schema.org `Product` markup (image, price in CAD, availability,
  condition, shipping, return policy) and Merchant Center's Product sources tab says *"It may
  take a while for Google to find any additional products on your online store"*. What those
  pages lack is a **`gtin`**, and the sku is the website's own (`POS-C53965`, not the feed's
  `MK-…`). So the crawl is a genuine second route to a product source — but it is the website's
  change to make, not the POS's, and its ids would not match this feed's. Recorded rather than
  built.
- **Tests — `tests/google-feed.test.js` 224** (was 220): both hash placeholders, the real
  Supabase-shaped URL coming out right, `productPhotoHashes` going through the one digest and
  being what the feed asks for. All 17 suites green.
- **Three expectations of mine moved with the fixture** rather than being wrong in substance.
- **Not run on Windows.** **First thing on the till:** paste
  `https://dqyomonwcjxbseniiski.supabase.co/storage/v1/object/public/product-images/pos/{source}-{pid}-{hash16}.jpg`
  into Product photo address, Build the feed now, and open one address out of
  `pos_products.txt` in a browser. If it 404s, the sixteen characters are not our hash's first
  sixteen and the website must be asked what they are.
- `?v=`: `version.js`(81), `db.js`(54), `google-feed.js`(6), `settings.js`(105).

### 2026-12-06 — The warning only appears on the route it applies to (POS 2.1.51)
**Asked, with a screenshot of the red panel: "why we still need this?" — and separately, with
Business Profile → Advanced settings open: "store code would be which one?"** Both were fair:
the panel was describing a failure that cannot happen on the route 2.1.50 made the default. No
`main.js`/`preload.js` change, but **rebuild** so `resources/app/` keeps up.

- **The panel is now the provider route's, and nothing else's.** On the merchant route the POS
  writes no `target_customer_id` at all, so "Invalid target customer" is impossible — and a
  permanent red block explaining an impossible error is the badge that is always lit, which
  nobody reads (gotcha 11). The route radios moved out into an ordinary form row of their own;
  the red panel, everything it says about `target_customer_id`, **and the "Merchant Center has
  accepted this feed" tick box** are now inside `#gf-note-provider`, shown only when that route
  is selected. The merchant route gets `#gf-note-merchant` instead: four lines, not a warning —
  register the product source first, register the stock file under one source only.
- **The Merchant Center ID row hides itself on the merchant route**, since that route has no such
  column. Switching route swaps the notes in place rather than re-rendering, so nothing
  half-typed in the boxes below is lost.
- **`SettingsHealth` follows the same rule.** The "not confirmed as accepting" warn fired whenever
  the daily upload was on; it now fires only on the **provider** route and still clears with the
  tick box. On the merchant route there is no known refusal to warn about, and a failed run is
  still reported on the page and in the sync result — which is transient and contextual, where a
  badge is neither.
- **The store code question is answered, and the owner's screenshot answered it.** Business
  Profile → Advanced settings carries **two** things: *Business Profile ID* ("You may be asked for
  this if you contact Support") and *Store code* ("Add unique codes to your Business Profiles to
  use when uploading changes in bulk"). The value this install had in the POS,
  `18023747254945183290`, is the **Business Profile ID**; the Store code field was **empty**. So
  every row would have failed store-code validation as soon as the permission refusal stopped
  masking it. The field's help and README §13a now name both and say which is which.
- **Tests — `tests/google-feed.test.js` 220** (was 215): the refusal note renders only on the
  provider route, a short non-alarming note takes its place, `target_customer_id` is explained
  inside the provider note rather than on the page at large, the route swap does not re-render,
  the Merchant Center ID row hides itself, and the health warn is provider-only. All 17 suites
  green.
- **Four older assertions pinned the wording I had just rewritten** and were updated rather than
  deleted, and one used `slice` with an end anchor (`<div class="form-group">`) that occurs
  earlier in the file, so the slice threw — the same `indexOf` trap as 2.1.20 and 2.1.21, caught
  this time because the helper asserts its slice. Tenth time an expectation of mine was the thing
  that was wrong.
- **Not run on Windows.** **First thing on the till:** set a real **Store code** on the Business
  Profile (the empty field, not the ID), wait for it to reach Merchant Center, and put the same
  text in the POS. Nothing will validate until that is done.
- `?v=`: `version.js`(80), `settings-health.js`(16), `settings.js`(104).

### 2026-12-06 — The merchant route writes the merchant's columns (POS 2.1.50)
**Said, after deleting the refused Point of sale source: "i deleted the source would again test
with latest updates".** Re-registering it would have failed the same way, and re-registering it
as a *supplemental* source would have failed differently — because the POS was writing the wrong
column set for that source. No `main.js`/`preload.js` change, but **rebuild** so `resources/app/`
keeps up.

- **The two routes are two file FORMATS, which 2.1.48 said in prose and did not implement.** The
  local inventory data specification (answer/3061342) is a different and shorter list from the
  POS inventory one: **`id`, `store_code` and `availability` required, `price` and `quantity`
  optional — and it documents no `target_customer_id`, no `gtin` and no `timestamp` at all.**
  So pointing a supplemental source at the file the POS wrote would have sent it five columns it
  wanted and three it has never heard of, one of them carrying the exact value Google refused.
  Reading that spec before the owner tested is the whole value of this release.
- **New `LOCAL_INVENTORY_COLUMNS` and a route switch.** `google_feed_route` is `merchant`
  (default) or `provider`; the rows are **identical** either way and only the columns written
  differ, so there is still one row builder and one price rule. The merchant route no longer
  demands a Merchant Center ID — that is a provider-route column, and requiring one would block
  the only route a single shop can use. `pos_store.txt` is provider-only too: it maps a
  provider's own store code to an address, and on the merchant route the shop comes from the
  linked Business Profile.
- **The default is `merchant`, deliberately, and that changes behaviour for this install.** The
  provider shape is the one being refused, so carrying it forward as the default would be
  preserving a known failure. `SettingsHealth` now warns while the provider route is selected,
  and the radio buttons say in full what each route costs.
- **The store code is the next thing likely to fail, and the page now says so.** This install's is
  `18023747254945183290` — a store code is the short code set on the Business Profile
  (Google's own example is `A2B4`, max 64 characters, case-sensitive), not the listing's id. The
  field's help now says to check a long number you did not choose yourself. **Not asserted as a
  fault** — Google's "Invalid store code" page says only that it must match the profile, and 0
  stores were flagged, though a permission refusal may stop store validation running at all.
- **Tests — `tests/google-feed.test.js` 215** (was 189): the five documented columns and their
  order, `target_customer_id`/`gtin`/`timestamp` absent from the merchant shape, the provider
  shape unchanged at eight, an unknown route value falling to merchant, the merchant route
  building without a Merchant Center ID while the provider route still demands one, a store code
  still required on both, the same rows either way, and the page's radio buttons, default, save,
  result wording and health warnings. All 17 suites green.
- **Two of my own older assertions described the pre-2.1.50 rule** and were rewritten rather than
  deleted (no-merchant-id is now provider-only), and one new regex of mine was wrong because I
  had added an `id` attribute between the two things it matched. Ninth time.
- **Not run on Windows.** **First thing on the till:** Settings → Products & Checkout → Google
  Local Listings → leave the route on **I submit my own stock** → **Build the feed now** → open
  `pos_inventory.txt` in Notepad. The header must read
  `store_code  id  availability  price  quantity` and nothing else. Only then register it as a
  supplemental source — and register `pos_products.txt` as a product source first.
- `?v=`: `version.js`(79), `google-feed.js`(5), `settings-health.js`(15), `settings.js`(103).

### 2026-12-06 — Both feeds up the one SFTP connection (POS 2.1.49)
**Said, with a screenshot of Point of sale sources showing `pos_inventory.txt` / POS inventory /
File / updated 08:03 PST: "it would need to connect POS feed too via SFTP".** No
`main.js`/`preload.js` change (2.1.48 already did that half), but **rebuild** so
`resources/app/` keeps up.

- **The screenshot is useful evidence in its own right: the SFTP half WORKS.** Google shows the
  source updated at 08:03 PST, so the file is reaching `partnerupload.google.com:19321`, being
  read and being processed. What follows the processing is the permission refusal of 2.1.48's
  entry, not a transport fault. Worth recording so nobody debugs the connection again.
- **Checked rather than assumed, and all three answers matter.** Google's "How to submit product
  data sources using SFTP": the host is the same one for every file-based source — *"partnerupload
  .google.com is our SFTP server where you will send your feed"*, port *"19321"* — there is no
  separate host for a product feed; the account has **one** SFTP account (*"Your Merchant Center
  account already has an SFTP account"*), not one per source; and **the file name is the link** —
  *"Enter the filename of your product data file, this links the Data Source to the file."*
  So 2.1.48's code was already right: one saved connection, two file names, both uploaded.
- **What was wrong was that you could not TELL.** The button said *Sync inventory now* and the
  result counted inventory rows only, so a run that uploaded both read as a run that uploaded one
  — the same shape of fault as reporting a delivery as an acceptance. It now says
  **Upload the feeds now**, and the result names both files and both counts.
- **An empty product feed no longer prints a tick.** If a photo address is set and nothing
  qualifies, the result says so with the count looked at and the reasons, instead of
  *"✓ 0 products"*. And the sync line distinguishes the three cases that look alike: no photo
  address set, a photo address that produced an error, and a photo address that produced nothing.
- **The SFTP section of the page is now a two-row table** naming which file goes to which data
  source — `pos_products.txt` to **Product sources → Add product source** (a primary source),
  `pos_inventory.txt` to whichever source the route decides — plus the two facts above, because
  a pharmacy hunting for a second set of SFTP credentials will not find one. README §13c rewritten
  the same way, with the product source registered **first**: products upload before stock, and
  a stock row for a product Google has not been told about has nothing to attach to.
- **Tests — `tests/google-feed.test.js` 189** (was 182): the page states the one-connection and
  file-name-links-the-source rules, the product feed is named as a primary product source, the
  host appears once in the renderer and matches `main.js`, the button no longer claims to upload
  only the inventory, the result names both files, and an empty product feed says so. All 17
  suites green.
- **Still not seen on Windows**, and still nothing of ours accepted by Google. The upload path
  itself is unchanged from 2.1.48; this release is what the screen says about it.
- `?v=`: `version.js`(78), `settings.js`(102).

### 2026-12-06 — Why Google refused the feed, and the product feed it actually needs (POS 2.1.48)
*Never released on its own: 2.1.48 and 2.1.49 were written in one working tree and ship as the
single commit tagged `v2.1.49`. The version files only ever read 2.1.48 in passing, so no PC
reports it — the same situation as 1.4.6 → 1.4.7, and deliberately not the 1.4.20 one, where a
version was documented and then never tagged at all.*
**Reported with the Merchant Center report: "Your POS inventory file — 1 issue found —
Invalid target customer · No permission to upload data for this customer · 41 affected POS
inventories · 0 affected stores", then, with the generated file and a screenshot of an empty
Primary sources tab: "this the file it created and need ability to create product feed too".**
⚠ `electron-app/main.js` changed (the SFTP upload now takes a file name) → **REBUILD REQUIRED.**

- **THE ANSWER TO THE QUESTION GOTCHA 20 HAS CARRIED SINCE 2.1.23, AND IT IS NO.** Point of sale
  sources is Google's route for an **approved third-party POS/inventory data provider** submitting
  on behalf of its retailer customers. Google's Merchant API states it plainly — *"Use the LFP
  sub-API if you are an approved third-party data provider… If you are a merchant submitting your
  own local inventory directly, use the Inventories sub-API instead"* — the partnership page lists
  named partners and says *"You must be working with an approved third party data provider"*, and
  the onboarding page describes the handshake that issues `target_customer_id`: the retailer picks
  the provider, and Google **emails the provider** the retailer's Merchant Center ID. That email is
  the authorisation. This pharmacy never had one, so the rows were read and refused.
- **The POS was not writing a wrong number.** `target_customer_id` is, correctly, the retailer's
  Merchant Center ID, and the owner's file (checked line by line) is well formed: tab-delimited,
  eight columns, `5598455755`, a 20-digit store code, `MK-…` ids, 14-digit GTINs, `12.99 CAD`,
  and a local timestamp with a `-07:00` offset. **No code change could have fixed the rejection**,
  which is why option (a) of the brief was ruled out rather than attempted. Gotcha 20 is rewritten
  with the quotes so this is not re-derived or re-guessed.
- **What this release builds instead: the primary product feed (`pos_products.txt`).** The owner's
  own screenshot shows **Primary sources: No results** — the real reason nothing could ever appear,
  independent of the permission error. A local inventory row says how many of product X are on the
  shelf; with no product source, there is no product X. The **local** product data spec
  (answer/14779112, not the online one) wants id, title, description and image_link; gtin and brand
  for a new product; price recommended; and **link optional for a free local listing** — so the
  link column is written **only when every row has one**, rather than being filled with a guess.
- **The one thing the POS genuinely cannot know is where a photo lives**, so it asks: a
  **Product photo address** template (`{source}`, `{pid}`, `{id}`, `{gtin}`, `{sku}`), with
  `{source}`/`{pid}` deliberately being the same pair the website shop is sent photos under in
  2.1.46. A template that is blank, still holds a placeholder, or does not come out as an `https`
  URL yields nothing and the row is **skipped and counted** — the rule (c) this file exists to
  hold. A product with **no photo in the POS** is skipped before the template is even used, so a
  dead image URL is never published as a fact.
- **One builder, still.** `buildProducts` shares `productId`, `gtinFor`, `excludedReason` and the
  category walk with `buildInventory` — the walk was lifted into `eachSelectedProduct` rather than
  copied, because two walks is how the two files would come to disagree about which products exist,
  and **Google joins them on the id**. `DB.effectivePrice` is now called from one new helper,
  `priceFor`, so the file still holds exactly one call to the till's price rule and the existing
  test asserting that passes unchanged. Products are uploaded **before** the inventory, since a
  stock row for an id Google has never seen has nothing to attach to.
- **`DB.productPhotoKeys()` is one query, not one per product** (gotcha 21) — the catalogue fills
  `product_photos`, and asking per row is the fault 2.1.25 was spent removing.
- **The silent-success half.** A successful SFTP upload means the file arrived, not that Google
  took it, and the POS cannot read Merchant Center's processing results. So: the sync line now says
  *"Delivery is not acceptance"* and names where to read the result; the page carries the exact
  rejection text, says plainly that the file is not at fault, and lists the two real ways forward;
  and **`SettingsHealth` warns** while the daily upload runs and nobody has ticked *Merchant Center
  has accepted this feed*. The tick box is the owner recording an answer the POS cannot see — and
  it is what stops the warning becoming a badge that is always lit (gotcha 11).
- **`main.js`:** the SFTP upload takes `{ name, data }` and accepts **only** `pos_inventory.txt` or
  `pos_products.txt` — a file name from the renderer is never trusted as a path. A bare string
  still means the inventory file, so an older renderer against a newer build keeps working.
- **Tests — `tests/google-feed.test.js` 182** (was 105): every product column and its order, the
  same id and GTIN in both files, the photo address built from the template, the four ways a
  template refuses to guess, percent-encoding, link appearing only when every row has one, a
  product with no photo/name/barcode left out, BTC and narcotics refused here too, a missing brand
  counted rather than dropped, no photo address meaning no product feed at all, and end to end: two
  files written, uploaded in the right order under their own names, naming the product by the same
  id, with a product-feed upload failure reported rather than hidden behind a green inventory. Plus
  the page's wording, the health warning, the search entries and the `main.js` allow-list.
  **All 17 suites green.**
- **Three of my own expectations were wrong, not the code** — `products.rows` is the array, not a
  count, and I had the upload order backwards in the test twice. Eighth time in this project;
  the ordering one was worth keeping as a deliberate assertion rather than relaxing.
- **NOT verified on Windows, and no file of ours has ever been accepted by Google.** The product
  feed's shape comes from Google's published local product data spec, not from an upload that
  worked, and it has never met a real Merchant Center source. **First things on the till:**
  (1) Settings → Products & Checkout → Google Local Listings — read the red note, and switch
  *Upload inventory after each daily feed build* **off** until Google accepts something, or the POS
  delivers a refused file every night. (2) Put the pattern your website serves product photos at in
  **Product photo address** and press **Build the feed now**; `pos_products.txt` should appear in
  the feed folder — open it in Notepad and check one photo address in a browser before uploading.
  (3) Register it in Merchant Center under **Data sources → Product sources → Add product source**,
  upload, and read the processing results. (4) Only then is the local inventory half worth
  retrying, as a **Supplemental source**, not as Point of sale sources.
- **Still open, and it is not a POS question:** whether this pharmacy's website serves product
  photos at a stable public address at all. If it does not, the product feed has nothing to put in
  `image_link`, and Google's rule — *"If you have no image of the item, you cannot submit the
  item"* — closes the merchant route too. Ask the website side for the photo URL pattern before
  spending any more time here.
- `?v=`: `version.js`(77), `db.js`(53), `google-feed.js`(4), `scheduler.js`(6),
  `settings-health.js`(14), `settings.js`(101).

### 2026-12-05 — Daily Google SFTP inventory sync (POS 2.1.47)
- Configure and test Google SFTP in Google Local Listings. The POS can upload inventory on demand
  or after the daily feed build, with retry and last-upload status.
- The packaged build includes the new Electron IPC and SFTP library.

### 2026-12-04 — Website shop photos + website-started sync (POS 2.1.46)
**Two specs from the website side, shipped together.** The website endpoints were already
live, so both halves were built against what they document rather than against a guess.
⚠ `electron-app/main.js` changed (two new operations on the `shop-request` IPC) →
**REBUILD REQUIRED.** `preload.js` is unchanged — `shopRequest(url, key, operation, body)`
was already generic, which is why a new operation costs nothing on that side.

- **Photos now reach the shop.** Every `sync: true` item in `DB.getShopProducts` carries
  **`photo_hash`** — the SHA-256 hex of the stored base64 JPEG, or `null` when the product has
  no photo. The products response comes back with **`need_photos: [{source, id}]`**, and each
  one is POSTed to the new `pos/photo` endpoint as
  `{ source, id, photo_hash, jpeg }`, one at a time, after that batch. The result line gains
  *"3 photos uploaded, 1 failed"* — but only when the website actually asked for a photo, so a
  shop with no pictures is not told about photos on every sync.
- **`getShopProducts` is now async**, because the hash is `crypto.subtle.digest`. It has exactly
  one caller (the sync), and putting the hash there rather than in the sync is deliberate: the
  hash and the price travel in the same item, so they can never describe different photos.
- **A photo that will not go never fails the sync.** Each upload is wrapped on its own and
  counted; the website asks again next cycle, so there is nothing to remember — see gotcha 22(b).
  The one race that can actually happen (the photo deleted between the products call and the
  upload) is a counted failure, and the test deletes it from inside the products reply to prove
  the branch is reachable rather than asserting it in the abstract.
- **The 3 MB / HTTP 413 branch is a guard, not a step, and the entry says so.** Every photo this
  POS stores is capped at **280000 base64 characters (~210 KB)**, so it is already a factor of
  fourteen inside the website's limit; the oversized path exists for a row from somewhere else.
  It re-compresses with the ladder the rotate code already used — **which meant making that
  ladder exist in one place**: new **`js/utils/photo.js`** (`Photo.encode` / `decode` /
  `recompress`, `MAX_CHARS`), and the two copies in `settings.js` are gone. That is a behaviour
  change to the Products card's Rotate and the bulk photo review: same ladder, same cap, same
  thrown-on-overflow, one copy.
- **The website can now start a sync.** The POS calls `GET pos/poll` **every 30 seconds** while
  it is open and a key is saved, which is also what the website admin reads as *POS online*.
  `{ sync: true }` runs the normal full cycle — orders, products, photos — exactly as the POS's
  own Sync now does, and the result lands in the same place. The check-in runs **whether or not
  the five-minute schedule is on**, which is the point: without it the admin's button would only
  work for pharmacies that had opted into automatic syncing.
- **A check-in that lands mid-sync queues exactly ONE more cycle**, drained in `run()`'s
  `finally` so that it still happens when the sync it waited on was started by the timer or by
  the Sync now button — draining it in `requestSync` would have silently dropped the admin's
  request in exactly that case, and the website clears its flag once it has been polled. Two
  cycles at once would re-send orders the first has not acknowledged yet (the 1.4.4 family of
  fault), so a second one is never started.
- **A failed check-in is deliberately silent** — the spec asks for it, and it is right: a shop
  URL that is down must not put a dialog in front of a till every 30 seconds. But silent failure
  is this project's recurring fault (1.4.10, 1.4.13, 1.4.16, 1.4.18, 2.1.1, 2.1.27), so the
  outcome is kept in memory and **Settings → Website shop prints a check-in line** —
  *"Website check-in: 14:02:31 · Not reachable · …"*. The Settings page is refreshed only when
  reachability CHANGES, not twice a minute.
- **The IPC's method is now a table, not a guess.** `operation === 'orders' ? 'GET' : 'POST'`
  happened to be right while `orders` was the only GET; `poll` is the second one, and a GET sent
  with a body fails at the server in a way that reads like a wrong key. A test fails if the old
  shape comes back. Also renamed the destructured endpoint path to `route`, because `path` in
  `main.js` is the Node module.
- **Tests — `tests/shop-sync.test.js` 104 assertions in 8 tests** (was 20 in 1). Hash equals the
  real SHA-256 and changes with the photo; `null` vs the field being absent kept distinct; the
  upload body is exactly the four documented keys; `{ok:true, unchanged:true}` counted as a
  success; a refused photo and a non-ok 200 counted as failures with the sync still green; the
  same photo asked twice sent once; a photo asked for that this cycle never offered neither sent
  nor counted; the vanished-photo race; the oversized path re-compressing and keeping the
  original hash; `sync:false` doing nothing at all; a 500 check-in writing no sync status,
  dispatching no repeat event and never throwing; no key meaning no request; two requests during
  one sync producing exactly one more cycle; the real `Photo.encode` ladder stopping at the first
  quality that fits and throwing rather than returning something oversized; and the wiring in
  `main.js`, `settings.js`, `app.js` and `index.html`. **All 17 suites green.**
- **One of my own expectations was wrong, not the code — twice.** `assert.deepEqual` on
  `Photo.QUALITIES` failed because the array comes out of another `vm` realm (same structure, a
  different `Array.prototype`), and the queue test read the action list one tick too early, when
  the drained cycle had reached `orders` but not `products`. Seventh time in this project; both
  were expectation bugs, and the second one would have "proved" that only half a cycle runs.
- **NOT verified on Windows, and no photo of ours has ever been accepted by the website.** The
  shape of both calls comes from the specs, not from a request that worked; the whole suite runs
  against a fake `shopRequest`. **First things on the till, in this order:** (1) Settings →
  Products & Checkout → Website shop — the new **Website check-in** line should say *Reachable*
  within half a minute of opening the page; if it does not, nothing else here will work.
  (2) Tick one product that has a PDA photo, press **Sync now**, and read the result line for
  *"1 photos uploaded, 0 failed"*. (3) Press **Sync now** in the website admin and watch the POS
  pick it up within ~30 seconds. (4) Rotate that photo in the POS and sync again — the website's
  image should change.
- **Unclear in the specs, resolved as described rather than guessed silently:** the photos spec
  says to put `photo_hash` in `getShopProducts` *and* that the hash may be computed "where the
  sync already runs" — those are two places, and it is now in `getShopProducts` only. It also
  does not say whether `need_photos` is cumulative or per-batch; the upload is keyed off the
  items THIS cycle sent and de-duplicated across batches, so either reading behaves.
- `?v=`: `version.js`(75), `db.js`(52), `shop-sync.js`(3), `settings.js`(99); new `photo.js`(1).

### 2026-12-04 — Bulk photo review tools (POS 2.1.45)
- Shows the saved photo alongside the generated preview and supports local rotate, crop and reset before saving.

### 2026-12-04 — Printed receipt footer image (POS 2.1.44)
- Receipt Design accepts a PNG, JPEG or WebP footer image for a review or survey QR, with a preview and remove action. An uploaded image prints beneath the receipt footer message.

### 2026-12-04 — Product bulk actions (POS 2.1.43)
- Products can sync selected rows to the website, opt individual items into the Google feed,
  review OpenAI photo previews one at a time, and delete selected custom products.
- Google individual opt-ins are additive to category opt-ins. The Products action
  writes the configured feed files for Merchant Center to pick up.

### 2026-12-04 — Handheld connection refresh (POS 2.1.42, Android 0.1.9)
- The handheld can retry reaching the POS after a Wi-Fi interruption. If pairing has ended, Refresh opens the QR scanner.

### 2026-12-04 — Manual website sync (POS 2.1.41)
- Sync now runs on demand with the automatic five-minute schedule off.

### 2026-12-04 — Website shop sync (POS 2.1.40)
- Adds per-product opt-in and bulk controls, plus encrypted shop credentials in Settings.
- Imports paid orders once as ONLINE sales, confirms local persistence before acknowledgment,
  then publishes opted-in stock and hides removed listings. The Windows installer needs rebuilding.
- Uses till retail pricing. McKesson regular_unit_price is a cost field. DIN products stay
  excluded because the local catalog lacks a reliable prescription classification.

### 2.1.27 — (current)
**Owner, in three messages: "narcotic might not have any POS sale history, as if something is
100% covered, it does not go through POS" · "technically, we need to see perpetual from WINRX
then have what counts is present stock is, and if Physical stock matches the present stock" ·
then, asked which to do first, "Stale warning".** No `main.js`/`preload.js` change, but
**rebuild** so `resources/app/` keeps up.

- **The owner's first point checked out, and the code already did the right thing.**
  `/getNarcoticDispenses` reads `REFILL ⋈ RX` filtered **only** by DIN and date — no `TXNS`
  join, no `RECOPAY` condition, no money filter anywhere — so a fully-covered fill that never
  touched the till imports exactly like any other. And there is no double-count: an Rx line
  never reaches `_pendingBtcLog`, which is populated only from the behind-the-counter
  **product** counselling modal, so an Rx narcotic enters the ledger once, from WinRx. Worth
  recording because it is the sort of thing that looks like a bug from the outside.
- **THE REAL GAP THAT POINT EXPOSES, and what this release fixes.** The perpetual is only as
  current as the last WinRx import, and that import is a button. `narc_last_sync` has been
  written since 2.1.3 but **only the sync page ever read it** — `SettingsHealth` never did. So
  a pharmacy that never pressed *Import dispenses* saw a register that looked complete while
  **every balance read high**, with nothing lit anywhere. For a 100%-covered drug there is no
  till record either, so there was no second source to notice. That is this project's
  recurring fault (1.4.10, 1.4.13, 1.4.16, 1.4.18) landing on a regulatory record.
- **Reported in two places, because they answer different questions.**
  `SettingsHealth` gains: never imported → **`warn`** ("nothing dispensed has come off the
  narcotic book — every balance reads high"); last import older than
  **`NARC_SYNC_STALE_DAYS` = 7** → `warn`, naming the day count. And the **dashboard** — the
  page where a pharmacist actually reads "present stock" before comparing a physical count —
  now carries a banner **above the tiles and the balances**, red for never-imported and amber
  for stale, with an **Import dispenses** button that jumps to the sync tab. A warning that
  only appears in Settings is no use to the person holding the count sheet.
- **A DIN-less register is `setup`, not `warn`.** A register of hand-entered or
  behind-the-counter drugs is a legitimate setup WinRx cannot contribute to; warning it for
  ever is the "a badge that's always lit gets ignored" trap (gotcha 11).
- **Seven days is deliberately not a setting.** A knob to turn this warning off is a knob to
  hide an incomplete narcotic record. It is a named constant, exported from `SettingsHealth`
  and read by the dashboard, so the two cannot drift apart.
- **The parse was the thing most likely to fail silently.** `_narcNow()` stores
  `"YYYY-MM-DD HH:MM"` — a space, not a `T` — and a check that could not read that would
  report nothing and look healthy. `Narcotics.daysBetween` parses it from the date string
  (never `new Date()`, never `toISOString()` — the 1.4.7 timezone bug), and a test pins that
  exact stored shape rather than a convenient one.
- **Tests — `tests/narcotics.test.js` 210** (was 182): the real health block lifted out of
  `settings-health.js` by text and run against the real DB and the real engine. The lift
  carries the closing brace of the `if (DB.narcDrugs)` it sits inside, so one is dropped and
  the result is then **asserted to compile** — a moved anchor now says so instead of crashing
  the suite. Covers never-imported, an import today, exactly at the threshold, 30 days old,
  the stored timestamp shape, junk in the setting, the DIN-less register being `setup`, the
  link target existing, and the dashboard's banner being computed, rendered before the
  balances it undermines, offering the fix, and sharing the threshold. All 15 suites green —
  **999 assertions**.
- **One test of mine was wrong, not the code**: it assumed the register still held the drugs
  from earlier sections, but the `narcResetBook` section above had emptied it, so the block
  took its "register is empty" branch and reported nothing. It now re-seeds a DIN-carrying
  drug and asserts it is there before testing. Sixth time in this project.
- **Not run on Windows.** **First thing on the till:** open Settings → Narcotic Inventory. With
  the register already holding ~70 drugs and (per the owner's screenshot) no opening receipts,
  expect the never-imported or stale banner immediately — that is it working, and the balances
  below it should not be trusted until the import has run.
- **Still open, and the owner has asked for it:** an **OAT part-fill log with in-pharmacy dose
  witnessing and signatures**. Not started — it needs the shape agreed first, and one fact
  nobody has: whether WinRx records each part fill as its own `REFILL` row and whether
  `REFILL.SIGNINGS` (third-party notes, unconfirmed) is a witnessing field. `/schema-search`
  exists in `SQL_ROUTES` but has **no UI and no caller**, and the local API binds
  `listen(0, …)` — a random port — so there is currently **no way to run it**. The witnessing
  record itself is the pharmacy's own and needs nothing from WinRx (`signature-pad.js` has
  existed since 1.3.0), so that half is not blocked. Read gotcha 17 before writing anything
  into WinRx: `/saveDocument` is the only writer, and the ERX episode is what guessing costs.
- `?v=`: `version.js`(56), `settings-health.js`(12), `narcotics.js`(6 screen).

### 2.1.26
**Asked, as the follow-up 2.1.25 flagged: wire `await DB.flush()` into the sale completion
path.** Done, for refunds as well. No `main.js`/`preload.js` change, but **rebuild** so
`resources/app/` keeps up.

- **Why it needed doing.** 2.1.25's saver coalesces a burst of writes by design, so between
  taking the customer's money and the record reaching disk there sat ~250 ms of the saver's
  choosing. That was no worse than before (the old code never awaited its write either), but
  it is a window nobody chose, on the one record a pharmacy cannot reconstruct.
- **`flush()` had to be made useful first — it resolved even when the save had FAILED**, so
  awaiting it told a caller nothing. It now resolves **true** once the data is down and
  **false** if the last attempt was refused (the data stays dirty and is retried, so false
  means *not yet*, never *lost*). It still **never rejects**, deliberately: the callers are
  money paths, and a throw there would turn a recorded sale into an error on the screen —
  worse than the thing being guarded against. The boolean is what the till reports.
- **`_saveTransactionMulti` awaits it** after the transaction, items, stock deduction,
  payments, audit row and BTC/narcotic entries are all written, and **before** the record is
  read back for the receipt — so everything downstream (receipt prompt, RPh sign-off, BTC PDF)
  happens with the sale already saved. It is one save, so the cost is a single write. The sale
  is still returned and still printed if the write was refused; `onDisk` rides on the returned
  object and the status bar says *"Sale #N is recorded but could NOT be saved to disk yet — it
  is being retried. Do not close the app until this clears."*
- **The refund does the same**, after `Narcotics.recordRefund` and before the receipt. Money
  leaving the till is the same class of record, and making the sale durable while leaving the
  refund to chance would have been an odd place to stop.
- **All three `_saveTransactionMulti` call sites already handled a promise** (two `await`, one
  `.then`) — checked before adding the await, and a test now pins it, because an added `await`
  inside an async function is only safe if every caller does.
- **Tests — `tests/db-save.test.js` 91** (was 73): flush reports true on success and false on a
  refused write, never rejects, and resolves true when there is nothing to do; the sale awaits
  it after the payments and before the read-back, reports to the till, never throws and still
  returns the sale; the refund awaits it after the narcotic entry and before the receipt; and
  every call site handles a promise. All 15 suites green — **971 assertions**.
- **Not run on Windows.** The failure branch in particular has never been seen on a till: it
  needs IndexedDB to actually refuse a write (a full disk, a corrupt store), which is not
  something this Mac can stage.
- `?v=`: `version.js`(55), `db.js`(44), `pos.js`(97).

### 2.1.25
**Reported: "it stops responding. I tried adding Narcotic list of meds, Drug register, system
hung for more than half an hour, then we are not able to scan or type anything. might be
chromium backbone is issue, i am not sure."** It was not Chromium. ⚠ No `main.js`/`preload.js`
change, but **rebuild** so `resources/app/` keeps up.

- **ROOT CAUSE — the app rewrote and re-encrypted its ENTIRE database once per inserted row.**
  `_persist()` ran on every `run()`: `_db.export()` (a synchronous copy of the whole SQLite
  file, on the UI thread) then an AES-GCM encrypt and an IndexedDB write of that whole blob,
  **fired off unawaited**. The register's *Add the ticked drugs* is a plain loop over
  `DB.saveNarcoticDrug()`, so ticking a narcotic list did that per drug — and because the
  writes were never awaited, every copy piled up behind the last instead of replacing it.
  Reproduced off this tree against a realistic 13.4 MB database (25k catalogue products, 40k
  imported ledger rows, 60k audit rows): **70 drugs → 0.9 GB queued and ~1.8 GB of buffers
  held; 500 drugs → 6.5 GB, and node was killed by the OS (exit 137).** In the renderer that
  is a GC-thrashing main thread with an IndexedDB queue behind it — half an hour of nothing,
  and then no scan and no keypress, exactly as described. **Nothing was wrong with the
  narcotic logic; it was the one screen that happened to write hundreds of rows in a loop.**
- **FIX — one coalescing saver (`js/db.js`).** A write now only marks the database dirty. A
  single saver runs 250 ms after the burst stops, exports **once**, and **the next save cannot
  begin until the last has finished** — which meant making `_saveToIDB` wait for the
  IndexedDB transaction's `oncomplete` instead of returning as soon as `put()` was queued.
  That unawaited `put()` was what allowed the overlap. 500 inserts now cost **one** save:
  **6.5 GB → 13.4 MB, 15 ms.** This fixes the whole app, not the register — `reports.js` has
  three `DB.run` loops over order lines with the same shape.
- **`DB.flush()`** awaits the data really being on disk, and the window going away
  (`beforeunload` / `pagehide` / `visibilitychange`) asks for a save. Durability is unchanged
  in kind — the old code never awaited its write either, so a kill straight after a sale
  always risked it — but the window is now ~250 ms longer, and `flush()` is there for a
  caller that must be sure. **Nothing awaits it yet**; the sale path is the obvious candidate
  and was deliberately left alone rather than reworked in a bug fix.
- **A failing write backs off instead of spinning.** My first version retried straight from a
  waiting `flush()`, which on a broken IndexedDB (quota, corrupt store) would have been a
  tight loop — a wedged renderer, i.e. the very fault being fixed. Caught by writing the
  test, not by running it. It now wakes the waiters, keeps the data dirty and retries after
  `SAVE_RETRY_MS`.
- **`DB.saveNarcoticDrugs(list)` — bulk register add**, one transaction and one save, the same
  pattern `addNarcoticEntries` has had since 2.1.3. It **reports what it could not add**
  (`{ added, failed }`) rather than a bare count that swallows a refused row, and the
  normalisation is shared with the single save through `_narcDrugRow` so the two cannot
  drift. The single-drug modal still uses `saveNarcoticDrug`, which is right.
- **The register page also crawled, for a second reason: `Narcotics.balances()` ran a query
  PER DRUG.** `narcCounts({ndId})` for the newest count and `narcBalanceAsOf` for an as-of
  figure — each with correlated sub-queries over the whole ledger, with no index on
  `count_id`, on a table rebuilt at every tab change. With the owner's 70 registered drugs
  and a ledger full of imported WinRx fills that is ~140 full ledger scans to draw one page.
  Batched into **`narcLatestCounts()`** and **`narcBalancesAsOf()`** — one query each, and
  `narcotic_ledger` gained `idx_narc_led_countid` and `idx_narc_led_type`. The figures are
  identical: all 182 of `narcotics.test.js`'s assertions pass unchanged against the batched
  form, which is the proof. **No balance arithmetic moved** — `balances()` is still the only
  place it lives (gotcha 19).
- **The suggestion table is capped at 150 rows.** The McKesson catalogue can offer hundreds of
  candidates and every row carries a `<select>`; building a thousand drop-downs is slow and
  nobody reads them. It now states the **real** total ("412 candidates not yet in the
  register — showing the first 150… press the button again for the remaining 262"), because a
  silently truncated list is this project's recurring fault (1.4.10, 1.4.13, 1.4.16, 1.4.18).
  Added drugs drop out of the suggestions, so pressing the button again brings the next page
  and there is no paging state to keep. *Tick all* says how many it will tick.
- **Tests — `node tests/db-save.test.js` (73 assertions)**, the real saver lifted out of
  `db.js` by text and run against a fake IndexedDB whose transactions complete **on command**,
  which is how an overlap can be caught at all: 500 writes → one export and one write, no two
  saves concurrent, a write landing mid-save causing exactly one more, `flush()` resolving
  only once everything is down, encryption applied, and the broken-store backoff. Plus the
  real `saveNarcoticDrugs` adding 500 drugs to a real SQLite database in one save and matching
  the single save byte for byte, `balances()` proved to ask a fixed number of queries for 500+
  drugs, both indexes, and the screen's wiring. All **15 suites green**.
- **Two of my own assertions were wrong rather than the code** — again. One searched the raw
  source for `DB.saveNarcoticDrug(`, which appears in the *comment* saying never to loop over
  it (the 2.1.23 trap, so the checks now strip comments first and keep a positive assertion so
  the stripper cannot silently empty them); the other expected `flush()` to resolve while a
  held transaction was still outstanding, when waiting for everything is the contract. Fifth
  time in this project (1.4.16, 1.4.19, 2.1.19, 2.1.23) — **check a new test's expectation
  before the implementation.**
- **One stale comment corrected:** `run()` still said "Capture rowid BEFORE `_persist()` calls
  `export()`". `_persist()` no longer exports at all; the rowid is captured because the saver
  may now export at any time between the write and the caller reading the id.
- **Nothing here has run on Windows.** The measurements are off this tree in node with the real
  sql.js; the renderer's IndexedDB behaviour is reasoned from the API, not observed. **First
  thing on the till:** Settings → Narcotic Inventory → Drug register → a suggestion button →
  *Tick all* → *Add the ticked drugs*. It should finish in about a second and say how many went
  in. Then open the Narcotic Inventory dashboard, which is the page that was slow for a second
  reason.
- **This tree still holds 2.1.23 and 2.1.24 uncommitted** (last tag is `v2.1.22`), so three
  releases are stacked here. Each tag must name its own commit (gotcha 18, and the 1.4.20
  lesson: an untagged release did not happen).
- `?v=`: `version.js`(54), `db.js`(43), `narcotics.js`(3 util / 5 screen).

### 2.1.24
**Asked: "completely remove the WinRx Fax settings, not needed anymore — 'Inbound Fax' is not
needed, standalone application made."** Done, in full. ⚠ `main.js` + `preload.js` changed →
**REBUILD REQUIRED.**

- **Deleted, not hidden.** The whole feature is out of the tree: the Settings page
  (`_renderFax`, ~512 lines), its `SETTINGS_NAV` entry and ten `SETTINGS_SEARCH` entries, the
  `case 'fax'` in `_renderTab`, both Save Folders rows (`#fd-fax-in`, `#fd-fax-winrx`), the
  `SettingsHealth` check and its `SettingsLink` MAP row, `PharmacyDashboardAPI.getFaxInbox` /
  `pushFax` / `_recordFaxPush` and their exports, the `fax_pushes` table with `addFaxPush` /
  `getFaxPushes` / `getFaxPushIndex` / `clearFaxPushes`, three IPC handlers
  (`list-fax-files`, `copy-fax-file`, `fax-schedule`) and their `preload.js` bridges, the
  `FAX-INBOX` / `FAX-PUSH` / `FAX-SCHEDULE` regions of `main.js` including the PowerShell and VBS
  writers and the `fax-sent.log` marker, both routes out of `SQL_ROUTES`, and
  `tests/fax-inbox.test.js` (239 assertions). `main.js` 2888 → 2220 lines, `settings.js`
  6108 → 5573, `db.js` 1756 → 1698.
- **THE ONE THING THAT HAD TO SURVIVE, and the reason this was not a blind delete:
  `_tableColumns` / `_isWritableText` are SHARED.** 2.1.15 lifted them out of the fax writer so
  `/saveDocument` could use the same rule, and they were still sitting inside the `FAX-INBOX`
  region — deleting the region wholesale would have taken the only thing standing between a POS
  document row and `InvalidCastException: 'DBNull' to 'String'` killing a WinRx screen on load
  (gotcha 17, and what 2.1.10 actually did to WinMail). Both were kept, moved out of the dead
  region, and their comments rewritten to name their one remaining caller.
  `tests/winrx-schema.test.js` lifts `_isWritableText` out of `main.js` by text, between two
  anchors — the second anchor was `/* Returns { table, cols, candidates }`, a deleted fax
  function — so the cut anchor moved with it. Those 122 assertions still pass against the real
  rule rather than a copy, which is the whole point of lifting it.
- **`fax_pushes` is no longer CREATEd, and is NOT dropped.** An install that has the table keeps
  it, with its rows: it is the owner's record of which arriving fax went across, nothing queries
  it any more, and a `DROP TABLE` to tidy up would destroy a record to no benefit. New installs
  simply never get it. The five `fax_*` Config keys are left in the encrypted store for the same
  reason — unread, harmless, and cheaper than a migration.
- **A stale deep link lands somewhere sensible.** `render(params)` already falls back to Overview
  when `_settingsPage(tab)` finds nothing, so an old `{ tab: 'fax' }` link opens Settings rather
  than throwing — no alias needed in `SETTINGS_TAB_ALIASES`.
- **What was deliberately KEPT, because it is not this feature.** The pharmacy's own fax NUMBER
  (Business Details `#ph-fax`, `pharmacy_fax` from WinRx's store record, the README contact row);
  the EOD checklist item *"Receipt printer / fax online"*, which is about the physical machine;
  and `docs/data-mapping-reference.md` / `docs/winrx-schema.md`, which record what WinRx's tables
  actually hold — the ERX finding in particular is there so nobody rebuilds a writer for it.
- **Documentation taken down in the same release, not nineteen later.** README **§13 "Inbound
  Faxes → WinRx"** — written only last release, in 2.1.22 — is deleted and §§14–20 renumber to
  13–19; TOC, anchors and every in-prose "see section N" checked (they point at 6, 11, 13 and
  the two Reports rows at 9 and 11, and only the Google one at 14 moved). Both Save Folders rows
  and both cheat-sheet rows are gone, and the §1 integrations line no longer claims the POS
  copies faxes into WinMail. `docs/website-pharmacy-pos-page.md` loses its feature card, its
  integration row, its privacy bullet and its limitation, and the "nothing is written back" note
  now names one writer instead of two.
- **Gotcha 17 rewritten.** It was mostly a fax document; it is now about writing into any WinRx
  table, keeps the never-write-NULL rule, the ERX finding, the admin-login correction and the
  `/save-pdf-file` warning, and says plainly that the fax feature was deleted here and should not
  be rebuilt from the notes that are left.
- **Verified:** `node --check` on all five edited JS files, and the whole suite — 14 suites,
  all green (fax-inbox's 239 went with the feature). Nothing here has run on Windows; the risk
  is a dangling reference, and a grep for all eleven removed symbols across `js/`, `index.html`
  and `electron-app/` comes back empty.
- `?v=`: `version.js`(53), `db.js`(42), `pharmacy-dashboard.js`(33), `settings-health.js`(11),
  `settings.js`(86).

### 2.1.23
**Asked, after tracing what happened to Pointy: "can we add an option in POS?" and "how would it
communicate with google merchant center?"** No `main.js`/`preload.js` change, but rebuild so
`resources/app/` keeps up.

- **Pointy is not gone, it was absorbed.** Google bought it in 2020; its help pages now say *"This
  service was called Pointy before, and it's now fully integrated into Google. The Pointy app is now
  the Local Inventory app."* The Pointy box is the *product reader*. We cannot build "a Local
  Inventory app" — that is Google's, shipped to listed partners (Shopify, Epicor, Locally,
  TakuLabs, dbaPlatform…). What this release builds is the **data provider** half.
- **The route decision is the whole design, and gotcha 20 records it.** The ordinary Merchant Center
  product feed needs an image for every product and is therefore closed to a wholesaler catalogue
  that has none. The **Point of sale sources** route needs no image, title or description — Google
  matches on GTIN — and its seven required fields are all things the POS already holds. One open
  question remains and it is not a coding one: **Google documents that route for POS vendors acting
  for retailers and never says a single shop may submit its own data.** The page says so plainly,
  rather than implying it works.
- **New `js/utils/google-feed.js` — THE one place a feed row is built** (the gotcha 12 / 19 habit).
  It reuses `DB.effectivePrice`, so the price Google is told can never drift from the price the till
  charges; the test asserts that function is called exactly once in the file and that
  `regular_unit_price` appears nowhere in the code.
- **Opt-in per category, empty by default.** Settings → Products & Checkout → **Google Local
  Listings** (Admin, desktop) ticks categories from `DB.getCategoryCounts()`. An opt-out list would
  have published a new McKesson category the day it landed in the catalogue — with Google's
  healthcare rules written around accredited *online* pharmacies, that is not a default anyone
  should inherit. BTC, narcotic, controlled and discontinued rows are refused **on top of** the
  opt-in, through `WebcatParser.isNarcotic` rather than a second copy of the letter test (gotcha 13).
- **Nothing unknown is published as a fact.** A product reaches the file only with a barcode, a
  price and a stock figure; anything missing one is skipped **and counted by reason**, printed on
  the page ("3 no barcode · 11 stock not tracked"). `qty_on_hand` of `null` is *unknown*, which is
  deliberately not `out_of_stock` — Google requires availability to match the shelf, and a wrong
  "in stock" sends a customer across town.
- **The timestamp is local with a UTC offset, built from local parts.** `toISOString()` would stamp
  an evening run with tomorrow's date — exactly the bug that filed every post-5 PM closing sign-off
  under the next day until 1.4.7. A test pins the format, the local date, and the absence of `Z`.
- **Wired the house way** (gotcha 11): `SETTINGS_NAV` + five `SETTINGS_SEARCH` entries + the
  `_renderTab` switch; the folder is a **Save Folders** row (`#fd-google`), not an input on the
  feature page, with the page showing it read-only and linking across; `SettingsHealth` reports a
  half-configured feed but says **nothing at all** until the pharmacy starts setting it up, the same
  rule as the fax check; `'Settings → Google Local Listings'` added to `SettingsLink`'s `MAP`.
  `Config.setMany` for the five keys, not five racing writes (gotcha 4).
- **Daily rebuild** rides on `scheduler.js`'s existing 60 s check with a `google_last_feed` guard,
  the same shape as the nightly backup. A failed run is deliberately **not** marked done, so it
  retries tomorrow instead of silently skipping a day.
- **The POS writes the files; it does not upload them.** `pos_inventory.txt` and `pos_store.txt`,
  stable names so an upload always replaces the last. Delivery is SFTP or Google Cloud Storage from
  Merchant Center's own tab — a Node dependency plus an IPC in `main.js`, so it is deliberately not
  in this release. The page says this on screen rather than leaving the owner to discover it.
- **Tests — `node tests/google-feed.test.js` (105 assertions)**, the real `DB.effectivePrice` and the
  real `WebcatParser.isNarcotic` lifted out and injected, so the feed is proved to use *those* rules
  and not copies. Covers every required column, the price order and that cost is never one, the four
  exclusions, all the availability thresholds including unknown, the barcode fallbacks and the
  all-zero UPC, id collision across the two tables, the timestamp, the opt-in refusals, paging past
  250 rows, tab and newline injection into a TSV, and the wiring in all five files. All 15 suites
  green.
- **Two of my own assertions were wrong, not the code** — they searched the raw source for
  `toISOString` and `regular_unit_price`, which appear in the *comments* saying never to use them.
  Fourth time in this project that a new test's expectation needed checking before the
  implementation (1.4.16, 1.4.19, 2.1.19). The checks now strip comments first, and a positive
  assertion on the same stripped text stops the stripper itself silently emptying them.
- **README §14 written in the same release**, not nineteen later: what it publishes, what it never
  publishes, both prerequisites, how the file reaches Google, the unconfirmed-provider caution, and
  a six-row fault table. §§14–19 renumbered to 15–20 — the four in-prose "see section N" references
  point at 6, 9, 11 and 13, so none of them moved. Save Folders and the cheat-sheet gained rows.
- **Nothing here has run on Windows, and no file has ever been accepted by Google.** The feed's
  shape comes from Google's published specs, not from an upload that worked. **First things on the
  till:** tick one small category, press *Build the feed now*, open `pos_inventory.txt` in Notepad
  and check a row against the spec; then ask Merchant Center support whether a single shop may use
  Point of sale sources for itself before relying on any of it.
- `?v=`: `version.js`(52), `settings-health.js`(10), `settings.js`(85), `scheduler.js`(4);
  new `google-feed.js`(1).

### 2.1.22
**Asked, after a walk-through of how the inbound fax flow is built: write the README section it
never had, and drop the two dead columns from *Pushed into WinRx*.**
No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps up.

- **README §13 "Inbound Faxes → WinRx" written.** The feature shipped in **2.1.2** and the user
  guide has said nothing about it for nineteen releases — 2.1.12 noted the gap and it stayed open.
  The only hit for "fax" in the whole guide was the pharmacy's own fax number field, so the one
  thing a new install has to know (set two folders, press Refresh in WinMail, assign the patient
  there) existed only in this file and in the code. New section sits after §12 (McKesson) and
  §§13–18 renumber to 14–19 — TOC, anchors and the four in-prose "see section N" references all
  checked; those four point at §6, §9 and §11, so none of them moved.
  Covers: the file-only handover and why WinMail writes the row (2.1.13); both folders and that a
  blank WinRx folder means nothing is pushed; the waiting list and its ✓ / ✓ by the schedule
  marks; the Windows schedule's three buttons, the silent run and the run log; **the mapped-drive
  trap**, because a task copying nothing is the likeliest fault on this install (both folders are
  on `Z:`); the merged history and what Clear really clears; why no patient is asked for, ERX
  included; and a six-row "if something's wrong" table ending in the printed `schtasks` fallback.
- **Two tables in the guide were also stale, and are now true.** §4f Save Folders claims to list
  every folder the POS uses and was missing both fax folders — the incoming one marked **read
  only**, as the code has it. The §18 cheat-sheet gains the same two rows, and §1's WinRx line now
  mentions faxes.
- **The history table loses Patient and Inbox.** Both were constants: nothing has collected a PHN
  since **2.1.13** removed the box (the patient is assigned in WinMail, where the fax is), so
  Patient read *not assigned* on every row, and with one destination Inbox read *WinRx fax inbox*
  on every row. 2.1.14's entry says those two columns were dropped; they were not — only the
  waiting list's were. The remaining four are When · Fax that arrived · Filed in WinRx as · By.
  `fax_pushes` keeps its `phn` / `patient_label` / `winrx_table` columns — a record already
  written is not rewritten to match a screen — but `scheduledPushes` no longer invents a
  `winrx_table` for a column that is gone.
- **Tests — `tests/fax-inbox.test.js` 239** (was 235). The column check is now made against a
  slice of `renderHistory` rather than the whole 5k-line file, where "Patient" and "Inbox" appear
  for unrelated reasons; the positive assertion (the three remaining headers, in order) is what
  stops an empty slice passing the negative one — the 2.1.20 failure mode. Three new assertions
  pin the guide itself, and all three were **run against the pre-edit README and fail on it**, so
  they test what they claim rather than passing for free.
- **Written beside another session's release.** 2.1.21 was being committed in this checkout while
  this was written (gotcha 18). Nothing was staged with `-A`, every edit was an exact-anchor
  replacement that refuses to apply unless it matches exactly once, and 2.1.21's own changes to
  `README.md`, `index.html` and `settings.js` were verified intact afterwards.
- **Nothing here has been seen on Windows** — it is one table column change and documentation.
  The guide's claims were read off the code, not off a run.
- `?v=`: `version.js`(51), `settings.js`(84).

### 2.1.21
**Asked: rename "WinRx Patient Documents" to **"PDF Receipt"**, and "we can delete this path" —
the WinRx Document Inbox, whose help said a barcoded PDF is dropped there and WinRx attaches it.**
No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps up.

- **The deleted route was the second way to file one document, and the reason a pickup could lie.**
  `doc_folder_path` took an A5 PDF dropped into a folder WinRx was said to watch; 2.1.1 had already
  found that a pickup printed **"✓ Saved (folder)"** while nothing reached the patient's record,
  and nothing has ever been seen arriving in WinRx from that drop. **One route now:** the receipt
  PDF is written into the PDF Receipt folder and attached by filename, and the sign-off says
  *"✓ Attached to the patient in WinRx"* or it fails with the reason. The *"Saved to folder — NOT
  attached"* half-success is gone with the route that produced it.
- **Deleted, not hidden:** the Save Folders row, its `SETTINGS_SEARCH` entry, its `SettingsHealth`
  check and write-probe entry, the folder-drop block in the sign-off, and
  `PharmacyDashboardAPI.savePdfToFolder` with its export. A test fails if a quoted
  `'doc_folder_path'` reappears anywhere.
- **`winrx_pdf_folder` is now "PDF Receipt"** and takes over the health check (*"PDF Receipt folder
  is not set — receipts are not attached to the patient in WinRx"*) and the write probe, so a
  folder that exists but cannot be written to is reported rather than failing silently at the
  counter. The sign-off's failure link follows it to `#fd-doc-pdf`; it still pointed at
  `#sql-pdf-folder`, the id 2.1.18 removed — a dead link that flashes nothing (2.1.9).
- **`generateFolderDocBase64` / `buildFolderDocHTML` are now uncalled and were KEPT, with a comment
  saying so.** They build the only document this POS can produce with a scannable **RCPT barcode**
  — the thermal receipt has none (1.4.24) — so deleting them would lose a capability, not just
  code. Uncommented dead code is the `_saveTransaction` trap, so the comment names the reason and
  says to delete both if the barcode is never wanted.
- **Two more tests had gone vacuous.** Both document-filing sections sliced `pos.js` on
  `'let folderOk'` and `'const anyOk = folderOk || sqlOk;'`; with those lines deleted `indexOf`
  returned **-1** and the slices silently became most of the file, so the assertions passed against
  the wrong text. Both now assert their slice was found before testing it. That is the fourth
  time — treat `indexOf` in a test as a thing that must be checked, not trusted.
- **Tests — `tests/winrx-schema.test.js` 122** (was 114): one route in the sign-off, no second
  drop, success meaning the record was updated, a failure offering retry and linking to the live
  id, the setting gone from all four files, the row renamed, the write probe added, and the A5
  builder documented as uncalled and really uncalled. All 14 suites green.
- **README** updated in three places (the integrations table, the folders table, the troubleshooting
  table).
- `?v=`: `version.js`(50), `settings-health.js`(9), `print.js`(38), `pharmacy-dashboard.js`(32),
  `pos.js`(96), `settings.js`(83).

### 2.1.20
**Asked (with a screenshot showing *✓ by the schedule* above *Nothing has been pushed into WinRx
from this POS yet*): "if it has been pushed, why did not go into 'Pushed into WinRx' section?"**
No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps up.

- **Because the Windows task runs OUTSIDE the app.** *Pushed into WinRx* reads `fax_pushes`, a
  table in the POS's own database, written by the renderer when somebody presses *Send to WinRx*.
  PowerShell cannot write to it, so a fax the schedule copied was recorded only in the shared
  marker and the run log — the waiting list knew (it reads the marker) and the history did not.
  Working as built, and the build was wrong: the section stated it was *the only record of which
  arriving fax went across*, and that stopped being true the moment 2.1.14 added a second sender.
  Two sources of truth disagreeing on one screen is the fault AR was rebuilt for in 1.4.9.
- **FIX — the history shows both.** `scheduledPushes()` reads the run log through the existing
  read-only `log` action and turns each `copied <arrived> -> <stored>` line into a row, stamped
  with the time the script wrote it and attributed to **Windows schedule** so it is obvious nobody
  pressed a button. The two sources are merged and sorted newest-first. Only `copied` lines are
  taken — a `STOP` or `FAILED` line is not a push. A log that cannot be read leaves the POS's own
  history intact rather than emptying the table.
- **Wording corrected where it over-claimed**: the section now says *everything that has gone
  across from this PC — sent by hand here, or copied by the schedule*, and **Clear this log** says
  it empties the POS's own entries only, the schedule's runs staying in its run log (it would
  otherwise look like a clear that silently does nothing to half the list).
- **A test that had quietly stopped testing anything.** `renderHistory` became `async`, and the
  guard `indexOf('const renderHistory = () =>') < lastIndexOf('renderHistory();')` then compared
  **-1** against a real index and passed for the wrong reason. It now asserts the declaration
  exists before comparing. Third time in this project that a passing test needed its expectation
  checked (1.4.16, 1.4.19).
- **Tests — `tests/fax-inbox.test.js` 235** (was 227): the schedule's copies reach the history,
  read from the run log, only copy lines taken, labelled as the schedule, both sources sorted
  together, a failed log read keeping the POS's own rows, and both corrected sentences. All 14
  suites green.
- **Still not seen on Windows.** The parse was run against real log lines by hand; the merged
  table has not been rendered on the till.
- `?v=`: `version.js`(49), `settings.js`(82).

### 2.1.19
**Sent the saved PDF itself: "there is a bug on the saved, not proper sizing."**
⚠ `main.js` changed → **REBUILD REQUIRED.**

- **The attached receipt was a page 80,000 INCHES wide.** Read straight off the file the owner
  sent (`POS2350_RCPT…pdf`): `/MediaBox [0 0 5760000 144000000]`. 5,760,000 pt ÷ 72 = 80,000 in,
  and 80000 is exactly the microns in the old `pageSize: { width: 80000, height: 2000000 }`.
  **`printToPDF`'s custom page size moved from microns to INCHES in Electron 21** (this app is on
  29), so the numbers were taken at face value. The content renders in the top-left corner of a
  page two million inches tall, which is why it looked blank and mis-sized.
- **`webContents.print()` is STILL microns, and that is why only the saved file was wrong.** The
  silent thermal print has been correct all along. The two calls now deliberately differ, with the
  reason in a comment and a test that fails if someone "makes them consistent" — this is exactly
  the kind of tidy-up that would reintroduce the bug.
- **FIX — 80 mm as `80 / 25.4` inches, and the height measured from the content**, the way
  `print-receipt-html` has always done it: `document.documentElement.scrollHeight` + 8 px (so
  rounding cannot spill a second page) ÷ 96, clamped to 2–200 in, falling back to 8 in if the
  measurement throws. A fixed 2 m roll would have attached a mostly blank page to a patient's
  record.
- **`marginsType: 1` was removed in the same Electron change** and is gone from both `printToPDF`
  calls, replaced by `margins: { top: 0, bottom: 0, left: 0, right: 0 }`. The A5 path was
  otherwise fine — it uses `preferCSSPageSize: true` and never passed a custom size, which is why
  the folder-drop document always looked right.
- **This affected every PDF built from the thermal receipt** — the one attached to the patient and
  the one emailed — not just the filed copy.
- **Tests — `tests/winrx-schema.test.js` 114** (was 105): the width is given in inches, no micron
  number is passed as a page size, the height follows the rendered content and is clamped, a
  failed measurement still produces a PDF, the margins option is the one this Electron has,
  `marginsType` appears nowhere in `main.js`, and `webContents.print` keeps its microns. All 14
  suites green.
- **Not run on Windows.** Checked by reading the broken file's `/MediaBox` and the Electron API
  change, not by producing a new PDF. **After installing, do one pickup and open the attached
  document** — it should be a normal 80 mm receipt a page or so long. If it is still wrong, the
  `/MediaBox` of the new file is the first thing to read.
- `?v=`: `version.js`(48). No renderer file changed — this is entirely in `main.js`.

### 2.1.18
**Asked (with a screenshot of Patient Documents): "this should be in 'Save Folders' section with
option to save the path."** No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps
up.

- **The screenshot showed a bug before it showed the request.** The box read **`D:WinRXpdf`** — no
  backslashes — because that is the **placeholder**, written as `placeholder="D:\WinRX\pdf"`
  **inside a JavaScript template literal**, where `\W` and `\p` are not escape sequences and the
  backslashes are simply dropped. Two consequences: the page suggested a path shape that cannot
  work, and — because what showed was the placeholder — **`winrx_pdf_folder` was never set on this
  install, so no pickup receipt has ever been attached to a patient.** That is the concrete answer
  to the question asked two releases ago. A test now fails on any single-backslash path left in a
  template literal.
- **The folder moved to Folders & Backup → Save Folders** as `#fd-doc-pdf`, beside the four that
  are already there — the 1.4.8 rule that a setting lives in one place, and the same move the two
  fax folders made in 2.1.9. It is **write-checked** (unlike the incoming-fax folder, the POS
  really does write PDFs there) and its row says plainly that nothing is attached while it is
  blank. Permissions are unchanged: the WinRx Connection page was never Admin-only, so the row is
  not either.
- **The WinRx Connection page keeps a read-only summary and a link**, the pattern Backup & Restore
  and the Fax page already use: the current path in a `<code>`, *not set — nothing is attached* in
  red when it is blank, and *Change in Save Folders →*. **Check document filing** and the document
  table box stay where they are, and the Save Folders row links back to that button.
- **Loose ends chased, because a dead deep link flashes nothing (2.1.9).** The `SETTINGS_SEARCH`
  entry now points at `tab: 'folders', sel: '#fd-doc-pdf'`; `saveDocument`'s *no-folder* message
  names **Settings → Folders & Backup → Save Folders**, a phrase already in `SettingsLink`'s `MAP`
  so it becomes a link; and the old `pdfDirEl` handler is deleted rather than left orphaned.
- **Tests — `tests/winrx-schema.test.js` 105** (was 100): the folder is a Save Folders row, the
  WinRx page owns no input for it and no handler, it still shows the path and links to where it is
  changed, search points at the new id, the row is write-checked, a blank folder is called out, the
  error names the new place, and no single-backslash path survives in a template literal. All 14
  suites green.
- **First thing on the till: set it.** Folders & Backup → Save Folders → **WinRx Patient
  Documents** → `D:\WinRX\pdf` (the folder named in WinRx's own "File Not Found" message), then
  WinRx Connection → **Check document filing**, then one pickup.
- `?v=`: `version.js`(47), `pharmacy-dashboard.js`(31), `settings.js`(81).

### 2.1.17
**Reported: "scheduler is popping up but not pushing faxes", then "i think pushing worked, but do
check if any bugs, it was slow", and "no need to tell trivia".** ⚠ `main.js` changed →
**REBUILD REQUIRED.**

- **The real fault was that a run could not be seen.** The script `exit 1`'d on an unreachable
  folder and said nothing, so a task that ran and copied nothing looked exactly like a task that
  never ran. Every run now writes a line to **`fax-schedule.log`** in userData — what it copied,
  what it skipped as already sent, what failed and why, or which folder it could not reach — and
  the page shows the last 40 lines under **What the last runs did**, refreshed on load and after
  *Send waiting faxes now* (new `log` action on the IPC; it reads only, and works off Windows too).
  This is the 1.4.12 lesson applied up front: the log goes in before the guessing.
- **Mapped drives are the likeliest reason a run copies nothing.** Both folders here are on
  **`Z:`**, and **a scheduled task does not inherit Explorer's drive mappings** — `Z:\…` can be
  missing for the task while working perfectly for the person at the PC. The script now translates
  an unreachable drive letter back to the share it points at (`HKCU:\Network\<letter>` →
  `RemotePath`) and says in the log which path it used. If that fails it stops with a named reason
  instead of silently.
- **A failed copy no longer ends the run.** `Copy-Item` is `-ErrorAction Stop` inside a try/catch,
  so one locked or half-written fax is logged and the rest still go.
- **"it was slow."** Most of it is unavoidable — PowerShell starts cold every run, and the first
  run copies the whole backlog over SMB. One real waste was mine: the log trimmer ran
  `Test-Path` + `Get-Item` **per line**, and a backlog writes a line per fax. It now trims once at
  the start of the run. Nothing else in the loop touches the network more than once per file.
- **"no need to tell trivia" — the Advanced section is cut back.** The paragraph retelling what
  2.1.13 fixed and when ERX was checked is gone (it was duplicating the page header anyway), and
  the escape hatch's help drops from eleven lines to four: leave it off here, it lists the fax
  twice with the POS's entry blank, turn it on only where a copied fax never appears in WinMail at
  all. The operational facts stayed; the dates and version numbers went.
- **Tests — `tests/fax-inbox.test.js` 227** (was 226): an unreachable folder is reported by name
  rather than skipped, both STOP paths exit, the drive letter is resolved through
  `HKCU:\Network`, a failed copy is caught and the loop continues, the run log is written and read
  back through the IPC, and the trimmed page still carries every fact a user acts on. All 14
  suites green.
- **First thing to do on the till:** press *Send waiting faxes now*, then read **What the last runs
  did**. It will say either what it copied or exactly which folder it could not reach — and if it
  names a `\\server\share` path, the mapped-drive trap is what was wrong.
- `?v=`: `version.js`(46), `settings.js`(80).

### 2.1.16
**Reported from the floor: "when schedule is working, powershell pops up on the screen."**
⚠ `main.js` changed → **REBUILD REQUIRED.**

- **Exactly right, and my fault.** 2.1.14 pointed the task at
  `powershell -NoProfile -ExecutionPolicy Bypass -File …`. Task Scheduler runs a console program
  **in the logged-on session**, so every five minutes a black window appeared on the till. The
  usual first thought, `-WindowStyle Hidden`, does **not** fix it: PowerShell applies that after
  the console host has already been created, so the window still flashes — on a counter that is no
  better.
- **FIX — the task launches `wscript.exe`, which has no console of its own**, and a two-line VBS
  launcher starts PowerShell with window style **0**. Nothing is ever drawn. The `.ps1` is
  unchanged and still does the work; the `.vbs` is written beside it in userData whenever the
  schedule is switched on, and the script path is quoted inside it with `Chr(34)` rather than
  pasted bare.
  *shortcut, and it is in the code:* a locked-down PC could block `wscript` — then the task fails
  and **Send waiting faxes now** says so. A compiled launcher only if that actually happens.
- **An install that already has the old task keeps the window until it is re-created**, so the
  status line checks for it: `status` reports `windowless` from what `schtasks /Query` prints, and
  the page says *"On, but it still shows a PowerShell window every N minutes. Press **Turn on**
  once to replace it with the silent version."* in amber. Pressing it overwrites the task (`/F`).
  Without that line the owner would install the fix and watch the window keep appearing.
- **Tests — `tests/fax-inbox.test.js` 226** (was 221): the task launches wscript and never
  PowerShell directly, the launcher starts it with window style 0, the `.vbs` is written alongside
  the `.ps1`, the path is quoted inside the VBS, and an old task is detected and called out on the
  page. All 14 suites green.
- **Still only checked by rendering what gets written** — the VBS and the `schtasks` line were
  printed and read, but nothing here can run either. If a window still appears, the task was not
  re-created; check it with `schtasks /Query /TN "PharmacyPOS Fax to WinRx" /FO LIST /V` and look
  at **Task To Run**.
- `?v=`: `version.js`(45), `settings.js`(79).

### 2.1.15
**Asked: "can you check if pdf receipt is being pushed to patient documents? directly by our app?"
— it is, and tracing it found the hole 2.1.11 left behind.** ⚠ `main.js` changed →
**REBUILD REQUIRED.**

- **The answer to the question, for the record.** Yes, directly: any sale with a patient PHN opens
  the RPh sign-off; pressing **Confirm** renders the thermal receipt exactly as it prints (real drug
  names) to PDF, writes it into `winrx_pdf_folder`, then inserts a row in WinRx's `DOCUMENTS`
  naming it. Five things switch it off, all of them quiet: no PHN on the sale, **Skip** on the
  sign-off, `winrx_pdf_folder` blank (no default — blank is off), not the desktop app, WinRx SQL
  not connected. Since 2.1.1 the button says which happened, and
  **Settings → WinRx Connection → Check document filing** answers it without writing anything.
- **THE BUG THAT WAS SITTING THERE: `/saveDocument` wrote a partial row.** It filled the patient,
  filename, type, date, note and user columns and **left every other text column in `DOCUMENTS`
  NULL** — the exact shape that took WinMail's Fax Inbox tab down in 2.1.10, because WinRx's
  VB/WinForms screens read columns with `Conversions.ToString()` and throw
  `InvalidCastException: 'DBNull' to 'String'` on the first null, killing the screen before it
  paints. `/pushFax` was fixed in 2.1.11 and gotcha 17 has said ever since that `/saveDocument`
  does the same thing and **has not been audited**. It had not. The only reason the document screen
  still works here is that it happens not to read one of the columns we leave null — luck, not
  safety, and a WinRx upgrade could spend it.
- **FIX — the same blanket fill, through the SAME rule.** After the mapped values and before the
  INSERT, every writable text column the table has gets `''`. Identity and computed columns are
  skipped (writing either fails the whole insert) and numeric and date columns are left alone, on
  2.1.11's reasoning that a 0 or an epoch in a column whose meaning we do not know is a worse lie
  than a blank. Each blank is its own parameter; nothing is pasted into the SQL. The response now
  reports how many it filled.
- **One rule, not two copies** (the gotcha 12 habit). `_faxTableColumns` / `_faxIsWritableText` are
  renamed **`_tableColumns` / `_isWritableText`**, because they are no longer fax-only — both WinRx
  writers now share them. A second copy of that type list inside `/saveDocument` is how the two
  would drift apart, so a test fails if one appears.
- **Tests — `tests/winrx-schema.test.js` 100** (was 86): the fill runs after the mapped values and
  before the insert, skips a column already given a value, gives each blank its own parameter,
  pastes nothing into the SQL, reports its count, keeps no second copy of the type list, and
  carries its reason in the code; plus the shared rule lifted out of `main.js` and run against a
  `DOCUMENTS` fixture — the six text columns filled, the identity key, a computed column, the
  datetime and the int all left alone. `fax-inbox` 221 still green after the rename; all 14 suites
  pass.
- **Still not exercised on Windows.** Nothing about the document path has been, since 1.4.23. After
  installing: one Rx pickup, then open the new row in WinRx **and** open WinRx's document screen
  for that patient — the screen painting is the half this release is about.
- `?v=`: `version.js`(44). No renderer file changed — this is entirely in `main.js`.

### 2.1.14
**Asked: "lets make it cleaner and add option to run a command that would create a schedule inside
windows to refresh and push faxes every 5 minutes", then "we should be able to control scheduler
from inside the app".** ⚠ `main.js` + `preload.js` changed → **REBUILD REQUIRED.**

- **Faxes can now go across on their own, and 2.1.13 is what made that possible.** While a fax
  needed a patient the POS could not send one unattended — somebody had to say whose it was. 2.1.13
  established that it needs no patient at all (the file is handed over and WinMail lists it), so
  "copy anything new across" is now a complete description of the job.
- **Windows Task Scheduler does the repeating; the POS only drives it.** New **`fax-schedule` IPC**
  with `status` / `create` / `run` / `remove`, so **Turn on · Send waiting faxes now · Turn off** and
  the interval box on Settings → WinRx Inbound Fax are the whole interface — the owner never opens
  Task Scheduler. The page also prints the exact `schtasks` line under *The command this runs*, for
  an install where the button is blocked by policy.
- **The task runs a PowerShell script the POS writes** into userData (`fax-to-winrx.ps1`). **The
  folders are baked INTO the script, not passed as task arguments** — `schtasks /TR` quoting nests
  three deep and is the classic way this silently creates a task that does nothing — so the script
  is rewritten each time the schedule is switched on. It copies, and does nothing else: no
  `Move-Item`, no `Remove-Item`, no SQL. Deliberately **not** in `SQL_ROUTES`, same reasoning as
  `copy-fax-file` (gotcha 17). Kept ASCII, because PowerShell 5.1 reads a BOM-less file as ANSI.
- **ONE "already copied" list, shared by both senders — this is the part that could have gone
  wrong.** Two independent pushers are two chances to copy the same fax, and in WinMail a second
  copy is a second fax: exactly the duplicate 2.1.13 was spent removing. So `copy-fax-file` and the
  scheduled script both read and write **`fax-sent.log`** in userData, keyed on **name + size** —
  not on a timestamp, which is the field that would disagree between Node and PowerShell. The
  waiting list now marks *✓ by the schedule* as well as the POS's own ✓, and a deliberate resend
  still works: the confirm names which of the two sent it and passes `force` through `pushFax`.
  `fax_pushes` is unchanged and still owns the history — the marker is only for de-duplication.
- **The page, tidied.** Three stacked blue boxes of release history became a three-line summary;
  the fax-table box, the write-the-row escape hatch, the "why it used to appear twice" note and the
  read-only inspector are folded into one **Advanced & diagnostics** section. Two stale things went
  with it: the waiting-list box still told staff to *"enter the PHN… filed against that patient in
  the e-prescribing inbox"*, which 2.1.13 deleted, and **"Nothing is sent automatically"**, which
  this release makes false. The history table drops its Patient and Inbox columns — with no patient
  asked for they read "not assigned" and "WinRx fax inbox" on every row.
- **A deep link into a collapsed `<details>` would have flashed where nobody can see it** — the
  2.1.9 dead-link trap in a new shape, and five `SETTINGS_SEARCH` targets now live inside one.
  `_highlight` opens every `<details>` ancestor before flashing, which fixes it for any page.
- **Tests — `tests/fax-inbox.test.js` 221** (was 193): one shared marker in userData, read before a
  copy and written only after one succeeds, the same key shape in JavaScript and PowerShell, the
  list reporting it, a forced resend still possible; the script only ever copying, refusing a
  missing folder, taking only fax-shaped files, out of `SQL_ROUTES`; all four actions present and
  exposed, the interval clamped in `main.js` rather than trusted from the page, a non-Windows
  machine told why, switching it on or off audited, a failed `schtasks` reporting its own error;
  and for the tidy-up, the details-aware deep link and the absence of both stale paragraphs. All 14
  suites green.
- **Not run on Windows, and this is the half that needs it.** `schtasks` and the script have never
  executed here. **First thing after installing:** Settings → WinRx Inbound Fax → **Turn on**, then
  **Send waiting faxes now**, then Refresh in WinMail — one entry per fax, and no fax that was
  already across appearing again. If Turn on is refused, paste the printed command into a Command
  Prompt; if that works too the fault is the app's privileges, not the command.
- `?v=`: `version.js`(43), `pharmacy-dashboard.js`(30), `settings.js`(78).

### 2.1.13
**Tested on the real system. The fax push was doing two things, and the second one was the bug.**
⚠ `main.js` + `preload.js` changed → **REBUILD REQUIRED.**

- **THE BUG, in the owner's words: *"when we push through our POS, it pushes into winrx AND into
  winrx fax folder. Now as the same file is in the fax folder of winrx, when we refresh within
  winrx, the same file appears twice."*** Both halves of the push were working; together they were
  wrong. The POS inserted a `WINMAIL_RECEIVED` row **and** copied the file into WinRx's fax folder —
  and **WinMail watches that folder and writes its own row on Refresh**. One fax, two entries. The
  screenshots show it: our row at 00:37:39 (`From` = test.pdf, *"Incoming fax — no patient assigned
  yet"*, our own `Message` text), and WinMail's at 00:38:00 (*"New fax received"*, the yellow *New
  faxes received: 1* banner) — and ours displayed **blank** while WinMail's opened the PDF.
  **I misread this twice before getting it right** (first as a filename-shape fault, then as two
  files on disk); it is two ROWS, from two writers.
- **FIX — hand over the file and stop.** New **`copy-fax-file` IPC**: copy into the fax folder, no
  SQL, no row. WinMail does the listing, and it writes a better row than we can. Deliberately NOT in
  `SQL_ROUTES`, so a fax still gets across when WinRx's SQL Server is down (the reasoning that keeps
  `/save-pdf-file` out of it, gotcha 17). **The source file is still copied, never moved** — the
  pharmacy's own fax stays where it arrived. Config **`fax_inbox_write_row`** (default off) restores
  row-writing for an install whose WinMail does not watch its folder. **I proposed deleting that
  hatch and the owner chose to keep it**, so its label carries what we actually saw: on this system
  switching it on is *expected* to list the fax twice with the POS's entry blank, it exists for a
  different install, and turning it on puts the POS back to writing into the WinRx database — which
  is how the Fax Inbox tab was brought down in 2.1.10. The saved-status line warns in red rather
  than just confirming.
  **Clean-up on this install:** our rows are the blank ones —
  `DELETE FROM WINMAIL_RECEIVED WHERE Note = 'Filed by Pharmacy POS';` (also recognisable by
  `FILENAME` starting `POSFAX`). WinMail's own rows for the same faxes are the good ones; leave them.
- **ERX CANNOT HOLD A FAX — answered, and the code for it is deleted.** The owner pressed the new
  *Check e-prescribing inbox* button and sent back the refusal with ERX's real column list, which is
  the inspector and the refusal working as designed. ~80 columns, every one of them a structured
  prescription — `XDRUG` `XDIN` `XSIG` `XDOSE` `XROUTE` `XFREQ` `XQTY` `XREFILLS` `XDRSURNAME`
  `XPHN` `XSTATUS` `XASSIGNEDUSER` — and **no filename, path, image or blob column anywhere**;
  `XFAX` is the sender's fax NUMBER. Saved to `docs/data-mapping-reference.md` §1, read off this
  pharmacy's own database rather than third-party notes, and gotcha 17 records the answer.
  So 2.1.12's *"PHN → ERX"* cannot be done: there is nowhere to put the PDF. **2.1.12 refused rather
  than guessing, which is the one thing that went right** — a guessed row in WinRx's prescription
  queue would have been far worse than a duplicate fax row.
- **"there is no need of PHN then" — so it is gone, and so is the ERX code.** No PHN box, no patient
  lookup, no *Goes to* column, no ERX folder or table setting, no `/getErxInbox`, no `_mapErxCols`.
  A writer that can only ever refuse is a dead end of the 1.4.8 "Worker URL" kind; the finding is
  recorded in the docs and a future check is `/schema-search`, which already exists. `/pushFax` is
  back to one destination and is now the **escape hatch only**. The patient is assigned in WinMail,
  where the fax already is.
- **"we need an option to clear 'Pushed into WinRx' log"** — done. `DB.clearFaxPushes()` empties the
  POS's own `fax_pushes` table and reports how many went; the button confirms first, says nothing is
  removed from WinRx and no fax is un-filed, and warns that the ✓ *already sent* marker goes with it
  — that marker is what stops the same fax going across twice, and a second copy now means a second
  entry in WinMail. Audited as `FAX_LOG_CLEARED`. It touches no WinRx table.
- **Also fixed while in there:** the page still said *"each box saves the moment you click out of
  it"* after 2.1.9 moved the folders to Save Folders (the owner spotted it); the Fax page is renamed
  **WinRx Inbound Fax** (owner's screenshot) in `SETTINGS_NAV`, in `SettingsLink`'s MAP and in every
  "Settings → …" message in `main.js`, `pharmacy-dashboard.js` and `settings.js`, with a test that
  fails if any message still names the old page (gotcha 11); and the inspector's **"Use this"**
  folder button no longer assigns to `winrxEl`, the input 2.1.9 removed — a `ReferenceError`, so the
  button did nothing at all.
- **Tests — `tests/fax-inbox.test.js` 193** (was 134): the push copies and never inserts, never
  reaches the SQL route, still works with WinRx SQL down, the source is only ever copied, the escape
  hatch is a setting and is off by default, a dry run copies nothing, both paths record through one
  helper, the IPC touches no database and never moves or deletes and is not behind the SQL
  middleware; ERX's absence is pinned in all four files plus `SQL_ROUTES`, with its real column list
  kept in the docs; and the clear-log guards. Older assertions were rewritten, not deleted — the
  "listing never changes the folder" slice had swallowed the new copy handler, and the recording
  guard moved into the helper.
- **Still not verified on Windows:** the copy-only push itself. **First thing after installing:**
  send one fax, then press Refresh in WinMail — there should be exactly **one** entry, and it should
  open.
- `?v=`: `version.js`(42), `db.js`(41), `pharmacy-dashboard.js`(29), `settings.js`(77).

### 2.1.12
**Four things the owner asked for, in one release.** ⚠ `main.js` changed → **REBUILD REQUIRED.**

- **BUG — entering the narcotic PIN opened nothing.** Reported: *"when i enter PIN, it doesn't open
  the page, i had to go back on main screen and back in settings to access narcotics page."*
  **My bug.** The unlock handler called `this.render({ tab, field: sel })`, but `render()` **builds a
  whole new screen element and returns it for the router to insert** — and nothing inserted it. So
  the unlocked page was rendered into an orphan while the lock screen stayed on display, **and
  `this._el` then pointed at that orphan**, so the sidebar went dead with it: leaving Settings and
  coming back really was the only way in. Now `this._openTab(tab, sel)`, which re-renders into the
  live page with the gate passing the second time. The previous `NarcoticsScreen` instance is
  detached before a re-render instead of being leaked.
- **The 💊 Narcotics button is gone from the till** (*"remove from main page"*). Settings → Narcotic
  Inventory, behind the PIN, is now the only way in — a second door on the POS top bar was a second
  place that had to stay gated. The `narcotics` route still exists and still redirects into Settings,
  so old deep links and the six SettingsHealth **Fix →** links still land.
- **"can i reset it in next update?" — yes.** The screenshot showed **70 drugs registered, 45 counts
  due, 44 negative balances**: a register built from WinRx suggestions with dispenses imported and no
  opening receipts, which is exactly what a negative balance means. New **Start the count book over**
  on Settings → Narcotic Inventory: *clear the count book* (keeps the registered drugs) or *clear
  everything*. **This is the one exception to the append-only rule (gotcha 19a)**, written so it
  cannot be mistaken for the normal way to fix a balance: Admin only (re-checked in the handler, not
  just hidden from the markup), the word RESET typed, no-undo stated plainly, **wholesale or nothing
  — no date range and no single drug**, because a partial delete leaves a book that reads as complete
  and is not; one transaction; audited as `NARCOTIC_RESET`; and the box itself says to void or count
  instead once the book is in real use.
- **Faxes now route on the PHN** (*"if PHN is added, it should goto ERX, if no PHN is added, it
  should be pushed to WINMAIL"*). `/pushFax` picks the inbox: **PHN → `ERX`**, filed against that
  patient; **blank → `WINMAIL_RECEIVED`**, with no patient, to be assigned in WinRx. The old hard
  refusal ("a patient PHN is required") is gone from both the route and the API — that rule is what
  left unidentified faxes sitting on the PC. The waiting list gains a **Goes to** column that follows
  the PHN box as it is typed; the history gains an **Inbox** column.
  - **Nothing about ERX is guessed.** Only `XFAX` and `XSOURCE` are known of it, and **`XFAX` is a
    fax NUMBER, not a file** (the reference groups it with `DOCTOR.DRFAX`, `RX.RXDRFAX`,
    `PHARMACIES.FAX`), so the file-column matcher takes only a text column and never a fax-number
    one. Table and columns come from `INFORMATION_SCHEMA`, matched by role. **If ERX has no file
    column or no patient column the push is REFUSED** — with its real column list and a line saying
    to leave the PHN blank instead. Quietly re-routing to WinMail would be the silent-success trap
    this project keeps paying for (1.4.10 / 1.4.13 / 1.4.16 / 1.4.23 / 2.1.1).
  - **New read-only `/getErxInbox`, and a "Check e-prescribing inbox (ERX)" button** that prints
    ERX's real columns, its newest rows, the folders those rows point at, **the mapping the writer
    would use, and whether filing is possible at all** (`canFile`). Gotcha 15's order: read a real
    row before trusting the writer. Press it before relying on any of this.
  - 2.1.11's **never-write-NULL** blanket fill covers both inboxes, because it is the same insert; a
    fax with no patient leaves the patient column to that blank rather than inventing a number; a POS
    row in ERX is stamped `XSOURCE = 'POS'`. New Config `winrx_erx_folder` (blank = the fax folder)
    and `erx_table_name` (blank = `ERX`), both in `SETTINGS_SEARCH`, the folder as a Save Folders row.
- **The Fax page is now "WinRx Inbound Fax"** (owner's screenshot of the nav). Renamed in
  `SETTINGS_NAV`, in `SettingsLink`'s MAP and in every "Settings → …" message across `main.js`,
  `pharmacy-dashboard.js` and `settings.js` — a phrase missing from the MAP never becomes a link
  (gotcha 11) — and a test now fails if any message still names the old page.
- **Two stale things found while in there.** The page still said *"each box saves the moment you
  click out of it"* after 2.1.9 moved the folder boxes to Save Folders (the owner spotted it); and
  the inspector's **"Use this"** folder button still assigned to `winrxEl`, the input that went with
  them — a `ReferenceError`, so the button did nothing at all. It now writes the folder setting
  itself, and targets the ERX folder when the ERX inspector is the one showing.
- **Tests — all 14 suites green.** `fax-inbox` **190** (was 134): a routing section — `XFAX` read as
  a number and never as the file, an ERX carrying only its two known columns refusing to take a fax,
  a non-text column never chosen for a file name, each table mapped with its own rules, the refusal
  printing real columns, forcing ERX with no PHN refused, no PHN meaning no patient lookup and no
  invented patient value, `XSOURCE='POS'`, file-before-row on both paths, the blanket fill covering
  both, the ERX folder falling back, and `/getErxInbox` writing nothing and sitting in `SQL_ROUTES`;
  plus every old PHN-required assertion rewritten to pin the new rule.
  `narcotic-access` **62** (was 42): the unlock re-renders the live page and never calls `render()`,
  plus every guard on the reset. `narcotics` **182** (was 171): the till has no way in, and a real
  reset against the real schema — keeps the register, clears the balances, clears both, and an empty
  book clearing to nothing without throwing.
- **Not exercised on Windows, and the ERX half has never met a real ERX.** First thing after
  installing: Settings → WinRx & McKesson → WinRx Inbound Fax → **Check e-prescribing inbox (ERX)**.
  What it prints is the first real evidence of ERX's shape and belongs in
  `docs/data-mapping-reference.md`. If it reports that a fax cannot be filed there, that is the
  honest answer, and faxes with a PHN stay refused until the mapping is known — leave the PHN blank
  meanwhile and they go to the fax inbox as before.
- **Still open:** the fax page asks for a PHN but faxes carry a NAME, so a name search is probably
  needed at the counter; and the README still has no section for the fax feature at all (2.1.2
  shipped without one).
- `?v=`: `version.js`(41), `db.js`(40), `settings-health.js`(8), `pharmacy-dashboard.js`(28),
  `pos.js`(95), `settings.js`(76).

### 2.1.11
**I BROKE WINRX'S FAX INBOX, and this fixes it.** Reported with the WinRx crash dialog and its full
stack trace. **⚠ `main.js` changed → REBUILD REQUIRED.**
- **What the owner saw:** WinMail's **Fax Inbox** tab blank, and
  `System.InvalidCastException: Conversion from type 'DBNull' to type 'String' is not valid` at
  `WinMail.frmMain.DisplayInbox() … frmMain.cs:line 1473`, thrown from `TabPage1_Enter` during
  `frmMain_Load`. The tab was dead on arrival, every launch.
- **They asked whether a diagnostic SELECT I had given them caused it. It did not** — two reads of
  `sys.database_permissions` / `sys.database_role_members`, and they matched nothing anyway because
  that query named `pos_user` while this install connects as `oatwin`. The stack trace is a UI
  null-conversion, not SQL. **The cause was my INSERT.**
- **ROOT CAUSE — a partial row.** `/pushFax` filled only the columns it had mapped (`FILENAME`,
  `FaxPHN`, `NAME`, `PAGES`, `EntryDate`, `Unread`, `Note`, `Guid`, `Message`) and left every other
  text column NULL — notably **`SRFAXID`**, **`SRFAXFILENAME`** and **`FAXNUM`**, the last because
  the Settings page never sends a sender number. WinRx's own SRFax writer always populates those, so
  `DisplayInbox()` never null-checks them, and `Conversions.ToString(DBNull)` throws on the **first**
  one — before the grid paints. So a single row from this POS disabled the pharmacy's whole fax
  inbox. Same family as 1.4.23: a row that lists and does not work, because I matched the columns I
  understood and ignored the rest.
- **FIX — never write NULL.** After the mapped values, `/pushFax` writes `''` into **every writable
  text column the table has**. `_faxIsWritableText` allows only `char`/`nchar`/`varchar`/`nvarchar`/
  `text`/`ntext`, and **skips identity and computed columns** — writing either fails the whole
  insert — which `_faxTableColumns` now detects with `COLUMNPROPERTY(… 'IsIdentity' / 'IsComputed')`
  rather than guessing from the name. Numeric and date columns are deliberately left alone: a 0 or an
  epoch in a column whose meaning we do not know is a worse lie than a blank.
- **Recovery for the existing bad row** (the owner runs this; it is their dispensing database):
  `SELECT … FROM WINMAIL_RECEIVED ORDER BY ID DESC` to see it, then
  `DELETE FROM WINMAIL_RECEIVED WHERE Note = 'Filed by Pharmacy POS';`. POS rows are also recognisable
  by `FILENAME` starting `POSFAX`. The copied file in the WinRx fax folder is harmless either way.
- **Gotcha 17 rewritten** with the NULL rule and with the login correction — it still claimed the POS
  connects read-only and needs a GRANT, which is false for this install and was the basis of advice I
  gave the owner twice.
- **`/saveDocument` does the same partial insert into `DOCUMENTS` and has NOT been audited.** If
  WinRx's document screen reads a column we leave null, it will fail the same way. That is the next
  thing to check, and it may also explain 2.1.1's "no POS row ever appeared".
- **Tests — `tests/fax-inbox.test.js` now 155 assertions** (was 134): every text type writable, int /
  datetime / image / uniqueidentifier left alone, identity and computed never written, `SRFAXID` and
  `SRFAXFILENAME` confirmed to be unmapped *and* text (so only the blanket fill reaches them), and in
  the route — the fill runs after the mapped values so it cannot overwrite one, it skips a column
  already given a value, identity/computed are detected rather than assumed, and the reason is
  written where the next person will read it.
- `?v=`: `version.js`(40). No renderer file changed — this is entirely in `main.js`.

### 2.1.10
**Asked (with a screenshot showing `WinRx DGTYPE = "N"`): "for suggestion, only suggest ones with
'N' or 'C' as drug type."** **⚠ `main.js` changed → REBUILD REQUIRED.**
- **This is the owner confirming what the codes mean, which is the one thing 2.1.3 would not
  assume.** `/getDrugCandidates` deliberately ranked by dispensing history and only *displayed*
  `DRUG.DGTYPE`, with the note "nothing confirms what those codes mean on this database". The owner
  has now confirmed them: **`N` = narcotic, `C` = controlled** — the same two letters with the same
  meanings as McKesson's WEBCAT indicator, where gotcha 13 records that **`N` has never meant "no"**.
- **Filtered in the SQL**: `UPPER(LTRIM(RTRIM(CAST(d.<schedCol> AS varchar(10))))) IN ('N','C')`, so
  padding, lower case and a non-char column cannot smuggle a value past it. The column name is still
  only ever one resolved from `INFORMATION_SCHEMA` through `safeSqlName`.
- **And filtered again in `suggestFromWinRx`.** A route that answered unfiltered must not put
  ordinary stock in front of a pharmacist labelled as a narcotic — the busiest drug in a pharmacy is
  usually an antibiotic or a statin, and this list is ranked by fills.
- **`N` and `C` are no longer flattened together.** Every WinRx suggestion used to arrive as
  `drug_class: 'narcotic'`; `C` now comes through as `controlled`.
- **No schedule column → no suggestions, and the screen says why.** Returning the whole dispensing
  history would be the exact opposite of what was asked. `IncludeUnclassified: true` still asks for
  the old unfiltered list, for support.
- **The screen's wording changed with it** — it said the flag was "a hint… judge each drug yourself,
  because nothing confirms what those codes mean". It now says the list is narrowed to narcotic and
  controlled and that everything else dispensed is left out. A human still confirms every drug.
- **Tests — `node tests/narcotic-suggestions.test.js` (29 assertions)**: the real `suggestFromWinRx`
  with a fake WinRx — a busy unscheduled drug dropped, blank and missing flags dropped, `N` and `C`
  kept, a padded lower-case `" n "` kept, `C` classed as controlled and `N` as narcotic, drugs
  already registered not offered twice, an unfiltered row from the route still dropped client-side,
  and the no-column path returning nothing with its reason; plus the SQL, the escape hatch and the
  new screen wording.
- **Not run against real WinRx.** The filter is only as right as the owner's reading of `DGTYPE` —
  if a drug that should be counted stops appearing in the suggestions, that is the first thing to
  question, and the McKesson suggestion and **+ Add a drug** are both unaffected.
- `?v=`: `version.js`(39), `narcotics.js`(2 util / 4 screen).

### 2.1.9
**Asked (with a screenshot of the Fax page): "one should be able to see what fax came in and what has
been pushed to WinMail. Folder path setting to be part of Save Folder Section."** Both done.
No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps up.
- **You can now see what has gone across, and WinRx cannot tell you.** Its row names the file *we
  wrote* (`POSFAX<stamp>_<name>.pdf`), not the file that *arrived*, so nothing on the WinRx side can
  answer "has this fax already been filed?". New local table **`fax_pushes`** keeps both names plus
  the patient, the staff member and the time; `addFaxPush` / `getFaxPushes` / `getFaxPushIndex`.
- **Two views, because the question has two halves.** The waiting list gains an **In WinRx** column —
  ✓ with the date and patient, **(×2)** if it went more than once, or *Not pushed* — and a new
  **Pushed into WinRx** table lists everything filed, newest first, naming the arriving file, the
  patient, what it became in WinRx and who sent it. Both refresh after a push without a reload, and
  both render on page load rather than waiting for a button.
- **Pushing the same fax twice now asks first**, quoting the date and patient it already went to. It
  is still allowed — a resend is sometimes right — but it can no longer happen by accident, and a
  repeat is visible in both lists afterwards rather than silently looking like the first.
- **A push is recorded only if one really happened** — a *Test only* dry run records nothing — and a
  failed local record is caught and logged rather than undoing a fax that WinRx has already taken.
- **Both fax folders moved to Folders & Backup → Save Folders**, where every other folder the POS
  uses already lives (the 1.4.8 rule: one place per setting). `#fd-fax-in` and `#fd-fax-winrx`.
  **The incoming folder is marked `readOnly: true`** so that page's write probe skips it — without
  that flag Save Folders would have reintroduced the exact bug 2.1.5 fixed, warning that the POS
  "isn't allowed to save files there" about a folder it only ever reads.
- **The Fax page keeps both paths in view** as a read-only summary with a *Change in Save Folders →*
  link, the same pattern Backup & Restore uses for its folder, and says plainly when the WinRx
  folder is unset that nothing will be pushed.
- **Dead ends cleaned up as part of the move:** `_faxFolderStatus` is deleted rather than left
  orphaned, the two `SETTINGS_SEARCH` entries now point at `tab: 'folders'`, `SettingsHealth`'s fax
  warning links to `#fd-fax-winrx` instead of a field that no longer exists, and `SettingsLink`'s
  MAP row for the Fax page points at `#fax-table`. A deep link to a removed id does not error — it
  just silently flashes nothing, which is why these are worth chasing.
- **Tests — `tests/fax-inbox.test.js` now 134 assertions** (was 131): both folders are Save Folders
  rows, only the written-to one is write-checked, the Fax page no longer owns folder inputs but
  still shows and links to them, the helper is really gone, SettingsHealth points somewhere that
  exists; and for the history — the table keeps the arriving name as well as the stored one, a push
  is recorded only when real, a failed record does not undo the fax, the list marks what has gone,
  a second push asks first, and `renderHistory` is declared before the call at the end of the
  method (a `const` arrow called earlier would have thrown).
- **Not exercised on Windows.** And still: `GRANT INSERT ON dbo.WINMAIL_RECEIVED TO pos_user;`
  before any of this can file anything, and nothing here has run against real WinRx.
- `?v=`: `version.js`(38), `db.js`(39), `settings-health.js`(7), `pharmacy-dashboard.js`(27),
  `settings.js`(75).

### 2.1.8
**Asked: "Move into Settings"** — the narcotic register now renders *inside* Settings → Narcotic
Inventory instead of on a screen of its own. This is the second half of 2.1.7's "keep narcotic
counting in settings", which I had read as *leave it where it is*; the owner meant *move it in*.
No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps up.
- **One implementation, rendered somewhere else — not a copy.** New
  **`NarcoticsScreen.renderInto(container)`** builds the tab strip and a content div, sets `this._el`
  to that wrapper, and calls the existing `_renderTab()`. Every panel method (`_renderDashboard`,
  `_renderCount`, `_renderRegister`, `_renderLedger`, `_renderSync`, `_renderMovements`,
  `_reconcile…`) is reused untouched. A second copy inside `settings.js` is how the old app came to
  show two different AR balances (gotcha 12).
- **The standalone route is now a doorway, not a screen.** `render()` no longer builds the book; it
  redirects to `settings` with `{ tab: 'narcotics' }`. So an old deep link or a stray
  `navigate('narcotics')` lands where the register actually is — and lands behind the PIN gate,
  rather than on a second, ungated copy. There is exactly one `#narc-content` in the file now.
- **The tab strip is `.narc-tab`, deliberately NOT `.settings-nav-item`.** Those styles are written
  for the full-height sidebar and **Reports already shares them** (gotcha 11), so reusing the class
  inside the settings content would have dragged sidebar layout in with it. New scoped styles in
  `style.css`; the tabs are pills that wrap, and `_go()` now targets `[data-tab]` within `this._el`
  rather than the sidebar class, so both it and the strip stay in step.
- **`#nx-open` survives as the id of the embedded register.** It used to be the button that opened
  the separate screen, and **six `SettingsHealth` "Fix →" links plus a `SETTINGS_SEARCH` entry point
  at it** — deleting it would have left every one of them flashing nothing. Now it is the container
  the register renders into, which is a better destination than the old button anyway.
- **The PIN gate from 2.1.7 covers all of it for free**: the page is `controlled: true`, so the
  refusal and the PIN happen before `_renderNarcotics` runs, and the register inside it is never
  reached unopened. No second prompt. `detach()` drops the instance.
- **A failed embed says so** rather than leaving a blank page under the settings — the silent-failure
  pattern this project keeps paying for.
- **Checked by rendering it**, not just by reading it: the real `NARC_TABS` markup with the real
  stylesheet, screenshotted — pills wrap cleanly at narrow widths, the active tab takes the brand
  green, and nothing inherits the sidebar's full-height styling.
- **Tests — `tests/narcotic-access.test.js` now 42 assertions** (was 33): the Settings page renders
  the register into itself, the old "open a separate screen" button is gone, `#nx-open` still exists
  so the Fix → links still land, a failed embed reports, the instance is dropped on detach, the
  standalone route renders no book and keeps no second content area, the embed reuses the panels,
  the tabs do not reuse the sidebar class and *are* styled, and tab clicks are scoped to the embed
  rather than the document.
- **Not exercised on Windows** — the embedded register wants one real look, particularly the wide
  panels (Register, Reconciliation) inside the narrower settings column.
- `?v=`: `version.js`(37), `style.css`(11), `settings.js`(74), `narcotics.js`(3).

### 2.1.7
**Asked: "Keep narcotic counting in settings and need a pin to enter, only Admin and Pharmacist can
enter."** All three done. No `main.js`/`preload.js` change, but rebuild so `resources/app/` keeps up.
- **THE TRAP, and the reason this needed care: there is no PHARMACIST role in this app.** The roles
  are ADMIN / MANAGER / CASHIER (`Auth.roleLabel`), and gotcha 11 / the 1.4.7 entry record what
  happens to code that assumes otherwise — the checklist "Sign as" list matched nobody and silently
  fell back to typed attestation. So "Pharmacist" here means what it means everywhere else in this
  app: **a staff member with a License # on their record**. A Manager without one cannot open the
  count book; a Cashier who IS a licensed pharmacist can. Had this been written as
  `role === 'PHARMACIST'` it would have locked out every pharmacist in the building and nobody would
  have seen why.
- **The rule lives in `Auth`, not in a screen** — `isPharmacist()`, `isPharmacistOrAdmin()`,
  `controlledUnlock/Lock/Unlocked()`. Two screens ask the same question of one place, which is the
  gotcha 12 rule; a second copy in `settings.js` is how the old app came to disagree with itself.
  The staff row is **re-read from the database**, not taken from the login snapshot, so a License #
  an Admin adds right now lets that pharmacist in without signing out.
- **PIN to enter.** Settings → Narcotic Inventory is marked `controlled: true` and renders a lock
  screen until the signed-in person re-enters **their own** PIN (`Auth.verifyPin`, the same check the
  RPh sign-off uses). The unlock lasts 10 minutes so that Settings → register → back does not ask
  three times, **belongs to the person who entered it** (another login does not inherit it), and is
  cleared by `logout()`. Both a successful and a failed entry are written to the audit log as
  `NARCOTIC_ACCESS` — a controlled-drug record should say who opened it and who tried.
- **Two ways in, both gated.** The *Open the Narcotic Register* button re-checks rather than trusting
  the page it sits on, and `NarcoticsScreen.render()` refuses outright if the rule is not satisfied —
  `App.navigate('narcotics')` is reachable on its own, so the screen cannot rely on the route.
- **"Keep narcotic counting in settings" — unchanged, deliberately.** Settings → Narcotic Inventory
  is still the only way in and still holds the interval and the who-may-adjust switch; the register
  itself remains its own screen, reached only from there. **If what was wanted is the whole register
  moved INTO the Settings page, that is not what this does** — say so and it is a separate piece of
  work.
- **Caught by writing the test, not by running it:** my locked screen's Back button called
  `this.onNavigate`, but the property is `this._onNavigate` — it would have done nothing, trapping
  whoever hit the lock screen. The test now asserts the property name and that no bare `onNavigate`
  survives.
- **Tests — `node tests/narcotic-access.test.js` (33 assertions)**: the real rule lifted out of
  `auth.js` against a fake staff table — Admin in, licensed Cashier in, Manager out, Cashier out, a
  whitespace-only licence out, nobody signed in out; a licence added mid-session taking effect; the
  unlock being per-person, lockable and never inherited; and wiring — logout clears it, the nav entry
  is marked, the page refuses then asks for a PIN, a wrong PIN does not unlock, both outcomes are
  logged, the gating code keeps no second copy of the rule or its own clock, the button is gated, the
  register screen checks for itself, and counting is still in Settings.
- **Not exercised on Windows** — the lock screen, the PIN modal and the 10-minute window want one
  real look.
- `?v=`: `version.js`(36), `auth.js`(8), `settings.js`(73), `narcotics.js`(2).

### 2.1.6
**Asked: "Use the Logo, that looks better and little bit about pharmaid"** — About & Updates ended in
a bare line of grey text. No `main.js`/`preload.js` change, but rebuild so `resources/app/` stays in
step (and so the new image ships).
- **New `img/pharmaid-logo.png`** — the 256×256 frame lifted straight out of `electron-app/icon.ico`,
  so it is the *same* mark as the taskbar icon rather than a second copy that can drift. Its corners
  are transparent (alpha 0, verified), which matters: the flat artwork is on a white background and
  would show a white box on any dark surface — the whole point of 1.4.21's flood-fill.
  **`electron-app/**` is excluded from the build**, so the icon could not be referenced where it
  lives; `img/` sits at the repo root, which `extraResources` does ship.
- **The card** replaces "Powered by pharmaid.ca": logo at 52px, the name, two lines on what pharmaid
  and this POS are, and the link — styled as the same `--surface` card as the updates box above it
  and capped at the same 520px, so the page reads as two cards rather than a card and a stray line.
  **Gold is ~1.9:1 on white and carries no text here** (1.4.21); the link stays `--primary` green.
- **The link still goes through `openExternal`.** The existing `#about-pharmaid` id and its handler
  are untouched — a plain `<a href>` would navigate the POS window away from the running app, the
  same trap as the `mailto` branch in 1.4.7/1.4.8 and the reason that handler exists.
- **A missing file hides the image** rather than showing a broken-image icon, so an install whose
  `resources/app/img` predates this release degrades to the text it had before.
- **I wrote the pharmaid wording myself** from what the repo says this app is — it is descriptive,
  not approved marketing copy. Change it if it is not how the business should be described.
- **Checked by actually rendering it**, not by reading the markup: the real `_renderUpdates` template
  was extracted, wrapped in the app's own `style.css` and screenshotted in a browser. Both cards come
  out the same width and the mark reads cleanly on the light surface.
- **Tests — `node tests/branding.test.js` (14 assertions)**: the PNG exists, is 256×256 RGBA with an
  alpha channel and small enough to ship; the page references that exact path; the error handler
  hides a failed load; the link still routes through `openExternal`; no gold hex anywhere on the
  card; and — the one that guards the real failure — **nothing in electron-builder's filter excludes
  `img/`**, which is the only thing standing between this and a broken image in the installed app.
- **2.1.5's build was still in progress** when this was written, so the app correctly reported
  "Latest: v2.1.2". That is the updater working, not a fault.
- `?v=`: `version.js`(35), `settings.js`(72).

### 2.1.5
**Reported by a peer session against the SHIPPED 2.1.2: the Fax page warned that the POS "cannot
write" to the INCOMING fax folder, which it only ever reads.** No `main.js`/`preload.js` change —
but rebuild so `resources/app/` stays in step.
- **The bug.** `_faxFolderStatus()` ended in an unconditional `else if (!chk.writable)`, and **both**
  folders went through it. The incoming folder is read only — `/pushFax` copies *out* of it and
  `list-fax-files` just lists it — and the page's own banner says so. So a fax service dropping
  arriving faxes on a **read-only share**, which is a perfectly sensible setup, was shown a red
  warning on a folder working exactly as intended, and the obvious reaction is to go and loosen
  permissions on it for no reason. Now `needsWrite` — `false` for `#fax-in-folder`, `true` for
  `#fax-winrx-folder`, which genuinely is written to. "Folder not found" and "that is a file" still
  apply to both. `checkFolder` has no read probe; an unreadable folder surfaces when the listing is
  attempted, which reports the real error.
- **`SettingsHealth` was checked for the same fault and does not have it** — the fax check only looks
  at whether `winrx_fax_folder` is set, and neither fax folder is in the `FOLDERS` write-probe list.
- **"missing save button and would it keep pushing faxes into winrx automatically?" (owner, with a
  screenshot mid-edit).** Both answered on the page itself rather than in a reply:
  - The fields save on `change`, so a box that has not lost focus yet still shows "Not set" — which
    reads as *did that save?*. The banner now says outright that **there is no Save button and each
    box saves when you click out of it**, and every folder save confirms with **"✓ Saved — …"**
    before settling into its folder status. The table field says "✓ Saved" too.
  - **Nothing is automatic, and the page now says so in a box of its own.** There is no background
    job and no schedule: `pushFax` is called from exactly one place, the *Send to WinRx* button.
    That is forced by the owner's own rule that a fax cannot be filed without a patient — the POS
    cannot know whose fax an arriving file is, so somebody has to say. Worth stating plainly because
    a pharmacy assuming faxes are flowing when they are not is the same silent-success trap as
    1.4.23. A "push everything waiting" action is **not** possible while a patient is required.
- **Tests — `tests/fax-inbox.test.js` now 131 assertions** (was 117): the write check is conditional
  and the unconditional form is gone, write is not required by default, exactly two call sites each
  for `needsWrite: false` / `true` and the right field attached to each, the page states there is no
  Save button, saves are confirmed, nothing is automatic and why, and — guarding the claim rather
  than just asserting the text — that neither `scheduler.js` nor `pos.js` mentions `pushFax`.
- **2.1.2 IS published** — `/releases/latest` is `v2.1.2` with `Pharmacy.POS.Setup.2.1.2.exe`
  (82.8 MB), published 2026-11-29. Remote `main` was at 2.1.3 when this was written and only `v2.1.2`
  is tagged, so **2.1.3 and 2.1.4 are committed but unreleased**; this fix rides in whichever tag
  goes up next. Each tag must name its own commit (`git tag v2.1.5 <sha>`) — `version.js` moves on.
- Still not verified against real WinRx, and still needs
  `GRANT INSERT ON dbo.WINMAIL_RECEIVED TO pos_user;` before a fax can be filed at all.
- `?v=`: `version.js`(34), `settings.js`(71).

### 2.1.4
**Two loose ends from 2.1.3's own review, both flagged by the owner.** No `main.js`/`preload.js`
change — but rebuild so `resources/app/` stays in step.

- **README §8 "Narcotic & Controlled Inventory" written.** 2.1.3 shipped a compliance feature with
  nothing in the user guide; the version strings had been bumped but no section written. New section
  sits after §7 (BTC) and §§8–17 renumber to 9–18 — TOC, anchors and the four in-prose
  "see section N" references all moved with them. Covers: the register is explicit and WinRx/McKesson
  only suggest; opening balances; what posts itself (till sale, refund, McKesson receipt, WinRx
  import) versus what staff enter; the blind count and why; a discrepancy being reconciled rather
  than silently applied, with the reason + pharmacist gate and the Admin-only setting; loss/theft
  being reportable within 10 days and the POS recording the movement, not the report; nothing deleted,
  only voided; and what a negative balance means. States plainly that it does not replace the WinRx
  dispense report or the narcotic binder, which the EOD checklist still asks for.
  **Labels were checked against the code, not assumed** — two corrections before it was saved: there
  is no "Opening balance" movement type (it is **Received**), and the class list is four, not three
  (Narcotic · Controlled · Targeted (benzodiazepine) · Behind-the-counter (Sch. II)).
- **`_saveTransaction` deleted from `pos.js`** — 58 lines, flagged as dead in 1.4.23, 1.4.24 and
  again by 2.1.3's review. Nothing had called it since split payments landed; every sale goes through
  `_saveTransactionMulti`. Left in place it was a genuine trap: it still held the unconditional
  `Print.printReceipt` that 1.4.14 removed from the live path, the app's only other
  `PharmacyDashboardAPI.saveDocument` call, and no narcotic ledger posting — so it read like a
  simpler second sale path that quietly did three wrong things. A short comment marks where it was.
  Checked before deleting that 2.1.3's `Narcotics.recordSale` sits in `_saveTransactionMulti`, the
  live path, and not in the dead one.
- Full suite green after both: narcotics 171, fax-inbox 117, terminal 111, winrx-schema 86,
  product-browse 66, webcat 52, sql-pool 47, clover-payload 29, pricing 23, catalog-tax-log 20,
  receipt-delivery 18.
- `?v=`: `version.js`(33), `pos.js`(94).

### 2.1.3
**Asked: "now we have complete picture of communicating with sql, lets build Inventory Management,
especially for narcotics."** Agreed the shape first (count book / both Rx+BTC sides / register with
WinRx+catalogue suggestions). **⚠ `main.js` changed → REBUILD REQUIRED.**

- **What was there before: nothing.** The EOD checklist item at `checklists.js:95` says it outright —
  *"Controlled, targeted & narcotic dispenses report printed from **WinRx** — RPh reviewed running
  balance, signed and filed in **narcotic binder**."* The POS had `products.qty_on_hand` (a single
  number, auto-deducted on an OTC sale, no history) and `btc_log` (a counselling/sales record, not a
  balance). No receipts, no counts, no running balance, no reconciliation.
- **Two tables, and the split is the design.** `narcotic_drugs` is the REGISTER — the explicit list of
  what this pharmacy counts. `narcotic_ledger` is the COUNT BOOK, append-only. See **gotcha 19** for
  the rules; the short version is that a count records rather than overwrites, and one function
  computes every balance.
- **A drug is in the book because a human put it there.** WinRx and the McKesson catalogue only
  *suggest*. `narcotic_drugs.source` records which suggestion a row came from, so an audit can tell a
  confirmed entry from an imported one. Inferring the list would silently miss drugs, and "we thought
  that column meant that" is not an answer during an inspection.
- **Nothing assumes a narcotic column in WinRx, because nobody has seen one.** `docs/winrx-schema.md`
  lists `DRUG`'s columns from the owner's third-party notes and none is a schedule flag.
  `/getDrugCandidates` therefore ranks candidates by **what the pharmacy has actually dispensed** —
  which needs no schema knowledge at all — and *additionally* reports any schedule-ish column it finds
  (`drugScheduleColumn()`, resolved once per connection from `INFORMATION_SCHEMA` exactly like 1.4.22's
  REFILL FK, reset when the pool reopens, name validated before interpolation, width-checked so a
  50-char `DGTYPE` description is not mistaken for a code). Its value is shown as a hint, never used
  as a filter.
- **`/getNarcoticDispenses`** pulls fills for the registered DINs (chunked 500 params/query like
  `/getRxOwners`, resolves REFILL's FK). Re-runnable: keyed on `REFILLID`, so running it twice cannot
  double-count, and a reversal arriving on a later sync than its dispense is still booked.
- **The till and receiving post themselves.** A BTC sale of a registered drug, a refund of one, and a
  received McKesson invoice line all write ledger entries — each de-duplicated, each wrapped so it can
  never fail the sale or the receipt it rides on, each returning null for the ordinary case of a
  product nobody registered.
- **Blind count by default.** The book figure is hidden while you type. A count you can see the answer
  to is not a count. Toggle is on the page; the printed count sheet has an empty quantity column for
  the same reason.
- **Loss/theft is steered away from being filed as a count correction.** The discrepancy modal says so
  and points at the Loss/theft movement type, which warns that Health Canada wants it within 10 days
  of discovery — and is explicit that the POS creates the inventory record, not the report.
- **A balance below zero is called out as always wrong** (more recorded leaving than ever came in —
  usually a missing opening receipt, or a WinRx sync run before the first count).
- **Settings → Products & Checkout → Narcotic Inventory**: count interval and who may post an
  adjustment. The admin-only switch is **enforced** in the reconcile modal, not just stored — a
  setting with no effect is the 1.4.8 "Worker URL" dead end. Three `SETTINGS_SEARCH` entries,
  `Settings → Narcotic Inventory` added to `SettingsLink`'s `MAP` (gotcha 11).
- **`SettingsHealth`**: an empty register is **`setup`**, so a pharmacy not using this never lights the
  POS badge; once drugs are registered, an unresolved discrepancy, a negative balance, a never-counted
  drug with movements and an overdue count are each a **`warn`**.
- **Tests — `node tests/narcotics.test.js` (171 assertions)**, real `db.js` functions on a real SQLite
  schema plus the real engine. Pins: sign-from-type (a positive `loss` stored negative, a negative
  `receipt` stored positive), a count not moving the balance, `expected` surviving later movements,
  reconcile refusing twice / without a reason / without a pharmacist, void keeping the row, opening
  balance carried onto a mid-month page, pack→unit conversion refusing when no pack size is set,
  `mapFills` (reversals → two entries, duplicates, zero qty, both WinRx column spellings), the sync
  idempotent over four runs, retire-keeps-history, till/receipt de-duplication, `'N'` still meaning
  narcotic (gotcha 13), and wiring — both routes in `SQL_ROUTES` (gotcha 16), no hard-coded `RERXNUM`,
  the dispense query NOT filtering reversals, and no second file touching `narcBalanceRows`.
- **Two bugs the tests caught, both worth keeping in mind:** the "dispensed but not registered"
  warning was **unreachable** (gotcha 19c) — it asked a DIN-filtered query and counted its misses, so
  it would have reported zero for ever and implied the register was complete; and an unknown DIN whose
  *first* fill carried no drug name kept `null` even when a later fill named it, showing the
  pharmacist a bare number to identify.
- **Verified in a real browser run** (static server + the real DB, no Electron — same method as 1.4.7
  to 1.4.9): seeded three drugs and eight movements; On Hand showed 466 / 0 / −40 with the negative
  row flagged and the header reading *"1 unresolved discrepancy · 1 negative · 1 count due"*; the
  register page carried 500 → 470 → 410 → 470 → 466 with the count row showing its −4 and Void offered
  only on the hand-entered row; a blind count of 5 against a book of 0 raised the modal, both guards
  refused (no reason, no pharmacist), and resolving moved the balance to 5 while leaving the count row
  intact with `settled_n = 1`; reconciliation arithmetic balanced on all three drugs; Settings search
  for "narcotic" returned all three entries and landed on the page; catalogue suggestions offered `C`
  as controlled and `N` as narcotic and excluded the vitamin. Fixed from that run: a pluralisation bug
  in a health message.
- **NOT verified against real WinRx** — no SQL Server is reachable from the Mac, so both new routes
  are unexercised. **First things to check on Windows:** open Narcotics → WinRx Dispenses and run an
  import; the result states how many fills came back and lists drugs dispensed but not registered. If
  `scheduleColumn` shows up on the Drug Register's WinRx suggestion panel, note which column it found
  — that is the first real evidence of how this WinRx marks a narcotic, and it belongs in
  `docs/winrx-schema.md`.
- **Deliberately not done:** ordinary (non-narcotic) stock is untouched — `qty_on_hand` still works
  exactly as before, and the two are separate on purpose; no automatic Health Canada loss form; no
  per-prescriber or per-patient narcotic analytics; a refunded controlled item is matched by DIN only
  (a `transaction_items` row carries no product link), so an unregistered or DIN-less one must be put
  back by hand.
- `?v=`: `version.js`(32), `db.js`(38), `pharmacy-dashboard.js`(26), `settings-health.js`(6),
  `pos.js`(93), `settings.js`(70), `reports.js`(30), `app.js`(11); new `narcotics.js`(1) ×2.

### 2.1.2
**Asked: "we have our faxes coming into our computer already. can we push them into ERX?"**
Yes — but **not into `ERX`**, and the answer to that is the whole design. **⚠ `main.js` +
`preload.js` changed → REBUILD REQUIRED.**
- **`ERX` is the e-prescribing inbox, not a fax tray.** It carries structured prescription data, and
  `docs/data-mapping-reference.md` knows exactly one of its columns (`XFAX`). Dropping a scanned image
  in there puts a picture where WinRx expects parsed drug/dose/prescriber fields. WinRx's own inbound
  fax inbox is **`WINMAIL_RECEIVED`** (§2 of that reference), and its columns are listed, so that is
  the target. See gotcha 17.
- **Same storage model as documents (1.4.23): a file on disk plus a row naming it.** So `/pushFax`
  copies the fax into WinRx's fax folder **first**, then inserts the row — and if the insert fails the
  copy is removed, so no orphan file. A row written before its file is precisely the entry that lists
  in WinRx and then says *File Not Found*.
- **The one thing that cannot be guessed is read, not assumed.** Whether the filename column holds a
  bare name or a full path decides everything, so `_faxNameShape` reads the newest existing row and
  copies whatever WinRx itself wrote. Gotcha 15's rule — read a real payload before writing the
  writer; 1.4.11 and 1.4.12 were spent guessing at Clover's.
- **Read-only inspector FIRST.** Settings → WinRx & McKesson → **Fax** → *Check WinRx fax inbox*
  prints the table's real columns, the newest rows and **every folder those rows point at**, with a
  *Use this* button to fill the folder field. It is pure `SELECT`, so it works with the existing
  `db_datareader` login, and it is how the fax folder gets found rather than hunted for.
- **"pushing to ERX wont work until we make sure we have added patient details" (owner).** Correct, so
  a fax can no longer be filed without one. `/pushFax` resolves the PHN against `PATIENT` and confirms
  the patient exists **before a byte is copied**; the row stores WinRx's own trimmed `PANUM`, not what
  staff typed; the inbox `NAME` column carries `Surname, Given` so the fax is identifiable in the
  list; the page resolves and shows the patient as soon as the PHN is entered; and a fax table with no
  patient column is refused outright with its column list.
- **Two folders, deliberately separate.** New Config **`fax_in_folder`** (where the pharmacy's fax
  service drops arriving faxes — only ever READ; faxes are copied, never moved or deleted) and
  **`winrx_fax_folder`** (what WinRx reads; **blank = the whole push is off**, the same gate as
  `winrx_pdf_folder` in 1.4.23, so an install that does not set it behaves exactly as before). Plus
  **`fax_table_name`** to name the table by hand. All three in `SETTINGS_SEARCH` (gotcha 11), and
  `'Settings → WinRx & McKesson → Fax'` added to `SettingsLink`'s `MAP` so the phrase becomes a link.
- **New IPC `list-fax-files`** (main.js + preload.js) lists waiting PDFs/TIFFs newest-first and never
  writes, renames or deletes. `/getFaxInbox` and `/pushFax` are both in `SQL_ROUTES` (gotcha 16).
  A *Test only* checkbox reports exactly what would happen and writes nothing.
- **STILL BLOCKED ON ONE THING: the SQL login is read-only.** `GRANT INSERT ON dbo.WINMAIL_RECEIVED
  TO pos_user;` — until then the push fails, and the app says so in plain words instead of showing a
  raw SQL error. Everything else (the inspector, the file listing, the dry run) works without it.
- **Tests — `node tests/fax-inbox.test.js` (117 assertions)**: table discovery (`WINMAIL_RECEIVED`
  preferred, a `…LOG` table never chosen, a differently-named inbox found, no fax module reported
  honestly, injection refused), `FILENAME` vs `NAME` never swapped, `FaxPHN` preferred over `PANUM`,
  every filename shape, text previews instead of whole fax bodies, binary read as a size only, int id
  preferred over a varchar date for ordering, folders extracted from real rows (and a sender name
  never read as a path), varchar vs datetime `EntryDate` built from LOCAL time, the patient rules (no
  PHN, whitespace, unknown PHN, padded PHN, trimmed on both sides, parameterised), and wiring: file
  copied before the row, failed insert unlinks the copy, source copied never moved, no folder means no
  row, dry run writes nothing, and the inbox route never writes.
- **Three sessions were writing this checkout at once** (2.1.1, this, and narcotic inventory), so this
  commit was staged by rebuilding each shared file as `HEAD` + only this session's edits — **not** by
  slicing hunks, which I tried and which silently produced a broken tree while `git apply --check`
  passed. See gotcha 18; it cost an hour and is worth not repeating.
- **NOT verified against real WinRx** — no SQL Server is reachable from the Mac, and `WINMAIL_RECEIVED`
  comes from the owner's third-party notes. **First thing on Windows:** grant the INSERT, set both
  folders, press *Check WinRx fax inbox*, then send one fax with *Test only* ticked. If that table has
  no rows yet, the filename shape is unknown and the inspector will say so.
- **Open:** the page asks for a PHN, but faxes usually carry a patient's NAME — a name search is
  probably needed before this is right at the counter. Also `fax_table_name` has no validation beyond
  "is it a plain identifier", and nothing reads `SRFaxID`/`Guid` semantics (unknown whether WinRx's
  viewer needs them to match an SRFax record).
- `?v=`: `version.js`(31), `settings-health.js`(5), `pharmacy-dashboard.js`(25), `settings.js`(69).

### 2.1.1
*Numbered 2.1.1 at the owner's request — a deliberate jump from the 1.4.x line,
not a patch bump. The in-app updater compares semver, so 2.1.1 supersedes 1.4.24 normally.*

**Reported: "still only the one scanned by scanning module is getting attached."** No POS row appeared at
all — and the till had no way to say why, because I built the attachment to fail silently.
**⚠ `main.js` changed → REBUILD REQUIRED.**
- **MY BUG, same family as 1.4.10 / 1.4.13 / 1.4.16 / 1.4.20: it failed while reporting success.**
  `saveDocument` returned a bare `false` with only a `console.info` when the WinRx PDF folder was not
  set, and the sign-off still showed **"✓ Pick Up Confirmation saved (folder)"** — `folderOk` alone was
  enough to print a green tick. Staff get a success message while nothing reaches the patient's record.
  I wrote that in 1.4.23, and this project's own rule says not to.
- **`saveDocument` never throws and never returns a bare false.** It returns
  `{ ok:true, filename, table }` or `{ ok:false, reason, message }` — reasons `no-input` · `no-folder` ·
  `no-desktop` · `no-local-api` · `write-failed` · `insert-failed`, each with a sentence fit to show a
  cashier.
- **The sign-off now says whether the PATIENT RECORD was updated**, not whether a file was written:
  *"✓ Saved to folder + attached to patient"* / *"✓ Attached to the patient in WinRx"* /
  **"✓ Saved to folder — NOT attached in WinRx"** in amber with the reason underneath, linked to the
  field that fixes it. A genuine fault (write or insert failed) holds the modal 6 s; plain "not set up"
  closes at the usual 1.8 s, so a pharmacy that does not use the feature is not nagged on every pickup.
- **New: Settings → WinRx Connection → "Check document filing".** Read-only — **writes nothing**, touches
  no patient record. Reports the folder (found / writable) and the table (which one, and the columns it
  would use, e.g. *"DOCUMENTS — patient DTNUM, filename DTNAME"*), then states plainly whether pickups
  will be attached. `/list-document-tables` now returns the column mapping and takes `?table=` to test an
  override. New `PharmacyDashboardAPI.checkDocumentFiling()`.
- **Most likely cause of the report:** the WinRx PDF folder was never set, so nothing was ever inserted.
  One button-press to confirm now, instead of a guess.
- **Tests — `node tests/winrx-schema.test.js` (86 assertions, was 72)**: the new contract (never throws,
  every reason present, success names the table), plus a section asserting a folder-only save no longer
  reads as success, the reason is shown to staff rather than logged, it links to the setting, "not set
  up" is not treated as a fault, and the Settings check writes nothing.
- `?v=`: `version.js`(30), `pos.js`(92); `pharmacy-dashboard.js`(24) and `settings.js`(68) were already
  bumped by the fax work below, and one bump covers both sets of edits.

**Released on its own, ahead of two other features.** Three sessions were writing this checkout at
once, so 2.1.1 carries ONLY the document-filing work above. Two more features were in the same working
tree and were deliberately left out of this commit:
- **Fax inbox → WinRx `WINMAIL_RECEIVED`** (`preload.js`, the `list-fax-files` IPC, the `FAX-INBOX`
  region of `main.js`, `getFaxInbox`/`pushFax`, a Fax settings page, `settings-health.js`,
  `tests/fax-inbox.test.js`) — ships as **2.1.2**.
- **Narcotic & controlled inventory** (`js/db.js`, `js/utils/narcotics.js`, the `NARCOTIC` region of
  `main.js`, `drugScheduleCol`, `getNarcoticDispenses`/`getDrugCandidates`) — not yet numbered.

Four files held more than one session's work (`main.js`, `settings.js`, `pharmacy-dashboard.js`,
`index.html`), so this commit was staged by rebuilding each of those four from `HEAD` plus this
session's own edits and checking the result, rather than by slicing hunks out of the working tree —
a `git diff -U0` + `git apply --unidiff-zero` split was tried in another session and silently
misplaced code while `git apply --check` passed. `index.html` therefore still says
`settings-health.js?v=4` here: that file is not in this commit.

**Lesson for the next time two sessions share a checkout:** never `git add -A`, agree who owns which
file before writing, and re-read a shared file immediately before writing it — two whole-file writes
to `pharmacy-dashboard.js` landed in the same second today and both survived only by luck.

### 1.4.24
**Asked: "are you generating a PDF? You can use same receipt that is being printed but turned into PDF."**
Yes, and now it is that one. No `main.js` change — but rebuild so `resources/app/` stays in step.
- The document attached to the patient is now **`generateReceiptBase64`** — the 80 mm receipt exactly as
  it prints, rendered to PDF through the `generate-receipt-pdf` IPC. 1.4.23 attached the A5 *Pick Up
  Confirmation* instead, on my reasoning that one sale should not produce two different-looking PDFs;
  the owner's reasoning is better — the patient record has always held the receipt, so the attachment
  should look like the receipt. The A5 is still built for the inbox-folder route, which is unchanged.
- It carries **real drug names** (`revealRx = true`), like every internal document. The customer's
  printed copy still shows `Rx #12345` only (1.3.0).
- **CORRECTION to what I told the owner, and to gotcha 3's wording: the thermal receipt has NO barcode.**
  `generateReceiptHTML` contains no `code128png` call at all — the header comment says so outright
  ("No barcode — clean counter receipt for the customer"), and the only barcode the POS draws is on the
  **A5 folder document** (`buildFolderDocHTML`, line ~585). So the paper carrying `RCPT{PHN}` that goes
  through WinRx BatchScan is **not** the POS thermal receipt. It is either WinRx's own printout or
  something else on the counter — worth settling before anyone relies on "our receipt is scannable".
  Gotcha 3 is still right about the *encoding* (bars = `RCPT{PHN}`, label = `RCPT{PHN} - GIVEN SURNAME
  DD-Mon-YYYY`); it just never said which document carries it. **None of this affects the attachment**,
  which is filed by a database row and needs no barcode.
- Filename unchanged in shape: `POS<txn>_<barcode label>.pdf`.
- Tests — `tests/winrx-schema.test.js` still 70 assertions, four in the filing section rewritten: the
  attachment is the thermal builder's output, real drug names are on it, the transaction number is in
  the filename, and the A5 is still built for its own route.
- **Still unverified on Windows** — 1.4.23's filing path has not been exercised yet either. Same first
  test: set the WinRx PDF folder, do one pickup, open the row.
- `?v=`: `version.js`(29), `pos.js`(91).

### 1.4.23
**TESTED ON THE REAL SYSTEM — and 1.4.22's document fix was built on a wrong assumption.**
**⚠ `main.js` changed → REBUILD REQUIRED.**
- **What the owner's screenshot showed.** WinRx's document list for the patient, type RCPT:
  our new row `Receipt 2026-11-28` (29 Nov) above the working scanned one
  `BatchScan\2026-11\0005399_RCPT6047…` (28 Nov). Opening ours gave
  **`D:\WinRX\pdf\Receipt 2026-11-28  Not Found`**.
- **ROOT CAUSE — WinRx does NOT store the document in the database.** It stores a **file on disk**
  under its own PDF folder and keeps only the **path relative to that folder** in the table; opening a
  row makes WinRx look for `<PDF folder>\<that value>`. 1.4.22 put the PDF in as base64 and a
  description in the filename column, so the row listed and then could not be opened. The insert was
  working — the model was wrong. Note what the error leaked, and it is the whole fix: the base folder
  (`D:\WinRX\pdf`) and the fact that the "Filename" column is what gets appended to it.
  The scanned row proves the shape: a relative path, with subfolders, written by WinRx's own scanner.
- **Fix — write the file first, then name it in the row.** `pharmacy-dashboard.js` `saveDocument()` now
  writes the PDF into the WinRx PDF folder via `savePdfFile`, and only then inserts a row whose filename
  column holds that name. **Order matters:** a row written before the file is exactly the broken entry
  above, so a failed write throws and no row is created.
- **Off unless the folder is set.** New Config **`winrx_pdf_folder`**, blank by default → `saveDocument`
  returns at once and **nothing is inserted**, so an install that does not set it behaves exactly as it
  did before 1.4.22. Field on Settings → WinRx & McKesson → WinRx Connection, with Browse and a live
  ✓ found / ⚠ not found / ⚠ not writable check (`checkFolder`), plus a `SETTINGS_SEARCH` entry (gotcha 11).
- **One document per pickup, not two.** The sign-off used to build a *second*, thermal-layout PDF just
  for the SQL path. It now files the **same A5 Pick Up Confirmation** that goes to the inbox folder,
  named `POS<txn>_<barcode label>.pdf` so two pickups for one patient on one day cannot collide.
- **`/saveDocument` is now path-based only.** Body is `{ PHN, DocumentType, DocumentName, Note, UserId,
  TableOverride }`; `DocumentImage` and the whole "find a column big enough for a blob" idea are gone —
  it never worked and keeping it would mean keeping a known-broken feature. A `DocumentName` containing
  `..` or a drive letter is refused, so a row cannot be filed against something outside WinRx's folder.
  Table discovery now wants a patient column **and a filename column and a type/date column** (a name
  beside a patient number is not a document table). `noteCol` is filled with "Pharmacy POS" so staff can
  see where a row came from.
- **Clean up the test row:** the `Receipt 2026-11-28` entry from 1.4.22 is an orphan and will always say
  File Not Found. Delete it in WinRx.
- **Also in this release:** "Powered by pharmaid.ca" on Settings → About & Updates, opened with
  `electronAPI.openExternal` — a plain `<a href>` would navigate the POS window away from the running
  app (same trap as the `mailto` branch in 1.4.7/1.4.8).
- **Three routes put a receipt into a patient's WinRx documents — do not confuse them:**
  1. **Paper + barcode (the pharmacy's actual workflow, and the one that works):** `printReceipt` prints
     the `RCPT{PHN}` barcode; staff scan the paper through WinRx's scanning module. Entirely outside the
     app. Untouched by 1.4.22 and 1.4.23. The only thing that can break it is **1.4.14's Print / Email /
     Both / None prompt** — "None" means no paper to scan (the 15 s timeout still prints).
  2. **Folder drop:** A5 PDF → `doc_folder_path`. Untouched.
  3. **File + row (this release):** the same A5 PDF → `winrx_pdf_folder`, attached by filename.
- **`_saveTransaction` (`pos.js` 2551) is DEAD CODE** — nothing calls it; every sale goes through
  `_saveTransactionMulti`. It holds an unconditional `Print.printReceipt` (removed from the live path in
  1.4.14) and the app's only other `saveDocument` call, which now does nothing without a filename. So
  documents are filed at the RPh sign-off only — never on an OTC sale. Worth deleting next time `pos.js`
  is open; it reads like a live second sale path.
- **Tests — `node tests/winrx-schema.test.js` (70 assertions, was 54)**: the filename column (`DTNAME`,
  `FILEPATH`, and what is *not* one), a patient number beside a plain name rejected, `DOCUMENTS`
  preferred, the override failures, the name passed as a parameter, and a new **"file first, then the
  row"** section asserting the write happens before the insert, that a failed write throws, that no
  folder means no row, that the route refuses `..` and drive letters, that no base64 is sent any more,
  and that the sign-off files the A5 rather than generating a second PDF.
- **Verified against the real system for the DIAGNOSIS only** (the screenshot). The new filing path has
  not yet run on Windows: **after installing, set the WinRx PDF folder to `D:\WinRX\pdf`, do one Rx
  pickup, and open the new row in WinRx.** If it still says File Not Found, the filename column is not
  the one being appended to the base folder — the row's own "Filename" cell will show what we wrote.
- `?v=`: `version.js`(28), `pharmacy-dashboard.js`(23), `pos.js`(90), `settings.js`(67).

### 1.4.22
**The owner found a WinRx table reference and shared it.** Cross-checking it against every query in
`main.js` turned up two faults. **⚠ `main.js` changed → REBUILD REQUIRED.**
Reference saved as **`docs/winrx-schema.md`** — with the caution that it is *not* vendor documentation
(the `ERX` note about `XSOURCE='LLM'` gives it away as another integration's notes), it is partial
(`TXNS`, and `REFILL.REQTY`/`RECOPAY`/`REREVDATE` — the backbone of AR — are missing from it), and
column names should be confirmed with the live `/schema-search` route before being coded against.
- **ROOT CAUSE — `/saveDocument` could never find WinRx's document table.** `_discoverDocTable()`
  required a patient column containing `PANUM`, or named exactly `PHN`/`PATPHN`. WinRx's `DOCUMENTS`
  table keys the patient as **`DTNUM`**, so it was never even a candidate — and naming it by hand
  failed identically, because `_mapCols()` used the same rule, returned `phnCol: null`, and the route
  answered *"No suitable document table found. Use Settings → Document Table"*.
- **That setting did not exist.** `doc_table_name` is read in `pharmacy-dashboard.js:191` but **no field
  anywhere in Settings ever wrote it** — the same dead-end class as the 1.4.8 "Worker URL". So the error
  sent staff to a page that could not fix it. There is now a **Document table** field on
  Settings → WinRx & McKesson → WinRx Connection (blank = detect automatically), with a
  `SETTINGS_SEARCH` entry (gotcha 11); the error messages use the phrase already in `SettingsLink`'s
  `MAP`, so they become links.
- **The document column was matched by NAME** (`IMAGE`/`CONTENT`/`BODY`/`BLOB`/`TEXT`/`DATA`), which
  `DOCUMENTS`' own column does not match either. Judged by **type** now — `image`/`varbinary`/`text`/
  `ntext`, or `varchar(MAX)`/`>=1000` — with the name only breaking ties. A `varchar(2)` called
  `DATAFLAG` can no longer be picked to hold a PDF.
- **Honest errors.** "no such table" / "that table has no patient column (and here are its columns)" /
  "nothing found" are now three different messages instead of one that blamed the setting.
  `DOCUMENTS` is preferred by name, then any document-ish name, then by column fit. The INSERT also
  de-duplicates its column list — one column matching two rules made SQL Server reject the whole insert.
- **REFILL's FK to RX is now detected, not assumed.** The reference says it is `RERXNUM` **or**
  `REFILLRXNUM` depending on the install. All five AR queries hard-coded `rf.RERXNUM`, and
  `/getPatientProfile`'s only fallback covers the `DRUG` join — so on the other install every AR query
  throws `Invalid column name` at once and the whole screen fails. New `REFILL-FK` block in `main.js`
  resolves it **once per connection** from `INFORMATION_SCHEMA` (single-flight, so six concurrent
  dashboard lookups make one query), falls back to `RERXNUM` if the login cannot read the schema, and
  is cleared whenever a new pool is opened. The name is validated before interpolation.
  **This install uses `RERXNUM` — behaviour here is unchanged.** It matters for a second site.
- **Openings this reference opens up, NOT built:** `SUPPLIER.ACCT`/`CUSTNO` are the McKesson Account #
  and Customer # of gotcha 1 (could be read instead of typed); `BRANCH.BRFEE`/`BRPERCENT`/`BRDOLLAR` +
  `MARKUPS` (`PLID='CASH'`) are the pharmacy's cash pricing ladder, a real answer to 1.4.17's
  "NO RETAIL PRICE SET"; `DRUG.DGUPC` is a barcode the POS cannot currently resolve;
  `PATIENT.PATYPE` may mark the facility accounts deferred in 1.4.0. All listed in `docs/winrx-schema.md`.
- **Tests — `node tests/winrx-schema.test.js` (54 assertions)**: both blocks lifted out of `main.js` and
  run against a fake pool answering `INFORMATION_SCHEMA` from a schema fixture. Asserts the OLD rule
  rejected `DOCUMENTS` (the regression this fixes), the full column map, preference order, a
  differently-named table, type-vs-name scoring, all three override failures, that the table name is a
  **parameter** and not interpolated, every FK spelling (including `REFILL.RXNUM` not being mistaken for
  the FK), the schema-unreadable fallback, one query for six concurrent callers, and wiring: no query
  hard-codes `RERXNUM`, every route reading `REFILL` resolves the column first, and the dead
  "Settings → Document Table" message is gone.
- **Not verified against real WinRx.** No SQL Server is reachable from the Mac, and the `DOCUMENTS`
  layout comes from the owner's reference, not from this pharmacy's database. **First thing to check on
  Windows:** a WinRx pickup document actually filing. If it errors, the message now names the table and
  its columns — put the right one in the new Settings field. The POS still writes `DTTYPE = 'RCPT'`
  while the reference says WinRx uses `FDA`/`FOD`; unknown which code a pickup receipt should carry, so
  it was left alone.
- `?v=`: `version.js`(27), `settings.js`(66).

### 1.4.21
**New brand icon.** Owner supplied the new logo (plum rounded square, gold **R**, white figure).
**⚠ Icon is baked into the exe → REBUILD/RELEASE REQUIRED** — no JS logic changed, so nothing else moves.
- **The artwork arrived on a WHITE background, not transparent.** Pasting it straight in would have put
  white corners around the rounded square on every dark taskbar and in the Start menu. New
  **`electron-app/make-icon.py`** crops to the artwork, then **floods from the border** to find only the
  white that is OUTSIDE the rounded square — the white figure inside the logo is not connected to the
  edge, so it survives — feathers that boundary by how white each edge pixel is (no jagged corner), pads
  to a perfect square (324×324 after the crop) and writes the ICO.
- **Still a real multi-size ICO with a 256 frame** (16/32/48/64/128/256) — gotcha 7: electron-builder
  fails without 256, and PIL writes the large frames PNG-compressed.
- **Source art and the script are now IN the repo** (`electron-app/icon-source.png`, `make-icon.py`), so
  the icon can be rebuilt without going back to a chat screenshot. Regenerate with
  `python3 make-icon.py icon-source.png icon.ico` from `electron-app/`.
- Verified by rendering the built ICO over white AND over near-black: corner alpha 0 on all four corners,
  edge pixels opaque plum, no white halo, all six frames present. Not yet seen on a real Windows taskbar.
- **Brand colours, for anything else that needs them:** plum **#3C1E43** (the icon's background is
  actually a gradient #311C38 → #402046), gold **#F2B23E**, white. **Gold is ~1.9:1 on white — never use
  it for text on a light background**, only as an accent. The in-app **Brand Kit** (Settings → Business
  Details) is still the old green and was NOT changed — that is a settings job, no rebuild, and it only
  shows on colour output (name badges, A5 docs) since thermal receipts print monochrome.
- **README was three releases stale** (owner spotted it): the banner still said **1.4.16** while the app
  was 1.4.20, and §2 told people to look for `Pharmacy POS Setup 1.4.16.exe` — a filename that has not
  existed since. Banner and footer now say 1.4.21, the installer is referred to as
  `Pharmacy POS Setup <version>.exe`, and **both spots now link to `/releases/latest`**, which never goes
  stale. The historical version references (1.4.10 / 1.4.13 / 1.4.19 "since version X" notes) are
  deliberately left alone — those are facts about when a behaviour changed. **Release steps below now
  include the README**, which is how it drifted in the first place.
- `?v=`: `version.js`(26). No other `js/` file changed.

### 1.4.20
**Reported (screenshot): Accounts Receivable — `WinRx unavailable: API error 500: {"error":"Connection is
closed."}`.** **⚠ `main.js` changed → REBUILD REQUIRED.**
- **ROOT CAUSE — "Test Connection" closed the live WinRx connection.** The app connected with mssql's
  *global* pool. `sql.connect(config)` ignores its config when a global pool exists and returns the live
  one (read in mssql 10.0.5 `lib/global-connection.js`), and the `test-sql-connection` handler did
  `const pool = await sql.connect(config); await pool.close();`. Its own comment said *"without saving or
  replacing the live pool"*; it did the opposite. Every lookup after that — patients, Rx, AR — failed with
  "Connection is closed." until the app was restarted or the settings were re-saved. Confirmed against
  the real library that a non-connected pool gives exactly that message (`ECONNCLOSED`), and it is the
  only path in the app that produces it (a failed re-save nulls the pool → a different error).
- **And it reported itself healthy.** `get-sql-config` returned `connected: !!sqlPool` — a closed pool is
  still an object — so Settings and `SettingsHealth` said WinRx was connected while nothing worked.
  Same family as 1.4.10/1.4.13/1.4.16: failing while reporting success.
- **Fix (`main.js`, SQL-POOL block):** every pool is its own `new ConnectionPool` — `testSqlConnection()`
  cannot touch the live one. The pool gets an `error` listener (an unhandled `error` event on an idle
  pool would crash the app). `connected` now means `pool.connected`.
- **Self-healing.** `ensureSqlPool()` runs before every WinRx route: a closed or lost pool is reconnected
  with the remembered config, concurrent lookups share ONE reconnect, and after a failed attempt the app
  answers "not connected" immediately for 5 s rather than queueing the till behind connection timeouts.
  If it cannot reconnect the route answers **503** with a sentence naming the fix.
- **WinRx off when the POS starts no longer needs a restart.** Routes used to be registered only
  `if (sqlPool)` at start-up, and the renderer was only pointed at the local API if connected at that
  moment. Both now key off "configured", so the first lookup after WinRx comes up connects.
- `addSqlRoutes` is idempotent (Save used to re-register every route each time).
- `pharmacy-dashboard.js` unwraps `{"error":"…"}` so the screen shows the sentence, not raw JSON.
- **Tests — `node tests/sql-pool.test.js` (47 assertions)**: lifts the real block out of `main.js` and
  runs it against a fake mssql that copies the global-pool behaviour — first reproducing the fault with
  the OLD code shape, then: tests never touch the live pool (good, failed, ten in a row), a closed pool
  heals, six concurrent lookups make one pool, down → fail fast → cool-down → recover, WinRx off at
  start-up, no config, credential change, plus wiring checks including **every route that queries WinRx
  is behind the reconnect middleware**.
- **Not run against a real SQL Server** — none is reachable from the Mac. The fake models the two
  library behaviours that matter; both were checked against the real mssql 10.0.5 package.
- **Workaround on ≤1.4.19:** restart the POS (or Settings → WinRx Connection → Save). Don't press
  *Test Connection* on those versions.
- `?v=`: `version.js`(25), `pharmacy-dashboard.js`(22).

### 1.4.19
**Asked: "our Card Terminal is just for Clover — what if someone uses Moneris?"** then *"add an option
for Core Semi-Integrated (V400c / V400m) … I have Clover but my friend has Moneris."*
**⚠ `main.js` + `preload.js` changed (three new IPC handlers) → REBUILD REQUIRED.**
- **The real gap was bigger than Moneris: a non-Clover pharmacy could not take a card payment at all.**
  Debit, Credit and Manual Card Entry all went through `_runCloverPayment`, which stopped at *"The card
  terminal is not set up"* when Clover was not configured. There was no "I ran it on my own terminal"
  path. That is the parked non-Clover fallback from "Known limits".
- **Settings → Card Terminal now starts with "which terminal?"** — Clover · Moneris Core
  (Semi-Integrated) · Standalone terminal (any brand) · No card terminal. Config **`terminal_type`**,
  default `clover`, so existing installs behave exactly as before. The Clover settings render
  underneath unchanged (`_renderClover` is untouched; `_renderCardTerminal` wraps it).
- **New `js/api/terminal.js`** — the one place the POS asks which terminal is in use. `mode()` =
  `auto` / `manual` / `off`; a chosen-but-unconfigured terminal is `off`. Same result shape from every
  driver, so the payment line, the saved record and the receipt card block need no vendor branches.
- **Standalone terminal — works with ANY device, today.** Debit/Credit opens *"Run $X on your card
  terminal"* with **✓ Approved — record payment** / **Declined / Cancel**; card type, last 4 and auth
  code are optional and print through the existing `_cardBlock`. The last-4 box strips to 4 digits as
  you type, so a pasted full card number never reaches the DB. Refund: a `confirm()` *before* any
  record is created — Cancel leaves nothing behind.
- **Moneris Core Semi-Integrated — transport real, message format CONFIGURABLE (Beta).** Moneris
  documents the connection (terminal Listening Port, static IP, same LAN) but **does not publish the
  message format**; two searches found only setup guides. So `js/api/moneris.js` does not hard-code a
  guess: request templates (`{ecr}` `{amount}` `{ref}`), terminator, amount as dollars/cents, and the
  reply's separator + field positions are boxes under **Message format**, with a live preview of the
  exact bytes for a $13.50 sale. JSON replies are read automatically. Only an explicit
  `APPROVED`/configured value counts as approved — a numeric code is never assumed to mean it.
- **`main.js` `terminal-socket` IPC** (renderer cannot open TCP): connect → write → collect reply.
  **Private IPv4 only** (cannot be pointed at the internet), one exchange at a time, overall timeout,
  reply complete on close or after a silence gap. **A reply of ≤ N bytes is treated as an
  acknowledgement** and waiting continues — terminals commonly ACK at once and answer after the card is
  run; without this the ACK would be read as the result. `terminal-socket-cancel` stops waiting.
- **`terminal.log` in userData** — every send/receive with **any 12–19 digit run reduced to its last 4**
  and control bytes shown as `\xNN`. Path + Open folder on the Moneris page. Logging went in FIRST this
  time: 1.4.11 and 1.4.12 were both spent guessing at Clover's payload before a log existed.
- **A reply the POS cannot read must not cause a double charge.** If the Moneris exchange fails after
  the card may have been run (bad format, timeout, dropped connection) the till says *check the
  terminal* and offers **Terminal shows APPROVED — record it**, which opens the standalone confirmation
  instead of leaving "try again" as the only way forward. Cancel only stops the POS waiting — it tells
  staff to press Cancel on the terminal too, because no cancel message is documented.
- **Clover path: 5 pre-existing lines of `pos.js` changed**, all verified by `git diff`: the refund
  guard gained `terminalType === 'clover' &&`, and four wording lines became terminal-aware (they read
  identically when Clover is selected). Non-Clover terminals leave `_runCloverPayment` on its first
  lines, before any Clover call. `clover.js` and `clover-local-pay/server.js` are untouched.
- Till: "No card terminal" hides Debit/Credit; Manual Card Entry shows only where the POS can ask the
  terminal for keyed entry. `SettingsHealth` follows the selected terminal (standalone needs no setup;
  "none" is a choice, not a fault). Four `SETTINGS_SEARCH` entries; `Settings → Card Terminal` links now
  land on `#term-type`.
- **Tests — `node tests/terminal.test.js` (111 assertions)**: facade defaults and routing (Clover gets
  exactly the calls it always did), unconfigured = off, Moneris request building and reply parsing
  (separated + JSON, full PAN cut to last 4, garbage/short/empty never approved), sale/refund/decline/
  timeout/cancel through a stubbed socket, and the **real socket code lifted from `main.js`** against a
  throwaway TCP server on 127.0.0.1: echo, ACK-then-result (and what happens with ACK handling off),
  redaction, timeout, refused, close-without-reply, connect-only, cancel, and the address allow-list.
- Caught by writing the test, not by the test passing: the page told users to type `\\x02` / `\\x03` in a
  template, but only the *terminator* was unescaped — and my first assertion expected the literal
  backslash text, so it passed on the bug. The template is now unescaped before values are substituted.
  (Third time this project: when a new test passes or fails, check the expectation as well as the code.)
- **NOT VERIFIED AGAINST A REAL MONERIS TERMINAL.** The default templates are placeholders, not
  Moneris's format. The friend's pharmacy should run on **Standalone** until their integration document
  is in hand; then it is a settings job, and the log shows what to enter. If the real protocol needs
  framing this cannot express (e.g. an LRC checksum byte), `moneris.js` needs a small code change —
  that is the first thing to check in the log.
- **Known limit:** the POS does not record WHICH terminal took a payment, so after switching terminal
  type a refund of an older card sale sends the old terminal's reference to the new one. Refund those on
  the device by hand (Standalone does this anyway).
- Not exercised on Windows — the Card Terminal page, the standalone confirmation and both refund prompts.
- `?v=`: `version.js`(24), `settings-health.js`(4), `pos.js`(89), `settings.js`(65); new `moneris.js`(1),
  `terminal.js`(1).

### 1.4.18
**Asked: "where do we see the item number, can we add pagination, and tags/category other than BTC?"**
All three were missing. No `main.js`/`preload.js` change.
- **Item number was invisible.** It appeared only in the grey bar at the top of the Edit card, for
  catalogue products. Now a monospaced **Item #** column in both tables and a field on the card (read-only
  for catalogue — it is McKesson's). Custom products gain **`sku`**, their own code; they previously had no
  identifier at all beyond the description.
- **The catalogue could not be browsed, and silently hid rows.** It required 2 typed characters, and
  `searchProducts` caps at **80** with nothing on screen saying so — a search with 300 hits showed 80 and
  claimed nothing was wrong. Same silent-truncation class as 1.4.10 / 1.4.13 / 1.4.16. New
  **`DB.queryCatalogProducts` / `queryCustomProducts`** page properly and return
  `{ rows, total, page, pages, pageSize }`, so the page always states *"Showing 1–50 of 312"*.
  `total` is counted with the **same WHERE clause** as `rows`, so the count and the table cannot disagree.
  Page size 50/100/250; an out-of-range page **clamps** rather than stranding you on an empty table.
  `searchProducts` is untouched — the till still uses it.
- **Classification separated from the BTC flag.** `schedule_flag` is a *legal* control (counselling popup,
  BTC log) and was the only classifier there was. New **`category`**, **`brand`**, **`tags`** columns on
  both tables, each a filter on the page and a column in the CSV. Tags are comma-separated, normalised
  through `_normTags` (lower-case, de-duplicated, whitespace squashed) so "Fridge" and "fridge" are one tag.
  Tag filtering matches `,tag,` — a bare LIKE would have made **`cold` match `cold-chain`**.
- **Category is free text with suggestions** (datalist seeded with 9 pharmacy categories ∪ what is in use),
  so typing creates one. **Categories in use** below the tables shows each with its product count and
  renames it across **both tables** at once — `DB.renameCategory` returns how many rows changed rather than
  claiming success. Brand has autocomplete from brands already entered; tags in use are clickable chips.
- **`family_group` (WEBCAT positions 91–94) is now stored.** The parser has always read it and thrown it
  away, so the catalogue can be bulk-categorised later without re-downloading it. It is McKesson's own
  4-char code, not a readable name — a lookup table would still be needed to turn it into "Cough & Cold".
- **CSV now exports every row matching the current filters**, both sources, all pages — not the 50 on
  screen. A price list containing 50 of 312 rows is a trap.
- Rename uses an in-app modal, not `window.prompt()` (gotcha 8). Five `SETTINGS_SEARCH` entries added
  (gotcha 11): category, brand, tags, rename, per-page.
- **Tests — `node tests/product-browse.test.js` (66 assertions)**: real `db.js` functions against a real
  SQLite schema and 120 catalogue rows, so the old 80 cap is demonstrably gone. Covers totals vs pages,
  non-overlapping pages, clamping (page 99, page 0, `'abc'`, junk page size), empty-term listing, search by
  item #/SKU/brand/UPC, every filter and two combinations, the `cold` vs `cold-chain` trap, tag
  normalisation, that both save paths persist the new fields, facets spanning both tables, rename across
  both tables and its refusals, and `family_group` surviving a re-sync.
- **Not yet exercised on Windows** — the 12-column tables, the pager and the category chips want a real look.
- **Deliberately not done:** the POS Custom Products popup still has no search, so a SKU is not yet a till
  lookup; and `family_group` is stored but nothing reads it.
- `?v=`: `version.js`(23), `db.js`(37), `webcat.js`(5), `settings.js`(64).

### 1.4.17
**Reported: "every product card should be the same"** — plus cost, and in-house promotions.
No `main.js`/`preload.js` change.
- **One card for both product types.** `showProductModal` branched on `isCatalog` and produced two
  different-looking forms (catalogue got a grey info bar and "Price Override"; custom got "Price" and no
  bar). Now identical: same source line, same fields, same order, same focus. Only the hints differ, because
  a catalogue price comes from McKesson and a custom one does not.
- **Cost is now visible and editable.** New `unit_cost` on **both** `products` and `custom_products`.
  Catalogue items already received McKesson's cost in `regular_unit_price` but **nothing ever displayed it**;
  custom products had nowhere to record one at all. The card shows Cost · Selling Price · **live Margin**
  ($ and %, red when negative), with McKesson's cost as the placeholder for catalogue items.
- **In-house promotions.** `sale_price` + `sale_start` + `sale_end` on both tables, with a live status line:
  *"✓ Running today — $6.00 will be charged, until 2026-11-30"*, *"Scheduled — starts …"*, *"Finished on …"*,
  and a refusal if the end date precedes the start. Deliberately the same shape as McKesson's Special Unit
  Price / Special Start+End Date, so catalogue promotions can later fill the same columns.
- **`DB.effectivePrice()` is now the ONLY place a selling price is decided** — active sale → price override →
  suggested retail (or a custom product's own price), and **never** `regular_unit_price`. POS, shelf tags and
  the product list all call it. Same reasoning as gotcha 12: two price calculations is how the old app came to
  show two different AR balances.
- **BUG — shelf tags printed McKesson's COST.** `settings.js` `toTag` fell back to `regular_unit_price` when a
  product had no suggested retail, so a *public shelf price* could be what the pharmacy paid. 1.4.10 removed
  that fallback from `pos.js` and `db.js` but missed this third site; the grep then was not thorough enough.
- **BUG — Add Product silently discarded fields.** `saveCustomProduct` never passed qty_on_hand,
  qty_threshold, location or notes, so anything typed into those boxes on **Add** vanished (editing an
  existing product worked, which is why it went unnoticed). Now saved on insert and on the UPC-match update.
- POS says so when a sale price is applied: *"Added: X — $6.00 SALE (was $10.00)"*.
- CSV export gains Cost and Margin columns.
- **Tests — `node tests/pricing.test.js` (23 assertions)**: price order, that cost is never a selling price,
  every sale-window boundary (first day, last day, day before, day after, open-ended, future), expiry
  fallback, the "was $X" figure, and junk input.
- **Not yet exercised on Windows** — the card layout, the date pickers and the live margin want a real look.
- `?v=`: `version.js`(22), `db.js`(36), `pos.js`(88), `settings.js`(63).

### 1.4.16
**Asked: "is the POS capturing GST from WEBCAT?"** It is — verified end to end by running a WEBCAT file
through the real parser, the real `upsertProducts` and the real `Tax.calcCartTotals` (Y and **F** both
taxable, N not; $5.00 → GST $0.25). But that confidence came from a test I had to write on the spot, and
nothing in the app ever *said* what it read. Now every catalogue import reports it.
- **`_logTaxBreakdown()` in `mckesson.js`** — each import logs
  `Tax flags read: 890 GST (74%), 0 PST (0%), 0 both, 314 untaxed (26%).`
  Tax flags are two single characters (GST at position 230, PST at 231): if the layout ever shifts they are
  the first fields to go wrong and the **last** anyone would notice, because the import succeeds and the till
  simply stops charging GST. Same silent-failure class as 1.4.10/1.4.13.
- **Two warnings**: not one product GST-taxable → "Nothing will be charged GST… likely the file layout
  differs from the V6 spec"; ≥90% untaxed → suggests a spot-check in Settings → Products.
- **It reports what the TILL will charge, not just what the file says.** The pharmacy charges **GST only**,
  but `tax_pst_enabled` **defaults to ON** (`_pstEnabled = pstEn !== 'false'`), so a catalogue carrying PST
  flags would be charged 7% PST unless someone unticked it. The log now reads `Tax.gstEnabled()` /
  `Tax.pstEnabled()` and says which way each is set — "PST is switched ON … N product(s) will be charged PST
  as well as GST", or "switched OFF … ignored at the till".
- **Tests — `node tests/catalog-tax-log.test.js` (20 assertions)**: counts, the no-GST alarm, the
  mostly-untaxed warning, `F` still counting as taxable (guards the 1.4.10 regression), all four
  Settings→Taxes combinations, and that a file with no products prints no tax line.
- Two of my own first-draft assertions were wrong arithmetic (3 PST where the fixture has 2) — the code was
  right both times. Worth remembering when a new test fails: check the expectation before the implementation.
- `?v=`: `version.js`(21), `mckesson.js`(14).

### 1.4.15
**Reported from the floor: "staff was not able to see it" — the receipt prompt.** Two causes, one of them
not cosmetic. No `main.js`/`preload.js` change.
- **The prompt rendered UNDERNEATH the RPh sign-off modal.** 1.4.14 put it at `z-index:9000`;
  `_showRphSignatureModal` is `z-index:9500` with a full-screen `rgba(0,0,0,.6)` backdrop, and the sale path
  opened the sign-off FIRST and the prompt immediately after. So on any **Rx sale with a patient** the prompt
  was not merely subtle — it was behind a dimming layer, invisible and unclickable. OTC sales showed it, but
  as a small corner toast that is easy to miss across a counter.
- **Now a large centred modal** (`inset:0`, `z-index:9600`): transaction total at 34px, the question at 22px,
  four 150px-wide buttons with icons, Print highlighted and focused so Enter works, and a bold countdown.
- **Sequenced, not stacked.** `_showRphSignatureModal` takes a new **`onClose`** callback fired once from
  either exit (Skip, or 1.8 s after signing), guarded by `_closed` so it cannot double-fire. Both live sale
  paths now chain: sign-off → then the receipt prompt. With no patient PHN the prompt shows immediately.
  Two centred modals must never be open together, and the old comment claiming the corner box "won't block
  the RPh modal" had it backwards — the RPh modal blocked *it*.
- **The 15 s timeout still prints**, so nothing was lost while this was invisible: receipts kept printing
  exactly as before 1.4.14, staff just had no practical way to choose. That safety net is why this was a
  usability fault rather than lost paperwork.
- Verified by static assertions over the patched source (13 checks: callback wiring, both exits, no
  double-fire, both paths chained, no stacking, full-screen overlay, z-order above 9500, no corner
  positioning left, focus, timeout, shortcuts, listener cleanup) plus the 18 delivery tests still passing.
- **Still not exercised on the Windows POS** — the modal's size and the Enter-to-print focus want one real sale.
- `?v=`: `version.js`(20), `pos.js`(87).

### 1.4.14
**"Ask before printing" — the receipt prompt now offers Print / Email / Both / None.**
No `main.js`/`preload.js` change, but rebuild so `resources/app/` stays in step.
- **Why.** Every sale printed, unconditionally, including $0 pick-ups — paper nobody took. The old corner
  prompt only offered *email*, after the receipt had already printed.
- **New `_offerPostSaleReceipt()`** replaces `_offerPostSaleEmail`, driven by Config
  **`receipt_delivery_mode`** (`ask` default | `always` | `never`), set in **Settings → Printing → Receipt
  Printer**. Corner prompt, keyboard-first: **P** print · **E** email · **B** both · **Esc** none · Enter =
  print. Listener is capture-phase and removed on dismiss.
- **The timeout PRINTS — it never does nothing.** 15 s with a visible countdown. Gating a receipt on a click
  would mean a distracted cashier or a customer who walks off ends up with nothing, which the old
  unconditional print could never do. "None" stays a deliberate choice.
- **Email is only offered when it can actually send** — `SettingsHealth.canEmail()`, newly exported so the
  rule lives in ONE place rather than being re-derived in `pos.js` (same reasoning as gotcha 12). Promising a
  customer an email that then fails is worse than not offering.
- **`Print.printReceipt()` now returns `{ ok, via, reason }`** instead of returning nothing and swallowing
  failures into `console.warn`. `via:'printer'` = printed silently; `via:'dialog'` = a dialog was opened
  (reported as a problem, since whether the user then printed is not observable); `ok:false` = nothing
  printed. All four call sites now `await`/`.catch()` it — **previously none did**, so a receipt could fail
  to print with no trace anywhere (the review's "silent failure" pattern again).
- **Staff are told what happened**: `Printed` · `Emailed to <addr>` · `Print failed — printer offline` ·
  `Print dialog opened — no receipt printer is set…`, combined for "Both" (`Printed · Emailed to …`).
- **Deliberately NOT behind the prompt**: refunds always print (money leaving the till should produce paper)
  — and now report if printing fails; the WinRx pickup document and the BTC/controlled PDF keep saving
  automatically, as regulatory records rather than customer receipts.
- `_saveTransactionMulti` no longer prints — **both** completion paths call the prompt instead (the $0
  pick-up path previously relied on that print and would otherwise have lost its receipt).
- `Config.setMany` used to save printer + mode together (gotcha 4), search entry added (gotcha 11).
- **Tests — `node tests/receipt-delivery.test.js` (18 assertions)**: pulls the real `_deliverReceipt` out of
  `pos.js` and drives it with stubbed outcomes, so the exact wording staff see is asserted — silent print,
  dialog fallback, print failure, a thrown print, email success/failure/cancel, and Both with one side failing.
- **Not yet exercised on the Windows POS** — logic is verified in Node; the prompt itself (countdown, keys,
  focus behaviour alongside the RPh modal) needs a real sale to confirm.
- `?v=`: `version.js`(19), `settings-health.js`(3), `print.js`(37), `pos.js`(86), `settings.js`(62).

### 1.4.13
**ROOT CAUSE FOUND — Clover nests JSON inside JSON, and the bridge only parsed the outer layer.**
Found by reading an actual `FINISH_OK` payload off the terminal (the log added in 1.4.12 is what made this
possible). **⚠ `server.js` changed → rebuild.**
- The RemoteMessage envelope's `payload` is a JSON string — already parsed. But **`payment` INSIDE it is
  *also* a JSON string**, and `cardTransaction.extra.card` is a third level. The bridge did
  `payload.payment || {}`, so `payment` was a **string**: no `.cardTransaction`, no `.id`. Two consequences,
  one of them serious:
  - `cardDetails()` saw a string, found nothing, returned null → **no card block on any receipt**. This was
    never about field names; 1.4.11's and 1.4.12's alias hunting were both chasing the wrong thing.
  - **`payment.id` was undefined, so `clover_payment_id` has been stored as NULL for every card sale ever.**
    `pos.js:1171` picks the refund path with `!!cardPayment?.clover_payment_id`, so **every refund has
    silently used the UNLINKED path** — the one behind the 1.4.4 double-refund and the 1.4.5 wrong-sign
    charge. Linked refunds have never actually run. Fixed as a side-effect of parsing the payment properly.
- **`parseMaybeJson()`** applied to `payload.payment` / `.credit` / `.refund`, to `cardTransaction`, to
  `extra`, and inside `searchCardFields()` so the walker descends into nested JSON strings as well as objects.
- **EMV application label is hex-encoded ASCII** — `4D617374657263617264` = "Mastercard". New
  `decodeHexLabel()` decodes it when the value plainly is hex and the result is printable, else leaves it be.
- **Forbidden keys extended** from what the real payload actually contained: `exp`, `token`,
  `expirationDate`, `vaultedCard` — alongside pan/first6/track/cvv/cardholderName. Verified against the real
  message that first6 `558490`, expiry `203012` and `exp` `1230` reach neither the stored object nor the log.
- **The RAW logger was useless and is fixed.** It truncated every message at **300 characters**, and Clover's
  envelope opens with a run of nulls (`asyncInfo`, `attachment`, `attachmentEncoding`…), so the cap was spent
  on boilerplate and cut off the payload — often the `method` too. Now logs `method=` explicitly and allows
  8 KB. *This truncation is why 1.4.12's "send me the log line" step appeared to find nothing.*
- **Tests — `node tests/clover-payload.test.js` (29 assertions).** Fixture mirrors the real message's
  STRUCTURE (nested JSON strings, hex label, forbidden fields present) with every value replaced by a test
  value — no real cardholder data in the repo. Covers the nested parse, every rendered field, the hex decode,
  that forbidden data reaches neither the object nor the redacted log, and that cardless payloads print nothing.
- **Verified against the real captured payload**: `paymentId` recovered (`BDE01FX7V63TG`), full block renders
  (MC ****0182, Contactless, auth 05047E, ref 631700584684, trans 005018, Mastercard, AID A0000000041010,
  NO_CVM_REQUIRED), no PAN/expiry leakage.
- `?v=`: `version.js`(18). No renderer logic changed — `print.js`, `db.js`, `pos.js` untouched since 1.4.11.

### 1.4.12
**Reported: card details still not printing on 1.4.11.** Confirmed on the floor with v1.4.11 installed, so
not a stale build. **⚠ `main.js` + `preload.js` + `server.js` changed → REBUILD REQUIRED.**
- **ROOT CAUSE — 1.4.11 read the card fields from ONE place.** `cardDetails()` took them from
  `payment.cardTransaction.*`, which is the **Android SDK's** `Payment`/`CardTransaction` model. Network Pay
  Display serialises its WebSocket payload differently and the shape varies by firmware, so when the fields
  sat anywhere else the function returned null and the receipt printed no card block. Reproduced by running
  the real `cardDetails()` against payload shapes: bare payment → null, fields flat on `payment` → null,
  fields nested under another key → null. The renderer and the DB column were fine all along.
- **Fix — try the documented location first, then search the whole payload by field name.** New
  `searchCardFields()` walks the payload breadth-first (depth ≤ 6, ≤ 2000 nodes, cycle-safe so a odd payload
  cannot hang the bridge mid-sale), matching key names normalised to lowercase alphanumerics, so
  `card_number`, `cardNumber` and `CARD-NUMBER` all compare equal. Aliases cover the common spellings
  (`cardType`/`cardBrand`/`brand`, `last4`/`lastFour`, `authCode`/`approvalCode`/`authorizationCode`,
  `referenceId`/`rrn`, `entryType`/`entryMode`, …). Verified: flat, nested-under-another-name and
  deeply-nested-with-a-masked-PAN payloads all now produce a full card block.
- **A tip alone is no longer "card details".** 1.4.11 returned `{"tipAmount":0}` for a payload with no card
  fields, which stored a row and printed an empty block. Now at least one *identifying* field is required,
  else it returns null and nothing prints.
- **PCI, tightened.** An explicit `FORBIDDEN_KEYS` set (pan, cardNumber, track1/2/3, first6, bin, cvv, cid,
  pin, expiry, cardholderName, …) is never read **and never descended into**, wherever it appears. A masked
  PAN is reduced to its trailing 4 digits; a `last4` that arrives longer than 4 chars is trimmed the same way.
  Verified against a payload deliberately carrying a full PAN, first6, track2 and CVV — none reached the
  stored object.
- **The bridge log existed but went nowhere.** `main.js` spawned it with `stdio: 'ignore'`, so every line it
  printed — including the payment payload — was discarded, and a card fault could not be diagnosed at all.
  Now written to **`clover-bridge.log` in userData**, truncated past 2 MB, with a `=== bridge started ===`
  banner per launch. New `getCloverLogPath()` + `get-clover-log-path` IPC + `electronAPI.getCloverLogPath`;
  **Settings → Card Terminal** shows the path with an **Open folder** button (search entry added, per
  gotcha 11). Payload logging goes through **`redactForLog()`**, which replaces forbidden values with
  `[redacted]` — so the log is safe to send for support. Verified the redaction keeps a planted PAN and CVV
  out of the written line.
- **Not yet confirmed against the real terminal** — the field-name search is built from the plausible
  spellings, not from a captured payload. If a card sale still prints no block on 1.4.12, the log now holds
  the exact message and the aliases can be mapped to it directly. That is what the logging is for.
- `?v=`: `version.js`(17), `settings.js`(61). `print.js`/`db.js`/`pos.js` unchanged from 1.4.11.

### 1.4.11
**Clover card/auth details on the receipt, and the committed WinRx password removed.**
**⚠ `clover-local-pay/server.js` changed → rebuild (or copy it into `resources/app/`).**
- **Receipts now print the card details the terminal returns.** The bridge only ever surfaced
  `cardType` and `last4`, and `buildPaymentRows` printed neither — a card receipt showed just
  "Paid (CARD) $38.47". New **`cardDetails()`** in `server.js` reads `Payment.cardTransaction` and the
  tender, returning brand, last 4, entry method, auth code, reference (RRN), transaction #, EMV app label,
  AID, CVM and tip. Returned as `card` on sale, manual-refund and linked-refund results.
- **Stored, not just displayed:** new `payments.card_details` column (JSON, added via the ALTER list so
  existing installs migrate silently). `DB.addPayment` accepts an object or a string. Both POS payment
  paths (split and single) pass `cardDetails` through.
- **`print.js` `_cardBlock()`** renders it indented under its payment line, on thermal and A5 receipts.
  Every field is optional, so cash/AR lines print nothing, pre-1.4.11 card sales still print normally, and
  malformed JSON is swallowed rather than breaking the receipt.
- **PCI:** the capture is an explicit allow-list of 12 fields. **`last4` only — `first6`, the full PAN and
  track data are never read**, so nothing stored or printed is protected cardholder data.
- Verified in Node: a 5-line payment mix (chip VISA with full EMV data, cash, contactless MC, a legacy card
  row with no details, AR) renders correctly; cash/AR print no card block; malformed and empty JSON print
  nothing; the column migration is idempotent and leaves existing rows NULL.

**SECURITY — the WinRx SQL Server password was committed to git.** `electron-app/sql-config.json` was
tracked with a real `server`/`user`/`password` since `50a1d63` (and again in `a129075`).
- `git rm --cached`'d, added to `.gitignore`, and replaced with a tracked
  **`electron-app/sql-config.example.json`**. The local file is untouched, so running from source still works.
- **Good news — it was never shipped.** electron-builder's `files` lists only `main.js`/`preload.js`/
  `package.json`/`node_modules`, and `extraResources` excludes `electron-app/**`, so the installer never
  contained it. `getSqlConfigPath()` checks `%AppData%` first and returns null if nothing is found, so
  removing it from the repo changes nothing at runtime.
- **STILL OUTSTANDING (owner action):** the password is in public git history, so it must be **rotated in
  SQL Server** — removing the file does not unpublish it. History rewrite (`git filter-repo` + force-push)
  was NOT run; it rewrites published history and needs an explicit decision.
- `?v=`: `version.js`(16), `db.js`(35), `print.js`(36), `pos.js`(85).

### 1.4.10
**Reported: "WEBCAT file not being read or being imported properly."** Confirmed against McKesson's
*Third-Party System Integration Document* (Nov 2021) §2.4.2. The field POSITIONS in `webcat.js` were all
correct; everything around them was not. Each fault below was reproduced by running the real parser and the
real `upsertProducts` in Node against spec-exact 396-char `P` and 345-char `S` records.
- **CRITICAL — promotion (`S`) records were imported as products and destroyed the real rows.** `parseLine`
  never looked at position 1 (Record ID). An `S` record carries the same item number at 2–7, so the upsert's
  `ON CONFLICT DO UPDATE` overwrote the product: description became `REG0012020240101…`, and DIN, GTIN,
  suggested retail and cost were all set to NULL. The log still said "Parsed N products, 0 skipped", which is
  why it looked like it had worked.
- **`upsertProductsSelective` with `newItems:false` threw every time and then poisoned the database.**
  It built the UPDATE by string-replacing `excluded.` away, producing self-assignments
  (`suggested_retail=suggested_retail`) and binding 10 values into 2 placeholders →
  `column index out of range`. Because `BEGIN` had already run and `COMMIT` never did, **the transaction was
  left open** and every later write failed with `cannot start a transaction within a transaction` until the
  app restarted. Rewritten around a `[column, getter]` list so placeholders and values cannot drift apart,
  and all catalogue writes now go through **`_inTransaction()`**, which ROLLBACKs on error.
- **GST/PST `F` (Forced) was read as not taxable** (`=== 'Y'` only) → tax silently under-collected on those
  items. Now `Y` or `F` → taxable.
- **Narcotics imported as ordinary OTC.** Spec: `C` = controlled, **`N` = narcotic non-controlled**,
  blank = neither. `pos.js` and `reports.js` both tested `narcotic_indicator !== 'N'`, so every plain
  narcotic fell through. *Also* the POS mapped a match to `_schedule_flag:'narcotic'` — **a value nothing
  acts on**: no badge (`pos.js` ~546), no counselling popup (~1643), no BTC log. So controlled drugs were
  silently skipping the popup too. Now mapped onto the live tiers: `C` → `btc_ctrl` (patient name required),
  `N` → `btc` (name optional). **Expect the counselling popup on more items after this update — that is the
  point.** New helpers `WebcatParser.narcoticClass()` / `.isNarcotic()` are the single place this is decided.
- **Items with no suggested retail price were sold at McKesson's COST.** Spec: "Regular Unit Price — the
  regular unit *cost* price for this customer." `pos.js` `_addOTCItem` and `db.js` `getLowStockProducts` both
  COALESCEd down to it. Removed from both price chains; such an item now lands at $0.00 with a red
  **"NO RETAIL PRICE SET"** status instead of quietly going out at zero margin.
- **UPC was malformed.** Positions 104 / 105–111 / 112–116 are three fields read as one, so every product
  without a UPC stored `"0000000000000"` — thousands of rows sharing a lookup key. Now joined properly and
  null when absent. (Spec: the GTIN field has replaced the UPC; GTIN unit/pack/case are all parsed now.)
- **Truncated and CRLF lines.** The only guard was `length < 100` (a real `P` record is 396), so a short line
  silently yielded null price and null GTIN while `skipped` stayed 0. Lines are now split on CRLF/LF/CR,
  short lines are counted and reported, and duplicate item numbers are counted (last record wins).
- **Import log is honest now** (`_logParse` in `mckesson.js`): products parsed, promotion records skipped,
  duplicates, truncated lines, unrecognised lines, and an explicit ERROR when nothing parsed.
- **Defensive:** if no line starts with `P`/`S` the file is treated as having no record-ID column and every
  field is read one character earlier (`parseLine(line, true)`), rather than importing zero products. A file
  that is neither layout imports nothing — the numeric item-number check rejects it — instead of garbage.
- **Tests added — `node tests/webcat.test.js` (52 assertions, needs `lib/`).** `tests/webcat-fixtures.js`
  builds spec-exact records. Covers record-type separation, the S-overwrite regression, tax `F`, the narcotic
  tiers, 7,2 price scaling, UPC joining, CRLF, truncation, the headerless fallback (real field values, not
  just a count), junk input, duplicates, the `newItems:false` path, and that a failed write rolls back.
  **First automated tests in the repo** — see the review note about 21k untested lines.
- **Not verified against a real McKesson file** — no sample was available. All fixtures are built from the
  spec. Worth re-running `tests/webcat.test.js` plus one real catalogue import before relying on it.
- `?v=`: `version.js`(15), `db.js`(34), `webcat.js`(4), `mckesson.js`(13), `pos.js`(84), `reports.js`(29).
  **`main.js`/`preload.js` untouched** — but rebuild anyway so `app.asar` and `js/` stay in step.

### 1.4.9
**Reported: "check if AR is getting properly connected to patients."** It wasn't. Patients were matched
WinRx↔POS by PHN correctly in the simple case, but money was mis-credited or dropped in common cases. Every
failure below was reproduced by running the real AR code against a fake WinRx that mirrored its SQL:
- **CRITICAL — a copay "charged to AR" counted as collected.** The 🧾 AR (Account) button saves a normal payment
  line with `method='AR'` (status PAID); AR summed every Rx line on any non-reversed sale and never looked at
  the method. $12.50 charged → AR said $0 owing, and the payment screen said **"No outstanding balance"**
  (`getPatientARSummary` also counted AR lines as paid). The charge-account patients AR exists for were invisible.
- **Per-patient billed capped at 60 fills** — AR used `/getPatientProfile` (`TOP 60 … ORDER BY REEFDATE DESC`,
  built for the POS pick list). 80 unpaid $5 fills → $300 not $400, and the missing $100 was the *oldest*
  (90+ days). The dashboard's uncapped total was then overwritten by the capped figure.
- **Money credited by the sale's linked patient, not the Rx's owner.** Parent picks up child's Rx → child still
  owed $15 and the parent got nothing either (dropped). A sale with no patient linked was never credited.
- **POS payments silently dropped** when the Rx # didn't exactly match a billed fill: leading zeros from the
  ProPharm Old (default) / ProPharm New / Generic barcode profiles (`0050005` vs `50005`), reversed fills, >60.
- **Dashboard and patient page disagreed** — two different paid totals (one ignored refund lines), so a patient
  who owed could be **missing from the dashboard** while their own page showed a balance.
- **PHNs not trimmed on import** (`mapPatient` / `_normalizePatient`) while the dashboard trimmed WinRx's —
  a padded PHN would never match. *Probable, not confirmed* (depends on WinRx's PANUM column type).
- **POS "quick customer" creation threw** `Wrong API use: tried to bind a value of an unknown type (undefined)`:
  `upsertPatient` passed missing fields as `undefined` to sql.js. (All other patient-save paths set every field.)

**Fix — one reconciliation, used everywhere (`ar.js` rewritten around `_reconcile()`):**
- *Collected* = `line_total × (non-AR payments ÷ sale total)`. AR-charged / unpaid Rx stays owing; the non-Rx
  part (OTC, tax) of an AR-charged or unpaid sale becomes a **charge line** on the account (`TXN#<id>`).
  A refund inherits its original sale's mix (parsed from its `Refund for Txn #N` note).
- A copay is credited to the **Rx's owner in WinRx**; failing that, the linked patient; failing that it's
  reported as *unattributed*. POS money matching no billed fill → **credit** (never dropped).
- Rx numbers normalised (`AR.normRx`), PHNs normalised (`AR.normPhn`); all local records sharing a PHN are one
  patient (a hand-typed "123 456 789" and the WinRx record).
- Statements now include till payments, charges and refunds, and end at exactly owing − credit.
- `AR.posEstimate()` — instant POS-only figure (shown first, and when WinRx is offline).
- **main.js**: `mapPatient` trims PHN; new `/getPatientBilled` (uncapped fills + every Rx the patient owns),
  `/getAllBilledByRx` (dashboard, per patient per Rx), `/getRxOwners` (chunked 500 params/query, numbers only).
- **db.js**: `upsertPatient` trims PHN, defaults missing fields to null (quick customer fixed), finds padded /
  spaced records (`_findPatientRow`); one-time migration trims padded PHNs; `getArPosData`, `getTxnPaymentMix`,
  `getPatientsForAR`, `getArEntriesAll` replace `getPatientARSummary` / `getPosPaidForPatient` /
  `getPosRxPaidAmount` / `getPosRxPaidByRx` / `getPosPaidRxForPatient`.
- **UI**: payment screen shows the real balance when 🧾 AR is chosen; AR dashboard + Record Payment import a
  WinRx-only patient on click (no more "look them up first"); statement rows use item labels; a note shows
  amounts owed by patients not yet in the POS and unattributed till copays.
- **Assumption:** Rx numbers are unique within the pharmacy (single branch "A"). Multi-branch would need the
  branch code in the owner lookup.
- **Expect balances to rise after this update** for patients who were charged to AR — that's money genuinely
  owed that the old code hid.
- **Verified:** the real `main.js` route code in Node with a fake SQL pool (PHN trimmed, no `TOP`, 1,200 Rx →
  3 queries of ≤500 params, junk filtered, leading zeros looked up as numbers); browser run of the real engine +
  DB with WinRx faked to mirror the new SQL — charged to AR $12.50 owed; family pickup child/parent 0/0; unlinked
  0; leading-zero 0; padded PHN 0; refund $10 (both views); 80 fills $400 with $310 in 90+; OTC charged $21 via
  a charge line; AR-charged Rx refunded+reversed 0; split cash/AR owes exactly the $15 charged; paid-but-unbilled
  → $10 credit; spaced duplicate record = same patient; quick customer saves; **dashboard == patient page and
  statement == owing − credit for every patient**; payment screen "Current balance: $12.50"; Reports → AR
  imported a WinRx-only patient on click and opened their statement; zero console errors.
- **Release pipeline added** (`.github/workflows/release.yml`) — see Critical Workflow Facts. Found while
  writing it: `lib/` is git-ignored, so a clean-checkout build would have shipped without sql.js; the workflow
  downloads it. `package.json` build filter now excludes `.github/**`; `.gitignore` adds `electron-app/node_modules/`
  + `electron-app/dist/`.
- `?v=`: `version.js`(14), `db.js`(33), `ar.js`(8), `pharmacy-dashboard.js`(21), `reports.js`(28), `patient.js`(14),
  `pos.js`(83). **`main.js` changed → rebuild required** (the release workflow does it). README section 8 + version.

### 1.4.8
*Ships the whole Settings redesign — Phase 1 (navigation + search), Phase 2 (setup health, Overview, error deep
links, folder check) and Phase 3 (below). **`main.js` + `preload.js` changed in Phase 2 → REBUILD REQUIRED.**
`README.md` (the user guide) and `PHARMACY-SOP.md` updated to the new Settings names.*

**Phase 3 — one receipt page; Email that can actually be set up**
- **Receipt pages merged.** Header/footer messages moved from Business Details to **Printing → Receipt Design**,
  under their existing on/off switches, beside the live preview. The **logo stays in Business Details** — it's
  branding, also used on name badges (`pos.js`, `print.js`; stored in localStorage `pharmacy_logo_data`, not
  Config); Receipt Design shows the current logo with a "Change logo →" deep link. Business Details' save no
  longer writes `receipt_header_msg`/`receipt_footer_msg` (it would have read the removed textareas).
- **BUG FIXED — the Receipt Design "live preview" never showed your header/footer.** It always rendered canned
  text ("Free delivery available!" / "Thank you for choosing our pharmacy! Follow us on social media."), whatever
  was saved. Now it uses the typed text and **mirrors `print.js` exactly**: printed as-is (line breaks are NOT
  kept), and a blank footer prints "Thank you for choosing <pharmacy name>!" (the help text under the box says
  so). Textareas now trigger preview updates (the listeners only covered `select`/`input`).
- **Email:** the method dropdown is now **"Send from your email account (SMTP) — recommended"** / **"Not set up —
  can't send automatically"**. Resend/SendGrid/Brevo are no longer offered (they need `worker_url`, which has no
  field) — shown only if already selected, labelled "can't send from this version", with a warning in the API
  section; `API_HINTS`/`API_GUIDES` removed. `email.js` still supports them, untouched.
- **Quick setup** buttons — Gmail / Outlook.com / Microsoft 365 / Other — fill host/port/encryption, switch the
  method to SMTP and show that provider's tips (Gmail: App Password steps). **They live in the always-visible
  Email Method box** — first placed inside the SMTP section, but that section is hidden exactly when a pharmacy
  most needs them ("Not set up"). Same reason the "SMTP server & password" search entry points at `#er-service`.
  A saved account shows its provider's tips on load, only while SMTP is selected.
- ⚠ **The Microsoft wording is a caution, not verified against current policy**: the tips say Microsoft has
  been switching off password sign-in for other apps and M365 needs SMTP AUTH allowed by IT. If Outlook/M365
  users report sign-in failures on Send Test Email, that's the likely cause — Gmail + App Password is the
  known-good path.
- "Not set up" shows a warning that automatic reports and sign-offs can't be sent. **Send Test Email refuses on
  "Not set up"** — the mailto branch does `window.open(mailto…, '_self')`, which would hand the POS window over.
- Search: header/footer entries now point at Receipt Design; new "Gmail / Outlook email setup" entry.
  63 entries, every target verified to exist in its render function.
- Verified in a browser run: v1.4.8 everywhere; Business Details has no header/footer boxes, still saves
  (header text kept), its link lands on + flashes `#rc-header-msg`; Receipt Design prefilled, preview shows the
  real header + blank-footer default with the canned text gone, live on typing, header switch hides it, Save
  writes both keys, logo link flashes the upload box; Email on "Not set up" offers only two methods, shows the
  warning + visible Gmail button, Test refused with `window.open` never called; Gmail → smtp + `smtp.gmail.com`
  587 STARTTLS + tips + focus on username, saved, tips re-shown on reopen; legacy `resend` shown labelled with
  the warning and flagged by SettingsHealth; search "footer"/"gmail" land on + flash the right fields (Gmail
  button visible while not set up); zero console errors. One fix from that run: provider tips only while SMTP
  is selected.
- Version **1.4.8** (`js/version.js`, `electron-app/package.json`); `?v=`: `settings.js`(60), `style.css`(10),
  `version.js`(13).

**Phase 2 — setup health, Overview page, error deep links, folder check**
**⚠ `main.js` + `preload.js` changed (two new IPC handlers) → REBUILD REQUIRED.** Copying `js/` alone gives the
Overview/badges/links, but not the folder check or 📂 Open (both degrade gracefully: "Set", no Open button).
- **New `js/utils/settings-health.js`** (loaded right after `audit.js`):
  - **`SettingsHealth.check()`** → `[{ tab, level, msg, field }]`. `warn` = silently failing: pharmacy name missing,
    no staff with a License #, WinRx not connected (desktop), McKesson Account #/Customer # missing when a login is
    entered, email can't send (`mailto`, incomplete SMTP, or Resend/SendGrid/Brevo with no `worker_url`), nobody
    receives sign-offs, sign-off/BTC folder unset, nightly backup off / on-with-no-folder, **a set folder that no
    longer exists or can't be written**. `setup` = optional: Clover, McKesson login, receipt printer, WinRx inbox.
    Folder checks cached ~60 s (`checkFolder(p, { fresh })`) so clicking around doesn't hit the disk.
  - **`SettingsLink`** — `linkify(text, field?)` turns the first "Settings → …" phrase in a message into a link
    (HTML-escaped; plain text for Cashiers, who can't open Settings); `go(tab, field)` opens Settings there, **holding
    an in-progress POS cart first** (same as auto-lock) and closing popups; `alertOrGo(text)` replaces `alert()` with
    "…Open that setting now?". One document-level click listener handles every `[data-settings-tab]` link.
- **Settings opens on 🏠 Overview** (`_renderHome`): banner ("⚠ N things need attention" / "✓ Nothing needs
  attention"), each problem with **Fix →** (opens the page and flashes the field; "🔒 Ask an Admin" where locked),
  a tile per group (✓ All set / ⚠ N need attention / ○ N not set up), optional features collapsed, search tip.
- **Sidebar badges** (`_refreshHealth` → `_applyBadges`): ⚠ N on pages and group headings for `warn`, a grey • on
  pages with only `setup` (group headings never show `setup`, so an unused feature doesn't shout). Re-checked on
  every page open and on **`config-changed`** — `config.js` `_saveAll` now fires that event on every save.
  Listener removed in `detach()` (+ `_detached` guard for in-flight checks).
- **POS "⚙ Settings ⚠ N"** (`_refreshSettingsBadge`) — `warn` only, Managers/Admins only; hover lists them.
- **Errors that now link to the fix:** sign-off warnings (folder → `#fd-shift`, recipients → `#er-signoff`), POS
  status bar (`_setStatus(type, msg, field)` linkifies any "Settings →"; BTC → `#fd-btc`), Clover-not-set-up in
  the payment modal, WinRx pickup upload failure (`#fd-doc`; also stopped it naming the setting twice), Email test
  errors, Reports invoice download + report-email errors, and the three McKesson `alert()`s → `alertOrGo`.
- **`window.App = { navigate, current }`** exposed from `app.js` (was private) so `SettingsLink.go` can navigate.
- **Save Folders:** each set folder is really checked — ✓ Folder found / ⚠ Folder not found (drive or OneDrive
  disconnected?) / ⚠ path is a file / ⚠ POS isn't allowed to save there; re-checked 600 ms after typing or Browse.
  **📂 Open** per row (also on folders a Manager can't edit — it's read-only).
- **`main.js`:** `check-folder` → `fs.promises.stat` + a **real test write** of a zero-byte `.pos-write-test-*`
  file, then deletes it (on Windows `access(W_OK)` ignores folder ACLs); every step times out at 4 s because a
  disconnected network/OneDrive path can hang. `open-folder` → **directories only** before `shell.openPath`
  (which would otherwise launch a *file* typed into Settings). `preload.js`: `checkFolder`, `openFolder`.
- Verified: the real `main.js` handler code run in Node with Electron stubbed — missing → ENOENT, file → not a
  folder, good → writable, chmod-500 folder → EACCES/not writable, **no probe file left behind**, Open refused for
  a file / missing / empty path and `shell.openPath` reached only for the real folder. Browser run: POS "⚙ Settings
  ⚠ 7" + tooltip on a fresh install; Settings lands on Overview (7 issues, tiles, 3 optional); sidebar badges;
  Fix → lands on + flashes `#fd-shift`; Save Folders statuses with a stubbed checker (found / not allowed / not
  found), Open on a missing folder reports it, badge re-computed after Save; Email test error links to
  `#er-service`; deep link from the POS **held the cart** and closed the popup; both sign-off warning links
  land on the right fields; `alertOrGo` → `#mk-account`; Cashier gets plain text and no badge; zero console
  errors. Two fixes from that run: dropped the "→" appended after link text (read as another path step), and
  kept folder-name casing ("BTC", not "btc").
- `?v=`: `settings-health.js`(2, new), `style.css`(9), `config.js`(6), `app.js`(10), `checklists.js`(8),
  `pos.js`(82), `settings.js`(57), `reports.js`(27).

**Phase 1 — Settings navigation rebuilt**
**Reported: "setting navigation is really tough to find settings."** Agreed with the user first (proposal, then
"where would the paths be?", then go). The old 17 tabs were grouped by *code module*, so things hid under names that
didn't match: Clover pairing + the WinRx inbox folder under **API Credentials**, the opening/closing sign-off folder +
recipients under **BTC Records**, pharmacist License # buried in the Staff edit popup, WinRx called "SQL Connection".
- **8 task-based groups** (`SETTINGS_NAV`): 🏪 My Pharmacy · 👥 Staff & Pharmacists · 💳 Card Terminal ·
  🔗 WinRx & McKesson · 🛒 Products & Checkout · 🖨️ Printing · 📧 Email & Reports · 📁 Folders & Backup, + About & Updates.
  One-page groups render as a single row; others get a heading with indented pages.
- **Search box** finds individual *settings*, not just pages (`SETTINGS_SEARCH`, 61 entries). Picking a result (or
  Enter) opens the page, scrolls to the field, **flashes and focuses it** (`_highlight` polls ≤2 s because several
  pages render async). All 61 `sel` targets verified to exist in their render functions.
- **Breadcrumb + one-line "what this page is for"** above every page (`#settings-intro`).
- **API Credentials split** → `_renderClover` (Card Terminal) + `_renderMcKesson` (McKesson Login); markup/handlers
  copied verbatim. The Clover "Local Pay Service URL" used to be saved by the tab's shared Save button, which no longer
  exists → now saves on `change`.
- **All four folder paths on one page** — new `_renderFolders` (**Save Folders**): WinRx inbox (`doc_folder_path`),
  BTC (`btc_records_folder`), sign-offs (`shift_records_folder`), nightly backup (`auto_backup_folder`), each with
  what-goes-here text and a live ✓ Set / ⚠ Not set status stating the consequence. **Permissions preserved:** the inbox
  and backup folders were Admin-only before, so Managers see them disabled and Save never writes them.
  `_renderBtcFolder` deleted. Dropped its claim that "monthly subfolders are created automatically" — false since
  commit `5872e3f` (`save-pdf-file` writes straight into the folder).
- **Backup & Restore** no longer has its own folder field (one place per setting): shows the path read-only with a
  "Change in Save Folders →" link; Save/Back Up Now read the folder from Config.
- **Email & Reports** gained **Opening & Closing Sign-offs** recipients (`shift_records_recipients`, was on the BTC
  tab). The existing "Shift Reports" field relabelled **Shift Cash Reports** to stop the two being confused.
- **Cross-page links** via `data-goto` / `data-goto-field` (delegated). `render(params)` now honours
  `{ tab, field }`; `SETTINGS_TAB_ALIASES` maps old ids `api`→`clover`, `btcfolder`→`folders`.
- ⚙ button on the POS top bar now reads **⚙ Settings**.
- **~25 messages across 9 files** rewritten from "Settings → API Credentials / BTC Records / Records / Email Reports"
  to the new names — including the 1.4.7 checklist warnings, which named a "Records" tab that never existed.
- **Found, not fixed — Email "Worker URL" is a dead end.** Resend/SendGrid/Brevo require `worker_url`, which has **no
  field anywhere** in Settings (read in `email.js`, `mckesson.js`, `pharmacy-dashboard.js`; never written). Only
  **SMTP** can send from the desktop app. The error now says so honestly instead of pointing at a tab. Phase 3 plan:
  hide the three options + add a Gmail/Outlook SMTP preset. `pharmacy-dashboard.js`'s identical message only fires
  when WinRx isn't connected → now says "WinRx is not connected → WinRx & McKesson → WinRx Connection".
- Catalog page's "CORS note … configure a CORS proxy in API Credentials" now shows **only in browser mode** — desktop
  SOAP goes through Node (`electronAPI.mckessonSoap`), and no proxy setting ever existed.
- Verified in a browser run: nav/intro render, search (clover → 4 hits, "path" → all 4 folders, no-match hint),
  Enter opens Card Terminal + flashes/focuses the IP field, Save Folders live status + save, Backup shows the folder
  and its link lands on + flashes `#fd-backup`, sign-off recipients save, old deep links alias correctly; as Manager
  → staff/clover/mckesson/backup locked, inbox + backup folders read-only (2 Browse buttons, not 4); **Reports
  untouched** (200px nav, no search, no `settings-v2`); zero console errors.
- Phases 2 and 3 followed in the same release — see above.
- `?v=` bumped: `style.css`(7), `checklists.js`(7), `pharmacy-dashboard.js`(20), `mckesson.js`(12), `clover.js`(6),
  `email.js`(5), `pos.js`(81), `settings.js`(56), `reports.js`(26). `scheduler.js` comment-only, not bumped.
  **`main.js`/`preload.js` untouched.**

### 1.4.7

*Ships everything below. **1.4.6 was never built or released** — it only ever existed on this branch —
so both parts go out together as 1.4.7. Nothing on any PC reports 1.4.6.*


**Part 2 — reported from the floor: "not capturing shift open/close, not getting any emails."**
The saved PDFs told the story: last `OPEN_` was 2026-08-11, last `CLOSE_` was 2026-08-05, and it was
2026-09-10. So it worked, then stopped dead. Three separate faults:

- **ROOT CAUSE — a shift left OPEN silently switches both checklists off, forever.**
  `_showShiftModal()` branches on `DB.getActiveShift()`: if a shift is open you get the *active shift*
  modal, so the **Open Shift flow — and with it the SOD checklist — never runs again**. And the EOD
  checklist only fires from *closing* a shift. So one un-closed shift kills BOTH records indefinitely.
  It was invisible because **the indicator showed only the time** — `Shift · 09:00` looks completely
  normal on a shift that has been open for a month (`_showActiveShiftModal` likewise showed
  `Opened 09:00`, and a `742h 22m` duration that reads as noise). Reproduced exactly: inserted an
  OPEN shift dated 2026-08-11 and the old UI showed nothing wrong.
  Fixes in `pos.js`: new **`_shiftAgeDays()`**; the indicator turns **red** and reads
  **"Shift open since Aug 11 (30d)"**; `_showActiveShiftModal` gets a red stale banner, a dated
  "Opened", and a `30d 22h` duration; new **`_checkStaleShift()`** runs on POS load and nags
  once per day (localStorage `pos_stale_shift_nag`) offering to close it.
  `db.js`: **`openShift` now refuses to stack a second OPEN shift** (returns the existing id —
  `getActiveShift` only ever returns the newest, so a second one would orphan the first and its EOD
  sign-off could never be filed). Added **`DB.getStaleShifts()`**.
  **NB: deliberately NOT auto-closing stale shifts** — closing requires a counted cash drawer, and
  fabricating that would corrupt the reconciliation. Staff must close it.
- **Email failures were completely invisible.** `_saveAndEmail` ended with
  `EmailAPI.send({...}).catch(()=>{})` — every error swallowed — and if **no recipient was configured
  it didn't even attempt a send and said nothing**. Either way the modal showed a green "✓ Saved".
  Now `_saveAndEmail` returns `{ pdfPath, pdfNote, emailNote, ok }` and the modal prints exactly what
  did and didn't happen ("No email recipients set (Settings → Records → Shift Sign-Off Records)",
  "Email failed: Worker URL not configured…"). **The sign-off still saves to the log either way** —
  only the reporting changed.
- **`email_service` defaults to `'mailto'`, which cannot send unattended — and would have hijacked
  the POS.** `EmailAPI.send`'s mailto branch calls `window.open(mailto…, '_self')`, i.e. it navigates
  the renderer away from the running app mid-shift. `_saveAndEmail` now refuses that branch and reports
  it instead. **If they never picked a service in Settings → Email Reports, this alone explains
  "no emails".**
- **PDF filenames were stamped in UTC, so evening closings were filed under the NEXT day.**
  `now.toISOString()` → a 17:02 PDT close on Jul 30 was written as `CLOSE_2026-07-31-00-02-00.pdf`.
  Visible right in their folder: that file, and `CLOSE_2026-08-01-00-00-42.pdf` (actually Jul 31).
  Roughly every close after ~5 PM local was misdated. Now built from `getFullYear/getMonth/getDate` +
  local h/m/s. **The DB was always correct** (`addShiftChecklist` uses `localISOStr()`); only the
  filename lied.
- Verified in a real browser run: reproduced the 30-day open shift → red indicator + nag text, stale
  banner, close-shift → EOD checklist appeared, both email-failure branches reported (and `window.open`
  confirmed NOT called), `openShift` double-call returned the same id with one OPEN row, and the
  filename came out local (`CLOSE_2026-09-10-07-27-16`) vs UTC (`…-14-27-19`).
- `?v=` bumped again: `db.js`(32), `checklists.js`(6), `pos.js`(80).

**Part 1 — Opening & Closing log viewer (original 1.4.6 work):**
- **Opening / Closing (SOD & EOD) logs were write-only — you could file a checklist but never read one back.**
  `DB.getShiftChecklists()` existed and was exported, but **nothing in the app ever called it**. Completed
  sign-offs went into `shift_checklists` + a PDF on disk and then vanished from the UI: no way to review,
  reprint, or show an inspector a past record. Fixed with a new **Reports → Opening & Closing Logs** tab
  (`reports.js` `_renderChecklistLogs`).
  - Table per record: date/time, SOD/EOD badge, completed-by + role, RPh counter-sign + CPBC #,
    items checked `n/total` (flags **incomplete**), cold-chain readings with an **EXCURSION** badge,
    sign-off method (PIN-verified / attestation), notes, **View**.
  - **View** re-renders the record exactly as filed and prints it (hidden-iframe print → Save as PDF).
  - **Missing-sign-off detector:** any day with sales or an opened shift is a trading day and needs BOTH an
    opening and a closing record; gaps are listed in a red banner (PODSA s.23.9). Days with no trading are
    not flagged.
  - Date range + Today / This Month / All Time, and **CSV export** (incl. temps + excursion + PDF path).
- **You can now file a checklist on demand.** Previously `Checklists.show()` was reachable *only* from
  shift open / shift close, so "Skip for now" — or simply not using the shift feature — meant that day's
  regulatory record could never be created. The new tab has **▶ Run Opening Checklist** / **▶ Run Closing
  Checklist** buttons that open the same modal any time.
- **`checklists.js` refactor:** the printable HTML builder is split out as **`Checklists.buildHtml(kind, data,
  {date})`** — pure, works from the stored `data` blob alone, so the viewer reprints an old record with its
  ORIGINAL date rather than today's. `_saveAndEmail` now returns the saved PDF path and `show()` stamps it
  onto the row via new **`DB.setShiftChecklistPdf`** (`pdf_path` was a column nothing ever wrote).
  New DB helpers: `getShiftChecklistsAll`, `getShiftChecklist`, `setShiftChecklistPdf`.
- **CRASH FIX — the BTC / Controlled Log tab rendered blank.** `_renderBtcLog` had a stray dead block
  (`if (!logs.length) {...}`) sitting in the *method* body just after the `renderTable` closure ended, where
  `logs` is not in scope. Non-strict script → **`ReferenceError: logs is not defined`**, thrown *before*
  `content.innerHTML` was ever assigned, so the whole tab was empty every time. Block deleted.
- **Gotcha found — the "Sign as" pharmacist picker is empty unless a staff member has a CPBC license #.**
  `checklists.js` selects pharmacists with `p.license_number || p.role === 'PHARMACIST'`, but **there is no
  PHARMACIST role in this app** (roles are ADMIN / MANAGER / CASHIER only — see `Auth.roleLabel` and the
  Settings → Staff dropdown). So `license_number` is the *only* thing that makes someone appear. With it
  blank the dropdown shows just "Other / type manually…", which silently disables stored signatures and
  PIN sign-off and forces typed-name + attestation. **Fix is data, not code: set each pharmacist's
  License # in Settings → Staff.** Left the `role === 'PHARMACIST'` clause in place (harmless, forward-looking).
- Verified by actually running the front-end (static server + browser, no Electron): first-run setup, seeded
  records, tab render, gap banner, View/print modal, CSV export, and a full Complete & Save round-trip
  (row inserted, no errors; PDF/email correctly skipped with no `electronAPI`).
- Bumped `?v=` for `version.js`(11), `db.js`(31), `checklists.js`(5), `reports.js`(25).
  **`main.js`/`preload.js` untouched — but rebuild anyway so `app.asar` and `js/` stay in step.**

### 1.4.5
- **CRITICAL — an unlinked Clover refund CHARGED the customer instead of refunding them.**
  Reported from the floor: "I needed to refund $1, it pushed $1 to the device instead of -$1."
  Exactly right, and there were **two** faults in the same payload:
  1. **`amount` was positive.** Clover's SDK sends `setAmount(-Math.abs(amount))` for a manual refund.
  2. **`transactionType` was missing entirely.** This is the field the device switches on:
     `PAYMENT` = charge the card, `CREDIT` = refund it. With it absent the device defaults to
     **PAYMENT**, so the "refund" ran as a plain sale and took another $1 off the customer.
  The old payload sent **`action: 'MANUAL_REFUND'`** instead — but `PayIntent.action` is an Android
  **Intent action string** (`clover.intent.action.PAY`), *not* a transaction type, so the device ignored
  it. Fixed to `transactionType:'CREDIT'` + `amount: -Math.abs(amount)`, matching
  `CloverConnector.manualRefund()`.
- **The two refund paths differ in sign — don't "normalise" them:**
  - **Linked** (`REFUND_REQUEST`, when the sale stored a `clover_payment_id`): amount **positive**,
    `paymentId` required, `orderId` optional. This path was already correct.
  - **Manual/unlinked** (`TX_START` + `transactionType:'CREDIT'`): amount **negative**.
  `FINISH_OK` now reports `Math.abs(credit.amount)` so callers don't have to care which path ran.
- **Sale path deliberately untouched.** It still sends `action:'SALE'` with no `transactionType`;
  that works because the device defaults to `PAYMENT`. Adding an explicit `transactionType:'PAYMENT'`
  would be more correct but risks a working money path for no behavioural gain — leave it unless
  something breaks.
- **Combined with 1.4.4:** an unlinked refund previously charged the customer, *then* stalled 90s and
  told staff to refund manually. Worst case the customer was down the refund amount and staff refunded
  by hand on top. Anyone who ran an unlinked refund on ≤1.4.4 should reconcile those transactions.

### 1.4.4
- **CRITICAL — Clover manual refund could refund the customer TWICE.** `server.js` `handleMessage`
  opened `case 'FINISH_OK'` with `if (!pendingSale) break;`. A **MANUAL_REFUND** (unlinked — used when
  the original sale has no stored `clover_payment_id`) is started with **TX_START** and completes via
  **FINISH_OK carrying a `credit` object**; only LINKED refunds come back as `REFUND_RESPONSE`
  (which was handled). So the device really did refund the card, the bridge kept waiting, the 90s timer
  fired → `504 TIMEOUT` + `CANCEL_PAYMENT`, and `pos.js` showed *"Card terminal error … process card
  refund manually on Clover"* — inviting staff to refund an already-refunded customer.
  Fixed: `FINISH_OK` now resolves `pendingRefund` first (from `payload.credit`), then falls through to
  the sale path unchanged.
- **Refund paths, for reference:** linked = `REFUND_REQUEST` → `REFUND_RESPONSE` (preferred, used when
  the sale stored a Clover payment id); manual/unlinked = `TX_START` `MANUAL_REFUND` → `FINISH_OK`
  + `credit`. Docs: "the ManualRefundResponse will have a Credit object".
- **Still open (NOT fixed — flagged only):** `pos.js` `_showPartialRefundModal` picks the card payment
  with `payments.find(...)`, so on a **split payment across two cards only the first is refunded** to the
  terminal; the remainder is silently left to staff. Also, a non-cancel Clover error still writes the
  refund record (deliberate — stops a terminal glitch losing paperwork).
- Version bumped to 1.4.4. **This build is installed MANUALLY on the POS PC** (dev machine is a Mac);
  the in-app updater still has no published GitHub release to find.

### 1.4.3
- **Version bumped to 1.4.3 so the built-in updater can actually fire.** Some machines had `js/`
  copied in manually, so they *report* 1.4.2 while their `app.asar` + Clover bridge are still the old
  build. Publishing a `v1.4.2` release would make `_semverGt('1.4.2','1.4.2')` → false → "You're up to
  date", and the Clover manual-entry fix would never reach the terminal. Releasing as **v1.4.3** gets
  those mislabelled installs back onto the normal update path.
- **Updater asset matcher hardened.** `BUILD-WINDOWS.bat` emits **two** exes (NSIS `Pharmacy POS Setup
  <ver>.exe` *and* `PharmacyPOS-Portable.exe`). The old `find(a => a.name.endsWith('.exe'))` took
  whichever came first — if that was the portable, staff downloaded a standalone app that RUNS the new
  version **without upgrading the installed one**, leaving the old build in place and the update
  silently doing nothing. Now prefers `/setup/i`, then any non-portable exe, then falls back.
- **Reminder for releases: attach ONLY the Setup exe** (belt and braces with the matcher above).

**Publishing an update (developer task — these steps are deliberately NOT in the POS UI):**
1. Bump `js/version.js` + `electron-app/package.json` (keep in sync), bump `?v=` for edited `js/` files.
2. Windows: `cd electron-app && BUILD-WINDOWS.bat` → `electron-app\dist\Pharmacy POS Setup <ver>.exe`.
3. GitHub → Releases → Draft a new release → tag `v<ver>` → attach the **Setup** exe → Publish.
4. On each PC: Settings → Updates → Check for Updates → Download → run installer (NSIS `oneClick`).
   NB: the updater is a **notifier**, not an auto-updater — it opens the browser, a human runs the .exe.
   With **zero** releases published the GitHub API 404s; that's normal, not a fault.

### 1.4.2
- **Clover manual (keyed) card entry FIXED — the terminal never showed the manual-entry screen.**
  Root cause: `cardEntryMethods` is **not** a simple 4-bit flag. It is three masks OR'd together
  (clover-android-sdk `Intents.java`):
  `bits 0-3` base methods (mag=1 chip=2 tap=4 **manual=8**) | `bits 8-11` **KIOSK-mode** mask
  (mag=256 chip=512 tap=1024 **manual=2048**) | `bit 15` `KIOSK_MODE_CARD_ENTRY_MASK_SUPPLIED` (32768).
  Network Pay Display runs the device in **customer-facing kiosk mode**, so it reads the KIOSK mask —
  and if bit 15 is absent it **discards the whole mask** and falls back to its own defaults
  (swipe/chip/tap, no manual). `pos.js` was sending bare `8` for manual / `15` for normal → ignored.
  Correct values: **MANUAL 34824**, **DEFAULT 34567**, **ALL 36623**.
  - `pos.js` now sends `CloverAPI.CARD_ENTRY.MANUAL` / `.ALL` instead of `8` / `15`
    (also `_runCloverPayment` default param + the two "enter card number" message checks).
  - `js/api/clover.js` exports **`CloverAPI.CARD_ENTRY`** = { DEFAULT, MANUAL, ALL } — single source of truth.
  - `clover-local-pay/server.js`: constants rebuilt from the real bit math (the old MAG/ICC/NFC/DEFAULT/ALL
    all carried manual's kiosk bit 2048 and lacked their own 256/512/1024 — old `ALL` 34831 literally meant
    "all four normally, but **manual only** in kiosk mode"). Added **`normalizeCardEntry()`** so a bare base
    value from an older renderer is upgraded to a kiosk-valid mask instead of silently failing. TX_START log
    now prints the effective value + `manual ON/off`.
  - Removed **`allowManualCardEntry`** from `transactionSettings` — **no such field exists**; manual entry is
    controlled *only* through `cardEntryMethods`. (Real PayIntent field is `isAllowManualCardEntryOnMFD`.)
- **If the screen still doesn't appear after this build**, the remaining causes are device-side, not code:
  (a) manual entry not enabled in **Setup → Payments** on the terminal; (b) the option sits behind
  **"More Options"** on the customer screen; (c) merchant not boarded for keyed / card-not-present.
  Check `[clover] TX_START … cardEntryMethods:34824 (… manual ON)` in the log to confirm the app's half is right.
- NB: `transactionSettings.disablePrinting` is **also not a real field** (the SDK maps it to
  `cloverShouldHandleReceipts`, inverted). Left as-is — `disableReceiptSelection: true` is what actually
  suppresses the receipt prompt today, so behaviour is unchanged. Revisit only if the prompt reappears.
- `BUILD-WINDOWS.bat` no longer prints a hardcoded (stale) installer filename.
- **Settings → Updates cleaned up:** removed the developer "How to publish an update" block (staff
  shouldn't see "bump js/version.js"); the tab is now just version + Check for Updates + Download.
  Also fixed the check itself — GitHub returns **404 when a repo has no releases yet**, which the old
  code threw as a red "GitHub API returned 404" error (the intended "No releases published yet" branch
  was unreachable). 404 now reports normally. Repo is public; 404 = nothing published yet.
  **Publishing an update is a developer task — the steps live here in CLAUDE.md, not in the POS UI:**
  bump `js/version.js` + `electron-app/package.json` → `BUILD-WINDOWS.bat` → GitHub → Releases →
  Draft a new release → tag `v<version>` → attach `Pharmacy POS Setup <version>.exe` → Publish.

### 1.4.1
- **AR correctness + interactivity batch (refines 1.4.0 AR):**
  - **Per-Rx reconciliation:** AR now computes billed/paid/owing **per prescription** (`getPosRxPaidByRx`
    groups POS RX line-item dollars by Rx#). Fixes the over-credit bug where the old `getPosPaidForPatient`
    subtracted whole-transaction payments (OTC + tax). Paid now = **Rx copay collected only**. Handles partial
    pay (billed $10 / collected $9 → $1 standing balance).
  - **Aging on the dashboard** (was drill-in only) + **clickable** aging tiles → filter the table to that bucket;
    KPI tiles clickable (Total/Accounts = clear filter, Largest = open that statement); CSV respects the drill-down.
  - **Statement = interactive control panel:** From/To **date range**, per-Rx **Pay** / **Write off** buttons
    (pre-targeted, amount pre-filled), header **+ Record payment**, and an editable **Payments & adjustments**
    list (Edit/Del, Admin-gated for write-offs). New `reports.js` `_showArRecordModal` + `_showArEntryEditModal`.
  - `db.js`: `getPosRxPaidAmount`, `getPosRxPaidByRx`, `getArEntry/updateArEntry/deleteArEntry`,
    `getInventoryValuation` (retail), `getTotalCollectedInRange`.
- **Accounts Payable: decided NOT to build** — suppliers (McKesson etc.) **auto-debit from the bank**, so there's
  no due-date/payment tracking to manage; the accountant reconciles payables from the bank statement. Revisit only
  if a supplier moves to invoice-on-terms.

### 1.4.0
- **Brand Kit + UI refresh (token-based):** `css/style.css` `:root` reworked to a brand palette
  (green `#1e4031` primary, warm `#f4f3ee` bg, red `#c62f25`, amber `#e9a93c`), larger radius, softer
  shadows, focus rings. **Real checkbox fix**: the global `input{width:100%}` was stretching checkboxes
  → now `input:not([type=checkbox])…` + a dedicated 16px `accent-color` rule. `app.js` `applyBrandKit(kit)`
  sets CSS vars + a global `window.BRAND_KIT` (so print builders can read colours synchronously); legacy
  `applyThemeColour` kept. Settings → Pharmacy Details → **Brand Kit** (Background + Color 1/2/3 swatches,
  live preview, reset). Stored in Config `brand_kit` (JSON). Old single `theme_colour` picker removed.
- **Print-template theming:** name tags (brand header bar + border), shelf tags (name/price/border in brand),
  receipt + WinRx pickup doc headers in brand green — all via `window.BRAND_KIT`. NB: thermal printers are
  monochrome, so colour only shows on colour printers (name badges, the WinRx PDF).
- **Name tags now print thermal-style** (one badge per page `@page{size:WxH;margin:0}`, like shelf tags).
- **Accounts Receivable (Phases 1–3).** Model: **Owing = Σ REFILL.RECOPAY (WinRx, patient copay only —
  insurance never included) − (POS payments + manual ar_entries)**. WinRx records NO payments/balance, so
  the POS is the sole record of collection. Reconciliation is live-query (cache later if slow). Source of
  truth doc: `docs/winrx-ar-investigation.md`, plan in `docs/ar-ap-plan.md`.
  - `db.js`: `ar_entries` table (payment/write_off/correction/credit; method, reference, rx_number, reason,
    audit); `patients.ar_account_no` (+ `getNextArAccountNo` AR-0001, `setPatientArAccount`,
    `getPatientByArAccount`); `transaction_items.drug_name`; helpers `getPosPaidForPatient(asOf)`,
    `getArManualPaid(asOf)`, `getArEntryByReference`, `getArWriteOffs`, `getInventoryValuation` (RETAIL —
    no cost column), `getTotalCollectedInRange`.
  - `js/utils/ar.js`: `getPatientAR` (billed−paid, **Rx-targeted entries first then oldest-first**, aging,
    credit, as-of date), `getStatement` (privacy-safe `Rx #` ledger), `getAROutstandingAll` (dashboard),
    `getYearEndAR` (aging across owing patients as-of fiscal year-end).
  - WinRx: new `/getAllBilled` route in `main.js` (grouped `SUM(RECOPAY)`, Cutoff + AsOf) +
    `PharmacyDashboardAPI.getAllBilled`. **main.js change → rebuild required.**
  - UI: Reports **Accounts Receivable** tab (KPIs, patient/PHN/acct **search**, **Billed-from** cutoff +
    **As-of** date, who-owes table, statement drill-in, CSV); Reports **Year-End (Accountant)** tab (AR aging
    + bad debt written off + inventory + sales/tax, CSV + print). Patient profile: reconciled AR summary,
    **Record Payment / Adjustment** modal (Admin-only write-off w/ reason, reference de-dup, **Apply to Rx#**
    picker), **Assign AR #** button.
  - **Open / not done:** Phase 4 (monthly statements, overdue reminders, credit limit), Phase 5 (Accounts
    Payable: supplier invoices + McKesson import), facility/payer accounts (deferred as a filter),
    inventory **cost** field (valuation is retail until added).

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
- Created CLAUDE.md (this file), README.md (full guide), SQL-SETUP.md.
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
