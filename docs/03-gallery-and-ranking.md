# Gallery & ranking

*Browse your collection four ways, filter by style, open any artist, and put them in priority order.*

← [Back to contents](README.md)

The public demo uses synthetic portfolio photographs across botanical, surrealist,
Japanese-inspired, tribal, colour-realism and brush-lettering styles. Its
**AI-generated imagery** disclosure is separate from editable artist notes.

---

The **Artists** page is where browsing and organising live. A sticky bar at the top holds the
**view switch** (**Wall**, **Strip**, **Compare**, **Grid**) and a **Filter** button. Tap
**Filter** to open the style tags and pick one: it narrows every view, the Wall included,
and shows as a chip in the bar. Tap the chip's name to pick another style, or its **×** to clear it. The header's **Tools** menu holds
**Rank**, **Browse**, **Map** and **Manage**, each with a line saying what it does. With a
keyboard, use the arrow keys to choose a tool, Enter to open it, or Escape to return to
**Tools**. The **Wall** is the default. Everyday ranking happens on it: see
[Ranking your favourites](#ranking-your-favourites) below. With no artists saved yet, every
view shows **+ Add artist**, which opens the same capture form as **+ Add** in the header.

A small **Nearby soon** chip in the heading shows the soonest guest spot by a saved artist,
with **+N** linking to Plan.

## The four views

### Wall
Every photo from every artist, edge to edge, with your Top 5 pinned above. It is the
default view; see [Getting started](01-getting-started.md#the-wall-in-artists).

![The Wall](../public/guide/wall.png)

### Strip (filmstrip)
One artist per row: a thin line with their rank, name and **▲ / ▼**, then a strip
of large photos to swipe sideways. Tap the name or a photo to open the artist, where the
handle and style tags live.

![Filmstrip view](../public/guide/gallery-filmstrip.png)

### Grid
A continuous two-column grid on phones, with names and handles wrapping inside
each card. Wider screens retain a featured top-three row. Tapping anywhere on a card opens that
artist — the whole tile is the target, with nothing else competing for it.

To reorder or add photos, turn on **⇅ Reorder** (above the grid). Each card
grows a drag handle in its top corner and a **+** for adding photos; **drag a card** to
reorder and its new position becomes its rank. Turn Reorder off to go back to browsing.
Switching to another view turns it off for you.

> **Keyboard:** with Reorder on, Tab to a card's handle, press **Space** to pick it up,
> move it with the **arrow keys**, then **Space** to drop it (or **Esc** to cancel).

![Grid view](../public/guide/gallery-grid.png)

On a wider screen the grid expands to show more artists per row:

![Grid view on desktop](../public/guide/gallery-grid-desktop.png)

### Compare
Put artists side by side, each as a name and one column of large photos: two on a phone,
up to four on a wider screen.

![Compare view](../public/guide/gallery-compare.png)

Under each name is how you can get to that artist, soonest first, one short line each:

- a **pin** for their soonest guest spot within your Nearby soon radius, in the next 90 days;
- a **ticket** for the soonest convention you've marked them as attending on the Radar
  (including from a show's line-up, with **Attending?**);
- a **shop** for their studio's city.

Miles are approximate driving distances from Milton Keynes ("local" means in Milton Keynes);
a note above the columns says so whenever any are shown.
Nothing shows for a way that isn't known: a studio still marked TBC, a city the app can't
place, or a show that's over.

#### Finalists for an idea
On the Plan page, **Side by side** at the foot of an idea opens this view already set up for it: the idea's
reference photos at the top, so every artist is judged against the same picture, and the
artists Plan suggested for it (plus any you linked) in the columns. When there are more
finalists than fit, a row of their names sits above the columns: tap a highlighted name to
take that artist out, or another name to bring them in (when both columns are full, they
take the right-hand one).
**← Plan**, or the browser's Back, returns to Plan.

![Compare finalists for an idea, with where each artist can be reached](../public/guide/compare-finalists.png)

---

## Opening an artist

Tap any card to open the full **artist detail**: a photo carousel, their tags,
studio, notes, and any conventions they're attending. Tap **Edit details** to change them.
The style section shows the selected tags. Tap **Edit styles** to add or remove tags.
**← Back**, or the browser's Back (Android's back button, Safari's back swipe), closes it
and leaves you on the gallery. The address shows the artist (`?artist=…`), so a link to it
opens their detail.

![Artist detail](../public/guide/artist-detail.png)

### Guest spots

Many artists travel, and announce it on Instagram ("London 12–14 Feb, DM to book"). Under
**Guest spots** on the artist detail, tap **+ Add guest spot** and enter the city, the
studio, the dates (picking **From** fills an empty **To**), a link to the announcement and
any notes, such as when books open. It saves straight away. Each spot shows its distance
from Milton Keynes. London areas such as Hackney or Shoreditch count as London, and "Area,
City" works too. A place Sable doesn't know shows *distance unknown* (it never guesses), and
won't appear in Nearby soon, so the form says so while you type. Upcoming spots are listed first; earlier ones fold away under
**Past**. **Edit** and **Remove** sit on each one.

![Guest spots on an artist's detail](../public/guide/guest-spots.png)

With a Gemini key set (Concepts → AI setup), **From a screenshot** reads an announcement
for you. Choose the screenshot, then tap **Read dates**: that tap is the only point the image
is sent. Each city it finds appears as a suggestion, with any booking note it could read
("Books open 1 Mar, DM to book"), and the screenshot stays on screen to check against.
**Review** fills the form so you can check it before **Save**, and **Dismiss** drops one.
Nothing is saved until you do.

Spots by your saved artists in the next 90 days and within reach show up as **Nearby
soon** on the Plan page (100 miles by default; the **Within** menu changes it, and this
device remembers your choice), with their notes, and as a chip in the Artists heading (the
soonest one, then **+N** to Plan). Home's **Next** line can suggest it too. Tapping one opens
the artist at their Guest spots.

### Similar ink

Below the style tags, the detail view can show the three artists in your collection
whose work looks most alike — matched on the images themselves, not just tags. The
first time, tap **Build style index**: a small vision model is downloaded once and
every comparison then runs entirely on your device (your images never leave the
browser). Indexing the whole collection takes a minute or two; after that it only
processes newly added photos, and each device keeps its own index. Tap a match to
jump to that artist.

Beneath the matches, a **taste line** shows what the model has learned from your own
behaviour: how strongly this artist's work fits the taste implied by your ranking,
and where the model would place them on images alone — a useful
nudge when it disagrees with where you've actually ranked them.

### Taste map

Tap **Tools → Map** in the Artists header to see your whole collection laid out by what the
work looks like: artists whose ink looks alike sit closer together, each ringed in the
colour of their main style (the key is underneath). **✦ You** marks your taste — the
blend of everyone's work weighted by your ranking — so you can
see which corner of your collection pulls you most, and spot artists sitting far from
everything else. Tap anyone to open them. It uses the same on-device style index as
Similar ink; if you haven't built it yet, the map offers **Build style index**.

---

## Ranking your favourites

Everything below sets the **same single ranking** — one ordered list of every artist.

The quickest place to rank is the **Wall**, the default Artists view. Your **Top 5** is pinned at the top:
**drag the rank number** on any tile to reorder the five, or tap **Reorder top 5** to open the
full **ranking board** — your Top 5 pinned up top, everyone else below, with **▲ / ▼** on
every row, **Drop ↓** to push an artist out of the Top 5, and **↑ To top 5** to pull one
in. Close it (or press **Esc**) to return to the Wall.

The Artists page keeps its own ranking tools for when you're already there organising:

1. **Drag** in Grid view, with **⇅ Reorder** turned on.
2. **Nudge** the rank number up/down in Filmstrip view.
3. **Swipe-compare** — tap **Tools → Rank** (top-right of the Artists page). A short intro says
   what the order affects, then **Start** shows artists with photos one at a time, with a
   scrollable row of all their reference images to browse before you decide.
   **Top** puts an artist at the front, **Maybe** in the middle, **Pass** at the back.
   Pass doesn't remove anyone, and within each group your current order stays. Artists with
   no photos aren't shown and keep their place. Made a mistake? **Undo** reverses your last
   decision. At the end you see your new top 5, each beside the place they held before, and
   nothing changes until you tap **Save this order**.

![The intro before swipe-compare: what your order affects](../public/guide/ranking-intro.png)

![Swipe-compare ranking](../public/guide/ranking-swipe.png)

### What your rank affects

- The Wall's **Top 5** and the order of every Artists view.
- Artist suggestions on **Plan**, in **Ideas** and in **AI**: shared styles come first, and
  rank breaks the ties. On Plan and in Ideas, an idea's photos can also move artists up once
  the style index has seen them.
- Your **taste**: higher-ranked artists count for more in **Similar ink**, the taste line and
  the **taste map**.
- **Your taste over time** on Plan, which notes rank changes once a day.

---

Next: **[Brief & boards →](04-brief-and-boards.md)**
