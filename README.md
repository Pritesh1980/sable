# Sable

[![CI](https://github.com/Pritesh1980/sable/actions/workflows/ci.yml/badge.svg)](https://github.com/Pritesh1980/sable/actions/workflows/ci.yml)
[![Demo deployment](https://github.com/Pritesh1980/sable/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/Pritesh1980/sable/actions/workflows/deploy-pages.yml)
[![Release](https://img.shields.io/github/v/release/Pritesh1980/sable)](https://github.com/Pritesh1980/sable/releases/latest)
[![Live demo](https://img.shields.io/badge/demo-open%20Sable-8b5cf6)](https://pritesh1980.github.io/sable/?demo=1)

**Every tattoo artist you love, in one place.**

Sable gathers the artists you've collected — off Instagram, out of the camera roll — into a gallery built for browsing, then learns your taste by *looking* at their work instead of making you label it. It installs to your phone and works offline. Visual matching runs on-device; cloud-storage builds and explicit AI requests can send selected images off-device.

![The Wall, Sable's default Artists view, with the Top-5 dock and artist masonry](docs/images/wall.jpg)

- **One place, organised by artist.** Not two hundred saved posts — each artist's work, handle, styles and your own notes together on one card.
- **Built for looking.** Four ways through the collection (wall, filmstrip, compare, grid), plus a start page. Their work at full size, on black.
- **It learns what you like.** Image embeddings computed on your device give every artist a visual fingerprint. Add someone new and Sable predicts roughly where they'd rank; open an artist and see who else in your collection sits closest to them.

Then as much depth as you want: a ranked shortlist, tattoo ideas linked to artists, copyable artist-ready briefs, mood boards, AI concept generation, and convention and studio context.

### Where it's heading

Not built yet — the direction the on-device taste model is aimed at:

- **Artists you haven't found yet.** Sable already models your taste from the collection you've ranked; the missing piece is a candidate pool to score against it.
- **Matches explained in your own reference points** — "sits between the artists you ranked #2 and #7" rather than a bare similarity score.
- **Broader discovery beyond the saved library.** The existing **Map** clusters indexed
  artists by visual similarity; discovering new candidates remains future work.

The full reasoning is in [docs/ai-vision.md](docs/ai-vision.md).

Sable is a local-first Progressive Web App, built for one obsessive collector's own planning — which is why it has opinions rather than settings. A live, backend-free demo runs on GitHub Pages; a real accounts + sync deployment is left for later.

## Try the demo

**▶ [Live demo](https://pritesh1980.github.io/sable/?demo=1)** — no install, nothing to sign up for. It's the fully fictional dataset below, running entirely in your browser (local-first: nothing you do syncs anywhere).

The curated artist reference images are third-party portfolio work and are not in the repo, so a fresh clone would normally show monogram placeholders. Demo mode seeds a fully fictional dataset — invented artists with generated, committed artwork — so the app looks alive out of the box. To run it locally instead:

```bash
npm install
npm run dev
# then open:
#   http://localhost:5173/?demo=1
```

The sign-in screen also links straight to it (**No account? View the demo →**), so the bare URL isn't a dead end for anyone without an account. `?demo=1` (on the default local backend) signs in a demo session and seeds six fictional artists, ranked, plus a few linked tattoo ideas. It never runs over an existing session (though an out-of-date demo session re-seeds itself, so returning visitors always see the current dataset), and edits you make in the demo persist across reloads. To reset, clear the site's storage (or use a fresh private window). The demo uses 18 original AI-generated tattoo photographs across botanical, surrealist, Japanese-inspired, tribal, colour-realism and brush-lettering portfolios. The generated-imagery label remains visible across the demo's main browsing and editing views; lettering is a concept, not a language-verified tattoo stencil.

| Artists gallery | Brief (ideas) | On-body render (Blender) |
| --- | --- | --- |
| ![Ranked artist gallery in filmstrip view](docs/images/gallery.png) | ![Tattoo ideas with style tags, placements and linked artists](docs/images/brief.png) | ![Fictional ocean hourglass design rendered onto a MakeHuman upper arm with Blender](docs/images/demo-on-body-hero.webp) |

The third image renders the fictional hourglass piece from [`public/models/designs/hourglass.webp`](public/models/designs/hourglass.webp) onto skin with the [desktop Blender tooling](docs/BLENDER.md#demo-and-guide-renders).

## What It Includes

- **Home**: a start page with one suggested next step, top artists, open ideas and AI concepts.
- **Artists**: ranked gallery with four views (wall, filmstrip, compare, grid) plus swipe-ranking. The Wall is the default: Top-5 dock with rank nudges, consider shelf, and a visual masonry of the collection.
- **Brief**: tattoo ideas with descriptions, placements, style tags, reference images, linked artists, and copyable artist-ready briefs.
- **Mood Boards**: grouped ideas that can be ordered and copied as a board brief.
- **Convention Radar**: curated UK convention shortlist with distances from Milton Keynes and artist attendance override support. Each show also takes its published **artist index** (Big London 2026 ships with the app; a bookmarklet grabber handles other shows' lazy-loading lists) and its **competition winners** — pasted in, grouped by award category, cross-referenced against the gallery, with photos of the winning tattoos attached per winner.
- **Studios**: artist grouping by studio and reachability.
- **AI Concepts**: multi-provider prompt packs (ChatGPT, Adobe Firefly, Gemini, Claude) built from free text or a Brief idea, paste-back of AI results as rated variants with a "Best" pick, optional in-app image generation via an OpenAI (DALL·E 3) or Gemini key with artist-style steering, relief STL export from image results, and style-based artist matching on each concept.
- **Manage**: artist CRUD, tags, studios, notes and image import. Backup/import
  lives in **Settings**.

## Tech Stack

- React 19
- Vite
- Tailwind CSS
- React Router
- Vitest + Testing Library
- Local-first storage: `localStorage` + IndexedDB, mirrored to a pluggable backend (see below)

## Architecture

Three ideas carry the design:

- **A vendor-SDK boundary.** Account auth, synced documents and backend blobs pass through `src/backend/`. Storage (`VITE_BACKEND=local|supabase`) and auth (`VITE_AUTH_BACKEND=local|supabase`) are independent; cloud storage requires real auth. AWS remains reserved, not selectable. Changing provider means writing an adapter, not editing app code.
- **Local-first sync.** `localStorage` and IndexedDB are the always-available cache; changes mirror to the backend and reconcile per record by last-write-wins on `updatedAt`. The UI never waits for a network.
- **On-device visual matching.** CLIP embeddings are computed in the browser, so building artist and concept matches never uploads the saved reference library.

```mermaid
flowchart LR
    APP["React app<br/>pages · components · hooks"]
    SEAM{{"src/backend<br/>createBackend()"}}
    LOCAL["local<br/>offline default"]
    SUPA["supabase"]
    AWS["aws — reserved"]
    CACHE[("Local-first account cache<br/>localStorage + IndexedDB")]
    DEVICE[("Device-only imports and preferences<br/>lineups · winners · API keys")]
    TASTE["CLIP visual matching<br/>on-device inference"]
    AI["Optional direct AI requests<br/>generation · screenshot intake · discovery"]
    APP <--> CACHE
    APP <--> DEVICE
    APP --> TASTE
    APP -. "user-initiated" .-> AI
    APP -- "auth · synced documents · blobs" --> SEAM
    SEAM --> LOCAL
    SEAM --> SUPA
    SEAM --> AWS
```

Because the local adapter is a complete offline stand-in rather than a stub, the whole
test suite runs with **no network or credentials**, and the public demo needs no account
backend or provider credentials.

📄 **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** has the detailed version: the full
write path with offline edits and tombstoned deletes, how images are kept out of synced
documents, the on-device taste model and the contract test that keeps it out of the
bundle, shared-screenshot intake and undo, convention ingestion and derived Top picks,
the service-worker strategy — and the
trade-offs taken deliberately, with the limits that are still open.

🧭 **[docs/USER-WORKFLOWS.md](docs/USER-WORKFLOWS.md)** maps the typical journeys:
discovering and ranking an artist, turning an idea into a brief, generating and refining
concepts, choosing convention artists, planning contact and travel, and continuing
safely through offline work or
restore.

## Testing philosophy

The project is built TDD-first: behaviour is specified in a failing test before implementation, and any change to seed data must keep the data-integrity tests green. The suite has over 3,000 Vitest tests across more than 280 files (`src/`), covering pure data modules directly and hooks/components via Testing Library. A contract test (`src/test/readmeClaims.test.js`) keeps both figures true, counting the test files and the statically visible case declarations (a floor under the runtime total, since `it.each` cases expand when run), and fails once the suite outgrows them by a quarter. Non-bundled files that Vitest can't import — like the hand-rolled service worker — follow a pure-module + contract-test pattern: the logic lives in importable modules (`src/sw/precache.js`, `src/sw/swStrategy.js`) with unit tests, plus contract tests (`src/test/precache.test.js`, `src/test/swStrategy.test.js`) that read `public/sw.js` as text and assert its key invariants. The local adapter and an in-memory mock share a contract test (`src/test/backendContract.test.js`), proving the seam without provider credentials; the suite is pinned to the offline local backend so it runs without secrets or network — in CI too.

The repository also contains [bounded TLA+/TLC models](formal/README.md) and sync-race regression tests in `src/test/collectionStoreFormal.test.js`. Historical counterexamples are retained alongside guarded model checks and executable tests of the repaired code.

Alongside it, a Playwright suite (`e2e/`, `npm run test:e2e`) drives the built demo on an emulated iPhone. It covers what jsdom has no way to see: page width at 320–414px, real touch swipes and pinches, which overlay is actually on top, a fake camera, canvas and WebGL, and the downloaded STL parsed byte by byte. It also runs a second build under the `/sable/` sub-path the public demo is served from. It runs as its own CI job; see [docs/MAINTAINING.md](docs/MAINTAINING.md#browser-tests-e2e).

## Useful Commands

```bash
npm test          # run the Vitest suite once
npm run test:watch
npm run test:e2e  # browser suite (npx playwright install chromium, once)
npm run test:e2e:refinement  # fictional private auth/relay browser proofs
npm run test:relay          # server offline tests (npm --prefix server ci first)
npm run lint
npm run build
npm run preview
```

## Data And Storage

Seed data lives in `src/data/`, with the artist list in `src/data/artists.js` and the fictional demo dataset in `src/data/demoSeed.js`.

> **Artist images:** the curated reference images under `public/images/artists/`
> are third-party portfolio work and are **not** included in this repository.
> When they are absent (e.g. a fresh clone), the UI falls back to monogram
> placeholders via `src/components/ArtistImage.jsx`. The demo artwork under
> `public/images/demo/` contains original AI-generated WebP photographs, labeled
> throughout the app, and legacy hand-authored SVGs retained for saved references.

Runtime edits are stored locally in the browser and mirrored to the selected backend:

- `localStorage`: artist metadata, ideas, boards, concepts, text size, convention overrides, convention line-ups and winner boards
- IndexedDB: artist image arrays and blob bytes, the on-device style index, and winner-tattoo photos (bulky, so only an id goes in `localStorage`)
- Device-local only (never synced): text size, API keys, the style index, convention line-ups and winner boards

Use **Settings → Export Backup** before clearing browser data or moving a device-local
library. The portable JSON embeds canonical saved image bytes, including paid results;
external portfolio and bundled artwork remain references. Missing local bytes stop the
export rather than yielding a partial file. Sable reports a download request, not proof
the file was saved or copied off-device. Test import in a fresh context.

**Image refinement** keeps an original and a separate child with lineage. Manual
copy-prompt, separate source export and attributed raster import work without a relay.
The private owner-only relay adds explicit consent for one paid variation, exact-input
journaling, reload recovery and checked local save before acknowledgement. Legacy BYOK
generation remains unchanged. The relay is **unactivated**: hosting, auth-plan costs,
provider billing, real iPhone validation and live paid calls require
[separate approval](docs/RELAY-ACTIVATION.md). Operations are documented in
[server/README.md](server/README.md).

## PWA Notes

The app includes `public/manifest.json`, app icons in `public/icons/`, and a service worker at `public/sw.js` (with build-time asset precaching injected by `scripts/precachePlugin.js`).

GitHub Pages publishes the backend-free demo under `/sable/`; the base-aware router,
assets, and service worker keep deep links and offline caching valid on that sub-path.
A real accounts-and-sync deployment isn't live yet: the hosts are compared in
[Deployment options](docs/DEPLOYMENT-OPTIONS.md).

## Development Notes

Follow the project convention in `AGENTS.md`: use TDD for new behavior, keep changes local-first unless deployment infrastructure exists, and do not build public sharing features until hosting is ready. Full workflow documentation lives in [`docs/`](docs/README.md).

For a reusable walkthrough of the repository's personal GitHub Projects workflow, see the [GitHub Backlog Setup Guide](docs/github-backlog-setup-guide.docx).

## Licence

All rights reserved — see [`LICENSE`](LICENSE). The code is published for
reference only; it is not licensed for reuse or redistribution.
