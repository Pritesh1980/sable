import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  parseCaptureArgs,
  requireLocalBaseUrl,
  resolveRunPlan,
} from '../../scripts/guideCapture/helpers.js'
import { GUIDE_SUITES } from '../../scripts/guideCapture/suites.js'

const RUNNER_PATH = fileURLToPath(new URL('../../scripts/captureGuide.mjs', import.meta.url))

describe('requireLocalBaseUrl', () => {
  it('accepts localhost and 127.0.0.1 URLs', () => {
    expect(requireLocalBaseUrl('http://localhost:5174')).toBe('http://localhost:5174')
    expect(requireLocalBaseUrl('http://127.0.0.1:4181')).toBe('http://127.0.0.1:4181')
  })

  it('rejects remote hosts and invalid URLs', () => {
    expect(() => requireLocalBaseUrl('https://pritesh1980.github.io/sable/')).toThrow(/local/)
    expect(() => requireLocalBaseUrl('not-a-url')).toThrow(/Invalid/)
  })
})

describe('parseCaptureArgs', () => {
  it('supports repeatable and comma-separated --only and --suite flags', () => {
    const parsed = parseCaptureArgs(
      ['--only', 'wall,concept-arm', '--only', 'show-pack', '--suite', 'core,arm', '--url', 'http://localhost:15500', '--out', '/tmp/out'],
      {},
    )
    expect([...parsed.only]).toEqual(['wall', 'concept-arm', 'show-pack'])
    expect(parsed.suiteNames).toEqual(['core', 'arm'])
    expect(parsed.url).toBe('http://localhost:15500')
    expect(parsed.out).toBe('/tmp/out')
    expect(parsed.list).toBe(false)
  })

  it('falls back to GUIDE_ONLY, GUIDE_URL, and REFINEMENT_URL without mixing demo and refinement URLs', () => {
    const parsed = parseCaptureArgs([], {
      GUIDE_ONLY: 'nav-more, manage-list',
      GUIDE_URL: 'http://localhost:15474',
    })
    expect([...parsed.only]).toEqual(['nav-more', 'manage-list'])
    expect(parsed.url).toBe('http://localhost:15474')
    expect(parsed.refinementUrl).toBe('')

    const explicit = parseCaptureArgs(
      ['--refinement-url', 'http://localhost:4181'],
      { GUIDE_URL: 'http://localhost:5174' },
    )
    expect(explicit.url).toBe('http://localhost:5174')
    expect(explicit.refinementUrl).toBe('http://localhost:4181')
  })

  it('rejects unknown CLI flags loudly', () => {
    expect(() => parseCaptureArgs(['--bogus'], {})).toThrow()
  })
})

describe('resolveRunPlan', () => {
  it('has strictly disjoint screenshot ownership across all suites', () => {
    const seen = new Set()
    for (const suite of GUIDE_SUITES) {
      for (const shot of suite.shots) {
        expect(seen.has(shot), `duplicate shot: ${shot}`).toBe(false)
        seen.add(shot)
      }
    }
    expect(seen.size).toBeGreaterThan(30)
  })

  it('runs all default local-demo suites (excluding refinement) when no filters are passed', () => {
    const plan = resolveRunPlan(GUIDE_SUITES)
    expect(plan.map((s) => s.name)).not.toContain('refinement')
    expect(plan.map((s) => s.name)).toEqual(['core', 'layout', 'intake', 'brief-card', 'concept-ideas', 'arm', 'show-pack'])
  })

  it('selects only the owning suites for --only, including refinement when requested', () => {
    expect(resolveRunPlan(GUIDE_SUITES, { only: new Set(['concept-arm', 'show-pack']) }).map((s) => s.name))
      .toEqual(['arm', 'show-pack'])
    expect(resolveRunPlan(GUIDE_SUITES, { only: new Set(['concept-refinement']) }).map((s) => s.name))
      .toEqual(['refinement'])
  })

  it('validates unknown suite names, unknown shots, and mismatched --suite + --only', () => {
    expect(() => resolveRunPlan(GUIDE_SUITES, { suiteNames: ['nope'] })).toThrow(/Unknown guide suite/)
    expect(() => resolveRunPlan(GUIDE_SUITES, { only: new Set(['no-such-shot']) })).toThrow(/Unknown guide shot/)
    expect(() => resolveRunPlan(GUIDE_SUITES, { suiteNames: ['arm'], only: new Set(['show-pack']) }))
      .toThrow(/not in selected suite/)
  })
})

describe('captureGuide CLI', () => {
  it('lists all suites and shots with --list and exits 0', () => {
    const res = spawnSync(process.execPath, [RUNNER_PATH, '--list'], { encoding: 'utf8' })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('core:')
    expect(res.stdout).toContain('arm: concept-arm')
    expect(res.stdout).toContain('refinement (requires refinement server):')
  })
})
