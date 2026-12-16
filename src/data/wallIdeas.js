import { STYLE_TAGS } from './artists'
import { getBoardPhotos } from './boards'
import { favouriteRef } from './favourites'
import { refIdentity } from './imageRef'
import { normalizeReferenceImages } from './referenceImages'
import { buildWallItems } from './wall'

/**
 * Extracts a durable image reference (`{ key }` or `{ url }`) for an Idea
 * from a Wall item's image ref, reusing existing storage without copying bytes.
 * Returns null for transient refs (e.g. inline data:, unmapped blob:, storage URLs).
 */
export function wallIdeaImageRef(image) {
  const stored = favouriteRef(image)
  if (!stored) return null
  return typeof stored === 'string' ? { url: stored } : { key: stored.key }
}

/** Whether a Wall item can be persisted as a reference image in an Idea. */
export function canUseInIdea(item) {
  return Boolean(wallIdeaImageRef(item?.image))
}

/** Default provenance note for a Wall/Library photo added to an Idea. */
export function wallIdeaDefaultNote(item) {
  if (!item) return ''
  if (item.savedId) return String(item.note || '').trim()
  if (item.handle) return `From @${item.handle}`
  if (item.artistName) return `From ${item.artistName}`
  return ''
}

function resolvedNoteText(item, note) {
  return note === undefined ? wallIdeaDefaultNote(item) : String(note).trim()
}

/**
 * Builds a new unsaved Idea draft prefilled from a Wall photo, carrying over
 * valid style tags, optional linked artist, and the reused image ref + note.
 */
export function buildWallIdeaDraft(item, { id, note, linkArtist = true } = {}) {
  const ref = wallIdeaImageRef(item?.image)
  if (!ref) return null
  const tags = Array.isArray(item?.styles)
    ? [...new Set(item.styles.filter((tag) => STYLE_TAGS.includes(tag)))]
    : []
  const linkedArtists = linkArtist && item?.artistId ? [item.artistId] : []
  return {
    ...(id ? { id } : {}),
    title: '',
    description: '',
    status: 'idea',
    placement: '',
    tags,
    linkedArtists,
    images: [{ ...ref, note: resolvedNoteText(item, note) }],
  }
}

function canonicalIdentity(img) {
  return refIdentity(wallIdeaImageRef(img) || img)
}

/**
 * Returns true if `idea` already holds a reference with the same canonical
 * image identity as `itemOrImage`.
 */
export function ideaContainsWallPhoto(idea, itemOrImage) {
  const targetId = canonicalIdentity(itemOrImage?.image ?? itemOrImage)
  if (!targetId) return false
  return normalizeReferenceImages(idea?.images).some((img) => canonicalIdentity(img) === targetId)
}

/**
 * Appends a Wall photo reference (without duplicating an existing matching
 * image, and optionally linking its artist without duplicating existing links)
 * onto an existing Idea in `ideas`.
 */
export function appendWallPhotoToIdea(ideas = [], ideaId, item, { note, linkArtist = false } = {}) {
  const ref = wallIdeaImageRef(item?.image)
  if (!ref || !ideas.some((idea) => idea.id === ideaId)) return ideas
  const entry = { ...ref, note: resolvedNoteText(item, note) }
  return ideas.map((idea) => {
    if (idea.id !== ideaId) return idea
    const alreadyPresent = ideaContainsWallPhoto(idea, ref)
    const currentArtists = idea.linkedArtists || []
    const shouldLink = Boolean(linkArtist && item?.artistId && !currentArtists.includes(item.artistId))
    if (alreadyPresent) {
      return shouldLink ? { ...idea, linkedArtists: [...currentArtists, item.artistId] } : idea
    }
    return {
      ...idea,
      images: [...normalizeReferenceImages(idea.images), entry],
      ...(shouldLink ? { linkedArtists: [...currentArtists, item.artistId] } : {}),
    }
  })
}

/**
 * Collects deduplicated, persistable photos from the user's ranked artists and
 * saved Wall photos, annotated with Favourite status and Idea membership.
 */
export function buildLibraryPhotoItems({ artists = [], saved = [], favourites = [], existingImages = [] } = {}) {
  const favIds = new Set(
    (favourites || [])
      .map((record) => canonicalIdentity(record?.image))
      .filter(Boolean)
  )
  const existingIds = new Set(
    normalizeReferenceImages(existingImages)
      .map((img) => canonicalIdentity(img))
      .filter(Boolean)
  )
  const rankedArtists = [...artists].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))
  const candidates = [
    ...buildWallItems(rankedArtists, { saved: [] }),
    ...buildWallItems([], { saved }),
  ]

  const seen = new Set()
  const out = []
  let savedNumber = 0
  for (const entry of candidates) {
    const ref = wallIdeaImageRef(entry.image)
    const id = ref ? refIdentity(ref) : null
    if (!ref || !id || seen.has(id)) continue
    seen.add(id)
    const photoNumber = entry.savedId ? ++savedNumber : entry.imageIndex + 1
    out.push({
      id,
      ref,
      image: entry.image,
      artistId: entry.artistId,
      artistName: entry.artistName,
      handle: entry.handle,
      styles: entry.styles || [],
      savedId: entry.savedId || null,
      note: entry.note || '',
      defaultNote: wallIdeaDefaultNote(entry),
      photoNumber,
      isFavourite: favIds.has(id),
      alreadyInIdea: existingIds.has(id),
    })
  }
  return out
}

/** Filters library photo items by Favourites/All tab and search query. */
export function filterLibraryPhotoItems(items = [], { tab = 'all', query = '' } = {}) {
  const pool = tab === 'favourites' ? items.filter((item) => item.isFavourite) : items
  const needle = query.trim().toLowerCase()
  if (!needle) return pool
  const handleNeedle = needle.startsWith('@') ? needle.slice(1) : needle
  return pool.filter((item) => {
    const hay = [
      item.artistName || '',
      item.handle || '',
      ...(item.styles || []),
      item.note || '',
    ].join(' ').toLowerCase()
    return hay.includes(needle) || (handleNeedle && (item.handle || '').toLowerCase().includes(handleNeedle))
  })
}

/**
 * Builds one new unsaved Idea draft from several Wall-shaped photos: tags are
 * the union of valid styles, linked artists the union of artist ids, and
 * images are deduplicated by identity. Null when no photo can be stored.
 */
export function buildPhotosIdeaDraft(items = [], { id } = {}) {
  const tags = []
  const linkedArtists = []
  const images = []
  const seen = new Set()
  for (const item of items || []) {
    const ref = wallIdeaImageRef(item?.image)
    if (!ref) continue
    const identity = refIdentity(ref)
    if (seen.has(identity)) continue
    seen.add(identity)
    images.push({ ...ref, note: wallIdeaDefaultNote(item) })
    for (const tag of item.styles || []) {
      if (STYLE_TAGS.includes(tag) && !tags.includes(tag)) tags.push(tag)
    }
    if (item.artistId && !linkedArtists.includes(item.artistId)) linkedArtists.push(item.artistId)
  }
  if (!images.length) return null
  return {
    ...(id ? { id } : {}),
    title: '',
    description: '',
    status: 'idea',
    placement: '',
    tags,
    linkedArtists,
    images,
  }
}

/**
 * Maps each photo on a Board to the Wall item with the same identity, or to a
 * bare `{ image, styles: [], artistId: null }` when it has left the Wall.
 */
export function boardPhotoItems(board, wallItems = []) {
  const byIdentity = new Map()
  for (const item of wallItems || []) {
    const identity = canonicalIdentity(item?.image)
    if (identity && !byIdentity.has(identity)) byIdentity.set(identity, item)
  }
  return getBoardPhotos(board).map((photo) => {
    const match = byIdentity.get(canonicalIdentity(photo.image))
    return match || { image: photo.image, styles: [], artistId: null }
  })
}
