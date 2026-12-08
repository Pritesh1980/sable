// Offline eval for matching artists to Ideas by their reference photos (#290),
// on the owner's own data, in headless Chromium with the phone's runtime
// (scripts/clipEval/harness.mjs).
//
// Ground truth: every Idea that has reference photos and linked artists. The
// links are hidden and each Idea is ranked against the whole collection, under
// tag-only scoring (today's Plan) and under the shipped blend
// (src/data/ideaMatch.js, imported, not copied) at a sweep of weights and both
// similarity measures. A good blend moves the linked artists up.
//
// Usage: node scripts/ideaMatchEval/run.mjs <backup.json> [outDir] [photosDir]
//   backup.json  a JSON backup from Settings (v2 embeds uploaded photos)
//   outDir       defaults to idea-match-eval/ (gitignored); keeps the model
//                cache, the vectors and results.json
//   photosDir    the curated library, default public/images/artists of the
//                checkout (gitignored; only the main checkout has it)
// Prints aggregate numbers only. results.json names Ideas and artists: it is
// the owner's data, keep it local, never commit or post it.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { openClipPage, defaultPhotosDir, repo } from '../clipEval/harness.mjs'

// The app's modules use Vite's extensionless imports ('./planning',
// '../backend'): retry a relative specifier as a .js file, then as index.js.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (e) {
      const relative = /^\.\.?(\/|$)/.test(specifier)
      if (relative && e?.code === 'ERR_UNSUPPORTED_DIR_IMPORT') return next(`${specifier}/index.js`, context)
      if (!relative || e?.code !== 'ERR_MODULE_NOT_FOUND' || /\.\w+$/.test(specifier)) throw e
      return next(`${specifier}.js`, context)
    }
  },
})
const src = (p) => import(pathToFileURL(path.join(repo, 'src/data', p)))
const { scoreArtistForIdea } = await src('planning.js')
const { scoreArtistsForIdeaPhotos, byScore, VISUAL_WEIGHT, VISUAL_AGGREGATE, VISUAL_CLAMP } = await src('ideaMatch.js')
const { refIdentity } = await src('imageRef.js')
const { cosineSimilarity } = await src('embeddings.js')

const [backupPath, outArg, photosArg] = process.argv.slice(2)
if (!backupPath) {
  console.error('usage: node scripts/ideaMatchEval/run.mjs <backup.json> [outDir] [photosDir]')
  process.exit(1)
}
const out = path.resolve(outArg || 'idea-match-eval')
const photosDir = path.resolve(photosArg || defaultPhotosDir())
// The out dir receives the owner's photos and Idea titles: inside a checkout it
// must be one git ignores.
function assertPrivate(dir) {
  fs.mkdirSync(dir, { recursive: true })
  let root
  try {
    root = execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return // not in a git checkout
  }
  try {
    execFileSync('git', ['-C', root, 'check-ignore', '-q', path.relative(root, dir)], { stdio: 'ignore' })
  } catch {
    console.error(`refusing to write the owner's data to ${dir}: it is inside ${root} and not gitignored`)
    process.exit(1)
  }
}
assertPrivate(out)
const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'))
const { artists = [], ideas = [] } = backup.data || {}

// ---- stage every photo where the page can read it --------------------------
// Uploaded photos arrive as data urls (v2 backups), curated ones as static
// paths into photosDir. External urls are not fetched: this eval never touches
// a third-party site.
const staged = path.join(out, 'staged')
fs.mkdirSync(staged, { recursive: true })
const urlFor = new Map() // ref identity → served url
const skipped = { external: 0, missing: 0, unreadable: 0 }
const DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/

function stage(ref) {
  const id = refIdentity(ref)
  if (!id || urlFor.has(id)) return
  const raw = typeof ref === 'string' ? ref : ref?.url
  if (!raw) return skipped.missing++
  const data = raw.match(DATA_URL)
  if (data) {
    const bytes = Buffer.from(data[2], 'base64')
    const name = `${crypto.createHash('sha1').update(bytes).digest('hex')}.${data[1].replace('jpeg', 'jpg')}`
    fs.writeFileSync(path.join(staged, name), bytes)
    return urlFor.set(id, `/photos/${name}`)
  }
  if (/^[a-z]+:|^\/\//i.test(raw)) return skipped.external++
  // Only files inside photosDir, after resolving links; staged under a name
  // derived from the path's hash, never from the backup's own path.
  const from = path.resolve(photosDir, raw.replace(/^.*?images\/artists\//, ''))
  if (!fs.existsSync(from)) return skipped.missing++
  if (!fs.realpathSync(from).startsWith(fs.realpathSync(photosDir) + path.sep)) return skipped.missing++
  const name = `${crypto.createHash('sha1').update(from).digest('hex')}${path.extname(from).toLowerCase()}`
  const to = path.join(staged, 'artists', name)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  if (!fs.existsSync(to)) fs.copyFileSync(from, to)
  urlFor.set(id, `/photos/artists/${name}`)
}
for (const artist of artists) for (const image of artist.images || []) stage(image)
for (const idea of ideas) for (const image of idea.images || []) stage(image)

// ---- embed -------------------------------------------------------------------
const clip = await openClipPage({ out, imgDir: staged })
const urls = [...new Set(urlFor.values())]
const embedded = await clip.page.evaluate(({ images, cached }) => window.embedImages(images, cached), {
  images: urls,
  cached: clip.cachedVectors,
})
clip.saveVectors(embedded.vectors)
await clip.close()
const getVec = (ref) => embedded.vectors[urlFor.get(refIdentity(ref))] || null
skipped.unreadable = urls.filter((u) => !embedded.vectors[u]).length

// ---- ground truth -------------------------------------------------------------
const known = new Set(artists.map((a) => a.id))
const cases = ideas
  .map((idea) => ({ idea, linked: (idea.linkedArtists || []).filter((id) => known.has(id)) }))
  .filter(({ idea, linked }) => linked.length && (idea.images || []).some(getVec))

// The closest any idea photo comes to any portfolio photo of a linked artist.
// Near 1 means the reference photo *is* that artist's work, which makes the
// visual match trivially right; reported separately so it can't flatter the result.
const DUPLICATE = 0.95
function nearestLinkedPhoto({ idea, linked }) {
  let best = 0
  for (const ref of idea.images || []) {
    const v = getVec(ref)
    if (!v) continue
    for (const artist of artists.filter((a) => linked.includes(a.id))) {
      for (const image of artist.images || []) {
        const w = getVec(image)
        if (w) best = Math.max(best, cosineSimilarity(v, w))
      }
    }
  }
  return best
}

// Each linked artist's 1-based position in the full ranking, with links hidden.
function positions({ idea, linked }, rank) {
  const ordered = rank({ ...idea, linkedArtists: [] })
  return linked.map((id) => ordered.findIndex((m) => m.artist.id === id) + 1)
}
const tagOnly = (idea) => artists.map((a) => scoreArtistForIdea(a, idea)).sort(byScore)
const blended = (weight, aggregate, clamp = false) => (idea) =>
  (scoreArtistsForIdeaPhotos(idea, artists, getVec, { weight, aggregate, clamp }) || artists.map((a) => scoreArtistForIdea(a, idea))).sort(byScore)

function metrics(subset, rank) {
  const ps = subset.flatMap((c) => positions(c, rank))
  const n = ps.length
  return {
    links: n,
    recallAt3: ps.filter((p) => p <= 3).length / n,
    recallAt5: ps.filter((p) => p <= 5).length / n,
    mrr: ps.reduce((s, p) => s + 1 / p, 0) / n,
    meanRank: ps.reduce((s, p) => s + p, 0) / n,
  }
}
const meanRankOf = (c, rank) => {
  const ps = positions(c, rank)
  return ps.reduce((a, b) => a + b, 0) / ps.length
}
// Per Idea: does the blend put its linked artists higher, lower, or the same?
function paired(subset, rank) {
  const tally = { better: 0, worse: 0, same: 0 }
  for (const c of subset) {
    const d = meanRankOf(c, rank) - meanRankOf(c, tagOnly)
    tally[d < 0 ? 'better' : d > 0 ? 'worse' : 'same']++
  }
  return tally
}

const WEIGHTS = [0.05, 0.1, 0.15, 0.25, 0.5, 1, 2, 4, 1000]
// Similarity measure × whether a below-average look costs points.
const VARIANTS = ['centroid', 'best'].flatMap((aggregate) => [false, true].map((clamp) => ({
  aggregate, clamp, label: `${aggregate}${clamp ? '+clamp' : ''}`,
})))
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(3) : String(x))
function table(label, subset) {
  if (!subset.length) return []
  console.log(`\n${label}: ${subset.length} ideas`)
  console.log('scoring                   links  R@3    R@5    MRR    meanRank  better/worse/same')
  const rows = [{ scoring: 'tags only', ...metrics(subset, tagOnly), pair: null }]
  for (const { aggregate, clamp, label } of VARIANTS) {
    for (const weight of WEIGHTS) {
      const rank = blended(weight, aggregate, clamp)
      rows.push({ scoring: `${label} w=${weight === 1000 ? 'photos' : weight}`, weight, aggregate, clamp, ...metrics(subset, rank), pair: paired(subset, rank) })
    }
  }
  for (const r of rows) {
    const pair = r.pair ? `${r.pair.better}/${r.pair.worse}/${r.pair.same}` : ''
    console.log(`${r.scoring.padEnd(25)} ${String(r.links).padEnd(6)} ${fmt(r.recallAt3)}  ${fmt(r.recallAt5)}  ${fmt(r.mrr)}  ${fmt(r.meanRank).padEnd(8)}  ${pair}`)
  }
  return rows
}

// Leave-one-idea-out: the weight is chosen on the other Ideas (best MRR) and
// scored on the held-out one, so the gain reported is out of sample.
function leaveOneOut(subset, { aggregate, clamp }) {
  const chosen = []
  const held = []
  for (const c of subset) {
    const rest = subset.filter((x) => x !== c)
    let best = { mrr: metrics(rest, tagOnly).mrr, weight: 0 }
    for (const weight of WEIGHTS) {
      const m = metrics(rest, blended(weight, aggregate, clamp)).mrr
      if (m > best.mrr + 1e-9) best = { mrr: m, weight }
    }
    chosen.push(best.weight)
    held.push(...positions(c, best.weight ? blended(best.weight, aggregate, clamp) : tagOnly))
  }
  const mrr = held.reduce((s, p) => s + 1 / p, 0) / held.length
  return { mrr, chosen }
}

console.log(`artists ${artists.length}, ideas ${ideas.length}, photos embedded ${urls.length - skipped.unreadable}`)
console.log(`skipped photos: ${JSON.stringify(skipped)}; image ms each ${embedded.imageMsEach ?? 'cached'}`)
console.log(`shipped defaults: weight ${VISUAL_WEIGHT}, ${VISUAL_AGGREGATE}, clamp ${VISUAL_CLAMP}`)
const withNear = cases.map((c) => ({ ...c, near: nearestLinkedPhoto(c) }))
const clean = withNear.filter((c) => c.near < DUPLICATE)
const all = table('All ideas with photos and links', withNear)
const cleanRows = table(`Excluding ideas whose photo is a linked artist's own (similarity >= ${DUPLICATE})`, clean)
const loo = Object.fromEntries(VARIANTS.map((v) => [v.label, clean.length > 1 ? leaveOneOut(clean, v) : null]))
if (clean.length > 1) {
  console.log(`\nLeave-one-idea-out (clean set), tags-only MRR ${fmt(metrics(clean, tagOnly).mrr)}:`)
  for (const { label } of VARIANTS) console.log(`  ${label}: held-out MRR ${fmt(loo[label].mrr)}, weights chosen ${JSON.stringify(loo[label].chosen)}`)
}

fs.writeFileSync(
  path.join(out, 'results.json'),
  JSON.stringify({
    generatedAt: new Date().toISOString(),
    skipped,
    all,
    clean: cleanRows,
    leaveOneOut: loo,
    perIdea: withNear.map((c) => ({
      idea: c.idea.title || c.idea.id,
      near: c.near,
      tagOnly: positions(c, tagOnly),
      shipped: positions(c, blended(VISUAL_WEIGHT, VISUAL_AGGREGATE, VISUAL_CLAMP)),
    })),
  }, null, 2),
)
console.log(`\nwrote ${path.join(out, 'results.json')} (local only: names the owner's Ideas)`)
