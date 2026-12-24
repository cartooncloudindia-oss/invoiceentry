const http = require('http');
const fs = require('fs/promises');
const fss = require('fs');
const path = require('path');
const { MIME, PUBLIC_DIR, pdfEngine, langFiles, diskInfo } = require('./lib/paths');
const ocr = require('./lib/ocr');
const { readPdf } = require('./lib/pdf');
const { readSheetBuffer, readTextFile } = require('./lib/excel');
const { extractFields, toNumber, normalizeDate } = require('./lib/fields');
const tally = require('./lib/tally');
const brain = require('./lib/brain');
const autoSale = require('./lib/autosale');

const PORT = Number(process.env.PORT || 4173);
const MAX_BYTES = 25 * 1024 * 1024;
const HOST = process.env.HOST || '0.0.0.0';

function json(res, code, body) {
  const payload = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(payload);
}

async function readJson(req, limit = MAX_BYTES * 2) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw new Error('Request is too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  return JSON.parse(text);
}

const MODE_ALIASES = {
  sale: 'sale', sales: 'sale', invoice: 'sale', 'sales invoice': 'sale', 'tax invoice': 'sale', sell: 'sale',
  purchase: 'purchase', buy: 'purchase', 'purchase invoice': 'purchase', 'purchase bill': 'purchase', 'vendor bill': 'purchase',
  receipt: 'receipt', 'money received': 'receipt', payment: 'payment', 'money paid': 'payment',
  contra: 'contra', transfer: 'contra', journal: 'journal', 'journal entry': 'journal',
  'credit note': 'creditNote', creditnote: 'creditNote', 'sales return': 'creditNote',
  'debit note': 'debitNote', debitnote: 'debitNote', 'purchase return': 'debitNote',
  'sales order': 'salesOrder', salesorder: 'salesOrder', 'purchase order': 'purchaseOrder', purchaseorder: 'purchaseOrder'
};

function modeFor(value, fallback) {
  const key = String(value || '').toLowerCase().trim().replace(/\s+voucher$/, '');
  if (MODE_ALIASES[key]) return MODE_ALIASES[key];
  if (tally.MODES[key]) return key;
  return fallback;
}

function rowsToVouchers(rows, fallbackMode = 'sale') {
  const vouchers = [];
  for (const row of rows) {
    const mapped = row.mapped || {};
    const raw = row.data || {};
    const amount = toNumber(mapped.amount ?? raw.amount ?? raw.total);
    const party = String(mapped.party || raw.party || raw.name || '').trim();
    const voucherNo = String(mapped.invoiceNo || raw.invoiceNo || mapped.reference || raw.reference || '').trim();
    const date = normalizeDate(mapped.date || raw.date);
    const tax = toNumber(mapped.tax || raw.tax || raw.gst);
    if (!amount && !party) continue;
    vouchers.push({
      mode: modeFor(mapped.voucherType || raw.voucherType, fallbackMode),
      party,
      voucherNo,
      date,
      amount,
      tax,
      taxMode: tax ? 'cgst_sgst' : 'none',
      counterGstin: String(mapped.gstin || raw.gstin || '').trim(),
      narration: String(mapped.narration || raw.narration || raw.description || '').trim(),
      sourceRow: row.index
    });
  }
  return vouchers;
}

async function extractPayload(payload) {
  if (!payload || !payload.data || !payload.name) throw new Error('Missing file');
  const buffer = Buffer.from(payload.data, 'base64');
  if (!buffer.length) throw new Error('File is empty');
  if (buffer.length > MAX_BYTES) throw new Error('Maximum file size is 25 MB');
  const name = path.basename(String(payload.name));
  const ext = path.extname(name).toLowerCase();

  let source = 'text';
  let text = '';
  let pages = 0;
  let rows = [];
  let headers = [];
  let sheetNames = [];

  if (ext === '.pdf') {
    const result = await readPdf(buffer);
    text = result.text;
    pages = result.pages;
    source = result.source;
  } else if (['.xlsx', '.xls', '.xlsm', '.ods'].includes(ext)) {
    const book = readSheetBuffer(buffer, name);
    text = book.text;
    rows = book.rows;
    headers = book.headers;
    sheetNames = book.sheetNames;
    source = book.source;
  } else if (ext === '.csv' || ext === '.txt' || ext === '.log') {
    const parsed = readTextFile(buffer.toString('utf8'), name);
    text = parsed.text;
    rows = parsed.rows;
    headers = parsed.headers;
    sheetNames = parsed.sheetNames || [];
    source = parsed.source;
  } else if (['.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff', '.webp', '.gif'].includes(ext)) {
    text = await ocr.recognizeBuffer(buffer);
    source = 'image';
    pages = 1;
  } else {
    throw new Error(`Unsupported file type: ${ext || 'unknown'}`);
  }

  const fields = extractFields(text, name);
  const vouchers = rows.length ? rowsToVouchers(rows, fields.mode) : [];
  if (vouchers.length) {
    const first = rows[0].mapped || {};
    fields.mode = vouchers[0].mode;
    fields.party = String(first.party || first.name || '').trim() || fields.party;
    fields.counterParty = '';
    fields.gstin = String(first.gstin || '').trim() || fields.gstin;
    fields.invoiceNo = String(first.invoiceNo || '').trim() || fields.invoiceNo;
    fields.date = normalizeDate(first.date) || fields.date;
    fields.amount = toNumber(first.amount) || fields.amount;
    fields.tax = toNumber(first.tax || first.gst) || fields.tax;
    fields.taxMode = fields.tax ? 'cgst_sgst' : fields.taxMode;
    fields.narration = String(first.narration || '').trim() || fields.narration;
    fields.counterGstin = String(first.gstin || '').trim() || fields.counterGstin;
  }
  return {
    ok: true,
    source,
    pages,
    fileName: name,
    sheetNames,
    headers,
    fields,
    items: fields.items || [],
    rows,
    vouchers,
    rawText: fields.rawText || text.slice(0, 20000),
    extractedAt: new Date().toISOString()
  };
}

function tallyUrl(payload) {
  const url = String(payload && payload.url || '').trim() || 'http://localhost:9000';
  return url;
}

const MASTERS_TTL = 60000;
const mastersCache = new Map();

async function loadMasters(url, force) {
  const hit = mastersCache.get(url);
  if (!force && hit && Date.now() - hit.at < MASTERS_TTL) return hit.data;
  const data = await tally.masters(url);
  mastersCache.set(url, { at: Date.now(), data });
  return data;
}

function dropMasters(url) {
  mastersCache.delete(url);
}

async function handleApi(req, res, urlPath) {
  if (req.method === 'GET' && urlPath === '/api/health') {
    const engine = await pdfEngine();
    const lang = langFiles('eng');
    return json(res, 200, {
      ok: true,
      app: 'Tally OCR Desk',
      version: require('./package.json').version,
      node: process.version,
      tesseract: lang.ok,
      langReady: lang.ok,
      pdf: engine.ok,
      pdfEngine: engine.label,
      excel: true,
      modes: Object.keys(tally.MODES),
      ...diskInfo()
    });
  }

  if (req.method === 'GET' && urlPath === '/api/modes') {
    return json(res, 200, { ok: true, modes: tally.MODES, defaults: tally.DEFAULT_LEDGERS });
  }

  if (req.method === 'POST' && urlPath === '/api/extract') {
    const payload = await readJson(req);
    const result = await extractPayload(payload);
    return json(res, 200, result);
  }

  if (req.method === 'POST' && urlPath === '/api/tally/test') {
    const payload = await readJson(req);
    try {
      const result = await tally.probe(tallyUrl(payload));
      return json(res, 200, result);
    } catch (err) {
      return json(res, 200, { ok: false, error: err.message, company: '', voucherTypes: [], defaults: {} });
    }
  }

  if (req.method === 'GET' && urlPath === '/api/masters') {
    const url = new URL(req.url, 'http://localhost');
    const target = url.searchParams.get('url') || 'http://localhost:9000';
    const refresh = ['1', 'true', 'yes'].includes(String(url.searchParams.get('refresh') || '').toLowerCase());
    try {
      const result = await loadMasters(target, refresh);
      return json(res, 200, result);
    } catch (err) {
      return json(res, 200, { ok: false, error: err.message, ledgers: [], buckets: {}, voucherTypes: [], items: [], units: [] });
    }
  }

  if (req.method === 'POST' && urlPath === '/api/suggest') {
    const payload = await readJson(req);
    try {
      const masters = await loadMasters(tallyUrl(payload), false);
      const suggestion = brain.suggest({ fields: payload.fields || {}, items: payload.items || [], mode: payload.mode, masters });
      suggestion.mastersAt = masters.fetchedAt;
      suggestion.stock = (masters.items || []).length;
      return json(res, 200, suggestion);
    } catch (err) {
      return json(res, 200, { ok: false, error: err.message });
    }
  }

  if (req.method === 'POST' && urlPath === '/api/tally/create') {
    const payload = await readJson(req);
    try {
      const result = await tally.createMaster(tallyUrl(payload), payload, payload.company);
      if (result.ok) dropMasters(tallyUrl(payload));
      return json(res, 200, result);
    } catch (err) {
      return json(res, 200, { ok: false, errors: [err.message], xml: '' });
    }
  }

  if (req.method === 'POST' && urlPath === '/api/auto-sale') {
    const payload = await readJson(req);
    const target = tallyUrl(payload);
    try {
      const masters = await loadMasters(target, Boolean(payload.refresh));
      const result = autoSale.generate(masters, payload.criteria || {});
      if (!result.ok || !payload.post) return json(res, 200, result);
      const vouchers = result.vouchers.map(entry => entry.voucher);
      const posted = await tally.postVouchers(target, vouchers, payload.company);
      result.vouchers.forEach((entry, index) => { if (posted.numbers && posted.numbers[index]) entry.voucher.voucherNo = posted.numbers[index]; });
      return json(res, 200, {
        ...result,
        posted: posted.ok,
        summary: posted.summary,
        errors: posted.errors.length ? posted.errors : result.errors,
        xml: posted.xml,
        response: posted.response
      });
    } catch (err) {
      return json(res, 200, { ok: false, errors: [err.message], vouchers: [] });
    }
  }

  if (req.method === 'POST' && urlPath === '/api/tally/preview') {
    const payload = await readJson(req);
    const built = tally.buildVoucherXml(payload.voucher || {});
    if (!built.ok) return json(res, 400, { ok: false, errors: built.errors, xml: '' });
    return json(res, 200, { ok: true, xml: tally.buildEnvelope([built.xml], payload.company), voucher: built.voucher });
  }

  if (req.method === 'POST' && urlPath === '/api/tally/push') {
    const payload = await readJson(req);
    const list = Array.isArray(payload.vouchers) ? payload.vouchers : [payload.voucher || {}];
    try {
      const result = await tally.postVouchers(tallyUrl(payload), list, payload.company);
      return json(res, 200, {
        ok: result.ok,
        posted: result.created,
        summary: result.summary,
        errors: result.errors,
        company: payload.company || '',
        xml: result.xml,
        response: result.response
      });
    } catch (err) {
      return json(res, 200, { ok: false, errors: [err.message], xml: '', response: '' });
    }
  }

  return null;
}

function serveStatic(req, res, urlPath) {
  const requested = decodeURIComponent(urlPath.split('?')[0]);
  const safe = path.normalize(requested).replace(/^[/\\]+/, '').replace(/^([.][.][\\/])+/g, '');
  const file = safe ? path.join(PUBLIC_DIR, safe) : path.join(PUBLIC_DIR, 'index.html');
  if (!file.startsWith(PUBLIC_DIR) || !fss.existsSync(file) || !fss.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fss.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  try {
    if (urlPath.startsWith('/api/')) {
      const handled = await handleApi(req, res, urlPath);
      if (handled) return;
      return json(res, 404, { ok: false, error: `Unknown endpoint ${urlPath}` });
    }
    return serveStatic(req, res, req.url);
  } catch (err) {
    if (!res.headersSent) return json(res, 400, { ok: false, error: err.message || 'Request failed' });
    res.end();
  }
});

server.listen(PORT, HOST, async () => {
  const engine = await pdfEngine();
  const lang = langFiles('eng');
  console.log(`Tally OCR Desk running at http://localhost:${PORT}`);
  console.log(`  OCR language data : ${lang.ok ? 'ready' : 'missing (' + lang.dir + ')'}`);
  console.log(`  PDF rendering     : ${engine.ok ? engine.label : 'missing - run scripts/setup.ps1'}`);
  console.log(`  Tally XML endpoint: http://localhost:9000`);
});

process.on('SIGINT', async () => { await ocr.dispose(); process.exit(0); });
process.on('SIGTERM', async () => { await ocr.dispose(); process.exit(0); });
