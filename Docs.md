# Zanthus website

Work on improving <https://zanthus.com.br/>, a WordPress site built with Elementor Pro on the Hello theme.

## Layout

+ `site/`: the local site, built from a static mirror of the live homepage taken 2026-11-29.
  + `index.html`, served at `/`, is the working copy: what we change from here on. It currently loads `patches/gutter-fix.css` on top of the mirrored page.
  + `original.html`, served at `/original.html`, is faithful to the live page, bugs included. Keep it untouched as the before-picture.
+ `patches/`: CSS meant to be pasted into the live WordPress, served at `/patches/`.
+ `tools/`: the mirror script, a local server and a screenshot script (Playwright driving the installed Google Chrome).

## Running

```sh
cd tools
npm install
node serve.mjs                 # http://localhost:8080/ (working copy) and /original.html
node mirror.mjs                # refresh ../site/original.html and the assets from the live site
node shoot.mjs <url> <prefix> [1440,1100,390] [--full]   # screenshots + broken/leaking requests
```

If port 8080 is taken, `serve.mjs` moves to the next free port and prints the address.

## What the mirror does

+ `mirror.mjs` rewrites `site/original.html` and the assets on every run. It creates `site/index.html` only when it's missing and never overwrites it, so the working copy is safe.
+ Loads the live page in Chrome at four viewports, scrolling to the bottom, and saves every `wp-content`/`wp-includes` file it requests. It then sweeps the HTML and CSS for asset URLs the browser skipped (other `srcset` sizes, fonts) and downloads those too.
+ Rewrites asset URLs to root-relative paths. Links to other pages (Soluções, blog posts…) still go to the live site.
+ Removes tracking: gtag/GTM (which also loads Hotjar and DoubleClick), Microsoft Clarity, the Facebook pixel (PixelYourSite) and the visitor-stats plugin.
+ Points `admin-ajax.php` and `wp-json` at a stub in `serve.mjs`, so submitting the form locally never creates a real lead.
+ The YouTube video still streams from YouTube.
+ Only the homepage is mirrored.

## The side-gutter bug

Elementor gives the sections side padding (30px, 15px on mobile) only from the tablet breakpoint (≤1024px) down. On desktop the content box is 1170px wide (the header's is 1300px) with no padding. So between 1025px and about 1230px the logo, the header button, the hero form and most section content sat flush against the viewport edges. The form's −5px column-gap margin also made the page scroll sideways by 5px. In the same range the header menu wrapped "Contato" onto a second line until about 1300px, and the e-book cards sat 2px from the edges on mobile.

`patches/gutter-fix.css` fixes all of this, and the working copy at `/` loads it. Above 1300px it changes nothing; that was checked by a pixel diff at 1440px. To apply it on the live site, paste it into Appearance → Customize → Additional CSS. Its selectors are specific enough to also work from Elementor → Site Settings → Custom CSS.

Caveats:

+ The patch targets a few elements by Elementor `data-id`: header row `67fbf346`, nav column `1235d15f`, and e-book section `8325d8f` with its cards row `0cddcfb`. These ids live in the global header and footer templates and stay stable unless those templates are rebuilt.
+ The desktop rule pads every top-level section, so it also applies on other pages. Only the homepage and the global header and footer were checked.
+ The fix inside Elementor itself would be to set desktop left/right padding on each section. A broader option is to raise the tablet breakpoint (Site Settings → Layout → Breakpoints) to about 1230px, which also moves the hamburger menu and every tablet layout up to that width.
