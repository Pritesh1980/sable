// Shared helpers for `npm run capture:guide` (scripts/captureGuide.mjs).
// Pure argument/plan helpers live here alongside the thin Playwright wrappers
// so unit tests (src/test/guideCapture.test.js) cover selection and safety rules.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { expect } from '@playwright/test'

export const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])
export const ALLOWED_ROUTE_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
])

export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

export function requireLocalBaseUrl(rawUrl) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid guide server URL: ${rawUrl}`)
  }
  if (!ALLOWED_LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`Guide capture requires an isolated local offline server (got ${parsed.hostname})`)
  }
  return rawUrl
}

function splitList(values) {
  if (!values || values.length === 0) return []
  return values
    .flatMap((entry) => entry.split(','))
    .map((item) => item.trim())
    .filter(Boolean)
}

export function parseCaptureArgs(argv, env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      only: { type: 'string', multiple: true },
      suite: { type: 'string', multiple: true },
      url: { type: 'string' },
      'refinement-url': { type: 'string' },
      out: { type: 'string' },
      list: { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  })
  const onlyList = splitList(values.only ?? (env.GUIDE_ONLY ? [env.GUIDE_ONLY] : []))
  const suiteNames = splitList(values.suite)
  return {
    only: new Set(onlyList),
    suiteNames,
    url: values.url || env.GUIDE_URL || '',
    refinementUrl: values['refinement-url'] || env.REFINEMENT_URL || '',
    out: values.out || '',
    list: values.list,
  }
}

export function resolveRunPlan(suites, { only = new Set(), suiteNames = [] } = {}) {
  const byName = new Map(suites.map((suite) => [suite.name, suite]))
  const knownShots = new Map()
  for (const suite of suites) {
    for (const shot of suite.shots) {
      if (knownShots.has(shot)) {
        throw new Error(`Duplicate guide shot "${shot}" owned by both ${knownShots.get(shot)} and ${suite.name}`)
      }
      knownShots.set(shot, suite.name)
    }
  }

  for (const name of suiteNames) {
    if (!byName.has(name)) {
      throw new Error(`Unknown guide suite "${name}". Valid suites: ${suites.map((s) => s.name).join(', ')}`)
    }
  }

  const unknownShots = [...only].filter((shot) => !knownShots.has(shot))
  if (unknownShots.length > 0) {
    throw new Error(`Unknown guide shot(s): ${unknownShots.join(', ')}`)
  }

  if (suiteNames.length > 0) {
    const selected = [...new Set(suiteNames)].map((name) => byName.get(name))
    if (only.size > 0) {
      const covered = new Set(selected.flatMap((suite) => suite.shots))
      const outside = [...only].filter((shot) => !covered.has(shot))
      if (outside.length > 0) {
        throw new Error(`Shot(s) ${outside.join(', ')} are not in selected suite(s): ${suiteNames.join(', ')}`)
      }
    }
    return selected
  }

  if (only.size > 0) {
    const needed = new Set([...only].map((shot) => knownShots.get(shot)))
    return suites.filter((suite) => needed.has(suite.name))
  }

  return suites.filter((suite) => !suite.requiresRefinementServer)
}

export async function createGuideContext(browser, { baseURL, mobile = false, userAgent } = {}) {
  const options = {
    baseURL,
    serviceWorkers: 'block',
    viewport: mobile ? { width: 430, height: 920 } : { width: 1280, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
  }
  if (userAgent) options.userAgent = userAgent
  const context = await browser.newContext(options)
  await context.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url())
    return ALLOWED_ROUTE_HOSTS.has(hostname) ? route.continue() : route.abort()
  })
  return context
}

export async function waitForStablePage(page, { settleMs = 500, checkAnimations = false } = {}) {
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#root')).not.toBeEmpty()
  if (checkAnimations) {
    await page.evaluate(() => Promise.all(
      document.getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    ))
  }
  if (settleMs > 0) await page.waitForTimeout(settleMs)
  await expect.poll(() => page.evaluate(() => [...document.images].filter((img) => {
    const rect = img.getBoundingClientRect()
    return rect.width && rect.height && rect.top < innerHeight && rect.bottom > 0
      && (!img.complete || !img.naturalWidth)
  }).map((img) => img.src))).toEqual([])
}

export async function captureBuffered(page, name, screenshots, only, options = {}) {
  await waitForStablePage(page, options)
  if (only.size && !only.has(name)) return
  const shotOptions = { fullPage: false }
  if (options.animations) shotOptions.animations = options.animations
  screenshots.set(name, await page.screenshot(shotOptions))
  console.log(`Captured ${name}`)
}

export async function writeScreenshots(screenshots, outputDir) {
  await mkdir(outputDir, { recursive: true })
  for (const [name, png] of screenshots) {
    await writeFile(join(outputDir, `${name}.png`), png)
  }
}
