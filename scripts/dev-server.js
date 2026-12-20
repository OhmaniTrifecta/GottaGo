// Local test server: serves the site and runs /api/* like Vercel would, storing files in .localdata/.
// Usage: ADMIN_PASSCODE=test node scripts/dev-server.js   (then open http://localhost:3000)
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
process.env.LOCAL_STORE = process.env.LOCAL_STORE || path.join(root, '.localdata');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  if (u.pathname.startsWith('/api/') && !u.pathname.includes('_')) {
    const f = path.join(root, u.pathname + '.js');
    if (!fs.existsSync(f)) return res.status(404).end();
    req.query = Object.fromEntries(u.searchParams);
    try { await require(f)(req, res); } catch (e) { console.error(e); res.status(500).end(); }
    return;
  }
  let f = path.join(root, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return res.status(404).end('Not found');
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
}).listen(process.env.PORT || 3000, () => console.log('GottaGo on http://localhost:' + (process.env.PORT || 3000)));
