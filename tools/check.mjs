// Checks the local site end to end.
//   node check.mjs [baseUrl=http://localhost:8080] [--static] [--pages /,/quem-somos/]
//
// baseUrl may include a path, for a copy served under a subpath, such as the
// GitHub Pages build (https://<user>.github.io/<repo>). --pages limits the
// browser part to the listed page paths: a full run against GitHub Pages
// (628 loads) trips its rate limit and ends in 429s.
//
// Static (no browser): every root-relative page link in both trees points at
// a page that exists, and which links still go to the live site.
// Browser: loads every page of the working tree (and every page of the
// original tree) at desktop and mobile widths and reports local files that
// fail to load, JS errors, and requests that still reach zanthus.com.br.
// Requests to the live site are blocked, so the check never touches it.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..', 'site');
const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:8080';
const staticOnly = args.includes('--static');
const origin = new URL(base).origin;
const only = args.includes('--pages') ? new Set((args[args.indexOf('--pages') + 1] ?? '').split(',').filter(Boolean)) : null;
const LIVE_RE = /(^|\.)zanthus\.com\.br$/;

async function htmlFiles(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['wp-content', 'wp-includes'].includes(e.name)) out.push(...(await htmlFiles(p)));
    } else if (e.name === 'index.html') out.push(p);
  }
  return out;
}

const urlPath = (file) => '/' + path.relative(SITE, path.dirname(file)).split(path.sep).filter(Boolean).map((s) => s + '/').join('');

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ static checks

const files = await htmlFiles(SITE);
const pages = [];
for (const f of files) {
  const html = await fs.readFile(f, 'utf8');
  if (html.includes('http-equiv="refresh"')) continue; // redirect stubs
  pages.push({ file: f, path: urlPath(f), html });
}
const working = pages.filter((p) => !p.path.startsWith('/original/'));
const original = pages.filter((p) => p.path.startsWith('/original/'));
console.log(`${working.length} working pages, ${original.length} original pages`);

const brokenLinks = new Map();
const liveLinks = new Map();
const crossLinks = [];
for (const p of pages) {
  for (const m of p.html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/g)) {
    const href = m[1].replace(/&amp;/g, '&');
    if (/^https?:\/\/(www\.)?zanthus\.com\.br/.test(href)) {
      liveLinks.set(href, (liveLinks.get(href) ?? 0) + 1);
      continue;
    }
    if (!href.startsWith('/') || href.startsWith('//')) continue;
    const target = href.replace(/[?#].*$/, '');
    if (/^\/(wp-content|wp-includes|patches)\//.test(target)) continue;
    const inOriginal = p.path.startsWith('/original/');
    if (inOriginal !== (target === '/original/' || target.startsWith('/original/'))) crossLinks.push(`${p.path} -> ${href}`);
    const file = path.join(SITE, decodeURIComponent(target), target.endsWith('/') ? 'index.html' : '');
    if (!(await exists(file))) brokenLinks.set(href, [...(brokenLinks.get(href) ?? []), p.path]);
  }
}
console.log(`\nbroken local links: ${brokenLinks.size}`);
for (const [href, from] of brokenLinks) console.log(`  ${href}  (on ${from.length} pages, e.g. ${from[0]})`);
console.log(`links crossing between the working and original trees: ${crossLinks.length}`);
for (const c of crossLinks.slice(0, 10)) console.log(`  ${c}`);
console.log(`links still going to the live site: ${liveLinks.size} distinct`);
for (const [href, n] of [...liveLinks].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${String(n).padStart(4)}x ${href}`);

if (staticOnly) process.exit(0);

// ------------------------------------------------------------ browser checks

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const VIEWPORTS = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];
const problems = [];
if (only) {
  const unknown = [...only].filter((o) => !pages.some((p) => p.path === o));
  if (unknown.length) console.log(`\n--pages: no such page: ${unknown.join(', ')}`);
}
const queue = [...working, ...original].filter((p) => !only || only.has(p.path)).flatMap((p) => VIEWPORTS.map((vp) => ({ p, vp })));
const total = queue.length;

async function worker() {
  const ctxs = new Map();
  for (const vp of VIEWPORTS) {
    const { name, ...opts } = vp;
    const ctx = await browser.newContext(opts);
    ctxs.set(name, ctx);
  }
  for (let job; (job = queue.shift()); ) {
    const ctx = ctxs.get(job.vp.name);
    const page = await ctx.newPage();
    const issues = new Set();
    await page.route(
      (u) => LIVE_RE.test(u.hostname),
      (route) => {
        issues.add(`live request ${route.request().url()}`);
        return route.abort();
      },
    );
    page.on('request', (r) => {
      // same host but outside the base path: a root-relative URL the build didn't prefix
      if (r.url().startsWith(origin + '/') && !r.url().startsWith(base + '/')) issues.add(`outside the base path: ${r.url().slice(origin.length)}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().startsWith(origin + '/')) issues.add(`${r.status()} ${r.url().slice(origin.length)}`);
    });
    page.on('pageerror', (e) => issues.add(`JS error: ${e.message.split('\n')[0]}`));
    try {
      await page.goto(base + job.p.path, { waitUntil: 'networkidle', timeout: 60_000 });
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight && y < 30_000; y += 700) {
          scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 60));
        }
      });
      await page.waitForLoadState('networkidle').catch(() => {});
    } catch (e) {
      issues.add(`load failed: ${e.message.split('\n')[0]}`);
    }
    await page.close();
    for (const i of issues) problems.push({ page: job.p.path, vp: job.vp.name, issue: i });
  }
  for (const ctx of ctxs.values()) await ctx.close();
}

await Promise.all(Array.from({ length: 4 }, worker));
await browser.close();

const byIssue = new Map();
for (const { page, vp, issue } of problems) byIssue.set(issue, [...(byIssue.get(issue) ?? []), `${page} (${vp})`]);
console.log(`\nbrowser: ${total} page loads, ${byIssue.size} distinct problems`);
for (const [issue, where] of byIssue) console.log(`  ${issue}\n      on ${where.length}: ${where.slice(0, 3).join(', ')}${where.length > 3 ? ', …' : ''}`);
process.exit(byIssue.size || brokenLinks.size ? 1 : 0);
