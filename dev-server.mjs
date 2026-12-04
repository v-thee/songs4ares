import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const publicDir = path.join(root, 'public');
const apiDir = path.join(root, 'api');

// Lightweight .env loader (no external dependency needed)
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(root, '.env'));
loadEnvFile(path.join(root, '.env.local'));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function resolveStaticPath(pathname) {
  if (pathname === '/' || pathname === '/index.html') return path.join(publicDir, 'index.html');
  if (pathname === '/login' || pathname === '/login.html') return path.join(publicDir, 'login.html');
  if (pathname === '/register' || pathname === '/register.html') return path.join(publicDir, 'register.html');
  if (pathname === '/app' || pathname === '/app.html') return path.join(publicDir, 'app.html');
  if (pathname.startsWith('/u/') || pathname.startsWith('/p/')) return path.join(publicDir, 'persona.html');

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(publicDir, safePath);
  if (candidate.startsWith(publicDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost:3000'}`);
    const pathname = reqUrl.pathname;

    if (pathname.startsWith('/api/')) {
      const rel = pathname.slice(5).replace(/\/+$/, '');
      if (rel.split('/').some((seg) => seg.startsWith('_'))) {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
      const handlerPath = path.join(apiDir, `${rel}.js`);
      if (!handlerPath.startsWith(apiDir) || !fs.existsSync(handlerPath)) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'API route not found' }));
        return;
      }
      const mod = await import(`${pathToFileURL(handlerPath).href}?t=${Date.now()}`);
      await mod.default(req, res);
      return;
    }

    const filePath = resolveStaticPath(pathname);
    if (!filePath) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    if (ext === '.html' || filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`SONG4ARES running at http://localhost:${port}`);
});
