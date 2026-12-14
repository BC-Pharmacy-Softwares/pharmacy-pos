# Pharmacy POS — Complete User & Setup Guide

A point-of-sale system for pharmacies. It rings up prescriptions and OTC products,
takes payments, keeps compliance records, tracks patient accounts, talks to WinRx and
McKesson, and prints receipts, shelf tags, and reports — all from one Windows app.

> The installed version is shown on the login screen and at the
> top-right of Settings. Check it before reporting a problem.
>
> **Download the latest installer:**
> [github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases/latest](https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases/latest)

---

## Table of Contents

1. [What This POS Does](#1-what-this-pos-does)
2. [Installing on a New Computer](#2-installing-on-a-new-computer)
3. [First-Time Setup (First Launch)](#3-first-time-setup-first-launch)
4. [Settings — What to Enter & Where](#4-settings--what-to-enter--where)
5. [Daily Use](#5-daily-use)
6. [Taking Payments](#6-taking-payments)
7. [Prescriptions & Controlled Items (BTC)](#7-prescriptions--controlled-items-btc)
8. [Narcotic & Controlled Inventory](#8-narcotic--controlled-inventory)
9. [Patient Accounts (Accounts Receivable)](#9-patient-accounts-accounts-receivable)
10. [Refunds & Voids](#10-refunds--voids)
11. [Shift Checklists (Opening & End of Day)](#11-shift-checklists-opening--end-of-day)
12. [McKesson — Ordering & Receiving](#12-mckesson--ordering--receiving)
13. [Google Local Listings](#13-google-local-listings)
14. [Reports & Automated Emails](#14-reports--automated-emails)
15. [Shelf Tags & Name Tags](#15-shelf-tags--name-tags)
16. [Backup & Data Security](#16-backup--data-security)
17. [Updating the App](#17-updating-the-app)
18. [Paths & Numbers Cheat-Sheet](#18-paths--numbers-cheat-sheet)
19. [Troubleshooting](#19-troubleshooting)

---

## 1. What This POS Does

| Area | What it does |
|------|--------------|
| **Sales** | Scan Rx barcodes or OTC products, manual entry, custom items, discounts, quantity steppers |
| **Patients** | Auto-links the patient from a scanned Rx (via WinRx), shows allergy warnings |
| **Payments** | Cash (with 5¢ rounding), Clover, Moneris Core (beta), standalone terminals, Clover manual card entry, insurance, patient account, split payments |
| **Accounts** | Tracks what each patient owes vs. paid, with statements, aging, and write-offs |
| **Compliance** | Pharmacist sign-off + counselling, BTC/controlled logging, PODSA opening & closing checklists |
| **Inventory** | Tracks stock for linked products, low-stock alerts, receiving, and a separate narcotic perpetual register |
| **WinRx** | Looks up patients and Rx. Files pickup receipt PDFs in WinRx when document attachment is configured. |
| **McKesson** | Catalog sync, order upload, invoice download & auto-receive |
| **Reports** | Sales, tax, methods, products, shifts, BTC log, accounts receivable, year-end — printable, emailed, CSV |
| **Printing** | Receipts, shelf price tags, staff name badges |
| **Back office** | Nightly backups, manual export and restore, opt-in Google Local Listings, update checks |

### PharmAid POS PDA for Android

Open **Settings → Products & Checkout → Handheld Inventory → Install the
Android app** on the Windows POS and scan the download QR with the phone's
camera. Open the installed app and choose **Help & setup** for the on-device
guide. To pair, sign in to Windows POS as an Admin, choose the staff-network
address, and scan a fresh **Show pairing QR** code from inside the app.

| PDA action | What it does |
|---|---|
| **Product lookup** | Finds an eligible barcode in the till's synced catalogue or custom products, and opens the product screen. An unused barcode can be added as a custom product. |
| **Home grid** *(2.1.57)* | Receive stock · Stock count · Adjustment · Price check · Print labels · Shelf location · Low stock · Returns · Activity. The five that need a product scan for one first and land straight on that job. |
| **Product screen** *(2.1.56)* | Price, in stock, reorder point, unit cost, gross margin, shelf location, last received, units sold in the last 30 days, last counted, and the recent stock movements. |
| **Shelf count** | Sets POS stock to the total physically counted, recording the count against what the POS expected and applying the difference. |
| **Adjust stock** *(2.1.56)* | Records damage, expiry, loss or theft, a supplier return, stock found on the shelf, a customer return, or a manual correction. Units are entered as a positive figure; the reason decides the direction. |
| **Low stock** *(2.1.56)* | Everything at or below its reorder point. Tap a line to open that product. |
| **Add to order** *(2.1.59)* | Scan a product and say how many units are needed. The line appears at the top of Reports → Order Suggestions on the Windows POS, where it is reviewed and sent to the wholesaler. |
| **Activity** *(2.1.57)* | Every stock movement across the shop in the last 30 days — sales, deliveries, counts and adjustments, newest first. |

**Not on the handheld yet:** purchase orders, expiry checks and recalls. The POS
keeps no purchase order, expiry date or lot number, so there is nothing behind
those tiles to show; they arrive with the records, not before.
| **Receive order** | Adds the confirmed delivery quantities to front-shop POS stock. Review the whole batch before posting. |
| **Shelf tags / price stickers** | Sends a label batch to **Settings → Printing → Shelf Tags** on the Windows till for review and printing. |

Every stock change the handheld makes is recorded in the POS stock ledger
against the paired administrator, and shows on the product card in
**Settings → Products** as well as on the phone (see section 4j).

The WinRx drug inventory is maintained separately. The PDA receives into the POS
database, and the WinRx drug connection is read-only. See the
[PharmAid POS PDA guide](android-handheld/README.md).

### Product bulk actions

On the Windows POS Products page, check individual rows or choose **Select visible**,
then select a **Bulk action** and click **Apply**. You can sync eligible products
to the website, add eligible products to the existing Google inventory feed,
review OpenAI photo previews, or delete custom products after confirmation.
Google picks up the written feed files using its configured import. Individual
Google selections are added to the category selections already in Settings.

### Website shop

In the Windows POS, an admin can open **Settings → Products & Checkout → Website shop**,
enter the shop URL and sync key, then click **Sync now** to run a cycle and see
the result. The optional automatic schedule runs every five minutes while open.
Use one POS database as the shop's inventory source.

Under **Products**, use **Sync to shop** on a product card or select rows and choose
**Sync selected to shop**. New listings arrive as drafts. Publish them in the
website admin after adding a description and photo. To hide listings, clear the
flag or choose **Remove selected from shop**. The change takes effect on the next
successful sync. Restricted and prescription items are excluded, including
catalog items with a DIN because the catalog lacks a reliable Rx / OTC field.

The POS imports and acknowledges paid orders before sending stock. Imported sales
appear under the **ONLINE** payment method in sales and tax reporting. Website-only
items are recorded without a stock change. The website admin handles online refunds.

**Product photos.** A photo added from the PharmAid POS PDA is sent with the product
and becomes the listing's main image. The POS sends a fingerprint of each photo with
every sync and uploads the picture itself only when the website says it does not have
it, so an unchanged photo costs nothing. Changing or rotating a photo replaces it on
the website at the next sync; removing it in the POS removes it from the website.
Photos staff add in the website admin are kept and shown after the POS one. A photo
that will not upload is counted in the sync result (*"3 photos uploaded, 1 failed"*)
and is retried on the next sync — it never fails the rest of the sync.

**Starting a sync from the website.** While the POS is open it checks in with the
website every 30 seconds, which is what the website admin reads as *POS online*.
Pressing **Sync now** in the website admin runs a full cycle on the POS within about
half a minute. The check-in runs whether or not the five-minute schedule is switched
on, and a check-in that cannot reach the website changes nothing at the till — the
Website shop page is the only place it is reported.

### Review or survey QR on printed receipts

Open **Settings → Printing → Receipt Design** and upload a QR image under
**Printed footer image**. Enter your caption in **Footer message**, review
the preview, then click **Save Receipt Settings**. Use **Remove image** and
save to stop printing it.

### Patient privacy

Medication names are **never shown on screen or on the customer receipt**. The cart,
customer display, and printed receipt all show `Rx #60004` instead of the drug name.
The real name is kept internally and appears only where the law requires it — the
BTC/controlled log and the internal WinRx pick-up document.

Patients also never see drug cost or markup — only their copay and quantity.

---

## 2. Installing on a New Computer

You only need **one file**: `Pharmacy POS Setup <version>.exe` (the installer). Download the
newest one from
[the releases page](https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases/latest) —
take the **Setup** exe, not the Portable one (the portable build runs the new version without
upgrading the installed one).

### Steps
1. Copy the installer to the new PC (USB or network share)
2. Double-click it
3. If Windows shows **"Windows protected your PC"** → click **More info → Run anyway**
   (This is normal — the app isn't code-signed with a paid certificate. It is safe.)
4. The app installs and creates a **Desktop** and **Start menu** shortcut
5. Launch **Pharmacy POS**

> **Everything is bundled** — no Node.js, no separate Clover service, no extra files needed.

> The build also produces `PharmacyPOS-Portable.exe`. That one **runs** the app without
> installing it — useful for testing, but it does **not** upgrade an existing install.
> For a normal install or update, always use the **Setup** exe.

### What gets installed where

| Item | Location |
|------|----------|
| App program files | `C:\Users\<you>\AppData\Local\Programs\Pharmacy POS\` |
| Your data (database, settings) | `C:\Users\<you>\AppData\Roaming\pharmacy-pos\` |

> Your data lives in AppData\Roaming and is **never touched by updates** — reinstalling
> or updating never erases it.

---

## 3. First-Time Setup (First Launch)

On first launch the app shows a **setup screen**:

1. **Admin Name** — e.g. your name or "Manager"
2. **PIN** — 4–8 digits (this is your login)
3. **Confirm PIN**
4. **Config passphrase** — 6+ characters

Click **Create Admin & Continue**. You're now logged in as Admin.

> **Important:** after creating the admin, **close and reopen the app once** before
> entering settings. Configure everything in the fresh session.

Next, go through **Settings** (gear icon) and fill in each section below.

### Security behaviour

- **Auto-lock** after 5 minutes idle. Any cart in progress is held and offered back on return.
- **5 wrong PINs** locks the pad for 30 seconds.
- PINs are stored hashed (bcrypt) — never in plain text, never in the audit log.

---

## 4. Settings — What to Enter & Where

Open **⚙ Settings** (top-right). It opens on **🏠 Overview**, which lists anything that
needs attention — each with a **Fix →** button that takes you straight to the right field —
plus a tile for every section. A **⚠** on the Settings button, and ⚠ badges in the sidebar,
mean something is quietly not working (records not being saved, email not sending, backups
off…). A grey **○ / •** only means an optional feature isn't set up yet.

**Can't find something?** Type it into **Search settings** at the top left — for example
*printer*, *logo*, *PIN*, *clover* or *backup* — and pick the result.

| Section | Pages |
|---------|-------|
| 🏪 **My Pharmacy** | Business Details & Branding · Date & Time · Screens |
| 👥 **Staff & Pharmacists** *(Admin)* | Staff, PINs, License #, signatures |
| 💳 **Card Terminal** *(Admin)* | Which terminal you use (Clover, Moneris, or any standalone terminal) and its setup |
| 🔗 **WinRx & McKesson** | WinRx Connection · McKesson Login *(Admin)* · Catalog Sync |
| 🛒 **Products & Checkout** | Products · Quick Action Buttons · Barcode Scanning |
| 🖨️ **Printing** | Receipt Printer · Receipt Design · Shelf Tags · Name Tags |
| 📧 **Email & Reports** | Email account, report recipients, automatic reports |
| 📁 **Folders & Backup** | Save Folders · Backup & Restore *(Admin)* |
| ℹ️ **About & Updates** | Version and updates |

**Cashiers** cannot open Settings at all. **Managers** see everything, but Staff & Pharmacists,
Card Terminal, McKesson Login and Backup & Restore are **Admin only** (so are the WinRx inbox
and backup folders on Save Folders — Managers see those read-only).

> Error messages elsewhere in the app that name a setting (e.g. *"Settings → Card Terminal"*)
> are clickable for Managers and Admins — they open that setting directly.

### 4a. My Pharmacy → Business Details & Branding
The basics that appear on receipts and reports.

| Field | Example |
|-------|---------|
| Pharmacy Name | Your pharmacy name |
| Branch Code | `A` (prints as `Rx# 60004-A`) |
| Phone, Fax, Email, Website | Your contact info |
| Address, City, Province, Postal | Your location |
| GST Registration Number | Your CRA GST # |
| PST Registration Number | If applicable |
| **Tax Rates** | GST % and PST % — turn each on/off and set the rate |
| **Logo** | Upload a PNG/JPG (printed on receipts and name badges) |
| **Brand Kit** | Background + three brand colours, with live preview and reset |

> **Brand Kit** replaces the old single "App Colour Theme" picker. It re-colours the
> whole app plus name badges, shelf tags, and document headers. Thermal receipt printers
> are monochrome, so colour only appears on colour printers, such as when printing name badges.

### 4b. Printing → Receipt Design
Everything about how receipts print, on one page.

- **Paper width**: 58 / 72 / 80 mm
- **Font** style & size, **separator** style (dashed/solid/stars)
- **Receipt title** (e.g. "RECEIPT")
- **Header and footer messages** (e.g. "Free delivery!" / "Thank you!"), each with an on/off switch
- Toggles: show logo, patient name, PHN, Rx number, DIN, tax breakdown, staff name
- A **live preview** updates as you type

The logo itself is uploaded under **My Pharmacy → Business Details & Branding**, because it
is also used on name badges.

### 4c. WinRx & McKesson → WinRx Connection — *desktop only*
Connects the POS to your WinRx database for patient/Rx lookup.

| Field | Example |
|-------|---------|
| Server | `SERVER-PC\SQLEXPRESS` or `192.168.1.50` |
| Database | `winrxdata` |
| Username | `pos_user` (a read-only SQL login — see note) |
| Password | the SQL login's password |

Click **Test Connection** → should say Connected → **Save**.

> **Creating the SQL login:** See **`SQL-SETUP.md`** for step-by-step instructions
> (a read-only `db_datareader` login on the WinRx database). Hand it to your IT admin.

### 4d. WinRx & McKesson → McKesson Login *(Admin only)*

**McKesson PharmaClik** — for catalog, ordering, and receiving:

| Field | Where to find it | Example |
|-------|-----------------|---------|
| Username | Your PharmaClik web services login | `rph@yourpharmacy.ca` |
| Password | Your PharmaClik web services password | •••••• |
| **Account #** | WinRx → Supplier → **Acct#** (used for orders) | `123456` |
| **Customer #** | WinRx → Supplier → **Customer#** (used for invoices & catalog) | `1234567` |

> ⚠️ **Two different numbers!** Orders use Account#, invoices & catalog use Customer#.
> Both are on your WinRx supplier screen. Swapping them causes "Invalid User Type".

### 4e. Card Terminal *(Admin only)*

Start by choosing **which terminal takes card payments at this till** (since v1.4.19):

| Choice | What it means |
|--------|---------------|
| **Clover** | The POS sends the amount to the Clover device and waits for approval. Set up below. |
| **Moneris Core (Semi-Integrated)** | V400c / V400m countertop terminal over Ethernet, USB or Wi-Fi. **Beta** — see below. |
| **Standalone terminal (any brand)** | Works with *any* terminal. The POS does not talk to it: staff key the amount into the terminal, the customer pays, staff confirm **Approved** in the POS. Nothing to set up. |
| **No card terminal** | Debit / Credit / Manual Card Entry are hidden at the till. |

**Standalone terminal.** At the till choose Debit or Credit → **Add Payment** → run the amount on the
terminal → click **✓ Approved — record payment** only once the terminal shows APPROVED. Card type,
last 4 digits and auth code are optional and print on the receipt. For a refund the POS asks you to
refund the card on the terminal and saves the record once you confirm. Card totals in the POS
reports are what staff confirmed — compare them with the terminal's own batch report at close.

**Moneris Core — Semi-Integrated (Beta).** On the terminal: switch on Semi-Integrated integration,
note the **Listening Port**, and give the terminal a **static IP address** on the same network as
the POS computer. In the POS enter the terminal IP, the port and a till ID, then **Test connection**
(this takes no payment). Moneris does not publish the message format the terminal expects — it comes
with your integration package from Moneris — so the request and reply layout are boxes under
**Message format**, not something built in. Fill them in from that document, run a small test sale,
and open the **Terminal log** (`terminal.log`, card numbers removed) to see exactly what the terminal
replied. If the terminal approves a card but the POS cannot read the reply, the till offers
**Terminal shows APPROVED — record it** so the customer is never charged twice. Until the format is
confirmed, use **Standalone terminal** with the same device.

**Clover — Network Pay Display** (when Clover is the chosen terminal):

| Field | Where to find it | Example |
|-------|-----------------|---------|
| Clover Device IP | On the Clover device: Network Pay Display screen | `192.168.0.155` |
| Device Port | Usually default | `12345` |
| POS Station Name | Any name (matters only with multiple tills) | `PharmacyPOS` |
| Service Port | Default | `3001` |

Click **Save Clover Device** → the payment bridge restarts automatically →
click **Pair with Device** → a 4-digit code appears in the POS → type it on the Clover.

You only pair **once**. The POS reconnects by itself whenever the Clover comes back — after a
night asleep, a restart or a Wi-Fi drop — and since v2.1.70 the pairing survives app updates too.

> **Give the Clover a fixed IP address.** The POS finds it by IP, and a router can hand out a
> different one overnight. In the router, add a **DHCP reservation** for the Clover.

**Card terminal log.** Further down the same page is the path to `clover-bridge.log`, with an
**📂 Open folder** button. It records everything the terminal sends back. If a card problem
ever needs looking at, this file is the first thing to send — card numbers are removed from it
automatically, so it is safe to share.

### 4f. Folders & Backup → Save Folders
Every folder the POS saves into, on one page. Use **📁 Browse** rather than typing the path.
Each folder shows **✓ Folder found**, or a warning if it's missing (e.g. a disconnected drive
or OneDrive) or the POS isn't allowed to save there. **📂 Open** shows it in File Explorer.

| Folder | What goes there | Example |
|--------|-----------------|---------|
| PDF Receipt | The folder WinRx opens patient documents from. Each Rx pick-up receipt is written here and attached to the patient. | `D:\WinRX\pdf` |
| BTC / Schedule II Records | One PDF per BTC / controlled sale | `C:\Pharmacy Records\BTC` |
| Opening & Closing Sign-offs | `OPEN_…` / `CLOSE_…` checklist PDFs | `C:\Pharmacy Records\Shift` |
| Google Local Listings Feed *(Admin)* | The two files Google reads — what goes in them is chosen under Products & Checkout → Google Local Listings (see section 13) | `C:\Pharmacy\GoogleFeed` |
| Nightly Backup *(Admin)* | Daily database backup (schedule: Backup & Restore) | `D:\PharmacyBackups` |

Each folder must already exist. PDFs are written **directly into it** — no subfolders.

### 4g. Printing → Receipt Printer — *desktop only*
Select your 80mm thermal printer from the dropdown → **Save** → **Test Print**.
When selected, receipts print silently (no dialog). With no printer selected, Windows shows
a print dialog for every sale.

**After a sale** — what happens once a sale is complete:

| Option | Behaviour |
|--------|-----------|
| **Ask** *(default)* | Shows the Print / Email / Both / None prompt (see section 6). Prints anyway after 15 seconds if nobody chooses. |
| **Always print, don't ask** | Prints immediately, no prompt |
| **Never print automatically** | Nothing prints; staff reprint from **📋 Find Paid Receipt** if asked |

Refunds always print regardless of this setting.

### 4h. Staff & Pharmacists *(Admin only)*
Add staff with their own PIN and role:

- **Cashier** — POS only, no Settings
- **Manager** — all settings except Staff & Pharmacists, Card Terminal, McKesson Login, Backup & Restore
- **Admin** — everything

Per-staff fields worth filling in:

- **Designation / Title** and **License #** — printed on name badges and RPh sign-offs. A pharmacist only
  appears in the sign-off **Sign as** list once their **License #** is filled in
- **Stored signature** — draw it once; it's then stamped on sign-offs automatically
- **Sign-off mode** — `PIN` (re-enter your login PIN to sign) or `Tick` (attestation only)
- **Checklist defaults** — routine checklist items to pre-tick for this person

> Regulatory, PODSA, pharmacist-only, and temperature items **never** pre-tick,
> regardless of defaults.

### 4i. Email & Reports
The POS sends email through **your own email account (SMTP)** — the only method that sends
automatically. Under **Quick setup**, pick **Gmail**, **Outlook.com** or **Microsoft 365** to
fill in the server details, then enter your address and password and click **Send Test Email**.

> **Gmail:** use an **App Password**, not your normal password. Google Account → Security →
> turn on **2-Step Verification** → **App passwords** → create one → paste the 16-character code.
>
> **Outlook / Microsoft 365:** Microsoft has been switching off password sign-in for other apps.
> If the test email fails with a sign-in error, the account may not allow it — Gmail is simplest.

- SMTP Host, Port, Encryption, Username, Password, From/Reply-To
- **Recipients** for each report — including **Opening & Closing Sign-offs**
- **Automated Reports**: enable Daily and/or Monthly, set send time, pick which
  report sections to include (Sales, Methods, Tax, Products, BTC, Low Stock)

> Automated reports only send **while the app is running**. If the PC is off at the
> scheduled time, that day's email is skipped.

### 4j. Catalog Sync, Products, Quick Action Buttons, Barcode Scanning
- **Catalog Sync** — pull the McKesson product catalogue (Sync via SOAP API)
- **Products** — add/edit products, prices, stock, low-stock threshold, **Schedule flag**
- **Quick Action Buttons** — custom buttons on the POS screen
- **Barcode Scanning** — how Rx barcodes are parsed (ProPharm, Positec, WinRx, Generic)

#### Stock movements *(since 2.1.55)*

Every change to a front-shop product's on-hand figure is now recorded, so **Qty on
Hand** always has a movement behind it. Open a product on the Products page and
expand **Stock movements** to see when, what, how much, the figure afterwards, the
reason and who did it.

Movements post themselves from the screen that causes them — a sale at the till, a
received McKesson invoice, a handheld receipt or shelf count, a website order. What
you post by hand on the product card is the rest:

| Adjustment | Use it for |
|---|---|
| **Damaged** | Broken, crushed or otherwise unsellable |
| **Expired** | Taken off the shelf past its date |
| **Loss or theft** | Shrinkage |
| **Returned to supplier** | Sent back to the wholesaler |
| **Found on shelf** | Stock that was there but not on the books |
| **Customer return** | A returned item put back on sale |
| **Manual correction** | Anything else — a reason is required |

Enter the number of units as a **positive** figure; the adjustment type decides
whether stock goes up or down. An adjustment is posted the moment you press
**Post** — it does not wait for Save, because a movement is its own record.

Typing a new figure straight into **Qty on Hand** still works and is recorded as a
manual correction for the difference. A shelf count records what was counted and
what the book said, then applies the difference as a separate line, so the variance
is still readable afterwards.

Stock on the shelf when you upgrade to 2.1.55 is written in as an **opening
balance**, so the history explains the figure from the first day rather than from
the first adjustment.

> Narcotic and controlled stock is **not** kept here — it has its own count book
> with stricter rules (see section 8).

---

### 4k. My Pharmacy → Screens — *desktop only*

How this till opens. Both switches apply straight away as well as at the next launch.

| Setting | What it does |
|---|---|
| **Open the POS full screen** | The POS fills the monitor on launch. **Press F11 at any time to leave or return to full screen** — worth knowing on a till that also runs WinRx, because the Windows taskbar is hidden while full screen is on. |
| **Open the customer display on a second screen** | The customer display opens by itself, full screen, on the monitor facing the customer. |

**With only one monitor nothing opens by itself**, and the customer display keeps its old
behaviour: the **👁** button on the till opens it in a window. A full-screen customer display
on a single-monitor till would simply cover the POS.

The **👁** button and the automatic second screen open the *same* window — pressing it while
the customer display is already up brings that one to the front instead of opening a second
copy.

---

## 5. Daily Use

### Starting the day
1. Launch **Pharmacy POS** → log in with your PIN
2. If you use an integrated card terminal, check its status in the top bar
3. Click **Shift** → open a shift and enter the opening cash float
4. Complete the **Opening Checklist** when it appears (see section 11)

### Ringing up a sale
| Action | How |
|--------|-----|
| Scan an Rx | Scan the barcode — patient auto-links, copay fills in |
| Scan an OTC product | Scan the UPC |
| Add manually | Quick Actions → Manual OTC / Manual Rx / Custom Items |
| Change quantity | **−/+** on the cart line (OTC only; Rx stays 1 = one copay) |
| Correct a price | Click the price on the cart line |
| Link a patient | Top bar → Patient (F2) |
| Apply a discount | **% Discount** (whole cart or one item, with reason) |
| Park a sale | **⏸ Hold** — give it a label, resume later from **Held Carts** |
| Print an estimate | **📄 Quote** — items and totals, no payment taken |
| Remove last item | Press **ESC** |
| New transaction | Press **F1** |

If the patient has **allergies**, a yellow ⚠️ banner shows above the Charge button.

### Other tools on the POS screen
- **📋 Find Paid Receipt** — look up a transaction number to reprint or email the receipt
- **⏸ Held Carts** — resume anything parked earlier (the badge shows how many)
- **👁 Customer Display** — opens a second window facing the customer

### Keyboard shortcuts
- **F1** = new transaction
- **F2** = search patient
- **ESC** = remove last item
- At the receipt prompt: **P** print · **E** email · **B** both · **Enter** print · **Esc** none

---

## 6. Taking Payments

Click **Charge Patient**. Choose a method:

| Method | Behaviour |
|--------|-----------|
| **Cash** | Enter tendered amount → shows change (with 5¢ rounding) |
| **Debit / Credit** | Sends amount to the card terminal (Clover / Moneris) and waits for approval — or, with a standalone terminal, asks you to run the card and confirm |
| **Manual Card Entry** | Card-not-present — staff key the card number on the Clover device |
| **Insurance** | Records an insurance payment |
| **AR (Account)** | Charges to the patient's account (requires a linked patient) |
| **Split** | Add multiple payment lines until the total is covered |

### After the sale — the receipt prompt
For an Rx pickup the **pharmacist sign-off** screen comes first (counselling checklist +
signature). When WinRx document filing is configured, the app files a copy of the
receipt PDF in WinRx. The till then offers the customer receipt options:

> **How should they get the receipt?**
> **🖨 Print** · **✉ Email** · **📬 Both** · **✕ None**

- Press **P**, **E**, **B** or **Esc** — or just press **Enter** for Print.
- **If nobody chooses within 15 seconds it prints**, so a receipt is never missed.
- **Email** only appears when email is set up (Settings → Email & Reports).
- Afterwards the status bar says what happened: *Printed*, *Emailed to …*, or
  *Print failed — printer offline*.

You can turn the prompt off — Settings → **Printing → Receipt Printer → After a sale**
(see 4g). **Refunds always print** whichever option you pick.

### What's on a card receipt
A card payment prints the terminal's own details under the payment line — card type and
last 4 digits, entry method (Chip / Contactless / Manual entry), authorisation code,
reference and transaction numbers, and the EMV application label and AID where the
terminal supplies them. Only the **last 4 digits** are ever stored or printed.

> **Manual Card Entry** also has to be enabled on the terminal itself:
> **Setup → Payments** on the Clover device. On the customer screen the option may sit
> behind a **More Options** button. Your merchant account must also be approved for
> keyed / card-not-present transactions.

---

## 7. Prescriptions & Controlled Items (BTC)

### Marking a product as controlled
Settings → Products → edit the product → **Schedule / Dispensing Category**:
- **None** — regular product
- **🟡 BTC — Schedule II** — sold without Rx, patient name optional
- **🟠 Controlled BTC** — patient name **required**

**Products from the McKesson catalogue flag themselves.** The catalogue marks each item as
controlled, narcotic, or neither, and the POS now follows it: controlled items behave as
**Controlled BTC** (name required) and narcotics as **BTC**. You only need to set the category
by hand for your own custom products, or to override what the catalogue says.

### Selling a BTC item
When a BTC item is in the cart and you click Charge:
1. A **counselling popup** appears (before payment)
2. Tick the counselling checkboxes (must confirm counselled)
3. Optionally (or mandatorily for Controlled BTC) enter patient name + phone
4. Proceed to payment

Each BTC sale is logged and a PDF record is saved to your BTC folder.
View the full log: **Reports → BTC / Controlled Log** (searchable, running balance,
CSV export, with a "Record Stock Received" option for accountability).

---

## 8. Narcotic & Controlled Inventory

A perpetual count book for narcotic and controlled drugs: a running balance per drug, every
movement recorded, and a physical count that is reconciled rather than overwritten. It is separate
from ordinary stock on purpose — `Qty on hand` on a product card keeps working exactly as before,
and nothing here touches it.

Open **Settings → Products & Checkout → Narcotic Inventory**, then confirm with an
Admin or pharmacist PIN.

> **What this is and isn't.** The POS keeps the inventory record. It does not file anything with
> Health Canada and it does not replace the narcotic binder or the dispense report you print from
> WinRx — your opening and closing checklist still asks for those.

### Getting started — the Drug Register

**Nothing is counted until you say so.** A drug appears in the book because someone put it there,
never because the app guessed. Go to **📜 Drug Register → + Add a drug** and enter the drug name,
strength, unit (tablet, mL, patch…), DIN and class — **Narcotic**, **Controlled**,
**Targeted (benzodiazepine)** or **Behind-the-counter (Sch. II)**.

Two panels suggest what to add, and both are only suggestions:

| Suggestion source | What it offers |
|---|---|
| **WinRx** | Drugs from your dispensing history with WinRx DGTYPE N or C, most-dispensed first. |
| **McKesson catalogue** | Items the catalogue marks `C` (controlled) or `N` (narcotic, non-controlled). |

Then give each drug its opening balance: **📦 Receive & Adjust → ＋ Received**, with the quantity
you are holding today. Skip this and the book starts at zero, so the first dispense takes it
negative.

### Day to day — what posts itself

| Event | Posts |
|---|---|
| Selling a registered controlled item at the till | **Sold at till**, quantity out |
| Refunding one | Quantity back in |
| Receiving a McKesson invoice line for one | **Received**, quantity in |
| **🔄 WinRx Dispenses → import** | One **Dispensed (Rx)** entry per fill, and a reversal comes back in |

The WinRx import is safe to run as often as you like — it is keyed on the fill, so running it twice
cannot double-count. It also lists any drug you have dispensed that is **not** in the register,
which is how you find gaps. Run the import to capture dispenses even when the patient
had no copay and never checked out at the till. The app warns when you have never
imported or when the last successful import is more than seven days old.

Everything else you enter yourself on **📦 Receive & Adjust**: Received, Transfer in, Transfer out,
Loss / theft, Breakage / spill, Expired / destroyed, Returned to supplier. Anything leaving
the shelf without a patient behind it asks for a **reason and a pharmacist** — those are the entries
an inspector looks at first.

### Doing a physical count

**📏 Physical Count** lists the registered drugs with an empty box for each.

**The book figure is hidden while you type.** That is deliberate — a count you can already see the
answer to is not a count. (There is a toggle on the page, and the printed count sheet leaves the
quantity column blank for the same reason.)

Enter what you physically have and save. Then:

- **Count matches the book** — recorded, balance unchanged, drug marked counted today.
- **Count differs** — the count is still recorded, and a **discrepancy** is raised. It does not
  silently move the balance.

A discrepancy is resolved on **⚖️ Reconciliation**, and it needs a reason and a pharmacist. Only
then does the balance move, by a separate **Count adjustment** entry — so the count you took and the
correction you made both stay visible afterwards. You can restrict who may do this to Admins in
**Settings → Products & Checkout → Narcotic Inventory**, along with how often a count is due.

> **A shortage you suspect is loss or theft is not a counting error.** File it as **Loss / theft**,
> which is reportable to Health Canada within **10 days of discovery**. The POS records the
> inventory movement; making the report is still yours to do.

### Reading the book

- **📊 On Hand** — every registered drug with its balance, when it was last counted, and anything
  needing attention.
- **📖 Register Page** — one drug's full history with a running balance, printable as the page you
  file. A month page carries the opening balance forward.
- **⚖️ Reconciliation** — opening, received, dispensed, returned, loss, adjusted and closing for a
  date range, plus unresolved discrepancies and a loss/breakage/expiry list. Printable.

Nothing is ever edited or deleted. A wrong entry is **voided** — it stays on the page, struck
through, with who voided it and why.

### If a balance goes negative

A negative balance is always wrong: more has been recorded leaving than ever came in. It is flagged
on **On Hand**. Usually it means an opening balance was never entered, or a WinRx import was run
covering fills from before your first count. Add the missing receipt or opening balance.

---

## 9. Patient Accounts (Accounts Receivable)

For patients who pick up now and pay later.

**How the balance is worked out:** WinRx records what was **billed** (the patient copay
on each fill) but never records what was **collected** — so the POS is the only record of
payment.

> **Owing** = copay billed in WinRx − copay collected at the till − manual payments
> \+ anything else charged to the account

- **Charging to AR** (the 🧾 **AR (Account)** button at the till) collects nothing: the Rx
  copay stays owing, and any other items on that sale (OTC, tax) are added to the account.
  If a sale is split — part cash, part AR — only the AR part is owed.
- A copay is credited to the patient **whose prescription it is**, even when a family member
  paid for it or the sale wasn't linked to anyone.
- Every billed fill counts, however many a patient has.
- Money taken for an Rx that WinRx no longer bills (for example a reversed fill) becomes a
  **credit** on the account — it's never lost.
- Insurance is never included; only the patient's own portion.

### On a patient's profile
Patients screen → find the patient:

- **Balance summary** — billed, paid, owing, and any credit on account
- **Assign AR #** — gives the patient a friendly account number (`AR-0001`)
- **+ Record Payment / Adjustment** — for money that didn't come through the till
  (e-transfer, cheque, payment link). You can target a specific Rx, and a reference
  number prevents the same payment being entered twice.

At the till, choosing **🧾 AR (Account)** shows the patient's **current balance** before you
charge anything more to it.

### The dashboard
**Reports → Accounts Receivable**:

- Total outstanding, number of accounts, and **aging** (0–30 / 31–60 / 61–90 / 90+ days)
- Click any aging tile to filter the list to just those accounts
- Search by name, PHN, or account number
- **Billed from** — ignore fills before a cutoff date (useful when you first start using AR)
- **As of** — see what the balance *was* on a past date
- Click a patient for their **statement**: what they owe item by item — each Rx, and anything
  else charged to the account — with **Pay** and **Write off** buttons
- A patient billed in WinRx who has never been rung up at the POS shows by PHN — click them and
  they're loaded from WinRx automatically, so you can record payments for them
- CSV export respects whatever filter is active

> Statements show `Rx #60004`, never the medication name.

Write-offs are **Admin only** and require a reason. They appear in the year-end
report as bad debt.

---

## 10. Refunds & Voids

**History** (top bar) → find the transaction:
- **Void** — reverses a whole transaction (today's only, Admin). Does **not** touch the card terminal.
- **↩ Return** — partial refund: tick which items to return, give a reason → **Process Refund**.

### What happens on a Return
1. If the original sale was paid by card, the refund is sent to the **Clover terminal automatically**
2. The refund record is created
3. A refund receipt prints

Cancelling on the terminal aborts the whole thing — no record is created, nothing is refunded.

> **Split payments across two cards:** only the **first** card is refunded to the terminal.
> If a customer paid with two cards, refund the remainder on the Clover device yourself.

> **If the terminal reports an error**, the refund record is still saved so the paperwork isn't
> lost — but the money has *not* moved. Check the Clover device before refunding again, so the
> customer isn't refunded twice.

---

## 11. Shift Checklists (Opening & End of Day)

The checklists follow the **BC PODSA** regulatory form. Opening appears when you open a
shift; End of Day appears when you close it.

**What they capture:**
- Pharmacist on duty, assistant/tech, and the time
- Section-by-section regulatory items with the legal citation shown
- **Pharmacist-initial** fields on items that require them
- Yes/No items (narcotic count, wholesaler order received)
- **Cold-chain temperature log** — fridge and freezer, current/min/max. Required.
  Out-of-range readings automatically flag an excursion.
- Daily metrics (auto-filled at close, editable)
- Sign-off with name and **CPBC #**

**Who can complete it:** anyone — including a technician. The **pharmacist counter-signature
is the required gate**, and that attestation covers the pharmacist-only items.

**Signing:** pick your name from the **Sign as** list to auto-fill your name, CPBC #, and
stored signature. Depending on your sign-off mode you'll either re-enter your login PIN or
tick an attestation. A draw pad is always available as a fallback.

Each completed checklist is saved as a PDF to your Shift Records folder and emailed.

---

## 12. McKesson — Ordering & Receiving

### Catalog sync (get products)
Settings → **Catalog Sync** → **Sync via SOAP API**. Pulls the latest products,
prices, and item numbers. (Uses your Customer #.)

**Read the log when it finishes.** It reports what it actually imported, not just "done":

```
Parsed 1204 products from 1250 records.
  46 promotion (S) record(s) skipped — not products.
  Tax flags read: 890 GST (74%), 0 PST (0%), 0 both, 314 untaxed (26%).
```

Worth a glance each time. If it warns that **no product is GST-taxable**, or that almost
everything came back untaxed, stop and check before trusting the prices — it usually means the
file is not the *General and regular pricing* export. The log also notes whether GST and PST are
switched on in Settings → Taxes, so you can see what the till will actually charge.

### Placing an order
**Reports → Order Suggestions**:
1. POS suggests reorder quantities based on your sales
2. Adjust quantities / McKesson # if needed
3. Choose:
   - **↑ Upload to PharmaClik** — sends the order directly (uses Account #), or
   - **PharmaClik Order (.ord)** — downloads a file you upload in PharmaClik manually
4. After ordering, items are marked "ordered" (hidden 30 days)

### Receiving stock
**Reports → Order Suggestions → Receive Stock**:
- **⬇ Download Invoices** — pull new invoices (or by date range) → review screen shows
  matched items classified as OTC / BTC / Rx → **OTC + BTC pre-selected, Rx skipped**
  (Rx is managed in WinRx) → Receive → stock updates
- **Manual entry** — search a product, type the quantity received
- After receiving, a popup offers to **print shelf tags** for the received products

> If invoice download says "Invalid User Type", your Customer # is wrong or McKesson
> hasn't enabled invoice download for the web-services account.

---

## 13. Google Local Listings

Publishes the products you choose, and how many are on the shelf, so they can appear **free of
charge** on Google Search and Maps — the "in stock nearby" results. Google recognises each product
from its **barcode**, so no photographs or descriptions are needed. Nothing is published until you
tick a category.

**You need, before anything here will work:**

- A **Google Business Profile** for the pharmacy that is **claimed and verified**, with a **store
  code** set on it.
- A **Google Merchant Center** account.
- At least **50 identifiable products** in the store — Google's own minimum.
- Products with a real manufacturer barcode, a selling price, and a stock figure you keep up to date.

### 13a. Setting it up

1. **Folders & Backup → Save Folders → Google Local Listings Feed** — pick a folder for the two
   files the POS writes.
2. **Products & Checkout → Google Local Listings** — pick who submits your stock (see 13d), then
   enter your **store code**. It is the **Store code** field on Business Profile → Advanced
   settings, **not** the Business Profile ID on the same page — that long number is for Google
   support and is not a store code. If Store code is empty, type a short code of your own (for
   example `PILL4ME`) and save it there first. It must match exactly and **is case-sensitive**,
   and Google can take up to 24 hours to pass a new or changed code through. A Merchant Center
   ID is needed only on the data-provider route.
3. Tick the **categories** you want published. The list is the categories already on your products —
   set them on **Products** first if the list is empty.
4. **Save**, then **Build the feed now**. It reports how many products were written, out of how many
   it looked at, and the reason for every one it left out.
5. Tick **Rebuild the feed automatically every day** and set a time the till is switched on. Google
   asks for local inventory to be refreshed daily.

### 13b. What is published, and what never is

A product is sent only if it is in a ticked category **and** has all three of: a barcode
(GTIN or UPC), a selling price, and a stock figure. Anything missing one is **left out and
counted** — never guessed at. Google requires the availability you send to match the shelf, and a
wrong "in stock" sends a customer across town for nothing.

These are **never** published, whatever you tick:

| Never sent | Why |
|------------|-----|
| Anything behind the counter (BTC or controlled BTC) | Not a self-serve shelf product |
| Anything flagged narcotic or controlled | Same |
| **Anything that carries a DIN** | A Drug Identification Number means Health Canada licensed it as a **drug**, and Google will not take a drug — even an ordinary open-shelf one — from a pharmacy that is not accredited by LegitScript or NABP. On 2026-12-11 it refused four of ours on exactly this ground. Since v2.1.69 they are left out and counted rather than sent and disapproved. **This does not catch a natural health product with an NPN instead of a DIN** — see `docs/google-healthcare-appeal.md`. |
| Discontinued products | No longer stocked |
| Prescriptions | Rx never reaches the POS product list at all — it comes from WinRx |

**Prices never include tax**, which is what Google asks for in Canada, and are the same price the
till charges — including a running in-house sale.

> **A caution worth reading once.** Google's Healthcare & medicines rules for Canada are written
> around accredited **online** pharmacies and say nothing about a shop counter. Start with ordinary
> front-shop goods. Prescription opioid painkillers are prohibited outright and Google suspends an
> account for them **without warning**.

### 13c. How the file reaches Google

The POS writes two files to the configured feed folder.

| File | What it is | Which Merchant Center source reads it |
|------|-----------|----------------------------------------|
| `pos_inventory.txt` | How many of each are on the shelf. Columns depend on the route picked in 13d. | A **Local product inventory** data source — *not* a supplemental source — **or** Point of sale sources if a provider submits for you |
| `pos_products.txt` | The **product feed**: id, name, description, photo address, availability, price, brand, barcode, condition. Written only when a product photo address is set. | Product sources → Add product source (a **primary** source) |
| `pos_store.txt` | One row: your store code and its postal address | Point of sale sources, store data |

**The product feed is the one Google needs first.** A local inventory row says *how many of
product X are in this shop*; without a product source telling Google what product X **is**, there
is nothing for it to attach to. Google's local product data specification asks for **id, name,
description and a photograph** for everything sold in a store — a brand and a barcode for a new
product, a price, and a landing page **only** if you want "product page with in-store
availability". The POS has all of that except the **web address of each photo**, which is why
there is a **Product photo address** box on the settings page: fill in the pattern your website
serves photos at, and `pos_products.txt` is written alongside the inventory file. Substituted:
`{source}` and `{pid}` (the pair the website shop is sent photos under), `{hash16}` and `{hash}`
(the first 16 characters of the photo's hash, and all 64 — many hosts put it in the file name so
a changed photo gets a new address), `{id}`, `{gtin}` and `{sku}`. **Build the feed and paste one
address from `pos_products.txt` into a browser before registering anything** — if the picture
does not load, Google rejects every row. A product with **no photo in the POS
is left out and counted** — Google will not take a product without a picture.

**The product name is tidied on the way out, and the catalogue is not changed.** Google's rules
for a local product say *"do not use BLOCK CAPITALS"* and that a name must be **under 70
characters**; the McKesson catalogue is written in capitals throughout, so a name that really is
block capitals is rewritten into ordinary case for the feed (`OPTION+ BLOOD PRESSURE MONITOR` →
`Option+ Blood Pressure Monitor`) and a long one is shortened at a word. Measures come down with it
(`500MG` → `500mg`) while units that are genuinely capitalised do not (`1000IU`, `SPF`), and a name
somebody typed in mixed case is sent exactly as typed. What you see in **Settings → Products** is
untouched — this only affects what Google is sent.

Both files use the **same id** for a product, which is what lets Google join them. Uploads go
products first, then inventory, for the same reason.

**One SFTP connection serves every feed.** A Merchant Center account has a single SFTP account,
and **the file name is what links an uploaded file to a data source** — so each file the POS
writes needs its own source registered under that exact name, and the one set of credentials in
POS covers both.

1. In Merchant Center, register each file against the source that is to read it:
   - `pos_products.txt` → **Data sources → Product sources → Add product source**, as a file
     with that name. **Register this one first** — a stock row for a product Google has not been
     told about has nothing to attach to, which is why the POS uploads products before stock.
   - `pos_inventory.txt` → the source that matches your route (read section 13d first). On the
     ordinary route that is a **Local product inventory** data source. **It must not be a
     supplemental source.** A supplemental source adds columns to a product feed and is never
     read as stock, so the file uploads, processes without an error and shows a recent
     timestamp while every product in the account still reports **Missing local inventory
     data**. If yours is already registered that way, delete it and add it again under the
     right type.

   Then take the username, password and SHA256 fingerprint from
   **Data sources → SFTP and Google Cloud Storage**. The POS connects to
   `partnerupload.google.com:19321`.
2. In POS, open **Settings → Products & Checkout → Google Local Listings**. Enter your
   Merchant Center ID and exact Store code from **Business Profile settings → Advanced settings**.
   Enter the Google SFTP details and click **Save settings**.
3. Click **Test saved connection**, then **Sync inventory now**. A successful POS upload confirms
   only that the file reached Google — **it does not mean Google accepted it**. Open the source in
   Merchant Center and read its processing results. See section 13d before relying on any of this.
4. Enable **Rebuild the feed automatically every day** and **Upload inventory after each daily
   feed build**, set the time and save. The POS catches up after the scheduled time and retries
   failures while it runs. If you register a store data source, upload `pos_store.txt` manually
   for first-time setup and store-detail changes.

### 13d. Read this before you rely on it: Google must authorise the feed

**A successful upload is not acceptance, and this route is not open to every shop.** Merchant
Center's **Point of sale sources** is Google's route for an **approved point-of-sale / inventory
data provider** submitting on behalf of its retailer customers. The `target_customer_id` column in
the file is **that retailer's** Merchant Center ID, and Google emails it to the provider once the
retailer picks them as its data provider. Google's own Merchant API says it outright: *use the
local-feeds-partnership route if you are an approved third-party data provider submitting on
behalf of merchants; a merchant submitting its own local inventory directly should use the
inventories route instead*.

A shop uploading for itself holds no such authorisation, so Merchant Center reads the file, counts
the rows, and refuses every one:

> **Invalid target customer** — No permission to upload data for this customer.

If you see that on **Data sources → your POS inventory file**, **nothing is wrong with the file the
POS writes**. The rows parsed; the account is not permitted to send them. No Merchant Center ID you
can type into the POS changes that — the fix is in Merchant Center, not here.

**Picking a provider in Merchant Center does not authorise your own upload either.** That step
emails the *provider* your shop name, your Merchant Center ID and a *POS data provider account
ID*, and the data goes up under **that** account, never under your own SFTP. Google then gives
them **14 days** to send something, and if nothing arrives the request is rejected. You get an
email saying it *"expired because we haven't received the data from your point-of-sales or
inventory data provider"*, inviting you to pick the provider again — **don't, unless a real
provider is genuinely connected to your stock**, because another 14 days ends the same way. In
particular **Pointy is not this POS**: it is Google's own Local Inventory app, and it reads stock
from a till Google supports or from the Pointy box wired to your barcode scanner, neither of
which is this one.

**The two ways forward, both outside the POS:**

**Pick your route at the top of the Google Local Listings page.** It changes the columns the POS
writes, because the two routes use different file formats:

| Route | What it involves | What the POS writes |
|-------|------------------|---------------------|
| **I submit my own stock** (the default) | **Data sources → add a Local product inventory source**, *not* a supplemental source. No provider needed. Register `pos_products.txt` first — a stock row needs a product to attach to. | `store_code, id, availability, price, quantity` — Google's local inventory specification, and **no `target_customer_id`**, the column being refused. No store file. |
| **A data provider submits for me** | Point of sale sources. Only if Google has authorised an account for your Merchant Center ID. | The eight-column POS inventory format, plus `pos_store.txt`. |

Register the stock file under **one** source, not both: the file name is what links a file to a
data source, so two sources sharing a name would both read the same upload.

Until one of those is in place, leave **Upload inventory after each daily feed build** switched
off: the POS will otherwise deliver a refused file every night. Once Merchant Center does report
the source as accepted, tick **Merchant Center has accepted this feed** on the settings page — that
is what clears the ⚠ warning, because the POS cannot read Merchant Center's processing results for
itself.

### 13e. If something is wrong

| What you see | What it means |
|--------------|---------------|
| "No categories are ticked" | Nothing is published. Tick at least one on the settings page. |
| "Nothing qualified for the feed" | No product in those categories has all of a barcode, a price and a stock figure. |
| A lot of "no barcode" | Custom products usually have none. Only catalogue items carry a manufacturer GTIN. |
| A lot of "stock not tracked" | `qty_on_hand` is empty for those products — set stock levels on Products. |
| A lot of "no retail price" | The product has no selling price. McKesson's **cost** is never used as one. |
| Feed written but nothing on Google | Check the last upload in POS and the source processing results in Merchant Center. The store code is case-sensitive. |
| **"Invalid target customer" / "No permission to upload data for this customer"** | **Not a file fault.** Point of sale sources is Google's route for an approved data provider submitting for its retailers — see section 13d. Nothing is published until Google authorises it. |
| An email: your request to let a provider send POS data **expired / was not received** | A provider you picked in Merchant Center sent Google nothing within 14 days, so the request was rejected. Nothing in the POS caused it and nothing in the POS fixes it. Do not re-send the request unless a real provider is connected to your stock — see section 13d. |
| **Broken image link** on some products | The photo address in the feed does not open. Since v2.1.67 the POS loads every address before publishing it and leaves those products out instead, so the count on the Google Local Listings page will say how many — and since v2.1.68 a ⚠ appears on the Settings button when a build drops one, so you are not relying on opening that page to find out. The usual cause is that **the photo was never uploaded to the website**: only the *Website shop* sync uploads one, and that is a separate tick from this feed's. Tick those products for Website shop, let it sync, then build the feed again. |
| **Product page unavailable** on some products | The **Product page address** template is producing addresses the website does not serve. Since v2.1.67 the POS loads them first and, if any fails, leaves the `link` column out of the whole file — Google disapproves a row whose page will not open, and the column is all or nothing. The products are unaffected: a landing page is needed only for "product page with in-store availability", never for a free local listing. Clear the Product page address box unless the website really does serve a page per product. |
| **Healthcare and medicine: prescription drugs / over-the-counter / misleading claims** | **Google's policy, not a feed fault, and nothing in the POS fixes it.** Google restricts medicines to pharmacies certified by LegitScript or NABP, and it applies that to ordinary over-the-counter stock too — antacids, Gravol, Betadine, vitamins. The only ways out are that certification or leaving those products out of the feed: untick the category in Settings → Google Local Listings, or untick the individual products in Settings → Products. |
| ⚠ "Google has not been confirmed as accepting the inventory feed" | The daily upload is on and nobody has confirmed Merchant Center accepts it. Read the source's processing results, then tick the box on the settings page or switch the daily upload off. |
| Products rejected in Merchant Center | Most often the store code, or a healthcare-policy category. Merchant Center names the reason per product. |

---

## 14. Reports & Automated Emails

**Reports** (top bar):

| Report | What it shows |
|--------|---------------|
| **Sales Summary** | Transactions, gross sales, tax, voids |
| **Tax Report** | GST/PST collected |
| **By Method** | Cash vs card vs account |
| **Products Sold** | Quantity and revenue per product |
| **Order Suggestions** | Reorder list + McKesson ordering/receiving |
| **Shift Reports** | Per-shift totals, cash movements, expected vs counted |
| **BTC / Controlled Log** | Legal dispensing log with running balance |
| **Opening & Closing Logs** | Every opening/closing sign-off, days missing one, reprint (section 11) |
| **Accounts Receivable** | Who owes what, aging, statements (section 9) |
| **Year-End (Accountant)** | AR aging, bad debt written off, inventory, sales & tax |

Each has date filters, **Print**, **Export CSV**, and **Email** options.

**Automated emails** (Settings → Email & Reports):
- Daily report at a set time (previous day's sales)
- Monthly report on a set day
- Choose which sections to include
- Sent automatically **while the app is running**

> **Year-End** is the one to hand your accountant. Note that inventory is valued at
> **retail** — there's no cost field in the product records yet.

---

## 15. Shelf Tags & Name Tags

### Shelf price tags
Settings → **Shelf Tags**:
1. Pick a **label size** (Avery 5160/5163/5164, shelf strips, or thermal roll)
2. Choose what to show (name, price, barcode, unit price, SKU, DIN, date)
3. Add products (search, "all custom", or "low stock")
4. **Print Tags** or **Save PDF**

Tags use real **UPC/EAN barcodes** so they scan at the till.
Tags can also be printed right after receiving stock (popup prompt).

### Staff name badges
Settings → **Name Tags**: pick a preset (name badge 2⅓×3⅜" or credit-card 3.375×2.125"),
and it prints the pharmacy name and logo with the employee's name, designation, and
licence number. Badges print one per page, thermal-style, in your Brand Kit colours.

---

## 16. Backup & Data Security

### Encryption at rest
The database is **AES-encrypted** on disk. That protects a stolen laptop, backup drive, or
copied file. Pair it with **BitLocker** on the PC for full-disk protection.

### Automatic nightly backup
Settings → **Folders & Backup → Backup & Restore** → **Automatic Nightly Backup**:
- Turn it on and set a time. The folder is chosen under **Folders & Backup → Save Folders**
- Writes one `.sqlite` file per day, overwriting within the same day
- Old files are never auto-deleted — prune them yourself occasionally
- **Back Up Now** runs it immediately

> Point the folder at OneDrive, a network share, or a BitLocker-protected drive so the
> backup isn't sitting on the same disk as the original.
>
> The nightly backup only runs **while the app is running**.

### Manual export / restore
Settings → **Folders & Backup → Backup & Restore**:
- **⬇ Export Database (.sqlite)** — the real backup format
- **⬇ Export All Data (.json)** — a readable data dump, for inspection or migration
- **Import & Restore** — accepts a **`.sqlite`** file only, and **overwrites everything**

> Restore expects `.sqlite`, not the `.json` export. Keep the `.sqlite` files.

---

## 17. Updating the App

Settings → **About & Updates** shows the installed version and a **Check for Updates** button.

It is a **notifier, not an auto-updater**. It checks GitHub for a newer release and, if
there is one, gives you a **Download** button that opens your browser. You then run the
downloaded installer — it replaces the app and keeps all your data.

**To update a PC:**
1. Settings → **About & Updates** → **Check for Updates**
2. If it says *Update available*, click **Download**
3. Run the downloaded `Pharmacy POS Setup <version>.exe`
4. Reopen the app and confirm the new version on the login screen

If it says *"No releases published yet"*, there's genuinely nothing newer to install —
that's not an error.

> Publishing a new release is a developer task, not a staff one. Those steps live in
> `CLAUDE.md`, deliberately kept out of the POS screens.

---

## 18. Paths & Numbers Cheat-Sheet

Keep these handy when setting up a pharmacy:

| What | Where to find it | Goes in |
|------|-----------------|---------|
| SQL Server name | SSMS → `SELECT @@SERVERNAME` | Settings → WinRx & McKesson → WinRx Connection |
| WinRx database name | usually `winrxdata` | Settings → WinRx & McKesson → WinRx Connection |
| SQL login + password | created in SSMS (read-only) | Settings → WinRx & McKesson → WinRx Connection |
| McKesson **Account #** | WinRx → Supplier → Acct# | Settings → WinRx & McKesson → McKesson Login |
| McKesson **Customer #** | WinRx → Supplier → Customer# | Settings → WinRx & McKesson → McKesson Login |
| McKesson web login | your PharmaClik credentials | Settings → WinRx & McKesson → McKesson Login |
| Clover device IP | Clover → Network Pay Display screen | Settings → Card Terminal |
| PDF Receipt | the folder WinRx opens patient documents from | Settings → Folders & Backup → Save Folders |
| BTC records folder | any folder you create | Settings → Folders & Backup → Save Folders |
| Sign-off (shift records) folder | any folder you create | Settings → Folders & Backup → Save Folders |
| Sign-off email recipients | who should receive them | Settings → Email & Reports |
| Nightly backup folder | OneDrive / network / encrypted drive | Settings → Folders & Backup → Save Folders |
| Google Merchant Center ID | top right in Merchant Center — but read section 13d first | Settings → Products & Checkout → Google Local Listings |
| Google product photo address | the address your website serves product photos at | Settings → Products & Checkout → Google Local Listings |
| Google store code | your Google Business Profile | Settings → Products & Checkout → Google Local Listings |
| Google feed folder | any folder you create | Settings → Folders & Backup → Save Folders |
| Thermal printer | Windows installed printer | Settings → Printing → Receipt Printer |
| Pharmacist CPBC # | the pharmacist's licence | Settings → Staff & Pharmacists |

---

## 19. Troubleshooting

### App shows a white/blank screen
Press **Ctrl + Shift + R** to reload. If it persists, press **Ctrl + Shift + I** →
Console tab → read the red error.

### Can't connect to WinRx SQL
- Confirm Server/Database/Username/Password in Settings → WinRx & McKesson → WinRx Connection
- In PowerShell: `Test-NetConnection -ComputerName <server> -Port 1433`
- Make sure SQL Server allows **SQL Authentication** (Mixed Mode)

### Clover not connecting / red indicator
1. Wake the Clover, open **Network Pay Display** and press Start. The POS retries every few
   seconds, so give it about 15 seconds.
2. Settings → Card Terminal → **Test** says what is wrong: no answer, Network Pay Display not
   running, or not paired.
3. Compare the **IP on the Clover's screen** with the one in the POS. If it changed, enter the new
   one → **Save Clover Device**, then reserve it in the router so it cannot change again.
4. Press **Reconnect** — it keeps the pairing. Use **Pair with Device** only for a new device, or
   if the Clover asks for a code.
5. Both the PC and the Clover must be on the same network.

If the connection drops **while a card is being run**, look at the Clover before trying again: the
payment may have gone through.

### Manual Card Entry doesn't show the keypad
1. On the Clover device: **Setup → Payments** → make sure manual card entry is enabled
2. On the customer screen, check behind a **More Options** button
3. Confirm your merchant account is approved for keyed / card-not-present transactions
4. Make sure the PC is on the current app version — this needed a fix in 1.4.3

### McKesson "Invalid User Type"
- Check you entered the **Customer #** (not Account #) for invoices/catalog
- If still failing, McKesson must enable invoice download for your web-services account

### Receipt prints blank / wrong size
- Settings → Printing → Receipt Printer → select the correct thermal printer
- Settings → Printing → Receipt Design → confirm paper width (usually 80mm)

### No receipt came out
The status bar says what happened — *Print failed — printer offline* means the job was
refused, and *Print dialog opened* means no printer is set in Settings → Printing →
Receipt Printer. Nothing is lost either way: reprint from **📋 Find Paid Receipt**.
If someone pressed **None** or **Esc** at the prompt, that sale deliberately printed nothing.

### Card details missing from a card receipt
Card type, last 4 and the authorisation code only appear on sales taken from **1.4.13
onwards**. Older sales did not capture them and never will — reprinting an old receipt
will not add them. If a *new* card sale still prints no card block, send
`clover-bridge.log` (Settings → Card Terminal → 📂 Open folder).

### GST isn't being charged, or PST is charged when it shouldn't be
1. Settings → Products & Checkout → **Taxes** — check which taxes are ticked. **Both are on
   by default**, so a pharmacy that charges GST only must untick PST.
2. Run a catalogue sync and read the log — it reports how many products are flagged GST and
   PST, and states which taxes are switched on.
3. Catalogues imported before **1.4.10** stored some tax flags incorrectly. A fresh sync with
   *Update GST/PST flags* ticked corrects them.

### Rx copay shows $0.00
The Rx was found but WinRx returned no copay for that Rx/branch combination.
Click the price on the cart line to enter it manually and continue the sale.

### BTC PDF not saving
- Settings → Folders & Backup → Save Folders → the BTC folder should say **✓ Folder found**
- If it says the app needs a rebuild, the install is out of date — update it

### Automated report or nightly backup didn't run
Both only run while the app is open. If the PC was off or the app closed at the
scheduled time, that run is skipped — it does not catch up later.

### "Check for Updates" says it can't check
A 404 means no release has been published yet, which is normal. Any other error is
usually no internet or a firewall blocking `api.github.com`.

### Refund seems to hang, then says it failed
Check the Clover device **before** retrying — if the terminal shows the refund went through,
the customer has already been refunded and running it again will refund them twice.
A 90-second stall followed by a failure message was a bug fixed in **1.4.4**; if you still
see it, the PC is on an older build and needs updating.

### Barcode scanned twice
The scanner is adding an extra Enter. Disable the "suffix" in the scanner's settings.

### Data missing after Windows user change
Data is in `C:\Users\<username>\AppData\Roaming\pharmacy-pos\`.
Copy it from the old account to the new one.

---

## Quick Start Checklist (New Install)

- [ ] Install `Pharmacy POS Setup <version>.exe`
- [ ] Create Admin PIN + config passphrase, then **restart the app**
- [ ] Settings → My Pharmacy → Business Details & Branding (name, tax, logo, Brand Kit)
- [ ] Settings → WinRx & McKesson → WinRx Connection → Test → Save
- [ ] Settings → WinRx & McKesson → McKesson Login (Account #, Customer #, login)
- [ ] Settings → Card Terminal (device IP) → Save → Pair *(if using Clover)*
- [ ] Settings → Folders & Backup → Save Folders (WinRx inbox, BTC, sign-offs, backup)
- [ ] Settings → Printing → Receipt Printer → select → Test Print
- [ ] Settings → Staff & Pharmacists → add staff, PINs, **licences**, signatures
- [ ] Settings → Email & Reports → Gmail / SMTP → **Send Test Email** → recipients
- [ ] Settings → Folders & Backup → Backup & Restore → nightly backup on → **Back Up Now**
- [ ] Settings → **Overview** should say **✓ Nothing needs attention**
- [ ] Catalog Sync → pull products
- [ ] Open a shift → complete the opening checklist → ring a test sale

---

*Pharmacy POS — User & Setup Guide · v2.1.72*
