import { test, expect, openDemo } from './fixtures'

// iOS Safari zooms in when a text field under 16px takes focus, and stays
// zoomed after it blurs: the page is then cut off on the right and the nav
// loses More (#303, found on the owner's phone). On a touch screen every
// field the keyboard can open must be at least 16px.

const TEXT_FIELDS = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]):not([type=color]), textarea, select'

async function smallFields(page) {
  return page.locator(TEXT_FIELDS).evaluateAll((fields) => fields
    .filter((el) => el.getBoundingClientRect().width > 0)
    .map((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), name: el.getAttribute('aria-label') || el.placeholder || el.name || el.tagName }))
    .filter(({ size }) => size < 16)
    .map(({ size, name }) => `${name}: ${size}px`))
}

test('no text field on a phone is small enough to make Safari zoom', async ({ page }) => {
  await openDemo(page, '/gallery?mode=manage')
  const failures = []
  const check = async (where) => {
    const small = await smallFields(page)
    if (small.length) failures.push(`${where}: ${small.join(', ')}`)
  }
  await expect(page.getByPlaceholder('Search artists…')).toBeVisible()
  await check('Manage')

  await page.goto('/plan')
  await expect(page.locator('select').first()).toBeVisible()
  await check('Plan')

  await page.goto('/gallery')
  await page.getByRole('main').getByRole('button', { name: '+ Add', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Add an artist' })).toBeVisible()
  await check('Add an artist')

  await page.goto('/brief')
  await page.getByRole('button', { name: 'New idea' }).click()
  await expect(page.getByRole('button', { name: '← Back' }).first()).toBeVisible()
  await check('Idea editor')
  // The floor lifts small fields only: the display-size title keeps its size.
  expect(await page.getByPlaceholder('Idea title…').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(20)

  expect(failures, failures.join('\n')).toEqual([])
})
