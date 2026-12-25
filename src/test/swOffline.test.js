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
const files = (build = 'one', base = '/') => [`${base}assets/index-${build}.js`, `${base}assets/lib-${build}.js`,
  `${base}assets/index-${build}.css`, `${base}assets/Gallery-${build}.js`, `${base}icons/icon.svg`]

const html = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
const file = (body = 'file') => new Response(body, { headers: { 'Content-Type': 'text/javascript' } })
const SIGN_IN = '<!doctype html><title>Sign in</title><form></form>'
// A browser hides where a navigation was redirected to: status 0, no body.
const redirectElsewhere = () => ({ type: 'opaqueredirect', status: 0, ok: false, redirected: false, clone() { return this } })

// A host serving one build of the app, whose page load can be made to misbehave.
function goodHost({ build = 'one', base = '/', onPage, missing = [] } = {}) {
  const host = {
    build,
    onPage,
    down: false,
    missing,
    answer: (request) => {
      if (host.down) throw new TypeError('Failed to fetch')
      if (files(host.build, base).includes(request.path)) {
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

  // An update can be cut off halfway on a bad signal. The page must not change
  // before the files it needs are here, or the next offline launch is blank.
  it('changes the saved page only after the files it needs are saved', async () => {
    const { sw, host } = await installed()
    host.build = 'two'
    host.missing = ['/assets/lib-two.js']
    const next = loadServiceWorker({ manifest: files('two'), host: (request) => host.answer(request) })
    await expect(next.install()).rejects.toThrow()
    expect(await next.saved('/')).toBeUndefined()
    expect(await sw.saved('/')).toBe(page('one'))
  })

  it('will not pair a page with files from a different build', async () => {
    const host = goodHost({ build: 'old' })
    const sw = loadServiceWorker({ manifest: files('new'), host: (request) => host.answer(request) })
    await expect(sw.install()).rejects.toThrow()
    expect(await sw.saved('/')).toBeUndefined()
  })

  it('still installs when a file the first page does not need is missing', async () => {
    const { sw, host } = await installed({ missing: ['/assets/Gallery-one.js', '/icons/icon.svg'] })
    host.down = true
    expect(await (await sw.openPage('/')).text()).toBe(page())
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
