import { useId, useMemo, useState } from 'react'
import useDialogFocus, { useEscapeToClose } from '../hooks/useDialogFocus'
import { ideaContainsWallPhoto, wallIdeaDefaultNote } from '../data/wallIdeas'
import ArtistImage from './ArtistImage'

const button = 'min-h-11 min-w-11 rounded-xs border border-ink-border px-3 text-sm text-cream hover:border-cream-muted aria-pressed:border-cream aria-pressed:bg-ink-muted aria-checked:border-cream aria-checked:bg-ink-muted focus-visible:outline-2 focus-visible:outline-cream disabled:opacity-40'
const input = 'min-h-11 w-full rounded-xs border border-ink-border bg-ink-muted px-3 text-sm text-cream focus-visible:outline-2 focus-visible:outline-cream'

export default function WallIdeaDialog({ item, ideas = [], error = '', onClose, onSubmit }) {
  const sortedIdeas = useMemo(() => (
    [...ideas].sort((a, b) => {
      const aDone = (a.status || 'idea') === 'done'
      const bDone = (b.status || 'idea') === 'done'
      return Number(aDone) - Number(bDone)
    })
  ), [ideas])
  const alreadyInIdeaIds = useMemo(
    () => new Set(sortedIdeas.filter((idea) => ideaContainsWallPhoto(idea, item)).map((idea) => idea.id)),
    [sortedIdeas, item]
  )
  const availableIdeas = useMemo(
    () => sortedIdeas.filter((idea) => !alreadyInIdeaIds.has(idea.id)),
    [sortedIdeas, alreadyInIdeaIds]
  )
  const [mode, setMode] = useState(() => (sortedIdeas.length > 0 ? 'existing' : 'new'))
  const [query, setQuery] = useState('')
  const [ideaId, setIdeaId] = useState(() => (availableIdeas.length === 1 ? availableIdeas[0].id : ''))
  const [note, setNote] = useState(() => wallIdeaDefaultNote(item))
  const [linkArtist, setLinkArtist] = useState(() => Boolean(item?.artistId))
  const titleId = useId()
  const focusRef = useDialogFocus(true)
  const escapeRef = useEscapeToClose(onClose)

  const trimmedQuery = query.trim().toLowerCase()
  const visibleIdeas = sortedIdeas.filter((idea) => (idea.title || '').toLowerCase().includes(trimmedQuery))
  const validTarget = mode === 'new' || visibleIdeas.some((idea) => idea.id === ideaId && !alreadyInIdeaIds.has(idea.id))
  const targetIdea = mode === 'existing' ? visibleIdeas.find((idea) => idea.id === ideaId) : null
  const alreadyLinked = Boolean(item?.artistId && targetIdea?.linkedArtists?.includes(item.artistId))
  const artistLabel = item?.handle ? `@${item.handle}` : item?.artistName

  function handleModeKeyDown(event) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault()
      setMode((m) => (m === 'new' ? 'existing' : 'new'))
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink-black/80 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:items-center">
      <section
        ref={(node) => { focusRef.current = node; escapeRef.current = node }}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xs border border-ink-border bg-ink-black font-v2-ui text-cream outline-hidden focus-visible:ring-2 focus-visible:ring-cream"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-border px-5 py-3">
          <h2 id={titleId} className="font-v2-display text-2xl">Use in idea</h2>
          <button type="button" onClick={onClose} className={button}>Cancel</button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-center gap-4">
            {item && (
              <ArtistImage
                src={item.image}
                label={item.artistName}
                sizes="80px"
                className="h-20 w-20 shrink-0 rounded-xs object-cover"
                monogramClassName="text-2xl"
              />
            )}
            <div className="min-w-0">
              <p className="truncate font-v2-display text-lg text-cream">{item?.artistName || 'Selected photo'}</p>
              {item?.handle ? (
                <p className="truncate text-sm text-cream-muted">@{item.handle}</p>
              ) : item?.note ? (
                <p className="line-clamp-2 text-sm text-cream-muted">{item.note}</p>
              ) : null}
            </div>
          </div>

          <fieldset className="space-y-4">
            <legend className="sr-only">Destination and reference note</legend>
            <div role="radiogroup" aria-label="Destination" className="flex flex-wrap gap-2">
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'new'}
                onClick={() => setMode('new')}
                onKeyDown={handleModeKeyDown}
                className={button}
              >
                New idea
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'existing'}
                onClick={() => setMode('existing')}
                onKeyDown={handleModeKeyDown}
                className={button}
              >
                Add to existing idea
              </button>
            </div>

            {mode === 'new' ? (
              <p className="text-sm leading-relaxed text-cream-muted">
                Opens a prefilled draft in Ideas. Add a title and tap Save to keep it.
              </p>
            ) : (
              <div className="space-y-3">
                <label className="block space-y-2 text-sm">
                  Search ideas
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => { setQuery(event.target.value); setIdeaId('') }}
                    className={input}
                  />
                </label>
                {!ideas.length ? (
                  <p className="text-sm text-cream-muted">No saved ideas yet. Choose New idea to start one.</p>
                ) : (
                  <div role="radiogroup" aria-label="Ideas" className="max-h-48 space-y-2 overflow-y-auto">
                    {visibleIdeas.map((idea) => {
                      const hasPhoto = alreadyInIdeaIds.has(idea.id)
                      const label = idea.title || 'Untitled idea'
                      return (
                        <button
                          key={idea.id}
                          type="button"
                          role="radio"
                          disabled={hasPhoto}
                          aria-checked={!hasPhoto && ideaId === idea.id}
                          aria-label={hasPhoto ? `${label}, already has this photo` : label}
                          onClick={() => setIdeaId(idea.id)}
                          className={`${button} flex w-full items-center justify-between gap-2 break-words py-2 text-left`}
                        >
                          <span className="min-w-0 flex-1 break-words">{label}</span>
                          {hasPhoto && (
                            <span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-wider text-cream-muted">
                              Already in idea
                            </span>
                          )}
                        </button>
                      )
                    })}
                    {!visibleIdeas.length && <p className="text-sm text-cream-muted">No ideas match that title.</p>}
                  </div>
                )}
              </div>
            )}

            <label className="block space-y-2 text-sm">
              Reference note
              <input value={note} onChange={(event) => setNote(event.target.value)} className={input} />
            </label>

            {item?.artistId && (
              alreadyLinked ? (
                <p className="text-sm text-cream-muted">{artistLabel} is already linked to this idea.</p>
              ) : (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-cream">
                  <input
                    type="checkbox"
                    checked={linkArtist}
                    onChange={(event) => setLinkArtist(event.target.checked)}
                    className="h-5 w-5 accent-accent"
                  />
                  <span>Also link {artistLabel} to this idea</span>
                </label>
              )
            )}
          </fieldset>

          {error && <p role="alert" className="text-sm text-accent">{error}</p>}
        </div>

        <footer className="shrink-0 border-t border-ink-border px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={!validTarget || !item}
            onClick={() => onSubmit(
              mode === 'new'
                ? { mode: 'new', note, linkArtist: Boolean(item?.artistId && linkArtist) }
                : { mode: 'existing', ideaId, note, linkArtist: Boolean(item?.artistId && linkArtist) }
            )}
            className={`${button} w-full border-cream-muted`}
          >
            {mode === 'new' ? 'Create idea' : 'Add image to idea'}
          </button>
        </footer>
      </section>
    </div>
  )
}
