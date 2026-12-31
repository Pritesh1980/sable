// Touch-target audit (issue #73) — `npm run audit:targets`.
//
// Walks the app's routes in a real mobile browser context and measures every
// interactive control, reporting anything under 44x44. This exists because the
// source-scan guard in `src/test/a11yAffordances.spec.js` provably cannot do the
// job: it reads `w-N`/`h-N` classes, so a control sized by padding is invisible
// to it, and a `<button>{label}</button>` cannot be told apart from one holding a
// sentence. The Artists view switcher sat at 24x28 for months with a green suite.
//
// The judgement lives in `src/a11y/touchTargets.js` and is unit-tested; this file
// is only the browser half, deliberately thin.
//
// Prerequisites: a dev or preview server on the local backend, and Playwright's
// browsers (`npx playwright install chromium`). See docs/MAINTAINING.md.
//
//   VITE_BACKEND=local npm run dev -- --port 5174
//   npm run audit:targets -- http://localhost:5174
//   npm run audit:targets -- http://localhost:5174 --check   # exit 1 on offenders/occlusion
import { appendFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { MIN_TARGET_PX, summarise, formatOffender } from '../src/a11y/touchTargets.js'

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { check: { type: 'boolean', default: false } },
  allowPositionals: true,
  strict: true,
})

const BASE = (positionals[0] || 'http://localhost:5174').replace(/\/$/, '')
const CHECK_MODE = values.check
const ROUTES = ['/', '/gallery', '/brief', '/conventions', '/studios', '/concepts', '/settings', '/help']
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', 'fonts.googleapis.com', 'fonts.gstatic.com'])
const INTERACTIVE_SELECTOR = 'button, a[href], [role="button"], input:not([type="hidden"]), select, textarea, summary'

// A phone viewport is not a phone: only a mobile context reports `hover: none`,
// which decides whether hover-revealed controls are on screen at all. Same
// reasoning as the screenshot recipe.
const CONTEXT = {
  viewport: { width: 430, height: 920 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block',
}

// Occlusion needs each control scrolled into the middle of the screen first:
// the fixed bottom nav covers whatever happens to be under it, which is every
// control on every page at some scroll position, and reporting that would bury
// the real finding — a control enlarged until it covers its neighbour.
const findOccludedInPage = (selector) => {
  const covered = []
  const els = [...document.querySelectorAll(selector)]
  for (let index = 0; index < els.length; index++) {
    const el = els[index]
    el.scrollIntoView({ block: 'center', inline: 'center' })
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    if (cx < 0 || cx > innerWidth || cy < 0 || cy > innerHeight) continue
    // Still clipped by a rail or drawer it could not be scrolled inside.
    let clipped = false
    for (let a = el.parentElement; a && !clipped; a = a.parentElement) {
      const st = getComputedStyle(a)
      if (!/(auto|scroll|hidden)/.test(st.overflowX + st.overflowY)) continue
      const ar = a.getBoundingClientRect()
      if (cx < ar.left || cx > ar.right || cy < ar.top || cy > ar.bottom) clipped = true
    }
    if (clipped) continue
    const hit = document.elementFromPoint(cx, cy)
    if (!hit || el.contains(hit) || hit.contains(el)) continue
    covered.push(index)
  }
  return covered
}

const measureInPage = (selector) => [...document.querySelectorAll(selector)].map((el) => {
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  const own = (el.textContent || '').trim()
  const paragraph = el.closest('p')
  return {
    tag: el.tagName,
    // An identifier for the report, NOT the computed accessible name — those
    // differ, and conflating them is how a glyph-only button reads as fine
    // here while announcing as "⊞" to a screen reader (codex review).
    label: (el.getAttribute('aria-label') || el.title || own || '').trim(),
    width: r.width,
    height: r.height,
    visibility: cs.visibility,
    display: cs.display,
    pointerEvents: cs.pointerEvents,
    disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
    inNav: Boolean(el.closest('nav')),
    // Text around the control, so a <p> used as a wrapper for one call to
    // action is not mistaken for prose.
    proseAround: paragraph ? Math.max(0, (paragraph.textContent || '').trim().length - own.length) : 0,
    // Does a tap at the centre actually reach this control? Enlarging targets
    // is what makes them cover each other, and size alone cannot see it.
    // Filled in by the occlusion pass below, which has to scroll.
    occluded: false,
  }
})

const browser = await chromium.launch()
const context = await browser.newContext(CONTEXT)
await context.route('**/*', (route) => {
  const { hostname } = new URL(route.request().url())
  return ALLOWED_HOSTS.has(hostname) ? route.continue() : route.abort()
})
const page = await context.newPage()

// Seed the fictional demo dataset so pages have real content to measure; an
// empty app has almost no controls and would audit as clean.
await page.goto(`${BASE}/?demo=1`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)

// Fail loudly rather than measure the wrong thing. Pointed at a server on a
// non-local backend, `?demo=1` does not seed and every route renders the same
// Login page — the audit would then report a tidy handful of controls and look
// like good news (codex review).
const seeded = await page.evaluate(() => ({
  onLogin: /sign in|no account/i.test(document.body.textContent || ''),
  artists: document.body.textContent?.includes('Mora Vane'),
}))
if (seeded.onLogin || !seeded.artists) {
  console.error(
    `\nNot signed in to the demo at ${BASE} — the audit would measure the Login page under every route.\n` +
      'Start the server on the local backend: VITE_BACKEND=local npm run dev -- --port 5174\n',
  )
  await browser.close()
  process.exit(1)
}

const all = []
const routeStats = []
for (const route of ROUTES) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(800)
  // Wait for an interactive control OUTSIDE <nav>, because <Nav> sits outside
  // the route <Suspense> boundary and resolves even while a lazy page is blank.
  await page.waitForFunction(
    (sel) => [...document.querySelectorAll(sel)].some((el) => {
      if (el.closest('nav')) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }),
    INTERACTIVE_SELECTOR,
    { timeout: 10000 },
  ).catch(() => {})
  const found = await page.evaluate(measureInPage, INTERACTIVE_SELECTOR)
  const pageControls = found.filter((el) => !el.inNav && el.width > 0 && el.height > 0).length
  routeStats.push({ route, total: found.length, pageControls })
  if (pageControls === 0) {
    console.error(`  ! ${route} rendered no non-nav controls — route may not have loaded`)
  }
  // Positional identity: both passes walk the same selector in document order,
  // so index is the only thing that distinguishes six identical rank buttons.
  const covered = new Set(await page.evaluate(findOccludedInPage, INTERACTIVE_SELECTOR))
  all.push(...found.map((el, i) => ({ ...el, route, occluded: covered.has(i) })))
}

await browser.close()

const { checked, offenders, uniqueOffenders, occluded, byRoute } = summarise(all, MIN_TARGET_PX)
const emptyRoutes = routeStats.filter((r) => r.pageControls === 0).map((r) => r.route)
const ok = uniqueOffenders.length === 0 && occluded.length === 0 && emptyRoutes.length === 0

console.log(`\nTouch-target audit — minimum ${MIN_TARGET_PX}x${MIN_TARGET_PX}, ${CONTEXT.viewport.width}x${CONTEXT.viewport.height} mobile context`)
console.log(`checked ${checked} controls across ${ROUTES.length} routes`)
for (const stat of routeStats) {
  console.log(`  ${stat.route.padEnd(14)} ${String(stat.total).padStart(3)} total, ${String(stat.pageControls).padStart(3)} page`)
}
console.log(`under ${MIN_TARGET_PX}pt: ${offenders.length} sightings, ${uniqueOffenders.length} distinct controls`)
if (emptyRoutes.length > 0) {
  console.log(`empty routes (no non-nav controls): ${emptyRoutes.join(', ')}`)
}
console.log('')
for (const [route, count] of Object.entries(byRoute).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(3)}  ${route}`)
}
// The distinct list is the worklist; the raw count mostly measures how many
// routes the shared shell appears on.
console.log('')
if (occluded.length > 0) {
  console.log(`\ncovered by something else — a tap at the centre misses (${occluded.length}):`)
  for (const el of occluded) console.log('  ' + formatOffender(el))
  console.log('')
}

for (const el of uniqueOffenders) {
  const repeats = el.sightings > 1 ? `  x${el.sightings}` : ''
  const shared = el.routes.length > 1 ? ` across ${el.routes.length} routes` : ''
  console.log(formatOffender(el) + repeats + shared)
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    '### Mobile Touch-Target Audit',
    '',
    `Status: **${ok ? 'PASS' : 'FAIL'}** · Minimum: **${MIN_TARGET_PX}×${MIN_TARGET_PX}px** · Viewport: **${CONTEXT.viewport.width}×${CONTEXT.viewport.height}**`,
    '',
    '| Metric | Count |',
    '|---|---:|',
    `| Controls checked | ${checked} |`,
    `| Routes audited | ${ROUTES.length} |`,
    `| Empty routes | ${emptyRoutes.length} |`,
    `| Undersized (distinct) | ${uniqueOffenders.length} |`,
    `| Occluded | ${occluded.length} |`,
    '',
    '| Route | Total | Page controls |',
    '|---|---:|---:|',
    ...routeStats.map((r) => `| \`${r.route}\` | ${r.total} | ${r.pageControls} |`),
  ]
  if (!ok) {
    lines.push('', '#### Findings', '')
    for (const route of emptyRoutes) lines.push(`- Empty route (no non-nav controls): \`${route}\``)
    for (const el of occluded) lines.push(`- Occluded: \`${formatOffender(el)}\``)
    for (const el of uniqueOffenders) lines.push(`- Undersized: \`${formatOffender(el)}\``)
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n\n`)
}

if (CHECK_MODE && !ok) {
  process.exit(1)
}
// Default reporting mode exits 0 so exploratory local runs do not block work.
process.exit(0)
