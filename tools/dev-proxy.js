#!/usr/bin/env node
'use strict';
/*
 * Dev proxy for web Lampa (SPEC §8.2). Dependency-free; listens on 127.0.0.1 only.
 *   GET|POST /?url=<enc>  -> forwards to <url>; X-Uak-H-<Name> request headers become <Name>
 *   OPTIONS               -> CORS preflight (X-Uak-H-* makes every request non-simple)
 *   GET /rkino.js         -> dist/rkino.js, re-read on each request, after a prelude that sets uak_dev_proxy
 *   GET /rkino.version.txt -> the Version embedded in that dist (the prelude is not part of the Version)
 *   GET /lampa/...        -> web Lampa from lampa.mx, so the page itself is on 127.0.0.1
 * Mimics the Android native client: follows redirects, default User-Agent "Mozilla/5.0",
 * Content-Length > 2 MiB -> "[Response too large, skipped]", network failure -> dropped connection (status 0).
 * Upstream goes through global fetch, which also adds "Accept-Language: *" when the plugin sends none.
 * Usage: node tools/dev-proxy.js [port]; in the Claude sandbox prefix env NODE_USE_ENV_PROXY=1.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { VERSION_FILE, embeddedVersion } = require('./build.js');

const HOST = '127.0.0.1';
const PORT = 8787;
const PREFIX = 'x-uak-h-';
const MAX_BODY = 2 * 1024 * 1024;
const TOO_LARGE = '[Response too large, skipped]';
const TIMEOUT_MS = 30000;
const DEFAULT_DIST = path.join(__dirname, '..', 'dist', 'rkino.js');
// http: the TLS handshake with lampa.mx failed from Node and curl here (21.12.2026).
const DEFAULT_LAMPA = 'http://lampa.mx';
// No content-encoding: fetch hands over the decoded body.
const PASS_HEADERS = ['content-type'];

function cors(extra) {
  return Object.assign({ 'Access-Control-Allow-Origin': '*' }, extra);
}

// Saves the manual Lampa.Storage.set step in the browser console; never part of dist.
function devPrelude(base) {
  return "/* RKino dev proxy */ if (typeof Lampa !== 'undefined' && Lampa.Storage) " +
    "Lampa.Storage.set('uak_dev_proxy', '" + base + "');\n";
}

function upstreamHeaders(reqHeaders) {
  const out = { 'user-agent': 'Mozilla/5.0' };
  for (const [name, value] of Object.entries(reqHeaders)) {
    if (name.startsWith(PREFIX)) out[name.slice(PREFIX.length)] = value;
  }
  return out;
}

// Global fetch, not node:https: Cloudflare challenges node:https on uakino search where fetch and curl pass.
function forward(target, method, headers, body) {
  return fetch(target, {
    method,
    headers,
    body: method === 'POST' ? body : undefined,
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
}

function createServer(opts = {}) {
  const dist = opts.dist || DEFAULT_DIST;
  const lampa = opts.lampa || DEFAULT_LAMPA;
  const log = opts.log || console.log;

  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${HOST}`);
    log(`${req.method} ${url.pathname} from ${req.headers.origin || '-'}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors({
        // Chrome asks this before a public page (lampa.mx) may reach 127.0.0.1.
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*',
        'Access-Control-Max-Age': '600'
      }));
      res.end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/rkino.js') {
      fs.readFile(dist, (err, data) => {
        if (err) {
          res.writeHead(404, cors({ 'Content-Type': 'text/plain' }));
          res.end(`no build at ${dist}: run npm run build`);
          return;
        }
        res.writeHead(200, cors({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' }));
        res.end(devPrelude(`http://${req.headers.host || `${HOST}:${PORT}`}/`) + data);
      });
      return;
    }

    // From the dist itself: a Version file beside it may be stale against the rkino.js served above.
    if (req.method === 'GET' && url.pathname === `/${VERSION_FILE}`) {
      fs.readFile(dist, 'utf8', (err, data) => {
        const version = err ? null : embeddedVersion(data);
        if (!version) {
          res.writeHead(404, cors({ 'Content-Type': 'text/plain' }));
          res.end(`no Version in ${dist}: run npm run build`);
          return;
        }
        res.writeHead(200, cors({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }));
        res.end(version);
      });
      return;
    }

    // Chrome blocks public pages (lampa.mx) from 127.0.0.1, so web Lampa is served from here too.
    if (req.method === 'GET' && url.pathname === '/lampa') {
      res.writeHead(302, { Location: '/lampa/' });
      res.end();
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/lampa/')) {
      const target = lampa + url.pathname.slice('/lampa'.length) + url.search;
      forward(target, 'GET', { 'user-agent': req.headers['user-agent'] || 'Mozilla/5.0' }).then(async (up) => {
        const data = Buffer.from(await up.arrayBuffer());
        const headers = {};
        for (const name of PASS_HEADERS) if (up.headers.get(name)) headers[name] = up.headers.get(name);
        res.writeHead(up.status, headers);
        res.end(data);
      }).catch((err) => {
        log(`lampa ${target} failed: ${err.message}`);
        res.destroy();
      });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
      res.writeHead(405, cors());
      res.end();
      return;
    }

    let target = null;
    try {
      target = new URL(url.searchParams.get('url'));
    } catch (e) {
      target = null;
    }
    if (url.pathname !== '/' || !target || !/^https?:$/.test(target.protocol)) {
      res.writeHead(400, cors({ 'Content-Type': 'text/plain' }));
      res.end('expected /?url=<http(s) url>');
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      forward(target, req.method, upstreamHeaders(req.headers), body).then(async (up) => {
        log(`proxy ${req.method} ${target.href} -> ${up.status}`);
        if (Number(up.headers.get('content-length')) > MAX_BODY) {
          up.body && up.body.cancel();
          res.writeHead(200, cors({ 'Content-Type': 'text/plain' }));
          res.end(TOO_LARGE);
          return;
        }
        const data = Buffer.from(await up.arrayBuffer());
        const headers = cors();
        for (const name of PASS_HEADERS) if (up.headers.get(name)) headers[name] = up.headers.get(name);
        res.writeHead(up.status, headers);
        res.end(data);
      }).catch((err) => {
        log(`proxy ${req.method} ${target.href} failed: ${err.message}`);
        res.destroy();
      });
    });
  });
}

if (require.main === module) {
  const port = Number(process.argv[2]) || PORT;
  createServer().listen(port, HOST, () => {
    console.log(`RKino dev proxy on http://${HOST}:${port}/`);
    console.log(`plugin: http://${HOST}:${port}/rkino.js`);
    console.log(`web Lampa: http://${HOST}:${port}/lampa/ (add the plugin URL above in its Extensions)`);
  });
}

module.exports = { createServer };
