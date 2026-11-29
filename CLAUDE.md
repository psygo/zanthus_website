# CLAUDE.md

## Commits and pushes

+ Claude owns the git history of this repo. Commit each finished, verified change without waiting to be asked, and keep commits small and logical: one concern per commit.
+ Commit on `main`. Once the GitHub remote (`origin`) exists, push after every commit. Until then, commit only.
+ Messages: an imperative summary line of at most 72 characters, a blank line, then a body wrapped at 72 columns that says why the change was made, not just what changed.
+ Never commit `node_modules/`, scratch files, screenshots from testing, or secrets.
+ Never rewrite published history (no force-push, no amending pushed commits) unless the user asks.

## Project rules

+ `site/index.html`, served at `/`, is the working copy: make every change there or in files it loads, such as `patches/`.
+ `site/original.html` is the untouched mirror of the live site. Never edit it by hand; only `tools/mirror.mjs` regenerates it.
+ Documentation goes in `Docs.md`. `README.md` and `TODO.md` belong to the user: don't edit them.
+ Markdown: `+` for bullets, one paragraph per line (no hard wrapping).
