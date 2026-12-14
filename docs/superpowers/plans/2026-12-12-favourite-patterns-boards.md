# Patterns in Favourites, kept as Boards — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Suggest groups of look-alike favourites on-device, keep a group as a Board that holds photos, and make an Idea from selected board photos.

**Architecture:** Boards gain a `photos` list (favourite-shaped records). A pure clustering module (`photoPatterns.js`) groups candidate favourites by CLIP vectors from the existing style index, read on mount and embedded only on a tap. Brief owns the idea editor, so BoardsSection hands Make idea up to Brief through a prop.

**Tech Stack:** React 19, React Router v8 (`react-router`), Tailwind v4, Vitest + Testing Library, Playwright, `@huggingface/transformers` (dynamic import only, via `styleIndex.js`).

**Spec:** `docs/superpowers/specs/2026-12-12-favourite-patterns-boards-design.md`

## Global Constraints

- Work only in `/Users/pritesh/code/tattoo-app/.claude/worktrees/photo-patterns-299` and run tests from there. Branch `claude/photo-patterns-299`, draft PR #302.
- TDD: a failing test first, in `src/test/`.
- Board photos are stored refs only (`favouriteRef(image) !== null`). Never put a display URL in state. Test fixtures use `user/…` keys.
- Opening Boards or Find patterns must never start the model download. Only a tap embeds.
- A group made of one artist's photos is a valid suggestion: no rule on artists per group.
- Candidates are favourites in neither a Board's photos nor an Idea's images, capped at the 300 most recent by `addedAt`. Minimum 6 indexed candidates, otherwise `tooFew`. Minimum group size 3.
- Phone first at 440 × 956, check down to 320. 44px targets. Escape stacking via `useDialogFocus`.
- Tailwind v4 names: `rounded-xs`, `outline-hidden`. Hover-hidden controls use `can-hover:opacity-0 group-hover:opacity-100`.
- IDs come from `randomId()`. Stage files by name, never `git add -A`. Commit messages have no attribution trailers.
- Every UI change updates `docs/04-brief-and-boards.md` and, where it applies, `src/data/helpTopics.js`.

## Review Focus

1. **An old board with no `photos` field** must open, render, share, back up and restore exactly as before. Pinned in Tasks 1, 4 and 5.
2. **A favourite removed after its group was kept** stays on the Board, because the Board holds its own ref. It must still render, and the duplicate guard must still protect it. Pinned in Task 4.
3. **The model fails to load or a photo can't be read during Compare**: the view says so, keeps any vectors already embedded, and offers retry. Pinned in Task 7.
4. **Make idea, then Cancel**: no idea is added, the board's `ideaIds` is unchanged, and the owner is back in that board. Pinned in Task 8.
5. **The same photo on two Boards, or already in an Idea**: no duplicate photos are added, and it's excluded from candidates. Pinned in Tasks 1 and 2.

---

### Task 1: Board photo helpers

**Files:**
- Modify: `src/data/boards.js`
- Test: `src/test/boards.test.js` (extend)

**Interfaces:**
- Produces:
  - `BLANK_BOARD` gains `photos: []`.
  - `getBoardPhotos(board) -> Array<{id, image, addedAt}>`: `[]` when the field is missing.
  - `addPhotosToBoard(board, images, now?) -> board`: dedupes by `refIdentity`, skips refs where `favouriteRef(image)` is null, and stores `favouriteRef(image)`.
  - `removePhotoFromBoard(board, photoId) -> board`.
  - `boardPhotoIdentities(boards) -> Set<string>`.
  - `getBoardCover(board, ideas)`: tries the explicit `cover`, then the first idea image, then the first board photo's `image`.

- [ ] **Step 1: Write failing tests** `describe('board photos')`:
  - `getBoardPhotos({ideaIds:[]})` equals `[]`.
  - `addPhotosToBoard(b, [{key:'user/u/a.jpg'}, {key:'user/u/a.jpg'}, 'blob:x'])` gives exactly one photo, with `image` equal to `{key:'user/u/a.jpg'}`, a string `id`, and `addedAt` equal to the passed `now`.
  - Adding the same identity again leaves the length unchanged.
  - `removePhotoFromBoard` removes by `id` only.
  - `boardPhotoIdentities([b1, b2])` holds identities from both boards.
  - `getBoardCover` on a photo-only board returns the first photo's image. An idea image beats a photo.
- [ ] **Step 2: Run** `npx vitest run src/test/boards.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the helpers in `src/data/boards.js`, importing `favouriteRef` from `./favourites`, `refIdentity` from `./imageRef` and `randomId` from `./randomId`.
- [ ] **Step 4: Run the same command.** Expected: PASS, including the old tests.
- [ ] **Step 5: Commit** `feat(boards): boards can hold photos (#299)`.

### Task 2: Pattern candidates and clustering (pure)

**Files:**
- Create: `src/data/photoPatterns.js`
- Test: `src/test/photoPatterns.test.js`

**Interfaces:**
- Consumes: `boardPhotoIdentities` (Task 1), `ideaContainsWallPhoto` from `wallIdeas.js`, `cosineSimilarity` and `meanVector` from `embeddings.js`.
- Produces:
  - Constants: `PATTERN_THRESHOLDS = { broader: 0.78, default: 0.82, tighter: 0.86 }` (Task 9 re-sets these values), `MIN_PATTERN_CANDIDATES = 6`, `MIN_GROUP_SIZE = 3`, `MAX_PATTERN_CANDIDATES = 300`.
  - `patternCandidates(favourites, boards, ideas) -> Array<{id, image, addedAt}>`: excludes identities on any board or in any idea, sorts newest first by `addedAt`, and slices to 300.
  - `suggestPhotoGroups(candidates, getVec, { threshold }) -> { tooFew: boolean, unindexed: number, groups: Array<{ key: string, photos: Array<record>, cohesion: number }> }`.

- [ ] **Step 1: Write failing tests**, with hand-made 3-d unit vectors:
  - Two tight clusters (4 and 3 photos) plus one outlier give exactly 2 groups, sizes `[4, 3]`, and the outlier is in neither.
  - A 2-photo cluster is dropped because it's under `MIN_GROUP_SIZE`.
  - Five indexed photos give `{ tooFew: true, groups: [] }`.
  - Photos where `getVec` returns null count toward `unindexed` and appear in no group.
  - Shuffling the input order gives the same groups, same keys, same photo order. `key` is the sorted member identities joined with `'|'`.
  - Within a group, photo 0 is the one closest to the group mean.
  - A higher threshold never gives a group larger than a lower threshold does.
  - `patternCandidates` drops a favourite on a board and one in an idea, orders newest first, and caps 305 inputs at 300.
  - Four photos all with one `artistId` still form a group.
- [ ] **Step 2: Run** `npx vitest run src/test/photoPatterns.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Average-linkage agglomerative clustering:

```text
pairs: similarity matrix S over indexed candidates (sorted by refIdentity first, for determinism)
clusters = singletons
loop: find the pair (a,b) with the highest average S across members; ties go to the smallest (minId(a), minId(b))
      if that average < threshold: stop
      merge a and b
groups = clusters with size >= MIN_GROUP_SIZE; cohesion = average pairwise S
sort by size desc, then cohesion desc; photos within a group by cosine to meanVector, highest first
```

  O(n³) at n ≤ 300 is acceptable. Keep the matrix as `Float32Array`.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(boards): suggest groups of look-alike favourites (#299)`.

### Task 3: Multi-photo idea draft

**Files:**
- Modify: `src/data/wallIdeas.js`
- Test: `src/test/wallIdeas.test.js` (extend)

**Interfaces:**
- Produces: `buildPhotosIdeaDraft(items, { id } = {}) -> draft | null`. `items` are wall-item-shaped (`image`, `styles`, `artistId`, `handle`, `artistName`, `savedId`, `note`). Returns null when no item has a storable ref. Tags are the union of valid `STYLE_TAGS` in item order. `linkedArtists` is the union of `artistId`s. `images[i]` is `{ ...wallIdeaImageRef, note: wallIdeaDefaultNote(item) }`, deduped by identity. `buildWallIdeaDraft(item, opts)` keeps its current behaviour.
- Also produces: `boardPhotoItems(board, wallItems) -> Array<item>`. It maps each board photo to the wall item with the same identity. If there's no match (the photo has gone from the Wall), it returns `{ image: photo.image, styles: [], artistId: null }`.

- [ ] **Step 1: Write failing tests**:
  - Two items with styles `['blackwork']` and `['blackwork','fine-line','bogus']` give tags `['blackwork','fine-line']`.
  - Two artists give both in `linkedArtists`, deduped.
  - Note defaults: `From @handle`, and the saved note for saved items.
  - A duplicate identity gives one image.
  - All refs unstorable gives `null`.
  - `boardPhotoItems` falls back for a missing wall item.
- [ ] **Step 2: Run** `npx vitest run src/test/wallIdeas.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions in `wallIdeas.js`. `buildWallIdeaDraft` may delegate to the shared parts, but its existing tests must stay green.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(brief): build an idea draft from several photos (#299)`.

### Task 4: Backup and duplicate-photo guard know about board photos

**Files:**
- Modify: `src/data/export.js` (`mapBackupImages`, `storedRef`, `restoreBackupImages` `photoScopes`, the summary rows near line 244)
- Modify: `src/data/duplicatePhotos.js` (`collectPhotoUses`, `removalCheck`)
- Modify: `src/components/DuplicatePhotos.jsx` (`KIND.board = 'Board'`, `BLOCKED.board`, accept and pass a `boards` prop)
- Modify: `src/pages/Settings.jsx` (pass `boards` to `<DuplicatePhotos>`)
- Test: `src/test/export.test.js`, `src/test/duplicatePhotos.test.js`, `src/test/DuplicatePhotos.test.jsx` (extend)

**Interfaces:**
- Consumes: `getBoardPhotos`, `boardPhotoIdentities` (Task 1).
- Produces:
  - `collectPhotoUses({ …, boards })` adds `{ kind: 'board', recordId: board.id, label: board.name || 'Untitled board', position, of, note: '' }` per photo.
  - `removalCheck(group, copy, use, { favourites, boards })` returns `{ removable:false, reason:'board' }` when any board holds `copy.ref`'s identity. This is checked right after the favourite check.
  - `BLOCKED.board = 'On a board, so it stays. Remove the other copy instead.'`

- [ ] **Step 1: Write failing tests**:
  - `createBackupWithImages` on a board with a `{key}` photo embeds it as a data URL and drops `key`.
  - `restoreBackupImages` gives the board photo the same new key as a favourite and an artist photo with identical bytes (follow the existing favourite test there).
  - An old board without `photos` round-trips with no `photos` key added.
  - `collectPhotoUses` lists a `board` use.
  - `removalCheck` returns reason `'board'` for a copy held by a board even when it isn't a favourite.
  - `DuplicatePhotos` shows the board message.
- [ ] **Step 2: Run** `npx vitest run src/test/export.test.js src/test/duplicatePhotos.test.js src/test/DuplicatePhotos.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `mapBackupImages`, map `boards[].photos[].image` with `{ scope: 'boards', id: board.id }`. Run it before favourites so a restore reuses keys. Leave rows with no `photos` untouched. Add `'boards'` to `photoScopes`, and make `storedRef` return `{ key }` for `boards`. Count photos in the summary as part of boards; no new summary row.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(boards): back up and protect board photos (#299)`.

### Task 5: Sharing a photo board

**Files:**
- Modify: `src/data/export.js` (`buildBoardBrief`)
- Modify: `src/data/briefCard.js` (`inferBoardCardPhotos` / `collectBoardCardPhotos`)
- Test: `src/test/export.test.js`, `src/test/boardCard.test.jsx` (extend)

**Interfaces:**
- Consumes: `getBoardPhotos` (Task 1).
- Produces: the board card's photo slots fill from idea images first, then board photos, up to `MAX_BRIEF_CARD_PHOTOS`. `buildBoardBrief` adds a line `Reference photos: N` when the board has photos, and no longer prints an empty ideas section for a photo-only board.

- [ ] **Step 1: Write failing tests**:
  - The card layout for a board with 0 ideas and 3 photos has 3 photo slots.
  - With 1 idea image and 5 photos, it fills to 4 slots, idea image first.
  - The brief text for a photo-only board contains `Reference photos: 3`.
  - The brief and card output for an old ideas-only board is unchanged (snapshot of the current output).
- [ ] **Step 2: Run** `npx vitest run src/test/export.test.js src/test/boardCard.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** as described.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(boards): share boards that hold photos (#299)`.

### Task 6: Vectors for favourites

**Files:**
- Create: `src/hooks/usePhotoSetVectors.js`, by extracting the body of `useIdeaPhotoVectors`
- Modify: `src/hooks/useIdeaPhotoVectors.js` (becomes `usePhotoSetVectors(artists, ideaPhotoRefs, '__idea_photos__')`)
- Test: `src/test/usePhotoSetVectors.test.jsx`. The existing `useIdeaPhotoVectors` and `briefIdeaPhotos*` tests must stay green unchanged.

**Interfaces:**
- Produces: `usePhotoSetVectors(artists, refs, poolId) -> { getVec, missing, unreadable, matching, error, match }`. This is the same return shape `useIdeaPhotoVectors` has today; copy the field names from it exactly. Find patterns calls it with `poolId = '__favourite_photos__'`.

- [ ] **Step 1: Write failing tests** with `styleIndex` mocked as in `briefIdeaPhotos.test.jsx`:
  - Mounting calls `loadVectors` and never `buildStyleIndex`.
  - `missing` counts favourite refs with no vector.
  - `match()` calls `buildStyleIndex([{ id:'__favourite_photos__', images: <only missing refs> }], …)`.
  - A rejected build sets `error` and keeps vectors already loaded.
- [ ] **Step 2: Run** `npx vitest run src/test/usePhotoSetVectors.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** by moving the code and parameterising the pool id and refs. The stale-source guard and listener notification move unchanged.
- [ ] **Step 4: Run** `npx vitest run src/test/usePhotoSetVectors.test.jsx src/test/briefIdeaPhotos.test.jsx src/test/briefIdeaPhotosRealIndex.test.jsx`, plus any test file that grep finds referencing `useIdeaPhotoVectors`. Expected: all PASS.
- [ ] **Step 5: Commit** `refactor(taste): share photo-set vectors between Ideas and Boards (#299)`.

### Task 7: Find patterns view and Boards tab entry

**Files:**
- Create: `src/components/FindPatterns.jsx`
- Modify: `src/components/BoardsSection.jsx` (always-enabled **+**, a **Find patterns** button when `favourites.length >= 6`, new empty-state copy, accept `favourites` and `wallItems` props)
- Modify: `src/pages/Brief.jsx` (pass `favourites`; pass `wallItems = buildWallItems(artists, { saved })`)
- Test: `src/test/findPatterns.test.jsx`, `src/test/boardsSection.test.jsx` (create or extend whichever exists)

**Interfaces:**
- Consumes: `patternCandidates`, `suggestPhotoGroups`, `PATTERN_THRESHOLDS` (Task 2), `usePhotoSetVectors` (Task 6), `addPhotosToBoard` and `BLANK_BOARD` (Task 1).
- Produces: `<FindPatterns favourites boards ideas artists onKeep={(board) => void} onClose />`. `onKeep` receives `{ ...BLANK_BOARD, id: randomId(), name, photos }`. Open state lives in the URL as `patterns=1` via `useOverlayParam('patterns')`, so Back closes it.
- Copy, exact:
  - Empty state: "A board collects photos and ideas that belong together."
  - Compare button: "Compare your favourites".
  - Too few: "Patterns need at least 6 favourites that aren't on a board or in an idea yet."
  - Name placeholder: "Name this pattern".
  - Keep button: "Keep as board".
  - Control labels: "Broader" / "Tighter".

- [ ] **Step 1: Write failing tests**:
  - The Boards tab with 0 ideas shows an enabled **+** and the new empty-state copy.
  - With 5 favourites there's no Find patterns button; with 6 there is.
  - Opening Find patterns calls `loadVectors` and never `buildStyleIndex` until **Compare your favourites** is tapped.
  - With mocked vectors forming two groups, two group cards render.
  - Tapping a photo marks it unticked (`aria-pressed="false"`), and **Keep as board** then calls `onKeep` without it.
  - **Keep as board** is disabled while the name is empty.
  - After keeping, that group's card is gone.
  - Switching Broader/Tighter re-runs grouping with `PATTERN_THRESHOLDS.broader` / `.tighter`.
  - A rejected build shows an error with a retry.
  - Too-few copy appears when fewer than 6 candidates are indexed.
  - Escape closes the overlay.
- [ ] **Step 2: Run** `npx vitest run src/test/findPatterns.test.jsx src/test/boardsSection.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** A full-screen overlay styled like `BoardModal`'s header. The control is a 3-option radio group with the default selected. Group photos are `ArtistImage` thumbnails at least 44px, in a horizontal strip that wraps at 320px. Progress shows during embedding, with a Stop button that keeps vectors already embedded.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(boards): find patterns in favourites and keep them as boards (#299)`.

### Task 8: Board photos in the editor and Make idea

**Files:**
- Modify: `src/components/BoardsSection.jsx` (`BoardModal`: a Photos section, Add photos through `LibraryPhotoPicker`, selection, the Make idea bar; new prop `onMakeIdea(board, items)`)
- Modify: `src/pages/Brief.jsx` (handle `onMakeIdea`; extend `saveIdea` for board linkage; reopen the board after the idea editor closes)
- Test: `src/test/boardPhotosEditor.test.jsx`

**Interfaces:**
- Consumes: `getBoardPhotos`, `addPhotosToBoard`, `removePhotoFromBoard`, `addIdeaToBoard` (Task 1); `buildPhotosIdeaDraft`, `boardPhotoItems`, `ideaContainsWallPhoto` (Task 3).
- Produces:
  - Brief state `pendingBoardId`. `onMakeIdea(board, items)` first saves the board (rejected if the name is empty), then sets `pendingBoardId = board.id` and opens `IdeaModal` with `{ idea: { ...buildPhotosIdeaDraft(items), id: randomId() }, isNew: true }`.
  - On Save of that idea: the idea is added and `setBoards` appends its id via `addIdeaToBoard`. On Save or Cancel the board editor reopens on `pendingBoardId`, and `pendingBoardId` clears.
  - `LibraryPhotoPicker`'s `onAdd({ images })` feeds `addPhotosToBoard`. Pass `existingImages` set to the board photos' images.
  - Copy: section heading "Photos (N)"; button "Add photos"; bar button "Make idea (N)"; badge "In an idea".

- [ ] **Step 1: Write failing tests**:
  - The editor lists board photos, and the remove button removes one from the draft.
  - **Add photos** opens the picker; adding 2 photos shows 2 more.
  - Selecting 2 photos shows **Make idea (2)**.
  - Tapping it on an unnamed new board shows the name requirement and opens no idea editor.
  - On a named board, the idea editor opens with 2 images, and the board was saved, so `setBoards` holds it.
  - Saving the idea adds 1 idea and the board's `ideaIds` contains the new id.
  - Cancelling adds 0 ideas and leaves `ideaIds` unchanged.
  - Both paths land back on the board editor (its name input is visible).
  - A photo already in an idea shows **In an idea**.
- [ ] **Step 2: Run** `npx vitest run src/test/boardPhotosEditor.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep `IdeaModal` unaware of boards: Brief wraps its `onSave` and `onClose` when `pendingBoardId` is set.
- [ ] **Step 4: Run the same command plus** `npx vitest run src/test/brief*`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(boards): add photos to a board and make an idea from them (#299)`.

### Task 9: Threshold eval

**Files:**
- Create: `scripts/patternEval/run.mjs`

**Interfaces:**
- Consumes: `openClipPage`, `listPhotos`, `defaultPhotosDir` from `scripts/clipEval/harness.mjs` (as `scripts/curationEval/run.mjs` uses them); `suggestPhotoGroups` (Task 2).
- Produces: `node scripts/patternEval/run.mjs <outDir> [photosDir]` writes `<outDir>/patterns.html`. That's a contact sheet with one section per candidate threshold in `[0.74, 0.76, …, 0.90]`, each listing groups as rows of thumbnails with size and cohesion, plus `<outDir>/patterns.json`. Header comment: local only, never commit or post the output (third-party work).

- [ ] **Step 1: Run it** on the local library: `node scripts/patternEval/run.mjs ~/sable-evals/patterns`. Expected: the HTML opens with groups at each threshold.
- [ ] **Step 2: Judge by eye**, then set `PATTERN_THRESHOLDS` in `photoPatterns.js`: `default` is the threshold where groups read as one look without obvious strays, and `broader`/`tighter` sit one step either side. Record the chosen values and why in a comment above the constant.
- [ ] **Step 3: Run** `npx vitest run src/test/photoPatterns.test.js`. Expected: PASS (the tests use their own thresholds).
- [ ] **Step 4: Commit** `chore(boards): set pattern thresholds from the eval (#299)`. Post the chosen values on issue #299, with no images.

### Task 10: Docs, Help, screenshot and e2e

**Files:**
- Modify: `docs/04-brief-and-boards.md` ("Mood boards": photos on boards, Find patterns, Make idea, and the removed "you need at least one idea first")
- Modify: `src/data/helpTopics.js` (one 2–4 line answer, "How do I find patterns in my favourites?", linking to the new heading)
- Modify: `docs/ARCHITECTURE.md` (board photos beside favourites; the `__favourite_photos__` pool)
- Modify: `public/guide/board-editor.png` (recapture from `?demo=1` per `docs/MAINTAINING.md`)
- Create: `e2e/findPatterns.e2e.js`

- [ ] **Step 1: Write the e2e** at 440 wide. Seed a demo library with 6 favourites and mock the style index vectors through the same route the existing `briefIdeaPhotos.e2e.js` uses. Then: open Boards, tap Find patterns, tap Compare, name the first group, tap Keep as board, open the board, select 2 photos, tap Make idea, Save. Assert that the Board shows 1 idea, that there's no horizontal scroll at 440 and 320, and that Escape from Find patterns closes only it.
- [ ] **Step 2: Run** `npm run test:e2e -- e2e/findPatterns.e2e.js --trace off`. Expected: PASS.
- [ ] **Step 3: Update the docs, Help and architecture note. Recapture the screenshot and look at it yourself.**
- [ ] **Step 4: Run** `npm run lint && npm run docs:check && npm test`. Expected: all green. Rerun any single-file failure on its own before suspecting the change, per CLAUDE.md.
- [ ] **Step 5: Commit** `docs(boards): patterns and photo boards in the guide and Help (#299)`.
