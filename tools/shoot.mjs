// Screenshots a page at several widths and reports broken/leaking requests.
//   node shoot.mjs <url> <outPrefix> [widths=1440,1200,1100,1024,900,768,390] [--full]
// Requests to the live zanthus.com.br host are blocked and listed, so a local
// mirror that still depends on the live site shows up immediately.

import { chromium } from 'playwright-core';

const [url, prefix, widthsArg] = process.argv.slice(2);
const full = process.argv.includes('--full');
const widths = (widthsArg && !widthsArg.startsWith('--') ? widthsArg : '1440,1200,1100,1024,900,768,390')
  .split(',')
  .map(Number);
const isLocal = new URL(url).hostname === 'localhost';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const width of widths) {
  const mobile = width < 768;
  const ctx = await browser.newContext({
    viewport: { width, height: mobile ? 844 : 1000 },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await ctx.newPage();
  const leaks = new Set();
  const broken = new Set();
  if (isLocal) {
    await page.route(
      (u) => /(^|\.)zanthus\.com\.br$/.test(u.hostname),
      (route) => {
        leaks.add(route.request().url());
        return route.abort();
      },
    );
  }
  page.on('response', (r) => r.status() >= 400 && broken.add(`${r.status()} ${r.url()}`));
  page.on('pageerror', (e) => broken.add(`JS error: ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle', timeout: 90_000 });
  if (full) {
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 400) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 150));
      }
      scrollTo(0, 0);
    });
    await page.waitForTimeout(2500);
  } else {
    await page.waitForTimeout(1500);
  }
  await page.screenshot({ path: `${prefix}_${width}.png`, fullPage: full });
  console.log(`${width}px → ${prefix}_${width}.png`);
  for (const l of leaks) console.log(`  leak  ${l}`);
  for (const b of broken) console.log(`  error ${b}`);
  await ctx.close();
}
await browser.close();
