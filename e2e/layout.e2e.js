import { test, expect, openDemo, openIdeaWithPhoto, DEMO_CONCEPT } from './fixtures'

// No page may be wider than the phone it's on. A single overflowing row lets
// the whole page pan sideways on iPhone, and jsdom can't see it (no layout),
// so this is the only guard. Found twice by hand before this suite existed:
// Concepts at 444px and Gallery at 438px on a 390px screen (#96).

const ROUTES = [
  '/',
  '/plan',
  '/gallery',
  '/gallery?mode=manage',
  '/brief',
  '/brief?tab=boards',
  '/conventions',
  '/studios',
  '/concepts',
  '/settings',
  '/help',
]

// 440 is the owner's phone (iPhone 17 Pro Max, 440 x 956).
const WIDTHS = [320, 375, 390, 414, 440]

test('a returning demo resets to six favourites without resurrecting extra entries', async ({ page }) => {
  await openDemo(page, '/gallery')
  await page.evaluate(() => {
    const userId = JSON.parse(localStorage.getItem('tattoo_local_session')).user.id
    const rows = [...JSON.parse(localStorage.getItem('tattoo_artists_meta')),
      { id: 'extra-demo-artist', handle: 'extra-demo-artist', rank: 7, images: [] }]
    for (const key of ['tattoo_artists_meta', `tattoo_remote_${userId}_artistsMeta`]) localStorage.setItem(key, JSON.stringify(rows))
    localStorage.setItem('tattoo_demo_seed_version', '4')
  })
  for (let pass = 0; pass < 2; pass += 1) {
    await page.reload()
    await expect(page.getByRole('main').getByRole('button', { name: 'Open Vesper Ash' }).first()).toBeVisible()
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('tattoo_artists_meta')).map((artist) => artist.id))).toEqual([
      'vesper_noctis', 'ashgrove.tattoo', 'hexen_atlas', 'lekhani.ink', 'mora.blackfern', 'ferrum_line',
    ])
  }
})

// Wider than the viewport, reported with the elements that poke out so a
// failure names its culprit instead of just a number.
async function overflow(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const culprits = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.right > width + 1
      })
      // Keep the outermost offenders; their children are just along for the ride.
      .filter((el, _, all) => !all.some((other) => other !== el && other.contains(el)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)} → ${Math.round(el.getBoundingClientRect().right)}px`)
    return { width, scrollWidth: document.documentElement.scrollWidth, culprits }
  })
}

async function settle(page) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#root')).not.toBeEmpty()
}

// On Artists the filter bar owns the top edge (it sticks under the app nav
// where the nav is at the top, `md` up, #220). The Top 5 strip belongs to the
// wall below it: it must sit under the bar at rest and scroll away rather than
// stick behind it (#161).
for (const width of [390, 1024]) {
  test.describe(`Top 5 strip at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 } })

    test('sits under the filter bar and scrolls away with the wall', async ({ page }) => {
      await openDemo(page, '/gallery')
      await settle(page)
      const strip = page.getByRole('region', { name: 'Your top five' })
      await expect(strip).toBeVisible()
      const bar = page.getByRole('button', { name: 'Wall view' }).locator('xpath=ancestor::div[contains(@class,"sticky")][1]')
      const [b, s] = await Promise.all([bar.boundingBox(), strip.boundingBox()])
      expect(s.y).toBeGreaterThanOrEqual(b.y + b.height - 1)
      await page.evaluate(() => window.scrollTo(0, 900))
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      // The bar stays reachable; the strip has moved off under it.
      await expect(bar).toBeInViewport()
      await expect(strip).not.toBeInViewport()
    })
  })
}

// The alpha of the fixed layer a full-screen editor's "← Back" sits on. A
// translucent one let the list behind read through the form (#161).
function editorAlpha(back) {
  return back.evaluate((el) => {
    let node = el
    while (node && getComputedStyle(node).position !== 'fixed') node = node.parentElement
    // Opaque computes as `rgb(r, g, b)`: only a fourth component, or one after
    // a slash in the newer colour syntaxes, is an alpha.
    const colour = getComputedStyle(node).backgroundColor
    const rgba = colour.match(/^rgba?\(([^)]*)\)$/)
    if (rgba) {
      const parts = rgba[1].split(',')
      return parts.length === 4 ? Number(parts[3]) : 1
    }
    const slash = colour.match(/\/\s*([\d.]+)(%?)\s*\)$/)
    if (!slash) return 1
    return slash[2] ? Number(slash[1]) / 100 : Number(slash[1])
  })
}

test('the idea editor hides the list behind it', async ({ page }) => {
  await openIdeaWithPhoto(page)
  expect(await editorAlpha(page.getByRole('button', { name: '← Back' }).first())).toBe(1)
})

test('the board editor hides the list behind it', async ({ page }) => {
  await openDemo(page, '/brief?tab=boards')
  await page.getByRole('button', { name: 'New board', exact: true }).click()
  expect(await editorAlpha(page.getByRole('button', { name: '← Back' }).first())).toBe(1)
})

// 44px ▲/▼ side by side left a benched name about 30px wide at 320px (#161
// review). On a narrow screen, or with A+, the controls wrap below the name.
test.describe('ranking board at 320px with A+', () => {
  test.use({ viewport: { width: 320, height: 800 } })

  test('keeps every artist name readable', async ({ page }) => {
    await openDemo(page, '/gallery', { storage: { tattoo_font: 'large' } })
    await settle(page)
    await page.getByRole('button', { name: 'Reorder top 5' }).click()
    const board = page.getByRole('dialog', { name: 'Rank artists' })
    await expect(board).toBeVisible()
    const widths = await board.getByTestId('rank-board-row').evaluateAll((rows) => rows.map((row) => {
      const name = row.querySelector('.truncate').getBoundingClientRect()
      return { name: Math.round(name.width), right: Math.round(row.getBoundingClientRect().right) }
    }))
    expect(widths.length).toBeGreaterThan(5)
    for (const { name, right } of widths) {
      expect(name).toBeGreaterThanOrEqual(76)
      expect(right).toBeLessThanOrEqual(320)
    }
  })
})

for (const width of WIDTHS) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } })

    test('artists controls fit without colliding', async ({ page }) => {
      await openDemo(page, '/gallery')
      await settle(page)
      // The app nav (four places and More) plus the page's own + Add button.
      const nav = page.getByRole('navigation', { name: 'Main' })
      const add = page.getByRole('main').getByRole('button', { name: '+ Add', exact: true })
      const links = nav.getByRole('link')
      await expect(links).toHaveCount(4)
      const controls = [0, 1, 2, 3].map((i) => links.nth(i))
        .concat(nav.getByRole('button', { name: 'More' }), add)
      const bounds = await Promise.all(controls.map((control) => control.boundingBox()))
      for (const box of bounds) {
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
        expect(box.height).toBeGreaterThanOrEqual(44)
      }
      for (let i = 0; i < bounds.length; i += 1) {
        for (let j = i + 1; j < bounds.length; j += 1) {
          const a = bounds[i], b = bounds[j]
          expect(a.x + a.width <= b.x || b.x + b.width <= a.x ||
            a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
        }
      }
      await add.click()
      await expect(page.getByRole('dialog', { name: 'Add an artist' })).toBeVisible()
    })

    test('gallery labels fit in one continuous two-column phone grid', async ({ page }) => {
      await openDemo(page, '/gallery')
      await page.getByRole('button', { name: 'Grid view', exact: true }).click()
      await settle(page)
      const cards = page.getByRole('button', { name: 'Vesper Ash', exact: true }).locator('..')
      const first = await cards.boundingBox()
      expect(first.width).toBeGreaterThan(width * 0.4)
      const third = await page.getByRole('button', { name: '@hexen_atlas', exact: true }).locator('..').boundingBox()
      const fourth = await page.getByRole('button', { name: 'Asha Lekhani', exact: true }).locator('..').boundingBox()
      expect(Math.abs(third.y - fourth.y)).toBeLessThan(2)
      await cards.locator('p').nth(0).evaluate((label) => { label.textContent = 'An Exceptionally Long Artist Name' })
      await cards.locator('p').nth(1).evaluate((label) => { label.textContent = '@an.exceptionally.long.handle' })
      expect(await cards.locator('p').evaluateAll((labels) => labels.every((label) => {
        const box = label.getBoundingClientRect()
        const card = label.closest('[role="presentation"]').getBoundingClientRect()
        return label.scrollWidth <= label.clientWidth + 1 && box.left >= card.left && box.right <= card.right
          && box.top >= card.top && box.bottom <= card.bottom
      }))).toBe(true)
    })

    test('no route is wider than the screen', async ({ page }) => {
      await openDemo(page, '/', { concepts: [DEMO_CONCEPT] })
      const failures = []
      for (const route of ROUTES) {
        await page.goto(route)
        await settle(page)
        const { scrollWidth, culprits } = await overflow(page)
        if (scrollWidth > width) failures.push(`${route}: ${scrollWidth}px\n    ${culprits.join('\n    ')}`)
      }
      expect(failures, failures.join('\n')).toEqual([])
    })

    test('every gallery view fits the screen', async ({ page }) => {
      await openDemo(page, '/gallery')
      await settle(page)
      const failures = []
      for (const view of ['Filmstrip view', 'Compare artists', 'Grid view', 'Wall view']) {
        await page.getByRole('button', { name: view }).click()
        await page.waitForLoadState('networkidle')
        const { scrollWidth, culprits } = await overflow(page)
        if (scrollWidth > width) failures.push(`${view}: ${scrollWidth}px\n    ${culprits.join('\n    ')}`)
      }
      expect(failures, failures.join('\n')).toEqual([])
    })
  })
}

// A wide artist count can spill into the card padding while the page still fits.
test('Radar artist counts fit inside their toggle at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await openDemo(page, '/conventions')
  const card = page.locator('#convention-big-london')
  await card.getByRole('button', { name: '2026', exact: true }).click()
  const toggle = card.getByRole('button', { name: /artist index/i })
  await expect(toggle).toContainText('466 artists')
  await settle(page)
  expect(await toggle.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await toggle.tap()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
})

// #155: the route check above runs with every artist index closed. Opening
// one made the convention cards' single implicit grid column size itself to
// the widest row, so the page panned sideways and the Add buttons sat
// off-screen (561px on a 390px phone).
test('an open artist index keeps Radar within the screen', async ({ page }) => {
  await openDemo(page, '/conventions')
  await settle(page)
  const width = page.viewportSize().width
  const card = page.locator('#convention-big-london')
  // The shipped 466-artist line-up belongs to the 2026 edition (#178).
  await card.getByRole('button', { name: '2026', exact: true }).click()
  await card.getByRole('button', { name: /artist index/i }).click()
  const failures = []
  for (const view of ['All', 'New to you']) {
    await card.getByRole('button', { name: view, exact: true }).click()
    await expect(card.getByRole('button', { name: /^add$/i }).first()).toBeVisible()
    const { scrollWidth, culprits } = await overflow(page)
    if (scrollWidth > width) failures.push(`${view}: ${scrollWidth}px\n    ${culprits.join('\n    ')}`)
    const add = await card.getByRole('button', { name: /^add$/i }).first().boundingBox()
    if (add.x + add.width > width) failures.push(`${view}: first Add ends at ${Math.round(add.x + add.width)}px`)
  }
  expect(failures, failures.join('\n')).toEqual([])
})
