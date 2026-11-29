# Zanthus website

Work on improving <https://zanthus.com.br/>, a WordPress site built with Elementor Pro on the Hello theme.

## Layout

+ `site/`: the local site, built from a static mirror of every page of the live site (first taken 2026-11-29).
  + Everything outside `site/original/` is the working copy, served at `/`: what we change from here on. Pages keep their live paths (`/quem-somos/` is `site/quem-somos/index.html`), link to each other locally and load `patches/gutter-fix.css` on top of the mirrored page.
  + `original/`, served at `/original/`, is the same pages as the live site serves them, bugs included, with links that stay inside `/original/`. Keep it untouched as the before-picture. The old `/original.html` URL redirects there.
  + `wp-content/` and `wp-includes/` hold the images, CSS and JS that both trees share. Don't edit them by hand; override in `patches/`.
+ `patches/`: CSS meant to be pasted into the live WordPress, served at `/patches/`.
+ `tools/`: mirror, local server, site checker and screenshot script (Playwright driving the installed Google Chrome).

## Running

```sh
cd tools
npm install
node serve.mjs                 # http://localhost:8080/ (working copy) and /original/
node mirror.mjs                # refresh ../site/original/ and the assets from the live site
node check.mjs [baseUrl] [--static] [--pages /,/quem-somos/]   # broken links/files, JS errors, requests reaching the live site
node shoot.mjs <url> <prefix> [1440,1100,390] [--full]   # screenshots + broken/leaking requests
node build-pages.mjs [--base /zanthus_website] [--out ../_site]   # the GitHub Pages build
```

If port 8080 is taken, `serve.mjs` moves to the next free port and prints the address.

## GitHub Pages

The `redesign` branch is published at <https://psygo.github.io/zanthus_website/>, with the original site at `/zanthus_website/original/`. The site is public, but every page carries `noindex, nofollow`.

+ `.github/workflows/pages.yml` deploys on every push to `redesign`. It can also be run by hand from the Actions tab, on the `redesign` branch. The `github-pages` environment allows deploys from `main` and `redesign` only. When the redesign is merged, change the workflow's branch to `main`.
+ `tools/build-pages.mjs` builds `_site/` (ignored by git). Pages serves the site under `/zanthus_website/`, and every URL in the site is root-relative, so the build prefixes them in the HTML and CSS. JS files are left alone. It also adds `noindex` and the `/original.html` redirect.
+ Pages is static, so the `admin-ajax.php`/`wp-json` stub from `serve.mjs` doesn't exist there. Those requests return 404 (the job pages make one on load), and forms on mirrored pages fail without sending anything.
+ To check the deployed site, list the pages to load: `node check.mjs https://psygo.github.io/zanthus_website --pages /,/quem-somos/`. A full run (628 page loads) trips GitHub's rate limit, and Pages then answers 429 to this machine for a while. To check a build locally, serve its parent folder (`node serve.mjs <dir containing zanthus_website/> 8090`) and pass `http://localhost:8090/zanthus_website`.

## What the mirror does

+ Finds the pages from the Yoast sitemaps (`/sitemap_index.xml`) plus every same-site link found while crawling: the pages, blog posts, job openings, and category, tag and pagination archives.
+ Loads each page in Chrome at a desktop and a mobile width, scrolling to the bottom, and saves every `wp-content`/`wp-includes` file it requests. It then sweeps the HTML and CSS for asset URLs the browser skipped (other `srcset` sizes, fonts) and downloads those too. While crawling it blocks third-party requests and the site's own tracking endpoints, so the crawl doesn't count as visits in Zanthus's analytics.
+ Rewrites `site/original/` and the assets on every run. A working-copy page is created only when it's missing. On later runs the only change made to an existing one is pointing links that still go to the live site at their local page, so hand edits are safe.
+ Rewrites asset URLs to root-relative paths and links between mirrored pages to local paths. Links to anything that isn't mirrored (the search form, feeds, other sites such as the Mailchimp e-book pages) still go to the live site.
+ Removes tracking: gtag/GTM (which also loads Hotjar and DoubleClick), Microsoft Clarity, the Facebook pixel (PixelYourSite) and the visitor-stats plugin.
+ Points `admin-ajax.php` and `wp-json` at a stub in `serve.mjs`, so submitting the form locally never creates a real lead.
+ The YouTube video still streams from YouTube.

## Redesign (branch `redesign`)

On this branch `/` is a new homepage, built as plain HTML, CSS and a little JS so it can later move to Astro or be rebuilt in Elementor. The other pages are still the mirrored ones, and `/original/` is the live site's homepage for comparison.

+ Files: `site/index.html`, plus `site/assets/` for CSS, JS, the self-hosted font (Plus Jakarta Sans, one variable file), the icon sprite (Lucide, ISC licence) and optimized images.
+ Logo, in `assets/img/`:
  + `zanthus-logo.svg` is the full logo; `zanthus-logo-branco.svg` is the same in white, for dark backgrounds, like the original white PNG.
  + `zanthus-simbolo.svg` is the stylized Z alone.
  + `favicon.svg` is the symbol on a white rounded tile; `favicon-32.png` and `apple-touch-icon.png` are rendered from it.
  + Zanthus publishes no vector logo, so these were traced with potrace, one layer per colour (navy `#02335C`, gray `#AAAFAC`): the symbol from the 500px favicon JPEG, the lettering from the 539px logo PNG. They're sharp at any size, but they're traces of small images. If Zanthus has the original vector file (AI, EPS, PDF or SVG), use that instead.
+ Brand: navy `#0a1f3a`/`#0e315a` and cyan `#019dcd` from the current site. Buttons and links use a darker cyan, `#00749d`, so white text keeps 4.5:1 contrast. Each product keeps the accent colour of its logo.
+ All copy and figures come from Zanthus's own site and posts. Two things are placeholders:
  + The dashboard in the hero is an illustration, to be replaced by real Zeus Retail screenshots.
  + The contact form sends nothing; it shows a "prototype" message.
+ First view on mobile: 15 requests and 234 KB, against 150 requests and 4.9 MB for the original homepage served locally without its trackers.
+ Inconsistencies found in Zanthus's content, to confirm with them:
  + Store count: 9,000 on the homepage, 4,000 on "Quem somos".
  + Years: "+44 anos" on the homepage, but the company was founded in 1978. The redesign says "Desde 1978".
  + The logos labelled as clients are technology partners (Toshiba, Epson…). The redesign labels them as partners.

## The side-gutter bug

Elementor gives the sections side padding (30px, 15px on mobile) only from the tablet breakpoint (≤1024px) down. On desktop the content box is 1170px wide (the header's is 1300px) with no padding. So between 1025px and about 1230px the logo, the header button, the hero form and most section content sat flush against the viewport edges. The form's −5px column-gap margin also made the page scroll sideways by 5px. In the same range the header menu wrapped "Contato" onto a second line until about 1300px, and the e-book cards sat 2px from the edges on mobile.

`patches/gutter-fix.css` fixes all of this, and the working copy at `/` loads it. Above 1300px it changes nothing; that was checked by a pixel diff at 1440px. To apply it on the live site, paste it into Appearance → Customize → Additional CSS. Its selectors are specific enough to also work from Elementor → Site Settings → Custom CSS.

Caveats:

+ The patch targets a few elements by Elementor `data-id`: header row `67fbf346`, nav column `1235d15f`, and e-book section `8325d8f` with its cards row `0cddcfb`. These ids live in the global header and footer templates and stay stable unless those templates are rebuilt.
+ The desktop rule pads every top-level section, so it also applies on other pages. Only the homepage and the global header and footer were checked.
+ The fix inside Elementor itself would be to set desktop left/right padding on each section. A broader option is to raise the tablet breakpoint (Site Settings → Layout → Breakpoints) to about 1230px, which also moves the hamburger menu and every tablet layout up to that width.
