# Ideas & boards

*Capture tattoo ideas, link the artists who suit them, and group related ideas into mood boards you can share.*

← [Back to contents](README.md)

---

## Your Brief

**Brief** is your collection of tattoo ideas. Each card shows the title, a snippet, style
tags, placement and how many artists are linked. The tabs at the top filter by status
(**All / Idea / Booked / Done**). A status tab only appears once at least one idea has
that status, so there is no **Done** tab until something is done.

![The Brief list](../public/guide/brief-list.png)

### Create or edit an idea

Tap **+** to add an idea (or tap a card to edit one). The editor gives you:

![The idea editor](../public/guide/brief-idea-editor.png)

- **Title** and **description**.
- **Status** — Idea, Booked or Done.
- **Style tags** — the editor shows the selected styles. Tap **Edit styles** to
  add or remove tags, including custom tags on restored ideas. Tap **Done** to
  fold the list back up.
- **Placement (optional)** — choose a body area from the dropdown, ordered
  roughly from neck to foot. Choose **No placement** to clear it.
- **Fill idea from image** — with a Gemini key set and at least one uploaded reference
  image, this button drafts the title, description, style tags and placement from the
  image itself; only fields you haven't filled are touched.
- **Reference images** — paste an image URL, upload photos from your device, or tap
  **Choose from Wall & Favourites** to reuse photos you already saved or favourited without
  storing a duplicate copy (optionally adding `From @handle` notes and linking those artists).
  Each photo carries a note on *what to borrow from it*. **Mark up** adds non-destructive circles, arrows and short labels directly
  on a locally readable photo (see [Mark up reference photos](#mark-up-reference-photos)).
  **3D print** on an image opens the STL / two-colour 3MF export for it
  (with optional Gemini **Lift the tattoo** preparation and **Add to references**, see
  [AI concepts](06-concepts.md#export-a-relief-stl)). **On arm** puts it on the 3D arm at
  its real size. It opens on the forearm when **Placement** shows **Forearm**, including
  on restored ideas. Other placements open on the upper arm. **Add to references** keeps
  the picture as another reference, noted with its width (see
  [On the arm in 3D](06-concepts.md#see-a-concept-on-the-arm-in-3d)). Save the idea to
  keep it. It works best with a flat design (a drawing, a flash sheet, a concept):
  a photo of a tattoo already on skin goes on whole, its skin and background included.
  You can also send a photo straight from the Wall viewer with **Use in idea** (see
  [Use a photo in an idea](02-managing-artists.md#use-a-photo-in-an-idea)).

If an idea uses a shipped demo image, its editor keeps the **AI-generated imagery** label
visible while you review or change its references.

### Artists match automatically

As soon as an idea has style tags (or indexed reference photos), the editor shows
**matching artists**, ranked by shared styles, how close your idea's photos look to their
work, and your artist rank. **Tap an artist to link them** to the idea.

If you've built the style index (Artists → any artist → **Similar ink**) and the idea has
reference photos that haven't been compared yet, a strip above the list offers
**Compare**. Nothing downloads until you tap it (the first run downloads the style model;
after that it runs on this device). Once compared, artists whose work looks closer move up,
each closer match shows their nearest photo, and a clearly close one says **Close in look**.
Photos that couldn't be read (for example, offline) are named with **Try again**. Without
the style index, or on ideas without photos, matching uses style tags and rank as before.

Use the sharing row below **Back** and **Save**. **Share as image** exports a 1080×1350
brief card ready for an Instagram DM, with the title, placement, style tags, description
and linked artists. The card shows up to four available reference photos, with short
captions from their notes and a count of any extra references.
External web image links are skipped; the editor tells you how many.

The editor opens the system share sheet when available. Otherwise it requests a PNG download
and briefly says **Download requested**; check your downloads for the file. Use **Copy brief**
instead to put a formatted plain-text summary on your clipboard.

### Bring an AI concept into an idea

In **Concepts**, choose **Use in idea** on an original image or an expanded AI result.
**New idea** opens a draft with the prompt, notes, styles and chosen image; review it
and tap **Save** to keep it. **Add to existing idea** lets you search by title, add an
optional reference note and confirm **Add image to idea**. That adds the reference
immediately and opens the idea without changing its other fields or crops.

The idea keeps its own image copy, so deleting the source concept does not remove
the reference. It can copy an image already stored on this device while offline;
otherwise reconnect and retry. No AI request is made.

![A new Idea draft created from a fictional AI result](../public/guide/concept-idea-draft.png)

### Mark up reference photos

Tap **Mark up** beneath any reference photo to circle shapes, point arrows at details and
add short labels on this device (no AI key or external upload is used).

- Your original photo bytes, file reference and note never change: markup belongs only to
  that reference occurrence in the idea, so reordering photos or cropping them on the brief
  card keeps every mark lined up in place.
- Offline photos and pasted web image links stay in the idea with their notes, and can be
  marked up once their bytes are stored on this device.
- **Show markup on brief card** lets you export the annotated image in **Share as image**
  and **Preview card**, or switch markup off on the card while keeping your clean original.
- **Save** the idea to keep markup edits; annotations travel with your idea through sync,
  backup export and restore.

### Choose the card's photos

Use **Make cover** or the left/right arrows beneath a reference to reorder it.
The first reference becomes the idea's cover; **Card 1–4** marks the photos actually
prepared for export. **Checking card…** means selection is still being checked.
External links and unavailable photos stay in the idea but are labelled as excluded.

### Preview and crop before sharing

Tap **Preview card** to see the exact PNG you will share. **Horizontal**, **Vertical**
and **Zoom** adjust the export crop of each selected reference; **Reset crop** restores
its centred crop. Captions, original photos and their other uses are unchanged.
On a phone, the card stays visible while the crop controls scroll below it.

![The card preview and export crop controls](../public/guide/brief-card-preview.png)

After an edit, the old preview is hidden and sharing waits for the updated card.
**Share this card** shares those exact prepared bytes. Quick **Share as image** in the
editor uses the same prepared card without requiring a preview. **Refresh preview**
retries photos that could not be read; a failed preparation also offers **Refresh card**
in the editor.

Close the preview to return to the editor, then **Save** the idea to keep its reference
order and crop settings. Back without saving discards those draft changes.
Crop settings follow each reference through backup and restore.

---

## Mood boards

**Boards** (the second tab on the Ideas page) group related photos and ideas into a themed
collection — handy for a sleeve or a connected set of pieces. A board can keep its own cover;
otherwise its cover comes from the first idea with an image, then from its first photo. A generated demo cover is labeled on the board
card, and the label stays visible in the board editor when demo references appear.

![The Boards list](../public/guide/boards-list.png)

### Build a board

Tap **+**; a board can start empty. In the board editor you can:

![The board editor](../public/guide/board-editor.png)

- Give the board a **name** and **description**.
- Add **photos** with **Add photos**, which opens your library (artists' photos, saved photos
  and favourites). A photo already on the board shows **On board** and can't be added twice.
  Tap **×** on a photo to take it off.
- Tap a photo (anywhere on it) to select it; while nothing is selected a hint reads **Select
  photos to make an idea from them.** Tap **Make idea** to turn the selected photos into a new idea. Save it and you return to
  the board with the idea added; Cancel and no idea is added, and you're back on the board. A photo already used by an
  idea shows **In an idea**.
- **Add ideas** from the list at the bottom; **reorder** them with the ▲ ▼ arrows; remove
  one with **×**.
- **Copy brief** to export the whole board — every idea plus its linked artists — as text.
- **Share as image** to export a 1080×1350 board summary card (board title, description,
  combined placements/styles/artists, and up to four member ideas' hero reference photos
  with their titles) via the system share sheet or as a PNG download.

> **Tip:** deleting a board never deletes the ideas inside it.

### Find patterns

Once you have six or more favourites, **Find patterns** appears beside **+**. It groups
look-alike favourites that aren't on a board or in an idea yet (it needs six of those) so you
can spot a theme in what you already like.

- It runs on your device and nothing is uploaded. Opening it only reads photos already
  compared; if some haven't been, tap **Compare your favourites** (the first time downloads
  the on-device model, once, and shows **Preparing the image model** until the first photo
  is done; **Stop** ends it).
- Each group shows its photos with a tick on those that will be kept. **Tap a photo to leave
  it out**, type a name under **Name this pattern**, and tap **Keep as board**. The photos move
  onto a new board, and a line confirms it. When fewer than six are left, it says there is
  nothing left to group.
- **Grouping** sets the group size once groups are shown: **Broader** makes bigger, looser
  groups; **Tighter** makes smaller, closer ones. A summary beside it reads, for example,
  "6 favourites · 2 patterns".
- A favourite you later unfavourite stays on the board it was kept on.

---

Next: **[Conventions & studios →](05-conventions-and-studios.md)**
