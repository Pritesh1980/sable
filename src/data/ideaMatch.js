// Matching artists to an Idea by its reference photos as well as its styles
// (#290). Pure: callers inject `getVec(ref) → vector|null` over the style index
// (vectorLookup), so nothing here loads the CLIP model or touches storage.
//
// The visual part is each artist's similarity to the Idea's photos, turned into
// a z-score across the indexed artists, so it is on the same footing for every
// Idea whatever CLIP's raw scale. It is added to the tag score in units of one
// shared style (10 points): at weight w, one standard deviation of visual
// closeness counts as w shared styles. The weight and the similarity measure
// come from scripts/visualWeightEval (#295): a leave-one-out proxy over the
// curated artist photos, where 0.5 scored best and 0.25 kept most of the gain
// with fewer artists pushed down. The proxy is an upper bound (a held-out photo
// looks more like its own artist than an outside reference does), so the
// cautious end was chosen; scripts/ideaMatchEval can confirm it on real Ideas.
//
// Without indexed Idea photos, or with no indexed artists, every function here
// returns exactly what the tag-only functions in planning.js return.
import { cosineSimilarity, meanVector } from './embeddings'
import { matchArtistsForIdea, scoreArtistForIdea, artistsForIdea } from './planning'

export const VISUAL_WEIGHT = 0.25
export const VISUAL_AGGREGATE = 'centroid'
// Whether looking further from the Idea than average costs an artist points,
// or only looking closer earns them (the eval compares both).
export const VISUAL_CLAMP = false
// A row says "Close in look" one standard deviation above the average artist.
export const CLOSE_IN_LOOK_Z = 1
const TAG_POINTS = 10

export function ideaPhotoVectors(idea, getVec) {
  if (!getVec) return []
  return (idea?.images || []).map((image) => getVec(image)).filter(Boolean)
}

// The similarity measures the eval compares: the Idea's mean photo against the
// artist's mean photo, or the single closest pair of photos.
const AGGREGATES = {
  centroid: (ideaVecs, photoVecs) => cosineSimilarity(meanVector(ideaVecs), meanVector(photoVecs)),
  best: (_ideaVecs, _photoVecs, closest) => closest,
}

// artist id → { similarity, closestImage, closestSimilarity } for every artist
// with at least one indexed photo. The closest photo is the portfolio photo
// nearest to any one of the Idea's photos.
export function visualScores(ideaVecs, artists, getVec, { aggregate = VISUAL_AGGREGATE } = {}) {
  const scores = new Map()
  if (!ideaVecs?.length || !getVec) return scores
  for (const artist of artists) {
    const photos = []
    for (const image of artist.images || []) {
      const vec = getVec(image)
      if (vec) photos.push({ image, vec })
    }
    if (!photos.length) continue
    let closest = { image: null, similarity: -Infinity }
    for (const { image, vec } of photos) {
      for (const ideaVec of ideaVecs) {
        const s = cosineSimilarity(ideaVec, vec)
        if (s > closest.similarity) closest = { image, similarity: s }
      }
    }
    scores.set(artist.id, {
      similarity: AGGREGATES[aggregate](ideaVecs, photos.map((p) => p.vec), closest.similarity),
      closestImage: closest.image,
      closestSimilarity: closest.similarity,
    })
  }
  return scores
}

function zScores(scores) {
  const values = [...scores.values()].map((s) => s.similarity)
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length)
  const z = new Map()
  for (const [id, s] of scores) z.set(id, sd > 0 ? (s.similarity - mean) / sd : 0)
  return z
}

export const byScore = (a, b) => b.score - a.score || (a.artist.rank || 999) - (b.artist.rank || 999)

// Every artist scored for the Idea, unfiltered and in collection order: the
// tag match (scoreArtistForIdea) plus, for indexed artists, the visual part.
// An artist with no indexed photos counts as visually average (z = 0). Null
// when there is nothing visual to score, so callers fall back to tags alone.
export function scoreArtistsForIdeaPhotos(idea, artists = [], getVec, { weight = VISUAL_WEIGHT, aggregate, clamp = VISUAL_CLAMP } = {}) {
  const scores = visualScores(ideaPhotoVectors(idea, getVec), artists, getVec, { aggregate })
  if (!scores.size) return null
  const z = zScores(scores)
  return artists.map((artist) => {
    const match = scoreArtistForIdea(artist, idea)
    const visual = scores.get(artist.id)
    if (!visual) return { ...match, visualZ: 0 }
    const visualZ = z.get(artist.id)
    return {
      ...match,
      score: match.score + weight * TAG_POINTS * (clamp ? Math.max(0, visualZ) : visualZ),
      similarity: visual.similarity,
      visualZ,
      closestImage: visual.closestImage,
    }
  })
}

// Every artist worth showing for the Idea, best first. An artist qualifies by a
// shared style (as today) or, while the photos count, by photos closer to the
// Idea's than average.
export function rankArtistsForIdeaPhotos(idea, artists = [], getVec, options = {}) {
  const scored = scoreArtistsForIdeaPhotos(idea, artists, getVec, options)
  if (!scored) return matchArtistsForIdea(idea, artists)
  const weight = options.weight ?? VISUAL_WEIGHT
  return scored
    .filter((m) => m.overlap > 0 || (weight > 0 && m.visualZ > 0))
    .sort(byScore)
}

// Plan's rows (artistsForIdea's shape), linked artists first, then the best
// unlinked matches. A row whose artist looks closer to the Idea than average
// carries `closestImage`, their photo nearest the Idea's (otherwise Plan keeps
// their usual photo), and `closeInLook` when clearly closer.
export function artistsForIdeaPhotos(idea, artists = [], getVec, count = 3, options = {}) {
  const ideaVecs = ideaPhotoVectors(idea, getVec)
  const scores = visualScores(ideaVecs, artists, getVec, options)
  if (!scores.size) return artistsForIdea(idea, artists, count)
  const linkedIds = new Set(idea?.linkedArtists || [])
  const ranked = rankArtistsForIdeaPhotos(idea, artists, getVec, options)
  const rankedIds = new Set(ranked.map((m) => m.artist.id))
  // A linked artist that doesn't qualify on its own still leads, scored as is.
  const linkedRest = artists
    .filter((a) => linkedIds.has(a.id) && !rankedIds.has(a.id))
    .map((artist) => ({ ...scoreArtistForIdea(artist, idea), visualZ: 0 }))
  const row = (m, linked) => {
    const r = { artist: m.artist, linked, overlapTags: m.overlapTags }
    if (m.closestImage && m.visualZ > 0) r.closestImage = m.closestImage
    if (m.visualZ >= CLOSE_IN_LOOK_Z) r.closeInLook = true
    return r
  }
  const linked = [...ranked.filter((m) => linkedIds.has(m.artist.id)), ...linkedRest.sort(byScore)].map((m) => row(m, true))
  const unlinked = ranked.filter((m) => !linkedIds.has(m.artist.id)).map((m) => row(m, false))
  return [...linked, ...unlinked].slice(0, count)
}
