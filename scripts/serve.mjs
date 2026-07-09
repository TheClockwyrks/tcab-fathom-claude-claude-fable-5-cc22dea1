// Tiny static file server that mounts dist/ under a NON-root sub-path, the
// way the finished build is played back. Used by the verification and proof
// scripts.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname } from 'node:path';

const ROOT = new URL('../dist', import.meta.url).pathname;
const BASE = '/runs/test-123/build';
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let path = url.pathname;
  if (!path.startsWith(BASE)) {
    res.writeHead(404).end('outside base path');
    return;
  }
  path = path.slice(BASE.length) || '/';
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('not found: ' + path);
  }
});

server.listen(PORT, () => {
  console.log(`serving ${ROOT} at http://localhost:${PORT}${BASE}/`);
});
