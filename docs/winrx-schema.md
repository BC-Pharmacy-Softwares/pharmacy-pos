# WinRx SQL schema — table reference

**Source:** supplied by the pharmacy owner (2026-11-28), from notes on another
WinRx integration's endpoints. **NOT from WinRx documentation and NOT verified
against this pharmacy's database.** Column names here are a starting point for a
query, not a guarantee — confirm each one with `/schema-search` or `/all-tables`
(both are live routes in `electron-app/main.js`) before writing code against it.
Tell-tale that this came from a third-party app rather than the vendor: the
`ERX` note about `XSOURCE='LLM'`, and "66-column select used by most read
endpoints" — those describe someone's integration, not WinRx itself.

## Tables

| Table | Key columns / notes |
|---|---|
| `RX` | `RXNUM`, `RXPANUM` (FK→PATIENT), `RXDIN` (FK→DRUG), `RXDEA` (FK→DOCTOR), `RXDATE`, `RXPREV`, `RXSTOP`, `RXDC`, `RXORIG`, `RXQTY`, `RXDAYS`, `RXREFILLS`, `RXPACMED`, `RXPRN`, `RXBR`, `RXNOTES` |
| `PATIENT` | `PANUM` (PHN), `PASURNAME`, `PAGIVEN`, `PAHOME`, `PAROUTE`, `PASTAT`, `PAFDA` (auth date), `PANOTES`, `PAALLERGY`, `PATYPE` |
| `REFILL` | `REFILLID`, **`RERXNUM` / `REFILLRXNUM`** (FK→RX — the source says this is *auto-detected*, i.e. it differs between installs), `REEFDATE`, `REREASON`, `REJUDGE`, `SIGNINGS`, `REUSERID` |
| `DRUG` | `DGDIN`, `DGDESC`, `DGHAS1/2/3` (stock bins), `DGCOMPOUND`, `DGCATEGORY`, `DGCOST`, `DGUPC`, `DGSUPPLIER`, `DGEXPIRE`, `DGTYPE`, `DGPACK`, `DGUNIT`, `DGTRADE` |
| `DOCTOR` | `DRID`, `DRNUM`, `DRSURNAME`, `DRGIVEN`, `DRADDR`, `DRPHONE`, `DRFAX`, `DRCOLLEGE`, `DRTYPE`, `DRPROVNUM`, `DRDEANUM`, `DRNPI` (19 columns) |
| `SCHEDULE` | `SCRXNUM` (FK→RX), `SCQTY`, `SCNAME`, `SCDRUG`, `SCDAYS`, `SCBR` — blister/dosette quantities |
| `INTVENT` | `IVFILLID` (FK→REFILL), `IVDATE` — clinical interventions; latest per fill via `ROW_NUMBER() PARTITION BY` |
| `CHANGES` | `CGNUM` (FK→RX), `CGMSG` — audit log; `CGMSG='Transfer'` tracks pharmacy transfers |
| `ERX` | Electronic prescription inbox/outbox; `XSOURCE='LLM'` marks AI-generated entries |
| `PACMED` | Multi-dose packaging orders; `Home`, `Patient`, `Rx`, `MedDate`, `MedTime` |
| `SCANS` | `SCBAR` (barcode), `SCRXNUM` (FK→RX), `SCORDER`, `SCTYPE` |
| `DOCUMENTS` | `DTNUM` (FK→PATIENT), `DTTYPE` (FDA/FOD/…), **`DTNAME` = the file's path RELATIVE to WinRx's PDF folder, not a title**, `DTDATE`, `DTNOTE`, `DTAILMENT` |
| `Appointment` | `AppID`, `AppDateTime`, `CustomerPHN`, `CustomerName`, `Pharmacist`, `AppNote` |
| `BRANCH` | `BRFEE`, `BRPERCENT`, `BRDOLLAR` — dispensing fee configuration |
| `MARKUPS` | `PLHI`, `PLPCT`, `PLDOL` — markup table (`PLID='CASH'`, `PLTYPE='*'`) |
| `COMPOUND` | `CPCMPDDIN` (compound DIN), `CPDIN` (source DIN), `CPQTY` — compound ingredients |
| `CHGDRUG` | `DGDIN`, `ORDERSTATUS` (bin positions, `A`=on-order), `UPDATEUSERNAME` (qty as a string) — drug order audit |
| `SUPPLIER` | `ID`, `NAME`, `ACCT`, `CUSTNO`, `FTPID`, `FTPPWD`, `WEBADDR`, `TXTYPE` — wholesaler accounts |
| `PLANWDINS` | `WDIN` — Plan W formulary DINs |
| `PRESETMESSAGES` | Canned message library |
| `CALLBACK` | Callback / memo queue |
| `Communications` | Communication log entries |
| `SIG` | `SGCODE` — sig code lookup |
| `WINMAIL_RECEIVED` | `Message`, `Guid`, `NAME`, `FILENAME`, `FAXNUM`, `PAGES`, `EntryDate`, `Unread` |
| `WINMAIL_SENDLOG` | Outbound fax send log; used for FOD audit fax status |
| `MMR` | Medication management records |

## What this POS actually touches today

Only six tables: `PATIENT`, `RX`, `REFILL`, `TXNS`, `DRUG`, `BRANCH` — plus
`INFORMATION_SCHEMA` for document-table discovery. Everything else in the table
above is unused. Routes are listed in `SQL_ROUTES` (`main.js`); gotcha 16 says a
new route that queries WinRx must be added to that list or `tests/sql-pool.test.js`
fails.

Note `TXNS` is **not** in the reference above but the POS depends on it
(`/getRxTx` reads `AMT`, `ADJDATE`, `PLANID`, keyed by `RX`), and `REFILL.REQTY`,
`RECOPAY` and `REREVDATE` — the backbone of AR (gotcha 12) — are likewise absent
from it. So the reference is partial, not a full column list.

## How WinRx stores a document (confirmed on the real system, 1.4.23)

WinRx keeps the document as a **file on disk** under a base folder (`D:\WinRX\pdf` here) and stores
only the **relative path** in `DOCUMENTS`. Opening a row makes WinRx read `<base folder>\<DTNAME>`;
if nothing is there it says **"File Not Found"** and names the full path it tried — which is how the
base folder was identified. WinRx's own scanner writes rows like
`BatchScan\2026-11\0005399_RCPT6047053644.pdf`, so subfolders and a leading sequence number are
normal but not required.

**There is no blob column.** Anything that inserts the document itself produces a row that lists in
WinRx and then cannot be opened. To file a document: write the PDF into the base folder first, then
insert a row whose `DTNAME` is the name you used.

## Cross-check findings

**Findings 1 and 2 were fixed in 1.4.22** — see the Work Log in
`CLAUDE.md` and `tests/winrx-schema.test.js`. They are kept here as the record of what was
wrong.

### 1. `/saveDocument` can never find the real `DOCUMENTS` table

`_discoverDocTable()` requires a column whose name contains `PANUM`, or equals
`PHN` or `PATPHN`. WinRx's document table keys the patient as **`DTNUM`**, which
matches none of those, so `DOCUMENTS` is never even a candidate — and naming it
by hand in Settings → Document Table doesn't help either, because `_mapCols()`
resolves `phnCol` with the same rule and returns `null`, which the route reports
as "No suitable document table found".
Fixed in 1.4.22: `DTNUM` is accepted, `DOCUMENTS` is preferred by name, and the document
column is chosen by type rather than by name. The manual override now has a Settings field
(it never did — `doc_table_name` was read but never written).
`DTTYPE` also tells us the type codes are `FDA` / `FOD`, where the POS currently
sends its own `RCPT`.

### 2. `REFILL`'s FK to `RX` may not be called `RERXNUM` everywhere

The reference says that column is auto-detected as `RERXNUM` **or**
`REFILLRXNUM`. Every AR query in `main.js` hard-codes `rf.RERXNUM`
(`/getPatientProfile`, `/getPatientBilled`, `/getAllBilled`, `/getAllBilledByRx`,
`/getRxTx`). On an install using the other name, each one throws `Invalid column
name` — and `/getPatientProfile`'s only fallback covers the `DRUG` join, not the
FK, so the whole AR screen would fail rather than degrade. Fixed in 1.4.22: the column is resolved once per connection from `INFORMATION_SCHEMA`. Unconfirmed for this pharmacy: AR
works here, so this install uses `RERXNUM`.

### 3. Openings (not bugs — things now possible)

- **`SUPPLIER.ACCT` + `SUPPLIER.CUSTNO`** are the McKesson Account # and
  Customer # that gotcha 1 says to copy by hand off the WinRx Supplier screen,
  and mixing them up is what produces "Invalid User Type". These could be read
  and offered in Settings → McKesson Login. `FTPPWD` is a stored credential —
  never read or log it.
- **`DRUG.DGUPC`** — a barcode on the WinRx drug record. The POS scans UPCs but
  only knows McKesson's catalogue, so a scanned Rx-side product is a miss today.
- **`BRANCH.BRFEE`/`BRPERCENT`/`BRDOLLAR` + `MARKUPS`** (`PLID='CASH'`) — the
  pharmacy's own cash pricing ladder. This is a real answer to the 1.4.17 gap
  where an item with no McKesson suggested retail lands at $0.00 with "NO RETAIL
  PRICE SET".
- **`PATIENT.PATYPE`** may identify facility / LTC patients — the facility-account
  filter deferred in 1.4.0 AR. **`PAROUTE`** is already mapped in `mapPatient` as
  `ROUTE` but nothing in the app reads it (delivery routing).
- **`CHGDRUG.ORDERSTATUS`** (`A` = on-order) would let the POS see what WinRx has
  already ordered before a McKesson order is built.
- **`INTVENT`**, **`CHANGES`** (`CGMSG='Transfer'`), **`SCHEDULE`** (blister
  quantities) and **`Appointment`** are read-only history the POS has no use for
  yet.

Anything written here touches WinRx, the dispensing system of record. The POS
reads it with a read-only login (`SQL-SETUP.md`); `/saveDocument` is the only
route that writes, and it writes to the document table alone.
