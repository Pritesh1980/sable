import { useEffect, useState } from 'react'
import RefImage from './RefImage'
import ArtistImage from './ArtistImage'
import OfflinePhoto from './OfflinePhoto'
import LibraryPhotoPicker from './LibraryPhotoPicker'
import useImageSrc from '../hooks/useImageSrc'
import GeneratedArtworkNotice from './GeneratedArtworkNotice'
import {
  BLANK_BOARD,
  addIdeaToBoard,
  removeIdeaFromBoard,
  moveIdeaInBoard,
  getBoardIdeas,
  getBoardCover,
  getBoardPhotos,
  addPhotosToBoard,
  removePhotoFromBoard,
} from '../data/boards'
import { boardPhotoItems, ideaContainsWallPhoto } from '../data/wallIdeas'
import { exportBoardCardImage } from '../data/briefCard'
import { buildBoardBrief } from '../data/export'
import { useFocusOnOpen } from '../hooks/useDialogFocus'
import useOverlayParam from '../hooks/useOverlayParam'
import FindPatterns from './FindPatterns'
import { MIN_PATTERN_CANDIDATES } from '../data/photoPatterns'
import { randomId } from '../data/randomId'

function BoardCard({ board, ideas, onOpen }) {
  const cover = getBoardCover(board, ideas)
  const ideaCount = board.ideaIds.length
  const photoCount = getBoardPhotos(board).length
  const parts = []
  if (ideaCount > 0 || photoCount === 0) parts.push(`${ideaCount} idea${ideaCount !== 1 ? 's' : ''}`)
  if (photoCount > 0) parts.push(`${photoCount} photo${photoCount !== 1 ? 's' : ''}`)

  return (
    <button
      onClick={() => onOpen(board)}
      className="group block w-full text-left bg-ink-card border border-ink-border rounded-xs overflow-hidden hover:border-cream-muted/50 transition-colors animate-slide-up"
    >
      <div className="aspect-[4/3] bg-ink-muted relative overflow-hidden">
        {cover ? (
          <RefImage
            src={cover}
            className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
            onError={(e) => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-cream-muted/20 text-5xl">▦</div>
        )}
      </div>
      <div className="p-4">
        <h3 className="font-display text-cream text-lg leading-tight mb-0.5">{board.name || 'Untitled board'}</h3>
        <GeneratedArtworkNotice images={[cover]} className="mb-1" />
        {board.description && (
          <p className="text-cream-muted text-sm font-body line-clamp-2 mb-2">{board.description}</p>
        )}
        <p className="text-cream-muted/80 text-[0.6875rem] font-mono tracking-widest uppercase">
          {parts.join(' · ')}
        </p>
      </div>
    </button>
  )
}

// One photo in the board editor. Only a photo that is on screen can be picked
// for Make idea: a loading or offline one keeps its place but has no toggle.
function BoardPhotoTile({ photo, position, selected, inIdea, onToggle, onRemove }) {
  const { status } = useImageSrc(photo.image)
  const ready = status === 'ready'
  return (
    <li className={`group relative aspect-square rounded-xs overflow-hidden bg-ink-muted border ${selected ? 'border-accent' : 'border-ink-border'}`}>
      {status === 'unavailable' ? (
        <OfflinePhoto className="w-full h-full" compact />
      ) : status === 'loading' ? (
        <div className="w-full h-full" aria-busy="true" />
      ) : (
        <ArtistImage src={photo.image} label="" className="w-full h-full object-cover" monogramClassName="text-xl" loading="lazy" />
      )}
      {/* Tapping the photo itself selects it. The labelled corner circle below is the
          control for keyboards and screen readers, so this one is hidden from both. */}
      <button
        type="button"
        data-photo-tap
        tabIndex={-1}
        aria-hidden="true"
        disabled={!ready}
        onClick={onToggle}
        className="absolute inset-0 w-full h-full cursor-pointer disabled:cursor-default"
      />
      {inIdea && (
        <span className="absolute bottom-1.5 left-1.5 rounded-xs bg-ink-black/90 px-2 py-0.5 font-mono text-[0.625rem] uppercase tracking-wider text-cream-muted">
          In an idea
        </span>
      )}
      <button
        type="button"
        onClick={onToggle}
        disabled={!ready}
        aria-pressed={selected}
        aria-label={`Select photo ${position}`}
        className={`absolute top-0 left-0 w-11 h-11 flex items-center justify-center outline-hidden focus-visible:ring-2 focus-visible:ring-cream disabled:opacity-30`}
      >
        <span className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs text-cream ${selected ? 'bg-accent border-accent' : 'bg-ink-black/70 border-cream-muted/60'}`}>
          {selected ? '✓' : ''}
        </span>
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove photo ${position}`}
        title="Remove photo"
        className="absolute top-0 right-0 w-11 h-11 flex items-center justify-center text-accent text-xl leading-none can-hover:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 outline-hidden focus-visible:ring-2 focus-visible:ring-cream transition-opacity"
      >
        <span className="w-6 h-6 flex items-center justify-center rounded-xs bg-ink-black/70">×</span>
      </button>
    </li>
  )
}

function BoardModal({ board, onClose, onSave, onDelete, onMakeIdea, ideas, artists, saved = [], favourites = [], wallItems = [] }) {
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const [makeIdeaNote, setMakeIdeaNote] = useState('')
  const [draft, setDraft] = useState({ ...BLANK_BOARD, ...board })
  const [copied, setCopied] = useState(false)
  const [shareState, setShareState] = useState('idle')
  const [shareNote, setShareNote] = useState('')
  useEffect(() => {
    if (shareState !== 'download') return
    const timer = setTimeout(() => setShareState('idle'), 2400)
    return () => clearTimeout(timer)
  }, [shareState])
  const isNew = !board.id
  const nameRef = useFocusOnOpen(isNew)

  const boardIdeas = getBoardIdeas(draft, ideas)
  const availableIdeas = ideas.filter((i) => !draft.ideaIds.includes(i.id))

  function toggleIdea(id) {
    setDraft((d) =>
      d.ideaIds.includes(id) ? removeIdeaFromBoard(d, id) : addIdeaToBoard(d, id)
    )
  }

  function nudge(id, delta) {
    setDraft((d) => moveIdeaInBoard(d, id, delta))
  }

  function save() {
    if (!draft.name.trim()) return
    onSave({ ...draft, id: draft.id || Date.now().toString() })
  }

  const photos = getBoardPhotos(draft)
  const selectedPhotos = photos.filter((p) => selectedIds.includes(p.id))

  function toggleSelected(id) {
    setMakeIdeaNote('')
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function addPhotos({ images }) {
    setDraft((d) => addPhotosToBoard(d, images))
    setLibraryOpen(false)
  }

  function removePhoto(id) {
    setSelectedIds((prev) => prev.filter((x) => x !== id))
    setDraft((d) => removePhotoFromBoard(d, id))
  }

  // Saves the board exactly as Save would, then hands the picked photos on.
  function makeIdea() {
    if (!draft.name.trim()) {
      setMakeIdeaNote('Name the board first.')
      return
    }
    const toSave = { ...draft, id: draft.id || randomId() }
    const items = boardPhotoItems(toSave, wallItems).filter((_, i) => selectedIds.includes(photos[i].id))
    onMakeIdea(toSave, items)
  }

  async function copyBoardBrief() {
    await navigator.clipboard.writeText(buildBoardBrief(draft, ideas, artists))
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  async function shareBoardImage() {
    if (!draft.name.trim() || shareState !== 'idle') return
    setShareState('sharing')
    setShareNote('')
    try {
      const result = await exportBoardCardImage(draft, ideas, { artists })
      setShareNote(result.skippedNotice)
      setShareState(result.method === 'download' ? 'download' : 'idle')
    } catch (error) {
      console.error('[tattoo] board card export failed:', error)
      setShareNote('Could not create board image.')
      setShareState('idle')
    }
  }

  return (
    <>
    <div inert={libraryOpen || undefined} aria-hidden={libraryOpen || undefined} className="fixed inset-0 top-[var(--nav-top)] z-50 bg-ink-black flex flex-col animate-fade-in overflow-y-auto">
      <div className="px-5 pt-safe-top pt-6 pb-2 border-b border-ink-border sticky top-0 bg-ink-black z-10">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <button onClick={onClose} className="min-h-11 text-cream-muted hover:text-cream text-sm tracking-widest uppercase">
            ← Back
          </button>
          <div className="flex flex-wrap items-center justify-end gap-x-4">
            {!isNew && (
              <button
                onClick={() => {
                  if (confirm(`Delete board "${draft.name}"? Ideas will not be deleted.`)) {
                    onDelete(board.id)
                    onClose()
                  }
                }}
                className="min-h-11 px-2 text-accent/60 hover:text-accent text-sm transition-colors"
              >
                Delete
              </button>
            )}
            <button onClick={save} className="min-h-11 px-2 text-accent hover:text-accent-hover text-sm font-body transition-colors">
              {isNew ? 'Add' : 'Save'}
            </button>
          </div>
        </div>
        <div role="group" aria-label="Share board" className="flex flex-wrap items-center gap-x-5 border-t border-ink-border">
          <button
            onClick={copyBoardBrief}
            disabled={!draft.name.trim()}
            className="min-h-11 text-cream-muted hover:text-cream disabled:opacity-30 text-sm transition-colors"
          >
            {copied ? 'Copied' : 'Copy brief'}
          </button>
          <button
            onClick={shareBoardImage}
            disabled={!draft.name.trim() || shareState === 'sharing'}
            aria-disabled={shareState === 'download' || undefined}
            className="min-h-11 text-cream-muted hover:text-cream disabled:opacity-30 aria-disabled:cursor-default aria-disabled:text-cream text-sm transition-colors"
          >
            {shareState === 'sharing' ? 'Sharing…' : shareState === 'download' ? 'Download requested' : 'Share as image'}
          </button>
        </div>
        <p role="status" className={shareNote ? 'font-mono text-xs text-cream-muted mt-1 mb-2' : 'sr-only'}>
          {shareState === 'download' && <span className="sr-only">PNG download requested. </span>}
          {shareNote}
        </p>
        <GeneratedArtworkNotice images={[
          getBoardCover(draft, ideas),
          ...ideas.flatMap((idea) => idea.images || []),
        ]} className="mt-2" />
      </div>

      <div className="flex-1 px-5 py-6 max-w-2xl mx-auto w-full space-y-6">
        <input
          ref={nameRef}
          className="bg-transparent border-b border-ink-border text-cream font-display text-2xl w-full outline-hidden focus-visible:ring-2 focus-visible:ring-accent pb-1 placeholder-cream-muted/60"
          placeholder="Board name…"
          value={draft.name}
          onChange={(e) => {
            if (e.target.value.trim()) setMakeIdeaNote('')
            setDraft((d) => ({ ...d, name: e.target.value }))
          }}
        />

        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Description</p>
          <textarea
            className="w-full bg-ink-muted border border-ink-border rounded-xs px-3 py-2 text-sm text-cream outline-hidden focus:border-cream-muted/50 font-body placeholder-cream-muted/60 resize-none"
            rows={3}
            placeholder="What's the theme of this board?"
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
        </div>

        {/* Photos in board */}
        <div>
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="text-xs font-mono text-cream-muted tracking-widest uppercase">
              Photos ({photos.length})
            </p>
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              className="min-h-11 px-3 rounded-xs border border-ink-border text-cream-muted hover:text-cream hover:border-cream-muted/50 transition-colors text-sm"
            >
              Add photos
            </button>
          </div>
          {onMakeIdea && photos.length > 0 && selectedPhotos.length === 0 && (
            <p className="mb-3 text-xs text-cream-muted font-body">Select photos to make an idea from them.</p>
          )}
          {photos.length > 0 && (
            <ul className="grid grid-cols-3 gap-2">
              {photos.map((photo, i) => (
                <BoardPhotoTile
                  key={photo.id}
                  photo={photo}
                  position={i + 1}
                  selected={selectedIds.includes(photo.id)}
                  inIdea={ideas.some((idea) => ideaContainsWallPhoto(idea, photo.image))}
                  onToggle={() => toggleSelected(photo.id)}
                  onRemove={() => removePhoto(photo.id)}
                />
              ))}
            </ul>
          )}
          {onMakeIdea && selectedPhotos.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={makeIdea}
                className="min-h-11 px-4 rounded-xs border border-accent/60 text-accent hover:text-accent-hover text-sm transition-colors"
              >
                {`Make idea (${selectedPhotos.length})`}
              </button>
              <p role="status" className="font-mono text-xs text-cream-muted min-w-0">{makeIdeaNote}</p>
            </div>
          )}
        </div>

        {/* Ideas in board */}
        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">
            In this board ({boardIdeas.length})
          </p>
          {boardIdeas.length === 0 ? (
            <p className="text-cream-muted/60 text-xs font-mono">No ideas yet. Add from below.</p>
          ) : (
            <div className="space-y-2">
              {boardIdeas.map((idea, idx) => (
                <div
                  key={idea.id}
                  className="flex items-center gap-2 px-3 py-2 rounded-xs border border-accent/40 bg-accent/5"
                >
                  <div className="flex flex-col gap-0.5">
                    <button
                      onClick={() => nudge(idea.id, -1)}
                      disabled={idx === 0}
                      className="text-cream-muted hover:text-cream disabled:opacity-20 text-xs leading-none"
                    >▲</button>
                    <button
                      onClick={() => nudge(idea.id, 1)}
                      disabled={idx === boardIdeas.length - 1}
                      className="text-cream-muted hover:text-cream disabled:opacity-20 text-xs leading-none"
                    >▼</button>
                  </div>
                  {idea.images?.[0] && (
                    <RefImage src={idea.images[0]} className="w-10 h-10 object-cover rounded-xs" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                  )}
                  <span className="flex-1 text-cream text-sm font-body truncate">{idea.title}</span>
                  <button
                    onClick={() => toggleIdea(idea.id)}
                    className="text-accent/60 hover:text-accent text-lg leading-none"
                    title="Remove from board"
                  >×</button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Available ideas to add */}
        {availableIdeas.length > 0 && (
          <div>
            <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Add ideas</p>
            <div className="space-y-1">
              {availableIdeas.map((idea) => (
                <button
                  key={idea.id}
                  onClick={() => toggleIdea(idea.id)}
                  className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xs text-sm font-body transition-colors border border-ink-border text-cream-muted hover:border-cream-muted/50"
                >
                  {idea.images?.[0] && (
                    <RefImage src={idea.images[0]} className="w-8 h-8 object-cover rounded-xs" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                  )}
                  <span className="flex-1 truncate">{idea.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
    {libraryOpen && (
      <LibraryPhotoPicker
        artists={artists}
        saved={saved}
        favourites={favourites}
        existingImages={photos.map((p) => p.image)}
        target="board"
        onAdd={addPhotos}
        onClose={() => setLibraryOpen(false)}
      />
    )}
    </>
  )
}

// The Boards tab of the Ideas page. Boards stay their own synced collection
// (tattoo_boards) — only the UI lives here now.
export default function BoardsSection({ boards, setBoards, ideas, artists, favourites = [], saved = [], wallItems = [], onMakeIdea, reopenBoardId = null, onReopened }) {
  const [modal, setModal] = useState(null)
  const patterns = useOverlayParam('patterns')

  function saveBoard(board) {
    setBoards((prev) => {
      const exists = prev.find((b) => b.id === board.id)
      return exists ? prev.map((b) => (b.id === board.id ? board : b)) : [...prev, board]
    })
    setModal(null)
  }

  // Back from the idea editor opened by Make idea: reopen that board.
  const [reopened, setReopened] = useState(null)
  if (reopenBoardId !== reopened) {
    setReopened(reopenBoardId)
    const target = reopenBoardId && boards.find((b) => b.id === reopenBoardId)
    if (target) setModal(target)
  }
  useEffect(() => {
    if (reopenBoardId) onReopened?.()
  }, [reopenBoardId, onReopened])

  function makeIdea(board, items) {
    saveBoard(board)
    onMakeIdea(board, items)
  }

  function deleteBoard(id) {
    setBoards((prev) => prev.filter((b) => b.id !== id))
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <p className="text-xs font-mono text-cream-muted/90 tracking-widest uppercase">
          Boards group related photos and ideas
        </p>
        <div className="flex items-center gap-2">
          {favourites.length >= MIN_PATTERN_CANDIDATES && (
            <button
              onClick={() => patterns.open('1')}
              className="min-h-11 px-3 rounded-xs border border-ink-border text-cream-muted hover:text-cream hover:border-cream-muted/50 transition-colors text-sm"
            >
              Find patterns
            </button>
          )}
          <button
            onClick={() => setModal({ ...BLANK_BOARD })}
            className="w-11 h-11 rounded-full border border-ink-border text-cream-muted hover:text-cream hover:border-cream-muted/50 transition-colors flex items-center justify-center text-xl"
            title="New board"
            aria-label="New board"
          >
            +
          </button>
        </div>
      </div>

      {boards.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <span className="text-5xl mb-4 opacity-10">▦</span>
          <p className="text-cream-muted/90 font-body text-sm max-w-prose">A board collects photos and ideas that belong together.</p>
          <p className="text-cream-muted/90 font-body text-xs mt-2">Tap + to make your first board.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {boards.map((board) => (
            <BoardCard key={board.id} board={board} ideas={ideas} onOpen={setModal} />
          ))}
        </div>
      )}

      {modal && (
        <BoardModal
          board={modal}
          onClose={() => setModal(null)}
          onSave={saveBoard}
          onDelete={deleteBoard}
          onMakeIdea={onMakeIdea ? makeIdea : undefined}
          ideas={ideas}
          artists={artists}
          saved={saved}
          favourites={favourites}
          wallItems={wallItems}
        />
      )}

      {patterns.value != null && (
        <FindPatterns
          favourites={favourites}
          boards={boards}
          ideas={ideas}
          artists={artists}
          onKeep={(board) => setBoards((prev) => [...prev, { ...board, id: board.id || randomId() }])}
          onClose={patterns.close}
        />
      )}
    </div>
  )
}
