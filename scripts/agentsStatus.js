// `npm run agents:status` — run this before starting work in Sable, whichever
// agent you are (Claude, codex, antigravity). It shows the issues already
// claimed, the open PRs, and every worktree of this repo (all agents' worktrees
// share one .git, so codex's under ~/.codex/worktrees show up too), with notes
// on work nobody else can see. Rules: CLAUDE.md, "Working alongside other agents".
//
// The judgement lives in src/agents/agentStatus.js and is unit-tested; this file
// only gathers facts from git and gh, and degrades to a warning when either the
// network or GitHub is unreachable (codex's sandbox has no network by default).
//
//   npm run agents:status               fetches origin first
//   npm run agents:status -- --no-fetch
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  parseWorktrees,
  toolFor,
  claimedIssues,
  worktreeNotes,
  formatReport,
  mergedPrFor,
  parseStatus,
  stripPluginBlocks,
  openIssueSet,
  ignoredToKeep,
  pluginFolder,
  parseProcesses,
  parseCwds,
  visibleCwds,
  isInUse,
  PLUGIN_TOUCHED,
} from '../src/agents/agentStatus.js'

const run = (cmd, args, cwd) =>
  // trimEnd, not trim: porcelain status lines start with a meaningful space.
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }).trimEnd()

const tryRun = (cmd, args, cwd) => {
  try {
    return run(cmd, args, cwd)
  } catch {
    return null
  }
}

const count = (out) => (out === null || out === '' ? 0 : Number(out) || 0)

const mtime = (file) => {
  try {
    return statSync(file).mtimeMs
  } catch {
    return 0
  }
}

// The IJFW plugin hook rewrites AGENTS.md and CLAUDE.md in every checkout; a
// file whose only change is its blocks is not anyone's work. Untracked ijfw/
// folders (gitignored on main, not on older bases) are the same plugin.
function isPluginNoise(at, file) {
  if (pluginFolder(file)) return true
  if (!PLUGIN_TOUCHED.includes(file)) return false
  const committed = tryRun('git', ['show', `HEAD:${file}`], at)
  if (committed === null) return false
  try {
    return stripPluginBlocks(readFileSync(path.join(at, file), 'utf8')) === stripPluginBlocks(committed)
  } catch {
    return false
  }
}

const realpath = (file) => {
  try {
    // native: the on-disk letter case, which is what lsof reports.
    return realpathSync.native(file)
  } catch {
    return null
  }
}

// Where this user's processes are running, or null if that can't be trusted.
function processFolders() {
  const ps = () => parseProcesses(tryRun('ps', ['-axo', 'pid=,uid=,stat=']), process.getuid?.())
  const before = ps()
  const lsof = parseCwds(tryRun('lsof', ['-a', '-d', 'cwd', '-Fpn'], '/'))
  return visibleCwds({ before, lsof, after: ps() })
}

// More than Sable will ever have open; a full page reads as unknown.
const ISSUE_LIMIT = 1000

function gather(root, prs, merged, githubOk, cwds) {
  const porcelain = run('git', ['worktree', 'list', '--porcelain'], root)
  return parseWorktrees(porcelain).map((wt) => {
    const tool = toolFor(wt)
    const done = (extra) => ({ ...wt, ...extra, tool, notes: worktreeNotes({ ...wt, ...extra }, Date.now()) })
    if (wt.prunable) return done({ missing: true })

    const at = wt.path
    const status = wt.isRoot ? '' : tryRun('git', ['status', '--porcelain', '--untracked-files=normal'], at)
    if (status === null) return done({ unreadable: true })
    // A staged change is never the hook's doing, so only unstaged files can be noise.
    const entries = parseStatus(status)
    const files = entries
      .filter((entry) => entry.staged || !isPluginNoise(at, entry.path))
      .map((entry) => entry.path)
    // Modes are spelled out so a user's status.showUntrackedFiles can't hide anything.
    const scan = spawnSync(
      'git',
      ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal', '--ignored=traditional'],
      { cwd: at, encoding: 'utf8', timeout: 60_000 },
    )
    const ignored = ignoredToKeep(scan.status === 0 && !scan.error ? scan.stdout : null, scan.stderr ?? '')
    // A failed count must not read as zero: zero ahead is what "can be removed" rests on.
    const aheadOut = tryRun('git', ['rev-list', '--count', 'origin/main..HEAD'], at)
    if (aheadOut === null) return done({ unreadable: true })
    const ahead = count(aheadOut)
    const behind = wt.isRoot ? count(tryRun('git', ['rev-list', '--count', 'HEAD..origin/main'], at)) : 0
    const remoteRef = wt.branch ? `refs/remotes/origin/${wt.branch}` : null
    const pushed = remoteRef ? tryRun('git', ['rev-parse', '--verify', '--quiet', remoteRef], at) !== null : false
    const unpushed = pushed ? count(tryRun('git', ['rev-list', '--count', `${remoteRef}..HEAD`], at)) : 0
    const committedAt = count(tryRun('git', ['log', '-1', '--format=%ct'], at)) * 1000
    const lastActivity = Math.max(committedAt, ...files.slice(0, 100).map((f) => mtime(path.join(at, f))))

    const facts = {
      ...wt,
      dirty: files.length,
      ignored,
      plugin: entries.map((entry) => entry.path).filter(pluginFolder),
      inUse: isInUse(realpath(at), cwds),
      ahead,
      behind,
      pushed,
      unpushed,
      pr: prs.find((pr) => pr.headRefName === wt.branch)?.number ?? null,
      mergedPr: mergedPrFor(wt, merged),
      prsKnown: githubOk,
      lastActivity: lastActivity || null,
    }
    return { ...facts, tool, notes: worktreeNotes(facts, Date.now()) }
  })
}

function main() {
  const fetch = !process.argv.includes('--no-fetch')
  const root = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']).replace(/\/\.git$/, '')
  const warnings = []

  if (fetch && tryRun('git', ['fetch', '--quiet', 'origin'], root) === null) {
    warnings.push("couldn't fetch origin (no network?): remote branches may be out of date")
  }

  let prs = []
  let labelled = []
  let merged = []
  let githubOk = true
  try {
    prs = JSON.parse(run('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,headRefName,isDraft,body,updatedAt'], root))
    labelled = JSON.parse(run('gh', ['issue', 'list', '--state', 'open', '--label', 'in-progress', '--json', 'number,title'], root))
    merged = JSON.parse(run('gh', ['pr', 'list', '--state', 'merged', '--limit', '100', '--json', 'number,headRefName,headRefOid'], root))
  } catch {
    githubOk = false
    warnings.push(
      'GitHub unreachable: open PRs and the issues they claim are not shown. In a sandbox without network gh calls this a bad token; it is not.',
    )
  }

  // Asked apart from the rest so a failure here costs only the check. null = unknown.
  let openIssues = null
  if (githubOk) {
    try {
      const issues = JSON.parse(run('gh', ['issue', 'list', '--state', 'open', '--limit', String(ISSUE_LIMIT), '--json', 'number'], root))
      openIssues = openIssueSet(issues, ISSUE_LIMIT)
    } catch {
      // stays unknown
    }
    if (!openIssues) warnings.push("couldn't list the open issues")
  }
  if (!openIssues) {
    warnings.push('claims marked unverified come from a branch or folder name alone: the number may not be an open issue')
  }

  const worktrees = gather(root, prs, merged, githubOk, processFolders())
  const claims = claimedIssues(prs, labelled, worktrees, openIssues)
  console.log(formatReport({ now: Date.now(), home: homedir(), prs, claims, worktrees, warnings, githubOk }))
}

main()
