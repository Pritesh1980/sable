// Guide screenshot suite definitions consumed by scripts/captureGuide.mjs.
// Every PNG filename in public/guide/ captured by these suites is owned by
// exactly one suite so full runs never capture the same image twice.
import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'
import {
  DEMO_CONCEPT,
  SECOND_CONCEPT,
  centre,
  openBriefCardFixture,
  openConceptIdeaFixture,
  openConceptIdeaVariant,
  openDemo,
  openIdeaWithPhoto,
} from '../../e2e/fixtures.js'
import { openComposer, openRefinementFixture, sendDraft } from '../../e2e/refinementFixtures.js'
import { IPHONE_UA, captureBuffered, createGuideContext } from './helpers.js'

const CORE_BOARD = {
  id: 'guide-board',
  name: 'Botanical studies',
  description: 'Fern, moon and geometric reference studies',
  ideaIds: ['demo-idea-forest', 'demo-idea-eclipse'],
  cover: '',
  // Fictional demo photos only; refs are base-relative static paths (#299).
  photos: [
    'mora.blackfern/magnolia',
    'mora.blackfern/grasses',
    'vesper_noctis/marble',
    'vesper_noctis/staircase',
    'hexen_atlas/koi',
    'ferrum_line/shoulder',
  ].map((path, i) => ({
    id: `guide-photo-${i}`,
    image: `images/demo/${path}-v4.webp`,
    addedAt: 1790000000000 - i * 1000,
  })),
  createdAt: '2026-10-01T12:00:00.000Z',
  updatedAt: '2026-10-01T12:00:00.000Z',
}

const CORE_STORAGE = Object.fromEntries(
  ['tattoo_boards', 'tattoo_remote_boards'].map((key) => [key, JSON.stringify([CORE_BOARD])]),
)

const ARM_CONCEPT = {
  id: 'guide-arm-concept',
  prompt: 'Ocean in an hourglass',
  imageUrl: 'models/designs/hourglass.webp',
  response: '',
  tags: ['realism'],
  createdAt: '2026-09-01T10:00:00.000Z',
  updatedAt: '2026-09-01T10:00:00.000Z',
  variants: [{
    id: 'guide-arm-variant',
    title: 'Hourglass flat design',
    imageUrl: 'models/designs/hourglass.webp',
    provider: 'chatgpt',
    isBest: true,
    createdAt: '2026-09-01T10:05:00.000Z',
  }],
}

async function runCoreSuite({ browser, baseURL, screenshots, only }) {
  for (const mobile of [false, true]) {
    const context = await createGuideContext(browser, { baseURL, mobile })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openDemo(page, '/gallery', { storage: CORE_STORAGE })

    if (!mobile) {
      await captureBuffered(page, 'wall', screenshots, only)
      await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
      const viewer = page.getByRole('dialog', { name: /^Mora Vane — image / })
      await expect(viewer).toBeVisible()
      await page.mouse.move(640, 450)
      await captureBuffered(page, 'wall-viewer', screenshots, only)
      await page.keyboard.press('Escape')
      await expect(viewer).toBeHidden()

      const nav = page.getByRole('navigation', { name: 'Main' })
      await nav.getByRole('button', { name: 'More', exact: true }).click()
      const menu = page.getByRole('dialog', { name: 'More', exact: true })
      await expect(menu).toBeVisible()
      await captureBuffered(page, 'nav-more', screenshots, only)
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()

      await page.goto('/plan')
      await captureBuffered(page, 'plan-desktop', screenshots, only)
      await page.getByRole('heading', { name: 'Your taste over time', exact: true })
        .evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await captureBuffered(page, 'taste-over-time', screenshots, only)

      await page.goto('/gallery')
      await page.getByRole('button', { name: 'Grid view', exact: true }).click()
      await captureBuffered(page, 'gallery-grid-desktop', screenshots, only)

      // The fictional e2e concepts (committed demo SVGs), so the wall isn't empty.
      await page.evaluate((concepts) => {
        for (const key of ['tattoo_concepts', 'tattoo_remote_concepts']) {
          localStorage.setItem(key, JSON.stringify(concepts))
        }
      }, [DEMO_CONCEPT, SECOND_CONCEPT])
      await page.goto('/concepts')
      await page.getByRole('button', { name: '+ New concept' }).first().click()
      await page.getByLabel('Your idea').fill('A quiet temple, three pillars and a softened ink wash')
      await captureBuffered(page, 'concepts', screenshots, only)
    } else {
      for (const [path, name] of [
        ['/plan', 'plan'],
        ['/studios', 'studios'],
        ['/brief', 'brief-list'],
      ]) {
        const attending = name === 'plan'
          ? JSON.stringify({ 'uk-tattoo-fest@2027': ['mora.blackfern'] })
          : null
        await page.evaluate((value) => (value
          ? localStorage.setItem('tattoo_convention_attending', value)
          : localStorage.removeItem('tattoo_convention_attending')), attending)
        await page.goto(path)
        await captureBuffered(page, name, screenshots, only)
      }

      await page.goto('/brief?tab=boards')
      await captureBuffered(page, 'boards-list', screenshots, only)
      await page.getByRole('button', { name: /Botanical studies/ }).click()
      await page.getByText(/^Photos \(/).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.getByText(/^Photos \(/).evaluate((el) => {
        for (let p = el.parentElement; p; p = p.parentElement) {
          if (p.scrollTop) {
            p.scrollTop -= 140
            break
          }
        }
      })
      await captureBuffered(page, 'board-editor', screenshots, only)

      await page.goto('/gallery')
      for (const [label, name] of [
        ['Filmstrip view', 'gallery-filmstrip'],
        ['Grid view', 'gallery-grid'],
        ['Compare artists', 'gallery-compare'],
      ]) {
        await page.getByRole('button', { name: label, exact: true }).click()
        if (name === 'gallery-compare') {
          await page.getByRole('button', { name: /Mora Vane/ }).click()
          await page.getByRole('button', { name: /Vesper Ash/ }).click()
          await page.getByRole('heading', { name: 'Artists', exact: true }).scrollIntoViewIfNeeded()
          await page.getByRole('heading', { name: 'Artists', exact: true }).evaluate((heading) => {
            for (let parent = heading.parentElement; parent; parent = parent.parentElement) parent.scrollTop = 0
          })
        }
        await captureBuffered(page, name, screenshots, only)
      }

      await page.evaluate(() => localStorage.setItem(
        'tattoo_convention_attending',
        JSON.stringify({ 'uk-tattoo-fest@2027': ['mora.blackfern'] }),
      ))
      await page.goto('/gallery?view=compare&idea=demo-idea-forest&artists=mora.blackfern%2Cvesper_noctis%2Chexen_atlas')
      await page.getByText('Finalists for', { exact: true }).evaluate((el) => {
        el.scrollIntoView({ block: 'start' })
        window.scrollBy(0, -110)
      })
      await captureBuffered(page, 'compare-finalists', screenshots, only)
      await page.evaluate(() => localStorage.removeItem('tattoo_convention_attending'))

      await page.goto('/gallery')
      await page.getByRole('button', { name: 'Grid view', exact: true }).click()
      await page.getByText('Mora Vane', { exact: true }).first().click()
      await captureBuffered(page, 'artist-detail', screenshots, only)

      await page.goto('/gallery?artist=vesper_noctis')
      await page.getByText('Guest spots', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await captureBuffered(page, 'guest-spots', screenshots, only)

      await page.goto('/gallery')
      await page.getByRole('button', { name: 'Tools' }).click()
      await page.getByRole('menuitem', { name: 'Rank' }).click()
      await captureBuffered(page, 'ranking-intro', screenshots, only)
      await page.getByRole('button', { name: 'Start' }).click()
      await page.mouse.move(0, 0)
      await captureBuffered(page, 'ranking-swipe', screenshots, only)

      await page.goto('/gallery?mode=manage')
      await captureBuffered(page, 'manage-list', screenshots, only)
      await page.getByText('Mora Vane', { exact: true }).first().click()
      await page.getByRole('button', { name: 'Remove artist', exact: true })
        .evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await captureBuffered(page, 'manage-artist-expanded', screenshots, only)
    }

    expect(errors).toEqual([])
    await context.close()
  }
}

async function runLayoutSuite({ browser, baseURL, screenshots, only }) {
  const mobileCtx = await createGuideContext(browser, { baseURL, mobile: true })
  try {
    const page = await mobileCtx.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openDemo(page, '/gallery')
    await expect(page.getByRole('button', { name: '+ Add', exact: true })).toBeVisible()
    await captureBuffered(page, 'wall-mobile', screenshots, only, { checkAnimations: true, settleMs: 0 })
    expect(errors).toEqual([])
  } finally {
    await mobileCtx.close()
  }

  // Verify desktop Grid card alignment and the single-row desktop header.
  const desktopCtx = await createGuideContext(browser, { baseURL, mobile: false })
  try {
    const page = await desktopCtx.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openDemo(page, '/gallery')
    await page.getByRole('button', { name: 'Grid view', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Vesper Ash', exact: true })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => Promise.all(
      document.getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    ))
    const cards = await Promise.all(['Vesper Ash', '@ashgrove.tattoo', '@hexen_atlas']
      .map((name) => page.getByRole('button', { name, exact: true }).locator('..').boundingBox()))
    expect(Math.max(...cards.map((box) => box.y)) - Math.min(...cards.map((box) => box.y))).toBeLessThan(2)
    console.log('Verified desktop Grid row alignment')

    for (const viewport of [{ width: 844, height: 390 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(viewport)
      await page.goto('/gallery')
      const header = page.getByRole('main').locator('> div').first()
      await expect(header.getByRole('button', { name: '+ Add', exact: true })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const bounds = await header.locator('button').evaluateAll((buttons) => buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return { x, y, width, height }
      }))
      for (const box of bounds) expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
      for (let index = 1; index < bounds.length; index += 1) {
        expect(bounds[index].x).toBeGreaterThanOrEqual(bounds[index - 1].x + bounds[index - 1].width)
        expect(Math.abs(bounds[index].y - bounds[0].y)).toBeLessThan(2)
      }
      console.log(`Verified one-row header at ${viewport.width}px`)
    }
    expect(errors).toEqual([])
  } finally {
    await desktopCtx.close()
  }
}

async function runIntakeSuite({ browser, baseURL, screenshots, only }) {
  const context = await createGuideContext(browser, { baseURL, mobile: true, userAgent: IPHONE_UA })
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openDemo(page, '/')
    await page.goto('/gallery')
    await page.getByRole('button', { name: '+ Add', exact: true }).click()
    await page.getByLabel('Choose files').setInputFiles(
      fileURLToPath(new URL('../../public/images/demo/mora.blackfern/fern-v4.webp', import.meta.url)),
    )
    await page.getByLabel('Instagram *').fill('@fern.study')
    await captureBuffered(page, 'artist-capture', screenshots, only, { checkAnimations: true, settleMs: 0 })

    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await captureBuffered(page, 'settings', screenshots, only, { checkAnimations: true, settleMs: 0 })

    await page.goto('/help')
    await expect(page.getByRole('heading', { name: 'How to use Sable', exact: true })).toBeVisible()
    await captureBuffered(page, 'help-overview', screenshots, only, { checkAnimations: true, settleMs: 0 })
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}

async function runBriefCardSuite({ browser, baseURL, screenshots, only }) {
  for (const mobile of [true, false]) {
    const context = await createGuideContext(browser, { baseURL, mobile })
    try {
      const page = await context.newPage()
      if (mobile) {
        await openIdeaWithPhoto(page)
      } else {
        await openBriefCardFixture(page)
        await page.getByRole('button', { name: 'Preview card', exact: true }).click()
        await expect(page.getByRole('img', { name: 'Brief card preview' })).toBeVisible()
      }
      await expect(page.getByRole('button', { name: mobile ? 'Share as image' : 'Share this card' })).toBeEnabled()
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all([...document.images]
          .filter((image) => image.getBoundingClientRect().width > 0)
          .map((image) => image.decode().catch(() => {})))
      })
      const name = mobile ? 'brief-idea-editor' : 'brief-card-preview'
      if (!only.size || only.has(name)) {
        screenshots.set(name, await page.screenshot({ fullPage: false, animations: 'disabled' }))
        console.log(`Captured ${name}`)
      }
    } finally {
      await context.close()
    }
  }
}

async function runConceptIdeasSuite({ browser, baseURL, screenshots, only }) {
  const context = await createGuideContext(browser, { baseURL, mobile: true })
  try {
    const page = await context.newPage()
    await openConceptIdeaFixture(page)
    await openConceptIdeaVariant(page)
    await page.getByRole('button', { name: 'Add to existing idea' }).tap()
    await page.getByRole('button', { name: 'Existing forearm plan' }).tap()
    await page.evaluate(async () => { await document.fonts.ready })
    await page.getByRole('dialog', { name: 'Use in idea' }).locator('img').evaluateAll(async (images) => {
      await Promise.all(images.map((img) => img.decode().catch(() => {})))
    })
    if (!only.size || only.has('concept-idea-picker')) {
      screenshots.set('concept-idea-picker', await page.screenshot({ fullPage: false, animations: 'disabled' }))
      console.log('Captured concept-idea-picker')
    }
    await page.getByRole('button', { name: 'New idea', exact: true }).tap()
    await page.getByRole('button', { name: 'Create idea' }).tap()
    await expect(page.getByPlaceholder('Idea title…')).toHaveValue('Moonlit temple study')
    await expect(page.getByRole('button', { name: 'Share as image' })).toBeEnabled()
    if (!only.size || only.has('concept-idea-draft')) {
      screenshots.set('concept-idea-draft', await page.screenshot({ fullPage: false, animations: 'disabled' }))
      console.log('Captured concept-idea-draft')
    }
  } finally {
    await context.close()
  }
}

async function runArmSuite({ browser, baseURL, screenshots, only }) {
  const context = await createGuideContext(browser, { baseURL, mobile: true })
  try {
    const page = await context.newPage()
    await openDemo(page, `/concepts?concept=${ARM_CONCEPT.id}`, { concepts: [ARM_CONCEPT] })
    await expect(page.getByRole('dialog', { name: /^Concept: Ocean/ })).toBeVisible()
    await page.touchscreen.tap(...centre(page))
    await page.getByRole('button', { name: 'Variants & STL export' }).tap()
    await page.getByRole('button', { name: /^Expand Hourglass flat design/ }).tap()
    await page.getByRole('button', { name: /on the arm in 3D$/ }).tap()
    const drawer = page.getByRole('dialog', { name: 'On the arm in 3D' })
    await expect(drawer.getByText('Loading the arm…')).toHaveCount(0, { timeout: 20_000 })
    await expect(drawer.getByRole('button', { name: 'Save as variant' })).toBeEnabled()
    // Let the opening framing ease in, then wait for two identical frames.
    const canvas = drawer.getByTestId('arm-placement-3d').locator('canvas')
    let last = await canvas.screenshot()
    await expect.poll(async () => {
      const next = await canvas.screenshot()
      const settled = next.equals(last)
      last = next
      return settled
    }, { timeout: 20_000 }).toBe(true)
    await page.evaluate(async () => { await document.fonts.ready })
    if (!only.size || only.has('concept-arm')) {
      screenshots.set('concept-arm', await page.screenshot({ fullPage: false, animations: 'disabled' }))
      console.log('Captured concept-arm')
    }
  } finally {
    await context.close()
  }
}

async function runShowPackSuite({ browser, baseURL, screenshots, only }) {
  const context = await createGuideContext(browser, { baseURL, mobile: true })
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // Pinned: the 2027 editions are the upcoming ones, and the pack's time reads the same each run.
    await page.clock.setFixedTime(new Date('2026-11-26T14:00:00'))
    await openDemo(page, '/conventions')
    await expect(page.getByRole('heading', { name: 'Convention Radar' })).toBeVisible()
    await captureBuffered(page, 'conventions', screenshots, only)

    const hero = page.locator('#convention-uk-tattoo-fest')
    await hero.getByRole('button', { name: 'Edit' }).click()
    await hero.getByRole('button', { name: 'Mora Vane' }).click()
    await hero.getByRole('button', { name: 'Vesper Ash' }).click()
    await hero.getByRole('button', { name: 'Done' }).click()
    const toggle = hero.getByRole('button', { name: /^Offline pack/ })
    await toggle.click()
    await hero.getByRole('button', { name: 'Prepare pack' }).click()
    await expect(hero.getByText(/Ready offline · checked/)).toBeVisible({ timeout: 30_000 })
    await toggle.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 24))
    await captureBuffered(page, 'show-pack', screenshots, only)

    await hero.getByRole('button', { name: 'Open pack' }).click()
    const dialog = page.getByRole('dialog', { name: /UK Tattoo Fest 2027/ })
    await expect(dialog.getByText(/Ready offline · checked/)).toBeVisible()
    await captureBuffered(page, 'show-pack-viewer', screenshots, only)
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}

async function runRefinementSuite({ browser, baseURL, screenshots, only }) {
  const desktop = await createGuideContext(browser, { baseURL, mobile: false })
  try {
    const page = await desktop.newPage()
    const relay = await openRefinementFixture(page)
    await openComposer(page)
    await sendDraft(page)
    await expect.poll(() => relay.job?.state).toBe('accepted')
    relay.complete()
    await expect.poll(() => relay.ackProofs.length).toBe(1)
    const comparison = page.getByRole('region', { name: 'Refinement comparison' })
    await comparison.scrollIntoViewIfNeeded()
    await captureBuffered(page, 'concept-refinement-compare', screenshots, only, { settleMs: 0 })
    await page.getByRole('button', { name: 'Close refinement' }).click()
    await page.keyboard.press('i')
    await page.getByRole('button', { name: /Expand .* result for Temple study/ }).click()
    await captureBuffered(page, 'concept-card', screenshots, only, { settleMs: 0 })
  } finally {
    await desktop.close()
  }

  const phone = await createGuideContext(browser, { baseURL, mobile: true })
  try {
    const mobile = await phone.newPage()
    await openRefinementFixture(mobile)
    await openComposer(mobile)
    await mobile.getByLabel('Change', { exact: true }).fill('Add a soft mist around the temple')
    await mobile.getByLabel('Keep', { exact: true }).fill('Three pillars and the quiet central shape')
    await captureBuffered(mobile, 'concept-refinement', screenshots, only, { settleMs: 0 })
  } finally {
    await phone.close()
  }
}

export const GUIDE_SUITES = [
  {
    name: 'core',
    shots: [
      'wall', 'wall-viewer', 'nav-more', 'plan-desktop', 'taste-over-time', 'gallery-grid-desktop', 'concepts',
      'plan', 'studios', 'brief-list', 'boards-list', 'board-editor',
      'gallery-filmstrip', 'gallery-grid', 'gallery-compare', 'compare-finalists',
      'artist-detail', 'guest-spots', 'ranking-intro', 'ranking-swipe',
      'manage-list', 'manage-artist-expanded',
    ],
    run: runCoreSuite,
  },
  {
    name: 'layout',
    shots: ['wall-mobile'],
    run: runLayoutSuite,
  },
  {
    name: 'intake',
    shots: ['artist-capture', 'settings', 'help-overview'],
    run: runIntakeSuite,
  },
  {
    name: 'brief-card',
    shots: ['brief-idea-editor', 'brief-card-preview'],
    run: runBriefCardSuite,
  },
  {
    name: 'concept-ideas',
    shots: ['concept-idea-picker', 'concept-idea-draft'],
    run: runConceptIdeasSuite,
  },
  {
    name: 'arm',
    shots: ['concept-arm'],
    run: runArmSuite,
  },
  {
    name: 'show-pack',
    shots: ['conventions', 'show-pack', 'show-pack-viewer'],
    run: runShowPackSuite,
  },
  {
    name: 'refinement',
    requiresRefinementServer: true,
    shots: ['concept-refinement-compare', 'concept-card', 'concept-refinement'],
    run: runRefinementSuite,
  },
]
