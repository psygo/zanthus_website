// Mirrors zanthus.com.br into ../site as a static site.
//
// Pages: every URL in the Yoast sitemaps plus every same-site page link found
// while crawling. Each page is written twice:
//   site/original/<path>/index.html  faithful copy; its links stay inside /original/
//   site/<path>/index.html           working copy; its links stay inside /
// A working copy is created (original + CSS patches) only when missing. On
// later runs the only change made to it is pointing links that still go to
// the live site at their local pages, so hand edits are safe.
//
// Assets (wp-content, wp-includes) are shared by both trees: never hand-edit
// them; put changes in ../patches or in the working pages.
//
// How: Chrome loads every page at a desktop and a mobile width and every
// same-site asset it requests is saved; then the HTML and CSS are swept for
// assets the browser skipped (other srcset sizes, other breakpoints). Asset
// URLs become root-relative, AJAX/REST endpoints go to the stub in serve.mjs
// (so a test submission never creates a real lead) and trackers are removed.
// While crawling, third-party requests and the site's own tracking endpoints
// are blocked so the crawl doesn't show up in Zanthus's analytics.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ORIGIN = 'https://zanthus.com.br';
const HOST_RE = /^https?:\/\/(www\.)?zanthus\.com\.br$/;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'site');
const ORIG = path.join(OUT, 'original');
const PATCHES = ['/patches/gutter-fix.css'];
const CONCURRENCY = 3;
const MAX_PAGES = 500;
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const VIEWPORTS = [
  { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];

// ---------------------------------------------------------------- URLs

// Paths that are never pages: WordPress internals, feeds, embeds.
const NOT_PAGE_RE =
  /^\/(wp-admin|wp-login\.php|wp-json|wp-content|wp-includes|xmlrpc\.php|cdn-cgi|original)(\/|$)|\/(feed|embed|trackback)\/?$/;

// Normalized page path ("/solucoes/zapp/") of a same-site page URL, else null.
function pagePath(urlStr) {
  let u;
  try {
    u = new URL(urlStr, ORIGIN);
  } catch {
    return null;
  }
  if (!HOST_RE.test(u.origin) || u.search) return null;
  let p = u.pathname;
  if (NOT_PAGE_RE.test(p) || /\.[a-z0-9]{2,5}$/i.test(p)) return null;
  if (!p.endsWith('/')) p += '/';
  return p;
}

function isAsset(urlStr) {
  const u = new URL(urlStr);
  return HOST_RE.test(u.origin) && /^\/(wp-content|wp-includes)\//.test(u.pathname);
}

// Every same-site page linked from a page (absolute, JSON-escaped or root-relative).
function pageLinks(html) {
  const out = new Set();
  for (const m of html.matchAll(/https?:(?:\\?\/){2}(?:www\.)?zanthus\.com\.br(?:\\?\/[^"'\s<>()&\\]*)*/g)) {
    const p = pagePath(m[0].replace(/\\\//g, '/').replace(/[#].*$/, ''));
    if (p) out.add(p);
  }
  for (const m of html.matchAll(/href=["'](\/[^"'#]*)/g)) {
    const p = pagePath(m[1]);
    if (p) out.add(p);
  }
  return out;
}

async function sitemapPaths() {
  const get = async (url) => (await fetch(url, { headers: { 'user-agent': UA } })).text();
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const paths = new Set(['/']);
  for (const map of locs(await get(`${ORIGIN}/sitemap_index.xml`))) {
    for (const url of locs(await get(map))) {
      const p = pagePath(url);
      if (p) paths.add(p);
    }
  }
  return paths;
}

// ---------------------------------------------------------------- assets

const saved = new Set();

function assetFile(urlStr) {
  const file = path.join(OUT, decodeURIComponent(new URL(urlStr).pathname));
  if (!file.startsWith(OUT + path.sep)) throw new Error(`path escapes mirror: ${urlStr}`);
  return file;
}

async function save(urlStr, buf) {
  const file = assetFile(urlStr);
  if (saved.has(file)) return;
  saved.add(file);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, buf);
}

// Absolute asset URLs in HTML/JS/JSON (plain and JSON-escaped forms).
const ABS_ASSET_RE = /https?:(?:\\?\/){2}(?:www\.)?zanthus\.com\.br((?:\\?\/)(?:wp-content|wp-includes)[^"'\s)<>]*)/g;

function cleanPath(raw) {
  let p = raw.replace(/\\\//g, '/');
  const bs = p.indexOf('\\');
  if (bs >= 0) p = p.slice(0, bs);
  return p.replace(/[?#].*$/, '').replace(/&quot;.*$/, '').replace(/&#0?39;.*$/, '');
}

function assetUrlsIn(text, baseUrl) {
  const out = new Set();
  for (const m of text.matchAll(ABS_ASSET_RE)) out.add(ORIGIN + cleanPath(m[1]));
  if (baseUrl) {
    for (const m of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
      const ref = m[2].trim();
      if (ref.startsWith('data:') || ref.startsWith('#')) continue;
      try {
        const u = new URL(ref, baseUrl);
        if (isAsset(u.href)) out.add(ORIGIN + cleanPath(u.pathname));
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

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function fetchMissing(urls) {
  let n = 0;
  for (const url of urls) {
    const file = assetFile(url);
    if (saved.has(file)) continue;
    if (await exists(file)) {
      saved.add(file);
      continue;
    }
    const res = await fetch(url, { headers: { 'user-agent': UA } });
    if (!res.ok) {
      if (!url.endsWith('/')) console.warn(`  ${res.status} ${url}`); // dir URLs from configs 403
      continue;
    }
    await save(url, Buffer.from(await res.arrayBuffer()));
    n++;
  }
  return n;
}

async function walk(dir, skip = new Set()) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!skip.has(p)) out.push(...(await walk(p, skip)));
    } else out.push(p);
  }
  return out;
}

const assetDirs = () => ['wp-content', 'wp-includes'].map((d) => path.join(OUT, d));
const toUrl = (file) => ORIGIN + '/' + path.relative(OUT, file).split(path.sep).map(encodeURIComponent).join('/');

async function sweep(pages) {
  for (let round = 1; round <= 5; round++) {
    const urls = new Set();
    for (const html of pages.values()) for (const u of assetUrlsIn(html)) urls.add(u);
    for (const dir of assetDirs()) {
      if (!(await exists(dir))) continue;
      for (const f of await walk(dir)) {
        if (f.endsWith('.css')) for (const u of assetUrlsIn(await fs.readFile(f, 'utf8'), toUrl(f))) urls.add(u);
      }
    }
    const n = await fetchMissing(urls);
    console.log(`sweep ${round}: fetched ${n} more`);
    if (n === 0) break;
  }
}

// ---------------------------------------------------------------- crawl

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Blocks everything that isn't the site itself, plus its own tracking/AJAX
// endpoints, so crawling doesn't register visits, pixels or form traffic.
async function blockTracking(ctx) {
  await ctx.route(
    (u) => !HOST_RE.test(u.origin) || /^\/(wp-admin|wp-json)\//.test(u.pathname),
    (route) => route.abort(),
  );
}

async function crawl(seeds) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const pages = new Map(); // final path -> raw HTML
  const aliases = new Map(); // requested path -> final path (redirects)
  const failed = [];
  const queue = [...seeds];
  const seen = new Set(seeds);
  let active = 0;

  // One long-lived context per viewport and worker, so the HTTP cache spares
  // the live server from re-serving shared CSS/JS for every page.
  async function worker(id) {
    const ctxs = [];
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ ...vp, userAgent: UA });
      await blockTracking(ctx);
      ctxs.push(ctx);
    }
    for (;;) {
      const p = queue.shift();
      if (!p) {
        if (active === 0) break;
        await sleep(200);
        continue;
      }
      active++;
      try {
        await visit(p, ctxs);
      } catch (e) {
        failed.push(p);
        console.warn(`  failed ${p}: ${e.message.split('\n')[0]}`);
      } finally {
        active--;
      }
    }
    for (const ctx of ctxs) await ctx.close();
  }

  async function visit(p, ctxs) {
    for (const [i, ctx] of ctxs.entries()) {
      const page = await ctx.newPage();
      const pending = [];
      page.on('response', (res) => {
        const url = res.url();
        if (isAsset(url) && res.status() === 200) pending.push(res.body().then((b) => save(url, b)).catch(() => {}));
      });
      try {
        const doc = await page.goto(ORIGIN + p, { waitUntil: 'networkidle', timeout: 90_000 });
        if (i === 0) {
          const finalPath = pagePath(page.url());
          const type = doc?.headers()['content-type'] ?? '';
          if (!doc || doc.status() >= 400 || !finalPath || !type.includes('text/html')) {
            const why = !doc ? 'no response' : !finalPath ? 'left the site' : doc.status() >= 400 ? doc.status() : type;
            console.warn(`  skipped ${p} (${why})`);
            return;
          }
          if (finalPath !== p) aliases.set(p, finalPath);
          if (pages.has(finalPath)) return;
          const html = await doc.text();
          pages.set(finalPath, html);
          seen.add(finalPath);
          for (const link of pageLinks(html)) {
            if (!seen.has(link) && seen.size < MAX_PAGES) {
              seen.add(link);
              queue.push(link);
            }
          }
          console.log(`page ${String(pages.size).padStart(3)} ${finalPath}${finalPath !== p ? `  (from ${p})` : ''}`);
        }
        await page.evaluate(async () => {
          const step = Math.round(innerHeight * 0.8);
          for (let y = 0; y < document.body.scrollHeight && y < 40_000; y += step) {
            scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 100));
          }
        });
        await page.waitForLoadState('networkidle').catch(() => {});
        await Promise.all(pending);
      } finally {
        await page.close();
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)));
  await browser.close();
  return { pages, aliases, failed };
}

// ---------------------------------------------------------------- rewriting

// Drops the origin from asset/endpoint URLs, leaving /wp-content/... (or the
// JSON-escaped \/wp-content\/...), so they resolve against the local server.
const REL_RE = /https?:(\\?\/)\1(?:www\.)?zanthus\.com\.br(?=\\?\/(?:wp-content|wp-includes|wp-admin|wp-json)\b)/g;
const relativize = (text) => text.replace(REL_RE, '');

const TRACKERS = [
  /googletagmanager\.com/, // gtag + GTM (which also loads Hotjar, DoubleClick...)
  /gtag\(/,
  /clarity\.ms|\(function\(c, l, a, r, i, t, y\)/, // Microsoft Clarity
  /pys-version-script|pysPbidPrefetch|pysOptions|pixelyoursite\/dist\/scripts\/public\.js/, // Facebook pixel
  /visitors-traffic-real-time-statistics|ahc_ajax_front/, // visit logger
];

function stripTrackers(html) {
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (tag) =>
    TRACKERS.some((re) => re.test(tag)) ? '<!-- tracker removed (local mirror) -->' : tag,
  );
  return html.replace(/<noscript>\s*<(?:iframe|img)\b[^>]*(googletagmanager|facebook\.com\/tr)[\s\S]*?<\/noscript>/g, '');
}

// Points links to mirrored pages at their local copy under `prefix` ('' for
// the working tree, '/original' for the original). Links to anything not
// mirrored (search, feeds, other sites) and form actions keep their target.
function localizeLinks(html, prefix, local, aliases) {
  const target = (rawPath) => {
    const p = pagePath(ORIGIN + (rawPath || '/'));
    const t = p && (aliases.get(p) ?? p);
    return t && local.has(t) ? prefix + t : null;
  };
  const split = (s) => {
    const i = s.indexOf('#');
    return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i)];
  };
  html = html.replace(/(?<!action=["'])https?:\/\/(?:www\.)?zanthus\.com\.br(\/[^"'\s<>()&\\]*)?/g, (m, rest = '') => {
    const [p, hash] = split(rest);
    const t = target(p);
    return t ? t + hash : m;
  });
  html = html.replace(/https?:\\\/\\\/(?:www\.)?zanthus\.com\.br((?:\\\/[^"'\s<>()&\\]*)*)/g, (m, rest) => {
    const [p, hash] = split(rest.replace(/\\\//g, '/'));
    const t = target(p);
    return t ? (t + hash).replace(/\//g, '\\/') : m;
  });
  if (prefix) {
    html = html.replace(/(href=["'])(\/[^"'#?]*)(#[^"']*)?(?=["'])/g, (m, attr, p, hash = '') => {
      if (p === prefix || p.startsWith(prefix + '/')) return m;
      const t = target(p);
      return t ? attr + t + hash : m;
    });
  }
  return html;
}

const pageFile = (root, p) => {
  const file = path.join(root, decodeURIComponent(p), 'index.html');
  if (!file.startsWith(root + path.sep)) throw new Error(`path escapes mirror: ${p}`);
  return file;
};

async function writeFile(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

const redirectPage = (to) =>
  `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">` +
  `<meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${to}">` +
  `<a href="${to}">${to}</a>\n`;

async function writePages(pages, aliases) {
  const local = new Set(pages.keys());
  const counts = { created: 0, relinked: 0, unchanged: 0 };
  for (const [p, html] of pages) {
    const base = stripTrackers(relativize(html)).replace(
      /<head(\s[^>]*)?>/,
      (h) => `${h}\n<meta name="robots" content="noindex"><!-- local mirror of ${ORIGIN}${p} -->`,
    );
    await writeFile(pageFile(ORIG, p), localizeLinks(base, '/original', local, aliases));

    const work = pageFile(OUT, p);
    if (await exists(work)) {
      const cur = await fs.readFile(work, 'utf8');
      const next = localizeLinks(cur, '', local, aliases);
      if (next !== cur) await fs.writeFile(work, next);
      counts[next !== cur ? 'relinked' : 'unchanged']++;
    } else {
      const links = PATCHES.map((href) => `<link rel="stylesheet" href="${href}">`).join('\n');
      await writeFile(work, localizeLinks(base.replace('</body>', `${links}\n</body>`), '', local, aliases));
      counts.created++;
    }
  }
  for (const [from, to] of aliases) {
    if (local.has(from)) continue;
    await writeFile(pageFile(ORIG, from), redirectPage('/original' + to));
    if (!(await exists(pageFile(OUT, from)))) await writeFile(pageFile(OUT, from), redirectPage(to));
  }
  return counts;
}

// ---------------------------------------------------------------- main

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const seeds = await sitemapPaths();
  console.log(`${seeds.size} pages in the sitemaps`);
  const { pages, aliases, failed } = await crawl(seeds);
  console.log(`crawled ${pages.size} pages, ${aliases.size} redirects, ${failed.length} failures`);
  await sweep(pages);

  for (const dir of assetDirs()) {
    for (const f of await walk(dir)) {
      if (!/\.(css|js|json)$/.test(f)) continue;
      const t = await fs.readFile(f, 'utf8');
      const r = relativize(t);
      if (r !== t) await fs.writeFile(f, r);
    }
  }
  const counts = await writePages(pages, aliases);
  await fs.rm(path.join(OUT, 'original.html'), { force: true }); // pre-multi-page location
  console.log(`working copies: ${counts.created} created, ${counts.relinked} relinked, ${counts.unchanged} unchanged`);
  console.log(`done: ${pages.size} pages, ${saved.size} assets in ${OUT}`);
  if (failed.length) console.log(`failed: ${failed.join(' ')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
