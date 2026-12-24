# Tally OCR Desk

A local, privacy-first entry desk for Tally Prime. Drop invoices (PDF, scan, photo),
Excel/CSV worksheets, or text files, let the app read them, correct the values, and post
vouchers straight into Tally Prime through its XML/HTTP interface.

## Entry types

| Group | Entry types |
| --- | --- |
| Sales | Sales, Credit Note, Sales Order |
| Purchase | Purchase, Debit Note, Purchase Order |
| Bank & Cash | Receipt, Payment, Contra |
| Other | Journal |

Each entry type has its own form (party, bill reference, bank ledger, cheque/UTR number,
CGST/SGST or IGST ledgers, debit/credit ledgers, from/to ledgers) and its own Tally voucher
view (`Invoice Voucher View` or `Accounting Voucher View`).

## Requisites

| Requisite | Purpose | Installed by |
| --- | --- | --- |
| Node.js 22.13+ | server, OCR, Excel reader | [nodejs.org](https://nodejs.org/) |
| Tesseract language data (`eng.traineddata.gz`) | offline OCR | `npm run setup` → `assets/lang` |
| Poppler (`pdftoppm.exe`) | rendering scanned PDFs | `npm run setup` → `tools/poppler-*` |
| pdfjs-dist | text layer of digital PDFs | `npm install` |
| Tally Prime with XML/HTTP server (port 9000) | posting vouchers | your Tally installation |

Everything except Node and Tally is downloaded automatically:

```powershell
npm install
npm run setup     # language data + Poppler, no admin rights needed
```

## Start

```powershell
npm start          # or double-click start-tally-ocr-desk.bat
```

Open http://localhost:4173, press **Test** (or **Load masters**) to read the company, ledger
masters, voucher types, bank/party/tax ledgers and stock items from Tally.

## Workflow

1. Choose the entry type card at the top (Sales, Purchase, Receipt, Payment, Contra, …).
2. Drop files on the left and press **Extract all**.
   - digital PDF → text layer (fast, exact)
   - scanned PDF / photo / scan → Poppler raster + Tesseract OCR
   - Excel / CSV → header-mapped rows (one voucher per row, batch posting)
3. Review every field in the centre panel. Item lines are optional: **GST from items** fills
   the tax from the item rates, **Post with inventory** sends item-wise entries with HSN,
   quantity, rate, godown and batch.
4. Watch the generated **Voucher XML** on the right, then **Post to Tally**.
   Spreadsheet files show a **Post selected rows** action for batch posting.
5. Confirm the voucher in Tally's Day Book.

Files are processed in a temporary local folder and deleted right after extraction; nothing
leaves the machine.

## Accounting controls

OCR cannot decide GST treatment, ledgers, place of supply, item lines or voucher type. The
app therefore always requires a human review before posting:

- pick the correct voucher type (the list is read from your Tally company, so custom types
  such as `SALE GST` appear automatically)
- set the party, sales/purchase, bank/cash and GST ledger names to match your Tally masters
- use **Load masters** so every ledger field becomes a suggestion list from your company
- the app never posts on its own; every voucher needs an explicit **Post** click

Signs follow Tally's convention (debit = `ISDEEMEDPOSITIVE Yes` with a negative amount), and
the server rejects unbalanced or incomplete vouchers before they reach Tally. Errors returned
by Tally (`LINEERROR`) are shown in the status bar.

## Endpoints

| Route | Purpose |
| --- | --- |
| `GET /api/health` | OCR/PDF/mode status |
| `GET /api/modes` | entry type definitions |
| `POST /api/extract` | read one file (base64) |
| `GET /api/masters?url=` | ledgers, banks, parties, tax, voucher types, stock items |
| `POST /api/tally/test` | connection + company check |
| `POST /api/tally/preview` | build the import XML without sending |
| `POST /api/tally/push` | post one voucher or a batch |

## Scripts

```powershell
npm run setup          # install requisites (language data + Poppler)
npm run fixtures       # build sample invoice PDF/PNG/XLSX in samples/
npm run test:extract   # extraction smoke test against a running server
npm run test:tally     # XML preview test for all 10 entry types
```

## Notes

- Port: `PORT=4173` (override with the `PORT` environment variable).
- Tally address: `http://localhost:9000` (change it in the connection panel).
- `MAX_OCR_PAGES` limits how many pages of a scanned PDF are OCR'd (default 12).
- Inventory (item-wise) posting uses your company's `Main Location` godown and
  `Primary Batch` by default, which is what Tally's own vouchers use.
