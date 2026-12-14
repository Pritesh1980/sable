// Pure engine behind "Find patterns": groups look-alike favourite photos by
// their CLIP vectors. No model, storage or UI in here.
import { boardPhotoIdentities } from './boards'
import { ideaContainsWallPhoto } from './wallIdeas'
import { cosineSimilarity, meanVector } from './embeddings'
import { refIdentity } from './imageRef'

// From scripts/patternEval on the local library (409 photos, Dec 2026), judged
// by eye. At 0.86 most groups are 3–8 photos that read as one look (110
// grouped; the largest, 17, is still mixed). At 0.84 the largest groups are
// broad mixes (28 and 17 photos); at 0.82 broader still (39 and 31). Favourites
// are a narrower set than the whole library, so re-run the eval on a backup
// before moving these.
export const PATTERN_THRESHOLDS = { broader: 0.84, default: 0.86, tighter: 0.88 }
export const MIN_PATTERN_CANDIDATES = 6
export const MIN_GROUP_SIZE = 3
export const MAX_PATTERN_CANDIDATES = 300

/** Favourites that are on no Board and in no Idea, newest first, capped. */
export function patternCandidates(favourites = [], boards = [], ideas = []) {
  const onBoards = boardPhotoIdentities(boards)
  return (favourites || [])
    .filter((rec) => {
      const id = refIdentity(rec.image)
      if (!id || onBoards.has(id)) return false
      return !(ideas || []).some((idea) => ideaContainsWallPhoto(idea, rec.image))
    })
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))
    .slice(0, MAX_PATTERN_CANDIDATES)
}

/**
 * Average-linkage agglomerative clustering of the indexed candidates.
 * Deterministic: input is sorted by identity first and ties go to the
 * smallest (minId(a), minId(b)).
 */
export function suggestPhotoGroups(candidates = [], getVec, { threshold = PATTERN_THRESHOLDS.default } = {}) {
  const indexed = []
  let unindexed = 0
  for (const rec of candidates) {
    const id = refIdentity(rec.image)
    const vec = id ? getVec(rec.image) : null
    if (vec) indexed.push({ rec, id, vec })
    else unindexed++
  }
  if (indexed.length < MIN_PATTERN_CANDIDATES) return { tooFew: true, unindexed, groups: [] }

  indexed.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const n = indexed.length
  const S = new Float32Array(n * n)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = cosineSimilarity(indexed[i].vec, indexed[j].vec)
      S[i * n + j] = s
      S[j * n + i] = s
    }
  }

  // Cluster-pair similarity sums; members are indices into `indexed`, which is
  // id-sorted, so the smallest index is the smallest id.
  const sums = new Float64Array(n * n)
  for (let i = 0; i < n * n; i++) sums[i] = S[i]
  const members = indexed.map((_, i) => [i])
  let alive = indexed.map((_, i) => i)

  for (;;) {
    let best = -Infinity
    let pa = -1
    let pb = -1
    for (let x = 0; x < alive.length; x++) {
      for (let y = x + 1; y < alive.length; y++) {
        const a = alive[x]
        const b = alive[y]
        const avg = sums[a * n + b] / (members[a].length * members[b].length)
        if (avg > best) {
          best = avg
          pa = a
          pb = b
        }
      }
    }
    if (pa < 0 || best < threshold) break
    for (const c of alive) {
      if (c === pa || c === pb) continue
      const v = sums[pa * n + c] + sums[pb * n + c]
      sums[pa * n + c] = v
      sums[c * n + pa] = v
    }
    members[pa] = members[pa].concat(members[pb])
    alive = alive.filter((c) => c !== pb)
  }

  const groups = []
  for (const c of alive) {
    const idx = members[c]
    if (idx.length < MIN_GROUP_SIZE) continue
    let total = 0
    let pairs = 0
    for (let x = 0; x < idx.length; x++) {
      for (let y = x + 1; y < idx.length; y++) {
        total += S[idx[x] * n + idx[y]]
        pairs++
      }
    }
    const mean = meanVector(idx.map((i) => indexed[i].vec))
    const ordered = idx
      .map((i) => ({ i, sim: mean ? cosineSimilarity(indexed[i].vec, mean) : 0 }))
      .sort((a, b) => b.sim - a.sim || (indexed[a.i].id < indexed[b.i].id ? -1 : 1))
    groups.push({
      key: idx
        .map((i) => indexed[i].id)
        .sort((a, b) => a.localeCompare(b))
        .join('|'),
      photos: ordered.map((o) => indexed[o.i].rec),
      cohesion: total / pairs,
    })
  }
  groups.sort((a, b) => b.photos.length - a.photos.length || b.cohesion - a.cohesion || (a.key < b.key ? -1 : 1))
  return { tooFew: false, unindexed, groups }
}
