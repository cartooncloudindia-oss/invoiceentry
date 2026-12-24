const http = require('http');
const { server } = require('./src/app.js');
server.on('request', (req, res) => console.log('REQ:', req.method, req.url));
server.on('error', e => console.error('ERR:', e));

setTimeout(() => {
  const postData = JSON.stringify({
    voucher: {
      mode: 'sale',
      party: 'Kundan Agencies',
      voucherType: 'SALE GST',
      voucherNo: 'TEST1',
      date: '6-10-26',
      amount: 1046.80,
      tax: 49.85,
      taxMode: 'cgst_sgst',
      useInventory: true,
      items: [
        { name: 'Haldi Powder 100gm', unit: 'KG', qty: 5, rate: 93.98, amount: 469.90, gstRate: 5 },
        { name: 'Haldi Powder 180gm', unit: 'PKT', qty: 5, rate: 105.41, amount: 527.05, gstRate: 5 }
      ],
      salesLedger: 'Sale',
      cgstLedger: 'CGST Outward',
      sgstLedger: 'SGST Outward'
    }
  });
  const req = http.request('http://localhost:4173/api/tally/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }
  }, (res) => {
    let data = '';
    res.on('data', chunk => data += chunk);
    res.on('end', () => {
      console.log('Status:', res.statusCode);
      console.log('Body:', data.substring(0, 800));
      process.exit(0);
    });
  });
  req.on('error', (e) => {
    console.error('Request error:', e.message);
    process.exit(1);
  });
  req.write(postData);
  req.end();
}, 3000);