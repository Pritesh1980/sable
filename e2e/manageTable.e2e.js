import { test, expect, openDemo } from './fixtures'

// Manage's artist table sits in a card that clips (`overflow-hidden`), so a
// table wider than the card never shows as page overflow: the expand chevron
// and the right side of an open row (Notes, Remove artist) are just cut off.
// Real handles are longer than the demo's, so one is lengthened here.

for (const width of [320, 390, 440]) {
  test.describe(`Manage table at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('fits its card, open row included', async ({ page }) => {
      await openDemo(page, '/gallery?mode=manage')
      const table = page.locator('table')
      await expect(table).toBeVisible()
      await table.locator('tbody tr').first().locator('td').first().locator('p').first()
        .evaluate((el) => { el.textContent = '@johndarktattoo_studio' })
      await table.locator('tbody tr').first().locator('td').first().click()
      const remove = page.getByRole('button', { name: 'Remove artist' })
      await expect(remove).toBeVisible()

      const fit = await table.evaluate((el) => {
        const card = el.parentElement.getBoundingClientRect()
        const right = (node) => node.getBoundingClientRect().right
        const notes = document.querySelector('input[placeholder="Notes about this artist…"]')
        return {
          card: Math.round(card.right),
          table: Math.round(right(el)),
          notes: Math.round(right(notes)),
          remove: Math.round(right([...el.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Remove artist'))),
          chevron: Math.round(right(el.querySelector('tbody tr td:last-child span'))),
        }
      })
      expect(fit.table, JSON.stringify(fit)).toBeLessThanOrEqual(fit.card)
      expect(fit.notes, JSON.stringify(fit)).toBeLessThanOrEqual(fit.card)
      expect(fit.remove, JSON.stringify(fit)).toBeLessThanOrEqual(fit.card)
      expect(fit.chevron, JSON.stringify(fit)).toBeLessThanOrEqual(fit.card)
    })
  })
}
