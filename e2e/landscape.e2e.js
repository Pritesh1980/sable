import { test, expect, openDemo, DEMO_CONCEPT } from './fixtures'

// iPhone held sideways (#304). The page opts into `viewport-fit=cover`, so in
// landscape iOS lays it under the Dynamic Island and the rounded corners: a
// band about 62px wide on each side, plus the home indicator below. Anything
// placed in those bands is cut off or sits under the island. Chromium can
// emulate the insets over CDP, which makes this testable off the phone.

const ROUTES = [
  '/', '/plan', '/gallery', '/gallery?mode=manage', '/brief', '/brief?tab=boards',
  '/conventions', '/studios', '/concepts', '/settings', '/help',
]

// The owner's phone (iPhone 17 Pro Max) and a standard-size iPhone, sideways.
const LANDSCAPES = [
  { width: 956, height: 440 },
  { width: 844, height: 390 },
]
const INSETS = { left: 62, right: 62, top: 0, bottom: 21 }

async function emulateInsets(page, insets) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
}

async function settle(page) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#root')).not.toBeEmpty()
}

// Controls and headings that start in a side band, and how wide the page is.
// Content inside a sideways scroller (the Top 5 strip, filmstrips) is skipped:
// it scrolls into the clear, and its scroller is checked like everything else.
function offenders(page, { left, right }) {
  return page.evaluate(({ left, right }) => {
    const width = document.documentElement.clientWidth
    const scrollsSideways = (el) => {
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const { overflowX } = getComputedStyle(node)
        if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth) return true
      }
      return false
    }
    const shown = (el) => {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) return false
      for (let node = el; node; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (style.visibility === 'hidden' || style.opacity === '0' || style.display === 'none') return false
      }
      return true
    }
    const bad = [...document.querySelectorAll('a, button, input, select, textarea, [role="button"], [role="tab"], h1, h2')]
      .filter((el) => shown(el) && !el.closest('[aria-hidden="true"]') && !scrollsSideways(el))
      .filter((el) => {
        const box = el.getBoundingClientRect()
        return box.left < left - 0.5 || box.right > width - right + 0.5
      })
      .slice(0, 6)
      .map((el) => {
        const box = el.getBoundingClientRect()
        const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 30)
        return `${el.tagName.toLowerCase()} "${name}" ${Math.round(box.left)}–${Math.round(box.right)}px`
      })
    return { width, scrollWidth: document.documentElement.scrollWidth, bad }
  }, { left, right })
}

for (const size of LANDSCAPES) {
  test.describe(`iPhone landscape ${size.width}×${size.height}`, () => {
    test.use({ viewport: size })

    test('every route fits between the notch and the far corner', async ({ page }) => {
      await emulateInsets(page, INSETS)
      await openDemo(page, '/', { concepts: [DEMO_CONCEPT] })
      const failures = []
      for (const route of ROUTES) {
        await page.goto(route)
        await settle(page)
        const { scrollWidth, bad } = await offenders(page, INSETS)
        if (scrollWidth > size.width) failures.push(`${route}: page is ${scrollWidth}px wide`)
        if (bad.length) failures.push(`${route}:\n    ${bad.join('\n    ')}`)
      }
      expect(failures, failures.join('\n')).toEqual([])
    })

    test('rotating from portrait keeps Artists inside the screen', async ({ page }) => {
      await page.setViewportSize({ width: size.height, height: size.width })
      await openDemo(page, '/gallery')
      await settle(page)
      await page.setViewportSize(size)
      await emulateInsets(page, INSETS)
      await settle(page)
      const { scrollWidth, bad } = await offenders(page, INSETS)
      expect(scrollWidth).toBeLessThanOrEqual(size.width)
      expect(bad, bad.join('\n')).toEqual([])
      // The nav and the page's own Add stay tappable, clear of the home indicator.
      const add = await page.getByRole('main').getByRole('button', { name: '+ Add', exact: true }).boundingBox()
      expect(add.y + add.height).toBeLessThanOrEqual(size.height - INSETS.bottom)
      const nav = page.getByRole('navigation', { name: 'Main' })
      await expect(nav.getByRole('button', { name: 'More' })).toBeInViewport()
      // At the top, the nav owes the home indicator nothing: its labels sit
      // centred in the bar, not pushed up by bottom padding.
      const [bar, artists] = await Promise.all([nav.boundingBox(), nav.getByRole('link', { name: 'Artists' }).boundingBox()])
      expect(bar.y).toBe(0)
      expect(Math.abs((artists.y + artists.height / 2) - (bar.y + bar.height / 2))).toBeLessThan(3)
    })
  })
}

// Portrait reports no side insets, so the side padding must cost nothing there.
test('portrait keeps its full width', async ({ page }) => {
  await emulateInsets(page, { left: 0, right: 0, top: 59, bottom: 34 })
  await openDemo(page, '/gallery')
  await settle(page)
  const main = await page.getByRole('main').boundingBox()
  expect(main.x).toBe(0)
  expect(Math.round(main.width)).toBe(page.viewportSize().width)
})
