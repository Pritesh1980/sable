// Build-output and PWA precache auditor (`npm run audit:bundle`).
// Checks the built `dist/` (or `--dir <path>` with `--base <path>`) against
// gzip entry budgets, heavy-runtime isolation, and SW BUILD_MANIFEST integrity.
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs as parseNodeArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

export const DEFAULT_BUDGETS = {
  // Measured Dec 2026: entry JS ~134 KiB gzip, entry CSS ~14.3 KiB gzip,
  // SW precache ~4.91 MiB raw across 75 assets (headroom for organic growth).
  entryJsGzipBytes: 170 * 1024,
  entryCssGzipBytes: 24 * 1024,
  maxPrecacheRawBytes: 6 * 1024 * 1024,
  forbiddenEntryChunkPatterns: [/three\.module/i, /transformers\.web/i, /ort-wasm/i],
  forbiddenEntryStrings: ['THREE.WebGLRenderer', 'onnxruntime-web'],
  forbiddenPrecachePatterns: [
    /transformers\.web/i,
    /\.wasm$/i,
    /\/images\/artists\//,
    /\/guide\//,
    /\/audit\.html$/,
  ],
  forbiddenPrecacheStrings: ['onnxruntime-web'],
  requiredPrecachePatterns: [
    /\/assets\/three\.module-.*\.js$/,
    /\/models\/arm-upper\.glb$/,
    /\/models\/arm-forearm\.glb$/,
  ],
}

function getAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
  const match = re.exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3]) : null
}

function toLocalRelPath(rawUrl, base) {
  if (!rawUrl || /^[a-z]+:|^\/\//i.test(rawUrl)) return null
  const clean = rawUrl.split(/[?#]/, 1)[0]
  if (base !== '/' && !clean.startsWith(base)) return null
  const stripped = clean.startsWith(base) ? clean.slice(base.length) : clean.replace(/^\/+/, '')
  return stripped || null
}

export function parseHtmlEntryAssets(html, base = '/') {
  const scripts = []
  const preloads = []
  const stylesheets = []

  for (const match of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = match[0]
    if ((getAttr(tag, 'type') || '').toLowerCase() !== 'module') continue
    const rel = toLocalRelPath(getAttr(tag, 'src'), base)
    if (rel) scripts.push(rel)
  }

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0]
    const relAttr = (getAttr(tag, 'rel') || '').toLowerCase().split(/\s+/)
    const rel = toLocalRelPath(getAttr(tag, 'href'), base)
    if (!rel) continue
    if (relAttr.includes('modulepreload')) preloads.push(rel)
    if (relAttr.includes('stylesheet')) stylesheets.push(rel)
  }

  return {
    scripts: [...new Set(scripts)],
    preloads: [...new Set(preloads)],
    stylesheets: [...new Set(stylesheets)],
  }
}

export function parseSwManifest(swSource) {
  const match = /const BUILD_MANIFEST\s*=\s*(\[[\s\S]*?\])/.exec(swSource)
  if (!match) {
    throw new Error('bundleAudit: BUILD_MANIFEST array not found in sw.js')
  }
  const parsed = JSON.parse(match[1])
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new Error('bundleAudit: BUILD_MANIFEST must be an array of URL strings')
  }
  return parsed
}

function measureFile(filePath) {
  const content = readFileSync(filePath)
  return { rawBytes: content.byteLength, gzipBytes: gzipSync(content).byteLength, content }
}

function walkAssets(dir, root = dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? walkAssets(full, root) : [relative(root, full).split('\\').join('/')]
  })
}

export function auditBuildDir(distDir, { base = '/', budgets = DEFAULT_BUDGETS } = {}) {
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  const resolvedDist = resolve(distDir)
  const indexPath = join(resolvedDist, 'index.html')
  const swPath = join(resolvedDist, 'sw.js')
  const violations = []

  if (!existsSync(indexPath)) {
    throw new Error(`bundleAudit: missing ${indexPath}`)
  }
  if (!existsSync(swPath)) {
    throw new Error(`bundleAudit: missing ${swPath}`)
  }

  const entry = parseHtmlEntryAssets(readFileSync(indexPath, 'utf8'), normalizedBase)
  const entryJsFiles = [...new Set([...entry.scripts, ...entry.preloads])]
  const entryCssFiles = entry.stylesheets

  if (entry.scripts.length === 0) {
    violations.push('No module entry <script> found in index.html.')
  }
  if (entryCssFiles.length === 0) {
    violations.push('No local entry stylesheet <link> found in index.html.')
  }

  let entryJsRawBytes = 0
  let entryJsGzipBytes = 0
  for (const rel of entryJsFiles) {
    const full = join(resolvedDist, rel)
    if (!existsSync(full)) {
      violations.push(`Entry JS asset missing on disk: ${rel}`)
      continue
    }
    for (const re of budgets.forbiddenEntryChunkPatterns) {
      if (re.test(rel)) {
        violations.push(`Forbidden heavy chunk in entry JS/modulepreload: ${rel} (matched ${re})`)
      }
    }
    const { rawBytes, gzipBytes, content } = measureFile(full)
    entryJsRawBytes += rawBytes
    entryJsGzipBytes += gzipBytes
    const text = content.toString('utf8')
    for (const needle of budgets.forbiddenEntryStrings) {
      if (text.includes(needle)) {
        violations.push(`Forbidden runtime marker "${needle}" found inside entry JS: ${rel}`)
      }
    }
  }

  let entryCssRawBytes = 0
  let entryCssGzipBytes = 0
  for (const rel of entryCssFiles) {
    const full = join(resolvedDist, rel)
    if (!existsSync(full)) {
      violations.push(`Entry CSS asset missing on disk: ${rel}`)
      continue
    }
    const { rawBytes, gzipBytes } = measureFile(full)
    entryCssRawBytes += rawBytes
    entryCssGzipBytes += gzipBytes
  }

  if (entryJsGzipBytes > budgets.entryJsGzipBytes) {
    violations.push(
      `Entry JS gzip ${formatBytes(entryJsGzipBytes)} exceeds budget ${formatBytes(budgets.entryJsGzipBytes)}.`,
    )
  }
  if (entryCssGzipBytes > budgets.entryCssGzipBytes) {
    violations.push(
      `Entry CSS gzip ${formatBytes(entryCssGzipBytes)} exceeds budget ${formatBytes(budgets.entryCssGzipBytes)}.`,
    )
  }

  const manifest = parseSwManifest(readFileSync(swPath, 'utf8'))
  let precacheRawBytes = 0
  for (const url of manifest) {
    if (!url.startsWith(normalizedBase)) {
      violations.push(`Precache entry does not start with base "${normalizedBase}": ${url}`)
      continue
    }
    for (const re of budgets.forbiddenPrecachePatterns) {
      if (re.test(url)) {
        violations.push(`Forbidden entry in SW BUILD_MANIFEST: ${url} (matched ${re})`)
      }
    }
    const rel = url.slice(normalizedBase.length)
    const full = join(resolvedDist, rel)
    if (!existsSync(full) || !statSync(full).isFile()) {
      violations.push(`Precache entry missing on disk: ${url}`)
      continue
    }
    precacheRawBytes += statSync(full).size
    const forbiddenStrings = budgets.forbiddenPrecacheStrings ?? []
    if (forbiddenStrings.length > 0 && /\.(js|mjs)$/i.test(rel)) {
      const text = readFileSync(full, 'utf8')
      for (const needle of forbiddenStrings) {
        if (text.includes(needle)) {
          violations.push(`Forbidden runtime marker "${needle}" found inside precached JS: ${url}`)
        }
      }
    }
  }

  for (const re of budgets.requiredPrecachePatterns) {
    if (!manifest.some((url) => re.test(url))) {
      violations.push(`Required offline asset missing from SW BUILD_MANIFEST (matched ${re}).`)
    }
  }

  if (precacheRawBytes > budgets.maxPrecacheRawBytes) {
    violations.push(
      `SW precache raw size ${formatBytes(precacheRawBytes)} exceeds budget ${formatBytes(budgets.maxPrecacheRawBytes)}.`,
    )
  }

  const assetsDir = join(resolvedDist, 'assets')
  const topAssets = walkAssets(assetsDir)
    .map((rel) => {
      const full = join(assetsDir, rel)
      const size = statSync(full).size
      const isText = /\.(js|mjs|css)$/i.test(rel)
      const gzipBytes = isText ? gzipSync(readFileSync(full)).byteLength : null
      return { name: `assets/${rel}`, rawBytes: size, gzipBytes }
    })
    .sort((a, b) => b.rawBytes - a.rawBytes)
    .slice(0, 10)

  return {
    ok: violations.length === 0,
    violations,
    summary: {
      base: normalizedBase,
      entryJsFiles,
      entryCssFiles,
      entryJsRawBytes,
      entryJsGzipBytes,
      entryCssRawBytes,
      entryCssGzipBytes,
      precacheCount: manifest.length,
      precacheRawBytes,
      budgets: {
        entryJsGzipBytes: budgets.entryJsGzipBytes,
        entryCssGzipBytes: budgets.entryCssGzipBytes,
        maxPrecacheRawBytes: budgets.maxPrecacheRawBytes,
      },
      topAssets,
    },
  }
}

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KiB`
  return `${bytes} B`
}

export function formatMarkdownSummary(report) {
  const { summary, violations, ok } = report
  const check = (value, limit) => (value <= limit ? 'PASS' : 'FAIL')
  const lines = [
    '### Bundle & PWA Precache Audit',
    '',
    `Status: **${ok ? 'PASS' : 'FAIL'}** · Base: \`${summary.base}\` · Precache assets: **${summary.precacheCount}**`,
    '',
    '| Metric | Measured | Budget | Status |',
    '|---|---:|---:|---|',
    `| Entry JS (gzip) | ${formatBytes(summary.entryJsGzipBytes)} | ${formatBytes(summary.budgets.entryJsGzipBytes)} | ${check(summary.entryJsGzipBytes, summary.budgets.entryJsGzipBytes)} |`,
    `| Entry CSS (gzip) | ${formatBytes(summary.entryCssGzipBytes)} | ${formatBytes(summary.budgets.entryCssGzipBytes)} | ${check(summary.entryCssGzipBytes, summary.budgets.entryCssGzipBytes)} |`,
    `| SW Precache (raw) | ${formatBytes(summary.precacheRawBytes)} | ${formatBytes(summary.budgets.maxPrecacheRawBytes)} | ${check(summary.precacheRawBytes, summary.budgets.maxPrecacheRawBytes)} |`,
    '',
    '#### Largest built assets (`dist/assets/`)',
    '',
    '| Asset | Raw | Gzip |',
    '|---|---:|---:|',
    ...summary.topAssets.map(
      (a) => `| \`${a.name}\` | ${formatBytes(a.rawBytes)} | ${a.gzipBytes == null ? '—' : formatBytes(a.gzipBytes)} |`,
    ),
  ]

  if (violations.length) {
    lines.push('', '#### Violations', '', ...violations.map((v) => `- ${v}`))
  }

  return `${lines.join('\n')}\n`
}

function parseCliArgs(argv) {
  const { values } = parseNodeArgs({
    args: argv,
    options: {
      dir: { type: 'string', default: 'dist' },
      base: { type: 'string', default: process.env.VITE_BASE || '/' },
    },
    strict: true,
    allowPositionals: false,
  })
  return { dir: values.dir, base: values.base }
}

const isMain = (() => {
  if (!process.argv[1]) return false
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()
if (isMain) {
  const { dir, base } = parseCliArgs(process.argv.slice(2))
  const report = auditBuildDir(dir, { base })
  const md = formatMarkdownSummary(report)
  const { summary } = report
  console.log(
    `[bundle-audit] ${report.ok ? 'PASS' : 'FAIL'} (${summary.base}): `
    + `entry JS ${formatBytes(summary.entryJsGzipBytes)}/${formatBytes(summary.budgets.entryJsGzipBytes)} gzip, `
    + `entry CSS ${formatBytes(summary.entryCssGzipBytes)}/${formatBytes(summary.budgets.entryCssGzipBytes)} gzip, `
    + `precache ${summary.precacheCount} files ${formatBytes(summary.precacheRawBytes)}/${formatBytes(summary.budgets.maxPrecacheRawBytes)} raw`,
  )
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`)
  }
  if (!report.ok) {
    for (const v of report.violations) console.error(`[bundle-audit] FAIL: ${v}`)
    process.exit(1)
  }
}
