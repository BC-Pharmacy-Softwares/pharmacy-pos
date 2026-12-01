# Website copy — pharmaid.ca/pharmacy-pos

Replacement content for the product page. Written against **v2.1.22** (the live page was written
at 1.4.20). Section headings below match the existing page, so each block can be swapped in
place. Blockquoted lines are notes to the editor and are **not** page copy.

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

**Pharmacy POS 2.1.22**
Windows installer · about 79 MB · free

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

**Opening and closing**
Start-of-day and end-of-day checklists in the regulated form, including the cold-chain
temperature log, filed as a PDF and emailed automatically.

**Accounts receivable**
Charge accounts, per-prescription reconciliation, aging, statements and payment recording, all
from one calculation.

**Products and pricing**
Cost, selling price and live margin on every product card, in-house sale prices with start and
end dates, and categories, brands and tags you define yourself. Browse or search the whole
wholesaler catalogue with proper paging, and export what you are looking at.

**Ordering and receiving**
Wholesaler catalogue sync, order upload, invoice download and stock receiving, with shelf price
tags printed straight after.

**Reports**
Sales, tax, payment method, products, shifts and controlled-substance reports, plus opening and
closing logs, with daily and monthly summaries emailed on a schedule.

---

## What it works with

| | | |
|---|---|---|
| **WinRx** | Reads patients, prescriptions and billed fills directly from your dispensing system. Reading is all it needs: the connection can be read-only. The one feature that puts something *into* WinRx — the PDF receipt — is described below, and it is off until you set its folder. | Supported |
| **McKesson PharmaClik** | Catalogue, purchase order upload, invoice download and automatic stock receiving. | Supported |
| **Clover** | Integrated card payments and refunds over the local network: the amount is sent to the terminal, and the card details come back onto the receipt. | Supported |
| **Any card terminal** | Standalone mode: staff run the payment on whatever device the pharmacy already has and confirm the result at the till. | Supported |
| **Moneris** | Core Semi-Integrated support is built — connection, settings and a full exchange log — but Moneris does not publish the message format, so it has not been confirmed against a live terminal. Standalone mode is the recommended route today. | In testing |
| **PDF receipt in the patient's record** | The pickup receipt is saved as a PDF and attached to the patient's documents in WinRx, so it is on the record without being scanned. It needs a folder set and a login allowed to write that one table, and it has not yet been confirmed end to end on a live database. | In testing |
| **Receipt printers** | Thermal receipt printers for receipts and shelf tags; ordinary printers for A5 documents, records and name badges. | Supported |

---

## Records, privacy and safety

- Medication names are never shown to the customer. The cart, the customer display and the
  printed receipt show the prescription number only. The real drug name is kept for the internal
  records that legally require it.
- The database is encrypted at rest and stays on the pharmacy's own computer.
- Every user signs in with their own PIN, with lockout after repeated failures and roles
  separating cashiers, managers and administrators.
- The narcotic count book is locked separately. It is reached only through Settings, only by an
  administrator or a pharmacist — a staff member with a licence number on their record — and they
  re-enter their own PIN to open it. Both successful and refused attempts are written to the
  audit log.
- The narcotic ledger is append-only. Nothing is edited or deleted: a wrong entry is voided with
  a reason and a name, stays on the printed page struck through, and drops out of the balance.
- A physical count never silently overwrites the book. A count that disagrees is recorded as it
  was taken, and the balance only moves on a separate correction that needs a reason and a
  pharmacist — so the count and the correction both stay on the page afterwards.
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
2. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**. This
   appears because the app is not signed with a paid certificate.
3. The app installs with a Desktop and Start menu shortcut. Open Pharmacy POS and follow the
   first-time setup.

**Update a computer that already has it**

1. In the POS, go to **Settings → About & Updates**.
2. Click **Check for Updates**.
3. If an update is available, click **Download**. Your browser downloads the new installer.
4. Run the downloaded **Pharmacy POS Setup** file. It replaces the app and keeps all your data.
5. Reopen the app and check the version on the login screen.

"No releases published yet" means you already have the newest version.

---

## Footer line

Current version 2.1.22. Setting it up against a live WinRx database, a McKesson account or a card
terminal takes some configuration: see the [setup guide ↗](https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/blob/main/README.md).

---

## What changed since the live page (1.4.20 → 2.1.22)

For the editor — this is the reason each block above differs.

| Release | Page-visible change |
|---|---|
| 2.1.3 | **Narcotic & controlled perpetual inventory.** New feature card, new privacy bullets, new limitation. |
| 2.1.7 / 2.1.8 / 2.1.12 | The count book is PIN-gated, admin-or-pharmacist only, and lives inside Settings. The till no longer has its own Narcotics button, so the copy says "reached only through Settings". |
| 2.1.10 | WinRx only suggests drugs it has flagged narcotic or controlled. |
| 2.1.24 | **Inbound faxes are gone from the POS** — a standalone application does that job now. The feature card, the integration row, the privacy bullet and the limitation all came off the page. |
| 2.1.18 / 2.1.19 / 2.1.21 | The PDF receipt has one route (the old folder-drop was removed), its folder moved to Save Folders, and the attached PDF's page size was fixed. Still "In testing" — the folder had never been set on the pilot install. |
| 1.4.19 | Moneris and standalone terminal support — the Moneris row's wording is about the unpublished message format, not just "not yet confirmed". |
| 1.4.17 / 1.4.18 | Cost, margin, sale prices, categories, brands, tags, item numbers and catalogue paging. New feature card. |
| 1.4.14 / 1.4.15 | The till asks print / email / both / none instead of always printing. Not called out on the page. |
| — | **"Nothing is written back" had to go.** It was on the live WinRx row and is no longer true: the POS can file a receipt against a patient's record. The row now says reading is all it needs, and names the one feature that writes, off until its folder is set. |

