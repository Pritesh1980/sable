import { useId, useMemo, useState } from 'react'
import { Heart } from 'lucide-react'
import useDialogFocus, { useEscapeToClose } from '../hooks/useDialogFocus'
import { buildLibraryPhotoItems, filterLibraryPhotoItems } from '../data/wallIdeas'
import ArtistImage from './ArtistImage'

const button = 'min-h-11 min-w-11 rounded-xs border border-ink-border px-3 text-sm text-cream hover:border-cream-muted aria-pressed:border-cream aria-pressed:bg-ink-muted focus-visible:outline-2 focus-visible:outline-cream disabled:opacity-40'
const input = 'min-h-11 w-full rounded-xs border border-ink-border bg-ink-muted px-3 text-sm text-cream placeholder-cream-muted/60 focus-visible:outline-2 focus-visible:outline-cream'

export default function LibraryPhotoPicker({
  artists = [],
  saved = [],
  favourites = [],
  existingImages = [],
  linkedArtists = [],
  target = 'idea',
  onAdd,
  onClose,
}) {
  const allItems = useMemo(
    () => buildLibraryPhotoItems({ artists, saved, favourites, existingImages }),
    [artists, saved, favourites, existingImages]
  )
  const favCount = useMemo(() => allItems.filter((item) => item.isFavourite).length, [allItems])
  const [tab, setTab] = useState(() => (allItems.some((item) => item.isFavourite) ? 'favourites' : 'all'))
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [includeNotes, setIncludeNotes] = useState(true)
  const [linkArtists, setLinkArtists] = useState(true)

  const titleId = useId()
  const searchId = useId()
  const focusRef = useDialogFocus(true)
  const escapeRef = useEscapeToClose(onClose)

  const visibleItems = useMemo(
    () => filterLibraryPhotoItems(allItems, { tab, query }),
    [allItems, tab, query]
  )
  const itemById = useMemo(() => new Map(allItems.map((item) => [item.id, item])), [allItems])
  const selectedItems = useMemo(
    () => selectedIds.map((id) => itemById.get(id)).filter((item) => item && !item.alreadyInIdea),
    [selectedIds, itemById]
  )
  const forBoard = target === 'board'
  const hasAnyNote = selectedItems.some((item) => Boolean(item.defaultNote))
  const linkedSet = useMemo(() => new Set(linkedArtists || []), [linkedArtists])
  const unlinkedArtists = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const item of selectedItems) {
      if (item.artistId && !linkedSet.has(item.artistId) && !seen.has(item.artistId)) {
        seen.add(item.artistId)
        out.push(item)
      }
    }
    return out
  }, [selectedItems, linkedSet])
  const unlinkedArtistIds = unlinkedArtists.map((item) => item.artistId)
  const singleArtistLabel = unlinkedArtists[0]?.handle
    ? `@${unlinkedArtists[0].handle}`
    : unlinkedArtists[0]?.artistName

  function toggleSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  function handleConfirm() {
    if (selectedItems.length === 0) return
    onAdd({
      images: selectedItems.map((item) => ({
        ...item.ref,
        note: includeNotes && !forBoard ? item.defaultNote : '',
      })),
      artistIds: linkArtists && !forBoard ? unlinkedArtistIds : [],
    })
  }

  return (
    // Keep below UndoToast (z-[60]) so an active remove-photo Undo remains clickable,
    // while staying above IdeaModal and Nav (z-50).
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-ink-black/80 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:items-center">
      <section
        ref={(node) => { focusRef.current = node; escapeRef.current = node }}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xs border border-ink-border bg-ink-black font-body text-cream outline-hidden focus-visible:ring-2 focus-visible:ring-cream"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-border px-5 py-3">
          <h2 id={titleId} className="font-display text-2xl">Choose from library</h2>
          <button type="button" onClick={onClose} className={button}>Cancel</button>
        </header>

        <div className="shrink-0 space-y-3 border-b border-ink-border px-5 py-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={tab === 'favourites'}
              onClick={() => setTab('favourites')}
              className={button}
            >
              Favourites ({favCount})
            </button>
            <button
              type="button"
              aria-pressed={tab === 'all'}
              onClick={() => setTab('all')}
              className={button}
            >
              All photos ({allItems.length})
            </button>
          </div>
          <div>
            <label htmlFor={searchId} className="sr-only">Search photos</label>
            <input
              id={searchId}
              type="search"
              placeholder="Filter by artist, @handle, style or note…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={input}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {tab === 'favourites' && favCount === 0 ? (
            <p className="py-8 text-center text-sm text-cream-muted">
              No favourites yet. Tap the heart on any Wall photo to shortlist it, or switch to All photos.
            </p>
          ) : visibleItems.length === 0 ? (
            <p className="py-8 text-center text-sm text-cream-muted">No photos match that filter.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {visibleItems.map((item) => {
                const selectionOrder = selectedIds.indexOf(item.id)
                const isSelected = selectionOrder !== -1
                const caption = item.handle ? `@${item.handle}` : item.artistName
                const baseLabel = item.savedId
                  ? `Saved photo ${item.photoNumber}${item.note ? `: ${item.note}` : ''}`
                  : `Photo ${item.photoNumber} by ${caption}`
                const tileLabel = item.alreadyInIdea
                  ? `${baseLabel}, already ${forBoard ? 'on this board' : 'in this idea'}`
                  : baseLabel

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.alreadyInIdea}
                    aria-pressed={isSelected}
                    aria-label={tileLabel}
                    onClick={() => toggleSelect(item.id)}
                    className={`min-h-11 w-full rounded-xs border p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-cream disabled:cursor-not-allowed disabled:opacity-50 ${
                      isSelected
                        ? 'border-accent bg-accent/10'
                        : 'border-ink-border bg-ink-card hover:border-cream-muted/50'
                    }`}
                  >
                    <div className="relative aspect-square overflow-hidden rounded-xs bg-ink-muted">
                      <ArtistImage
                        src={item.image}
                        label={item.artistName}
                        sizes="(max-width: 640px) 45vw, 200px"
                        className="h-full w-full object-cover"
                        monogramClassName="text-xl"
                      />
                      {item.isFavourite && (
                        <span
                          aria-hidden="true"
                          className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-ink-black/80 text-accent"
                        >
                          <Heart size={12} fill="currentColor" />
                        </span>
                      )}
                      {item.alreadyInIdea ? (
                        <span className="absolute right-1.5 top-1.5 rounded-xs bg-ink-black/90 px-2 py-0.5 font-mono text-[0.625rem] uppercase tracking-wider text-cream-muted">
                          {forBoard ? 'On board' : 'In idea'}
                        </span>
                      ) : isSelected ? (
                        <span className="absolute right-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-xs text-cream">
                          {selectionOrder + 1}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 truncate font-mono text-xs text-cream">{caption}</p>
                    {item.note && (
                      <p className="truncate text-[0.6875rem] text-cream-muted">{item.note}</p>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <footer className="shrink-0 space-y-2 border-t border-ink-border px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {!forBoard && selectedItems.length > 0 && hasAnyNote && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-cream">
              <input
                type="checkbox"
                checked={includeNotes}
                onChange={(event) => setIncludeNotes(event.target.checked)}
                className="h-5 w-5 accent-accent"
              />
              <span>Add artist / photo note</span>
            </label>
          )}
          {!forBoard && selectedItems.length > 0 && unlinkedArtistIds.length > 0 && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-cream">
              <input
                type="checkbox"
                checked={linkArtists}
                onChange={(event) => setLinkArtists(event.target.checked)}
                className="h-5 w-5 accent-accent"
              />
              <span>
                {unlinkedArtistIds.length === 1
                  ? `Also link ${singleArtistLabel} to this idea`
                  : `Also link ${unlinkedArtistIds.length} artists to this idea`}
              </span>
            </label>
          )}
          <button
            type="button"
            disabled={selectedItems.length === 0}
            onClick={handleConfirm}
            className={`${button} w-full border-cream-muted`}
          >
            {selectedItems.length <= 1 ? 'Add photo' : `Add ${selectedItems.length} photos`}
          </button>
        </footer>
      </section>
    </div>
  )
}
