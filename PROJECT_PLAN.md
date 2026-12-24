# Professional Architecture Plan

## Current Issues
- Monolithic `lib/tally.js` (618 lines) - mixes XML building, HTTP, validation, master parsing
- `server.js` handles all routes inline (339 lines)
- Single `public/app.js` (924 lines) - no component separation
- No validation layer
- No bulk operations with date handling
- No pre-posting validation UI

## Target Structure

```
invoicentry/
├── src/
│   ├── config/
│   │   ├── index.js              # Central config (ports, Tally, defaults)
│   │   ├── tally-config.js       # Voucher types, ledger mappings, modes
│   │   └── validation-rules.js   # Validation schemas
│   ├── core/
│   │   ├── tally-client.js       # HTTP client for Tally (request, envelope)
│   │   ├── xml-builder.js        # Voucher XML construction
│   │   ├── voucher-normalizer.js # Input normalization & validation
│   │   ├── master-parser.js      # Master data parsing (ledgers, items, groups)
│   │   └── round-off.js          # Round-off logic
│   ├── services/
│   │   ├── voucher-service.js    # CRUD, preview, post, bulk
│   │   ├── master-service.js     # Ledger/item/unit/group sync
│   │   ├── ocr-service.js        # OCR extraction
│   │   ├── auto-sale-service.js  # Auto-sale logic
│   │   └── suggestion-service.js # Party/item/ledger suggestions
│   ├── routes/
│   │   ├── health.js
│   │   ├── masters.js
│   │   ├── tally.js
│   │   ├── extract.js
│   │   ├── suggest.js
│   │   └── auto-sale.js
│   ├── middleware/
│   │   ├── validate.js           # Request validation
│   │   └── error-handler.js
│   ├── utils/
│   │   ├── date.js
│   │   ├── money.js
│   │   └── xml.js
│   └── app.js                    # Express-like app setup
├── public/
│   ├── index.html
│   ├── assets/
│   │   ├── css/
│   │   │   ├── main.css
│   │   │   ├── voucher-form.css
│   │   │   ├── preview.css
│   │   │   └── bulk.css
│   │   └── js/
│   │       ├── app.js            # Main entry
│   │       ├── store.js          # State management
│   │       ├── api.js            # API client
│   │       ├── components/
│   │       │   ├── VoucherForm.js
│   │       │   ├── ItemTable.js
│   │       │   ├── PreviewPanel.js
│   │       │   ├── BulkEntry.js
│   │       │   ├── PartySelector.js
│   │       │   └── LedgerSelector.js
│   │       ├── pages/
│   │       │   ├── SaleEntry.js
│   │       │   ├── PurchaseEntry.js
│   │       │   ├── BankEntry.js
│   │       │   └── BulkEntry.js
│   │       └── utils/
│   │           ├── format.js
│   │           └── validation.js
│   └── lang/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── scripts/
│   ├── dev.js
│   ├── build.js
│   └── test.js
├── package.json
└── README.md
```

## Key Features to Add

### 1. Complete Sale Invoice Options
- Party selection with GSTIN, state, place of supply
- Item grid: name, HSN, unit, qty, rate, discount, amount, GST rate
- Tax mode: CGST/SGST, IGST, None (auto-detect inter-state)
- Ledger overrides: Sales, CGST, SGST, IGST, Round Off
- Bill-wise details, narration, reference
- Transport details, vehicle no, e-way bill
- Multiple godowns/batches

### 2. Voucher Preview & Validation (Pre-Post)
- Real-time XML preview panel
- Balance check (Dr = Cr)
- Ledger existence validation
- Stock availability check
- Tax calculation verification
- Round-off display
- "Post to Tally" button (separate from preview)

### 3. Bulk Voucher Creation
- CSV/Excel import with column mapping
- Row-level validation with error highlighting
- Date handling: per-row dates, or date range distribution
- Party/item lookup with fuzzy matching
- Preview all before posting
- Batch post with progress, rollback on error
- Duplicate detection (party + date + amount)

### 4. Multi-Date Support
- Per-voucher date in bulk grid
- Date range generator (daily/weekly/monthly)
- Holiday/weekend skip
- Financial year boundary handling

## Implementation Priority

1. **Backend restructure** - Extract services, routes, config
2. **Validation layer** - Zod/Joi schemas for all inputs
3. **Voucher preview endpoint** - Enhanced `/api/tally/preview` with validation report
4. **Frontend components** - VoucherForm, ItemTable, PreviewPanel
4. **Bulk entry page** - Grid with import, validation, batch post
5. **Tests** - Unit + integration for each service