import { useState, useRef, useMemo } from 'react'
import { STYLE_TAGS, DEFAULT_STUDIOS } from '../data/artists'
import { uploadImages } from '../hooks/useImageUpload'
import { useAuth } from '../context/useAuth'
import TagPill from './TagPill'
import ArtistImage from './ArtistImage'
import { useUndoableRemoval } from '../hooks/useUndoableRemoval'
import { useUndo } from '../context/useUndo'
import { intersectsViewport } from '../data/viewport'
import useStyleVectors from '../hooks/useStyleVectors'
import { artistCentroids } from '../data/embeddings'
import { suggestTags, offStyleImages } from '../data/curation'
import { refIdentity } from '../data/imageRef'
import { TagSuggestions, OffStylePhotos } from './CurationHints'

const NO_HINTS = { suggestions: [], flags: [] }

function studioName(id) {
  const s = DEFAULT_STUDIOS.find((s) => s.id === id)
  return s ? s.name : null
}

function ArtistRow({ artist, hints = NO_HINTS, onSaveImages, onUpdate, onRemove }) {
  const fileRef = useRef()
  const [uploading, setUploading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [note, setNote] = useState(artist.notes || '')
  const { user } = useAuth() || {}
  // #64: expanded meant *rendered*, not on screen — a row scrolled well past
  // the fold still reported visible, so a restore into it stayed silent. The
  // expanded <tr> is always present while expanded (unlike the photo strip
  // beneath it, which is conditional on there being photos — and at the
  // moment Undo is pressed there may be none yet), so it is the stable anchor
  // to measure.
  const expandedRowRef = useRef(null)

  async function handleFiles(e) {
    const files = e.target.files
    if (!files?.length) return
    setUploading(true)
    try {
      const uploaded = await uploadImages(files, { userId: user?.id, scope: 'artists', id: artist.id })
      onSaveImages(artist.id, (current) => [...(current || []), ...uploaded])
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const who = artist.name || `@${artist.handle}`

  // Undo rather than a confirm dialog: removing photos is routine curation, and a
  // blocking prompt on every one is friction. The 44pt target plus a recoverable
  // window covers the mis-tap this used to guard against.
  //
  // Durable: the removal is written straight through to storage, so the way back
  // has to survive this row collapsing (#53).
  const { remove: removeImage, dismiss: dismissImageRemoval } = useUndoableRemoval(
    artist.images || [],
    (updater) => onSaveImages(artist.id, updater),
    // Name the artist: this offer can outlive the row, so by the time it is read
    // the surface it came from may be collapsed or scrolled away.
    {
      message: `Photo removed from ${who}`,
      batchMessage: (n) => `${n} photos removed from ${who}`,
      confirmMessage: (n) => (n === 1 ? `Photo restored to ${who}` : `${n} photos restored to ${who}`),
      durable: true,
      // Photos only render in the expanded region — collapsed, a restore is
      // invisible and worth confirming; expanded, the user watches it return.
      // Keyed by the artist, so an offer outliving this row asks whichever row
      // renders that artist now (#62).
      subject: `artist:${artist.id}`,
      isTargetVisible: () => {
        if (!expanded) return false
        const el = expandedRowRef.current
        if (!el) return false
        return intersectsViewport(el.getBoundingClientRect(), {
          width: window.innerWidth,
          height: window.innerHeight,
        })
      },
    }
  )

  function saveNote() {
    onUpdate(artist.id, { notes: note })
  }

  function toggleTag(tag) {
    const tags = artist.tags.includes(tag)
      ? artist.tags.filter((t) => t !== tag)
      : [...artist.tags, tag]
    onUpdate(artist.id, { tags })
  }

  // Keep sits beside Remove, so a mis-tap gets the same way back.
  const { offer: offerUndo } = useUndo()
  function keepImage(image) {
    const before = artist.keptImages || []
    onUpdate(artist.id, { keptImages: [...before, refIdentity(image)] })
    offerUndo({
      message: `Photo kept for ${who}`,
      onUndo: () => onUpdate(artist.id, { keptImages: before }),
      durable: true,
    })
  }

  const igUrl = `https://www.instagram.com/${artist.handle}/`
  const imageCount = artist.images?.length || 0

  return (
    <>
      <tr
        className="border-b border-ink-border hover:bg-ink-card/50 transition-colors cursor-pointer"
        onClick={() => setExpanded((v) => !v)}
      >
        {/* Name */}
        <td className="py-3 pl-4 pr-2 [overflow-wrap:anywhere]">
          <p className="font-display text-cream text-sm leading-tight">{artist.name || `@${artist.handle}`}</p>
          {artist.name && <p className="font-mono text-cream-muted/90 text-xs">@{artist.handle}</p>}
          {artist.studio && <p className="font-mono text-cream-muted/60 text-[0.6875rem] tracking-widest">{studioName(artist.studio)}</p>}
          {/* Phones: the link lives here, so four columns fit a 320px screen. */}
          <a
            href={igUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="sm:hidden inline-flex items-center min-h-11 font-mono text-[0.8125rem] text-cream-muted hover:text-accent transition-colors"
          >
            Instagram ↗
          </a>
          {/* #187: in the name cell, where it can wrap, so the table doesn't widen. */}
          {hints.flags.length > 0 && (
            <p className="font-mono text-[0.6875rem] text-cream-muted/90">
              {hints.flags.length === 1 ? '1 photo to check' : `${hints.flags.length} photos to check`}
            </p>
          )}
        </td>

        {/* Instagram (under the name on phones) */}
        <td className="hidden sm:table-cell py-3 px-2">
          <a
            href={igUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="font-mono text-[0.8125rem] text-cream-muted hover:text-accent transition-colors inline-flex items-center gap-1"
          >
            Instagram ↗
          </a>
        </td>

        {/* Photos */}
        <td className="py-3 px-2">
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFiles} />
            <button
              onClick={(e) => { e.stopPropagation(); fileRef.current.click() }}
              disabled={uploading}
              className="font-mono text-[0.8125rem] text-cream-muted hover:text-cream border border-ink-border hover:border-cream-muted/40 px-2 py-1 rounded-xs transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {uploading ? 'Importing…' : '+ Photos'}
            </button>
            {imageCount > 0 ? (
              <span className="font-mono text-xs text-accent font-semibold">{imageCount}</span>
            ) : (
              <span className="font-mono text-xs text-cream-muted/40 italic">none</span>
            )}
          </div>
        </td>

        {/* Expand chevron */}
        <td className="py-3 pr-4 text-right">
          <span className={`text-cream-muted/90 text-xs transition-transform inline-block ${expanded ? 'rotate-180' : ''}`}>▾</span>
        </td>
      </tr>

      {/* Expanded row */}
      {expanded && (
        <tr ref={expandedRowRef} className="border-b border-ink-border bg-ink-card/30">
          <td colSpan={4} className="px-4 py-4">
            <div className="space-y-4">

              {/* Tags */}
              <div>
                <p className="text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase mb-2">Style Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {STYLE_TAGS.map((tag) => (
                    <TagPill key={tag} tag={tag} active={artist.tags.includes(tag)} onClick={() => toggleTag(tag)} small />
                  ))}
                </div>
                <TagSuggestions suggestions={hints.suggestions} onAccept={toggleTag} />
              </div>

              {/* Studio */}
              <div>
                <p className="text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase mb-2">Studio</p>
                <select
                  className="max-w-full bg-ink-muted border border-ink-border rounded-xs px-3 py-1.5 text-sm text-cream outline-hidden focus:border-cream-muted/40 font-body"
                  value={artist.studio || ''}
                  onChange={(e) => onUpdate(artist.id, { studio: e.target.value || null })}
                >
                  <option value="">— None —</option>
                  {DEFAULT_STUDIOS.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              {/* Notes */}
              <div>
                <p className="text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase mb-2">Notes</p>
                <div className="flex gap-2">
                  <input
                    className="flex-1 min-w-0 w-full bg-ink-muted border border-ink-border rounded-xs px-3 py-1.5 text-sm text-cream outline-hidden focus:border-cream-muted/40 font-body placeholder-cream-muted/60"
                    placeholder="Notes about this artist…"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onBlur={saveNote}
                    onKeyDown={(e) => e.key === 'Enter' && saveNote()}
                  />
                </div>
              </div>

              {/* Image thumbnails */}
              {imageCount > 0 && (
                <div>
                  <p className="text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase mb-2">Photos ({imageCount})</p>
                  {/* Tiles are 72px rather than 56 so a 44pt remove target is a
                      corner badge (~37% of the tile) instead of most of the photo. */}
                  <div className="flex gap-2 flex-wrap">
                    {artist.images.map((src, idx) => (
                      <div key={idx} className="relative w-18 h-18 rounded-xs overflow-hidden group bg-ink-muted shrink-0">
                        <ArtistImage src={src} label={artist.name || `@${artist.handle}`} className="w-full h-full object-cover" monogramClassName="text-lg" />
                        <button
                          onClick={() => removeImage(idx)}
                          aria-label="Remove photo"
                          className="absolute top-0 right-0 w-11 h-11 flex items-start justify-end p-0.5 can-hover:opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <span className="w-6 h-6 rounded-full bg-ink-black/80 text-accent text-xs flex items-center justify-center">×</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <OffStylePhotos artist={artist} flags={hints.flags} onKeep={keepImage} onRemove={removeImage} />

              {/* Remove artist */}
              <div className="flex justify-end">
                <button
                  onClick={() => {
                    if (!window.confirm(`Remove ${who}?`)) return
                    // A pending photo undo would restore into an artist that no
                    // longer exists, so retire it first (#57).
                    dismissImageRemoval()
                    onRemove(artist.id)
                  }}
                  className="text-xs font-mono text-cream-muted/90 hover:text-accent transition-colors tracking-widest uppercase"
                >
                  Remove artist
                </button>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

// Search box + maintenance table for the full artist list. Pure presentation —
// all mutations flow through the onUpdate/onRemove/onSaveImages callbacks.
export default function ArtistTable({ artists, onSaveImages, onUpdate, onRemove }) {
  const [search, setSearch] = useState('')
  // #187: hints need the style index; until it's built (or while it loads)
  // there are none, and nothing is shown.
  const { getVec, coverage } = useStyleVectors(artists)
  const hints = useMemo(() => {
    if (!getVec || !coverage?.embedded) return new Map()
    const centroids = artistCentroids(artists, getVec)
    return new Map(artists.map((a) => [a.id, {
      suggestions: suggestTags(a, artists, getVec, { centroids }),
      flags: offStyleImages(a, getVec),
    }]))
  }, [artists, getVec, coverage?.embedded])

  const allInOrder = artists.slice().sort((a, b) => a.rank - b.rank)

  const filtered = search.trim()
    ? allInOrder.filter((a) =>
        a.handle.toLowerCase().includes(search.toLowerCase()) ||
        a.name.toLowerCase().includes(search.toLowerCase())
      )
    : allInOrder

  return (
    <>
      {/* Search */}
      <div className="mb-4">
        <input
          className="w-full bg-ink-card border border-ink-border rounded-xs px-4 py-2.5 text-sm text-cream outline-hidden focus:border-cream-muted/40 font-body placeholder-cream-muted/60"
          placeholder="Search artists…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Table */}
      <div className="border border-ink-border rounded-xs overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-ink-border bg-ink-card">
              <th className="text-left py-2.5 pl-4 pr-2 text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase">Artist</th>
              <th className="hidden sm:table-cell text-left py-2.5 px-2 text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase">Instagram</th>
              <th className="text-left py-2.5 px-2 text-[0.8125rem] font-mono text-cream-muted/90 tracking-widest uppercase">Photos</th>
              <th className="py-2.5 pr-4" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((artist) => (
              <ArtistRow
                key={artist.id}
                artist={artist}
                hints={hints.get(artist.id)}
                onSaveImages={onSaveImages}
                onUpdate={onUpdate}
                onRemove={onRemove}
              />
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="py-12 text-center text-cream-muted/90 font-mono text-xs tracking-widest uppercase">
                  No artists found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
