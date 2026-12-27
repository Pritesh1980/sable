import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import {
  auditBuildDir,
  formatMarkdownSummary,
  parseHtmlEntryAssets,
  parseSwManifest,
} from '../../scripts/bundleAudit'

const SCRIPT_PATH = resolve('scripts/bundleAudit.js')

function withTempDist(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'sable-bundle-audit-'))
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = join(dir, rel)
      mkdirSync(join(full, '..'), { recursive: true })
      writeFileSync(full, content)
    }
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function minimalDist(base = '/', overrides = {}) {
  const manifest = overrides.manifest ?? [
    `${base}assets/index-aaa.js`,
    `${base}assets/index-bbb.css`,
    `${base}assets/three.module-ccc.js`,
    `${base}models/arm-upper.glb`,
    `${base}models/arm-forearm.glb`,
  ]
  const html = overrides.html ?? `<!doctype html><html><head>
    <link href="https://fonts.googleapis.com/css2?family=Marcellus" rel="stylesheet" />
    <script crossorigin src="${base}assets/index-aaa.js" type="module"></script>
    <link rel="modulepreload" crossorigin href="${base}assets/rolldown-runtime-ddd.js">
    <link rel="stylesheet" crossorigin href="${base}assets/index-bbb.css">
  </head><body></body></html>`
  return {
    'index.html': html,
    'sw.js': `const BUILD_MANIFEST = ${JSON.stringify(manifest)}\n`,
    'assets/index-aaa.js': overrides.entryJs ?? 'console.log("hello")\n',
    'assets/rolldown-runtime-ddd.js': 'export const r = 1\n',
    'assets/index-bbb.css': overrides.entryCss ?? 'body{color:#fff}\n',
    'assets/three.module-ccc.js': 'export const t = 1\n',
    'models/arm-upper.glb': 'glb-upper',
    'models/arm-forearm.glb': 'glb-forearm',
    ...overrides.extraFiles,
  }
}

describe('parseHtmlEntryAssets', () => {
  it('parses module scripts, modulepreloads, and local stylesheets regardless of attribute order', () => {
    const html = `
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Marcellus" />
      <script crossorigin src="/sable/assets/app-123.js" type="module"></script>
      <link href="/sable/assets/runtime-456.js" rel="modulepreload" />
      <link crossorigin href="/sable/assets/app-789.css" rel="stylesheet" />
    `
    expect(parseHtmlEntryAssets(html, '/sable/')).toEqual({
      scripts: ['assets/app-123.js'],
      preloads: ['assets/runtime-456.js'],
      stylesheets: ['assets/app-789.css'],
    })
  })
})

describe('parseSwManifest', () => {
  it('extracts BUILD_MANIFEST array from built sw.js', () => {
    expect(parseSwManifest('const BUILD_MANIFEST = ["/a.js","/b.css"]\n')).toEqual(['/a.js', '/b.css'])
  })

  it('throws when BUILD_MANIFEST is missing', () => {
    expect(() => parseSwManifest('const nope = []')).toThrow(/BUILD_MANIFEST/)
  })
})

describe('auditBuildDir', () => {
  it('passes a clean root build and produces a Markdown summary', () => {
    withTempDist(minimalDist('/'), (dir) => {
      const report = auditBuildDir(dir, { base: '/' })
      expect(report.ok).toBe(true)
      expect(report.violations).toEqual([])
      const md = formatMarkdownSummary(report)
      expect(md).toContain('### Bundle & PWA Precache Audit')
      expect(md).toContain('**PASS**')
      expect(md).toContain('assets/index-aaa.js')
    })
  })

  it('passes a clean /sable/ subpath build', () => {
    withTempDist(minimalDist('/sable/'), (dir) => {
      const report = auditBuildDir(dir, { base: '/sable/' })
      expect(report.ok).toBe(true)
      expect(report.summary.base).toBe('/sable/')
      expect(report.summary.precacheCount).toBe(5)
    })
  })

  it('fails when entry JS or CSS exceeds gzip budgets', () => {
    withTempDist(minimalDist('/'), (dir) => {
      const report = auditBuildDir(dir, {
        base: '/',
        budgets: {
          entryJsGzipBytes: 10,
          entryCssGzipBytes: 10,
          maxPrecacheRawBytes: 100_000,
          forbiddenEntryChunkPatterns: [],
          forbiddenEntryStrings: [],
          forbiddenPrecachePatterns: [],
          requiredPrecachePatterns: [],
        },
      })
      expect(report.ok).toBe(false)
      expect(report.violations.some((v) => v.includes('Entry JS gzip'))).toBe(true)
      expect(report.violations.some((v) => v.includes('Entry CSS gzip'))).toBe(true)
    })
  })

  it('fails when heavy optional runtime chunks or markers leak into entry JS', () => {
    const files = minimalDist('/', {
      html: `<!doctype html><html><head>
        <script type="module" src="/assets/index-aaa.js"></script>
        <link rel="modulepreload" href="/assets/three.module-ccc.js">
        <link rel="stylesheet" href="/assets/index-bbb.css">
      </head><body></body></html>`,
      entryJs: 'const x = "THREE.WebGLRenderer onnxruntime-web"\n',
    })
    withTempDist(files, (dir) => {
      const report = auditBuildDir(dir, { base: '/' })
      expect(report.ok).toBe(false)
      expect(report.violations.some((v) => v.includes('Forbidden heavy chunk'))).toBe(true)
      expect(report.violations.some((v) => v.includes('THREE.WebGLRenderer'))).toBe(true)
      expect(report.violations.some((v) => v.includes('onnxruntime-web'))).toBe(true)
    })
  })

  it('fails on missing, forbidden, or missing-required precache entries and size overflow', () => {
    const files = minimalDist('/', {
      manifest: [
        '/assets/index-aaa.js',
        '/assets/missing-zzz.js',
        '/assets/transformers.web-123.js',
        '/assets/ort-wasm-456.wasm',
        '/guide/wall.png',
      ],
      extraFiles: {
        'assets/transformers.web-123.js': 'ml',
        'assets/ort-wasm-456.wasm': 'wasm',
        'guide/wall.png': 'png',
      },
    })
    withTempDist(files, (dir) => {
      const report = auditBuildDir(dir, {
        base: '/',
        budgets: {
          entryJsGzipBytes: 100_000,
          entryCssGzipBytes: 100_000,
          maxPrecacheRawBytes: 5,
          forbiddenEntryChunkPatterns: [],
          forbiddenEntryStrings: [],
          forbiddenPrecachePatterns: [/transformers\.web/i, /\.wasm$/i, /\/guide\//],
          requiredPrecachePatterns: [/\/models\/arm-upper\.glb$/],
        },
      })
      expect(report.ok).toBe(false)
      expect(report.violations.some((v) => v.includes('missing on disk: /assets/missing-zzz.js'))).toBe(true)
      expect(report.violations.some((v) => v.includes('transformers.web-123.js'))).toBe(true)
      expect(report.violations.some((v) => v.includes('ort-wasm-456.wasm'))).toBe(true)
      expect(report.violations.some((v) => v.includes('/guide/wall.png'))).toBe(true)
      expect(report.violations.some((v) => v.includes('Required offline asset missing'))).toBe(true)
      expect(report.violations.some((v) => v.includes('SW precache raw size'))).toBe(true)
      expect(formatMarkdownSummary(report)).toContain('#### Violations')
    })
  })

  it('fails when a renamed ML chunk leaks into the precache manifest by content marker', () => {
    const files = minimalDist('/', {
      manifest: [
        '/assets/index-aaa.js',
        '/assets/index-bbb.css',
        '/assets/three.module-ccc.js',
        '/assets/renamed-ml-chunk-xyz.js',
        '/models/arm-upper.glb',
        '/models/arm-forearm.glb',
      ],
      extraFiles: {
        'assets/renamed-ml-chunk-xyz.js': 'import "onnxruntime-web"\n',
      },
    })
    withTempDist(files, (dir) => {
      const report = auditBuildDir(dir, { base: '/' })
      expect(report.ok).toBe(false)
      expect(report.violations.some((v) => v.includes('onnxruntime-web') && v.includes('renamed-ml-chunk-xyz.js'))).toBe(true)
    })
  })
})

describe('bundleAudit CLI', () => {
  it('exits 0 on a passing build and appends summary to GITHUB_STEP_SUMMARY', () => {
    withTempDist(minimalDist('/'), (dir) => {
      const summaryFile = join(dir, 'summary.md')
      const res = spawnSync(process.execPath, [SCRIPT_PATH, '--dir', dir, '--base', '/'], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
      })
      expect(res.status).toBe(0)
      expect(res.stdout).toContain('[bundle-audit] PASS')
      const md = readFileSync(summaryFile, 'utf8')
      expect(md).toContain('### Bundle & PWA Precache Audit')
      expect(md).toContain('**PASS**')
    })
  })

  it('exits 1 on a failing build, logs violations, and writes summary', () => {
    const files = minimalDist('/', {
      entryJs: 'const marker = "onnxruntime-web"\n',
    })
    withTempDist(files, (dir) => {
      const summaryFile = join(dir, 'summary.md')
      const res = spawnSync(process.execPath, [SCRIPT_PATH, '--dir', dir, '--base', '/'], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
      })
      expect(res.status).toBe(1)
      expect(res.stderr).toContain('onnxruntime-web')
      const md = readFileSync(summaryFile, 'utf8')
      expect(md).toContain('**FAIL**')
      expect(md).toContain('#### Violations')
    })
  })

  it('fails loudly on unknown CLI flags instead of silently auditing dist/', () => {
    const res = spawnSync(process.execPath, [SCRIPT_PATH, '--bogus'], { encoding: 'utf8' })
    expect(res.status).not.toBe(0)
  })
})
