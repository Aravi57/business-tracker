import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
await import('./env.mjs');
const mock = process.argv.includes('--mock'), port = mock ? 8796 : 8795;
const { handle } = await import('../server/live.js');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const root = resolve('public');
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/api/rpc' && req.method === 'POST' && !mock) {
    try {
      const chunks = []; for await (const c of req) chunks.push(c);
      const out = await handle(new Request(`http://localhost:${port}${path}`, { method: 'POST', headers: req.headers, body: Buffer.concat(chunks) }), [`http://localhost:${port}`, `http://127.0.0.1:${port}`]);
      res.writeHead(out.status, Object.fromEntries(out.headers)).end(await out.text());
    } catch (e) { console.error(e.message); res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: 'server', message: e.message } })); }
    return;
  }
  try {
    let file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(root + sep)) throw 0;
    if (mock && path === '/store.js') file = 'dev/mock-store.js';
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': `${types[extname(file)]}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}${mock ? ' (sample data)' : ''}`));
