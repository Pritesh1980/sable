// Pure logic behind the build-time precache manifest. The Vite plugin
// (scripts/precachePlugin.js) uses selectPrecacheAssets to decide what goes
// into the manifest it injects into dist/sw.js; public/sw.js mirrors
// isObsoleteAsset inline for its activate-time cleanup (guarded by
// src/test/precache.test.js, same pattern as swStrategy).

// Precache-worthy: the hashed build output plus the small PWA shell files.
// Deliberately NOT precached:
//   index.html / '/'  — already precached as APP_SHELL, served network-first
//   sw.js             — the browser manages the SW script itself
//   audit.html        — local curation tool, not part of the app
//   images/artists/** — personal reference images; potentially huge
//   guide/**          — doc screenshots; runtime-cached on demand
//   models/designs/** — demo designs for the unlinked /lab/placement page
// The shipped demo WebPs are a bounded ~2.7 MiB set and must work offline, and
// so must the 3D arm (#195, ~115 KiB): the drawer has nothing to show without it.
const INCLUDE = [
  /^assets\/.+\.(js|css)$/, /^icons\/.+/, /^(manifest\.json|favicon\.svg|icons\.svg)$/,
  /^images\/demo\/.+\.webp$/, /^models\/arm-[\w-]+\.(glb|json)$/,
]

// Optional ML runtime chunks (CLIP / ONNX): only loaded when the user opts
// into style indexing online (which already fetches ~150 MB of model weights).
// Leaving them out of the install-time precache saves ~540 kB+ on first visit.
// Runtime fetch caching in public/sw.js stores same-origin transformers.web-*.js
// on opt-in use (the bundled ort-wasm* file is only a local fallback alongside
// cdn.jsdelivr.net), and OPTIONAL_ASSETS spares unchanged hashes across deploys
// while still sweeping stale hashes after a dependency upgrade.
const EXCLUDE = [/^assets\/transformers\.web-.*\.js$/, /^assets\/ort-wasm.*\.(js|mjs|wasm)$/]

export const CACHE_PREFIX = 'tattoo-'

// Only delete older versions of Sable's own asset cache (`tattoo-v*`).
// Leaving unrelated caches alone preserves user data (sable-share-v1) and
// third-party model caches such as Transformers.js's `transformers-cache`.
export function isObsoleteCache(cacheName, currentCache, shareCache = 'sable-share-v1') {
  return cacheName.startsWith(CACHE_PREFIX) && cacheName !== currentCache && cacheName !== shareCache
}

// Current build's optional runtime assets (excluded from install-time
// BUILD_MANIFEST). Injected into dist/sw.js so activate-time cleanup spares
// unchanged ML chunks once a user opts in, while still sweeping stale hashes
// after a dependency upgrade.
export function selectOptionalAssets(files, base = '/') {
  const urls = files
    .filter((f) => EXCLUDE.some((re) => re.test(f)))
    .map((f) => `${base}${f}`)
  return [...new Set(urls)].sort(byCodeUnit)
}

// `base` is the deploy path ('/' at a root host, '/sable/' on GitHub Pages) —
// the same value Vite prepends to built asset URLs, so cached keys match what
// the browser actually requests.
export function selectPrecacheAssets(files, base = '/') {
  const urls = files
    .filter((f) => INCLUDE.some((re) => re.test(f)) && !EXCLUDE.some((re) => re.test(f)))
    .map((f) => `${base}${f}`)
  return [...new Set(urls)].sort(byCodeUnit)
}

// What the default sort already did for strings, spelled out so it reads as
// intended rather than as a forgotten compare function (SonarQube S2871).
function byCodeUnit(a, b) {
  if (a < b) return -1
  return a > b ? 1 : 0
}

// Only hashed build output under `<base>assets/` is safe to sweep: anything from
// an older build is unreachable (filenames are content-hashed). Everything else
// in the cache (shell, fonts, runtime-cached icons/images) and the active
// build's optional ML chunks stay.
export function isObsoleteAsset(pathname, manifest, base = '/', optionalAssets = []) {
  return (
    pathname.startsWith(`${base}assets/`) &&
    !manifest.includes(pathname) &&
    !optionalAssets.includes(pathname)
  )
}
