// Offline eval for "Find patterns" (#299): how the photo library groups at
// several similarity thresholds, so the shipped PATTERN_THRESHOLDS can be
// picked by eye. Uses the real engine (src/data/photoPatterns.js) over CLIP
// vectors from the phone's runtime (scripts/clipEval/harness.mjs).
//
// Usage: node scripts/patternEval/run.mjs <outDir> [photosDir]
// <outDir> is required and must be outside this repo (the output is third-party work).
// Writes <outDir>/patterns.html (contact sheet) and <outDir>/patterns.json.
// LOCAL ONLY: the photos are third-party work. Never commit or post the output.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { openClipPage, listPhotos, defaultPhotosDir, repo } from '../clipEval/harness.mjs'

if (!process.argv[2]) {
  console.error('Usage: node scripts/patternEval/run.mjs <outDir> [photosDir]  (outDir outside the repo)')
  process.exit(1)
}
const out = path.resolve(process.argv[2])
const imgDir = path.resolve(process.argv[3] || defaultPhotosDir())
const inRepo = path.relative(repo, out)
if (inRepo === '' || (!inRepo.startsWith('..') && !path.isAbsolute(inRepo))) {
  console.error(`Refusing outDir ${out}: it is inside the repo and the output is third-party work. Use a folder outside it.`)
  process.exit(1)
}
const THRESHOLDS = [0.74, 0.76, 0.78, 0.8, 0.82, 0.84, 0.86, 0.88, 0.9]
const ROW = 12
// The engine imports extensionless siblings, which plain Node can't resolve, so
// load it through Vite's SSR loader (no dev server is started).
const { createServer } = createRequire(path.join(repo, 'package.json'))('vite')
const vite = await createServer({ root: repo, configFile: false, appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, logLevel: 'error' })
let engine
try {
  engine = await vite.ssrLoadModule('/src/data/photoPatterns.js')
} finally {
  await vite.close()
}
const { suggestPhotoGroups, MAX_PATTERN_CANDIDATES } = engine

// ---- embed ---------------------------------------------------------------
const clip = await openClipPage({ out, imgDir })
const present = listPhotos(imgDir)
let embedded
try {
  embedded = await clip.page.evaluate(({ images, cached }) => window.embedImages(images, cached), {
    images: present,
    cached: clip.cachedVectors,
  })
  clip.saveVectors(embedded.vectors)
} finally {
  await clip.close()
}

// ---- candidates: the first MAX_PATTERN_CANDIDATES photos by path, as in the app's pool ----
const rel = (u) => u.replace(/^\/photos\//, '') // <artist folder>/<file>
const embeddedPhotos = present.filter((u) => embedded.vectors[u]).sort()
if (embeddedPhotos.length > MAX_PATTERN_CANDIDATES) {
  console.log(`Note: ${embeddedPhotos.length - MAX_PATTERN_CANDIDATES} of ${embeddedPhotos.length} photos dropped to match the ${MAX_PATTERN_CANDIDATES}-photo pool.`)
}
const candidates = embeddedPhotos
  .slice(0, MAX_PATTERN_CANDIDATES)
  .map((u, i) => ({ id: u, image: `images/artists/${rel(u)}`, addedAt: i }))
const byImage = new Map(candidates.map((c) => [c.image, embedded.vectors[c.id]]))
const getVec = (image) => byImage.get(image) || null
const artistOf = (rec) => rel(rec.id).split('/')[0]
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)] : 0)

// ---- group at each threshold -------------------------------------------------
const results = THRESHOLDS.map((threshold) => {
  const r = suggestPhotoGroups(candidates, getVec, { threshold })
  const groups = r.groups.map((g) => ({
    size: g.photos.length,
    cohesion: g.cohesion,
    artists: [...new Set(g.photos.map(artistOf))].sort(),
    photos: g.photos.map((p) => rel(p.id)),
  }))
  return { threshold, groupCount: groups.length, grouped: groups.reduce((n, g) => n + g.size, 0), total: candidates.length, groups }
})
fs.writeFileSync(path.join(out, 'patterns.json'), JSON.stringify(results, null, 1))

// ---- contact sheet -----------------------------------------------------------
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const sections = results.map((r) => {
  const rows = r.groups.map((g) => {
    const shown = g.photos.slice(0, ROW).map((p) => `<img src="${pathToFileURL(path.join(imgDir, p))}" title="${esc(p)}">`).join('')
    const more = g.photos.length > ROW ? `<span class="more">+${g.photos.length - ROW} more</span>` : ''
    return `<div class="g"><div class="l">${g.size} photos · cohesion ${g.cohesion.toFixed(3)} · ${esc(g.artists.join(', '))}</div><div class="r">${shown}${more}</div></div>`
  })
  return `<section id="t${r.threshold.toFixed(2)}"><h2>threshold ${r.threshold.toFixed(2)}: ${r.groupCount} groups, ${r.grouped}/${r.total} photos grouped</h2>${rows.join('')}</section>`
})
fs.writeFileSync(
  path.join(out, 'patterns.html'),
  `<!doctype html><meta charset="utf-8"><style>body{background:#111;color:#ddd;font:12px sans-serif;margin:8px}h2{font-size:14px;margin:16px 0 6px;color:#fff}.g{margin:0 0 6px}.l{font-size:11px;color:#aaa;margin-bottom:2px}.r{display:flex;gap:2px;align-items:center}img{width:64px;height:64px;object-fit:cover}.more{padding:0 6px;color:#aaa}</style>${sections.join('')}`,
)

// ---- summary ---------------------------------------------------------------
console.log(`${candidates.length} photos\n`)
console.log('threshold | groups | grouped/total | median size | largest | groups spanning >=2 artists')
for (const r of results) {
  const sizes = r.groups.map((g) => g.size)
  console.log(`${r.threshold.toFixed(2)} | ${r.groupCount} | ${r.grouped}/${r.total} | ${median(sizes)} | ${Math.max(0, ...sizes)} | ${r.groups.filter((g) => g.artists.length >= 2).length}`)
}
