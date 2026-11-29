// Mirrors the zanthus.com.br homepage into ../site as a static site.
//
// Writes site/original.html (faithful copy of the live page) and the assets.
// site/index.html is the working copy: it is only created (original + CSS
// patches) when missing, and never overwritten.
//
// 1. Drives Chrome over the live page at several viewports, scrolling to the
//    bottom so lazy images, Elementor animations and webpack chunks load, and
//    saves every same-origin asset it requests.
// 2. Sweeps the HTML and every saved CSS file for asset URLs the browser did
//    not request (other srcset candidates, unused breakpoints) and fetches them.
// 3. Rewrites asset URLs to root-relative paths, points AJAX/REST endpoints at
//    the local stub in serve.mjs (so a test submission never creates a real
//    lead) and strips analytics/tracking scripts.
//
// Page links (/solucoes/, blog posts...) keep pointing at the live site.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ORIGIN = 'https://zanthus.com.br';
const HOST_RE = /^https?:\/\/(www\.)?zanthus\.com\.br$/;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'site');
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const VIEWPORTS = [
  { width: 1440, height: 900, deviceScaleFactor: 2 },
  { width: 1100, height: 900, deviceScaleFactor: 1 },
  { width: 820, height: 1180, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
];

const saved = new Set();

function localPath(urlStr) {
  const u = new URL(urlStr);
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(OUT, p);
  if (!file.startsWith(OUT + path.sep)) throw new Error(`path escapes mirror: ${urlStr}`);
  return file;
}

async function save(urlStr, buf) {
  const file = localPath(urlStr);
  if (saved.has(file)) return;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, buf);
  saved.add(file);
}

function isAsset(urlStr) {
  const u = new URL(urlStr);
  return HOST_RE.test(u.origin) && /^\/(wp-content|wp-includes)\//.test(u.pathname);
}

async function capture(browser) {
  let html = null;
  for (const vp of VIEWPORTS) {
    const { isMobile, hasTouch, deviceScaleFactor, ...viewport } = vp;
    const ctx = await browser.newContext({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent: UA });
    const page = await ctx.newPage();
    const pending = [];
    page.on('response', (res) => {
      const url = res.url();
      if (!isAsset(url) || res.status() !== 200) return;
      pending.push(res.body().then((b) => save(url, b)).catch(() => {}));
    });
    const doc = await page.goto(ORIGIN + '/', { waitUntil: 'networkidle', timeout: 90_000 });
    if (!html) html = await doc.text();
    // Scroll in steps so waypoint/lazy-load observers fire everywhere.
    await page.evaluate(async () => {
      const step = Math.round(innerHeight * 0.6);
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 250));
      }
      scrollTo(0, 0);
    });
    await page.hover('text=Soluções').catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1500);
    await Promise.all(pending);
    console.log(`captured @${vp.width}px — ${saved.size} files so far`);
    await ctx.close();
  }
  return html;
}

// Absolute asset URLs in HTML/JS/JSON (plain and JSON-escaped forms).
const ABS_RE = /https?:(?:\\?\/){2}(?:www\.)?zanthus\.com\.br((?:\\?\/)(?:wp-content|wp-includes)[^"'\s)<>]*)/g;

function cleanPath(raw) {
  let p = raw.replace(/\\\//g, '/');
  const bs = p.indexOf('\\');
  if (bs >= 0) p = p.slice(0, bs);
  return p.replace(/[?#].*$/, '').replace(/&quot;.*$/, '').replace(/&#0?39;.*$/, '');
}

function urlsInText(text, baseUrl) {
  const out = new Set();
  for (const m of text.matchAll(ABS_RE)) out.add(ORIGIN + cleanPath(m[1]));
  if (baseUrl) {
    for (const m of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
      const ref = m[2].trim();
      if (ref.startsWith('data:') || ref.startsWith('#')) continue;
      try {
        const u = new URL(ref, baseUrl);
        if (isAsset(u.href)) out.add(u.origin.replace(/www\./, '') + cleanPath(u.pathname));
      } catch {}
    }
    for (const m of text.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) {
      try {
        const u = new URL(m[1], baseUrl);
        if (isAsset(u.href)) out.add(ORIGIN + cleanPath(u.pathname));
      } catch {}
    }
  }
  return out;
}

async function fetchMissing(urls) {
  let n = 0;
  for (const url of urls) {
    const file = localPath(url);
    if (saved.has(file)) continue;
    try {
      await fs.access(file);
      saved.add(file);
      continue;
    } catch {}
    const res = await fetch(url, { headers: { 'user-agent': UA } });
    if (!res.ok) {
      console.warn(`  ${res.status} ${url}`);
      continue;
    }
    await save(url, Buffer.from(await res.arrayBuffer()));
    n++;
  }
  return n;
}

async function walk(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const toUrl = (file) => ORIGIN + '/' + path.relative(OUT, file).split(path.sep).map(encodeURIComponent).join('/');

async function sweep(html) {
  let round = 0;
  while (true) {
    const urls = urlsInText(html);
    for (const f of await walk(OUT)) {
      if (!f.endsWith('.css')) continue;
      for (const u of urlsInText(await fs.readFile(f, 'utf8'), toUrl(f))) urls.add(u);
    }
    const n = await fetchMissing(urls);
    console.log(`sweep ${++round}: fetched ${n} more`);
    if (n === 0 || round > 4) break;
  }
}

// Drops the origin from asset/endpoint URLs, leaving /wp-content/... (or the
// JSON-escaped \/wp-content\/...), so everything resolves against the local server.
const REL_RE = /https?:(\\?\/)\1(?:www\.)?zanthus\.com\.br(?=\\?\/(?:wp-content|wp-includes|wp-admin|wp-json)\b)/g;
const relativize = (text) => text.replace(REL_RE, '');

const TRACKERS = [
  /googletagmanager\.com/, // gtag + GTM
  /gtag\(/,
  /clarity\.ms|\(function\(c, l, a, r, i, t, y\)/, // Microsoft Clarity
  /pys-version-script|pysPbidPrefetch|pysOptions|pixelyoursite\/dist\/scripts\/public\.js/, // Facebook pixel
  /visitors-traffic-real-time-statistics|ahc_ajax_front/, // visit logger
];

function stripTrackers(html) {
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (tag) =>
    TRACKERS.some((re) => re.test(tag)) ? '<!-- tracker removed (local mirror) -->' : tag,
  );
  html = html.replace(/<noscript>\s*<(?:iframe|img)\b[^>]*(googletagmanager|facebook\.com\/tr)[\s\S]*?<\/noscript>/g, '');
  return html;
}

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const html = await capture(browser);
  await browser.close();
  await sweep(html);

  for (const f of await walk(OUT)) {
    if (!/\.(css|js|json)$/.test(f)) continue;
    const t = await fs.readFile(f, 'utf8');
    const r = relativize(t);
    if (r !== t) await fs.writeFile(f, r);
  }
  const page = stripTrackers(relativize(html)).replace(
    '<head>',
    '<head>\n<meta name="robots" content="noindex"><!-- local mirror of https://zanthus.com.br/ -->',
  );
  await fs.writeFile(path.join(OUT, 'original.html'), page);
  // Working copy: the same page plus the CSS patches (served from ../patches by
  // serve.mjs). Created once; later runs leave it alone.
  const working = path.join(OUT, 'index.html');
  try {
    await fs.access(working);
    console.log('kept existing index.html (working copy)');
  } catch {
    const patched = page.replace('</body>', '<link rel="stylesheet" href="/patches/gutter-fix.css">\n</body>');
    await fs.writeFile(working, patched);
    console.log('created index.html (working copy)');
  }
  console.log(`done: ${saved.size} assets in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
