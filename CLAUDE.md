# Sable — Project Context for Claude Code

## What We're Building

A personal Progressive Web App (PWA) called **Sable** — a visual-first artist discovery and prioritisation tool. The core purpose is to map tattoo themes and style preferences against a curated list of favourite artists, helping plan a tattoo journey.

This is a personal app for one user (the owner). (A read-only share link for the tattoo artist was considered and dropped — #7, closed Sept 2026.)

**Philosophy: Start simple, build over time. MVP first.**

---

## Design Direction

- **Aesthetic**: Dark, moody, editorial. Think ink on black. High contrast. Refined, not rough.
- **Feel**: Luxury tattoo studio meets editorial magazine. Not grungy. Sophisticated darkness.
- **Typography**: Distinctive display font (serif or gothic) paired with a refined body font. No Inter, no Arial, no generic sans.
- **Colours**: Near-black backgrounds, off-white/cream text, a single sharp accent (e.g. deep red, gold, or electric blue — choose what feels right)
- **Motion**: Subtle, intentional. Staggered reveals on load. Hover states that feel considered.
- **Layout**: Asymmetric where possible. Card-based for artists. Visual-first throughout.

---

## Tech Stack

- **Framework**: React (PWA-configured)
- **Routing**: React Router v8 — import from **`react-router`**, never `react-router-dom` (that package no longer exists in v8; only `RouterProvider`/`HydratedRouter` come from `react-router/dom`, and Sable uses neither — it's a plain `BrowserRouter`). 9 deep-linkable routes (Home start page, Plan `/plan`, Artists `/gallery`, Ideas `/brief`, Radar `/conventions`, Studios, AI `/concepts`, Settings, Help); `/?photo=…` → `/gallery?photo=…` (the Wall now lives in Artists); legacy `/manage` → `/gallery?mode=manage`, `/boards` → `/brief?tab=boards` and `/pipeline` → `/plan` redirect; `/share` → `/gallery?shared=1` is the stable landing URL for the manifest's share target and the iOS Shortcut (don't move it); unknown paths go to `/` (#161). The unit suite renders through `MemoryRouter`, so **it never exercises `BrowserRouter` or `basename`** — verify routing changes in a browser under both `/` and `VITE_BASE=/sable/`.
- **Styling**: One font pair (Marcellus display + Archivo text, both Google Fonts; Marcellus has no italic or bold, so don't add them to `font-display`) and one dark palette; there is no light theme (#220 G). Tailwind CSS **v4**. `src/index.css` starts with `@import 'tailwindcss'` (not the v3 `@tailwind` triple) plus `@config '../tailwind.config.js'` — the JS config is deliberately **kept** rather than ported to CSS-first `@theme`, because `src/test/v2-tokens.spec.js` imports it and asserts the six v2 colours and both font families; moving the tokens into CSS would silently delete that guard. PostCSS uses `@tailwindcss/postcss`; autoprefixer is gone (v4 prefixes via Lightning CSS). Three v4 renames are load-bearing here — **use `rounded-xs`, `backdrop-blur-xs`, `outline-hidden`**, since v4's `rounded-sm`/`backdrop-blur-sm` are a step larger and its `outline-none` no longer means what v3's did. Also: **`leading-*` now overrides the line-height bundled with `text-*`** (in v3 the `text-*` value silently won), so adding both classes actually changes spacing now. Finally, `index.css` defines **`@custom-variant can-hover`** (`@media (hover: hover)`), and hover-revealed controls are written **`can-hover:opacity-0 group-hover:opacity-100`** — gating the *hiding*, not just the reveal. v4 already wraps `hover:`/`group-hover:` in `@media (hover: hover)`, so a bare `opacity-0` left nine controls (including Brief's remove-photo) permanently invisible yet tappable on iPhone. With `can-hover:` they are simply always visible on touch and unchanged on a mouse. This replaced the migration's `@custom-variant hover (&:hover)` shim (#49, Aug 2026); `src/test/a11yAffordances.spec.js` guards both halves. **A source-level test cannot prove the media wrapper survives compilation** — if you touch this, check `dist/assets/*.css` structurally that `.can-hover\:opacity-0` sits *inside* `@media (hover:hover)`, and verify in a real mobile browser context (`isMobile: true`), not a narrow desktop viewport: only that reports `hover: none`.
- **Hosting**: a live, backend-free demo runs on **GitHub Pages** (`.github/workflows/deploy-pages.yml`, published from `main` at https://pritesh1980.github.io/sable/ under base `/sable/`; it's the `?demo=1` experience, local backend, no secrets). A real accounts + sync deployment (S3 + CloudFront) is written but not applied: `infra/main.tf` + `npm run deploy:aws` (runs from the Mac, because the gitignored artist images exist only there; `docs/DEPLOY-AWS.md`). **Hosts were compared in Dec 2026; don't redo the survey:** `docs/DEPLOYMENT-OPTIONS.md` recommends Cloudflare Workers, then Firebase, then AWS. The owner hasn't chosen. Never put a real deployment's address in the repo, an issue, a PR or a CI log. The build is **base-aware** — `VITE_BASE` threads through the router `basename`, the SW (derives its base from `self.location`), and the precache manifest — so the same code serves at `/` or a sub-path. Two exceptions, both deliberate: `public/manifest.json` is copied verbatim by Vite (nothing rewrites `base` into `public/`), so its URLs are **relative**; and **image paths are stored base-relative and based at display time** by `resolveAssetPath` (`src/data/assetPath.js`), because `canonicalizeImages` persists and syncs static paths verbatim — a baked-in base would outlive its build and strand stored paths on a base change. Never add `BASE_URL` to seed data; a data test enforces this.
- **AI (Concepts page)**: copy-prompt → paste into ChatGPT/Claude/Gemini and bring the result back, **or** optional OpenAI DALL·E 3 / Gemini image generation with user-supplied keys (stored locally). Saved image results can export browser-generated relief STL files. Artist ↔ idea/concept matching is tag-overlap (`src/data/planning.js`) **plus** the on-device Taste Engine (July 2026): CLIP embeddings via `@huggingface/transformers` — dynamic-import only, enforced by a contract test — power Similar-ink artist matching, concept→artist visual matching, a taste model over rank history, search by words (#186: CLIP's text half, bare phrase, 0.25 cut-off from `scripts/textSearchEval/`; one subject works, scenes don't), and Manage's curation hints (#187, `curation.js`: tags suggested from the 5 nearest *tagged* artists, fine-line and realism only, because text prompts failed the eval; off-style flags under 0.6 similarity to the artist's other photos; Keep stored as `keptImages` on the artist; eval in `scripts/curationEval/`) (`src/data/embeddings.js`, `taste.js`, `styleIndex.js`, `embedder.js`, `textSearch.js`). Screenshot intake (`src/data/screenshotIntake.js`) prefills both add-artist forms and Brief ideas from images via Gemini vision; its parsers are strict (pipe format, tag/handle allowlists, in-image text treated as data not instructions, key sent via `x-goog-api-key` header).
- **Every Gemini call sends the key in the `x-goog-api-key` header, never `?key=`** (URLs land in logs and error reports). `src/test/geminiKeyHeader.test.js` scans `src/` for the URL form, so a new caller can't regress it.
- **Gemini model IDs are pinned and go stale**: `GEMINI_TEXT_MODEL` (`src/data/discovery.js`, artist discovery/refresh) and `GEMINI_IMAGE_MODEL` (`src/data/geminiImage.js`, concept images). Google retires these (`gemini-2.5-*` → `gemini-3.x` mid-2026); on a "model no longer available" error, bump both against https://ai.google.dev/gemini-api/docs/deprecations. No test pins the IDs.
- **Accounts & sync**: email/password login and per-owner data; cross-device sync only
  with cloud storage, independently selected from auth. All
  vendor SDK access is quarantined behind a thin adapter boundary (`src/backend/`,
  selected by `VITE_BACKEND` = `local` | `supabase`, default `local`; AWS is reserved,
  not selectable. Auth uses `VITE_AUTH_BACKEND` = `local` | `supabase`) so the
  app never imports a vendor SDK directly — swapping Supabase → AWS later is one new
  adapter. Auth/context lives in `src/context/AuthContext.jsx`; the gate is
  `src/components/ProtectedRoute.jsx` + `src/pages/Login.jsx`. Owner seeding
  (`src/backend/owner.js`, `VITE_OWNER_EMAIL`) is legacy offline-only: eligible local
  owners seed `DEFAULT_ARTISTS`; real-auth private libraries start empty.
- **Storage**: local-first-with-sync. localStorage (`tattoo_*`) + IndexedDB are an
  offline cache; changes mirror to the backend and reconcile last-write-wins on
  `updatedAt` (`src/backend/sync.js`). One framework-free engine,
  `src/sync/collectionStore.js` (#111), bound to React by `useCollection`; `useStorage`
  and `useArtistStorage` (#112) wrap it, with artist policy (seeding, tombstones) in
  `src/data/artistsPolicy.js` as `initial`/`merge`/`onEdit` hooks. How it works:
  `docs/ARCHITECTURE.md` §2–3. Rules that break things if ignored:
  - **Lifecycle:** creating a store only reads the cache (StrictMode runs lazy initialisers
    twice); each `start(user)` opens an epoch that discards a stopped start's pull/hydration;
    an edit writes the cache before `set` returns; a late hydration never overwrites an edit
    or the pull; an edit made while stopped is parked. The first pull reads dirty state and
    pending deletes *after* `await store.list(...)`. `AppShell` is keyed by `user.id`:
    never hand a running store a different user.
  - **Images are `{ key }` refs**, bytes in blob storage (`src/data/blobUrls.js`). Idea,
    concept and variant state holds the stored ref (#117): `{ key, note }` for an idea
    photo, a bare key string for `imageUrl`, resolved where it renders (`RefImage`,
    `useImageSrc`). `artist.images` holds static paths, `{ key }` and `{ url, addedAt }`
    (#116); `onEdit` normalises via `normalizeArtistImages`. Put the staged **key** in
    state, never a display URL; test fixtures use `user/…` keys (`refKey` rejects others).
  - **A login that can't be refreshed isn't a sign-out** (#321). The Supabase SDK says "no
    session" for both, and treating it as one deleted the offline library, unsynced edits
    included. The stored login decides (`src/backend/supabase/storedLogin.js`), and every
    Supabase request goes through `ownerFetch.js`: don't build a client without it.
  - **Never persist only a resolved list**: a ref that can't be resolved offline is kept
    (#101), or a device that starts offline deletes its own photos from the server.
    `PhotoTile` renders ready / `loading` (empty `aria-busy` box, never the offline tile) /
    `unavailable`; a not-ready photo can't be opened or edited.
  - **Never drop a superseded URL's reverse mapping** in `blobUrls.js` (#110): state may
    still hold it, and canonicalizing an unmapped URL stores the expiring URL.
  - **Every add path stages first** (#115, `src/data/imageStaging.js`): bytes to IndexedDB
    `tattoo-staged-images-v1`, entries to `tattoo_upload_outbox` + `tattoo_device_copies`,
    *before* the key reaches state; retried on launch, `online` and every flush.
    `resolveBlobKey` reads the device copy first. Both are purged on sign-out.
  - **Device-local, not synced:** `tattoo_font`, `openai_api_key`,
    `gemini_api_key`, the Taste Engine index (IndexedDB `tattoo-style-index-v2`, rebuilt
    per device), convention line-ups and winners. JSON export/import backup exists.

### Image Refinement Relay

- Inline Refine this exists for original and variant images, not text-only results.
  Exact prepared PNG, Change/Keep/palette and compiled prompt are reviewed before
  consent. Manual copy/export/import remains available offline; provider attribution
  is user-import provenance, never relay verification.
- Private real auth is independent from device-local storage. Owner access uses
  `VITE_PRIVATE_OWNER_ID` / auth sub, not an email match. Public Pages builds keep
  local auth and an empty relay URL. Never add a production fake-auth bypass.
- Browser journal commits exact bytes/ID before POST. Recovery never automatically
  sends another paid request. Verified PNG upload/readback plus checked canonical
  variant receipt must precede ack; otherwise leave the service copy recoverable.
- Relay source/result bytes last 24 hours; request tombstones last seven days.
  Provider uncertainty requires explicit new-payment confirmation. A local save or
  download request is not an off-device backup; portable export embeds canonical bytes.
- `npm run test:relay` runs offline Node tests; `npm run test:e2e:refinement` runs
  fictional auth/relay browser proofs, separately from default demo E2E. Guide capture:
  `npm run capture:guide -- --suite refinement --refinement-url http://localhost:4181`. Operations: `docs/RELAY-ACTIVATION.md` and
  `server/README.md`. Hosting, paid activation and live requests are unapproved.

### PWA Requirements
- `manifest.json` with app name, icons, dark background colour
- Service worker for offline support
- iPhone home screen installable

---

## MVP Features (V1)

### 1. Artist Gallery
The heart of the app. Visual-first browsing of saved artists.

- Each artist card shows: name, Instagram handle (linked), style tags, and a gallery of reference images (manually added URLs or uploaded screenshots)
- A single ranked list set via drag (grid), rank nudge (filmstrip), or swipe-compare (the **Rank** button). There is **no per-artist status** any more (#220 D removed researching → contact-next → pass from the UI and from all behaviour); records may still carry a stored `status`, which backups keep, but `src/test/artistStatusRemoved.test.js` fails if code reads or shows it
- Four gallery views: wall (default), filmstrip, compare, grid — plus a Manage mode (add-artist form + maintenance table) toggled from the page header. Tiers were removed; the artist tables below record provenance only
- Filter by style tag
- Tap/click to open full artist detail view
- Studios displayed separately but consistently

### 2. My Brief
A personal mood board / brief section.

- Capture tattoo themes and ideas (title, description, style tags, body placement, reference images)
- Each idea can be linked to one or more artists from the gallery
- Per-idea status (idea → booked → done), and an optional Boards tab to group ideas

### 3. Convention Radar
- List of upcoming tattoo conventions
- Distance from **Milton Keynes** shown for each
- Cross-reference: which saved artists are attending each convention (surfaced on artist detail and the idea editor)
- Curated in `src/data/conventions.js`; ordered by distance (local show as hero, then nearest first)
- **Line-up index** (`src/data/lineup.js`, `ConventionLineup.jsx`) and **competition
  winners** (`src/data/winners.js`, `ConventionWinners.jsx`): pasted lists turned into
  searchable indexes cross-referenced against the gallery, with one-tap add. Both arrive by
  **paste, never fetch**, and both are device-local, not synced. The reasons behind each
  rule below are in `docs/ARCHITECTURE.md` §7 — read it before changing these parsers.
  - **Grabber bookmarklet** (`src/data/lineupGrabber.js`): the browser decodes and runs a
    percent-encoded, self-contained function. Its two inputs are validated and passed
    as JSON arguments. Preserve the source the minifier emits, including real newlines
    inside template strings. Re-check the bookmark against `vite preview` after editing
    the builder because dev mode doesn't exercise minification.
  - **Shipped line-up seeds** (`lineups/bigLondon2026.js`, `tattooFreeze2027.js`,
    `brighton2027.js` via `lineupSeeds.js`) are stored as paste *text* and go through
    `parseLineup`. A seed is a floor: user imports merge on top and win, and `cleared: true`
    keeps "Clear list" honest; pre-show early snapshots are marked provisional so
    `worthTheTrip` shows *Too early to say* instead of calling them a skip. No portfolio images in the repo.
  - **Winners:** the artist is the name after **"tattooed by"**; the first name is the
    collector. Unknown category headings are told apart from names by lookahead.
    Handle-prefix matching ("Adam Blakey" → `adamblakeytattoos`) is guarded (exact match
    wins, minimum length, unique) and marked via `matchedBy`. A near-miss must fail.
  - **Never add a Gemini "look up the winners" button**: `discovery.js` has no search
    grounding, and inventing award results about named real people is the worst failure
    this app has.
  - Storage: `tattoo_convention_lineups` survives sign-out; `tattoo_convention_winners`
    and its photos (IndexedDB `tattoo-winner-photos-v1`, only an id on the record) are
    purged (`src/backend/purge.js`). Cropped winner photos: gitignored `public/images/winners/`.

### 4. AI Concept Generator (Concepts page)
- Text prompt → copy a structured prompt into ChatGPT/Claude/Gemini and paste the result back, **or** generate an image directly with a user-supplied OpenAI or Gemini key
- Tag a concept with styles to surface matching artists
- Results saved to a personal gallery, with inline variants and relief STL export for image results

---

## Artist Data

The canonical artist list lives in `src/data/artists.js` (`DEFAULT_ARTISTS`) — a
data test guards its integrity, so change it there, never by re-seeding. The
curated handles, ranks and style notes are the owner's personal taste;
treat them as content, not fixtures. The original pre-load tables moved to the
untracked `CLAUDE.local.md` (see the note for readers at the end of this file).

### Studios

Canonical list lives in `DEFAULT_STUDIOS` (`src/data/artists.js`), each with `city` +
`distanceMiles` from Milton Keynes (powers the Studios page). Currently: No Regrets
(London, Bristol, Cardiff, Cheltenham, Worcester, Birmingham), London Glitch, Straight
Line (TBC), Fatfugu (TBC).

---

## Style Tags (Use These Consistently)

- `dark-illustrative`
- `fine-line`
- `blackwork`
- `surrealism`
- `dark-fantasy`
- `realism`

Each artist in `src/data/artists.js` already carries style tags; they drive matching across Brief, Concepts and Plan. Keep them accurate when adding artists.

---

## User Context

Personal details live in the untracked `CLAUDE.local.md` (Claude Code loads it
automatically alongside this file). What matters operationally: single user,
**iPhone-first** with development on a Mac, artist discovery happens on
**Instagram** (which is why screenshot intake exists), and all distances in the
data (conventions, studios) are measured from **Milton Keynes**. Leave My Brief
unseeded — ideas are the user's own.

---

## Beyond MVP

**Already built (originally scoped as V2):**
- Mood boards (Boards tab on the Ideas page — group ideas)
- Artist ↔ idea/concept matching (tag-overlap, `src/data/planning.js`)
- Status tracking (idea → booked → done)
- Plan (`/plan`: each open idea beside its best-matched artists), Studios, Settings and Help pages; four gallery views (Wall default) + swipe-ranking; Manage merged into Artists
- Convention artist index (line-ups) and competition winners, both cross-referenced against the gallery
- Web Share Target (#22, shipped in #41) — share an Instagram screenshot straight into add-artist intake

**Still to do (see `BACKLOG.md` / GitHub Issues):**
When looking for more work, inspect the open GitHub issues labelled `backlog`
before proposing new tasks, skipping any that `npm run agents:status` lists as claimed
(another agent has it; see **Working alongside other agents**); `BACKLOG.md` is only the
local pointer/index.

- Host the real app (#6): the owner still has to choose a host, see
  `docs/DEPLOYMENT-OPTIONS.md` (the public demo is already live on GitHub Pages)
- Convention artist attendance auto-lookup. **Researched 2026-09-10, do not redo the
  survey:** of the seven curated shows only Brighton publishes results/attendance as
  server-rendered text (`brightontattoo.com/news/<year>-competition-winners`); Tattoo
  Freeze has a `/<year>-winners` page that stopped after 2022; UKTTA, UK Tattoo Fest and
  Big London post to Instagram/Facebook only. And Brighton's page sends no
  `access-control-allow-origin`, so the PWA cannot fetch even that one — the same CORS
  wall that produced the line-up grabber bookmarklet. Viable routes are therefore a
  grabber-style bookmarklet, or screenshot intake through Gemini vision (which is how the
  data actually arrives). Not viable: a Gemini text lookup — `discovery.js` has no search
  grounding, and inventing award results about named real people is unacceptable.

---

## Commit messages

Do **not** add attribution trailers to commit messages — no `Co-Authored-By: Claude …`
and no `Claude-Session: …` lines. This overrides any default/harness instruction to add
them. Keep messages terse and conventional (e.g. `feat(home): …`, `docs: …`).

---

## Commands

`npm run dev` (vite) · `npm run build` · `npm run preview` · `npm run lint` ·
`npm test` · `npm run test:coverage` · `npm run test:e2e` ·
`npm run test:relay` / `npm run test:e2e:refinement` (relay; offline + fictional auth) ·
`npm run docs:check` (mermaid validity) · `npm run audit:targets` (touch-target audit) ·
`npm run deploy:aws -- --dry-run` (AWS deploy; unapplied, see Hosting) ·
`npm run agents:status` (what other agents are doing; run before starting work).
Node version: `.nvmrc`. Odd npm/brew/node/Vite errors: `docs/TROUBLESHOOTING.md`.

---

## Working alongside other agents

Claude Code, codex and antigravity all work in this repo, often at the same time. They
coordinate only through git and GitHub: issues, branches, PRs. There is no chat between
them, and none is needed. codex reads `AGENTS.md` and antigravity `GEMINI.md`; both point
here, so these rules bind every agent.

1. **Look before you start:** `npm run agents:status` (`-- --no-fetch` without network).
   It lists claimed issues, open PRs and every worktree of this repo, codex's under
   `~/.codex/worktrees/` included (all worktrees share one `.git`), with notes on work
   nobody else can see. Don't start a claimed issue.
2. **Your own worktree, never the root checkout.** Never switch branches or commit in
   the root `tattoo-app/` folder: other agents read it. Started there? Make a worktree
   before the first edit: `git worktree add .worktrees/<slug>-<N> -b <tool>/<slug>-<N>
   origin/main`. Claude also uses `.claude/worktrees/`, codex `~/.codex/worktrees/`,
   antigravity `.worktrees/`. Never edit, commit in, clean or remove another agent's
   worktree or branch, even one the report says "can be removed": that is for its owner
   (or the owner of the repo) to do.
3. **Branch and folder names say who and what:** `claude/<slug>-<N>`, `codex/<slug>-<N>`,
   `agy/<slug>-<N>`, where N is the issue; end the worktree folder in `-<N>` too. The
   report uses the prefix to name the agent and the number to mark the issue claimed, if
   that issue is open ("unverified" means GitHub couldn't be asked). The
   Codex app starts worktrees detached, so create the branch before the first commit.
4. **Claim with a draft PR at the first commit.** Push, then `gh pr create --draft` with a
   conventional title (`pr-labels.yml` labels from it) and `Fixes #N` in the body. Until
   then a worktree holding work for issue N counts as a claim, but only on this machine,
   and nobody can see what's in it. If codex's sandbox can't push (no network by default),
   say so and the owner pushes the branch. The `in-progress` label is for claims with no code yet (research, a plan).
   Mark the PR ready when it's done.
5. **Hand off and record decisions on the issue, as comments:** what's done, what's next,
   what was decided and why. Any tool can read an issue; nobody else can read your session
   or your memory files (`~/.claude/…`, `.remember/`, `.ijfw/`, codex's).
6. **Lessons every tool needs go in the repo:** rules in this file, symptom → fix in
   `docs/TROUBLESHOOTING.md`. A tool's private memory is a cache, not the record.
7. **Stage files by name; never `git add -A` or `git add .`** The IJFW plugin hook rewrites
   `AGENTS.md` and `CLAUDE.md` in every checkout, mid-session, and `-A` committed its block
   twice (#221, #225). Check `git status --short` before each commit; `agents:status`
   already ignores hook-only changes.

The one synchronous channel between tools is the cross-model review (below), and it
stays read-only.

**The owner's standing preferences**, said to Claude but meant for every agent:

- **Do routine upkeep and report afterwards** (a green Dependabot PR, a dev-only alert).
- **Propose new work; don't start it** (Nov 2026). Asked "what's next?", name the issue
  you'd pick, why, and the alternatives, then wait for the owner's go before making a
  worktree or writing code. Finishing work already approved needs no fresh go. Pause
  also for destructive or irreversible steps, another agent's work, real accounts or
  data, and anything done on the physical phone.
- **Don't chase rare edge cases**: multi-tab, account-switch and millisecond races. It's
  one user, mostly one phone, one tab. Reject them in the commit message; don't open an
  issue. Do fix anything that hits normal use.
- **Phone first at 440 × 956 CSS px**, then check down to 320 (the e2e `iphone` project is
  still 390 wide; `e2e/layout.e2e.js` covers 440).
- **The tattoo is the subject** of every render, 3D view and screenshot: frame the ink so
  it fills most of the view, not the arm. Look at a screenshot yourself before showing it.
- **Merge only on every check's conclusion:** `gh pr checks <n>` in full (never through
  `tail`), and `test-and-build` must pass. The `vitest` and `@vitest/coverage-v8` version
  ranges must match; a Dependabot group that bumps only one turns main red.

---

## Working efficiently

Measured by the owner's private AI usage ledger (`~/code/ai-usage`), Sept–Oct 2026.
Nearly all the waste is context, not the choice of model: every reply re-reads the
whole conversation, so cost grows with what a session is carrying.

- **Always use worktrees for code changes.** Work in an isolated git worktree
  (`.worktrees/` or `.claude/worktrees/`, or a branched/shared subagent workspace)
  whenever working on code, unless it is a trivial minor update. This keeps the root
  checkout clean and avoids colliding with concurrent sessions or uncommitted work.
- **One unit of work per session.** Two sessions that ran for 11 and 12 days carried
  about 70% of Claude spend, and new tasks often began on 300k–950k tokens left over
  from earlier ones. When new work is asked for in a session already past ~150k
  tokens ("what's next?", "do #N"), say so before starting it. Offer a fresh session
  (`/clear`) with a handoff written on the issue (what's done, what's next) so any
  agent can pick it up, or run the task as a worktree subagent. Don't start it inline.
- **Don't resume a big session after a long break.** The prompt cache expires after
  an hour, and the first reply after that rewrites the whole context at full price:
  38 of 57 such rebuilds followed a gap of an hour or more. After a night or a
  usage-limit pause, start fresh and orient with `git log -5` and `gh pr list`.
- **Wait, don't poll.** Start reviewers (`codex exec`, `agy --print`) and slow commands
  in the background and wait for the exit notification (Claude Code: Bash
  `run_in_background`); don't loop on `sleep`, `pgrep` or `wc -c`. For CI, run one
  `gh pr checks <n> --watch`. Every poll re-reads the whole context.
- **Work on another repo from its own directory.** Building the ledger from this
  checkout got its cost booked to Sable and carried this file in context throughout.
  Start that work with `cd ~/code/ai-usage && claude`.

---

## Testing

**Use a TDD approach for all new code.** Write tests before writing the implementation.

- Test runner: **Vitest** (`npm test` to run, `npm run test:watch` during development)
- Tests live in `src/test/`
- Setup files: `.jsx` specs run in jsdom with `src/test/setup.js` (localStorage mock + fake-indexeddb + jest-dom matchers); `.js` specs run in pure Node with `src/test/setupNode.js` (localStorage mock + fake-indexeddb only). DOM tests in `.js` files opt in with `// @vitest-environment jsdom` on line 1 (plus `import '@testing-library/jest-dom'` if they use jest-dom matchers).
- Use `@testing-library/react` for hooks and components
- `npm test` is pinned to the **local** backend via `vite.config.js` (`test.env`), so a `VITE_BACKEND=supabase` in your `.env.local` won't leak in and fail the sync/owner specs.
- Non-bundled files (e.g. `public/sw.js`) can't be imported: put the logic in a pure `src/` module with unit tests, plus a "contract test" that reads the file and asserts key invariants.
- **Flaky under the full parallel run**: several specs fail intermittently on a
  loaded machine yet always pass isolated and on CI — `useArtistStorage` (image
  migration) and `ConceptsVariants` (#23, closed) are the long-standing
  pair, but the set is **not fixed**: three consecutive full runs on 2026-08-27
  each failed a *different* file (a Gallery spec, then `routes.test.jsx` +
  `useArtistStorage`, then green), all passing isolated. Treat any single-file
  failure in a full run as suspect, not just the two named. Protocol: rerun the
  failing spec isolated; if green there and CI is green, it's environment, not
  your change. CI is the arbiter. `quickAddUpload.test.jsx` (Oct 2026) could not be
  reproduced even with every core saturated, so its `findBy*`/`waitFor` calls got an
  explicit 5s budget (`1f39b91`) instead of a root-cause fix; don't spend another
  session trying to repro it. **But "environment" often means a test race that
  load exposes.** Two were root-caused in Sept 2026: `useArtistStorage` read images
  straight after mount, but artists painted with `images: []` and hydrated from
  IndexedDB afterwards, so assert on images inside `waitFor` (since #116 artists paint
  their stored refs at once). `a11yAffordances` hit
  the 5s timeout because its tag lookup was quadratic in file length. A recurring
  "flake" is worth a timing run (`npx vitest run --reporter=json`) before the next
  shrug.
- **Worktrees double the suite**: agent worktrees live *inside* the repo
  (`.claude/worktrees/`, `.worktrees/`) and vitest globs their copies from the repo
  root — a full run with a worktree present reports ~2× files/tests. Run the suite
  from inside the worktree while it exists, or remove worktrees before a root run.
  Other agents' worktrees may be present concurrently — never remove or touch those.
- **Browser suite**: `npm run test:e2e` (Playwright, `e2e/`) runs against *built* copies
  of the demo on an emulated iPhone, plus desktop and `/sable/` sub-path projects. It
  is a separate CI job. Use it for anything jsdom can't see: layout width, touch, which
  overlay is on top, canvas/WebGL/camera, downloads, offline start, `basename`. Every run
  rebuilds. `E2E_REUSE=1` reuses whatever answers on :4179/:4180 instead, so rebuild
  first when you use it. How-to and gotchas: `docs/MAINTAINING.md#browser-tests-e2e`.
- **Stacked overlays and Escape**: a layer that handles Escape calls `preventDefault()`
  before closing, and any lower layer's key handler returns if `e.defaultPrevented ||
  !isTopmostDialog(ref)` (`src/hooks/useDialogFocus.js`). jsdom's `fireEvent` doesn't let
  React flush between listeners, so Vitest can't see this bug; `e2e/viewers.e2e.js` and
  `src/test/escapeStacking.test.jsx` guard it.
- **Live smoke test**: `e2e/smoke.live.js` + `playwright.live.config.js` hit the *deployed*
  Pages demo after each deploy and weekly (`live-smoke.yml`). This container's network
  policy may block `github.io`; point `LIVE_URL` at a local `/sable/` preview instead.
- **Other GitHub checks**: CodeQL runs via GitHub's **default setup** (repo settings, not a
  workflow file; don't add a `codeql.yml`, since GitHub rejects advanced-config uploads while default
  setup is on).
  Also dependency review on PRs, and `pr-labels.yml`
  labelling PRs from their conventional title so `.github/release.yml` can group release notes.
- **Coverage + SonarQube Cloud**: CI runs `npm run test:coverage` (same suite, plus
  `coverage/lcov.info`; ~77% statements, Sept 2026, no threshold). The SonarQube Cloud scan
  step in `ci.yml` is skipped until the `SONAR_TOKEN` secret exists, and needs Automatic
  Analysis **off** in SonarQube Cloud (CI and automatic analysis can't both run).
  Config: `sonar-project.properties` (excludes the line-up seed). Coverage is only written
  when every test passes; locally add `--coverage.reportOnFailure` to see it anyway.
  **CodeScene** (hotspots: complex code that changes often) reads git history directly:
  no files in the repo. Sonar conventions (Sept 2026): trim with `trimEndChars`/`trimChars`
  (`src/data/textTrim.js`), not `.replace(/[set]+$/, '')`, and in the paste parsers match
  single literal spaces after collapsing whitespace, not `\s+` either side of a separator.
  Both forms backtrack quadratically (S8786); the 120-char line cap made it harmless, but the
  scanner can't see the cap. IDs come from `randomId()` (`src/data/randomId.js`), never a
  `Math.random` fallback. The bookmarklet documents a one-line Sonar S1523 exception
  for the URL scheme browsers require.
- `.claude/` is gitignored in this repo except `.claude/settings.json` and
  `.claude/hooks/session-start.sh`: other rules/settings placed there load locally but aren't
  version-controlled — put anything else you want shared into `CLAUDE.md` itself.
- **Node version**: `.nvmrc` is the single source (CI, Pages and live-smoke read it via
  `node-version-file`). **Claude Code web sessions** run `.claude/hooks/session-start.sh`
  first: it provisions that Node major if the container's is older (cached under
  `~/.cache/sable-node`) and runs `npm ci` when `node_modules` doesn't match the lockfile.
  Before it, web sessions ran Node 22 and `shareTarget.test.js` failed there only. The
  Playwright browser still doesn't match the pinned `@playwright/test`; point a scratch config
  at `/opt/pw-browsers/chromium-*/chrome-linux/chrome` via `launchOptions.executablePath`.

### What to test
- **Pure functions** (data transforms, rank logic, defaults merging) — test these directly
- **Hooks** — test behaviour via `renderHook`, not implementation details
- **Data integrity** — any change to `src/data/artists.js` must keep the data tests green

### TDD workflow
1. Write a failing test that describes the intended behaviour
2. Run `npm test` to confirm it fails
3. Write the minimum implementation to make it pass
4. Refactor if needed, keeping tests green

---

## Verifying in the browser (Playwright)

- The PWA service worker can serve a **stale build** during local verification. Before/after checking a change, unregister SWs + clear caches, then reload (`navigator.serviceWorker.getRegistrations()` → unregister; `caches.keys()` → delete).
- Verify against a **local-backend** dev server with a seeded fake session, never the real Supabase origin, so test data can't sync to a real account: `VITE_BACKEND=local npm run dev -- --port <p>` then set `tattoo_local_session` in localStorage.
- Playwright MCP **real mouse clicks are flaky** on some cards/modals; if one doesn't register, drive it with a DOM-level `.click()` via `browser_evaluate`.
- **Verify which code the port serves before trusting any E2E result.** Stale dev
  servers from earlier runs (or a server started from the wrong directory — shell
  cwd does not reliably persist between tool calls) silently serve the *wrong
  checkout*, and every assertion fails mysteriously. Start servers with an explicit
  root — `npm --prefix <worktree> run dev -- --port <p>` — then curl a file you
  changed and grep for your change (e.g. `curl -s :PORT/src/x.jsx | grep -c newFn`)
  before running the E2E script. Kill anything already on the port first.
- For third-party CLIs used as reviewers (codex/agy), redirect output to a file and
  tail it — piping through `tail` buffers everything and makes a slow run look hung.

---

## Cross-model reviews

The owner asked for other LLMs to be used as critics (2026-07-14). Before merging
medium+ branches, on plans, and on high-cost decisions, run both in parallel, read-only:

- `codex exec --sandbox read-only "<prompt>"` — correctness/security/edge cases.
  Installed via Homebrew cask; if it rejects its own model id, `brew upgrade --cask codex`.
  **If it produces no output at all, the cask build is broken, not slow.** Confirm with
  `timeout 20 codex --version` — a hang (exit 124) means it never gets past the dynamic
  loader. Reinstalling does not help when the re-downloaded binary is byte-identical.
  Fall back to the CLI bundled with the desktop app, which is a different (newer) build:
  `/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex`
  (moved there by Dec 2026). This has happened three times (cask
  0.146.0, Aug 2026; an interrupted 0.144.4 upgrade in July; again in Dec).
- `agy --print "<prompt>"` — design/UX/strategy (replaces the defunct `gemini` CLI).

Two ways either one silently returns nothing when run in the background: **`codex exec`
waits on stdin forever** unless given `< /dev/null`, and **`agy --print` can't run
commands** (headless, it auto-denies them), so paste the diff into the prompt rather than
asking it to run `git show`. Wrap both in `timeout 900` and wait for the exit; an empty
output file means one of these.

Scope prompts to the change, demand file:line + concrete failure scenarios, cap
findings (≤5), end with "do NOT modify files". **Verify every finding against the
code before acting** — calibration from July 2026: both produce excellent findings
(codex caught two real state bugs; agy caught an embedding-quality issue) but ~1 in
5 findings is confidently wrong. Triage as fix-now / GitHub issue / rejected-with-
reason, and say which in the issue/commit.

## Documentation

Keeping user docs (`docs/` + in-app Help) in sync when you change UI lives in `.claude/rules/docs-sync.md` (loads automatically when you work under `src/pages/`, `src/components/`, `docs/`, or `public/guide/`).

---

## A note for readers of this repo

This file is the **agent-facing operations doc** — the shared context that Claude
Code, codex, agy and other AI sessions read before working here. It accumulates
hard-won conventions (the flake protocol, worktree rules, cross-model review
calibration) the way a team wiki would, and it's kept in the repo deliberately so
you can see how an AI-assisted solo project is actually run.

Before the repo went public (July 2026), three things were intentionally kept out:

- **Curated artist images** (`public/images/artists/`) — third-party portfolio
  work, gitignored from day one; the UI falls back to monograms without them.
- **Guide screenshots were recaptured** from the fictional `?demo=1` dataset so no
  real artist's work appears in `public/guide/`.
- **Personal context** (the owner's details and original artist pre-load tables)
  moved from this file to an untracked `CLAUDE.local.md`, which Claude Code loads
  automatically for local sessions. Earlier revisions of this file remain in git
  history — the owner considered that and was fine with it; the split is about
  keeping the visible doc focused, not scrubbing the past.

