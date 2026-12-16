import { test, expect, openDemo, openResult, swipe, centre, isOnTop, DEMO_CONCEPT, SECOND_CONCEPT, openConceptViewer } from './fixtures'

// The two full-screen viewers on a touch screen (#93): swipe between images,
// tap to show the controls, swipe down or tap Close to leave. Unit tests fake
// the gesture classifier's input; this drives real touch points through
// Chromium's pointer pipeline, where `touch-action` decides what we ever see.

const LEFT = ([x, y]) => [[x + 120, y], [x - 120, y]]
const RIGHT = ([x, y]) => [[x - 120, y], [x + 120, y]]
const UP = ([x, y]) => [[x, y + 150], [x, y - 150]]
const DOWN = ([x, y]) => [[x, y - 150], [x, y + 150]]

const imageLabel = /^(.+) — image (\d+) of (\d+)$/

test.describe('wall viewer', () => {
  test('swipes through images and artists, taps for controls, swipes down to close', async ({ page }) => {
    await openDemo(page, '/gallery')
    await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
    const viewer = page.getByRole('dialog', { name: imageLabel })
    await expect(viewer).toBeVisible()
    const start = (await viewer.getAttribute('aria-label')).match(imageLabel)

    await swipe(page, ...LEFT(centre(page)))
    await expect(viewer).not.toHaveAttribute('aria-label', start[0])
    await expect(viewer).toHaveAttribute('aria-label', new RegExp(`^${start[1]} — image`))

    await swipe(page, ...RIGHT(centre(page)))
    await expect(viewer).toHaveAttribute('aria-label', start[0])

    await swipe(page, ...UP(centre(page)))
    await expect(viewer).not.toHaveAttribute('aria-label', new RegExp(`^${start[1]} — `))

    await page.touchscreen.tap(...centre(page))
    await expect(page.getByRole('button', { name: /Next artist/ })).toBeVisible()
    await page.touchscreen.tap(...centre(page))
    await expect(page.getByRole('button', { name: /Next artist/ })).toBeHidden()

    await swipe(page, ...DOWN(centre(page)))
    await expect(viewer).toBeHidden()
  })

  test('the caption bar arrows step through photos at 440x956 and are 44px targets', async ({ page }) => {
    await page.setViewportSize({ width: 440, height: 956 })
    await openDemo(page, '/gallery')
    await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
    const viewer = page.getByRole('dialog', { name: imageLabel })
    await expect(viewer).toBeVisible()
    const next = page.getByRole('button', { name: 'Next photo' })
    const prev = page.getByRole('button', { name: 'Previous photo' })
    for (const b of [next, prev]) {
      const box = await b.boundingBox()
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(await isOnTop(b)).toBe(true)
    }
    const before = await viewer.getAttribute('aria-label')
    await next.tap()
    await expect(viewer).not.toHaveAttribute('aria-label', before)
    await expect(page.getByRole('button', { name: /Next artist/ })).toBeHidden() // tapping an arrow does not open the sheet
  })

  test('the Close button is on top and closes it', async ({ page }) => {
    await openDemo(page, '/gallery')
    await page.getByRole('button', { name: 'Open Vesper Ash' }).first().click()
    const close = page.getByRole('button', { name: 'Close viewer' })
    expect(await isOnTop(close)).toBe(true)
    await close.tap()
    await expect(page.getByRole('dialog', { name: imageLabel })).toBeHidden()
  })
})

// #159: Back (Android's button, Safari's edge swipe) closes the overlay rather
// than leaving the page, and closing from the UI leaves no entry behind.
test.describe('Back closes the overlay', () => {
  test('wall viewer: Back closes the photo, and a second Back leaves the wall', async ({ page }) => {
    await openDemo(page, '/brief')
    await page.goto('/gallery')
    await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
    const viewer = page.getByRole('dialog', { name: imageLabel })
    await expect(viewer).toBeVisible()
    await expect(page).toHaveURL(/\/gallery\?photo=/)

    await swipe(page, ...LEFT(centre(page)))
    await expect(page).toHaveURL(/\?photo=.+\.2$/)

    await page.goBack()
    await expect(viewer).toBeHidden()
    await expect(page).toHaveURL(/\/gallery$/)
    await expect(page.getByRole('heading', { name: 'Artists' })).toBeVisible()

    await page.goBack()
    await expect(page).toHaveURL(/\/brief$/)
  })

  test('wall viewer: Close leaves no entry for Back to land on', async ({ page }) => {
    await openDemo(page, '/brief')
    await page.goto('/gallery')
    await page.getByRole('button', { name: 'Open Vesper Ash' }).first().click()
    await page.getByRole('button', { name: 'Close viewer' }).tap()
    await expect(page).toHaveURL(/\/gallery$/)
    await page.goBack()
    await expect(page).toHaveURL(/\/brief$/)
  })

  test('wall viewer: Escape closes Info & notes first, then the viewer', async ({ page }) => {
    await openDemo(page, '/gallery')
    await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
    const viewer = page.getByRole('dialog', { name: imageLabel })
    // The key handler attaches once the viewer is up; a press before that is lost.
    await expect(viewer).toBeVisible()
    await page.keyboard.press('i')
    await expect(viewer.getByText('Linked ideas')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(viewer.getByText('Linked ideas')).toBeHidden()
    await expect(viewer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(viewer).toBeHidden()
  })

  for (const size of [{ width: 440, height: 956 }, { width: 320, height: 568 }]) {
    test(`wall viewer: Escape closes Use in idea first and fits ${size.width}px`, async ({ page }) => {
      await page.setViewportSize(size)
      await openDemo(page, '/gallery')
      await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
      const viewer = page.getByRole('dialog', { name: imageLabel })
      await expect(viewer).toBeVisible()

      await page.touchscreen.tap(...centre(page))
      const useInIdea = viewer.getByRole('button', { name: 'Use in idea' })
      await expect(useInIdea).toBeVisible()
      await useInIdea.tap()

      const dialog = page.getByRole('dialog', { name: 'Use in idea' })
      await expect(dialog).toBeVisible()
      const submit = dialog.getByRole('button', { name: /Create idea|Add image to idea/ })
      const box = await submit.boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(size.width)
      expect(box.y + box.height).toBeLessThanOrEqual(size.height)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(await isOnTop(submit)).toBe(true)

      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(viewer).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(viewer).toBeHidden()
    })

    test(`brief: Escape closes Choose from library first and fits ${size.width}px`, async ({ page }) => {
      await page.setViewportSize(size)
      await openDemo(page, '/brief')
      await page.getByRole('button', { name: 'New idea' }).click()
      await page.getByRole('button', { name: 'Choose from Wall & Favourites' }).click()

      const picker = page.getByRole('dialog', { name: 'Choose from library' })
      await expect(picker).toBeVisible()
      const submit = picker.getByRole('button', { name: /^Add .*photo/ })
      const box = await submit.boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(size.width)
      expect(box.y + box.height).toBeLessThanOrEqual(size.height)
      expect(box.height).toBeGreaterThanOrEqual(44)

      await page.keyboard.press('Escape')
      await expect(picker).toBeHidden()
      await expect(page.getByPlaceholder('Idea title…')).toBeVisible()
    })
  }

  test('artist detail: Back closes the detail onto the gallery', async ({ page }) => {
    await openDemo(page, '/')
    await page.goto('/gallery')
    await page.getByRole('button', { name: 'Filmstrip view' }).click()
    // The row's name opens the detail.
    await page.getByRole('button', { name: /^Open / }).first().getByRole('heading').click()
    const back = page.getByRole('button', { name: '← Back' })
    await expect(back).toBeVisible()
    await expect(page).toHaveURL(/\/gallery\?artist=/)

    await page.goBack()
    await expect(back).toBeHidden()
    await expect(page).toHaveURL(/\/gallery$/)
    await expect(page.getByRole('heading', { name: 'Artists' })).toBeVisible()
  })

  test('artist detail: a deep link opens it, and ← Back stays on the gallery', async ({ page }) => {
    await openDemo(page, '/gallery')
    await page.getByRole('button', { name: 'Filmstrip view' }).click()
    // The row's name opens the detail.
    await page.getByRole('button', { name: /^Open / }).first().getByRole('heading').click()
    const url = page.url()
    await page.goto(url)
    const back = page.getByRole('button', { name: '← Back' })
    await expect(back).toBeVisible()
    await back.tap()
    await expect(back).toBeHidden()
    await expect(page).toHaveURL(/\/gallery$/)
  })
})

test.describe('concept viewer', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '/concepts', { concepts: [SECOND_CONCEPT, DEMO_CONCEPT] })
  })

  test('swipes between concepts and closes on swipe down', async ({ page }) => {
    await page.getByRole('figure', { name: /Fern spiral/ }).click()
    await expect(page.getByRole('dialog', { name: 'Concept: Fern spiral with seed heads' })).toBeVisible()

    await swipe(page, ...LEFT(centre(page)))
    const moth = page.getByRole('dialog', { name: 'Concept: Moth over a crescent moon' })
    await expect(moth).toBeVisible()

    await swipe(page, ...DOWN(centre(page)))
    await expect(moth).toBeHidden()
  })

  // #171: Back closes the concept, as it does a Wall photo (#159).
  test('Back closes the concept, however many were swiped through', async ({ page }) => {
    await page.getByRole('figure', { name: /Fern spiral/ }).click()
    await expect(page.getByRole('dialog', { name: 'Concept: Fern spiral with seed heads' })).toBeVisible()
    await expect(page).toHaveURL(/\/concepts\?concept=e2e-concept-2$/)

    await swipe(page, ...LEFT(centre(page)))
    const moth = page.getByRole('dialog', { name: 'Concept: Moth over a crescent moon' })
    await expect(moth).toBeVisible()
    await expect(page).toHaveURL(/\?concept=e2e-concept-1$/)

    await page.goBack()
    await expect(moth).toBeHidden()
    await expect(page).toHaveURL(/\/concepts$/)
    await expect(page.getByRole('figure', { name: /Moth over/ })).toBeVisible()
  })

  test('delete from the viewer can be undone', async ({ page }) => {
    await openConceptViewer(page, /Moth over/)
    await page.touchscreen.tap(...centre(page))
    await page.getByRole('button', { name: 'Delete' }).tap()

    await expect(page.getByRole('figure', { name: /Moth over/ })).toBeHidden()
    const undo = page.getByRole('button', { name: 'Undo' })
    expect(await isOnTop(undo)).toBe(true)
    await undo.tap()
    await expect(page.getByRole('figure', { name: /Moth over/ })).toBeVisible()
    // The restore is durable: it survives a reload, not just this render.
    await page.reload()
    await expect(page.getByRole('figure', { name: /Moth over/ })).toBeVisible()
  })
})

test('a long restored style tag fits inside the concept style picker on a phone', async ({ page }) => {
  const tag = 'fine-line-black-and-grey-botanical-with-dotwork-stippling-and-geometric-detail'
  await openDemo(page, '/concepts', { concepts: [{ ...DEMO_CONCEPT, tags: [tag] }] })
  await openConceptViewer(page, /Moth over/)
  await page.touchscreen.tap(...centre(page))
  await page.getByRole('button', { name: 'Variants & STL export' }).tap()
  await page.getByRole('button', { name: 'Edit styles' }).tap()
  const picker = page.getByRole('group', { name: 'Match to style' })
  await expect(picker.getByRole('button', { name: tag })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const panel = page.locator('aside').filter({ has: picker })
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
})

test.describe('drawers over the concept viewer', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '/concepts', { concepts: [DEMO_CONCEPT] })
    await openResult(page)
  })

  const viewer = (page) => page.getByRole('dialog', { name: /^Concept: Moth/ })

  test('the STL drawer opens on top, and Escape closes only it', async ({ page }) => {
    await page.getByRole('button', { name: /^Make STL from/ }).tap()
    const drawer = page.getByRole('dialog', { name: 'Make Relief STL' })
    await expect(drawer).toBeVisible()
    expect(await isOnTop(page.getByRole('button', { name: 'Download STL' }))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(viewer(page)).toBeVisible()
    // And with the drawer gone, the viewer is the top layer again: its info
    // panel (where the drawer opened from) closes first (#171), then the viewer.
    await page.keyboard.press('Escape')
    await expect(viewer(page).getByRole('heading', { name: 'AI Results' })).toBeHidden()
    await expect(viewer(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(viewer(page)).toBeHidden()
    await expect(page).toHaveURL(/\/concepts$/)
  })

  test('the try-on drawer and live camera stack, and Escape peels one layer at a time', async ({ page }) => {
    await page.getByRole('button', { name: /on skin$/ }).tap()
    const drawer = page.getByRole('dialog', { name: 'Try on skin' })
    await expect(drawer).toBeVisible()
    expect(await isOnTop(drawer.getByRole('button', { name: /live camera/i }))).toBe(true)

    await drawer.getByRole('button', { name: /live camera/i }).tap()
    const live = page.getByRole('dialog', { name: 'Live try-on' })
    await expect(live).toBeVisible()
    expect(await isOnTop(page.getByRole('button', { name: 'Close live try-on' }))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(live).toBeHidden()
    await expect(drawer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(viewer(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(viewer(page).getByRole('heading', { name: 'AI Results' })).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(viewer(page)).toBeHidden()
  })

  // #171: the drawer's close goes back in history, which lands a moment later.
  // A close of the viewer in that window acted on the drawer's stale entry, and
  // the landing Back then reopened the viewer.
  test('Escape pressed faster than Back lands still closes every layer', async ({ page }) => {
    await page.getByRole('button', { name: /^Make STL from/ }).tap()
    await expect(page.getByRole('dialog', { name: 'Make Relief STL' })).toBeVisible()
    // Hold every Back for a while, as a slow device would, so the next two
    // presses arrive while the drawer's Back is still in flight.
    await page.evaluate(() => {
      const go = history.go.bind(history)
      history.go = (delta) => { setTimeout(() => go(delta), 600) }
    })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Make Relief STL' })).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(viewer(page).getByRole('heading', { name: 'AI Results' })).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(viewer(page)).toBeHidden()
    await expect(page).toHaveURL(/\/concepts$/)
    await page.waitForTimeout(1500)
    await expect(viewer(page)).toBeHidden()
    await expect(page).toHaveURL(/\/concepts$/)
  })

  // #171: each drawer has its own history entry, so Back peels one layer.
  test('Back peels the live camera, then the try-on drawer, then the viewer', async ({ page }) => {
    await page.getByRole('button', { name: /on skin$/ }).tap()
    const drawer = page.getByRole('dialog', { name: 'Try on skin' })
    await drawer.getByRole('button', { name: /live camera/i }).tap()
    const live = page.getByRole('dialog', { name: 'Live try-on' })
    await expect(live).toBeVisible()
    await expect(page).toHaveURL(/\?concept=e2e-concept-1&layer=skin&camera=live$/)

    await page.goBack()
    await expect(live).toBeHidden()
    await expect(drawer).toBeVisible()
    await page.goBack()
    await expect(drawer).toBeHidden()
    await expect(viewer(page)).toBeVisible()
    await page.goBack()
    await expect(viewer(page)).toBeHidden()
    await expect(page).toHaveURL(/\/concepts$/)
  })

  test('closing the STL drawer from the UI leaves no entry for Back to land on', async ({ page }) => {
    await page.getByRole('button', { name: /^Make STL from/ }).tap()
    const drawer = page.getByRole('dialog', { name: 'Make Relief STL' })
    await expect(drawer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(page).toHaveURL(/\?concept=e2e-concept-1$/)
    await page.goBack()
    await expect(viewer(page)).toBeHidden()
    await expect(page).toHaveURL(/\/concepts$/)
  })
})
