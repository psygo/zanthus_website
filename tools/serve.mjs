// Static server for the local site.
//   node serve.mjs [root=../site] [port=8080]
// / is the working copy, /original/ the untouched mirror of the live site.
// AJAX/REST endpoints answer with a stub so forms never reach the live site.
// /patches/* is served from ../patches, so edits show up on reload.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(HERE, process.argv[2] ?? '../site');
const port = Number(process.argv[3] ?? 8080);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const server = http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/wp-admin/') || url.pathname.startsWith('/wp-json/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: false, data: { message: 'Envio desativado na cópia local.' } }));
      console.log(`stub ${req.method} ${url.pathname}${url.search}`);
      return;
    }
    const isPatch = url.pathname.startsWith('/patches/');
    const base = isPatch ? path.resolve(HERE, '../patches') : root;
    const rel = decodeURIComponent(isPatch ? url.pathname.slice('/patches'.length) : url.pathname);
    let file = path.join(base, rel);
    if (file !== base && !file.startsWith(base + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    // The original used to be a single page here.
    if (url.pathname === '/original.html') {
      res.writeHead(301, { location: '/original/' }).end();
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      // /quem-somos -> /quem-somos/, like WordPress, so relative URLs resolve.
      if (!url.pathname.endsWith('/')) {
        res.writeHead(301, { location: url.pathname + '/' + url.search }).end();
        return;
      }
      file = path.join(file, 'index.html');
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404).end('not found');
        console.log(`404 ${url.pathname}`);
        return;
      }
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(buf);
    });
  });

// If the port is taken (e.g. another serve.mjs is running), try the next ones.
let tryPort = port;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && tryPort < port + 20) {
    console.log(`port ${tryPort} is in use, trying ${tryPort + 1}`);
    server.listen(++tryPort);
  } else {
    throw err;
  }
});
server.on('listening', () => console.log(`serving ${root} at http://localhost:${tryPort}/`));
server.listen(tryPort);
