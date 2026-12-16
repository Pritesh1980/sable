import { test, expect, openDemo } from './fixtures'

// #292: Brief's idea editor ranks matching artists by an Idea's reference photos
// as well as its styles, matching Plan and staying read-only on open.
// Like tastemap.e2e.js and curation.e2e.js, the style index is seeded directly
// into IndexedDB instead of downloading the ~90MB model in CI.

const MODEL = 'Xenova/clip-vit-base-patch32'
const DEMO_IDS = ['mora.blackfern', 'vesper_noctis', 'hexen_atlas', 'ferrum_line', 'ashgrove.tattoo', 'lekhani.ink']
const IDEA_PHOTO = 'images/demo/vesper_noctis/1.svg'

async function seedBriefPhotoFixture(page, { indexIdeaPhoto = false } = {}) {
  await page.goto('/manifest.json')
  await page.evaluate(async ({ model, ids, ideaPhoto, indexIdeaPhoto }) => {
    const user = JSON.parse(localStorage.getItem('tattoo_local_session')).user
    const artists = JSON.parse(localStorage.getItem('tattoo_artists_meta') || '[]')
    const byId = new Map(artists.map((a) => [a.id, a]))

    // Seed an open idea tagged `blackwork` with an external/non-artist ref photo
    // whose vector points straight at ferrum_line's second image (shoulder-v4.webp).
    // Two demo artists share `blackwork`: by tags and rank lekhani.ink (rank 4)
    // leads; with the indexed photo ferrum_line (rank 6) moves ahead of it.
    // Photos reorder artists within a style rather than overrule one (#295).
    const rows = [{
      id: 'e2e-brief-photo-idea',
      title: 'Geometric shoulder study',
      description: 'Clean interlocking shapes on the upper shoulder.',
      tags: ['blackwork'],
      placement: 'upper arm',
      images: [{ url: ideaPhoto, note: 'Shape flow' }],
      linkedArtists: [],
      status: 'idea',
      updatedAt: '2026-12-10T10:00:00.000Z',
    }]
    localStorage.setItem('tattoo_ideas', JSON.stringify(rows))
    localStorage.setItem(`tattoo_remote_${user.id}_ideas`, JSON.stringify(rows))

    const vector = (artist, image) => {
      const v = new Float32Array(512)
      v[artist * 20] = 1
      v[artist * 20 + 1 + image] = 0.2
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
      ids.forEach((id, artist) => {
        byId.get(id).images.slice(0, 3).forEach((src, image) => {
          store.put(vector(artist, image), `${model}:path:/${String(src).replace(/^\//, '')}`)
        })
      })
      if (indexIdeaPhoto) {
        // Point directly at ferrum_line's 2nd photo (index 3, image 1).
        store.put(vector(3, 1), `${model}:path:/${ideaPhoto}`)
      }
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  }, { model: MODEL, ids: DEMO_IDS, ideaPhoto: IDEA_PHOTO, indexIdeaPhoto })
}

async function assertModalFits(page, width) {
  const modal = page.locator('.fixed.inset-0.z-50')
  await expect(modal).toBeVisible()
  const overflow = await modal.evaluate((el, maxWidth) => {
    const offenders = [...el.querySelectorAll('*')]
      .filter((node) => {
        const r = node.getBoundingClientRect()
        return r.width > 0 && r.right > maxWidth + 1
      })
      .slice(0, 5)
      .map((node) => `${node.tagName.toLowerCase()}:${node.textContent?.slice(0, 24)} → ${Math.round(node.getBoundingClientRect().right)}`)
    return {
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      modalOverflow: el.scrollWidth > el.clientWidth,
      offenders,
    }
  }, width)
  expect(overflow).toEqual({ docOverflow: false, modalOverflow: false, offenders: [] })
}

for (const width of [440, 320]) {
  test(`Brief photo matching fits cleanly at ${width}px without loading the model`, async ({ page }) => {
    await page.setViewportSize({ width, height: 956 })
    const modelRequests = []
    await page.route('**/*', (route) => {
      const url = route.request().url()
      if (/huggingface|xenova|onnx/i.test(url)) modelRequests.push(url)
      return route.continue()
    })

    // 1. Artists indexed, Idea photo NOT yet indexed -> Compare prompt shown, no model load.
    await openDemo(page, '/brief')
    await seedBriefPhotoFixture(page, { indexIdeaPhoto: false })
    await page.goto('/brief?idea=e2e-brief-photo-idea')

    const compare = page.getByRole('button', { name: 'Compare', exact: true })
    await expect(compare).toBeVisible()
    const compareBox = await compare.boundingBox()
    expect(compareBox.height).toBeGreaterThanOrEqual(44)
    expect(compareBox.x + compareBox.width).toBeLessThanOrEqual(width)
    await assertModalFits(page, width)
    await compare.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath(`brief-compare-${width}.png`), animations: 'disabled' })
    expect(modelRequests).toEqual([])

    // 2. Idea photo indexed -> matches Plan, shows closest photo & Close in look, fits cleanly.
    await seedBriefPhotoFixture(page, { indexIdeaPhoto: true })
    await page.goto('/brief?idea=e2e-brief-photo-idea')

    await expect(compare).toHaveCount(0)
    const list = page.getByRole('list', { name: 'Matching artists' })
    const first = list.getByRole('listitem').first()
    await expect(first).toContainText('ferrum_line')
    await expect(first).toContainText('Close in look')
    await expect(first).not.toContainText('0 match')
    expect(await first.locator('img').getAttribute('src')).toMatch(/shoulder-v4\.webp$/)
    expect((await first.getByRole('button').boundingBox()).height).toBeGreaterThanOrEqual(44)
    await first.getByRole('button').tap()
    await expect(first.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    await expect(first).toContainText('Linked')
    await assertModalFits(page, width)
    await list.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath(`brief-matched-${width}.png`), animations: 'disabled' })
    expect(modelRequests).toEqual([])

    // 3. Plan ranks the same artist first for the same Idea.
    await page.goto('/plan')
    const planFirst = page.getByRole('list', { name: 'Artists for Geometric shoulder study' }).getByRole('listitem').first()
    await expect(planFirst).toContainText('ferrum_line')
    await expect(planFirst).toContainText('Close in look')
  })
}
