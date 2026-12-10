import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import ArtistImage from './ArtistImage'
import ArtistReach from './ArtistReach'
import RefImage from './RefImage'
import OfflinePhoto from './OfflinePhoto'
import useMediaQuery from '../hooks/useMediaQuery'
import { activateOnKey } from '../a11y/activate'
import { artistReach } from '../data/reach'
import { readNearbyRadius } from '../data/nearbyRadius'
import { normalizeReferenceImages } from '../data/referenceImages'

// #220 E: a column is a name and one run of large photos. Columns grow with
// their photos and the page scrolls them together: each used to scroll inside
// its own fixed-height box, which on a phone ran under the tab bar. The handle, studio and
// tag pills that sat on every card are on the artist's own page.
// #293: each column also says how you can get to the artist (guest spot,
// convention, studio), the deciding question once the look is settled.
function CompareColumn({ artist, reach, onOpen, onRemove }) {
  const displayName = artist.name || `@${artist.handle}`

  return (
    <div data-testid="compare-column" className="flex flex-col border border-ink-border/50 rounded-xs overflow-hidden bg-ink-card/20 min-w-0">
      <div className="bg-ink-black border-b border-ink-border/50 pl-3 flex items-center justify-between gap-1">
        <div
          role="button"
          tabIndex={0}
          aria-label={`Open ${displayName}`}
          className="min-w-0 min-h-11 flex items-center cursor-pointer"
          onClick={() => onOpen(artist)}
          onKeyDown={activateOnKey(() => onOpen(artist))}
        >
          <h3 className="font-display text-cream text-base md:text-lg leading-tight truncate">{displayName}</h3>
        </div>
        <button
          onClick={onRemove}
          className="w-11 h-11 shrink-0 flex items-center justify-center text-cream-muted hover:text-accent text-base transition-colors"
          aria-label={`Remove ${displayName} from comparison`}
          title="Remove from comparison"
        >
          ×
        </button>
      </div>
      {reach && <ArtistReach reach={reach} className="px-3 py-2 border-b border-ink-border/50" />}

      {/* Scrollable images */}
      <div className="p-1.5">
        {artist.images?.length > 0 ? (
          <div data-testid="compare-photos" className="flex flex-col gap-1.5">
            {artist.images.map((src, i) => (
              <div
                key={i}
                role="button"
                tabIndex={0}
                aria-label={`Open ${displayName}`}
                className="aspect-square bg-ink-muted rounded-xs overflow-hidden cursor-pointer"
                onClick={() => onOpen(artist)}
                onKeyDown={activateOnKey(() => onOpen(artist))}
              >
                <ArtistImage src={src} sizes="(max-width: 767px) 50vw, 25vw" label={displayName} className="w-full h-full object-cover" monogramClassName="text-2xl" />
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center justify-center h-48">
            <span className="text-cream-muted/40 font-mono text-xs tracking-widest">No images</span>
          </div>
        )}
      </div>
    </div>
  )
}

function ArtistPicker({ artists, selected, onSelect }) {
  const [search, setSearch] = useState('')
  const available = artists.filter(
    (a) => !selected.includes(a.id) &&
      (a.name?.toLowerCase().includes(search.toLowerCase()) ||
       a.handle.toLowerCase().includes(search.toLowerCase()))
  )

  return (
    <div className="flex flex-col border border-dashed border-ink-border/50 rounded-xs min-w-0 items-center justify-center p-4">
      <p className="text-cream-muted/40 font-mono text-xs tracking-widest uppercase mb-3">Add artist</p>
      <input
        className="w-full max-w-xs bg-ink-muted border border-ink-border rounded-xs px-3 py-2 text-sm text-cream outline-hidden focus:border-cream-muted/50 font-mono placeholder-cream-muted/40 mb-3"
        placeholder="Search…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="w-full max-w-xs max-h-60 overflow-y-auto space-y-1">
        {available.map((a) => (
          <button
            key={a.id}
            onClick={() => { onSelect(a.id); setSearch('') }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xs text-sm font-body transition-colors border border-ink-border text-cream-muted hover:border-cream-muted/50 hover:text-cream"
          >
            {a.images?.[0] && <span className="w-6 h-6 rounded-xs overflow-hidden shrink-0"><ArtistImage src={a.images[0]} sizes="24px" label={a.name || `@${a.handle}`} className="w-full h-full object-cover" monogramClassName="text-xs" /></span>}
            {a.name || `@${a.handle}`}
          </button>
        ))}
        {available.length === 0 && (
          <p className="text-cream-muted/30 text-xs font-mono text-center py-4">
            {search ? 'No matches' : 'All artists selected'}
          </p>
        )}
      </div>
    </div>
  )
}

// Finalists mode (#293): opened from Plan with an Idea. Its reference photos
// sit at the top, so every artist is judged against the same picture, and its
// finalists fill the columns. More finalists than fit are a row of names to
// swap in.
function FinalistsHeader({ idea, finalists, shownIds, maxShown, onPick }) {
  const photos = normalizeReferenceImages(idea.images || [])
  const title = idea.title || 'Untitled idea'
  return (
    <div className="mb-4">
      <Link to="/plan" className="-ml-1 min-h-11 inline-flex items-center gap-1 px-1 font-mono text-xs tracking-widest uppercase text-cream-muted hover:text-cream transition-colors">
        <ArrowLeft size={14} aria-hidden="true" /> Plan
      </Link>
      <p className="font-mono text-[0.6875rem] tracking-widest uppercase text-cream-muted mt-1">Finalists for</p>
      <h2 className="font-display text-2xl text-cream leading-tight">{title}</h2>
      {photos.length > 0 && (
        <ul aria-label={`Reference photos for ${title}`} className="mt-3 flex gap-1.5 overflow-x-auto scrollbar-thin pb-1">
          {photos.map((image, i) => (
            <li key={image.key || image.url || i} className="w-28 h-28 shrink-0 rounded-xs overflow-hidden bg-ink-muted">
              <RefImage
                src={image}
                alt={image.note || `Reference ${i + 1}`}
                className="w-full h-full object-cover"
                loading={<div className="w-full h-full bg-ink-muted" aria-busy="true" />}
                fallback={<OfflinePhoto className="w-full h-full" compact />}
              />
            </li>
          ))}
        </ul>
      )}
      {/* Only when they can't all be shown, so the row doesn't appear and
          vanish as a column is closed and refilled (agy review). */}
      {finalists.length > maxShown && (
        <div role="group" aria-label="Finalists to compare" className="mt-3 flex flex-wrap gap-1.5">
          {finalists.map((artist) => {
            const shown = shownIds.includes(artist.id)
            return (
              <button
                key={artist.id}
                type="button"
                aria-pressed={shown}
                onClick={() => onPick(artist.id)}
                className={`min-h-11 max-w-full px-3 rounded-xs border font-body text-sm truncate transition-colors ${
                  shown ? 'border-accent/60 bg-accent/10 text-cream' : 'border-ink-border text-cream-muted hover:text-cream'
                }`}
              >
                {artist.name || `@${artist.handle}`}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Two fit side by side on a phone with photos still worth looking at.
const MAX_WIDE = 4
const MAX_PHONE = 2

export default function CompareView({ artists, onOpenArtist, finalists = null, conventions = [], now = undefined }) {
  // null until the user changes the columns: until then the finalists (if
  // any) fill them, which also covers artists that arrive after the first paint.
  const [chosen, setChosen] = useState(null)
  const [radiusMiles] = useState(readNearbyRadius)
  const maxCompare = useMediaQuery('(min-width: 768px)') ? MAX_WIDE : MAX_PHONE
  const selectedIds = chosen ?? finalists?.ids ?? []

  // Sliced, so picks made on a wide screen do not crush a narrow one.
  const selected = selectedIds
    .map((id) => artists.find((a) => a.id === id))
    .filter(Boolean)
    .slice(0, maxCompare)
  const finalistArtists = (finalists?.ids || []).map((id) => artists.find((a) => a.id === id)).filter(Boolean)
  const reachFor = (artist) => artistReach(artist, { conventions, radiusMiles, ...(now ? { now } : {}) })

  // Built from what is on screen, not the raw ids, so an artist hidden by a
  // narrower screen or since removed never blocks or jumps into a slot.
  function addArtist(id) {
    if (selected.length < maxCompare) {
      setChosen([...selected.map((a) => a.id), id])
    }
  }

  function removeArtist(id) {
    // From the whole selection: one hidden by a narrower screen comes back when it widens.
    setChosen(selectedIds.filter((x) => x !== id))
  }

  // A finalist's name: shown ones leave; others take a free column, or the
  // last one when the row is full.
  function pickFinalist(id) {
    const ids = selected.map((a) => a.id)
    if (ids.includes(id)) setChosen(ids.filter((x) => x !== id))
    else setChosen(ids.length < maxCompare ? [...ids, id] : [...ids.slice(0, -1), id])
  }

  const header = finalists && (
    <FinalistsHeader idea={finalists.idea} finalists={finalistArtists} shownIds={selected.map((a) => a.id)} maxShown={maxCompare} onPick={pickFinalist} />
  )
  const reaches = selected.map(reachFor)
  // Said once, above the columns, whenever any of them shows miles.
  const hasMiles = reaches.some((r) => [r.guestSpot, r.convention, r.studio].some((w) => w && w.distanceMiles != null))

  if (selected.length === 0) {
    return (
      <div className="px-4">
        {header}
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <span className="text-5xl mb-4 opacity-10">⊞</span>
          <p className="text-cream-muted/60 font-body text-sm mb-4">Select artists to compare side by side.</p>
          <div className="w-full max-w-md">
            <ArtistPicker artists={artists} selected={selectedIds} onSelect={addArtist} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="px-4">
      {header}
      {hasMiles && (
        <p className="font-body text-xs text-cream-muted mb-3">Miles are approximate, from Milton Keynes; local means in Milton Keynes.</p>
      )}
      {/* Comparison grid */}
      <div
        className="grid items-start gap-2 md:gap-3 pb-6"
        style={{
          gridTemplateColumns: `repeat(${Math.min(selected.length + (selected.length < maxCompare ? 1 : 0), maxCompare)}, minmax(0, 1fr))`,
        }}
      >
        {selected.map((artist, i) => (
          <CompareColumn
            key={artist.id}
            artist={artist}
            reach={reaches[i]}
            onOpen={onOpenArtist}
            onRemove={() => removeArtist(artist.id)}
          />
        ))}
        {selected.length < maxCompare && (
          <ArtistPicker artists={artists} selected={selectedIds} onSelect={addArtist} />
        )}
      </div>
    </div>
  )
}
