const http = require('http');
const { server } = require('./src/app.js');
server.on('request', (req, res) => console.log('REQ:', req.method, req.url));
server.on('error', e => console.error('ERR:', e));

setTimeout(() => {
  const postData = JSON.stringify({ fields: { party: 'Kundan Agencies', mode: 'purchase' } });
  const req = http.request('http://localhost:4173/api/suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }
  }, (res) => {
    let data = '';
    res.on('data', chunk => data += chunk);
    res.on('end', () => {
      console.log('Status:', res.statusCode);
      console.log('Body:', data.substring(0, 500));
      process.exit(0);
    });
  });
  req.on('error', (e) => {
    console.error('Request error:', e.message);
    process.exit(1);
  });
  req.write(JSON.stringify({ fields: { party: 'Kundan Agencies', mode: 'purchase' } }));
  req.end();
}, 3000);