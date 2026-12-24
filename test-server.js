const http = require('http');
const { server } = require('./src/app.js');

server.on('request', (req, res) => {
  console.log('Request:', req.method, req.url);
});

server.on('error', (err) => {
  console.error('Server error:', err);
});

setTimeout(() => {
  http.get('http://localhost:4173/api/health', (res) => {
    let data = '';
    res.on('data', chunk => data += chunk);
    res.on('end', () => {
      console.log('Status:', res.statusCode);
      console.log('Body:', data);
      process.exit(0);
    });
  }).on('error', (e) => {
    console.error('Request error:', e.message);
    process.exit(1);
  });
}, 3000);