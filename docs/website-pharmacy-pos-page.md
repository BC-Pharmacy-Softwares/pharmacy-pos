# Website copy — pharmaid.ca/pharmacy-pos

Replacement content for the product page. Written against **v2.1.54**. The live page is still at
**2.1.22** and the previous revision of this file (2.1.22) was never applied to it, so everything
below is new to the site. Section headings match the existing page, so each block can be swapped
in place. Blockquoted lines are notes to the editor and are **not** page copy.

> **Fix first, before anything else.** The live page still carries a feature card and an
> integration row for **"Inbound faxes into WinRx"**. That feature was **deleted in 2.1.24** — the
> pharmacy runs a standalone fax application now. The page is currently advertising something the
> software does not do. Delete both, even if nothing else on this page gets updated today.

---

## Hero

**Eyebrow:** FREE PHARMACY SOFTWARE

**Title:** Pharmacy POS

A point-of-sale application built specifically for community pharmacy, not a retail till with a
pharmacy label on it. It sits alongside your dispensing software, prices and collects
prescriptions, keeps the records a pharmacy is required to keep — including a perpetual count
book for narcotics and controlled drugs — and handles the ordinary front-shop retail in the same
transaction.

It runs as a Windows desktop application on the till itself. Patient and sales data stay on that
machine in an encrypted local database rather than in someone else's cloud, and the app keeps
working through an internet outage: only the live prescription lookup needs the network.

---

## Download block (appears twice — top and bottom)

**Pharmacy POS 2.1.54**
Windows installer · about 80 MB · free

[Download for Windows] → https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases/latest
[All versions and what changed ↗] → https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases

> Keep both download buttons pointed at `/releases/latest` rather than a numbered file. The
> version number in the heading is the only thing that needs editing at each release.

---

## What it does

**Prescription pickup**
Scan the receipt barcode, pull the patient's billed fills, and take the copay. Allergy warnings
surface before the sale completes.

**Front shop retail**
OTC products, custom items, barcode scanning, discounts, tax, split payments and partial refunds,
in the same cart as the prescriptions.

**Pharmacist sign-off**
Counselling is recorded against the pharmacist on duty, with licence number and a stored or
PIN-verified signature.

**Narcotic count book**
A perpetual inventory for narcotic and controlled drugs: a running balance per drug, every
movement recorded, blind physical counts, and a discrepancy that has to be signed off rather
than quietly absorbed. Printable register page, count sheet and reconciliation.

**Controlled substances**
Behind-the-counter and controlled items trigger the counselling prompt and are written to a
searchable log with a PDF record of every sale.

**Stock counting on a handheld**
Count the shelves with an Android phone or PDA instead of a clipboard. Pair it by scanning a QR
code on the till — no accounts, no cloud — and it talks to the POS over your own Wi-Fi on an
encrypted connection. Scan a barcode to look a product up, record a count, edit a product or
receive an order, and print shelf tags from where you are standing.

**Online shop, kept in step**
If you sell online, the POS and the website stop being two jobs. Choose which products are
listed, and their price, stock figure and photograph go out automatically; paid orders come back
in as ordinary sales, counted in your reports and taken off the shelf like any other. Remove a
product and the listing comes down with it.

**Opening and closing**
Start-of-day and end-of-day checklists in the regulated form, including the cold-chain
temperature log, filed as a PDF and emailed automatically.

**Accounts receivable**
Charge accounts, per-prescription reconciliation, aging, statements and payment recording, all
from one calculation.

**Products and pricing**
Cost, selling price and live margin on every product card, in-house sale prices with start and
end dates, and categories, brands and tags you define yourself. Add a photograph to any product,
crop and rotate it in place, and work through a whole shelf of them in one pass. Browse or search
the entire wholesaler catalogue with proper paging, and export what you are looking at.

**Ordering and receiving**
Wholesaler catalogue sync, order upload, invoice download and stock receiving, with shelf price
tags printed straight after.

**Reports**
Sales, tax, payment method, products, shifts and controlled-substance reports, plus opening and
closing logs, with daily and monthly summaries emailed on a schedule.

> **Removed from this list:** the "Inbound faxes into WinRx" card. Gone from the software in
> 2.1.24.

---

## What it works with

| | | |
|---|---|---|
| **WinRx** | Reads patients, prescriptions and billed fills directly from your dispensing system. Reading is all it needs: the connection can be read-only. The one feature that puts something *into* WinRx — the PDF receipt — is described below, and it is off until you set its folder. | Supported |
| **McKesson PharmaClik** | Catalogue, purchase order upload, invoice download and automatic stock receiving. | Supported |
| **Clover** | Integrated card payments and refunds over the local network: the amount is sent to the terminal, and the card details come back onto the receipt. | Supported |
| **Any card terminal** | Standalone mode: staff run the payment on whatever device the pharmacy already has and confirm the result at the till. | Supported |
| **Android handheld** | A phone or PDA on the staff Wi-Fi, paired by QR code, for shelf counts, lookups, receiving and shelf tags. No iPhone or iPad app. | Supported |
| **Your online shop** | Two-way: paid orders arrive as sales, and prices, stock and product photographs go out. Each product is opted in individually. | Supported |
| **Moneris** | Core Semi-Integrated support is built — connection, settings and a full exchange log — but Moneris does not publish the message format, so it has not been confirmed against a live terminal. Standalone mode is the recommended route today. | In testing |
| **PDF receipt in the patient's record** | The pickup receipt is saved as a PDF and attached to the patient's documents in WinRx, so it is on the record without being scanned. It needs a folder set and a login allowed to write that one table, and it has not yet been confirmed end to end on a live database. | In testing |
| **Google local listings** | Writes the two files Google Merchant Center needs to show your shelf stock as "in stock nearby" on Search and Maps, and uploads them on a schedule. Opt in per category; prescription, behind-the-counter and controlled items are never sent. Products are reaching Merchant Center; the listings are not live yet. | In testing |
| **Receipt printers** | Thermal receipt printers for receipts and shelf tags; ordinary printers for A5 documents, records and name badges. | Supported |

> The fax row is deleted. Note the WinRx row no longer says "nothing is written back" — it names
> the one feature that writes, and says it is off until its folder is set.

---

## Records, privacy and safety

- Medication names are never shown to the customer. The cart, the customer display and the
  printed receipt show the prescription number only. The real drug name is kept for the internal
  records that legally require it.
- The database is encrypted at rest and stays on the pharmacy's own computer.
- Every user signs in with their own PIN, with lockout after repeated failures and roles
  separating cashiers, managers and administrators.
- A handheld is paired by scanning a QR code shown on the till, which is good for two minutes,
  and the device's session lasts an hour. The connection between the handheld and the POS is
  encrypted and stays on your own network; nothing goes to us, and no patient information is
  sent to the handheld at all.
- The narcotic count book is locked separately. It is reached only through Settings, only by an
  administrator or a pharmacist — a staff member with a licence number on their record — and they
  re-enter their own PIN to open it. Both successful and refused attempts are written to the
  audit log.
- The narcotic ledger is append-only. Nothing is edited or deleted: a wrong entry is voided with
  a reason and a name, stays on the printed page struck through, and drops out of the balance.
- A physical count never silently overwrites the book. A count that disagrees is recorded as it
  was taken, and the balance only moves on a separate correction that needs a reason and a
  pharmacist — so the count and the correction both stay on the page afterwards.
- Dispensing comes out of WinRx on a button somebody presses, so the POS says plainly when that
  import is overdue rather than showing a balance that quietly reads high.
- Nothing is published to your website or to Google unless you have ticked it. Prescription,
  behind-the-counter, narcotic and controlled products are refused on top of that, whatever is
  ticked.
- Automatic nightly backups to a folder of your choosing: a network drive, an external disk or a
  synced cloud folder.
- Regulatory records are kept as PDFs as well as in the database, so an inspector can be shown a
  signed document, not a screen.

---

## What you need to run it

- A Windows PC at the till.
- WinRx on the same network, if you want live prescription lookup.
- A McKesson account, if you want catalogue and ordering.
- A card terminal: a Clover device for the integrated path, or any terminal in standalone mode.
- An Android phone or PDA on the same Wi-Fi, if you want to count stock away from the till.
- An email account, if you want the automatic daily reports and sign-off copies.

Everything above is optional except Windows itself. The POS runs without a dispensing system,
without a wholesaler account and without a card terminal; you simply lose the features that
depend on them.

---

## Honest limitations

- Prescription lookup works with WinRx. Other dispensing systems are not supported today;
  connecting one would mean new work.
- Ordering works with McKesson. Other wholesalers are not yet integrated.
- Clover is the only card terminal confirmed against real hardware. Moneris is built but
  unconfirmed; any other terminal runs in standalone mode, where staff confirm the result.
- The handheld app is **Android only**. There is no iPhone or iPad version, and the app is
  installed from a link rather than from the Play Store.
- Google local listings are **not finished**. The POS writes and uploads the files Google asks
  for, and products are reaching Merchant Center, but the listings are not live yet. Getting
  there also needs a verified Google Business Profile with a matching store code and a published
  photograph for every product, and Google applies its healthcare rules to pharmacy stock.
- There is no drug interaction or therapy checking. That is the dispensing system's job, and this
  application does not duplicate or replace it.
- The narcotic count book is your inventory record. It does not file anything with Health Canada
  and it does not replace the narcotic binder or the dispense report you print from WinRx.
- Attaching the pickup receipt to a patient's WinRx record is new. It needs a folder set and a
  write permission on one table, and it has not been confirmed end to end on a live database yet.
- Built for Canadian community pharmacy, with the record-keeping and tax handling that implies.

---

## Getting it

**Install on a new computer**

1. Download the installer and double-click it.
2. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.
3. The app installs with a Desktop and Start menu shortcut. Open Pharmacy POS and follow the
   first-time setup.

> Step 2 appears while the installer is unsigned. Code signing is wired into the release build
> and switches on as soon as a certificate is in place; when it is, delete step 2 and renumber.
> Do not promise it is signed before checking a release.

**Update a computer that already has it**

1. In the POS, go to **Settings → About & Updates**.
2. Click **Check for Updates**.
3. If an update is available, click **Download**. Your browser downloads the new installer.
4. Run the downloaded **Pharmacy POS Setup** file. It replaces the app and keeps all your data.
5. Reopen the app and check the version on the login screen.

"No releases published yet" means you already have the newest version.

---

## Footer line

Current version 2.1.54. Setting it up against a live WinRx database, a McKesson account or a card
terminal takes some configuration: see the [setup guide ↗](https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/blob/main/README.md).

---

## What changed since the live page (1.4.20 → 2.1.54)

For the editor — this is the reason each block above differs. The live page has never been
updated past 1.4.20, so this covers everything.

| Release | Page-visible change |
|---|---|
| 2.1.3 | **Narcotic & controlled perpetual inventory.** Feature card, privacy bullets, limitation. |
| 2.1.7 / 2.1.8 / 2.1.12 | The count book is PIN-gated, admin-or-pharmacist only, and lives inside Settings. The till has no Narcotics button, so the copy says "reached only through Settings". |
| 2.1.10 | WinRx only suggests drugs it has flagged narcotic or controlled. |
| **2.1.24** | **Inbound faxes are gone from the POS** — a standalone application does that job now. **The live page still advertises this. Remove the feature card and the integration row.** |
| 2.1.18 / 2.1.19 / 2.1.21 | The PDF receipt has one route, its folder moved to Save Folders, and the attached PDF's page size was fixed. Still "In testing". |
| 2.1.27 | The POS warns when the WinRx dispense import is overdue, because until it runs every narcotic balance reads high. New privacy/safety bullet. |
| 2.1.40–2.1.46 | **Online shop sync.** Orders in as sales, prices and stock out, product photographs out, and the website can trigger a sync itself. New feature card and integration row. |
| 2.1.42 | **Handheld stock counting** on Android, paired by QR. New feature card, integration row, privacy bullet, requirement and limitation. It was never on the page at all. |
| 2.1.43 / 2.1.45 | Product bulk actions and the bulk photo review — rotate, crop, compare, save. Folded into the Products card. |
| 2.1.23 / 2.1.47–2.1.54 | **Google local listings**, including the daily SFTP upload and the product feed. Added as "In testing" with a plain limitation: files are going up, listings are not live. |
| 1.4.19 | Moneris and standalone terminal support. |
| 1.4.17 / 1.4.18 | Cost, margin, sale prices, categories, brands, tags, item numbers, catalogue paging. |
| — | **"Nothing is written back" had to go.** No longer true: the POS can file a receipt against a patient's record. |
| — | Version and file size: 1.4.20 → **2.1.54**, about 80 MB. |
