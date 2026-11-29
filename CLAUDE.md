# CLAUDE.md

## Commits and pushes

+ Claude owns the git history of this repo. Commit each finished, verified change without waiting to be asked, and keep commits small and logical: one concern per commit.
+ Commit on `main`, except redesign work: that lives on the `redesign` branch and is pushed to `origin/redesign` until the user decides to merge it. Push after every commit.
+ `README.md` and `TODO.md` belong to the user: never edit them. Their changes must always reach `main` and every other branch:
  + Check `git status` for changes to them at the start of each task and before each of your commits.
  + Commit them as they are, on their own, on `main` (switch to `main` first; their edits carry over), and push. The message summarizes what the user changed.
  + Then merge `main` into every other branch (`git branch` lists them; today that's `redesign`) and push each one. If a merge conflicts in files other than these two, resolve it keeping both sides' intent.
  + Sync with merges, never by rebasing or cherry-picking, so published history stays intact.
+ Every push to `redesign` deploys it to GitHub Pages at <https://psygo.github.io/zanthus_website/> (see Docs.md). After such a push, confirm the deploy succeeded (`gh run list --workflow pages.yml`). If pages changed, check them once it's live with `node tools/check.mjs https://psygo.github.io/zanthus_website --pages <changed paths>`. Never run the full check against Pages: it trips GitHub's rate limit.
+ Messages: an imperative summary line of at most 72 characters, a blank line, then a body wrapped at 72 columns that says why the change was made, not just what changed. Merge commits too.
+ Never commit `node_modules/`, scratch files, screenshots from testing, or secrets. The repo is public.
+ Never rewrite published history (no force-push, no amending pushed commits) unless the user asks.

## Project rules

+ The working copy is every page under `site/` outside `site/original/` (the homepage is `site/index.html`, served at `/`). Make every change there or in files the pages load, such as `patches/`.
+ `site/original/`, served at `/original/`, is the untouched mirror of the live site. Never edit it by hand; only `tools/mirror.mjs` regenerates it.
+ `site/wp-content/` and `site/wp-includes/` are shared by both trees, so never hand-edit them: a change there would also alter the original. Override in `patches/` instead.
+ After changing pages or patches, run `node tools/check.mjs` (with the server running) before committing.
+ Documentation goes in `Docs.md`. `README.md` and `TODO.md` belong to the user (see above for committing them).
+ Markdown: `+` for bullets, one paragraph per line (no hard wrapping).
