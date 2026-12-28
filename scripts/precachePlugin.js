// Vite plugin: after the build, inject the list of built assets into
// dist/sw.js so the service worker can precache them on install. This closes
// the first-visit offline gap — page assets load before the SW claims the
// page, so without a manifest nothing but the shell is cached until the
// second visit. Dev is untouched (public/sw.js keeps an empty manifest).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { selectOptionalAssets, selectPrecacheAssets } from '../src/sw/precache.js'

const PLACEHOLDER = /const BUILD_MANIFEST = \/\* __PRECACHE_MANIFEST__ \*\/ \[\]/
const OPTIONAL_PLACEHOLDER = /const OPTIONAL_ASSETS = \/\* __OPTIONAL_ASSETS__ \*\/ \[\]/

export function injectManifest(swSource, assets, optionalAssets = []) {
  if (!PLACEHOLDER.test(swSource)) {
    throw new Error('precachePlugin: __PRECACHE_MANIFEST__ placeholder not found in sw.js — did public/sw.js drift?')
  }
  if (!OPTIONAL_PLACEHOLDER.test(swSource)) {
    throw new Error('precachePlugin: __OPTIONAL_ASSETS__ placeholder not found in sw.js — did public/sw.js drift?')
  }
  return swSource
    .replace(PLACEHOLDER, `const BUILD_MANIFEST = ${JSON.stringify(assets)}`)
    .replace(OPTIONAL_PLACEHOLDER, `const OPTIONAL_ASSETS = ${JSON.stringify(optionalAssets)}`)
}

function walk(dir, root = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? walk(full, root) : [relative(root, full).split('\\').join('/')]
  })
}

export default function precachePlugin() {
  let outDir = 'dist'
  let sourcePath = 'public/sw.js'
  let base = '/'
  return {
    name: 'sable-precache-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      sourcePath = join(config.root, 'public', 'sw.js')
      base = config.base // '/' or e.g. '/sable/' — prefixed onto every cached URL
    },
    closeBundle() {
      const files = walk(outDir)
      const assets = selectPrecacheAssets(files, base)
      const optionalAssets = selectOptionalAssets(files, base)
      const swPath = join(outDir, 'sw.js')
      writeFileSync(swPath, injectManifest(readFileSync(sourcePath, 'utf8'), assets, optionalAssets))
      console.log(`[precache] injected ${assets.length} assets (+${optionalAssets.length} optional) into sw.js`)
    },
  }
}
