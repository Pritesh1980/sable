import { test, expect, openDemo } from './fixtures'

// The 16px floor for text fields (#303) is for touch screens, where iOS zooms
// on focus. With a mouse, fields keep their designed size.
test('laptop fields keep their own size', async ({ page }) => {
  await openDemo(page, '/gallery?mode=manage')
  const search = page.getByPlaceholder('Search artists…')
  await expect(search).toBeVisible()
  expect(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(16)
})
