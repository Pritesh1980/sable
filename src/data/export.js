import { getImageNote, getImageUrl } from './planning'
import { migrateEditionMap } from './conventions'
import { stripEditGen } from '../backend/sync'
import { keyForUrl } from './blobUrls'
import { refIdentity, refKey } from './imageRef'
import { resolveImageBlob } from './imageResolver'
import { blobToDataUrl, needsStaging, stageImage } from './imageStaging'
import { normalizeReferenceImages } from './referenceImages'
import { getBoardPhotos } from './boards'

// v1 backups hold image refs and whatever display urls were in memory — for a
// Supabase account those are signed urls that expire within the hour. v2
// (#114) embeds the bytes of every blob-backed photo as a data url, so a backup
// restores on any account or device. The importer accepts both.
export const BACKUP_VERSION = 2
const REFS_ONLY_VERSION = 1

// editGen is internal sync bookkeeping (#84) that must never leak into a
// user-facing artifact — a backup export reads straight from in-memory
// state, which still carries it until confirmRowGenerations clears it.
function stripRows(rows) {
  return rows.map(stripEditGen)
}

function compactList(items) {
  return items.filter(Boolean).join('\n')
}

function formatArtist(artist) {
  if (!artist) return ''
  const label = artist.name ? `${artist.name} (@${artist.handle})` : `@${artist.handle}`
  const tags = artist.tags?.length ? ` - ${artist.tags.join(', ')}` : ''
  const notes = artist.notes ? `\n  Notes: ${artist.notes}` : ''
  return `- ${label}${tags}${notes}`
}

function formatImageList(images = []) {
  if (!images.length) return 'None added'
  return images.map((image, index) => {
    const url = getImageUrl(image)
    const note = getImageNote(image)
    const label = (refKey(image) || url.startsWith('data:')) ? '[uploaded photo]' : url
    return `${index + 1}. ${label}${note ? `\n   Note: ${note}` : ''}`
  }).join('\n')
}

// The structure of a backup, with images left as the refs/urls in memory (a v1
// document). createBackupWithImages turns it into a self-contained v2 one.
export function createBackup({ artists = [], ideas = [], boards = [], concepts = [], saved = [], favourites = [], conventionOverrides = {} }, exportedAt = new Date().toISOString()) {
  return {
    version: REFS_ONLY_VERSION,
    exportedAt,
    data: {
      artists: stripRows(artists),
      ideas: stripRows(ideas),
      boards: stripRows(boards),
      concepts: stripRows(concepts),
      saved: stripRows(saved),
      favourites: stripRows(favourites),
      conventionOverrides,
    },
  }
}

// Initiation is observable; completion of a browser download is not. Delay URL
// cleanup so Safari has time to consume the object URL after the synthetic click.
export function requestBackupDownload(backup) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = `tattoo-backup-${backup.exportedAt.slice(0, 10)}.json`
    document.body.append(link)
    link.click()
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  } finally {
    link.remove()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

const urlOf = (image) => (typeof image === 'string' ? image : image?.url)

// A photo whose bytes live in blob storage or this browser (a key, a registered
// display url, a local blob:) and so cannot be restored from the ref alone.
// Static paths, external urls and inline data urls are already portable.
function isEmbeddable(image) {
  if (refKey(image)) return true
  const url = urlOf(image)
  if (typeof url !== 'string' || !url || url.startsWith('data:')) return false
  return url.startsWith('blob:') || Boolean(keyForUrl(url))
}

// Every image slot in the backup: artist and idea photos, concept images and
// their variants' images. `map(image, { scope, id })` is awaited one slot at a
// time, so a large collection never holds more than one photo's bytes in flight.
// A slot mapped to null is removed from its list (or blanked, for a concept).
async function mapBackupImages(data, map) {
  const withImages = async (rows, scope) => {
    const out = []
    for (const row of rows || []) {
      if (!Array.isArray(row?.images)) { out.push(row); continue }
      const images = []
      for (const image of row.images) {
        const next = await map(image, { scope, id: row.id })
        if (next !== null) images.push(next)
      }
      out.push({ ...row, images })
    }
    return out
  }
  // A saved photo (#220 K) holds its one image in `image`, not `images`.
  const saved = []
  for (const row of data.saved || []) {
    const next = row?.image == null ? row : await map(row.image, { scope: 'saved', id: row.id })
    if (next !== null) saved.push(row?.image == null ? row : { ...row, image: next })
  }
  const concepts = []
  for (const concept of data.concepts || []) {
    const ctx = { scope: 'concepts', id: concept.id }
    const next = { ...concept }
    if (typeof concept.imageUrl === 'string') next.imageUrl = (await map(concept.imageUrl, ctx)) ?? ''
    if (Array.isArray(concept.variants)) {
      next.variants = []
      for (const variant of concept.variants) {
        next.variants.push(
          typeof variant?.imageUrl === 'string'
            ? { ...variant, imageUrl: (await map(variant.imageUrl, ctx)) ?? '' }
            : variant,
        )
      }
    }
    concepts.push(next)
  }
  const artists = await withImages(data.artists, 'artists')
  const ideas = await withImages(data.ideas, 'ideas')
  // A board's photos hold the same refs as favourites. Rows with no photos are
  // left exactly as they were.
  const boards = []
  for (const board of data.boards || []) {
    if (!Array.isArray(board?.photos)) { boards.push(board); continue }
    const photos = []
    for (const photo of board.photos) {
      const next = photo?.image == null ? photo : await map(photo.image, { scope: 'boards', id: board.id })
      if (next !== null) photos.push(photo?.image == null ? photo : { ...photo, image: next })
    }
    boards.push({ ...board, photos })
  }
  // Favourites go last: on restore they reuse the key the artist or saved copy
  // of the same photo was staged under.
  const favourites = []
  for (const row of data.favourites || []) {
    const next = row?.image == null ? row : await map(row.image, { scope: 'favourites', id: row.id })
    if (next !== null) favourites.push(row?.image == null ? row : { ...row, image: next })
  }
  return { ...data, artists, ideas, boards, concepts, saved, favourites }
}

// The self-contained export (v2): embeds each blob-backed photo as a data url.
// A photo whose bytes cannot be read right now (offline, a missing blob) is
// left as the ref it was and counted in `skipped`, so the caller can say so.
export async function createBackupWithImages(state, { exportedAt, onProgress } = {}) {
  const base = createBackup(state, exportedAt)
  let total = 0
  await mapBackupImages(base.data, async (image) => {
    if (isEmbeddable(image)) total += 1
    return image
  })

  const cache = new Map() // identity -> data url | null, so one photo is read once
  let done = 0
  let skipped = 0
  const embed = async (image) => {
    if (!isEmbeddable(image)) return image
    const id = refIdentity(image)
    if (!cache.has(id)) {
      const blob = await resolveImageBlob(image)
      cache.set(id, blob ? await blobToDataUrl(blob) : null)
    }
    done += 1
    onProgress?.(done, total)
    const dataUrl = cache.get(id)
    if (!dataUrl) {
      skipped += 1
      return image
    }
    if (typeof image === 'string') return dataUrl
    // The old account's key is meaningless elsewhere; the bytes are the photo.
    const out = { ...image, url: dataUrl }
    delete out.key
    return out
  }
  const data = await mapBackupImages(base.data, embed)
  return { backup: { ...base, version: BACKUP_VERSION, data }, skipped }
}

// Idea and concept state hold stored refs, so a photo with a key goes back as
// that key: { key, note } for an idea, the bare string for a concept. Artists
// take the image as it is (their edits are normalised into refs on the way in).
function storedRef(image, scope, key) {
  if (!key) return image
  if (scope === 'ideas') return normalizeReferenceImages([{ ...(typeof image === 'object' ? image : {}), key }])[0]
  if (scope === 'concepts') return key
  if (scope === 'saved' || scope === 'favourites' || scope === 'boards') return { key }
  return image
}

// Sends the photos a backup carries as data urls through the normal staging and
// upload path, so they gain keys of the importing account. Signed out there is
// nowhere to upload to and the data is returned as it came. A photo that cannot
// be staged is dropped — its base64 must not reach persisted state — and counted.
export async function restoreBackupImages(data, { userId } = {}) {
  if (!userId) return { data, failed: 0 }
  let failed = 0
  // Photos of artists and saved photos share a key for identical bytes, and a
  // favourite reuses it, so a heart still matches its photo. Ideas and concepts
  // keep their own scope (concept keys must live under /concepts/).
  const photoScopes = new Set(['artists', 'saved', 'favourites', 'boards'])
  const stagedByUrl = new Map()
  const stageOnce = (url, ctx) => {
    if (!photoScopes.has(ctx.scope)) return stageImage(url, ctx)
    if (!stagedByUrl.has(url)) stagedByUrl.set(url, stageImage(url, ctx))
    return stagedByUrl.get(url)
  }
  const conceptPrefix = `user/${userId}/concepts/`
  const out = await mapBackupImages(data, async (image, { scope, id }) => {
    // A concept's image must live under /concepts/ (stageConceptIdeaImage and
    // Refine check it), so a photo another slot already staged is not reused
    // for it: it is staged again under its own scope, unregistered so the
    // other slots' reuse of the bytes is unaffected.
    const known = keyForUrl(urlOf(image))
    const own = scope !== 'concepts' || !known || known.startsWith(conceptPrefix)
    if (own && !needsStaging(image, { userId })) return storedRef(image, scope, keyForUrl(urlOf(image)))
    const ctx = { userId, scope, id }
    if (!own) ctx.registerIdentity = false
    const staged = await stageOnce(urlOf(image), ctx)
    if (staged.failed) {
      failed += 1
      return null
    }
    if (staged.key && scope !== 'artists') return storedRef(image, scope, staged.key)
    return typeof image === 'string' ? staged.url : { ...image, url: staged.url }
  })
  return { data: out, failed }
}

// What an import would replace, as the question to ask before doing it (#158).
// Null when the current library holds nothing, so there is nothing to lose. A
// collection either side holds is listed on both, so a loss reads "0 concepts"
// rather than going unmentioned.
const LIBRARY_PARTS = [
  { count: (lib) => lib.artists?.length || 0, label: (n) => `${n} artist${n === 1 ? '' : 's'}` },
  { count: (lib) => lib.ideas?.length || 0, label: (n) => `${n} idea${n === 1 ? '' : 's'}` },
  { count: (lib) => lib.boards?.length || 0, label: (n) => `${n} board${n === 1 ? '' : 's'}` },
  { count: (lib) => lib.concepts?.length || 0, label: (n) => `${n} concept${n === 1 ? '' : 's'}` },
  { count: (lib) => lib.saved?.length || 0, label: (n) => `${n} saved photo${n === 1 ? '' : 's'}` },
  { count: (lib) => lib.favourites?.length || 0, label: (n) => `${n} favourite${n === 1 ? '' : 's'}` },
  {
    count: (lib) => Object.keys(lib.conventionOverrides || {}).length,
    label: (n) => `attendance at ${n} convention${n === 1 ? '' : 's'}`,
  },
]

function backupDate(exportedAt) {
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) return ''
  return new Date(exportedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function replaceLibraryQuestion(current, incoming, exportedAt) {
  const parts = LIBRARY_PARTS.filter((part) => part.count(current) > 0 || part.count(incoming) > 0)
  if (!parts.some((part) => part.count(current) > 0)) return null
  const summary = (lib) => parts.map((part) => part.label(part.count(lib))).join(', ')
  const date = backupDate(exportedAt)
  return `Replace your library (${summary(current)}) with this backup${date ? ` from ${date}` : ''} (${summary(incoming)})? This can't be undone.`
}

export function parseBackup(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is empty or invalid.')
  }
  if (typeof parsed.version === 'number' && parsed.version > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of Sable. Update the app, then import it again.')
  }

  const data = parsed.data || parsed
  const arrayKeys = ['artists', 'ideas', 'boards', 'concepts', 'saved', 'favourites']
  const out = {}

  arrayKeys.forEach((key) => {
    if (data[key] === undefined) {
      out[key] = []
    } else if (Array.isArray(data[key])) {
      out[key] = data[key]
    } else {
      throw new Error(`Backup field "${key}" must be an array.`)
    }
  })

  // Attendance is per edition since #178; an older backup's bare show ids are
  // its 2026 editions.
  out.conventionOverrides = migrateEditionMap(data.conventionOverrides)

  return out
}

export function buildIdeaBrief(idea, artists = []) {
  const linked = artists.filter((artist) => idea.linkedArtists?.includes(artist.id))

  return compactList([
    `Tattoo idea: ${idea.title || 'Untitled idea'}`,
    idea.status ? `Status: ${idea.status}` : '',
    idea.placement ? `Placement: ${idea.placement}` : '',
    idea.tags?.length ? `Style: ${idea.tags.join(', ')}` : '',
    idea.description ? `\nConcept\n${idea.description}` : '',
    `\nReference images\n${formatImageList(idea.images)}`,
    linked.length ? `\nLinked artists\n${linked.map(formatArtist).join('\n')}` : '\nLinked artists\nNone selected',
  ])
}

export function buildBoardBrief(board, ideas = [], artists = []) {
  const byId = new Map(ideas.map((idea) => [idea.id, idea]))
  const boardIdeas = board.ideaIds?.map((id) => byId.get(id)).filter(Boolean) || []
  const photoCount = getBoardPhotos(board).length

  return compactList([
    `Tattoo board: ${board.name || 'Untitled board'}`,
    board.description ? `\nTheme\n${board.description}` : '',
    photoCount ? `\nReference photos: ${photoCount}` : '',
    boardIdeas.length
      ? `\nIdeas\n${boardIdeas.map((idea, index) => {
          const linked = artists.filter((artist) => idea.linkedArtists?.includes(artist.id))
          return compactList([
            `${index + 1}. ${idea.title || 'Untitled idea'}`,
            idea.placement ? `   Placement: ${idea.placement}` : '',
            idea.tags?.length ? `   Style: ${idea.tags.join(', ')}` : '',
            idea.description ? `   Concept: ${idea.description}` : '',
            linked.length ? `   Artists: ${linked.map((a) => a.name || `@${a.handle}`).join(', ')}` : '',
          ])
        }).join('\n\n')}`
      : photoCount ? '' : '\nIdeas\nNone added',
  ])
}
