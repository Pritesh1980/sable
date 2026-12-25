import { test, expect, waitForWorkerControl } from './fixtures'
import { faultyHost } from './fixtures/faultyHost'

// Sable has to open at a convention with a bad signal, whatever its host did
// last (#320). src/test/swOffline.test.js covers every case against a fake
// network; these run the built worker in a real browser.
test.use({ serviceWorkers: 'allow' })

// The one online visit that installs the worker. No second visit: that would
// hide a worker that only works once it has been used.
async function installFrom(host, page) {
  await page.goto(`${host.url}/?demo=1`)
  await waitForWorkerControl(page)
}

const expectSable = (page) => expect(page.getByRole('navigation').first()).toBeVisible()

for (const [fault, shown] of [
  ['signIn', 'Sign in first'],
  ['redirect', 'Sign in first'],
]) {
  test(`opens offline after the host answered with a sign-in page (${fault})`, async ({ page }) => {
    const host = await faultyHost()
    try {
      await installFrom(host, page)
      host.fault = fault
      await page.goto(`${host.url}/gallery`)
      await expect(page.getByText(shown)).toBeVisible()
      host.fault = 'down'
      await page.goto(`${host.url}/gallery`)
      await expectSable(page)
    } finally { await host.close() }
  })
}

test('opens while the host is failing', async ({ page }) => {
  const host = await faultyHost()
  try {
    await installFrom(host, page)
    host.fault = 'failing'
    await page.goto(`${host.url}/gallery`)
    await expectSable(page)
  } finally { await host.close() }
})

test('opens within seconds when the signal is there but nothing gets through', async ({ page }) => {
  const host = await faultyHost()
  try {
    await installFrom(host, page)
    host.fault = 'stalled'
    await page.goto(`${host.url}/gallery`, { timeout: 8_000 })
    await expectSable(page)
  } finally { await host.close() }
})

test('opens offline after one visit to a host that redirects index.html', async ({ page }) => {
  const host = await faultyHost({ redirectsIndex: true })
  try {
    await installFrom(host, page)
    host.fault = 'down'
    await page.goto(`${host.url}/gallery`)
    await expectSable(page)
  } finally { await host.close() }
})
