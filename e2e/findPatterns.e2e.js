import { test, expect, openDemo } from './fixtures'

// #299: Find patterns groups look-alike favourites into Boards, and a Board's
// photos can become an Idea. Like briefIdeaPhotos.e2e.js, the style index is
// seeded straight into IndexedDB so no ~90MB model is downloaded: every
// favourite already has a vector, so groups show without a Compare tap.

const MODEL = 'Xenova/clip-vit-base-patch32'
// Demo artwork that is not in a demo idea (those are fern, hourglass, samurai).
const GROUP_A = ['magnolia', 'grasses'].map((s) => `images/demo/mora.blackfern/${s}-v4.webp`)
  .concat(['calf', 'shoulder'].map((s) => `images/demo/ferrum_line/${s}-v4.webp`))
const GROUP_B = ['marble', 'staircase'].map((s) => `images/demo/vesper_noctis/${s}-v4.webp`)
  .concat(['koi', 'temple'].map((s) => `images/demo/hexen_atlas/${s}-v4.webp`))

async function seedFavourites(page) {
  await page.goto('/manifest.json')
  await page.evaluate(async ({ model, groups }) => {
    const user = JSON.parse(localStorage.getItem('tattoo_local_session')).user
    const rows = groups.flat().map((image, i) => ({
      id: `e2e-fav-${i}`,
      image,
      addedAt: 1_790_000_000_000 - i * 1000,
      updatedAt: '2026-12-10T10:00:00.000Z',
    }))
    localStorage.setItem('tattoo_favourites', JSON.stringify(rows))
    localStorage.setItem(`tattoo_remote_${user.id}_favourites`, JSON.stringify(rows))

    // Two clear groups: in-group cosine ~0.96, across groups orthogonal.
    const vector = (group, i) => {
      const v = new Float32Array(512)
      v[group] = 1
      v[10 + i] = 0.2
      const length = Math.hypot(...v)
      return Array.from(v, (x) => x / length)
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tattoo-style-index-v2', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('vectors')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('vectors', 'readwrite')
      const store = tx.objectStore('vectors')
      groups.forEach((paths, group) => paths.forEach((path, i) => {
        store.put(vector(group, i), `${model}:path:/${path}`)
      }))
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  }, { model: MODEL, groups: [GROUP_A, GROUP_B] })
}

async function assertFits(page, locator, width) {
  await expect(locator).toBeVisible()
  const overflow = await locator.evaluate((el, maxWidth) => {
    const offenders = [...el.querySelectorAll('*')]
      .filter((node) => {
        const r = node.getBoundingClientRect()
        return r.width > 0 && r.right > maxWidth + 1
      })
      .slice(0, 5)
      .map((node) => `${node.tagName.toLowerCase()}:${node.textContent?.slice(0, 24)} → ${Math.round(node.getBoundingClientRect().right)}`)
    return {
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      overlayOverflow: el.scrollWidth > el.clientWidth,
      offenders,
    }
  }, width)
  expect(overflow).toEqual({ docOverflow: false, overlayOverflow: false, offenders: [] })
}

async function expectTall(locator) {
  expect((await locator.boundingBox()).height).toBeGreaterThanOrEqual(43.9)
}

for (const width of [440, 320]) {
  test(`Find patterns keeps a group as a board and makes an idea at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 956 })
    const modelRequests = []
    await page.route('**/*', (route) => {
      const url = route.request().url()
      if (/huggingface|xenova|onnx/i.test(url)) modelRequests.push(url)
      return route.continue()
    })

    await openDemo(page, '/brief?tab=boards')
    await seedFavourites(page)
    await page.goto('/brief?tab=boards')

    const find = page.getByRole('button', { name: 'Find patterns', exact: true })
    await expect(find).toBeVisible()
    await expectTall(find)
    await find.click()

    const overlay = page.getByRole('dialog', { name: 'Find patterns' })
    await expect(overlay).toBeVisible()
    await expect(overlay.getByRole('listitem').filter({ has: page.getByLabel('Name this pattern') })).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Compare your favourites' })).toHaveCount(0)
    await expectTall(overlay.getByRole('button', { name: 'Keep as board' }).first())
    await expectTall(overlay.getByLabel('Name this pattern').first())
    await assertFits(page, overlay, width)
    await page.screenshot({ path: test.info().outputPath(`patterns-${width}.png`), animations: 'disabled' })

    // Escape closes only the overlay.
    await page.keyboard.press('Escape')
    await expect(overlay).toHaveCount(0)
    await expect(find).toBeVisible()
    expect(new URL(page.url()).searchParams.has('patterns')).toBe(false)

    await find.click()
    await expect(overlay).toBeVisible()
    await overlay.getByLabel('Name this pattern').first().fill('Botanical and tribal')
    await overlay.getByRole('button', { name: 'Keep as board' }).first().click()
    // The kept photos are on a board now, so too few candidates remain.
    await expect(overlay.getByLabel('Name this pattern')).toHaveCount(0)
    await overlay.getByRole('button', { name: '← Back' }).click()
    await expect(overlay).toHaveCount(0)

    // The kept board holds the photos; open it.
    await page.getByRole('button', { name: /Botanical and tribal/ }).click()
    await expect(page.getByText('Photos (4)')).toBeVisible()
    const editor = page.locator('.fixed.inset-0.z-50').last()
    await assertFits(page, editor, width)
    await expectTall(page.getByRole('button', { name: 'Add photos' }))

    await page.getByRole('button', { name: 'Select photo 1' }).click()
    await page.getByRole('button', { name: 'Select photo 2' }).click()
    const makeIdea = page.getByRole('button', { name: 'Make idea (2)' })
    await expectTall(makeIdea)
    await makeIdea.click()

    await page.getByPlaceholder('Idea title…').fill('Tribal study')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    // Back in the board editor, now with one idea.
    await expect(page.getByText('Photos (4)')).toBeVisible()
    await expect(page.getByText('In this board (1)')).toBeVisible()
    await assertFits(page, page.locator('.fixed.inset-0.z-50').last(), width)
    await page.screenshot({ path: test.info().outputPath(`board-${width}.png`), animations: 'disabled' })

    expect(modelRequests).toEqual([])
  })
}
