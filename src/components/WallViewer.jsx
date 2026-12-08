import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Heart } from 'lucide-react'
import ArtistImage from './ArtistImage'
import GeneratedArtworkNotice from './GeneratedArtworkNotice'
import GlCrossfade from './GlCrossfade'
import ViewerSheetToggle from './ViewerSheetToggle'
import useWallKeyboard from '../hooks/useWallKeyboard'
import useIdleFade from '../hooks/useIdleFade'
import useDialogFocus, { isTopmostDialog, useFocusOnOpen } from '../hooks/useDialogFocus'
import useMediaQuery from '../hooks/useMediaQuery'
import useSwipeTap from '../hooks/useSwipeTap'
import useViewportZoomed from '../hooks/useViewportZoomed'
import { resolveTransitionMode } from '../lib/gl'
import { findPhotoIndex } from '../data/wall'
import { canUseInIdea } from '../data/wallIdeas'

const SAVED_FIELD = 'min-h-11 bg-v2-ink border border-v2-hairline rounded-xs px-3 text-v2-cream font-v2-ui text-sm outline-hidden focus:border-v2-accent'

// Resolves the full artist record (notes) for the currently viewed
// item — prefers the `artists` list when given, falls back to the single
// `artist` prop otherwise.
function resolveArtist(artistId, artist, artists) {
  if (artists) return artists.find((a) => a.id === artistId) || artist
  return artist
}

function InfoPanel({ artist, ideas, onClose }) {
  if (!artist) return null
  const linkedIdeas = ideas.filter((idea) => idea.linkedArtists?.includes(artist.id))

  return (
    <aside className="absolute inset-y-0 right-0 z-10 w-full max-w-sm bg-v2-surface border-l border-v2-hairline p-6 overflow-y-auto animate-slide-up">
      <button
        onClick={onClose}
        className="font-v2-ui text-xs tracking-widest uppercase text-v2-muted hover:text-v2-cream mb-6"
      >
        Close
      </button>

      <div className="mb-6">
        <p className="font-v2-ui text-xs tracking-widest uppercase text-v2-muted mb-2">Notes</p>
        <p className="font-v2-ui text-sm text-v2-cream leading-relaxed">
          {artist.notes || <span className="text-v2-muted">No notes yet</span>}
        </p>
      </div>

      <div>
        <p className="font-v2-ui text-xs tracking-widest uppercase text-v2-muted mb-2">Linked ideas</p>
        {linkedIdeas.length === 0 ? (
          <p className="font-v2-ui text-sm text-v2-muted">None yet</p>
        ) : (
          <ul className="space-y-1">
            {linkedIdeas.map((idea) => (
              <li key={idea.id} className="font-v2-ui text-sm text-v2-cream">{idea.title}</li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

const KBD = 'border border-v2-hairline rounded px-1.5 py-0.5 mr-1 text-v2-cream text-[0.66rem]'
// The dark fade that rises behind the bottom HUD (inside the HUD wrapper, so it
// leaves with the idle fade). Not interactive.
const FADE = 'absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-v2-ink via-v2-ink/70 to-transparent pointer-events-none'

// Previous / next photo of the current artist (touch). It sits in the caption
// bar (44px target, disabled rather than removed with a single photo so the
// bar does not jump).
function PhotoArrow({ dir, disabled, onGo }) {
  return (
    <button
      type="button"
      onClick={() => onGo(dir)}
      disabled={disabled}
      aria-label={dir < 0 ? 'Previous photo' : 'Next photo'}
      className={`flex items-center justify-center w-12 h-12 mx-2 rounded-full border border-v2-hairline bg-v2-ink/60 text-3xl leading-none pb-1 pointer-events-auto transition-colors text-v2-cream active:border-v2-accent disabled:text-v2-muted/50`}
    >
      <span aria-hidden="true">{dir < 0 ? '‹' : '›'}</span>
    </button>
  )
}

// What a photo saved without an artist can do (#220 K): be given one, or go.
// Choosing is a select plus an explicit Give, so a slip on a phone's picker
// cannot move the photo.
function SavedActions({ artists, onAssign, onRemove, onAddNewArtist, className = '' }) {
  const [choosing, setChoosing] = useState(false)
  const [artistId, setArtistId] = useState('')
  const toggleRef = useRef(null)
  const artistRef = useFocusOnOpen(choosing && artists.length > 0)
  function stop() {
    setChoosing(false)
    toggleRef.current?.focus()
  }
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {choosing && artists.length === 0 && (
        <p className="font-v2-ui text-sm text-v2-cream pointer-events-auto">
          Add the artist first, then give them this photo.
        </p>
      )}
      {choosing && artists.length > 0 && (
        <div className="flex gap-2 pointer-events-auto">
          <select
            aria-label="Choose an artist"
            value={artistId}
            ref={artistRef}
            onChange={(e) => setArtistId(e.target.value)}
            onKeyDown={(e) => {
              // One layer per Escape: this closes the picker, not the viewer.
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              stop()
            }}
            className={`${SAVED_FIELD} min-w-0 flex-1`}
          >
            <option value="">Choose an artist…</option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>{a.name || `@${a.handle}`}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!artistId}
            onClick={() => onAssign(artistId)}
            className={`${PANEL_BUTTON} disabled:opacity-40`}
          >
            Give
          </button>
        </div>
      )}
      {choosing && onAddNewArtist && (
        <button type="button" onClick={onAddNewArtist} className={`${PANEL_BUTTON} pointer-events-auto`}>
          Add a new artist…
        </button>
      )}
      <div className="flex gap-2 pointer-events-auto">
        <button
          ref={toggleRef}
          type="button"
          aria-expanded={choosing}
          onClick={() => setChoosing((c) => !c)}
          className={`${PANEL_BUTTON} flex-1`}
        >
          Give this an artist
        </button>
        <button type="button" onClick={onRemove} className={PANEL_BUTTON}>
          Remove photo
        </button>
      </div>
    </div>
  )
}

// The heart (#220 K): a 44px target on every photo, pressed when favourited.
// Disabled while the photo is not stored yet, since only a stored ref can be kept.
function FavouriteButton({ item, onToggle, className = '' }) {
  const on = Boolean(item.isFavourite)
  return (
    <button
      type="button"
      onClick={() => onToggle?.(item)}
      disabled={!item.canFavourite && !on}
      aria-pressed={on}
      aria-label={on ? 'Remove from favourites' : 'Favourite'}
      title={on ? 'Remove from favourites (F)' : 'Favourite (F)'}
      className={`flex items-center justify-center w-11 h-11 shrink-0 rounded-full border border-v2-hairline bg-v2-ink/60 backdrop-blur-md pointer-events-auto transition-colors hover:border-v2-accent disabled:opacity-40 ${on ? 'text-v2-accent' : 'text-v2-cream'} ${className}`}
    >
      <Heart aria-hidden="true" size={20} fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

const PANEL_BUTTON = 'flex items-center justify-center gap-3 bg-v2-ink/70 backdrop-blur-md border border-v2-hairline hover:border-v2-accent rounded-xs px-4 py-3 text-v2-cream font-v2-ui text-sm transition-colors'

// Full-screen wall viewer. The image owns the screen.
// Mouse/keyboard: the HUD (index, artist plate, filmstrip, keys legend) fades
// away after a couple of seconds of stillness and returns on any activity.
// A dark fade rises behind the bottom HUD so the plate reads on any photo.
// Touch (#93, #220): Close, the photo count and a slim caption bar stay up
// (artist name, ‹ / › photo arrows, a More handle); a tap on the image (or the
// handle) toggles a bottom sheet with everything else.
// Swipe left/right = photos, up = next artist, down = close (the iOS
// convention for a full-screen photo); Previous artist lives in the sheet.
// Only a change of artist ripples in the GL stage; photos of one artist fade.
export default function WallViewer({
  items,
  initialIndex = 0,
  artist,
  artists,
  ideas = [],
  open = true,
  onClose,
  onGenerate,
  onPasteImage,
  onIndexChange,
  onAssignSaved,
  onRemoveSaved,
  onAddNewArtist,
  onToggleFavourite,
  onMoreLikeThis,
  onDescribe,
  onUseInIdea,
  ideaNotice = null,
  onDismissIdeaNotice,
  onOpenIdeaFromNotice,
  goTo = null,
}) {
  const [showInfo, setShowInfo] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  // Resolve the transition renderer once per viewer open (not per keypress).
  const [transitionMode] = useState(resolveTransitionMode)
  const touch = useMediaQuery('(hover: none)')
  // Pinch-zoomed: hand one-finger drags back to the browser as pans.
  const zoomed = useViewportZoomed()
  const sheetId = useId()
  const dialogRef = useDialogFocus(open)

  const {
    current,
    setIndex,
    moveWithinArtist,
    jumpArtist,
    positionInArtist,
    artistImageCount,
    artistOrdinal,
    artistCount,
  } = useWallKeyboard({
    items,
    initialIndex,
    // One layer per Escape (#159): the Info & notes panel closes first.
    onClose: showInfo ? () => setShowInfo(false) : onClose,
    onGenerate,
    onToggleInfo: () => setShowInfo((s) => !s),
    onToggleFavourite,
    onMoreLikeThis,
    onDescribe,
    onUseInIdea: (item) => {
      if (onUseInIdea && canUseInIdea(item)) onUseInIdea(item)
    },
    enabled: open,
    dialogRef,
  })

  // More like this hands over a photo to move to. Waits until it is in `items`
  // (the wall's filters may have just been cleared) and acts once per request.
  const handledGoTo = useRef(null)
  useEffect(() => {
    if (!goTo || handledGoTo.current === goTo) return
    const at = findPhotoIndex(items, goTo.param)
    if (at === -1) return
    handledGoTo.current = goTo
    setIndex(at)
  }, [goTo, items, setIndex])

  const idle = useIdleFade(2000)

  // Info & notes belongs to an artist: on a photo with none it stays shut, so a
  // stray I cannot leave a hidden panel state that eats the next Escape.
  if (current?.savedId && showInfo) setShowInfo(false)

  const gestures = useSwipeTap({
    enabled: !zoomed,
    onTap: () => setSheetOpen((s) => !s),
    // Swipe names where the finger went: pulling the image left brings the
    // next one in, pushing it up brings the next artist up from below.
    onSwipe: (dir) => {
      if (dir === 'left') moveWithinArtist(1)
      else if (dir === 'right') moveWithinArtist(-1)
      else if (dir === 'up') jumpArtist(1)
      else if (dir === 'down') onClose?.()
    },
  })

  // Tells the Wall which photo is showing, so it can keep the URL on it (#159).
  useEffect(() => {
    if (open && current) onIndexChange?.(current)
  }, [open, current, onIndexChange])

  // Paste (⌘V) with the viewer topmost adds the pasted image to the artist
  // currently in view, ignoring pastes directed at stacked dialogs or inputs.
  useEffect(() => {
    if (!open || !onPasteImage || !current?.artistId) return undefined
    function handlePaste(e) {
      if (!dialogRef.current || !isTopmostDialog(dialogRef.current)) return
      const target = e.target instanceof Element ? e.target : document.activeElement
      if (target && (target.matches?.('input, textarea, select') || target.isContentEditable)) return
      const file = Array.from(e.clipboardData?.files || [])[0]
      if (file) onPasteImage(current.artistId, file)
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [open, onPasteImage, current, dialogRef])

  const artistItems = useMemo(
    () => items.filter((i) => i.artistId === current?.artistId),
    [items, current]
  )

  if (!open || !current) return null

  const isSaved = Boolean(current.savedId)
  const canUse = canUseInIdea(current)
  const activeArtist = isSaved ? undefined : resolveArtist(current.artistId, artist, artists)
  const instagramUrl = `https://www.instagram.com/${current.handle}/`

  function goWithinArtist(delta) {
    const count = artistImageCount
    const nextPos = (positionInArtist + delta + count) % count
    const nextItem = artistItems[nextPos]
    setIndex(items.indexOf(nextItem))
  }

  // The installed PWA draws under the iPhone status bar (black-translucent),
  // so the top row clears the safe-area inset.
  const topRow = (
    <>
      <button
        onClick={onClose}
        aria-label="Close viewer"
        title="Back to wall (Esc)"
        className="absolute left-[max(1rem,env(safe-area-inset-left))] top-[max(1rem,env(safe-area-inset-top))] flex items-center gap-2 bg-v2-ink/70 backdrop-blur-md border border-v2-hairline hover:border-v2-accent rounded-xs px-4 py-3 text-v2-cream font-v2-ui text-xs tracking-widest uppercase pointer-events-auto transition-colors"
      >
        <span aria-hidden="true" className="text-base leading-none">×</span>
        Close
      </button>

      <div className={`absolute right-[max(1rem,env(safe-area-inset-right))] sm:right-[max(2rem,env(safe-area-inset-right))] flex items-center gap-2 pointer-events-none ${touch ? 'top-[max(1rem,env(safe-area-inset-top))]' : 'top-[max(1.5rem,env(safe-area-inset-top))]'}`}>
        <span className="font-v2-display text-sm tracking-[0.2em] text-v2-cream [text-shadow:0_1px_8px_rgba(19,17,16,0.9)]">
          Photo {positionInArtist + 1} of {artistImageCount}
        </span>
        {touch && <FavouriteButton item={current} onToggle={onToggleFavourite} />}
      </div>
    </>
  )

  const plate = (
    <>
      <h1 className="font-v2-display text-[1.6rem] tracking-[0.24em] uppercase text-v2-cream [text-shadow:0_1px_12px_rgba(19,17,16,0.8)]">
        {current.artistName}
      </h1>
      {!isSaved && (
        <div className="font-v2-ui text-xs tracking-[0.12em] text-v2-cream/90">
          Artist {artistOrdinal} of {artistCount} ·{' '}
          <a
            href={instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-v2-cream hover:underline"
          >
            @{current.handle} ↗
          </a>
        </div>
      )}
      {current.styles.length > 0 && (
        <div className="mt-1 font-v2-ui text-[0.68rem] tracking-[0.14em] uppercase text-v2-cream">
          {current.styles.join(' · ')}
        </div>
      )}
      {isSaved && current.note && (
        <p className="mt-1 max-w-prose font-v2-ui text-sm text-v2-cream/90 line-clamp-3">{current.note}</p>
      )}
    </>
  )

  // Keyed by photo so the picker starts closed on each one.
  const savedActions = isSaved ? (
    <SavedActions
      key={current.savedId}
      artists={artists || []}
      onAssign={(artistId) => onAssignSaved?.(current, artistId)}
      onRemove={() => onRemoveSaved?.(current)}
      onAddNewArtist={onAddNewArtist}
    />
  ) : null

  const thumbnails = artistItems.map((item) => (
    <ArtistImage
      key={item.savedId || item.imageIndex}
      src={item.image}
      label={`${item.artistName} thumbnail ${(item.savedId ? artistItems.indexOf(item) : item.imageIndex) + 1}`}
      sizes="42px"
      onClick={() => setIndex(items.indexOf(item))}
      className={`h-14 w-[42px] shrink-0 object-cover rounded-xs cursor-pointer transition-opacity ${
        item === current ? 'opacity-100 outline outline-1 outline-v2-accent outline-offset-1' : 'opacity-45 hover:opacity-100'
      }`}
    />
  ))

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${current.artistName} — image ${positionInArtist + 1} of ${artistImageCount}`}
      tabIndex={-1}
      className="fixed inset-0 z-[60] bg-v2-ink overflow-hidden focus:outline-hidden"
    >
      {/* Gesture surface. touch-action: pinch-zoom keeps one-finger drags ours
          (not a scroll) while pinch-to-zoom on the artwork still works. */}
      <div
        data-testid="viewer-surface"
        className="absolute inset-0"
        style={touch ? { touchAction: zoomed ? 'auto' : 'pinch-zoom' } : undefined}
        {...(touch ? gestures : {})}
      >
        {/* t9: WebGL crossfade/ripple transition layer. Chosen once per open via
            resolveTransitionMode(); 'css' keeps the plain <img> path untouched. */}
        {transitionMode === 'webgl' ? (
          <div className="absolute inset-0">
            <GlCrossfade
              src={current.image}
              label={`${current.artistName} — ${current.styles.join(', ')}`}
              rippleKey={isSaved ? null : current.artistId}
              className="w-full h-full block"
              fallbackImageClassName="max-w-[100vw] max-h-[100vh] object-contain animate-fade-in"
              monogramClassName="text-8xl"
            />
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <ArtistImage
              key={`${current.savedId || current.artistId}-${current.imageIndex}`}
              loading="eager"
              sizes="100vw"
              src={current.image}
              label={`${current.artistName} — ${current.styles.join(', ')}`}
              className="max-w-[100vw] max-h-[100vh] object-contain animate-fade-in"
              monogramClassName="text-8xl"
            />
          </div>
        )}
      </div>

      <GeneratedArtworkNotice
        images={[current.image]}
        className="absolute left-[max(1rem,env(safe-area-inset-left))] top-[calc(max(1rem,env(safe-area-inset-top))+3.5rem)] bg-v2-ink/90 rounded-xs px-2 py-1 pointer-events-none"
      />

      {touch ? (
        <div className="absolute inset-0 pointer-events-none">
          {topRow}

          {!sheetOpen && (
            <div className="absolute inset-x-0 bottom-0 pt-10 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.25rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pt-4">
              <div aria-hidden="true" className={FADE} />
              <div className="relative px-3 flex items-baseline justify-between gap-3">
                <h1 className="min-w-0 font-v2-display text-lg tracking-[0.18em] uppercase text-v2-cream truncate [text-shadow:0_1px_12px_rgba(19,17,16,0.8)] [@media(max-height:500px)]:text-base">
                  {current.artistName}
                </h1>
                {!isSaved && (
                  <p className="shrink-0 font-v2-ui text-xs tracking-[0.12em] text-v2-cream/90">
                    Artist {artistOrdinal} of {artistCount}
                  </p>
                )}
              </div>

              <div className="relative flex items-center justify-between">
                <PhotoArrow dir={-1} disabled={artistImageCount < 2} onGo={goWithinArtist} />
                <ViewerSheetToggle open={false} onToggle={() => setSheetOpen(true)} controls={sheetId} />
                <PhotoArrow dir={1} disabled={artistImageCount < 2} onGo={goWithinArtist} />
              </div>
            </div>
          )}

          {sheetOpen && (
            <div id={sheetId} className="absolute inset-x-0 bottom-0 pointer-events-auto flex flex-col gap-2 [@media(max-height:500px)]:gap-1.5 [@media(max-height:500px)]:[&_h1]:text-xl bg-gradient-to-t from-v2-ink via-v2-ink/90 to-transparent pt-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] animate-slide-up">
              <ViewerSheetToggle open onToggle={() => setSheetOpen(false)} controls={sheetId} className="self-center" />
              {artistItems.length > 1 && (
                <div className="flex gap-1 overflow-x-auto p-1 [@media(max-height:500px)]:hidden">{thumbnails}</div>
              )}
              <div>{plate}</div>
              {!isSaved && <div className="flex justify-between font-v2-ui text-xs tracking-widest uppercase">
                <button
                  onClick={() => jumpArtist(-1)}
                  disabled={artistOrdinal <= 1}
                  className="py-2 text-v2-cream disabled:text-v2-muted"
                >
                  ‹ Previous artist
                </button>
                <button
                  onClick={() => jumpArtist(1)}
                  disabled={artistOrdinal >= artistCount}
                  className="py-2 text-v2-cream disabled:text-v2-muted"
                >
                  Next artist ›
                </button>
              </div>}
              {(onMoreLikeThis || onDescribe) && (
                <div className="flex gap-2">
                  {onMoreLikeThis && (
                    <button type="button" onClick={() => onMoreLikeThis(current)} className={`${PANEL_BUTTON} flex-1`}>
                      More like this
                    </button>
                  )}
                  {onDescribe && (
                    <button type="button" onClick={() => onDescribe(current)} className={`${PANEL_BUTTON} flex-1`}>
                      Describe tattoo
                    </button>
                  )}
                </div>
              )}
              {isSaved ? (
                <>
                  {onUseInIdea && (
                    <button
                      type="button"
                      disabled={!canUse}
                      onClick={() => onUseInIdea(current)}
                      className={`${PANEL_BUTTON} min-h-11 w-full disabled:opacity-40`}
                    >
                      Use in idea
                    </button>
                  )}
                  {savedActions}
                </>
              ) : (
                <>
                  <div className="flex gap-2">
                    {onUseInIdea && (
                      <button
                        type="button"
                        disabled={!canUse}
                        onClick={() => onUseInIdea(current)}
                        className={`${PANEL_BUTTON} min-h-11 flex-1 disabled:opacity-40`}
                      >
                        Use in idea
                      </button>
                    )}
                    <button onClick={() => setShowInfo((s) => !s)} className={`${PANEL_BUTTON} min-h-11 ${onUseInIdea ? 'flex-1' : 'w-full'}`}>
                      Info & notes
                    </button>
                  </div>
                  <button onClick={() => onGenerate?.(current)} className={`${PANEL_BUTTON} min-h-11 w-full`}>
                    Generate a concept in this style
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-500 motion-reduce:transition-none ${
            idle ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {topRow}

          <button
            onClick={() => goWithinArtist(-1)}
            aria-label="Previous photo"
            title="Previous image (←)"
            className="absolute left-2 top-1/2 -translate-y-1/2 text-v2-muted hover:text-v2-cream text-4xl px-4 py-8 pointer-events-auto transition-colors"
          >
            ‹
          </button>
          <button
            onClick={() => goWithinArtist(1)}
            aria-label="Next photo"
            title="Next image (→)"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-v2-muted hover:text-v2-cream text-4xl px-4 py-8 pointer-events-auto transition-colors"
          >
            ›
          </button>

          <div aria-hidden="true" className={FADE} />

          <div className="absolute right-[max(1rem,env(safe-area-inset-right))] sm:right-[max(2rem,env(safe-area-inset-right))] top-[max(3.5rem,calc(env(safe-area-inset-top)+2.5rem))]">
            <FavouriteButton item={current} onToggle={onToggleFavourite} />
          </div>

          <div className="absolute left-8 bottom-7 pointer-events-auto">{plate}</div>

          {artistItems.length > 1 && (
            <div className="absolute left-1/2 -translate-x-1/2 bottom-[4.6rem] flex gap-1 pointer-events-auto">
              {thumbnails}
            </div>
          )}

          <div className="absolute right-8 bottom-7 flex flex-col items-stretch gap-2">
            {onUseInIdea && (
              <button
                type="button"
                disabled={!canUse}
                onClick={() => onUseInIdea(current)}
                className={`${PANEL_BUTTON} min-h-11 whitespace-nowrap pointer-events-auto disabled:opacity-40`}
              >
                Use in idea
                <kbd className="text-[0.7rem] text-v2-accent border border-v2-accent rounded px-1.5 py-0.5">U</kbd>
              </button>
            )}
            {(onMoreLikeThis || onDescribe) && (
              <div className="flex gap-2">
                {onMoreLikeThis && (
                  <button type="button" onClick={() => onMoreLikeThis(current)} className={`${PANEL_BUTTON} flex-1 whitespace-nowrap pointer-events-auto`}>
                    More like this
                    <kbd className="text-[0.7rem] text-v2-accent border border-v2-accent rounded px-1.5 py-0.5">M</kbd>
                  </button>
                )}
                {onDescribe && (
                  <button type="button" onClick={() => onDescribe(current)} className={`${PANEL_BUTTON} flex-1 whitespace-nowrap pointer-events-auto`}>
                    Describe
                    <kbd className="text-[0.7rem] text-v2-accent border border-v2-accent rounded px-1.5 py-0.5">D</kbd>
                  </button>
                )}
              </div>
            )}
            {isSaved ? (
              <div className="w-80">{savedActions}</div>
            ) : (
              <button
                onClick={() => onGenerate?.(current)}
                className={`${PANEL_BUTTON} pointer-events-auto`}
              >
                Generate a concept in this style
                <kbd className="text-[0.7rem] text-v2-accent border border-v2-accent rounded px-1.5 py-0.5">G</kbd>
              </button>
            )}
          </div>

          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 hidden min-[1440px]:flex gap-5 font-v2-ui text-[0.68rem] tracking-[0.1em] text-v2-muted pointer-events-auto">
            {isSaved
              ? artistItems.length > 1 && <span><kbd className={KBD}>←</kbd><kbd className={KBD}>→</kbd>photos</span>
              : <span><kbd className={KBD}>←</kbd><kbd className={KBD}>→</kbd>this artist</span>}
            <span><kbd className={KBD}>↑</kbd><kbd className={KBD}>↓</kbd>next artist</span>
            {!isSaved && <span><kbd className={KBD}>G</kbd>generate</span>}
            {!isSaved && <span><kbd className={KBD}>I</kbd>info & notes</span>}
            {onMoreLikeThis && <span><kbd className={KBD}>M</kbd>more like this</span>}
            {onDescribe && <span><kbd className={KBD}>D</kbd>describe</span>}
            {onUseInIdea && <span><kbd className={KBD}>U</kbd>use in idea</span>}
            <span><kbd className={KBD}>F</kbd>favourite</span>
            <span><kbd className={KBD}>Esc</kbd>back to wall</span>
          </div>
        </div>
      )}

      {/* Keep the live region mounted so screen readers announce status text updates reliably. */}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {ideaNotice?.message || ''}
      </p>

      {ideaNotice && (
        <div
          className="absolute top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)] left-4 right-4 sm:top-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-max sm:max-w-md z-20 bg-v2-surface border border-v2-hairline rounded-xs px-3 py-1 flex items-center gap-3 font-v2-ui text-sm text-v2-cream pointer-events-auto"
        >
          <span className="min-w-0 flex-1 break-words">{ideaNotice.message}</span>
          {ideaNotice.ideaId && (
            <button
              type="button"
              onClick={() => onOpenIdeaFromNotice?.(ideaNotice.ideaId)}
              className="shrink-0 min-h-11 px-2 text-v2-accent hover:text-v2-cream underline underline-offset-4"
            >
              Open idea
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss message"
            title="Dismiss message"
            onClick={onDismissIdeaNotice}
            className="shrink-0 w-11 h-11 flex items-center justify-center text-v2-muted hover:text-v2-cream"
          >
            ×
          </button>
        </div>
      )}

      {showInfo && !isSaved && (
        <InfoPanel artist={activeArtist} ideas={ideas} onClose={() => setShowInfo(false)} />
      )}
    </div>
  )
}
