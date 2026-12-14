# Patterns in favourites, kept as Boards (#299)

Approved in chat on 2026-12-12.

## Intent

Favourites are one flat shortlist. The owner hearts photos on the Wall but can't
see what they have in common: a recurring subject, a composition, a way of using
black. That pattern is what eventually becomes a tattoo Idea. The app should find
it: the on-device image engine already measures how alike two photos look, so it
can propose groups of favourites, and the owner keeps the groups that ring true.

A kept group becomes a **Board that holds photos**. Today a Board can only hold
Ideas, so it's useless until the first Idea exists, and its **+** button is
disabled until then. With photos, a Board can grow from a loose visual pattern
into a set of Ideas. From a Board, the owner selects photos and makes an Idea in
one tap. The Idea joins that Board.

## Goals

- Suggest groups of visually similar favourites, entirely on-device.
- Keep a suggestion as a Board (named by the owner), after unticking strays.
- Edit a Board's photos: remove one, or add more from favourites and the Wall.
- Select photos on a Board and make a new Idea from them; the Idea is added to
  that Board.
- Boards can be created with no Ideas in existence.

## Non-goals

- Naming groups automatically. Text matching passed the curation eval only for
  fine-line and realism (`scripts/curationEval/`), so the owner names groups.
- Suggesting from all saved/Wall photos. Favourites only, because they're the
  shortlist.
- Hand-building a group from scratch outside a Board. "New board" plus "Add
  photos" covers that, and the owner chose app-found patterns.
- Remembering dismissed suggestions. A suggestion that isn't kept simply isn't
  stored.
- Wall shelves. The owner chose Boards over a separate shelf on the Wall.

## Anti-goals (a failure even if it works)

- **Opening Boards downloads the model.** Like Plan and Brief (#290, #292),
  Boards reads the index on mount. Only a tap starts the embedding.
- **Suggested groups are confident nonsense.** Groups must be tight enough to
  read as a pattern at a glance. Leave odd photos out rather than forcing every
  favourite into a group.
- **A restored backup or a sync loses board photos, or a board photo stops
  matching its favourite.** Board photos are stored refs and are treated like
  favourites everywhere refs are handled.
- **The duplicate-photo cleaner deletes a photo a Board holds.**

## Constraints

- Image rules from CLAUDE.md: board photos are stored `{ key }` refs or static
  paths, never display URLs. They come only from photos that already have a
  stored ref (`favouriteRef` / `wallIdeaImageRef` non-null), so nothing new is
  staged or uploaded.
- Boards stay the synced `tattoo_boards` collection. Old boards without a photo
  list must keep working.
- iPhone first at 440 × 956, down to 320. 44px targets, keyboard operable,
  stacked-overlay Escape rules (`useDialogFocus`).
- TDD: pure modules first, with unit tests.

## Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| A | Kept groups are **Boards with photos** | Reuses sync, backup and share for Boards, and removes the "write an idea first" dead end. Changes the board format, so backup, purge and the duplicate guard must learn about it. Boards live on the Ideas page, away from the Wall. | **Chosen by the owner** |
| B | A separate **patterns shelf on the Wall** | Next to where photos are hearted. Adds a second grouping concept with its own sync, backup and purge, and no route into Board sharing. | Rejected by the owner |
| C | **Nothing stored**: recompute each visit | Smallest build. Groups shift as favourites change and moved strays come back, which contradicts "keep what rings true". | Dropped |

Who finds the pattern: the owner picked **the app suggests groups** over sorting
by hand or doing both.

## Design

### Data

A Board gains `photos: [{ id, image, addedAt }]`, the same record shape as a
favourite. `image` is the stored ref and `id` comes from `randomId()`. A missing
`photos` field means `[]`. Photos are matched by `refIdentity(image)`, never by
`id`. The order is the order of the list.

New pure helpers in `src/data/boards.js`: `addPhotosToBoard` (deduped by
identity, refs that can't be stored are skipped), `removePhotoFromBoard`,
`getBoardPhotos`. `getBoardCover` falls back to the first photo after the first
idea image.

### Finding patterns (`src/data/photoPatterns.js`, pure)

`suggestPhotoGroups(items, getVec, { threshold, minSize })`:

- **Input:** favourites not already in any Board's photos, each with a vector.
  Photos with no vector are reported as `unindexed`, not grouped.
- **Grouping:** average-linkage agglomerative clustering on cosine similarity.
  Merging stops once the best average similarity drops below `threshold`. This
  needs no group count and leaves outliers on their own.
- **Output:** groups with at least `minSize` (3) photos, sorted by size and then
  tightness. Within a group, photos are ordered by closeness to its centre, and
  the closest one is the cover.
- **Minimum:** fewer than 6 indexed favourites returns `{ tooFew: true }`.
- **Deterministic:** the same input always gives the same groups, so a
  suggestion doesn't reshuffle while the owner is looking at it.

`threshold` is a constant with a starting value set by an eval script,
`scripts/patternEval/`. It runs on the demo dataset now and on the owner's
backup when one is exported, following the curation and text-search evals. A
**"Broader ↔ Tighter"** control on the suggestions view nudges the threshold in
three steps. This covers a constant that hasn't been calibrated on real data,
without exposing a number.

### Vectors (`usePatternVectors`)

The index only collects photos from `artist.images`, and favourites can be saved
photos. Follow `useIdeaPhotoVectors`: pass the favourite refs as a stand-in
artist (`{ id: '__favourite_photos__', images }`) to `loadVectors` on mount and
to `buildStyleIndex` on a tap. Read on mount, embed only on a tap.

### UI

**Boards tab.**
- **+** is always enabled.
- A **"Find patterns"** entry appears once there are at least 6 favourites.
- The empty state no longer requires an Idea: "A board collects photos and ideas
  that belong together."

**Find patterns view.** A full-screen overlay like the board editor.
- The first visit shows "Compare your favourites" with a tap that embeds the
  missing photos, with progress. If the model can't load, it says so, as Brief's
  photo matching does.
- Then a stack of suggested groups. Each shows a photo strip; every photo is
  tappable to untick it as a stray.
- Each group has a name field, empty with the placeholder "Name this pattern",
  and **Keep as board**. Keeping requires a name, then creates
  `{ ...BLANK_BOARD, name, photos }` and removes the group from the list.
- The view also shows the **Broader ↔ Tighter** control and the unindexed and
  too-few messages.

Sketch at 440px:

```
← Back            Find patterns
Broader ──●── Tighter     12 favourites · 3 patterns
┌──────────────────────────────┐
│ [img][img][img][img]          │  ← tap a photo to untick it
│ Name this pattern…            │
│              [Keep as board]  │
└──────────────────────────────┘
┌──────────────────────────────┐
│ [img][img][img]               │
│ …                             │
```

**Board editor.**
- A new **Photos** section above the ideas: a grid of board photos, each with
  remove and a selection toggle.
- **Add photos** reuses `LibraryPhotoPicker`, which has Favourites and All tabs
  and already marks photos that are already in.
- With one or more photos selected, a **Make idea** bar appears.

**Make idea.**
- Builds a multi-photo draft, generalising `buildWallIdeaDraft` to several
  items: the union of valid style tags, the union of linked artists, and each
  photo's default provenance note. Tags and artists are derived from wall items
  matched by identity.
- Brief opens its normal idea editor with that draft, marked as new. Nothing is
  saved until the owner taps Save. On Save the idea is added and its id appended
  to the Board's `ideaIds`. Cancelling leaves the Board unchanged.
- The photos stay on the Board afterwards, marked "in an idea" (by identity,
  using `ideaContainsWallPhoto`).

### Plumbing that must learn about board photos

- **Backup** (`src/data/export.js`): `mapBackupImages` maps `boards[].photos[].image`
  with scope `boards`. Add `boards` to `photoScopes` so a restore reuses the key
  of the artist, saved or favourite copy, keeping identity matches intact.
  `storedRef` returns `{ key }` for `boards`. Include board photos in the backup
  summary count.
- **Duplicate photos** (`src/data/duplicatePhotos.js`): board photos are uses,
  with `kind: 'board'` and the board name as the label. `removalCheck` refuses to
  remove a copy that a Board holds, with the reason `board`, in the same way as a
  favourite.
- **Purge:** `tattoo_boards` is already purged on sign-out; nothing new is needed.
- **Sync:** boards already sync last-write-wins as whole records; `photos` rides
  along with them.
- **Share:** `buildBoardBrief` and the board card (`briefCard.js`) use board
  photos when the board has few or no ideas. A photo-only board still exports.
  The show pack (`showPack.js`) is unchanged; it reads ideas.

### Docs

Update `docs/04-brief-and-boards.md` ("Mood boards"), the in-app Help topic for
Boards, and the board-editor guide screenshot (from the `?demo=1` dataset). Note
board photos in `docs/ARCHITECTURE.md` beside favourites.

## Decided after the builder check

- **A group from one artist's photos is a valid suggestion** (owner, 2026-12-12).
  Grouping is purely by look; no minimum number of artists per group. "I keep
  coming back to this artist" is a pattern worth seeing too.

Calls made by the designer, accepted with the doc:


- **Make idea hands over a saved board.** Tapping Make idea saves the board
  first, which needs a name (a new board gets its id then). The board editor
  closes and Brief's idea editor opens with the draft. Save adds the idea and
  appends its id to that board; Cancel adds nothing. Either way the owner lands
  back in that board's editor. This avoids stacked editors and unsaved edits
  being lost or orphaned.
- **The candidates are favourites in neither a Board nor an Idea.** Patterns
  already acted on aren't proposed again. The minimum of 6 counts these
  candidates, and the too-few message says so.
- **Size.** The pool is capped at the 300 most recently added favourites. A
  similarity matrix is computed once, followed by average-linkage merging, which
  is fine at that size. Embedding runs one photo at a time with progress and can
  be stopped; vectors already embedded are kept.
- **Calibration.** Patterns have no labels to score against, so
  `scripts/patternEval/` writes a contact sheet of groups at several thresholds,
  judged by eye: on the demo set now, and on the owner's backup when it's
  exported. The shipped constant is a starting point. **Broader ↔ Tighter** is
  the owner's real calibration control, not a minor nudge.

## Left to the builder

- The exact grid, strip and selection styling, within the existing board editor's
  look.
- The three threshold steps around the evaluated constant.
- Whether Find patterns lives in the URL (`?tab=boards&patterns=1`) so Back
  closes it. Recommended, following `useOverlayParam`.
- Test split: pure tests for `photoPatterns`, `boards` and the export,
  duplicate and draft helpers; component tests for the Boards tab, Find
  patterns and Make idea; one e2e for find → keep → make idea at 440px.
