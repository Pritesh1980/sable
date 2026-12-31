import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const testDirectory = dirname(fileURLToPath(import.meta.url))
const readRepoFile = path =>
  readFileSync(resolve(testDirectory, '../..', path), 'utf8')

describe('GitHub repository configuration', () => {
  it('collects Sable-specific bug context', () => {
    const form = readRepoFile('.github/ISSUE_TEMPLATE/bug-report.yml')

    expect(form).toContain('name: Bug report')
    expect(form).toContain('id: affected-area')
    expect(form).toContain('id: device')
    expect(form).toContain('id: browser')
    expect(form).toContain('id: backend')
    expect(form).toContain('id: demo-mode')
    expect(form).toContain('id: reproduction')
    expect(form).toContain('id: expected')
    expect(form).toContain('id: actual')
  })

  it('collects outcome and architecture context for feature requests', () => {
    const form = readRepoFile('.github/ISSUE_TEMPLATE/feature-request.yml')

    expect(form).toContain('name: Feature request')
    expect(form).toContain('id: problem')
    expect(form).toContain('id: outcome')
    expect(form).toContain('id: workflow')
    expect(form).toContain('id: alternatives')
    expect(form).toContain('id: architecture-impact')
  })

  it('uses structured issue intake', () => {
    const config = readRepoFile('.github/ISSUE_TEMPLATE/config.yml')

    expect(config).toContain('blank_issues_enabled: false')
  })

  it('provides the Sable pull-request checks', () => {
    const template = readRepoFile('.github/pull_request_template.md')

    expect(template).toContain('## Summary')
    expect(template).toContain('## Verification')
    expect(template).toContain('## Change impact')
    expect(template).toContain('npm test')
    expect(template).toContain('npm run build')
    expect(template).toContain('local-first')
    expect(template).toContain('guide screenshots')
    expect(template).toContain('No secrets or device-local values')
  })

  it('runs CI manually and cancels obsolete branch runs', () => {
    const workflow = readRepoFile('.github/workflows/ci.yml')

    expect(workflow).toMatch(/\n {2}workflow_dispatch:\s*\n/)
    expect(workflow).toContain('permissions:')
    expect(workflow).toContain('contents: read')
    expect(workflow).toContain('concurrency:')
    expect(workflow).toContain('group: ${{ github.workflow }}-${{ github.ref }}')
    expect(workflow).toContain('cancel-in-progress: true')
    expect(workflow).toContain('timeout-minutes: 20')
    expect(workflow).toContain('name: Run tests')
    expect(workflow).toContain('name: Build production app')
    expect(workflow).toContain('run: npm run audit:bundle')
    expect(JSON.parse(readRepoFile('package.json')).scripts['audit:bundle']).toBe('node scripts/bundleAudit.js')
  })
  it('blocks PRs that add vulnerable dependencies', () => {
    const workflow = readRepoFile('.github/workflows/dependency-review.yml')

    expect(workflow).toMatch(/\n {2}pull_request:/)
    expect(workflow).toContain('actions/dependency-review-action@')
    expect(workflow).toContain('fail-on-severity: high')
  })

  it('smoke-tests the live demo after each deploy and weekly', () => {
    const workflow = readRepoFile('.github/workflows/live-smoke.yml')
    const config = readRepoFile('playwright.live.config.js')

    expect(workflow).toContain('workflow_run:')
    expect(workflow).toContain('Deploy demo to GitHub Pages')
    // Only a successful deploy is worth testing; a failed one left the old site up.
    expect(workflow).toContain("github.event.workflow_run.conclusion == 'success'")
    expect(workflow).toMatch(/\n {2}schedule:/)
    expect(workflow).toContain('playwright.live.config.js')
    // Against the real site: no local build or server.
    expect(config).not.toContain('webServer')
    expect(config).toContain('https://pritesh1980.github.io/sable/')
    // The live spec must not be picked up by the offline suite, and vice versa.
    expect(config).toContain("testMatch: '**/*.live.js'")
    expect(readRepoFile('playwright.config.js')).toContain("testMatch: '**/*.e2e.js'")
  })

  it('keeps the free-tier Supabase project awake with a read-only anon query', () => {
    const workflow = readRepoFile('.github/workflows/supabase-keepalive.yml')

    expect(workflow).toMatch(/\n {2}schedule:\s*\n\s*- cron: /)
    expect(workflow).toMatch(/\n {2}workflow_dispatch:/)
    // Only the two named secrets, never the service-role key.
    const secrets = [...workflow.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1])
    expect(new Set(secrets)).toEqual(new Set(['SUPABASE_URL', 'SUPABASE_ANON_KEY']))
    expect(workflow.toLowerCase()).not.toMatch(/service[_-]?role/)
    // A query that reaches Postgres, and a failed job on any non-2xx response.
    expect(workflow).toContain('/rest/v1/')
    expect(workflow).toMatch(/curl --fail/)
    // Read-only: no write verbs or request bodies.
    expect(workflow).not.toMatch(/-X\s*(POST|PATCH|PUT|DELETE)|--request|--data|\s-d\s/)
    // Needs no repository access at all.
    expect(workflow).toMatch(/^permissions: \{\}$/m)
    expect(workflow).not.toContain('actions/checkout')
  })

  it('pings Supabase several times a day, not every few days (#288)', () => {
    // Supabase wants "a few user requests to the database each day"; one ping
    // every 3 days still drew a pause warning.
    const workflow = readRepoFile('.github/workflows/supabase-keepalive.yml')
    const [, hour, dayOfMonth, month, dayOfWeek] = workflow
      .match(/- cron: '([^']+)'/)[1]
      .split(' ')

    expect([dayOfMonth, month, dayOfWeek]).toEqual(['*', '*', '*'])
    const step = /^\*\/(\d+)$/.exec(hour)
    let runsPerDay = hour.split(',').length
    if (hour === '*') runsPerDay = 24
    else if (step) runsPerDay = Math.ceil(24 / Number(step[1]))
    expect(runsPerDay).toBeGreaterThanOrEqual(3)
  })

  it('groups generated release notes by the labels PR titles map to', () => {
    const release = readRepoFile('.github/release.yml')
    const labeler = readRepoFile('.github/workflows/pr-labels.yml')

    for (const label of ['feature', 'fix', 'docs', 'dependencies']) {
      expect(release).toContain(`- ${label}`)
      expect(labeler).toContain(`'${label}'`)
    }
    expect(release).toContain("- '*'")
    // Reads only the title; never checks out PR code under the write token.
    expect(labeler).toContain('pull_request_target:')
    expect(labeler).not.toContain('actions/checkout')
  })
  it('measures test coverage in CI as lcov, for SonarQube Cloud', () => {
    const pkg = JSON.parse(readRepoFile('package.json'))
    const viteConfig = readRepoFile('vite.config.js')
    const workflow = readRepoFile('.github/workflows/ci.yml')

    expect(pkg.scripts['test:coverage']).toBe('vitest run --coverage')
    // The coverage plugin must match vitest exactly, or it refuses to load.
    expect(pkg.devDependencies['@vitest/coverage-v8']).toBe(pkg.devDependencies.vitest)
    expect(viteConfig).toContain("provider: 'v8'")
    expect(viteConfig).toContain("'lcov'")
    expect(workflow).toContain('run: npm run test:coverage')
    expect(readRepoFile('.gitignore')).toMatch(/^\/?coverage\/?$/m)
  })

  it('runs the SonarQube Cloud scan only once a token is configured', () => {
    const workflow = readRepoFile('.github/workflows/ci.yml')
    const sonar = readRepoFile('sonar-project.properties')

    expect(workflow).toContain('SonarSource/sonarqube-scan-action@')
    expect(workflow).toContain('SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}')
    // Skipped (not failed) on forks, Dependabot and before setup: no secret.
    expect(workflow).toContain("if: env.SONAR_TOKEN != ''")
    // Sonar's new-code and blame data need full history, not a shallow clone.
    const testAndBuildJob = workflow.slice(
      workflow.indexOf('  test-and-build:'),
      workflow.indexOf('  sonar:')
    )
    const sonarJob = workflow.slice(
      workflow.indexOf('  sonar:'),
      workflow.indexOf('  # Browser tests')
    )
    expect(testAndBuildJob).toContain('name: coverage-lcov')
    expect(testAndBuildJob).toContain('path: coverage/lcov.info')
    expect(testAndBuildJob).toContain('retention-days: 7')
    expect(sonarJob).toContain('needs: test-and-build')
    expect(sonarJob).toContain('name: coverage-lcov')
    expect(sonarJob).toContain('path: coverage')
    expect(sonarJob).toContain('path: ~/.sonar/cache')
    expect(sonarJob).toMatch(/SonarSource\/sonarqube-scan-action@[0-9a-f]{40}/)
    expect(sonarJob).toContain('fetch-depth: 0')
    expect(sonar).toContain('sonar.organization=pritesh1980')
    expect(sonar).toContain('sonar.projectKey=Pritesh1980_sable')
    expect(sonar).toContain('sonar.javascript.lcov.reportPaths=coverage/lcov.info')
    // The shipped line-up seed is data held as text, not code to grade.
    expect(sonar).toContain('src/data/lineups/**')
    // Help's prose arrays look duplicated to CPD; issues are still analysed there.
    expect(sonar).toMatch(/^sonar\.cpd\.exclusions=src\/data\/helpTopics\.js$/m)
  })

  it('shards browser tests, caches Playwright Chromium, and splits pure-Node Vitest tests', () => {
    const ci = readRepoFile('.github/workflows/ci.yml')
    const smoke = readRepoFile('.github/workflows/live-smoke.yml')
    const viteConfig = readRepoFile('vite.config.js')

    expect(ci).toContain('shard: [1, 2]')
    expect(ci).toContain('--shard=${{ matrix.shard }}/${{ strategy.job-total }}')
    expect(ci).toContain('playwright-report-shard-${{ matrix.shard }}')
    expect(ci).toContain('touch-targets:')
    expect(ci).toContain('npm run audit:targets -- http://localhost:4179 --check')
    expect(JSON.parse(readRepoFile('package.json')).scripts['capture:guide']).toBe('node scripts/captureGuide.mjs')
    for (const wf of [ci, smoke]) {
      expect(wf).toContain('path: ~/.cache/ms-playwright')
      expect(wf).toContain('actions/cache@')
      expect(wf).toContain('key: playwright-${{ runner.os }}-${{ steps.playwright.outputs.version }}')
    }
    expect(viteConfig).toContain("environment: 'node'")
    expect(viteConfig).toContain("setupFiles: ['./src/test/setupNode.js']")
    expect(viteConfig).toContain("include: ['src/**/*.{test,spec}.js']")
    expect(viteConfig).toContain("environment: 'jsdom'")
    expect(viteConfig).toContain("setupFiles: ['./src/test/setup.js']")
    expect(viteConfig).toContain("include: ['src/**/*.{test,spec}.jsx']")
  })
  it('gates GitHub Pages deploys on CI passing on main and follows least privilege', () => {
    const workflow = readRepoFile('.github/workflows/deploy-pages.yml')
    const topPermissions = workflow.slice(workflow.indexOf('permissions:'), workflow.indexOf('concurrency:'))
    const buildJob = workflow.slice(workflow.indexOf('  build:'), workflow.indexOf('  deploy:'))
    const deployJob = workflow.slice(workflow.indexOf('  deploy:'))

    expect(workflow).toContain('workflow_run:')
    expect(workflow).toContain('workflows: [CI]')
    expect(workflow).toContain('branches: [main]')
    expect(workflow).not.toMatch(/\n {2}push:\s*\n/)
    expect(topPermissions).toContain('contents: read')
    expect(topPermissions).not.toContain('pages: write')
    expect(topPermissions).not.toContain('id-token: write')
    expect(workflow.startsWith('name: Deploy demo to GitHub Pages\n')).toBe(true)
    expect(readRepoFile('.github/workflows/ci.yml').startsWith('name: CI\n')).toBe(true)
    expect(buildJob).toContain("github.event.workflow_run.conclusion == 'success'")
    expect(buildJob).toContain("github.event.workflow_run.event == 'push'")
    expect(buildJob).toContain("github.event.workflow_run.head_branch == 'main'")
    expect(buildJob).toContain('github.event.workflow_run.head_repository.full_name == github.repository')
    expect(buildJob).toContain('github.sha == github.event.workflow_run.head_sha')
    expect(deployJob).toContain('pages: write')
    expect(deployJob).toContain('id-token: write')
  })

  it('pins every GitHub Action across workflows to a full commit SHA', () => {
    const workflows = readdirSync(resolve(testDirectory, '../../.github/workflows'))
      .filter((f) => /\.ya?ml$/.test(f))
    expect(workflows.length).toBeGreaterThan(0)
    for (const wf of workflows) {
      const content = readRepoFile(`.github/workflows/${wf}`)
      const usesLines = [...content.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1])
      for (const ref of usesLines) {
        expect(ref, `${wf}: ${ref}`).toMatch(/@[0-9a-f]{40}$/)
      }
    }
  })

  it('covers /, /server, and github-actions in Dependabot', () => {
    const dependabot = readRepoFile('.github/dependabot.yml')
    expect(dependabot).toMatch(/package-ecosystem:\s*npm\n\s+directory:\s*\/\n/)
    expect(dependabot).toMatch(/package-ecosystem:\s*npm\n\s+directory:\s*\/server\n/)
    expect(dependabot).toMatch(/package-ecosystem:\s*github-actions\n\s+directory:\s*\/\n/)
  })

  it('takes the Node version from .nvmrc everywhere', () => {
    const want = readRepoFile('.nvmrc').trim()
    expect(want).toMatch(/^\d+$/)
    for (const wf of ['ci.yml', 'deploy-pages.yml', 'live-smoke.yml']) {
      const workflow = readRepoFile(`.github/workflows/${wf}`)
      expect(workflow, wf).toContain('node-version-file: .nvmrc')
      expect(workflow, wf).not.toMatch(/node-version:\s*\d/)
    }
  })

  it('prepares Claude Code web sessions with a SessionStart hook', () => {
    const settings = JSON.parse(readRepoFile('.claude/settings.json'))
    const commands = (settings.hooks.SessionStart || []).flatMap((h) => h.hooks.map((x) => x.command))
    expect(commands).toContain('$CLAUDE_PROJECT_DIR/.claude/hooks/session-start.sh')
    // The existing Stop hook stays.
    expect(JSON.stringify(settings.hooks.Stop)).toContain('docs-drift-check.sh')

    const hook = readRepoFile('.claude/hooks/session-start.sh')
    // Web sessions only; a laptop manages its own Node and node_modules.
    expect(hook).toContain('CLAUDE_CODE_REMOTE')
    expect(hook).toContain('.nvmrc')
    // npm ci never rewrites package-lock.json; npm install can, and an agent
    // could then commit the churn.
    const code = hook.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n')
    expect(code).toContain('npm ci')
    expect(code).not.toMatch(/npm install/)
    // onnxruntime-node's postinstall fetches optional GPU binaries from nuget.org,
    // which the web proxy drops; skipping it is what lets the install finish.
    expect(code).toMatch(/ONNXRUNTIME_NODE_INSTALL=skip npm ci/)
  })
})
