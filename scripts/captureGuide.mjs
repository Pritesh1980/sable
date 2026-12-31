// Unified guide screenshot runner (`npm run capture:guide`).
// Replaces the 8 separate capture*Guide.mjs scripts with one shared runner:
//   npm run capture:guide
//   npm run capture:guide -- --only concept-arm,show-pack
//   npm run capture:guide -- --suite intake
//   npm run capture:guide -- --suite refinement --url http://localhost:4181
//   npm run capture:guide -- --list
//
// Still accepts GUIDE_URL and GUIDE_ONLY env vars for backwards compatibility.
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import {
  parseCaptureArgs,
  requireLocalBaseUrl,
  resolveRunPlan,
  writeScreenshots,
} from './guideCapture/helpers.js'
import { GUIDE_SUITES } from './guideCapture/suites.js'

const DEFAULT_OUTPUT = fileURLToPath(new URL('../public/guide/', import.meta.url))
const args = parseCaptureArgs(process.argv.slice(2))

if (args.list) {
  for (const suite of GUIDE_SUITES) {
    const note = suite.requiresRefinementServer ? ' (requires refinement server)' : ''
    console.log(`${suite.name}${note}: ${suite.shots.join(', ')}`)
  }
  process.exit(0)
}

const plan = resolveRunPlan(GUIDE_SUITES, args)
const outputDir = args.out || DEFAULT_OUTPUT
const screenshots = new Map()

// Validate every target URL up front before launching Chromium.
const resolvedUrls = new Map()
for (const suite of plan) {
  const raw = suite.requiresRefinementServer
    ? (args.url || process.env.REFINEMENT_URL || 'http://localhost:4181')
    : (args.url || 'http://localhost:5174')
  resolvedUrls.set(suite.name, requireLocalBaseUrl(raw))
}

const browser = await chromium.launch()
try {
  for (const suite of plan) {
    console.log(`Running guide suite: ${suite.name} (${resolvedUrls.get(suite.name)})`)
    await suite.run({
      browser,
      baseURL: resolvedUrls.get(suite.name),
      screenshots,
      only: args.only,
    })
  }
} finally {
  await browser.close()
}

// Keep writes to Vite's public directory out of the running browser session.
const missing = [...args.only].filter((name) => !screenshots.has(name))
if (missing.length > 0) {
  throw new Error(`Requested guide shot(s) were not captured: ${missing.join(', ')}`)
}
await writeScreenshots(screenshots, outputDir)
console.log(`Wrote ${screenshots.size} guide screenshot(s) to ${outputDir}`)
