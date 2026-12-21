#!/usr/bin/env node
'use strict';
/*
 * Dev proxy for web Lampa (SPEC §8.2). Dependency-free; listens on 127.0.0.1 only.
 *   GET|POST /?url=<enc>  -> forwards to <url>; X-Uak-H-<Name> request headers become <Name>
 *   OPTIONS               -> CORS preflight (X-Uak-H-* makes every request non-simple)
 *   GET /uakino-lite.js   -> dist/uakino-lite.js, re-read on each request
 * Mimics the Android native client: follows redirects, default User-Agent "Mozilla/5.0",
 * Content-Length > 2 MiB -> "[Response too large, skipped]", network failure -> dropped connection (status 0).
 * Usage: node tools/dev-proxy.js [port]
 */
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const HOST = '127.0.0.1';
const PORT = 8787;
const PREFIX = 'x-uak-h-';
const MAX_BODY = 2 * 1024 * 1024;
const TOO_LARGE = '[Response too large, skipped]';
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 30000;
const DEFAULT_DIST = path.join(__dirname, '..', 'dist', 'uakino-lite.js');
const PASS_HEADERS = ['content-type', 'content-encoding'];

function cors(extra) {
  return Object.assign({ 'Access-Control-Allow-Origin': '*' }, extra);
}

function upstreamHeaders(reqHeaders) {
  const out = { 'user-agent': 'Mozilla/5.0' };
  for (const [name, value] of Object.entries(reqHeaders)) {
    if (name.startsWith(PREFIX)) out[name.slice(PREFIX.length)] = value;
  }
  return out;
}

function forward(target, method, headers, body, redirects, done) {
  const lib = target.protocol === 'https:' ? https : http;
  const h = Object.assign({}, headers);
  if (body.length) h['content-length'] = String(body.length);
  const req = lib.request(target, { method, headers: h, timeout: TIMEOUT_MS }, (res) => {
    const location = res.headers.location;
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && location && redirects < MAX_REDIRECTS) {
      res.resume();
      const keep = res.statusCode === 307 || res.statusCode === 308;
      const next = Object.assign({}, headers);
      if (!keep) delete next['content-type'];
      forward(new URL(location, target), keep ? method : 'GET', next, keep ? body : Buffer.alloc(0), redirects + 1, done);
      return;
    }
    done(null, res);
  });
  req.on('timeout', () => req.destroy(new Error('upstream timeout')));
  req.on('error', (err) => done(err));
  req.end(body);
}

function createServer(opts = {}) {
  const dist = opts.dist || DEFAULT_DIST;
  const log = opts.log || console.log;

  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${HOST}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors({
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*',
        'Access-Control-Max-Age': '600'
      }));
      res.end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/uakino-lite.js') {
      fs.readFile(dist, (err, data) => {
        if (err) {
          res.writeHead(404, cors({ 'Content-Type': 'text/plain' }));
          res.end(`no build at ${dist}: run npm run build`);
          return;
        }
        res.writeHead(200, cors({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' }));
        res.end(data);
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
      forward(target, req.method, upstreamHeaders(req.headers), body, 0, (err, up) => {
        if (err) {
          log(`proxy ${req.method} ${target.href} failed: ${err.message}`);
          res.destroy();
          return;
        }
        log(`proxy ${req.method} ${target.href} -> ${up.statusCode}`);
        if (Number(up.headers['content-length']) > MAX_BODY) {
          up.destroy();
          res.writeHead(200, cors({ 'Content-Type': 'text/plain' }));
          res.end(TOO_LARGE);
          return;
        }
        const headers = cors();
        for (const name of PASS_HEADERS) if (up.headers[name]) headers[name] = up.headers[name];
        res.writeHead(up.statusCode, headers);
        up.pipe(res);
      });
    });
  });
}

if (require.main === module) {
  const port = Number(process.argv[2]) || PORT;
  createServer().listen(port, HOST, () => {
    console.log(`UAKino dev proxy on http://${HOST}:${port}/`);
    console.log(`plugin: http://${HOST}:${port}/uakino-lite.js`);
    console.log(`in Lampa console: Lampa.Storage.set('uak_dev_proxy', 'http://${HOST}:${port}/')`);
  });
}

module.exports = { createServer };
