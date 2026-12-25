# Maintaining the docs

How to keep the user guide (`docs/`) and the in-app Help page (`src/data/helpTopics.js`) in
step with the app. **This is a contributor note, not part of the user guide.**

## What's connected to what

- `docs/README.md` + `docs/01`–`07-*.md` — the Markdown guide. Images: `../public/guide/*.png`.
- `src/data/helpTopics.js` — the in-app `/help` page (`src/pages/Help.jsx` draws it): a short
  How-do-I list, 2–4 lines per answer, each linking to its docs heading. Images: `/guide/*.png`.
  `src/test/helpTopics.test.js` keeps answers short and fails if a linked heading is renamed.
- `public/guide/*.png` — **one** screenshot set, shared by both. Don't duplicate images.

When you change UI under `src/pages/` or `src/components/`, update the matching `docs/NN-*.md`
**and**, if a Help answer covers it, that topic in `helpTopics.js`, then re-capture any affected
screenshots. Detail belongs in `docs/` only (#220 I): keep Help answers short. If you rename a
docs heading, update the topic's `guide` anchor.

## Regenerating screenshots

For phone header and Grid updates, run `node scripts/captureLayoutGuide.mjs`
against the isolated server below. It refreshes `home-mobile.png`, `wall-mobile.png`,
`gallery-filmstrip.png`, `gallery-grid.png` and `help-overview.png` at 430 × 920,
plus `home.png`, `wall.png` and `gallery-grid-desktop.png` at 1280 × 900. Home is `/`;
the Wall is the default view at `/gallery`.

For capture-only updates, run `node scripts/captureIntakeGuide.mjs`
against the isolated server below. This refreshes `artist-capture.png` (430 × 920),
`settings.png` with the iPhone-only Shortcut setup copy, and `help-overview.png`.
Artists (Wall and the other views) uses `AddArtistModal`; screenshot analysis must be started
explicitly, never by silently adding a key or sending a paid request during capture.

For Brief card changes, run `GUIDE_URL=http://localhost:15474 node scripts/captureBriefCardGuide.mjs`
against the isolated local-backend server. It refreshes `brief-idea-editor.png` at
430 × 920 and `brief-card-preview.png` at 1280 × 900, using fictional references only.
The second image is linked from the Ideas guide. Real iPhone Safari sharing is a
separate acceptance check; Chromium emulation cannot prove native share-sheet activation.

Screenshots are captured against the dev server with Playwright at a phone viewport
(`430 × 920`), plus a couple at desktop width (`1280 × 900`). Capture **viewport** shots,
not `fullPage` — the fixed bottom nav floats to the middle on full-page captures.

A phone *viewport* is not a phone: a resized desktop context still reports
`hover: hover`, so the seven `can-hover:opacity-0` controls (Wall captions,
Brief's remove-photo ×, the filmstrip rank nudges) photograph as **hidden**, while a real
iPhone shows them. To capture what a phone actually renders, use a mobile browser
context — `browser.newContext({ viewport: { width: 430, height: 920 }, isMobile: true,
hasTouch: true })` — which reports `hover: none`. Most of the image set predates that
distinction and was shot with the plain viewport; the two Grid shots were re-captured
with a mobile context for #70.

The grid card's own handle and **+** are no longer in that group: since #70 they appear
only with **⇅ Reorder** on, so a default Grid shot has bare cards either way. Shoot Grid
with Reorder **off** — that is the view people arrive in.

1. Start a dev server pinned to the offline backend so seeded data can't sync to a
   real account: `VITE_BACKEND=local VITE_AUTH_BACKEND=local VITE_AI_RELAY_URL= VITE_PRIVATE_OWNER_ID= VITE_OWNER_EMAIL= VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run dev -- --port 5174 --strictPort` (then capture against
   http://localhost:5174).
2. **Seed with the demo dataset, never real artist imagery.** These screenshots are
   committed and published — the curated images under `public/images/artists/` are
   third-party portfolio work that must never appear in them (this bit us once:
   pre-July-2026 captures shipped real artists' photos). Visit `/?demo=1` — it seeds
   a fictional session, 6 artists with AI-generated tattoo photographs, and 3 ideas
   (`src/data/demoSeed.js`). Boards and Concepts aren't in the seed; inject them via
   Playwright `evaluate` using base-relative paths from `src/data/demoArtwork.js`, writing BOTH
   the `tattoo_*` and `tattoo_remote_*` localStorage keys so sync keeps them, then
   reload:

   ```js
   // Boards — { id, name, description, ideaIds[], cover } (demo idea ids:
   // demo-idea-forest, demo-idea-eclipse, demo-idea-geometry)
   // Concepts — { id, prompt, imageUrl, response, tags[], createdAt, updatedAt }
   // See scripts/captureGuide.mjs for the current safe fixture and capture pattern.
   ```
3. Run `node scripts/captureGuide.mjs` (or set `GUIDE_URL` for another local port).
   To refresh individual images, use `GUIDE_ONLY=nav-more,manage-list node scripts/captureGuide.mjs`.
   Use comma-separated names without `.png`. Both passes still run. The script writes the
   selected images only after both passes succeed and all requested names match.
   It captures the public demo surfaces below. Then run the fictional refinement
   capture described later for the four remaining images.
   Keep the existing filenames:

   | Route | Files |
   |---|---|
   | `/` | `home.png` (desktop), `home-mobile.png` (phone), `nav-more.png` (desktop, More open) |
   | `/plan` | `plan.png`, `plan-desktop.png`, `taste-over-time.png` (desktop, scrolled to Your taste over time) |
   | `/gallery` | `wall.png` (desktop, default Wall view), `wall-mobile.png` (phone), `wall-viewer.png` (desktop, a Wall photo open with HUD visible), `gallery-filmstrip.png`, `gallery-grid.png`, `gallery-grid-desktop.png`, `gallery-compare.png`, `compare-finalists.png` (`?view=compare&idea=demo-idea-forest`, with Mora marked attending UK Tattoo Fest 2027), `artist-detail.png`, `guest-spots.png` (`?artist=vesper_noctis`, seeded London trip), `ranking-intro.png` (Tools → Rank, before Start), `ranking-swipe.png` (after Start) |
   | `/gallery?mode=manage` | `manage-list.png`, `manage-artist-expanded.png` |
   | `/brief` | `brief-list.png`, `brief-idea-editor.png` |
   | `/brief?tab=boards` | `boards-list.png`, `board-editor.png` |
   | `/conventions` | `conventions.png`, `show-pack.png`, `show-pack-viewer.png` (see `captureShowPackGuide.mjs` below) |
   | `/studios` | `studios.png` |
   | `/concepts` | `concepts.png` (desktop, composer open), `concept-card.png` (desktop, concept full-screen with `I` panel open) |
   | `/settings` | `settings.png` |
   | `/help` | `help-overview.png` |

   The v2 surfaces (`home*`, `wall*`, `nav-more`, `concepts*`) are laptop-first — capture those at
   `1280 × 900`; the classic pages keep the phone viewport.

   (Doing this with the Playwright MCP: resize → navigate → `browser_evaluate` to seed → reload →
   wait ~1.5s for images → `browser_take_screenshot` per state, clicking view toggles / opening
   modals as needed.)

For Concepts → Ideas guide captures, run
`GUIDE_URL=http://localhost:15484 node scripts/captureConceptIdeasGuide.mjs` against
an isolated local-backend server. It refreshes `concept-idea-picker.png` and
`concept-idea-draft.png` at 430 × 920 using fictional Japanese-inspired demo images.

For Radar and its Offline pack (#209), run
`GUIDE_URL=http://localhost:15519 node scripts/captureShowPackGuide.mjs` against an isolated
local-backend server (a `vite preview` of a local-env build works too). With the clock pinned
to 26 Nov 2026 it refreshes `conventions.png`, then marks two demo artists as going to UK
Tattoo Fest, prepares their pack and captures `show-pack.png` (the ready card) and
`show-pack-viewer.png` (the pack opened), all at 430 × 920.

For the 3D arm guide capture, run
`GUIDE_URL=http://localhost:15494 node scripts/captureArmGuide.mjs` against an isolated
local-backend server. It refreshes `concept-arm.png` at 430 × 920 from the fictional
hourglass design in `public/models/designs/`, waiting for the view to settle first.

For the desktop Blender on-body renders in `docs/images/`, run `npm run render:demo-guide`
(uses only `public/models/designs/` fictional artwork; see
[Blender guide](BLENDER.md#demo-and-guide-renders)).

## Demo image assets

Demo artwork ships as 1024 × 1536 WebP images (at most 350 KiB each) and
384 × 576 thumbnails (at most 80 KiB each). Only full image paths are stored;
`ArtistImage` derives responsive candidates from the allowlisted manifest. Keep
legacy SVGs for saved references. New artwork needs a new immutable filename and
demo seed version. The bounded shipped demo WebPs are precached for offline use;
personal reference images are cached on demand. Personalised artwork requires explicit
public-use consent before being added to the repository.

## Auditing touch targets

```bash
VITE_BACKEND=local npm run dev -- --port 5174
npx playwright install chromium   # once
npm run audit:targets -- http://localhost:5174
```

`scripts/auditTouchTargets.mjs` walks every route in a **mobile** browser context,
measures each interactive control, and lists anything under 44 × 44. It reports; it
never fails. The judgement is in `src/a11y/touchTargets.js` and is unit-tested — this
is the same pure-module-plus-thin-wrapper split the service worker uses.

It exists because the source scan in `src/test/a11yAffordances.spec.js` **cannot** do
this job, and it is worth understanding why before trusting a green suite here. That
scan reads `w-N` / `h-N` classes, so:

- a control sized by padding (`px-2 py-1`) has no size it can read, and
- `<button>{label}</button>` is indistinguishable from a button holding a sentence.

The Artists view switcher sat at 24 × 28 for months with every test passing (#73). If
you are changing control sizes, the browser is the only thing that can tell you the
truth — as with the `can-hover` media wrapper, which also survives only in a real
mobile context.

### It also checks nothing is covered

Growing targets is what makes them overlap, so the audit hit-tests each control's
centre after scrolling it into view, and reports anything a tap would miss. Scrolling
first matters: the fixed bottom nav covers whatever is under it at some scroll
position, and reporting that would bury the real finding.

**Its blind spot, and the guard for it:** the pass only looks at controls, so it cannot
see a control covering *non-interactive* content. That is exactly how #76's worst
regression appeared — the filmstrip's Instagram link was grown to 44pt with `-my-3`
and covered the artist's name, so tapping the name opened Instagram. The victim was an
`<h3>`, invisible to the audit. What is visible is the technique, so
`a11yAffordances.spec.js` fails any 44pt growth class combined with a negative margin.
**Grow the layout, never pull the target over its neighbour.**

## Browser tests (e2e)

```bash
npx playwright install chromium   # once
npm run test:e2e                  # builds, serves, runs the public demo suite
npx playwright test e2e/stl.e2e.js --project=iphone   # one file
npx playwright show-trace test-results/public/<test>/trace.zip   # after a failure
```

`playwright.config.js` builds the app twice and serves both builds with `vite preview`:
one at `/` on :4179, and one with `VITE_BASE=/sable/` on :4180, matching the public
demo. Both use the **offline local backend**. Every run rebuilds (about 20 seconds).
`E2E_REUSE=1` reuses servers already on those ports for a faster loop, but anything
answering there counts, including an old build or another checkout. Rebuild
(`npm run build`) after changing app code, or you are testing yesterday's `dist/` (the
same trap as a stale dev server).
Service workers are **blocked** by default so a cached build can't hide a change; only
the offline tests opt back in (`test.use({ serviceWorkers: 'allow' })`).
Every test starts from the fictional `?demo=1` data (`openDemo` in `e2e/fixtures.js`),
fails on any uncaught page error, and never touches a real key or Google: the one
Gemini call is intercepted with `page.route`.

Storage fixtures must select the active user's remote key from
`tattoo_local_session.user.id`, for example
`tattoo_remote_<user-id>_artistsMeta`. The demo reset also keeps the legacy
`tattoo_remote_artistsMeta` seed snapshot; it is not the active store. Do not
select the first matching key or patch every matching namespace. Persistence
checks must read the active remote store and still verify the saved photo after reload.

Three projects: **iphone** (390×844, `isMobile`, touch; runs almost everything),
**desktop** (`*.desktop.e2e.js`: hover and keyboard) and **iphone-subpath**
(`*.subpath.e2e.js`). What each file guards:

| File | Guards |
|---|---|
| `layout` | No route or gallery view wider than the screen at 320/375/390/414/440px; Wall controls do not collide and phone Grid labels wrap within two columns |
| `viewers` | Swipe/tap/close in both viewers; delete + undo; drawers paint above the viewer; Escape peels **one** layer |
| `stl` | Real canvas → mesh → download for relief, line art (+ mask pixels) and lithophane; WebGL preview |
| `tryon` | Gemini request shape (key in header, three parts); fake-camera drag + pinch; refused-camera photo fallback |
| `tastemap` | Map from a seeded style index (no 90MB model in CI); tap through to the artist |
| `hover` / `hover.desktop` | `can-hover` controls visible on a phone and hover-revealed on desktop (#49) |
| `offline` | Once installed, the app opens every main route with the network off, images included |
| `offlineHost` | The installed app still opens after its host answers with a sign-in page or an error, stalls, or redirects `/index.html` |
| `offlinePlaceholders` | A photo that can't load keeps its place as an "Available when online" tile; an offline concept stays on the wall and doesn't open the viewer |
| `routes.subpath` | Deep links, redirects, image paths, the manifest and offline start under `/sable/` |

### Refinement Proofs And Screenshots

`npm run test:e2e:refinement` is separate from the default public suite. Its test-only
Vite config aliases auth to a fictional adapter and intercepts all relay endpoints;
OpenAI/Supabase origins are aborted. Production config has no fake auth injection.
Reports use `test-results/refinement/`, separate from `test-results/public/`.
See [the fixture coverage](../e2e/README.md). Phone Chromium is not Safari/home-screen
persistence proof; real-device validation remains in [activation](RELAY-ACTIVATION.md).

To recapture `concept-card.png`, `settings.png`,
`concept-refinement.png` and `concept-refinement-compare.png`, build with the same
fictional env as `playwright.refinement.config.js`, serve `dist-refinement` on port
4181, and run `node scripts/captureRefinementGuide.mjs`. An isolated dev server using
`vite.refinement.config.js` and the same fictional env on 4181 also works for capture;
do not use that config for deployment. It uses synthetic PNGs,
desktop 1280 x 900 and mobile 430 x 920 with `isMobile` and touch, viewport-only.
Never substitute portfolio images, body photos, private library bytes or paid results.
Keep the guide links and Help topic images aligned, then run `npm run docs:check`.

### Live demo smoke test

`e2e/smoke.live.js` runs against the **deployed** demo (https://pritesh1980.github.io/sable/),
not a local build: Pages' CDN, the real service worker and the production-minified
bundle. `.github/workflows/live-smoke.yml` runs it after every successful Pages deploy
and weekly. Its own config, `playwright.live.config.js`, has no `webServer`, and its
`*.live.js` pattern keeps it and the offline suite from running each other.

```bash
npx playwright test --config playwright.live.config.js
LIVE_URL=http://localhost:4190/sable/ npx playwright test --config playwright.live.config.js
```

To try it against a local build, build with `VITE_BASE=/sable/` **and start
`vite preview` with `VITE_BASE=/sable/` too**. Preview reads the base when it starts.
Without it, `/sable/assets/*` script requests 404 and the page is blank.
Pages answers deep links with `404.html` and a 404 status, so the spec judges documents
by what renders and requires only sub-resources to be 2xx. `vite preview` answers a
missing stylesheet with `index.html` (200), so that one class of breakage shows up only
against the real site.

Things this suite taught that are easy to get wrong:

- **Measure overflow against `documentElement.clientWidth`, not `innerWidth`.** On a
  mobile viewport Chromium zooms out to fit overflowing content, so `innerWidth` grows
  with the page and the check can never fail.
- **Swipes go through CDP `Input.dispatchTouchEvent`, one session per gesture.**
  Playwright's touchscreen only taps, and a new CDP session mid-gesture rejects the
  move.
- **"On top" means `elementFromPoint`, after scrolling into view.** A drawer rendered
  *under* a viewer can still be visible and clickable as far as Playwright is
  concerned.
- **Real key presses run microtasks between listeners; `fireEvent` doesn't.** That is
  why the Escape-stacking bug passed in Vitest and failed here. React had already
  removed the closed drawer before the viewer's `window` listener ran. Layers now
  `preventDefault()` the Escape they handle, and lower layers skip handled events
  (`isTopmostDialog` in `useDialogFocus.js` covers the reverse order).
- **Seed stored data from a page where the app isn't running.** The local backend's
  remote copy is namespaced per user id (`tattoo_remote_<userId>_<collection>`; local sign-in uses `local-<email>` as the id), so match
  the key rather than hard-coding it, and fail if nothing matched. Edit from a
  same-origin static page (`/manifest.json`): an edit made inside the running demo
  can be overwritten by the page's own sync, and only on a slower machine (CI).
- **Check a new guard can fail.** Each one here was mutation-checked: revert the fix,
  rebuild, watch it go red.

### Supabase keepalive

The free-tier Supabase project pauses after low database activity over 7 days; Supabase
says "a few user requests to the database each day" is typically enough.
`.github/workflows/supabase-keepalive.yml` makes one read-only PostgREST query
(`collections?select=id&limit=1`) every 6 hours. Once every 3 days was too few: every
run passed and Supabase still sent a pause warning (#288). Row-level security returns
no rows to the anon key, but the query still reaches Postgres. If a warning arrives even
at this rate, Supabase isn't counting the empty read, and the ping needs to do real work.
It needs two repository secrets, added by the owner: `SUPABASE_URL` and
`SUPABASE_ANON_KEY` (the anon key, never the service-role key). To test it, open
Actions → Supabase keepalive → Run workflow. Any non-2xx response fails the job and
GitHub emails the owner. That usually means the project has already paused (resume it
in the Supabase dashboard) or a secret is wrong.

Two limits: GitHub turns off scheduled workflows in a public repo after 60 days without
commits, and only Supabase Pro stops pausing entirely.

## Cross-check before committing

Every referenced image should exist, and every image should be referenced:

```bash
grep -rhoE "guide/[a-z-]+\.png|image: '[a-z-]+\.png" docs/ src/data/helpTopics.js | sed "s#image: '##; s#'\$##" | sed 's#.*guide/##' | sort -u > /tmp/refs.txt
ls public/guide/ | sort -u > /tmp/have.txt
echo "missing: $(comm -23 /tmp/refs.txt /tmp/have.txt | tr '\n' ' ')"
echo "unused:  $(comm -13 /tmp/refs.txt /tmp/have.txt | tr '\n' ' ')"
```

Both lines should be empty. Then run `npm run build` and `npm test` to confirm Help
and the routes still compile.

## The drift reminder

`scripts/docs-drift-check.sh` runs as a Stop hook (`.claude/settings.json`). It nudges you
when files under `src/pages/` or `src/components/` have uncommitted changes but `docs/` and
`public/guide/` don't. Run it manually any time: `bash scripts/docs-drift-check.sh`.
