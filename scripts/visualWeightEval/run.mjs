// Proxy eval for the Idea photo-match weight (#295), run on the local curated
// artist photos instead of real Ideas. Each photo stands in for an Idea's
// reference photo and is removed from its own artist's set (with any near
// duplicate of it, in the "dedup" variant); the true artist's rank is then
// compared under style tags alone (weight 0) and tags plus photo match, using
// the app's own scorer (src/data/ideaMatch.js), so the weight means the same.
//
// It is an UPPER BOUND on how much photos help: a held-out photo looks more
// like its own artist than an outside reference would. Pick at the cautious end.
//
// Usage: node scripts/visualWeightEval/run.mjs <outDir> [photosDir]
// <outDir> must be outside this repo. LOCAL ONLY: the photos are third-party
// work and results.json names artists; post aggregate numbers only.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { openClipPage, listPhotos, defaultPhotosDir, repo } from '../clipEval/harness.mjs'

if (!process.argv[2]) {
  console.error('Usage: node scripts/visualWeightEval/run.mjs <outDir> [photosDir]  (outDir outside the repo)')
  process.exit(1)
}
const out = path.resolve(process.argv[2])
const imgDir = path.resolve(process.argv[3] || defaultPhotosDir())
const inRepo = path.relative(repo, out)
if (inRepo === '' || (!inRepo.startsWith('..') && !path.isAbsolute(inRepo))) {
  console.error(`Refusing outDir ${out}: it is inside the repo. Use a folder outside it.`)
  process.exit(1)
}

const WEIGHTS = [0, 0.05, 0.1, 0.25, 0.5, 1, 2, 4]
const AGGREGATES = ['centroid', 'best']
const DUP = 0.95 // a portfolio photo this close to the held-out one counts as the same tattoo

const { createServer } = createRequire(path.join(repo, 'package.json'))('vite')
const vite = await createServer({ root: repo, configFile: false, appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, logLevel: 'error' })
let scorer, data, emb
try {
  scorer = await vite.ssrLoadModule('/src/data/ideaMatch.js')
  data = await vite.ssrLoadModule('/src/data/artists.js')
  emb = await vite.ssrLoadModule('/src/data/embeddings.js')
} finally {
  await vite.close()
}
const { scoreArtistsForIdeaPhotos, byScore } = scorer
const { cosineSimilarity } = emb

// ---- embed ---------------------------------------------------------------
const clip = await openClipPage({ out, imgDir })
let vectors
try {
  const r = await clip.page.evaluate(({ images, cached }) => window.embedImages(images, cached), {
    images: listPhotos(imgDir),
    cached: clip.cachedVectors,
  })
  clip.saveVectors(r.vectors)
  vectors = r.vectors
} finally {
  await clip.close()
}
// App refs are 'images/artists/<folder>/<file>'; the harness serves '/photos/<folder>/<file>'.
const getVec = (ref) => (typeof ref === 'string' ? vectors[ref.replace(/^images\/artists\//, '/photos/')] : null) || null

const artists = data.DEFAULT_ARTISTS
const indexed = artists.map((a) => ({ ...a, images: (a.images || []).filter(getVec) }))

// Tag conditions for the stand-in Idea: the true artist's full tag set (kind to
// tags), each one of its tags alone (an Idea usually names one or two), or none.
const tagSets = (a) => ({ all: [a.tags], one: a.tags.map((t) => [t]), none: [[]] })

const cases = []
for (const artist of indexed) {
  for (const photo of artist.images) {
    const pv = getVec(photo)
    for (const dedup of [false, true]) {
      const kept = artist.images.filter((p) => p !== photo && !(dedup && cosineSimilarity(pv, getVec(p)) >= DUP))
      if (!kept.length) continue
      const pool = indexed.map((a) => (a.id === artist.id ? { ...a, images: kept } : a))
      cases.push({ artist, photo, dedup, pool, dropped: artist.images.length - 1 - kept.length })
    }
  }
}

function rankOf(c, tags, weight, aggregate, clamp) {
  const scored = scoreArtistsForIdeaPhotos({ images: [c.photo], tags }, c.pool, getVec, { weight, aggregate, clamp })
  const sorted = [...scored].sort(byScore)
  return sorted.findIndex((m) => m.artist.id === c.artist.id) + 1
}

const rows = []
const baseRanks = new Map()
const detail = []
for (const dedup of [false, true]) {
  const set = cases.filter((c) => c.dedup === dedup)
  for (const tagMode of ['all', 'one', 'none']) {
    for (const aggregate of AGGREGATES) {
      for (const clamp of [false, true]) {
        for (const weight of WEIGHTS) {
          if (weight === 0 && (aggregate !== 'centroid' || clamp)) continue // weight 0 is the same ranking for every variant
          const ranks = [] // per (case, tag set)
          const perArtist = new Map()
          let better = 0, worse = 0
          for (const c of set) {
            for (const tags of tagSets(c.artist)[tagMode]) {
              const r = rankOf(c, tags, weight, aggregate, clamp)
              const key = `${c.photo}|${tags.join(',')}`
              const b = baseRanks.get(`${dedup}|${tagMode}|${key}`)
              if (weight === 0) baseRanks.set(`${dedup}|${tagMode}|${key}`, r)
              else if (b != null) { if (r < b) better++; else if (r > b) worse++ }
              ranks.push(r)
              const pa = perArtist.get(c.artist.id) || []
              pa.push(r)
              perArtist.set(c.artist.id, pa)
              detail.push({ dedup, tagMode, aggregate, clamp, weight, artist: c.artist.handle, photo: c.photo, tags, rank: r })
            }
          }
          const mrr = (rs) => rs.reduce((s, r) => s + 1 / r, 0) / rs.length
          const hit = (rs, k) => rs.filter((r) => r <= k).length / rs.length
          const macro = [...perArtist.values()].reduce((s, rs) => s + mrr(rs), 0) / perArtist.size
          rows.push({
            dedup, tagMode, aggregate: weight === 0 ? '—' : aggregate, clamp: weight === 0 ? '—' : clamp, weight,
            n: ranks.length, mrr: mrr(ranks), macroMrr: macro, hit1: hit(ranks, 1), hit3: hit(ranks, 3), hit5: hit(ranks, 5),
            meanRank: ranks.reduce((s, r) => s + r, 0) / ranks.length, better, worse,
          })
        }
      }
    }
  }
}
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ rows, detail }, null, 1))

const f = (x) => x.toFixed(3)
console.log(`${indexed.length} artists, ${indexed.reduce((s, a) => s + a.images.length, 0)} indexed photos; dedup drops ${cases.filter((c) => c.dedup).reduce((s, c) => s + c.dropped, 0)} near-duplicate portfolio photos in total\n`)
for (const dedup of [false, true]) {
  for (const tagMode of ['all', 'one', 'none']) {
    console.log(`\n== ${dedup ? 'dedup' : 'raw'} · idea tags: ${tagMode} ==`)
    console.log('agg      clamp weight |   n  | MRR   macro | hit@1 hit@3 hit@5 | mean rank | better/worse vs w=0')
    for (const r of rows.filter((x) => x.dedup === dedup && x.tagMode === tagMode)) {
      console.log(`${String(r.aggregate).padEnd(8)} ${String(r.clamp).padEnd(5)} ${String(r.weight).padStart(6)} | ${String(r.n).padStart(4)} | ${f(r.mrr)} ${f(r.macroMrr)} | ${f(r.hit1)} ${f(r.hit3)} ${f(r.hit5)} | ${r.meanRank.toFixed(2).padStart(9)} | ${r.better}/${r.worse}`)
    }
  }
}
