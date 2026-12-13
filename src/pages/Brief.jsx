import { useCallback, useEffect, useId, useMemo, useState, useRef } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { backend } from '../backend'
import { takeConceptIdeaHandoff } from '../data/conceptIdeaHandoff'
import TagPill from '../components/TagPill'
import Logo from '../components/Logo'
import BoardsSection from '../components/BoardsSection'
import { getBoardCover, addIdeaToBoard } from '../data/boards'
import ArtistImage from '../components/ArtistImage'
import ReliefStlDrawer from '../components/ReliefStlDrawer'
import ArmPlacementDrawer from '../components/ArmPlacementDrawer'
import { limbFor } from '../data/placement3d'
import GeneratedArtworkNotice from '../components/GeneratedArtworkNotice'
import { STYLE_TAGS, PLACEMENTS } from '../data/artists'
import { IDEA_STATUSES } from '../data/brief'
import { shareOrDownloadBriefCard } from '../data/briefCard'
import usePreparedBriefCard from '../hooks/usePreparedBriefCard'
import BriefCardPreview from '../components/BriefCardPreview'
import PhotoMarkupModal from '../components/PhotoMarkupModal'
import LibraryPhotoPicker from '../components/LibraryPhotoPicker'
import MatchIdeaPhotos from '../components/MatchIdeaPhotos'
import { buildLibraryPhotoItems, buildPhotosIdeaDraft } from '../data/wallIdeas'
import { buildWallItems } from '../data/wall'
import { randomId } from '../data/randomId'
import {
  moveReferenceImage,
  referenceOccurrenceIdentity,
  setReferenceCrop,
  setReferenceMarkup,
  setReferenceMarkupOnCard,
  setReferenceNote,
} from '../data/referenceImages'
import { buildIdeaBrief } from '../data/export'
import { compressImages } from '../hooks/useImageUpload'
import { stageImageRefs, withStagedImages } from '../data/imageStaging'
import { imageUrlToDataUrl } from '../data/skinPreview'
import RefImage from '../components/RefImage'
import OfflinePhoto from '../components/OfflinePhoto'
import { useAuth } from '../context/useAuth'
import { useUndoableRemoval } from '../hooks/useUndoableRemoval'
import { analyzeIdeaImageWithGemini } from '../data/screenshotIntake'
import {
  buildMatchRationale,
  getImageNote,
  normalizeReferenceImages,
} from '../data/planning'
import { CLOSE_IN_LOOK_Z, rankArtistsForIdeaPhotos } from '../data/ideaMatch'
import useIdeaPhotoVectors from '../hooks/useIdeaPhotoVectors'
import { itemIdentity } from '../data/undoableRemoval'
import { activateOnKey } from '../a11y/activate'
import EmptyState from '../components/EmptyState'
import ExampleFigure from '../components/ExampleFigure'
import { resolveAssetPath } from '../data/assetPath'
import { useFocusOnOpen } from '../hooks/useDialogFocus'

const STATUS_DOTS = {
  idea: 'bg-cream-muted/40',
  booked: 'bg-accent',
  done: 'bg-green-400',
}

function IdeaCard({ idea, onOpen }) {
  const status = IDEA_STATUSES.find((s) => s.value === (idea.status || 'idea'))

  return (
    <div
      role="button"
      tabIndex={0}
      className="bg-ink-card border border-ink-border rounded-xs p-4 cursor-pointer hover:border-cream-muted/50 transition-colors animate-slide-up"
      onClick={() => onOpen(idea)}
      onKeyDown={activateOnKey(() => onOpen(idea))}
    >
      <div className="flex items-start justify-between mb-1">
        <h3 className="font-display text-cream text-lg leading-tight">{idea.title}</h3>
        <span className={`flex items-center gap-1.5 text-[0.6875rem] font-mono tracking-widest uppercase shrink-0 ml-3 mt-1 ${status.color}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOTS[status.value]}`} />
          {status.label}
        </span>
      </div>
      {idea.description && (
        <p className="text-cream-muted text-sm font-body leading-relaxed line-clamp-2 mb-3">{idea.description}</p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {idea.tags.map((t) => <TagPill key={t} tag={t} active small />)}
        {idea.placement && <TagPill tag={idea.placement} small />}
      </div>
      {idea.linkedArtists?.length > 0 && (
        <p className="text-cream-muted/90 text-xs font-mono mt-3 tracking-widest">
          {idea.linkedArtists.length} artist{idea.linkedArtists.length !== 1 ? 's' : ''} linked
        </p>
      )}
    </div>
  )
}

// What a filled idea looks like, for the empty page (#220). Same shape as
// IdeaCard but plain markup: an illustration, never a control. The photo is
// shipped AI-generated demo artwork.
function ExampleIdea() {
  return (
    <div className="flex gap-3 bg-ink-card rounded-xs p-3">
      <img
        src={resolveAssetPath('images/demo/mora.blackfern/fern-v4-thumb.webp')}
        alt=""
        width="72"
        height="108"
        loading="lazy"
        className="w-[72px] h-[108px] object-cover rounded-xs shrink-0"
      />
      <div className="min-w-0">
        <p className="font-display text-cream text-lg leading-tight">Botanical forearm study</p>
        <p className="text-cream-muted text-sm font-body leading-relaxed line-clamp-2 mt-1 mb-2">
          A fern unfolding along the forearm, with delicate veins and soft shading.
        </p>
        <div className="flex flex-wrap gap-1.5">
          <TagPill tag="fine-line" active small />
          <TagPill tag="forearm" small />
        </div>
        <p className="text-cream-muted text-xs font-mono mt-2 tracking-widest">2 artists fit</p>
      </div>
    </div>
  )
}

function IdeaModal({ idea, isNew = !idea.id, onClose, onSave, onDelete, onRestoreImages, artists, saved = [], favourites = [], mergedConventions = [] }) {
  const [draft, setDraft] = useState({ status: 'idea', ...idea, images: normalizeReferenceImages(idea.images) })
  // Which fields the user has actually edited this session (#63). `draft` is a
  // one-time snapshot that never reconciles with `idea` — anything that
  // changes the saved record while this composer is open (an Undo restore
  // handed off elsewhere, a sync landing) is invisible to it. Sending the
  // whole draft back on save would silently revert that. Saving a patch of
  // only the touched fields, resolved against whatever is latest at commit
  // time, means an untouched field can't be clobbered by a stale snapshot of
  // itself — this composer never had an opinion on it.
  const touchedRef = useRef(new Set())
  const touch = (field) => touchedRef.current.add(field)
  // Track manual list edits separately from pure library appends so adding
  // photos or linked artists from the library merges onto current record state
  // on save instead of overwriting an external restore or sync (#63).
  const manualImagesTouchedRef = useRef(false)
  const libraryAddedImagesRef = useRef([])
  const touchImages = () => {
    manualImagesTouchedRef.current = true
    touch('images')
  }
  const manualArtistsTouchedRef = useRef(false)
  const libraryAddedArtistsRef = useRef([])
  const touchArtists = () => {
    manualArtistsTouchedRef.current = true
    touch('linkedArtists')
  }
  const [newImage, setNewImage] = useState('')
  const [copied, setCopied] = useState(false)
  const [shareState, setShareState] = useState('idle')
  const [shareNote, setShareNote] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [markupIndex, setMarkupIndex] = useState(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const hasLibraryPhotos = useMemo(
    () => buildLibraryPhotoItems({ artists, saved, favourites }).length > 0,
    [artists, saved, favourites]
  )
  const card = usePreparedBriefCard(draft, artists)
  useEffect(() => {
    if (shareState !== 'download') return
    const timer = setTimeout(() => setShareState('idle'), 2400)
    return () => clearTimeout(timer)
  }, [shareState])
  const [uploading, setUploading] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [analyzeNote, setAnalyzeNote] = useState('')
  const fileRef = useRef()
  const composerId = useId()
  const titleRef = useFocusOnOpen(isNew)
  const userId = useAuth()?.user?.id

  // Fill-from-image (issue #20): a Gemini vision call drafts title,
  // description, tags and placement from the first uploaded reference image
  // (data URLs only — pasted http URLs can't be inlined). Only empty fields
  // are filled; nothing the user typed is overwritten.
  const geminiKey = localStorage.getItem('gemini_api_key') || ''
  const analyzableImage = normalizeReferenceImages(draft.images)
    .find((image) => image.key || image.url.startsWith('data:'))

  async function analyzeImage() {
    setAnalyzing(true)
    setAnalyzeNote('')
    try {
      let dataUrl
      try {
        dataUrl = await imageUrlToDataUrl(analyzableImage.key || analyzableImage.url)
      } catch {
        setAnalyzeNote('That photo is not available right now.')
        return
      }
      const result = await analyzeIdeaImageWithGemini(geminiKey, dataUrl)
      if (!result) {
        setAnalyzeNote("Couldn't draft an idea from this image.")
      } else {
        // Only if the fill actually changes something (#63 review) — the
        // conditional fallbacks below mean an already-set field is often a
        // no-op, and marking it touched anyway would let this composer patch
        // its own unchanged value back over a concurrent external edit to
        // that same field.
        setDraft((d) => {
          if (!d.title && result.title) touch('title')
          if (!d.description && result.description) touch('description')
          if (result.tags?.some((tag) => !d.tags?.includes(tag))) touch('tags')
          if (!d.placement && result.placement) touch('placement')
          return {
            ...d,
            title: d.title || result.title,
            description: d.description || result.description,
            tags: [...new Set([...(d.tags || []), ...result.tags])],
            placement: d.placement || result.placement,
          }
        })
      }
    } catch (e) {
      console.error('[tattoo] idea image intake failed:', e)
      setAnalyzeNote('Analysis failed — check your Gemini key/connection.')
    } finally {
      setAnalyzing(false)
    }
  }

  const draftIdeaPhotos = useMemo(() => [{ images: draft.images }], [draft.images])
  const photos = useIdeaPhotoVectors(artists, draftIdeaPhotos)
  const matches = useMemo(
    () => rankArtistsForIdeaPhotos(draft, artists, photos.getVec),
    [draft, artists, photos.getVec]
  )
  const hasVisualRanking = matches.some((m) => m.visualZ !== undefined)
  const displayedMatches = matches.slice(0, 8)
  const displayedMatchIds = new Set(displayedMatches.map((m) => m.artist.id))

  function toggleTag(tag) {
    touch('tags')
    setDraft((d) => ({
      ...d,
      tags: d.tags.includes(tag) ? d.tags.filter((t) => t !== tag) : [...d.tags, tag],
    }))
  }

  function toggleArtist(id) {
    touchArtists()
    setDraft((d) => ({
      ...d,
      linkedArtists: d.linkedArtists?.includes(id)
        ? d.linkedArtists.filter((a) => a !== id)
        : [...(d.linkedArtists || []), id],
    }))
  }

  // A data URL is staged like an attached file; a web URL goes in at once.
  // Save stays disabled until it lands, or the idea would save without it.
  function appendImage(url, note = '') {
    setUploading(true)
    const staging = withStagedImages([url], { userId, scope: 'ideas', id: idea.id || 'misc' }, ([key]) => {
      touchImages()
      setDraft((d) => ({ ...d, images: [...(d.images || []), key ? { key, note } : { url, note }] }))
    })
    void Promise.resolve(staging).finally(() => setUploading(false))
  }

  function addImage() {
    const url = newImage.trim()
    if (url) appendImage(url)
    setNewImage('')
  }

  async function addFiles(e) {
    const files = e.target.files
    if (!files?.length) return
    setUploading(true)
    try {
      // Staged before they join the draft (#115): saved, the idea stores each
      // photo's { key }, never its base64, and the bytes wait on this device
      // until the upload lands. A new idea has no id yet, hence 'misc'.
      const refs = await stageImageRefs(await compressImages(files), {
        userId,
        scope: 'ideas',
        id: idea.id || 'misc',
      })
      touchImages()
      setDraft((d) => ({
        ...d,
        images: [...(d.images || []), ...refs.map((ref) => ({ ...ref, note: '' }))],
      }))
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  // Removing a reference photo is one tap on a small target, so make it
  // recoverable rather than gating it behind a confirm on every use.
  // Not durable: this only edits the draft, which is discarded if the composer is
  // closed without saving — an Undo left behind would restore into nothing (#53).
  const images = normalizeReferenceImages(draft.images)
  const { remove: removeImage, commit: commitImageRemoval } = useUndoableRemoval(
    images,
    (updater) => {
      touchImages()
      setDraft((d) => ({ ...d, images: updater(normalizeReferenceImages(d.images)) }))
    },
    {
      message: 'Photo removed',
      identify: referenceOccurrenceIdentity,
      batchMessage: (n) => `${n} photos removed`,
      confirmMessage: (n) => (n === 1 ? 'Photo restored' : `${n} photos restored`),
      durable: false,
      // Unique to this composer instance, not to the idea. Two consequences,
      // both wanted: unsaved composers can't collide on a shared `idea:new`
      // key, and reopening an idea later can't claim an older offer's subject
      // is visible — a reopened composer holds its own snapshot and would not
      // show a restore that landed in the saved record.
      subject: `idea-draft:${composerId}`,
      isTargetVisible: () => true,
    }
  )

  function updateImageNote(index, note) {
    touchImages()
    setDraft((d) => ({ ...d, images: setReferenceNote(d.images, index, note) }))
  }

  function moveImage(from, to) {
    touchImages()
    setDraft((d) => ({ ...d, images: moveReferenceImage(d.images, from, to) }))
    requestAnimationFrame(() => document.getElementById(`${composerId}-reference-${to}`)?.focus())
  }

  function updateCrop(index, crop) {
    touchImages()
    setDraft((d) => ({ ...d, images: setReferenceCrop(d.images, index, crop) }))
  }

  function updateMarkup(index, marks, includeMarkupInBrief) {
    touchImages()
    setDraft((d) => ({ ...d, images: setReferenceMarkup(d.images, index, marks, { includeMarkupInBrief }) }))
  }

  function updateMarkupOnCard(index, include) {
    touchImages()
    setDraft((d) => ({ ...d, images: setReferenceMarkupOnCard(d.images, index, include) }))
  }

  function save() {
    if (!draft.title.trim()) return
    const id = draft.id || Date.now().toString()
    const normalizedImages = normalizeReferenceImages(draft.images)
    if (isNew) {
      // Nothing existing to race against — this is the whole record.
      onSave(id, { ...draft, images: normalizedImages, id })
    } else {
      // Only what this session actually touched (#63) — an untouched field
      // resolves against whatever is latest at commit time, not this stale
      // snapshot of it.
      onSave(id, (current) => {
        const patch = {}
        for (const field of touchedRef.current) {
          if (field === 'images' && !manualImagesTouchedRef.current) {
            patch.images = [...normalizeReferenceImages(current?.images), ...libraryAddedImagesRef.current]
          } else if (field === 'linkedArtists' && !manualArtistsTouchedRef.current) {
            patch.linkedArtists = [
              ...new Set([...(current?.linkedArtists || []), ...libraryAddedArtistsRef.current]),
            ]
          } else {
            patch[field] = field === 'images' ? normalizedImages : draft[field]
          }
        }
        return { ...current, ...patch }
      })
    }
    // The draft removal has just become permanent, and this modal is closing —
    // hand any live undo offer to the saved idea so it outlives us (#57).
    commitImageRemoval((updater) => onRestoreImages?.(id, updater))
  }

  // Rendered after the modal rather than inside it, so the drawer is fixed to
  // the screen whatever the modal's animation or scroll is doing.
  const [stlSource, setStlSource] = useState(null)
  function makeStl(image, index) {
    const label = `${draft.title?.trim() || 'Idea'} reference ${index + 1}`
    // A string the drawer can key on and resolve: the blob key, or the url.
    setStlSource({ imageUrl: image.key || image.url, label, filenameSeed: label })
  }

  // A reference photo on the 3D arm at true size (#206), on the limb the idea
  // is planned for as the draft has it now. The picture it takes joins the
  // references, staged like any other photo, noted with its size.
  const [armSource, setArmSource] = useState(null)
  function viewOnArm(image, index) {
    const label = `${draft.title?.trim() || 'Idea'} reference ${index + 1}`
    setArmSource({ imageUrl: image.key || image.url, label, limb: limbFor(draft.placement) })
  }
  function addArmPicture(_conceptId, picture) {
    appendImage(picture.imageUrl, picture.title)
  }

  function addLibraryPhotos({ images: pickedImages, artistIds = [] }) {
    if (pickedImages.length > 0) {
      libraryAddedImagesRef.current = [...libraryAddedImagesRef.current, ...pickedImages]
      touch('images')
    }
    const currentArtists = draft.linkedArtists || []
    const addedArtists = artistIds.filter(
      (id) => !currentArtists.includes(id) && !libraryAddedArtistsRef.current.includes(id)
    )
    if (addedArtists.length > 0) {
      libraryAddedArtistsRef.current = [...libraryAddedArtistsRef.current, ...addedArtists]
      touch('linkedArtists')
    }
    setDraft((d) => {
      const existingArtists = d.linkedArtists || []
      const nextAdded = artistIds.filter((id) => !existingArtists.includes(id))
      return {
        ...d,
        images: [...normalizeReferenceImages(d.images), ...pickedImages],
        ...(nextAdded.length > 0 ? { linkedArtists: [...existingArtists, ...nextAdded] } : {}),
      }
    })
    setLibraryOpen(false)
  }

  async function copyBrief() {
    await navigator.clipboard.writeText(buildIdeaBrief(draft, artists))
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  async function shareBriefImage() {
    if (!draft.title.trim() || shareState !== 'idle' || !card.prepared) return
    setShareState('sharing')
    setShareNote('')
    try {
      const result = await shareOrDownloadBriefCard(card.prepared.blob, card.prepared.filename)
      setShareNote(card.prepared.skippedNotice)
      setShareState(result.method === 'download' ? 'download' : 'idle')
    } catch (error) {
      console.error('[tattoo] brief card export failed:', error)
      setShareNote('Could not create brief image.')
      setShareState('idle')
    }
  }

  return (
    <>
    <div inert={previewOpen || markupIndex !== null || libraryOpen || undefined} aria-hidden={previewOpen || markupIndex !== null || libraryOpen || undefined} className="fixed inset-0 top-[var(--nav-top)] z-50 bg-ink-black flex flex-col animate-fade-in overflow-y-auto">
      <div className="px-5 pt-safe-top pt-6 pb-2 border-b border-ink-border sticky top-0 bg-ink-black z-10">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <button onClick={onClose} className="min-h-11 text-cream-muted hover:text-cream text-sm tracking-widest uppercase">
            ← Back
          </button>
          <div className="flex flex-wrap items-center justify-end gap-x-4">
            {!isNew && (
              <button onClick={() => { onDelete(idea.id); onClose() }} className="min-h-11 px-2 text-accent/60 hover:text-accent text-sm transition-colors">
                Delete
              </button>
            )}
            <button onClick={save} disabled={uploading} className="min-h-11 px-2 text-accent hover:text-accent-hover text-sm font-body transition-colors disabled:opacity-40">
              {isNew && !idea.id ? 'Add' : 'Save'}
            </button>
          </div>
        </div>
        <div role="group" aria-label="Share brief" className="flex flex-wrap items-center gap-x-5 border-t border-ink-border">
          <button
            onClick={copyBrief}
            disabled={!draft.title.trim()}
            className="min-h-11 text-cream-muted hover:text-cream disabled:opacity-30 text-sm transition-colors"
          >
            {copied ? 'Copied' : 'Copy brief'}
          </button>
          <button onClick={() => setPreviewOpen(true)} disabled={!draft.title.trim()}
            className="min-h-11 text-cream-muted hover:text-cream disabled:opacity-30 text-sm transition-colors">
            Preview card
          </button>
          <button
            onClick={shareBriefImage}
            disabled={!draft.title.trim() || shareState === 'sharing' || !card.prepared}
            aria-disabled={shareState === 'download' || undefined}
            className="min-h-11 text-cream-muted hover:text-cream disabled:opacity-30 aria-disabled:cursor-default aria-disabled:text-cream text-sm transition-colors"
          >
            {shareState === 'sharing' ? 'Sharing…' : shareState === 'download' ? 'Download requested' : 'Share as image'}
          </button>
        </div>
        <p role="status" className={shareNote || card.error ? 'font-mono text-xs text-cream-muted mt-1 mb-2' : 'sr-only'}>
          {shareState === 'download' && <span className="sr-only">PNG download requested. </span>}
          {shareNote || card.error}
        </p>
        {card.error && <button onClick={card.refresh} className="min-h-11 px-2 text-sm text-cream-muted hover:text-cream">Refresh card</button>}
        <GeneratedArtworkNotice images={images} className="mt-2" />
      </div>

      <div className="flex-1 px-5 py-6 max-w-2xl mx-auto w-full space-y-6">
        <div>
          <input
            ref={titleRef}
            className="bg-transparent border-b border-ink-border text-cream font-display text-2xl w-full outline-hidden focus-visible:ring-2 focus-visible:ring-accent pb-1 placeholder-cream-muted/60"
            placeholder="Idea title…"
            value={draft.title}
            onChange={(e) => { touch('title'); setDraft((d) => ({ ...d, title: e.target.value })) }}
          />
        </div>

        {/* Status */}
        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Status</p>
          <div className="flex gap-2">
            {IDEA_STATUSES.map((s) => (
              <button
                key={s.value}
                onClick={() => { touch('status'); setDraft((d) => ({ ...d, status: s.value })) }}
                className={`flex items-center gap-2 px-4 py-2 rounded-xs text-sm font-mono border transition-colors ${
                  draft.status === s.value
                    ? 'border-cream-muted/50 text-cream bg-ink-card'
                    : 'border-ink-border text-cream-muted hover:border-cream-muted/30'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOTS[s.value]}`} />
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Description</p>
          <textarea
            className="w-full bg-ink-muted border border-ink-border rounded-xs px-3 py-2 text-sm text-cream outline-hidden focus:border-cream-muted/50 font-body placeholder-cream-muted/60 resize-none"
            rows={4}
            placeholder="Describe the concept, mood, imagery…"
            value={draft.description}
            onChange={(e) => { touch('description'); setDraft((d) => ({ ...d, description: e.target.value })) }}
          />
        </div>

        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Style Tags</p>
          <div className="flex flex-wrap gap-2">
            {STYLE_TAGS.map((tag) => (
              <TagPill key={tag} tag={tag} active={draft.tags.includes(tag)} onClick={() => toggleTag(tag)} />
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Body Placement</p>
          <div className="flex flex-wrap gap-2">
            {PLACEMENTS.map((p) => (
              <TagPill
                key={p}
                tag={p}
                active={draft.placement === p}
                onClick={() => { touch('placement'); setDraft((d) => ({ ...d, placement: d.placement === p ? '' : p })) }}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-mono text-cream-muted tracking-widest uppercase">Reference Images</p>
            {geminiKey && analyzableImage && (
              <button
                type="button"
                onClick={analyzeImage}
                disabled={analyzing}
                className="font-mono text-xs text-accent hover:text-accent-hover disabled:opacity-50"
              >
                {analyzing ? 'Drafting…' : 'Fill idea from image'}
              </button>
            )}
          </div>
          {analyzeNote && <p className="font-body text-xs text-cream-muted/70 mb-2">{analyzeNote}</p>}
          {draft.images?.length > 0 && (
            <div className="grid grid-cols-2 gap-2 mb-3">
              {images.map((image, index) => (
                <div key={`${itemIdentity(image)}:${index}`} id={`${composerId}-reference-${index}`} tabIndex={-1}
                  className="bg-ink-muted rounded-xs overflow-hidden border border-ink-border outline-hidden focus-visible:ring-2 focus-visible:ring-cream-muted">
                  <div className="relative aspect-square group">
                    <span className="pointer-events-none absolute left-1 top-1 z-10 max-w-[calc(100%_-_3.25rem)] bg-ink-black/90 px-2 py-1 text-xs text-cream">
                      {!card.prepared ? 'Checking card…' : (() => {
                        const at = card.prepared.photos.findIndex((photo) => photo.sourceIndex === index)
                        const markCount = image.markup?.length || 0
                        const markSuffix = markCount ? ` · ${markCount} mark${markCount === 1 ? '' : 's'}` : ''
                        if (at !== -1) return `Card ${at + 1}${markSuffix}`
                        if (card.prepared.skippedWebIndices.includes(index)) return `Web link · not on card${markSuffix}`
                        if (card.prepared.unavailableIndices.includes(index)) return `Unavailable · not on card${markSuffix}`
                        return `Extra reference${markSuffix}`
                      })()}
                    </span>
                    <RefImage
                      src={image}
                      className="w-full h-full object-cover"
                      onError={(e) => { e.currentTarget.style.display = 'none' }}
                      loading={<div className="w-full h-full bg-ink-muted" aria-busy="true" />}
                      fallback={<OfflinePhoto className="w-full h-full" />}
                    />
                    {/* 44pt hit area, 24px chip. The padding puts the chip exactly
                        where it sat when the button itself was 24px. */}
                    <button
                      onClick={() => removeImage(index)}
                      aria-label="Remove photo"
                      className="absolute top-0 right-0 w-11 h-11 flex items-start justify-end p-1 can-hover:opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <span className="w-6 h-6 bg-ink-dark/80 text-accent rounded-full text-xs flex items-center justify-center">×</span>
                    </button>
                    <button
                      onClick={() => makeStl(image, index)}
                      aria-label={`3D print reference ${index + 1}`}
                      className="absolute bottom-0 left-0 h-11 min-w-11 flex items-end p-1 can-hover:opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <span className="bg-ink-dark/80 text-cream rounded-xs px-2 py-1 font-mono text-[0.625rem] uppercase tracking-widest">3D print</span>
                    </button>
                    <button
                      onClick={() => viewOnArm(image, index)}
                      aria-label={`View reference ${index + 1} on the arm in 3D`}
                      className="absolute bottom-0 right-0 h-11 min-w-11 flex items-end justify-end p-1 can-hover:opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <span className="bg-ink-dark/80 text-cream rounded-xs px-2 py-1 font-mono text-[0.625rem] uppercase tracking-widest">On arm</span>
                    </button>
                  </div>
                  <div className="border-t border-ink-border px-2">
                    <button
                      type="button"
                      onClick={() => setMarkupIndex(index)}
                      aria-label={`Mark up reference ${index + 1}`}
                      className="min-h-11 w-full border-b border-ink-border text-xs text-cream-muted hover:text-cream"
                    >
                      {image.markup?.length ? `Mark up (${image.markup.length})` : 'Mark up'}
                    </button>
                    <button onClick={() => moveImage(index, 0)} disabled={index === 0}
                      aria-label={`Make reference ${index + 1} the cover`}
                      className="min-h-11 w-full text-xs text-cream-muted hover:text-cream disabled:opacity-40">
                      {index === 0 ? 'Cover' : 'Make cover'}
                    </button>
                    <div className="flex border-t border-ink-border">
                      <button onClick={() => moveImage(index, index - 1)} disabled={index === 0}
                        aria-label={`Move reference ${index + 1} earlier`}
                        className="min-h-11 min-w-11 flex-1 text-sm text-cream-muted disabled:opacity-30">←</button>
                      <button onClick={() => moveImage(index, index + 1)} disabled={index === images.length - 1}
                        aria-label={`Move reference ${index + 1} later`}
                        className="min-h-11 min-w-11 flex-1 text-sm text-cream-muted disabled:opacity-30">→</button>
                    </div>
                  </div>
                  <textarea
                    className="w-full bg-ink-card px-2 py-2 text-xs text-cream outline-hidden focus-visible:ring-2 focus-visible:ring-accent font-body placeholder-cream-muted/60 resize-none border-t border-ink-border"
                    rows={2}
                    placeholder="What to borrow from this image…"
                    value={getImageNote(image)}
                    onChange={(e) => updateImageNote(index, e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={addFiles} />
          <div className="flex gap-2">
            <input
              className="flex-1 min-w-0 bg-ink-muted border border-ink-border rounded-xs px-3 py-2 text-sm text-cream outline-hidden focus:border-cream-muted/50 font-mono placeholder-cream-muted/60"
              placeholder="Paste image URL…"
              value={newImage}
              onChange={(e) => setNewImage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addImage()}
            />
            <button
              onClick={() => fileRef.current.click()}
              disabled={uploading}
              className="px-3 py-2 bg-ink-muted border border-ink-border rounded-xs text-sm text-cream hover:border-cream-muted/50 transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {uploading ? '…' : '+ Photo'}
            </button>
            <button onClick={addImage} className="px-4 py-2 bg-ink-muted border border-ink-border rounded-xs text-sm text-cream hover:border-cream-muted/50 transition-colors">
              Add
            </button>
          </div>
          {hasLibraryPhotos && (
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              className="mt-2 min-h-11 w-full rounded-xs border border-ink-border bg-ink-muted px-3 py-2 font-mono text-sm text-cream hover:border-cream-muted/50 transition-colors focus-visible:outline-2 focus-visible:outline-cream"
            >
              Choose from Wall &amp; Favourites
            </button>
          )}
        </div>

        <MatchIdeaPhotos {...photos} className="" />

        {/* Ranked matches */}
        {matches.length > 0 && (
          <div>
            <p className="text-xs font-mono text-accent tracking-widest uppercase mb-2">Artist match view</p>
            <p className="text-cream-muted/90 text-[0.6875rem] font-mono mb-3">
              {hasVisualRanking
                ? (draft.tags?.length > 0
                  ? 'Ranked by shared styles and look, then your artist rank.'
                  : 'Ranked by look, then your artist rank.')
                : 'Ranked by shared styles, then your artist rank.'}
            </p>
            <ol aria-label="Matching artists" className="space-y-2">
              {displayedMatches.map(({ artist, overlapTags, visualZ = 0, closestImage }) => {
                const linked = Boolean(draft.linkedArtists?.includes(artist.id))
                const closeInLook = visualZ >= CLOSE_IN_LOOK_Z
                const thumb = (visualZ > 0 && closestImage) || artist.images?.[0]
                const rationale = buildMatchRationale(draft, { artist, overlapTags })
                const conventions = mergedConventions.filter((c) => c.attendingArtistIds.includes(artist.id))
                return (
                  <li key={artist.id}>
                    <button
                      type="button"
                      aria-pressed={linked}
                      onClick={() => toggleArtist(artist.id)}
                      className={`w-full text-left p-3 rounded-xs text-sm transition-colors border ${
                        linked
                          ? 'border-accent/50 bg-accent/5 text-cream'
                          : 'border-ink-border text-cream-muted hover:border-cream-muted/50'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {thumb && (
                          <span className="w-12 h-14 rounded-xs overflow-hidden shrink-0">
                            <ArtistImage src={thumb} label={artist.name || `@${artist.handle}`} className="w-full h-full object-cover" monogramClassName="text-xl" />
                          </span>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-display text-lg leading-tight truncate">{artist.name || `@${artist.handle}`}</p>
                            {overlapTags.length > 0 && (
                              <span className="font-mono text-[0.6875rem] text-accent shrink-0">{overlapTags.length} match</span>
                            )}
                          </div>
                          {(linked || artist.rank != null || closeInLook) && (
                            <p className="flex flex-wrap items-center gap-x-2 font-mono text-[0.6875rem] text-cream-muted mt-1">
                              {linked && <span className="text-accent uppercase">Linked</span>}
                              {artist.rank != null && <span className="text-cream-muted/70">#{artist.rank}</span>}
                              {closeInLook && <span>Close in look</span>}
                            </p>
                          )}
                          {rationale && (
                            <p className="font-body text-[0.8125rem] text-cream-muted/80 leading-snug mt-1">{rationale}</p>
                          )}
                          {conventions.length > 0 && (
                            <p className="font-mono text-[0.625rem] text-accent/70 tracking-widest mt-1 truncate">
                              ◎ {conventions.map((c) => c.name).join(' · ')}
                            </p>
                          )}
                          {overlapTags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {overlapTags.map((tag) => <TagPill key={tag} tag={tag} active small />)}
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        )}

        <div>
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Linked Artists</p>
          {!draft.linkedArtists?.length && matches.length === 0 && (!photos.missing || photos.unreadable === photos.missing) && !photos.progress && (
            <p className="text-cream-muted/60 text-xs font-mono mb-2">Add style tags above to get artist suggestions.</p>
          )}
          <div className="space-y-1">
            {artists.filter((a) => draft.linkedArtists?.includes(a.id)).map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={true}
                onClick={() => toggleArtist(a.id)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xs text-sm font-body transition-colors border border-accent/40 bg-accent/5 text-cream"
              >
                {a.images?.[0] && <span className="w-6 h-6 rounded-xs overflow-hidden shrink-0"><ArtistImage src={a.images[0]} label={a.name || `@${a.handle}`} className="w-full h-full object-cover" monogramClassName="text-xs" /></span>}
                <span className="min-w-0 truncate">{a.name || `@${a.handle}`}</span>
              </button>
            ))}
            {artists.filter((a) => !draft.linkedArtists?.includes(a.id) && !displayedMatchIds.has(a.id)).map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={false}
                onClick={() => toggleArtist(a.id)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xs text-sm font-body transition-colors border border-ink-border text-cream-muted hover:border-cream-muted/50"
              >
                {a.images?.[0] && <span className="w-6 h-6 rounded-xs overflow-hidden shrink-0"><ArtistImage src={a.images[0]} label={a.name || `@${a.handle}`} className="w-full h-full object-cover" monogramClassName="text-xs" /></span>}
                <span className="min-w-0 truncate">{a.name || `@${a.handle}`}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
    <ReliefStlDrawer
      source={stlSource}
      apiKey={geminiKey}
      onSave={addArmPicture}
      saveLabel="Add to references"
      onClose={() => setStlSource(null)}
    />
    <ArmPlacementDrawer
      source={armSource} onSave={addArmPicture} onClose={() => setArmSource(null)}
      saveLabel="Add to references"
      hint="Best with a flat design: a photo of a tattoo already on skin goes on whole, background and all."
    />
    {previewOpen && <BriefCardPreview {...card} images={images} onClose={() => setPreviewOpen(false)}
      onRefresh={card.refresh} onCrop={updateCrop} onToggleMarkup={updateMarkupOnCard} onShare={shareBriefImage} shareState={shareState} shareNote={shareNote} />}
    {markupIndex !== null && images[markupIndex] && (
      <PhotoMarkupModal
        key={`${composerId}-markup-${markupIndex}`}
        image={images[markupIndex]}
        index={markupIndex}
        onApply={(marks, includeInBrief) => {
          updateMarkup(markupIndex, marks, includeInBrief)
          setMarkupIndex(null)
        }}
        onClose={() => setMarkupIndex(null)}
      />
    )}
    {libraryOpen && (
      <LibraryPhotoPicker
        artists={artists}
        saved={saved}
        favourites={favourites}
        existingImages={images}
        linkedArtists={draft.linkedArtists || []}
        onAdd={addLibraryPhotos}
        onClose={() => setLibraryOpen(false)}
      />
    )}
    </>
  )
}

const BLANK_IDEA = { title: '', description: '', tags: [], placement: '', images: [], linkedArtists: [], status: 'idea' }

export default function Brief({ ideas, setIdeas, artists, saved = [], favourites = [], mergedConventions = [], boards = [], setBoards = () => {}, ownerScope = backend.ownerScope }) {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const userId = useAuth()?.user?.id
  const [modal, setModal] = useState(null)
  const [statusFilter, setStatusFilter] = useState(null)
  // Make idea from a board: the board waits here while the idea editor is open,
  // then reopens (reopenBoardId) whether the idea was saved or cancelled.
  const [pendingBoardId, setPendingBoardId] = useState(null)
  const [reopenBoardId, setReopenBoardId] = useState(null)
  const wallItems = useMemo(() => buildWallItems(artists, { saved }), [artists, saved])
  // Deep links (?tab=boards) land on the Boards tab; afterwards plain state.
  const [tab, setTab] = useState(() => (searchParams.get('tab') === 'boards' ? 'boards' : 'ideas'))

  const requestedId = searchParams.get('idea')
  // ?new=1 opens a blank idea: Home's "New idea" links land here (#220).
  const wantsNew = searchParams.get('new') === '1'
  const handoffId = location.state?.conceptIdeaRequest
  useEffect(() => {
    if (modal || (!handoffId && !requestedId && !wantsNew)) return undefined
    let active = true
    // Consume after the committed render, not in a state initializer: a
    // StrictMode probe or discarded render must not spend a one-shot request.
    queueMicrotask(() => {
      if (!active) return
      let idea
      if (handoffId) idea = takeConceptIdeaHandoff(handoffId, { userId, ownerScope })
      else if (requestedId) idea = ideas.find(row => row.id === requestedId)
      else idea = BLANK_IDEA
      if (!handoffId && !idea) return // A saved target may still be hydrating.
      if (idea) {
        setModal({ idea, isNew: Boolean(handoffId) || idea === BLANK_IDEA })
        setTab('ideas')
      }
      const params = new URLSearchParams(location.search)
      params.delete('idea')
      params.delete('new')
      const { conceptIdeaRequest: _request, ...rest } = location.state || {}
      void navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash },
        { replace: true, state: Object.keys(rest).length ? rest : null })
    })
    return () => { active = false }
  }, [handoffId, requestedId, wantsNew, ideas, modal, userId, ownerScope, navigate, location])

  const ideasRef = useRef(ideas)
  useEffect(() => { ideasRef.current = ideas })

  // Where a photo restored after saving lands: the saved idea, since the
  // composer that removed it is gone by then (#57). Reports false when that idea
  // has since been deleted, so the toast does not claim a restore that did not
  // happen — read through a ref because the offer outlives this render.
  function restoreIdeaImages(id, updater) {
    if (!ideasRef.current.some((i) => i.id === id)) return false
    setIdeas((prev) => prev.map((i) => (
      i.id === id ? { ...i, images: updater(normalizeReferenceImages(i.images)) } : i
    )))
    return true
  }

  // (id, patch | updater) rather than a whole record (#63) — same shape as
  // Gallery.saveArtist (#79). A patch applies only the fields the composer
  // actually touched, resolved against whatever is latest here at commit
  // time, so a change that landed while the composer was open survives.
  // Creating a new idea has nothing to race against, so the whole record is
  // sent as a plain object rather than an updater.
  function saveIdea(id, patchOrUpdater) {
    setIdeas((prev) => {
      const exists = prev.some((i) => i.id === id)
      if (!exists) {
        // A patch/updater has nothing to apply to — the idea it targeted is
        // gone (e.g. deleted by a sync landing while the composer was open).
        // Resurrecting it from just the touched-field patch would append a
        // corrupted record missing every field the session never touched,
        // id included. Only a plain object — a genuinely new idea — inserts.
        if (typeof patchOrUpdater === 'function') return prev
        return [...prev, patchOrUpdater]
      }
      return prev.map((i) => (
        i.id === id
          ? (typeof patchOrUpdater === 'function' ? patchOrUpdater(i) : { ...i, ...patchOrUpdater })
          : i
      ))
    })
    setModal(null)
  }

  function startBoardIdea(board, items) {
    const draft = buildPhotosIdeaDraft(items, { id: randomId() })
    if (!draft) return
    setPendingBoardId(board.id)
    setModal({ idea: draft, isNew: true })
  }

  function finishBoardIdea() {
    setReopenBoardId(pendingBoardId)
    setPendingBoardId(null)
  }

  function saveBoardIdea(id, record) {
    saveIdea(id, record)
    setBoards((prev) => prev.map((b) => (b.id === pendingBoardId ? addIdeaToBoard(b, id) : b)))
    finishBoardIdea()
  }

  function closeIdeaModal() {
    setModal(null)
    if (pendingBoardId) finishBoardIdea()
  }

  const clearReopen = useCallback(() => setReopenBoardId(null), [])

  function deleteIdea(id) {
    setIdeas((prev) => prev.filter((i) => i.id !== id))
  }

  const filtered = statusFilter
    ? ideas.filter((i) => (i.status || 'idea') === statusFilter)
    : ideas

  const counts = IDEA_STATUSES.reduce((acc, s) => {
    acc[s.value] = ideas.filter((i) => (i.status || 'idea') === s.value).length
    return acc
  }, {})

  return (
    <div className="min-h-screen bg-ink-black max-w-5xl mx-auto px-4 md:px-8 pt-safe-top pb-24">
      <div className="pt-12 pb-4 flex items-end justify-between">
        <div>
          <Logo size={24} className="mb-2" />
          <p className="font-mono text-xs text-accent tracking-[0.4em] uppercase mb-1">My Brief</p>
          <h1 className="font-display text-3xl text-cream">Ideas</h1>
          <GeneratedArtworkNotice images={[
            ...ideas.flatMap((idea) => idea.images || []),
            ...boards.map((board) => getBoardCover(board, ideas)),
          ]} className="mt-2" />
        </div>
        {tab === 'ideas' && (
          <button
            onClick={() => setModal({ idea: BLANK_IDEA, isNew: true })}
            className="w-11 h-11 rounded-full border border-ink-border text-cream-muted hover:text-cream hover:border-cream-muted/50 transition-colors flex items-center justify-center text-xl"
            title="New idea"
            aria-label="New idea"
          >
            +
          </button>
        )}
      </div>

      {/* Ideas | Boards tabs */}
      <div className="inline-flex border border-ink-border rounded-xs overflow-hidden mb-6">
        {[
          { value: 'ideas', label: `Ideas (${ideas.length})` },
          { value: 'boards', label: `Boards (${boards.length})` },
        ].map(({ value, label }) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={`px-4 min-h-11 text-xs font-mono tracking-widest uppercase transition-colors ${
              tab === value
                ? 'bg-ink-muted text-cream shadow-[inset_0_-1.5px_0_theme(colors.accent.DEFAULT)]'
                : 'text-cream-muted hover:text-cream/70'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'boards' ? (
        <BoardsSection
          boards={boards}
          setBoards={setBoards}
          ideas={ideas}
          artists={artists}
          favourites={favourites}
          saved={saved}
          wallItems={wallItems}
          onMakeIdea={startBoardIdea}
          reopenBoardId={reopenBoardId}
          onReopened={clearReopen}
        />
      ) : (
      <>
      {/* Status filter tabs */}
      {ideas.length > 0 && (
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => setStatusFilter(null)}
            className={`px-3 min-h-11 rounded-xs text-xs font-mono border transition-colors ${
              !statusFilter ? 'border-cream-muted/50 text-cream' : 'border-ink-border text-cream-muted hover:border-cream-muted/30'
            }`}
          >
            All ({ideas.length})
          </button>
          {IDEA_STATUSES.map((s) => counts[s.value] > 0 && (
            <button
              key={s.value}
              onClick={() => setStatusFilter(statusFilter === s.value ? null : s.value)}
              className={`flex items-center gap-1.5 px-3 min-h-11 rounded-xs text-xs font-mono border transition-colors ${
                statusFilter === s.value ? 'border-cream-muted/50 text-cream' : 'border-ink-border text-cream-muted hover:border-cream-muted/30'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOTS[s.value]}`} />
              {s.label} ({counts[s.value]})
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 && ideas.length === 0 ? (
        <div className="max-w-xl">
          <EmptyState
            definition="An idea is a tattoo you want: a title, where on the body it goes, the styles it suits and any reference photos. Sable then suggests which of your artists fit it."
            onClick={() => setModal({ idea: BLANK_IDEA, isNew: true })}
            cta="Write your first idea"
          />
          <ExampleFigure className="mt-8">
            <ExampleIdea />
          </ExampleFigure>
          <p className="font-mono text-[0.6875rem] text-cream-muted tracking-[0.3em] uppercase mt-8 mb-2">Boards</p>
          <p className="font-body text-sm text-cream-muted leading-relaxed max-w-prose">
            A board groups ideas that belong together, such as the pieces of one sleeve, so you can share them with an artist as a single brief.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-cream-muted/90 text-center text-xs font-mono tracking-widest py-16">No ideas with this status.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} onOpen={(idea) => setModal({ idea, isNew: false })} />
          ))}
        </div>
      )}
      </>
      )}

      {modal && (
        <IdeaModal
          key={modal.idea.id || 'new'}
          idea={modal.idea}
          isNew={modal.isNew}
          onClose={closeIdeaModal}
          onSave={pendingBoardId ? saveBoardIdea : saveIdea}
          onRestoreImages={restoreIdeaImages}
          onDelete={deleteIdea}
          artists={artists}
          saved={saved}
          favourites={favourites}
          mergedConventions={mergedConventions}
        />
      )}
    </div>
  )
}
