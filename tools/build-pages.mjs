// Builds a static copy of the working site for GitHub Pages, which serves a
// project site under a subpath (https://<user>.github.io/<repo>/).
//   node build-pages.mjs [--base /zanthus_website] [--out ../_site]
//
// Copies site/ and patches/ into the output, then in every HTML and CSS file:
//   + prefixes root-relative URLs (/assets/…, /wp-content/…, page paths,
//     href="/") with the base path, including the JSON-escaped ones (\/…)
//     in inline configs;
//   + (HTML) sets robots to noindex, nofollow, so this copy never competes
//     with zanthus.com.br in search results.
// JS files are copied untouched: plugins build URLs by concatenation there
// (url + '/assets'), which a rewrite would break. Also writes what serve.mjs
// does on the fly: the /original.html redirect.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const base = arg('--base', '/zanthus_website').replace(/\/+$/, ''); // '' for a site served at the root
if (base && !/^\/[\w.-]+(\/[\w.-]+)*$/.test(base)) throw new Error(`--base must look like /name, got ${base}`);
const out = path.resolve(arg('--out', path.join(ROOT, '_site')));

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'site'), out, { recursive: true });
fs.cpSync(path.join(ROOT, 'patches'), path.join(out, 'patches'), { recursive: true });

// Only paths whose first segment exists at the top of the site (plus the
// WordPress endpoints serve.mjs stubs) count as site URLs. A URL must start
// right after a quote, '(', '=', ',', ';' (end of &quot;) or whitespace, so
// dates like 11/09/2025 and paths inside paths are left alone.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = [...fs.readdirSync(out), 'wp-admin', 'wp-json'].filter((n) => !n.startsWith('.')).map(esc).join('|');
const START = `(?<=[\\s"'(=,;]|^)`;
const plainRe = new RegExp(`${START}/(?=(?:${names})(?:[/"'?#)\\s,&;]|$))`, 'gm');
const escapedRe = new RegExp(`${START}\\\\/(?=(?:${names})\\\\/)`, 'gm');
const homeRe = /(\b(?:href|action)=["']|url=)\/(?=["'#?])/g; // href="/", href="/#…", refresh url=/
const robotsRe = /<meta\s+name=["']robots["'][^>]*>\s*/gi;
const NOINDEX = '<meta name="robots" content="noindex, nofollow">';

function rewrite(text, isHtml) {
  let n = 0;
  const count = (to) => () => (n++, to);
  text = text
    .replace(plainRe, count(`${base}/`))
    .replace(escapedRe, count(`${base.replace(/\//g, '\\/')}\\/`))
    .replace(homeRe, (_, pre) => (n++, `${pre}${base}/`));
  if (isHtml) {
    text = text.replace(robotsRe, '');
    text = /<head\b[^>]*>/i.test(text) ? text.replace(/<head\b[^>]*>/i, (h) => `${h}${NOINDEX}`) : NOINDEX + text;
  }
  return { text, n };
}

const stats = { html: 0, css: 0, urls: 0 };
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|css)$/.test(e.name)) {
      const isHtml = e.name.endsWith('.html');
      const { text, n } = rewrite(fs.readFileSync(p, 'utf8'), isHtml);
      fs.writeFileSync(p, text);
      stats[isHtml ? 'html' : 'css']++;
      stats.urls += n;
    }
  }
})(out);

const to = `${base}/original/`;
fs.writeFileSync(
  path.join(out, 'original.html'),
  `<!doctype html><meta charset="utf-8">${NOINDEX}<meta http-equiv="refresh" content="0; url=${to}"><a href="${to}">${to}</a>\n`,
);
fs.writeFileSync(path.join(out, '.nojekyll'), '');

console.log(`built ${path.relative(process.cwd(), out) || out} for base "${base || '/'}": ${stats.html} HTML and ${stats.css} CSS files, ${stats.urls} URLs prefixed`);
