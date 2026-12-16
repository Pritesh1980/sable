import { test as base, expect } from '@playwright/test'

// Shared setup for the browser suite. Every test starts from the fictional
// ?demo=1 dataset on the local backend (see src/data/demoSeed.js), so nothing
// here can reach a real account.
//
// Google Fonts are deliberately left live, not stubbed: the layout checks must
// measure the typeface a phone actually renders, and a fallback font would be
// measuring a different page.

// A finished concept whose image is a committed legacy demo SVG. Static paths
// are not blob keys, so the concepts codec displays them as-is.
export const DEMO_CONCEPT = {
  id: 'e2e-concept-1',
  prompt: 'Moth over a crescent moon',
  imageUrl: '/images/demo/vesper_noctis/1.svg',
  response: '',
  tags: ['dark-fantasy'],
  createdAt: '2026-09-01T10:00:00.000Z',
  updatedAt: '2026-09-01T10:00:00.000Z',
  // A saved result: the 3D print and try-on actions hang off results.
  variants: [
    {
      id: 'e2e-variant-1',
      title: 'Moth line study',
      imageUrl: '/images/demo/vesper_noctis/1.svg',
      provider: 'chatgpt',
      isBest: true,
      createdAt: '2026-09-01T10:05:00.000Z',
    },
  ],
}

export const SECOND_CONCEPT = {
  ...DEMO_CONCEPT,
  id: 'e2e-concept-2',
  prompt: 'Fern spiral with seed heads',
  imageUrl: '/images/demo/mora.blackfern/1.svg',
  tags: ['fine-line'],
  createdAt: '2026-09-02T10:00:00.000Z',
  variants: [],
}

// Seed on the first page. Offline tests can wait here for worker control
// before doing any more navigation.
export async function seedDemo(page, { concepts, storage = {} } = {}) {
  await page.goto('?demo=1')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tattoo_local_session'))).not.toBeNull()
  await page.evaluate(({ concepts, storage }) => {
    localStorage.setItem('tattoo_demo_intro_dismissed', '1')
    if (concepts) {
      localStorage.setItem('tattoo_concepts', JSON.stringify(concepts))
      localStorage.setItem('tattoo_remote_concepts', JSON.stringify(concepts))
    }
    for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
  }, { concepts, storage })
}

// The target page reads any additional fixture state on a clean boot.
export async function openDemo(page, path = '/', options) {
  await seedDemo(page, options)
  await page.goto(path)
}

// Real touch input through the DevTools protocol. Playwright's touchscreen
// only taps; swipes and pinches need raw touch points, which Chromium turns
// into the same pointer events (pointerType 'touch') an iPhone produces. One
// session per gesture: a session tracks the touch in progress, so a fresh one
// mid-gesture rejects the move ("Must send a TouchStart first").
async function gesture(page, start, end, steps) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map(([x, y], id) => ({ x, y, id })),
  })
  try {
    await send('touchStart', start)
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps
      await send('touchMove', start.map(([x, y], k) => [x + (end[k][0] - x) * t, y + (end[k][1] - y) * t]))
    }
    await send('touchEnd', [])
  } finally {
    await cdp.detach()
  }
}

// One finger from `from` to `to` in small steps, like a real flick.
export const swipe = (page, from, to, steps = 8) => gesture(page, [from], [to], steps)

// Two fingers moving from `start` to `end` pairs — a pinch, spread or twist.
export const twoFinger = (page, start, end, steps = 8) => gesture(page, start, end, steps)

// The centre of the viewport, where a full-screen viewer's image sits.
export function centre(page) {
  const { width, height } = page.viewportSize()
  return [width / 2, height / 2]
}

// Is `locator` the thing actually painted on top at its own centre? A drawer
// that renders *under* a z-[60] viewer is present, visible and clickable to
// Playwright's actionability checks in some layouts, yet a real finger lands
// on the viewer. elementFromPoint is what the finger sees.
export async function isOnTop(locator) {
  await locator.scrollIntoViewIfNeeded()
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 200))
    return el.contains(hit)
  })
}

// From the Concepts wall to DEMO_CONCEPT's saved result, expanded so its
// Make STL / Try on skin actions show: viewer → controls → results → expand.
// Open a concept from the wall and wait for its viewer. It opens through the
// URL (?concept=, #171), a render after the click, so a tap sent straight away
// can land on the wall underneath instead.
export async function openConceptViewer(page, name) {
  await page.getByRole('figure', { name }).click()
  await expect(page.getByRole('dialog', { name: /^Concept: / })).toBeVisible()
}

export async function openResult(page) {
  await openConceptViewer(page, /Moth over/)
  await page.touchscreen.tap(...centre(page))
  await page.getByRole('button', { name: 'Variants & STL export' }).tap()
  await page.getByRole('button', { name: /^Expand Moth line study/ }).tap()
}

// Brief → the demo idea that has a reference photo, open in the idea editor.
export async function openIdeaWithPhoto(page) {
  await openDemo(page, '/brief')
  const title = await page.evaluate(() => JSON.parse(localStorage.getItem('tattoo_ideas') || '[]')
    .find((idea) => idea.images?.length)?.title)
  expect(title).toBeTruthy()
  await page.getByText(title).first().click()
  await expect(page.getByRole('button', { name: 'Remove photo' })).toBeAttached()
}

// Seed away from the running app so its sync cannot overwrite the fixture.
export async function openBriefCardFixture(page, { base = '/', missing = false } = {}) {
  await openDemo(page, base + 'brief')
  await page.goto(base + 'manifest.json')
  await page.evaluate(({ missing }) => {
    const user = JSON.parse(localStorage.getItem('tattoo_local_session')).user
    const refs = [
      'mora.blackfern/fern-v4.webp', 'mora.blackfern/grasses-v4.webp',
      'mora.blackfern/magnolia-v4.webp', 'vesper_noctis/1.svg',
      'vesper_noctis/2.svg', 'vesper_noctis/3.svg',
    ].map((path, index) => ({ url: 'images/demo/' + path, note: 'Reference ' + (index + 1) }))
    if (missing) refs.unshift({ url: 'images/demo/missing-card.png', note: 'Unavailable' },
      { url: 'https://example.com/external.jpg', note: 'External' })
    const rows = [{ id: 'card-fixture', title: 'Card arrangement study', description: 'Keep breathing room.',
      tags: ['fine-line'], placement: 'forearm', images: refs, linkedArtists: [], status: 'idea',
      updatedAt: '2026-11-11T10:00:00.000Z' }]
    localStorage.setItem('tattoo_ideas', JSON.stringify(rows))
    localStorage.setItem(`tattoo_remote_${user.id}_ideas`, JSON.stringify(rows))
  }, { missing })
  await page.goto(base + 'brief')
  await page.getByText('Card arrangement study', { exact: true }).click()
}

// #204: distinct committed fictional images make wrong-variant copying visible.
export async function openConceptIdeaFixture(page, { base = '/' } = {}) {
  await openDemo(page, base + 'concepts')
  await page.goto(base + 'manifest.json')
  await page.evaluate(() => {
    const user = JSON.parse(localStorage.getItem('tattoo_local_session')).user
    const concepts = [{ id: 'idea-bridge-concept', prompt: 'Moonlit temple study',
      imageUrl: 'images/demo/hexen_atlas/samurai-v4.webp', tags: ['blackwork'], response: 'Original composition',
      variants: [
        { id: 'best', title: 'Best study', isBest: true, imageUrl: 'images/demo/hexen_atlas/koi-v4.webp' },
        { id: 'arm', title: '3D arm preview', isBest: false, imageUrl: 'images/demo/hexen_atlas/temple-v4.webp',
          notes: 'Leave room around the wrist', response: 'Chosen arm placement', provider: 'other' },
      ], createdAt: '2026-11-11T10:00:00.000Z', updatedAt: '2026-11-11T10:00:00.000Z' }]
    const ideas = [{ id: 'existing-bridge-idea', title: 'Existing forearm plan', description: 'Keep this description', tags: ['fine-line'],
      images: [{ url: 'images/demo/vesper_noctis/1.svg', note: 'Existing reference', briefCrop: { x: 1, y: 0, zoom: 2 } }],
      linkedArtists: [], placement: 'forearm', status: 'idea', updatedAt: '2026-11-11T10:00:00.000Z' }]
    for (const [name, rows] of [['concepts', concepts], ['ideas', ideas]]) {
      localStorage.setItem(`tattoo_${name}`, JSON.stringify(rows))
      localStorage.setItem(`tattoo_remote_${user.id}_${name}`, JSON.stringify(rows))
    }
  })
  await page.goto(base + 'concepts')
  await openConceptViewer(page, /Moonlit temple study/)
}

export async function openConceptIdeaVariant(page) {
  await page.touchscreen.tap(...centre(page))
  await page.getByRole('button', { name: 'Variants & STL export' }).tap()
  await page.getByRole('button', { name: /^Expand 3D arm preview/ }).tap()
  await page.getByRole('button', { name: 'Use in idea: 3D arm preview' }).tap()
  await expect(page.getByRole('dialog', { name: 'Use in idea', exact: true })).toBeVisible()
}

export const opacity = (locator) => locator.evaluate((el) => getComputedStyle(el).opacity)

export async function waitForWorkerControl(page) {
  await expect.poll(() => page.evaluate(async () => {
    const workers = navigator.serviceWorker
    if (workers.controller) return 'controlled'
    const registration = await workers.getRegistration()
    return registration?.installing?.state ?? registration?.waiting?.state
      ?? registration?.active?.state ?? 'unregistered'
  }), {
    message: 'service worker never took control of the first demo page',
    timeout: 15_000,
  }).toBe('controlled')
}

// The installed app must start with no network: the service worker serves the
// cached shell for any route and cached assets for the rest. Call from a test
// that allows service workers (the config blocks them by default, so a stale
// cache can't mask a change). `routes` are relative to the page's base URL.
export async function expectWorksOffline(page, routes) {
  await waitForWorkerControl(page)
  await page.context().setOffline(true)
  try {
    for (const route of routes) {
      await page.goto(route)
      await expect(page.locator('#root')).not.toBeEmpty()
      await expect(page.getByRole('link', { name: 'Artists' }).or(page.getByRole('button', { name: 'Artists' })).first()).toBeVisible()
    }
    // Lazy <img> elements below the fold are not complete until scrolled into
    // view, even when cached. Request every shipped demo image directly while
    // offline to prove the cache has both responsive sizes.
    const { count, broken } = await page.evaluate(async () => {
      const artists = JSON.parse(localStorage.getItem('tattoo_artists_meta') || '[]')
      const full = artists.flatMap((artist) => artist.images || [])
        .filter((src) => src.startsWith('images/demo/') && src.endsWith('.webp'))
      const base = new URL(navigator.serviceWorker.controller.scriptURL).pathname.replace(/sw\.js$/, '')
      const paths = full.flatMap((src) => [src, src.replace(/\.webp$/, '-thumb.webp')])
      const results = await Promise.all(paths.map(async (src) => {
        const url = new URL(src, location.origin + base).href
        try { return (await fetch(url)).ok ? null : url } catch { return url }
      }))
      return { count: full.length, broken: results.filter(Boolean) }
    })
    if (await page.evaluate(() => localStorage.getItem('tattoo_demo_seed_version') !== null)) {
      expect(count).toBe(18)
    }
    expect(broken).toEqual([])
  } finally {
    await page.context().setOffline(false)
  }
}

// Fail the test on any uncaught page error: a crash that React swallows into a
// blank screen would otherwise surface only as a confusing locator timeout.
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = []
    page.on('pageerror', (err) => errors.push(err))
    await use(page)
    expect(errors, errors.map((e) => e.stack).join('\n\n')).toEqual([])
  },
})

export { expect }
