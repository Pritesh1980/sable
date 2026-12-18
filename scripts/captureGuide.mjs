import { chromium, expect } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { DEMO_CONCEPT, SECOND_CONCEPT, openDemo, openIdeaWithPhoto } from '../e2e/fixtures.js'

const baseURL = process.env.GUIDE_URL || 'http://localhost:5174'
if (!['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) {
  throw new Error('Guide capture requires an isolated local offline server')
}
const output = fileURLToPath(new URL('../public/guide/', import.meta.url))
const only = new Set(process.env.GUIDE_ONLY?.split(',').map(name => name.trim()).filter(Boolean))
const screenshots = new Map()
const board = { id: 'guide-board', name: 'Botanical studies',
  description: 'Fern, moon and geometric reference studies',
  ideaIds: ['demo-idea-forest', 'demo-idea-eclipse'], cover: '',
  // Fictional demo photos only; refs are base-relative static paths (#299).
  photos: ['mora.blackfern/magnolia', 'mora.blackfern/grasses', 'vesper_noctis/marble',
    'vesper_noctis/staircase', 'hexen_atlas/koi', 'ferrum_line/shoulder'].map((path, i) => (
    { id: `guide-photo-${i}`, image: `images/demo/${path}-v4.webp`, addedAt: 1790000000000 - i * 1000 })),
  createdAt: '2026-10-01T12:00:00.000Z', updatedAt: '2026-10-01T12:00:00.000Z' }
const storage = Object.fromEntries(['tattoo_boards', 'tattoo_remote_boards']
  .map((key) => [key, JSON.stringify([board])]))
const browser = await chromium.launch()
async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#root')).not.toBeEmpty()
  await page.waitForTimeout(500)
  await expect.poll(() => page.evaluate(() => [...document.images].filter((img) => {
    const rect = img.getBoundingClientRect()
    return rect.width && rect.height && rect.top < innerHeight && rect.bottom > 0
      && (!img.complete || !img.naturalWidth)
  }).map((img) => img.src))).toEqual([])
  if (only.size && !only.has(name)) return
  screenshots.set(name, await page.screenshot({ fullPage: false }))
  console.log(`Captured ${name}`)
}
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({ baseURL, serviceWorkers: 'block',
      viewport: mobile ? { width: 430, height: 920 } : { width: 1280, height: 900 },
      isMobile: mobile, hasTouch: mobile })
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (['localhost', '127.0.0.1', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) return route.continue()
      return route.abort()
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openDemo(page, '/gallery', { storage })
    if (!mobile) {
      await capture(page, 'wall')
      await page.getByRole('button', { name: 'Open Mora Vane' }).first().click()
      const viewer = page.getByRole('dialog', { name: /^Mora Vane — image / })
      await expect(viewer).toBeVisible()
      await page.mouse.move(640, 450)
      await capture(page, 'wall-viewer')
      await page.keyboard.press('Escape')
      await expect(viewer).toBeHidden()
      const nav = page.getByRole('navigation', { name: 'Main' })
      await nav.getByRole('button', { name: 'More', exact: true }).click()
      const menu = page.getByRole('dialog', { name: 'More', exact: true })
      await expect(menu).toBeVisible()
      await capture(page, 'nav-more')
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      await page.goto('/plan')
      await capture(page, 'plan-desktop')
      await page.getByRole('heading', { name: 'Your taste over time', exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await capture(page, 'taste-over-time')
      await page.goto('/gallery')
      await page.getByRole('button', { name: 'Grid view', exact: true }).click()
      await capture(page, 'gallery-grid-desktop')
      // The public demo's composer, not the relay fixture's: the demo has no
      // recovery bar or paid-backup box, and shows the no-key hint (#171).
      // The fictional e2e concepts (committed demo SVGs), so the wall isn't empty.
      await page.evaluate((concepts) => {
        for (const key of ['tattoo_concepts', 'tattoo_remote_concepts']) localStorage.setItem(key, JSON.stringify(concepts))
      }, [DEMO_CONCEPT, SECOND_CONCEPT])
      await page.goto('/concepts')
      await page.getByRole('button', { name: '+ New concept' }).first().click()
      await page.getByLabel('Your idea').fill('A quiet temple, three pillars and a softened ink wash')
      await capture(page, 'concepts')
    } else {
      for (const [path, name] of [['/plan', 'plan'], ['/conventions', 'conventions'],
        ['/studios', 'studios'], ['/help', 'help-overview'], ['/brief', 'brief-list']]) {
        // Plan's rows show reach (#293): Mora is marked attending UK Tattoo
        // Fest 2027 for this shot only, so Radar's shot stays as it was.
        const attending = name === 'plan' ? JSON.stringify({ 'uk-tattoo-fest@2027': ['mora.blackfern'] }) : null
        await page.evaluate((value) => (value ? localStorage.setItem('tattoo_convention_attending', value)
          : localStorage.removeItem('tattoo_convention_attending')), attending)
        await page.goto(path)
        await capture(page, name)
      }
      await openIdeaWithPhoto(page)
      await capture(page, 'brief-idea-editor')
      await page.goto('/brief?tab=boards')
      await capture(page, 'boards-list')
      await page.getByRole('button', { name: /Botanical studies/ }).click()
      // The photos are the subject: scroll the Photos section to the top.
      await page.getByText(/^Photos \(/).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.getByText(/^Photos \(/).evaluate((el) => { for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollTop) { p.scrollTop -= 140; break } })
      await capture(page, 'board-editor')
      await page.goto('/gallery')
      for (const [label, name] of [['Filmstrip view', 'gallery-filmstrip'], ['Grid view', 'gallery-grid'],
        ['Compare artists', 'gallery-compare']]) {
        await page.getByRole('button', { name: label, exact: true }).click()
        if (name === 'gallery-compare') {
          await page.getByRole('button', { name: /Mora Vane/ }).click()
          await page.getByRole('button', { name: /Vesper Ash/ }).click()
          await page.getByRole('heading', { name: 'Artists', exact: true }).scrollIntoViewIfNeeded()
          await page.getByRole('heading', { name: 'Artists', exact: true }).evaluate((heading) => {
            for (let parent = heading.parentElement; parent; parent = parent.parentElement) parent.scrollTop = 0
          })
        }
        await capture(page, name)
      }
      // Compare finalists (#293): the botanical idea's finalists, as Plan links
      // them. Mora is marked attending UK Tattoo Fest 2027 (the toggle Radar
      // writes), and Vesper's seeded London trip shows as a guest spot.
      await page.evaluate(() => localStorage.setItem('tattoo_convention_attending',
        JSON.stringify({ 'uk-tattoo-fest@2027': ['mora.blackfern'] })))
      await page.goto('/gallery?view=compare&idea=demo-idea-forest&artists=mora.blackfern%2Cvesper_noctis%2Chexen_atlas')
      await page.getByText('Finalists for', { exact: true }).evaluate((el) => {
        el.scrollIntoView({ block: 'start' })
        window.scrollBy(0, -110)
      })
      await capture(page, 'compare-finalists')
      await page.evaluate(() => localStorage.removeItem('tattoo_convention_attending'))
      await page.goto('/gallery')
      await page.getByRole('button', { name: 'Grid view', exact: true }).click()
      await page.getByText('Mora Vane', { exact: true }).first().click()
      await capture(page, 'artist-detail')
      // Guest spots (#183): the demo seeds a London trip for Vesper Ash.
      await page.goto('/gallery?artist=vesper_noctis')
      await page.getByText('Guest spots', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await capture(page, 'guest-spots')
      await page.goto('/gallery')
      await page.getByRole('button', { name: 'Tools' }).click()
      await page.getByRole('menuitem', { name: 'Rank' }).click()
      await capture(page, 'ranking-intro')
      await page.getByRole('button', { name: 'Start' }).click()
      await page.mouse.move(0, 0)
      await capture(page, 'ranking-swipe')
      await page.goto('/gallery?mode=manage')
      await capture(page, 'manage-list')
      await page.getByText('Mora Vane', { exact: true }).first().click()
      await page.getByRole('button', { name: 'Remove artist', exact: true })
        .evaluate(el => el.scrollIntoView({ block: 'center' }))
      await capture(page, 'manage-artist-expanded')
    }
    expect(errors).toEqual([])
    await context.close()
  }
} finally { await browser.close() }

// Keep writes to Vite's public directory out of the running browser session.
const missing = [...only].filter(name => !screenshots.has(name))
if (missing.length) throw new Error(`Unknown GUIDE_ONLY names: ${missing.join(', ')}`)
for (const [name, png] of screenshots) {
  await writeFile(`${output}${name}.png`, png)
}
