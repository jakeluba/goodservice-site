# goodservicegame.com

The website for **Good Service**, a transit puzzle game: a one-page landing
page and the free web demo, served free by GitHub Pages from this repository.

**Draft (2026-12-12).** The copy, screenshots and links are for the owner to
edit. Nothing here is live until the steps below are done.

```
index.html             the landing page (no framework, no build step, no trackers)
assets/site.css        its styles: the game's palette, square geometry, Oxanium
assets/fonts/          Oxanium (SIL OFL, OFL.txt), the game's own font files
assets/img/            screenshots (1600 px JPEG) and the icon
demo/                  the staged web demo; generated, do not edit by hand
demo/VERSION           the game commit the demo was staged from
scripts/update-demo.sh restages the demo from a network-game checkout
CNAME                  goodservicegame.com (GitHub Pages' custom domain)
.nojekyll              serve files as they are (no Jekyll build)
```

## Editing the page

- Text: `index.html`. Keep it short and factual, and never show a planner's
  (PAR) network or a hint that gives one away.
- **Steam wishlist link:** set `STEAM_WISHLIST_URL` near the end of
  `index.html`. While it is empty, both "Wishlist on Steam" buttons stay
  hidden (the same idea as `DEMO_WISHLIST_URL` in the game's `maps/demo.js`,
  which needs setting and restaging too).
- Screenshots: captured with Playwright from the staged demo at
  deviceScaleFactor 2 (2560×1520), downscaled to 1600 px JPEG. They show
  player-style networks (from the certified candidate routes, not the
  planner's witness routes) on maps 3004 and 2001. The hero shot is clean (no
  interface); only the 2001 shot keeps the score panel (70.7%), so people see
  there is a score to chase.
- Footer says "Full game in development". No mailing list or contact address
  (owner, 2026-12-12).

## Updating the demo

```bash
scripts/update-demo.sh ../network-game     # restage, replace demo/, write demo/VERSION
git add -A demo && git commit -m "Demo: game <sha>"
```

The script runs `node tools/stage-demo.cjs` in the game checkout, copies
`demo-dist/` to `demo/` and refuses any file over 50 MB. Before uploading,
run the game's own check there: `node tools/check-demo-stage.cjs <playwright dir>`.
Size on 2026-12-12: 37 MB in 1,066 files (GitHub Pages: 1 GB per site,
100 MB per file). Pictures carry no `?v=` cache parameter, so after a demo
update that changes artwork, players may see old pictures until their
browser cache expires (GitHub Pages sets a short cache time, about 10
minutes from memory; not checked).

## Going live (owner)

**Wait for the trademark.** Don't point the domain here until the
"Good Service" trademark application is filed (`RELEASE_PLAN.md`, M0
decision 14, title protection, before the Steam page in M2). A public site
under the name before the filing makes it easier for someone else to file
first. Steps 1–2 can be done now: they publish nothing at the domain.

> The IP addresses and record formats below are from memory and were **not**
> checked against GitHub's docs in this session (docs.github.com was not
> reachable). Check them on GitHub's page "Managing a custom domain for your
> GitHub Pages site" before changing DNS.

### 1. GitHub Pages

1. Merge `claude/site-setup` into `main`.
2. Repository **Settings → Pages**: Source "Deploy from a branch", branch
   `main`, folder `/ (root)`. Save. The site appears at
   `https://jakeluba.github.io/goodservice-site/` within a few minutes.
3. Optional but recommended, before the DNS change: verify the domain, so no
   other GitHub account can claim it. Your **profile** (not the repository)
   **Settings → Pages → Add a domain**: enter `goodservicegame.com`. GitHub
   shows a TXT record, host `_github-pages-challenge-jakeluba`, with a value
   it generates. Add that TXT record at GoDaddy (step 2), then click
   **Verify** (it can take up to 24 hours to be seen).

### 2. GoDaddy DNS (after the trademark filing)

GoDaddy → **My Products → goodservicegame.com → DNS → DNS Records**:

1. **Delete the parked records:** the `A` record for `@` that points to
   GoDaddy's parking page ("Parked"), and any `CNAME` for `www` that points
   to GoDaddy. Also turn off domain forwarding if it is on.
2. **Add four `A` records** for `@` (name `@`, TTL 1 hour or default):

   | Type | Name | Value |
   | --- | --- | --- |
   | A | @ | 185.199.108.153 |
   | A | @ | 185.199.109.153 |
   | A | @ | 185.199.110.153 |
   | A | @ | 185.199.111.153 |

   Optional IPv6, four `AAAA` records for `@`: `2606:50c0:8000::153`,
   `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`.
3. **Add a `CNAME`**: name `www`, value `jakeluba.github.io` (no repository
   name, no `https://`).
4. Keep the optional verification `TXT` record from step 1.3.

### 3. Custom domain and HTTPS

1. Repository **Settings → Pages → Custom domain**: `goodservicegame.com`
   (the `CNAME` file in this repository already says so). Save. GitHub runs
   a DNS check; wait until it passes.
2. DNS can take up to 24–48 hours to propagate. Check with
   `dig goodservicegame.com +short` (the four 185.199.x.153 addresses) and
   `dig www.goodservicegame.com +short` (`jakeluba.github.io.` then the same).
3. Once GitHub has issued the certificate (the Pages settings page says so),
   tick **Enforce HTTPS**. If the box is greyed out, wait and reload; it can
   take up to an hour after the DNS check passes.
4. Open `https://goodservicegame.com/` and `https://www.goodservicegame.com/`
   (should redirect to the apex), and `https://goodservicegame.com/demo/`.

## Privacy

The page loads nothing from other sites: no analytics, trackers, cookies,
web fonts from a CDN or embedded videos. The demo saves progress only in the
player's own browser (localStorage).
