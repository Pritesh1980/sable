// Bump on ANY caching-behaviour change so the old cache is dropped on activate.
// v1 was cache-first for navigations, which served stale builds (and once a stale
// pre-auth bundle that skipped the login gate) after a deploy. v2 is network-first
// for navigations. v3 additionally runtime-caches Google Fonts so the app renders
// with its real typography offline. v4 precaches the built assets on install
// (manifest injected at build time), so the app works offline after a single
// visit. Routing logic mirrors src/sw/swStrategy.js (guarded by
// src/test/swStrategy.test.js); precache logic mirrors src/sw/precache.js
// (guarded by src/test/precache.test.js).
// v5 makes every cache key base-relative so the app works when served from a
// sub-path (GitHub Pages, /sable/) as well as from a root host.
// v6 also precaches the bounded shipped demo artwork for offline browsing.
// v7 bypasses private relay status and result responses even on same-origin hosts.
// v8 saves the page only on install, checked and together with the files it
// needs, so a sign-in or error page can't replace it (#320). Page logic mirrors
// src/sw/appPage.js (src/test/swOffline.test.js runs this file). Within v8,
// activate() was narrowed to delete only tattoo-* caches and spare
// OPTIONAL_ASSETS (#327); the stored format is unchanged, so no bump to v9 is
// needed (bumping would unnecessarily drop runtime-cached ML chunks).
const CACHE_PREFIX = 'tattoo-'
const CACHE_NAME = 'tattoo-v8'

// The path this SW is served from is the deploy base: '/sw.js' → '/',
// '/sable/sw.js' → '/sable/'. Deriving it here keeps this file correct at any
// base with no build-time rewrite; the precache plugin prefixes the injected
// manifest URLs with the same base.
const BASE = self.location.pathname.replace(/sw\.js$/, '')
const APP_SHELL = BASE + 'index.html'

// How long a page load waits for the host before the saved copy opens instead.
const PAGE_WAIT_MS = 3000

// Web Share Target: a share_target carrying files must POST, and a static host
// can't answer a POST — so this worker answers it, parks the image here, and
// redirects to a plain GET the SPA can render. User data, not a rebuildable
// asset bucket, so activate() below spares it. Mirrors src/sw/shareTarget.js
// (guarded by src/test/swShareTarget.test.js).
const SHARE_CACHE = 'sable-share-v1'
const SHARE_STASH = BASE + 'share-stash/latest'

// Filled by scripts/precachePlugin.js during `vite build`; empty in dev, where
// there is no hashed build output to precache.
const BUILD_MANIFEST = /* __PRECACHE_MANIFEST__ */ []

// Optional ML runtime assets from this build: never precached on install,
// but spared by activate-time assets/ cleanup until a future deploy changes
// their content hash. Runtime fetch caching stores same-origin
// transformers.web-*.js here on opt-in use; the bundled ort-wasm* file is only
// a local fallback (Transformers.js loads ORT from cdn.jsdelivr.net by default).
const OPTIONAL_ASSETS = /* __OPTIONAL_ASSETS__ */ []

// The one cross-origin exception we cache: Google Fonts CSS + woff2 files.
// Immutable/versioned and safe to serve stale; caching them makes fonts work
// offline after the first load.
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']

const isWebPage = (res) => (res.headers.get('content-type') || '').includes('text/html')

// Sable's own page, straight from the host. A host can answer with a sign-in or
// error page instead, sometimes with a 200, and that must never be saved as the
// app. Asked for as BASE, not index.html, which some hosts redirect.
function fetchAppPage() {
  return fetch(BASE, { cache: 'reload' }).then((res) =>
    res.text().then((html) => {
      const ours = !res.url || new URL(res.url).origin === self.location.origin
      if (!res.ok || !ours || !html.includes('<div id="root">')) {
        throw new Error('The host did not answer with the app')
      }
      return html
    })
  )
}

// The scripts and styles the page loads before it can show anything.
function pageAssets(html) {
  const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1])
  return [...new Set(urls)].filter(isCode)
}

const isCode = (url) => url.startsWith(BASE + 'assets/')

// One of the build's files, checked. A host set up for deep links answers for a
// file it doesn't have with the app's page and a 200.
function fetchFile(url) {
  return fetch(url).then((res) => {
    if (!res.ok || isWebPage(res)) throw new Error('The host does not have ' + url)
    return res
  })
}

self.addEventListener('install', (event) => {
  // Activate as soon as installed so a new deploy isn't stuck behind old tabs.
  self.skipWaiting()
  event.waitUntil(
    Promise.all([caches.open(CACHE_NAME), fetchAppPage()]).then(([cache, html]) => {
      // The page has to load this build's own scripts. Mid-deploy, a host can pair
      // this worker with the previous page. Failing here, or on any file below,
      // keeps the old worker and its complete copy; the browser tries again.
      const needed = pageAssets(html)
      if (!needed.length || !needed.every((url) => BUILD_MANIFEST.includes(url))) {
        throw new Error('The page and this worker are from different builds')
      }
      const save = (url) => fetchFile(url).then((res) => cache.put(url, res))
      // Every route's code has to arrive, or that route is blank offline. The
      // names carry a hash of the contents, so a file saved by the last release,
      // or by an update that was cut off, needn't be fetched again.
      const code = BUILD_MANIFEST.filter(isCode).map((url) =>
        cache.match(url, { ignoreVary: true }).then((saved) => saved || save(url))
      )
      return Promise.all(code)
        // Only now the page, so it never points at code that isn't here.
        .then(() =>
          Promise.all(
            [BASE, APP_SHELL].map((url) =>
              cache.put(url, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
            )
          )
        )
        // Icons, demo pictures and the 3D arm are most of the download. One
        // missing must not brick install.
        .then(() => Promise.allSettled(BUILD_MANIFEST.filter((url) => !isCode(url)).map(save)))
    })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // Only delete older Sable asset caches (`tattoo-*`). Spare SHARE_CACHE
            // (pending user share) and third-party caches like Transformers.js's
            // `transformers-cache` (~67 MB model weights). Mirrors isObsoleteCache
            // in src/sw/precache.js.
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME && k !== SHARE_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() =>
        // Sweep hashed /assets/ entries that are not in the current build's
        // manifest or optional runtime list — content-hashed filenames from
        // older builds are unreachable and would otherwise accumulate forever.
        // Mirrors isObsoleteAsset in src/sw/precache.js.
        caches.open(CACHE_NAME).then((cache) =>
          cache.keys().then((requests) =>
            Promise.all(
              requests
                .filter((req) => {
                  const path = new URL(req.url).pathname
                  return (
                    path.startsWith(BASE + 'assets/') &&
                    !BUILD_MANIFEST.includes(path) &&
                    !OPTIONAL_ASSETS.includes(path)
                  )
                })
                .map((req) => cache.delete(req))
            )
          )
        )
      )
      .then(() => self.clients.claim())
  )
})

// Offline, every SPA route opens this one page.
const savedPage = () =>
  caches
    .match(APP_SHELL, { ignoreVary: true })
    .then((saved) => saved || caches.match(BASE, { ignoreVary: true }))

// Network-first, so a deploy is never masked. The saved copy opens when the host
// can't be reached, is failing (5xx), or hasn't answered in full in time: a weak
// signal can accept a connection, or deliver the first bytes, and then say nothing
// for a minute. Any other answer is shown, including a sign-in page, but none is
// saved here: only install does that.
function openPage(request) {
  const host = fetch(request).then((res) =>
    // A redirect has no body the worker may read.
    res.type === 'opaqueredirect' ? res : res.clone().arrayBuffer().then(() => res)
  )
  const tooSlow = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS))
  return Promise.race([host, tooSlow])
    .catch(() => undefined)
    .then((res) => (res && res.status < 500 ? res : savedPage().then((saved) => saved || res || host)))
}

self.addEventListener('fetch', (event) => {
  const { request } = event

  // Must come before the non-GET bail-out below: the share arrives as a POST.
  // Same-origin only — a cross-origin POST that happens to share this pathname
  // (an API call from a controlled client) must not be hijacked, matching the
  // cross-origin bail-out the GET path already applies.
  const shareUrl = new URL(request.url)
  if (
    request.method === 'POST' &&
    shareUrl.origin === self.location.origin &&
    shareUrl.pathname === BASE + 'share'
  ) {
    event.respondWith(
      caches
        .open(SHARE_CACHE)
        // Clear first, unconditionally: an uncollected stash from an earlier
        // share must never be what the landing page picks up when this one
        // carries no image or fails to store.
        .then((cache) =>
          cache.delete(SHARE_STASH).then(() =>
            request.formData().then((form) => {
              const files = form.getAll('images')
              const image = files.find(
                (f) => f && typeof f.type === 'string' && f.type.startsWith('image/')
              )
              if (!image) return null
              return cache.put(
                SHARE_STASH,
                new Response(image, { headers: { 'Content-Type': image.type } })
              )
            })
          )
        )
        // Redirect either way: with nothing usable shared, the landing route
        // still opens intake ready for a paste rather than erroring.
        .catch(() => null)
        .then(() => Response.redirect(BASE + 'share?shared=1', 303))
    )
    return
  }

  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const isFont = FONT_HOSTS.includes(url.hostname)
  // Cross-origin (auth backend, per-user document store, signed image URLs) must
  // never be cached — bypass entirely. Google Fonts are the sole exception and
  // fall through to the cache-first block below.
  if (!isFont && url.origin !== self.location.origin) return

  // Private paid-job metadata and result bytes are never runtime-cached.
  if (url.pathname === '/v1/image-capabilities'
      || url.pathname === '/v1/image-jobs'
      || url.pathname.startsWith('/v1/image-jobs/')
      || url.pathname === BASE + 'v1/image-capabilities'
      || url.pathname === BASE + 'v1/image-jobs'
      || url.pathname.startsWith(BASE + 'v1/image-jobs/')) return

  const isNavigation = request.mode === 'navigate' || request.destination === 'document'

  if (isNavigation) {
    event.respondWith(openPage(request))
    return
  }

  // Static assets (hashed JS/CSS incl. the lazily split three.js chunk, icons,
  // bundled images) and Google Fonts (CSS + woff2): cache-first with a
  // background refresh so they stay fast, self-heal, and work offline.
  // ignoreVary: hosts (e.g. vite preview, some CDNs) send `Vary: Origin`, and
  // the page's crossorigin module scripts carry an Origin header while the
  // install-time precache fetches don't — without ignoreVary those precached
  // entries would never match and offline would break. Everything in this
  // cache is same-origin static or immutable font content, so URL identity
  // is sufficient.
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then((cached) => {
      const network = fetch(request)
        .then((res) => {
          // A host set up for deep links answers a missing file with the app's
          // page and a 200. Saved, it would stand in for the photo for good.
          if (res.ok && !isWebPage(res)) {
            const clone = res.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
          }
          return res
        })
        .catch(() => cached)
      return cached || network
    })
  )
})
