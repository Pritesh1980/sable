import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { loadServiceWorker } from './swRuntime'
import { PAGE_WAIT_MS, isAppPage, pageAssets } from '../sw/appPage'

// What public/sw.js actually does when the host misbehaves (#320), run against
// a fake network. e2e/offlineHost.e2e.js repeats the important ones in a real
// browser.

const page = (build = 'one', base = '/') => `<!doctype html><html><head>
  <link rel="icon" href="${base}icons/icon.svg" />
  <script type="module" crossorigin src="${base}assets/index-${build}.js"></script>
  <link rel="modulepreload" crossorigin href="${base}assets/lib-${build}.js">
  <link rel="stylesheet" crossorigin href="${base}assets/index-${build}.css">
</head><body><div id="root"></div></body></html>`
// Every script and style the build made, plus the extras it also precaches.
const code = (build = 'one', base = '/') => [`${base}assets/index-${build}.js`, `${base}assets/lib-${build}.js`,
  `${base}assets/index-${build}.css`, `${base}assets/Gallery-${build}.js`]
const files = (build = 'one', base = '/') => [...code(build, base), `${base}icons/icon.svg`]

const html = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
const file = (body = 'file') => new Response(body, { headers: { 'Content-Type': 'text/javascript' } })
const SIGN_IN = '<!doctype html><title>Sign in</title><form></form>'
// A browser hides where a navigation was redirected to: status 0, no body.
const redirectElsewhere = () => ({ type: 'opaqueredirect', status: 0, ok: false, redirected: false, clone() { return this } })

// A host serving one build of the app, whose page load can be made to misbehave.
// `missing` files get a 404; `asPage` files get the app's page and a 200, which
// is how a host set up for deep links answers for a file it doesn't have.
function goodHost({ build = 'one', base = '/', onPage, missing = [], asPage = [] } = {}) {
  const host = {
    build,
    onPage,
    down: false,
    missing,
    asPage,
    answer: (request) => {
      if (host.down) throw new TypeError('Failed to fetch')
      if (files(host.build, base).includes(request.path) && !host.asPage.includes(request.path)) {
        return host.missing.includes(request.path) ? html('Not found', 404) : file(request.path)
      }
      if (request.mode === 'navigate' && host.onPage) return host.onPage(request)
      return html(page(host.build, base))
    },
  }
  return host
}

async function installed({ base = '/', ...options } = {}) {
  const host = goodHost({ base, ...options })
  const sw = loadServiceWorker({ base, manifest: files(host.build, base), host: (request) => host.answer(request) })
  await sw.install()
  await sw.activate()
  return { sw, host }
}

afterEach(() => { vi.useRealTimers() })

describe('which page may become the offline copy', () => {
  it('knows its own page from a sign-in page', () => {
    expect(isAppPage(page())).toBe(true)
    expect(isAppPage(SIGN_IN)).toBe(false)
    expect(isAppPage(readFileSync(join(process.cwd(), 'index.html'), 'utf8'))).toBe(true)
  })

  it('lists the files a page needs before it can start', () => {
    expect(pageAssets(page('one', '/sable/'), '/sable/')).toEqual([
      '/sable/assets/index-one.js', '/sable/assets/lib-one.js', '/sable/assets/index-one.css',
    ])
  })
})

describe('installing', () => {
  it('saves the page for any route, at the root and under a sub-path', async () => {
    for (const base of ['/', '/sable/']) {
      const { sw, host } = await installed({ base })
      host.down = true
      expect(await (await sw.openPage(`${base}gallery`)).text()).toBe(page('one', base))
    }
  })

  // Cloudflare's static hosting does this by default. A browser refuses to use
  // a saved response that was redirected, so /index.html must not be asked for.
  it('never asks for index.html by name, which some hosts redirect', async () => {
    const { sw } = await installed()
    expect(sw.requests.map((request) => new URL(request.url).pathname)).not.toContain('/index.html')
    expect(await sw.saved('/index.html')).toBe(page())
  })

  it('asks the host for the page, not the browser\'s own HTTP cache', async () => {
    const { sw } = await installed()
    const pageRequest = sw.requests.find((request) => new URL(request.url).pathname === '/')
    expect(pageRequest.cache).toBe('reload')
  })

  it.each([
    ['a sign-in page', () => html(SIGN_IN)],
    ['another React app\'s page', () => html('<div id="root"></div><script src="/login.js"></script>')],
    ['an error page', () => html('Unavailable', 503)],
    ['a page from another address', () => Object.defineProperty(html(page()), 'url', { value: 'https://login.example/' })],
  ])('will not install from %s, and keeps the copy it had', async (_, answer) => {
    const { sw, host } = await installed()
    const before = await sw.saved('/')
    const normal = host.answer
    host.answer = (request) => (request.path === '/' ? answer() : normal(request))
    await expect(sw.install()).rejects.toThrow()
    expect(await sw.saved('/')).toBe(before)
  })

  // An update can be cut off halfway on a bad signal. Releases share one cache,
  // so the copy from before has to survive in it, whole: the page and every
  // route's code, or the next offline launch is blank.
  it.each([
    ['is missing', { missing: ['/assets/lib-two.js'] }],
    ['is answered with the app\'s page', { asPage: ['/assets/lib-two.js'] }],
    ['belongs to another route and is missing', { missing: ['/assets/Gallery-two.js'] }],
  ])('keeps the old copy whole when a file in the update %s', async (_, fault) => {
    const { sw, host } = await installed()
    Object.assign(host, { build: 'two', ...fault })
    const next = loadServiceWorker({ manifest: files('two'), host: (request) => host.answer(request), caches: sw.caches })
    await expect(next.install()).rejects.toThrow()
    host.down = true
    expect(await (await sw.openPage('/gallery')).text()).toBe(page('one'))
    for (const path of code('one')) expect(await (await sw.getAsset(path, 'script')).text()).toBe(path)
  })

  it('finishes the update next time, fetching only what it still needs', async () => {
    const { sw, host } = await installed()
    Object.assign(host, { build: 'two', missing: ['/assets/Gallery-two.js'] })
    const next = loadServiceWorker({ manifest: files('two'), host: (request) => host.answer(request), caches: sw.caches })
    await expect(next.install()).rejects.toThrow()
    host.missing = []
    next.requests.length = 0
    await next.install()
    await next.activate()
    const asked = next.requests.map((request) => new URL(request.url).pathname).filter((path) => path.startsWith('/assets/'))
    expect(asked).toEqual(['/assets/Gallery-two.js'])
    host.down = true
    expect(await (await next.openPage('/gallery')).text()).toBe(page('two'))
    for (const path of code('two')) expect(await (await next.getAsset(path, 'script')).text()).toBe(path)
    expect(await next.saved('/assets/index-one.js')).toBeUndefined()
  })

  it('will not pair a page with files from a different build', async () => {
    const host = goodHost({ build: 'old' })
    const sw = loadServiceWorker({ manifest: files('new'), host: (request) => host.answer(request) })
    await expect(sw.install()).rejects.toThrow()
    expect(await sw.saved('/')).toBeUndefined()
  })

  it('still installs without an extra, such as an icon or a demo picture', async () => {
    for (const fault of [{ missing: ['/icons/icon.svg'] }, { asPage: ['/icons/icon.svg'] }]) {
      const { sw, host } = await installed(fault)
      host.down = true
      expect(await (await sw.openPage('/')).text()).toBe(page())
      expect(await sw.saved('/icons/icon.svg')).toBeUndefined()
    }
  })

  // Extras are the bulk of the download. A phone put to sleep while they arrive
  // should already have a working copy.
  it('saves the page before the extras', async () => {
    const host = goodHost()
    const sw = loadServiceWorker({
      manifest: files(),
      host: (request) => (request.path.startsWith('/icons/') ? new Promise(() => {}) : host.answer(request)),
    })
    void sw.install()
    await vi.waitFor(async () => expect(await sw.saved('/')).toBe(page()))
  })
})

describe('opening a page', () => {
  it('shows the host\'s answer when there is one, so a deploy is never masked', async () => {
    const { sw, host } = await installed()
    host.build = 'two'
    expect(await (await sw.openPage('/')).text()).toBe(page('two'))
  })

  it.each([
    ['a sign-in page', () => html(SIGN_IN)],
    ['a redirect to a sign-in page', redirectElsewhere],
    ['a 401', () => html('Sign in first', 401)],
    ['a 404 page', () => html('Not here', 404)],
    ['a newer page whose files are not saved yet', () => html(page('two'))],
  ])('passes on %s but does not save it', async (_, answer) => {
    const { sw, host } = await installed()
    host.onPage = answer
    const shown = await sw.openPage('/gallery')
    expect(shown.status).toBe(answer().status)
    host.down = true
    expect(await (await sw.openPage('/gallery')).text()).toBe(page())
  })

  it('opens the saved copy when the host cannot be reached', async () => {
    const { sw, host } = await installed()
    host.down = true
    expect(await (await sw.openPage('/concepts')).text()).toBe(page())
  })

  it('opens the saved copy when the host is failing', async () => {
    const { sw, host } = await installed()
    host.onPage = () => html('Bad gateway', 502)
    expect(await (await sw.openPage('/')).text()).toBe(page())
  })

  it('shows the host\'s error when there is no saved copy', async () => {
    const sw = loadServiceWorker({ host: () => html('Bad gateway', 502) })
    expect((await sw.openPage('/')).status).toBe(502)
  })

  it('opens the saved copy when the host is too slow', async () => {
    const { sw, host } = await installed()
    vi.useFakeTimers()
    host.onPage = () => new Promise(() => {})
    const opened = vi.fn()
    const answer = sw.openPage('/').then(async (response) => opened(await response.text()))
    await vi.advanceTimersByTimeAsync(PAGE_WAIT_MS - 1)
    expect(opened).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await answer
    expect(opened).toHaveBeenCalledWith(page())
  })

  // The first bytes can get through a weak signal and the rest never arrive.
  it('opens the saved copy when the answer starts and then stalls', async () => {
    const { sw, host } = await installed()
    vi.useFakeTimers()
    host.onPage = () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('<!doctype html>')) },
    }), { headers: { 'Content-Type': 'text/html' } })
    const answer = sw.openPage('/')
    await vi.advanceTimersByTimeAsync(PAGE_WAIT_MS)
    expect(await (await answer).text()).toBe(page())
  })

  it('keeps waiting for a slow host when there is no saved copy', async () => {
    vi.useFakeTimers()
    let reply
    const sw = loadServiceWorker({ host: () => new Promise((resolve) => { reply = resolve }) })
    const answer = sw.openPage('/')
    await vi.advanceTimersByTimeAsync(PAGE_WAIT_MS * 3)
    reply(html(page()))
    expect(await (await answer).text()).toBe(page())
  })

  it('ignores a slow answer that fails after the saved copy has opened', async () => {
    const { sw, host } = await installed()
    vi.useFakeTimers()
    let fail
    host.onPage = () => new Promise((_, reject) => { fail = reject })
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const answer = sw.openPage('/')
    await vi.advanceTimersByTimeAsync(PAGE_WAIT_MS)
    expect(await (await answer).text()).toBe(page())
    fail(new TypeError('timed out'))
    vi.useRealTimers()
    await new Promise((resolve) => setTimeout(resolve, 0))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })
})

describe('photos and scripts', () => {
  // Hosts set up for deep links answer a missing file with the app's page and a 200.
  it('never saves a web page in place of a photo', async () => {
    const { sw, host } = await installed()
    await sw.getAsset('/images/artists/moth/1.jpg')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(await sw.saved('/images/artists/moth/1.jpg')).toBeUndefined()
    const normal = host.answer
    host.answer = (request) => (request.path.endsWith('1.jpg') ? new Response('ink', { headers: { 'Content-Type': 'image/jpeg' } }) : normal(request))
    await sw.getAsset('/images/artists/moth/1.jpg')
    await vi.waitFor(async () => expect(await sw.saved('/images/artists/moth/1.jpg')).toBe('ink'))
  })
})

describe('preserving ML caches across deploys', () => {
  it('deletes old tattoo-* caches while preserving share and transformers-cache buckets', async () => {
    const host = goodHost()
    const sw = loadServiceWorker({ manifest: files(host.build), host: (request) => host.answer(request) })
    const oldCache = await sw.caches.open('tattoo-v7')
    await oldCache.put('/assets/old.js', file('old'))
    const shareCache = await sw.caches.open('sable-share-v1')
    await shareCache.put('/share-stash/latest', new Response('img', { headers: { 'Content-Type': 'image/png' } }))
    const mlCache = await sw.caches.open('transformers-cache')
    await mlCache.put('https://huggingface.co/model.onnx', file('weights'))

    await sw.install()
    await sw.activate()

    expect(await sw.caches.keys()).toEqual(expect.arrayContaining(['tattoo-v8', 'sable-share-v1', 'transformers-cache']))
    expect(await sw.caches.keys()).not.toContain('tattoo-v7')
    expect(await (await shareCache.match('/share-stash/latest')).text()).toBe('img')
    expect(await (await mlCache.match('https://huggingface.co/model.onnx')).text()).toBe('weights')
  })

  it('never precaches OPTIONAL_ASSETS on install, spares current hashes on activate, and sweeps stale hashes', async () => {
    const host = goodHost()
    const optionalAssets = ['/assets/transformers.web-NEW.js', '/assets/ort-wasm-NEW.wasm']
    const sw = loadServiceWorker({
      manifest: files(host.build),
      optionalAssets,
      host: (request) => host.answer(request),
    })

    // Run install on an empty cache so cache-hit-before-fetch cannot mask a regression.
    await sw.install()
    const activeCache = await sw.caches.open('tattoo-v8')
    const fetchedPaths = sw.requests.map((request) => new URL(request.url).pathname)
    expect(fetchedPaths).not.toContain('/assets/transformers.web-NEW.js')
    expect(fetchedPaths).not.toContain('/assets/ort-wasm-NEW.wasm')
    expect(await activeCache.match('/assets/transformers.web-NEW.js')).toBeUndefined()
    expect(await activeCache.match('/assets/ort-wasm-NEW.wasm')).toBeUndefined()

    await activeCache.put('/assets/index-OLD.js', file('old-app'))
    await activeCache.put('/assets/transformers.web-OLD.js', file('old-ml'))
    await activeCache.put('/assets/transformers.web-NEW.js', file('new-ml'))
    await activeCache.put('/assets/ort-wasm-NEW.wasm', file('new-wasm'))

    await sw.activate()
    expect(await activeCache.match('/assets/index-OLD.js')).toBeUndefined()
    expect(await activeCache.match('/assets/transformers.web-OLD.js')).toBeUndefined()
    expect(await (await activeCache.match('/assets/transformers.web-NEW.js')).text()).toBe('new-ml')
    expect(await (await activeCache.match('/assets/ort-wasm-NEW.wasm')).text()).toBe('new-wasm')
  })

  it('spares current OPTIONAL_ASSETS and sweeps stale hashes under /sable/ subpath', async () => {
    const host = goodHost({ base: '/sable/' })
    const sw = loadServiceWorker({
      base: '/sable/',
      manifest: files(host.build, '/sable/'),
      optionalAssets: ['/sable/assets/transformers.web-NEW.js'],
      host: (request) => host.answer(request),
    })

    await sw.install()
    const activeCache = await sw.caches.open('tattoo-v8')
    expect(sw.requests.map((request) => new URL(request.url).pathname)).not.toContain('/sable/assets/transformers.web-NEW.js')
    expect(await activeCache.match('/sable/assets/transformers.web-NEW.js')).toBeUndefined()

    await activeCache.put('/sable/assets/transformers.web-OLD.js', file('old-ml'))
    await activeCache.put('/sable/assets/transformers.web-NEW.js', file('new-ml'))

    await sw.activate()
    expect(await activeCache.match('/sable/assets/transformers.web-OLD.js')).toBeUndefined()
    expect(await (await activeCache.match('/sable/assets/transformers.web-NEW.js')).text()).toBe('new-ml')
  })
})

describe('public/sw.js mirrors src/sw/appPage.js', () => {
  const source = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8')

  it('waits the same time', () => {
    expect(source).toMatch(new RegExp(`const PAGE_WAIT_MS = ${PAGE_WAIT_MS}\\b`))
  })

  it('starts a fresh cache, because what it caches has changed', () => {
    const version = Number(source.match(/const CACHE_NAME = 'tattoo-v(\d+)'/)[1])
    expect(version).toBeGreaterThanOrEqual(8)
  })
})
