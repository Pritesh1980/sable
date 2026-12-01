// Pure half of `npm run agents:status`: what Claude, codex and antigravity run
// before starting work, to see what the others are doing. scripts/agentsStatus.js
// only gathers facts from git and gh; every judgement about them lives here so
// it can be tested. Same split as src/a11y/touchTargets.js.
//
// The rules it reports against are in CLAUDE.md, "Working alongside other
// agents": claim an issue with a draft PR at the first commit, hand off in issue
// comments.

export const STALE_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Parses `git worktree list --porcelain`. The first entry is the root checkout. */
export function parseWorktrees(porcelain) {
  const list = []
  let current = null
  for (const raw of porcelain.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (line.startsWith('worktree ')) {
      current = { path: line.slice(9), head: null, branch: null, detached: false, prunable: false, locked: false, isRoot: list.length === 0 }
      list.push(current)
    } else if (current && line.startsWith('HEAD ')) {
      current.head = line.slice(5)
    } else if (current && line.startsWith('branch ')) {
      current.branch = line.slice(7).replace(/^refs\/heads\//, '')
    } else if (current && line === 'detached') {
      current.detached = true
    } else if (current && (line === 'locked' || line.startsWith('locked '))) {
      current.locked = true
    } else if (current && (line === 'prunable' || line.startsWith('prunable '))) {
      // git's word for "the folder is gone"; trust it over a stat() that a
      // sandbox can fail for a folder that exists.
      current.prunable = true
    }
  }
  return list
}

/**
 * Parses `git status --porcelain` ("XY path" or "XY old -> new"). `staged`
 * means the index differs from HEAD, which a plugin hook never causes.
 */
export function parseStatus(porcelain) {
  return porcelain
    .split('\n')
    .filter((line) => line.length > 3)
    .map((line) => ({
      path: line.slice(3).split(' -> ').pop().replace(/^"|"$/g, ''),
      staged: line[0] !== ' ' && line[0] !== '?',
    }))
}

// What a worktree can hold that removal doesn't really destroy: a rebuild brings
// it back. Trailing slash = git calls it a folder; node_modules may be a symlink.
const REBUILDABLE = /(?:^|\/)(?:node_modules\/?|(?:dist|dist-[^/]+|test-results|playwright-report|coverage)\/|\.DS_Store)$/

/**
 * The gitignored paths in `git status --porcelain --ignored` that removing the
 * worktree would destroy for good. null (git failed) stays null: unknown.
 * So is a scan that warned, since git exits 0 after skipping a folder it can't open.
 */
export function ignoredToKeep(porcelain, stderr = '') {
  if (porcelain === null || stderr.trim()) return null
  return parseStatus(porcelain.split('\n').filter((line) => line.startsWith('!! ')).join('\n'))
    .map((entry) => entry.path)
    .filter((path) => !REBUILDABLE.test(path))
}

/** The IJFW plugin's folders: never someone's uncommitted work, but removal deletes them. */
export const pluginFolder = (path) => path === 'ijfw/' || path === '.ijfw/'

/** This user's live pids from `ps -axo pid=,uid=,stat=`; null if ps failed. */
export function parseProcesses(out, uid) {
  if (out === null) return null
  return out
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([, owner, stat]) => Number(owner) === uid && !stat?.startsWith('Z'))
    .map(([pid]) => Number(pid))
}

/** Map<pid, folder> from `lsof -a -d cwd -Fpn`; null if lsof failed. */
export function parseCwds(out) {
  if (out === null) return null
  const cwds = new Map()
  let pid = null
  for (const line of out.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'n' && pid !== null) cwds.set(pid, line.slice(1))
  }
  return cwds
}

/**
 * The folders processes run in, or null if lsof can't be believed. Its exit code
 * is not enough: in a sandbox it can exit 0 having seen only itself. So every
 * process of this user alive both before and after it ran must be in its output,
 * with a readable folder.
 */
export function visibleCwds({ before, lsof, after }) {
  if (!before || !lsof || !after) return null
  const still = new Set(after)
  const survivors = before.filter((pid) => still.has(pid))
  const seen = (pid) => {
    const cwd = lsof.get(pid)
    return cwd !== undefined && cwd.startsWith('/') && !/ \((?:readlink|stat): [^)]*\)$/.test(cwd)
  }
  return survivors.length > 0 && survivors.every(seen) ? [...lsof.values()] : null
}

/** Whether a process runs in this folder or below it; null when unknown. */
export function isInUse(path, cwds) {
  if (!path || !cwds) return null
  // lsof escapes other bytes in some locales, so they can't be matched.
  if (!/^[ -~]+$/.test(path)) return null
  return cwds.some((cwd) => cwd === path || cwd.startsWith(`${path}/`))
}

/** Files the IJFW plugin hook rewrites in every checkout. */
export const PLUGIN_TOUCHED = ['AGENTS.md', 'CLAUDE.md']

/**
 * A file's text without the IJFW plugin's YAML header and `<!-- IJFW-*-START -->`
 * … `<!-- IJFW-*-END -->` blocks, with blank lines and trailing spaces dropped,
 * so a hook-only change compares equal to the committed text. Uses indexOf, not
 * a lazy regex across the file, to keep it linear.
 */
export function stripPluginBlocks(text) {
  let s = text.replace(/\r\n/g, '\n')
  if (s.startsWith('---\nijfw_')) {
    const end = s.indexOf('\n---\n', 4)
    if (end !== -1) s = s.slice(end + 5)
  }
  let start = s.indexOf('<!-- IJFW-')
  while (start !== -1) {
    const endMarker = s.indexOf('-END -->', start)
    if (endMarker === -1) break
    s = s.slice(0, start) + s.slice(endMarker + 8)
    start = s.indexOf('<!-- IJFW-', start)
  }
  return s.split('\n').map((line) => line.trimEnd()).filter(Boolean).join('\n')
}

const BRANCH_PREFIXES = [
  ['codex/', 'codex'],
  ['claude/', 'claude'],
  ['worktree-', 'claude'], // Claude Code's EnterWorktree default
  ['agy/', 'antigravity'],
  ['antigravity/', 'antigravity'],
]

/** Which agent a worktree belongs to: branch prefix first, then where it lives. */
export function toolFor({ branch, path }) {
  for (const [prefix, tool] of BRANCH_PREFIXES) {
    if (branch?.startsWith(prefix)) return tool
  }
  // The Codex app creates detached worktrees under ~/.codex/worktrees.
  if (path.includes('/.codex/')) return 'codex'
  if (path.includes('/.claude/worktrees/')) return 'claude'
  return null
}

// GitHub's closing keywords. Whitespace is collapsed before matching, so a
// single literal space is enough and nothing can backtrack.
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):? #(\d+)/gi
const TITLE_REF = /\(#(\d+)\)/g
const BRANCH_NUMBER = /[-/](\d+)$/

// HTML comments (a template's examples) and fenced code (a quoted snippet) say
// nothing about what this PR closes. indexOf, not a lazy regex, to stay linear.
function proseOnly(body) {
  let s = body
  let start = s.indexOf('<!--')
  while (start !== -1) {
    const end = s.indexOf('-->', start + 4)
    s = end === -1 ? s.slice(0, start) : s.slice(0, start) + s.slice(end + 3)
    start = s.indexOf('<!--', start)
  }
  return s.split('```').filter((_, i) => i % 2 === 0).join(' ')
}
const FOLDER_NUMBER = /-(\d+)$/

/** The numbers a worktree's names suggest: its branch's trailing -N, then its folder's. */
function worktreeNumbers({ branch, path }) {
  const fromBranch = BRANCH_NUMBER.exec(branch ?? '')
  const numbers = fromBranch ? [Number(fromBranch[1])] : []
  // The Codex app nests the checkout: ~/.codex/worktrees/<name>/tattoo-app.
  const segments = path.split('/').filter(Boolean).slice(-2).reverse()
  for (const segment of segments) {
    const m = FOLDER_NUMBER.exec(segment)
    if (m) {
      numbers.push(Number(m[1]))
      break
    }
  }
  return numbers
}

/**
 * Open issue numbers from `gh issue list --limit <limit>`. null means unknown,
 * which is not "none open": a full page may have been cut off.
 */
export function openIssueSet(issues, limit) {
  if (!Array.isArray(issues) || issues.length >= limit) return null
  return new Set(issues.map((issue) => issue.number))
}

/**
 * Issues someone is already working on: named by an open PR (closing keyword in
 * the body, "(#N)" in the title, or a branch ending in -N), labelled
 * in-progress, or the subject of a local worktree that holds unmerged work
 * (codex's sandbox can't push, so that is sometimes the only claim there is).
 * A bare "#N" mention in a body is not a claim.
 * A number inferred from a name may be anything (conventions-2027), so it counts
 * only if that issue is open. `openIssues` null = unknown (GitHub unreachable):
 * inferred claims are then kept, marked unverified. Explicit claims are never filtered.
 * Returns Map<issueNumber, string[]> of where each claim came from.
 */
export function claimedIssues(prs, labelledIssues, worktrees = [], openIssues = null) {
  const claims = new Map()
  const add = (issue, source) => {
    const sources = claims.get(issue) ?? []
    if (!sources.includes(source)) sources.push(source)
    claims.set(issue, sources)
  }
  const infer = (numbers, source, unverified) => {
    // Unchecked, either number could be the real one, so neither may hide the other.
    const issues = openIssues ? numbers.filter((n) => openIssues.has(n)).slice(0, 1) : numbers
    for (const issue of issues) {
      if (!claims.get(issue)?.includes(source)) add(issue, openIssues ? source : unverified)
    }
  }
  for (const pr of prs) {
    const source = `${pr.isDraft ? 'draft PR' : 'PR'} #${pr.number}`
    const body = proseOnly(pr.body ?? '').split(/\s+/).join(' ')
    for (const m of body.matchAll(CLOSING)) add(Number(m[1]), source)
    for (const m of (pr.title ?? '').matchAll(TITLE_REF)) add(Number(m[1]), source)
    const fromBranch = BRANCH_NUMBER.exec(pr.headRefName ?? '')
    if (fromBranch) infer([Number(fromBranch[1])], source, `${source} (unverified)`)
  }
  for (const issue of labelledIssues) add(issue.number, 'label in-progress')
  for (const wt of worktrees) {
    if (wt.isRoot || wt.mergedPr || !(wt.ahead > 0 || wt.dirty > 0)) continue
    const tool = wt.tool ?? 'unknown'
    infer(worktreeNumbers(wt), `local worktree (${tool})`, `local worktree (${tool}, unverified)`)
  }
  return claims
}

/**
 * The merged PR a worktree is done with, if any. Sable squash-merges, so a
 * merged branch's commits never reach main and only the PR says it's done; but a
 * reused branch with new commits isn't done, so the worktree must still sit on
 * the PR's head commit. `merged`: [{ number, headRefName, headRefOid }].
 */
export function mergedPrFor({ branch, head }, merged) {
  if (!branch) return null
  return merged.find((pr) => pr.headRefName === branch && pr.headRefOid === head)?.number ?? null
}

const MAX_LISTED = 4
const listed = (paths) => {
  const more = paths.length - MAX_LISTED
  return paths.slice(0, MAX_LISTED).join(', ') + (more > 0 ? ` and ${more} more` : '')
}

/**
 * What a finished worktree's note says: removable only if every check ran and
 * found nothing, since removal destroys what git doesn't track. A fact that is
 * null or missing is unknown, never clear.
 */
function removalNote(head, { locked, inUse, ignored, plugin }) {
  const blockers = []
  if (locked === true) blockers.push('locked')
  else if (locked !== false) blockers.push("couldn't check for a lock")
  if (inUse === true) blockers.push('a process is running in it')
  else if (inUse !== false) blockers.push("couldn't check for running processes")
  if (!ignored) blockers.push("couldn't check every file")
  else if (ignored.length) blockers.push(`holds gitignored ${listed(ignored)}`)
  if (!plugin) blockers.push("couldn't check for plugin folders")
  else if (plugin.length) blockers.push(`holds untracked ${listed(plugin)}`)
  return blockers.length ? `${head}, but ${blockers.join('; ')}` : `${head}: can be removed (by whoever owns it)`
}

/**
 * Plain-language notes on one worktree; an empty list means nothing to flag.
 * Fields: isRoot, branch, detached, missing, unreadable, prsKnown, ahead (commits not on origin/main),
 * behind (root only), dirty (uncommitted files), pushed (origin has the branch),
 * unpushed (commits not on origin/<branch>), pr (open PR number), mergedPr,
 * lastActivity (ms), and what removal would destroy: locked, ignored (paths, null
 * if unknown), plugin (untracked plugin folders), inUse (null if unknown).
 */
export function worktreeNotes(wt, now) {
  if (wt.missing) return ['folder missing: git worktree prune clears it']
  if (wt.unreadable) return ["couldn't read it from here (sandbox?): ask its owner"]

  if (wt.isRoot) {
    // The root's own files are left alone: a plugin hook keeps AGENTS.md and
    // CLAUDE.md modified there, which is noise, not someone's work.
    const notes = []
    if (wt.branch !== 'main') notes.push('root checkout is not on main: other agents read it, tell the owner')
    if (wt.behind > 0) notes.push(`${plural(wt.behind, 'commit')} behind origin/main`)
    return notes
  }

  if (wt.mergedPr && !wt.pr) {
    return [
      wt.dirty > 0
        ? `PR #${wt.mergedPr} merged, but ${plural(wt.dirty, 'uncommitted file')}`
        : removalNote(`PR #${wt.mergedPr} merged`, wt),
    ]
  }

  const notes = []
  if (wt.detached && wt.dirty > 0) {
    notes.push(`no branch: ${plural(wt.dirty, 'uncommitted file')}`)
  } else if (wt.detached && wt.ahead > 0) {
    notes.push(`no branch: ${plural(wt.ahead, 'commit')} not on main`)
  }

  if (wt.ahead > 0 && !wt.detached) {
    if (!wt.pushed) {
      notes.push('not pushed: other agents cannot see it')
    } else {
      if (wt.unpushed > 0) notes.push(`${plural(wt.unpushed, 'commit')} not pushed`)
      // prsKnown false: GitHub couldn't be asked, so "no PR" is unknown.
      if (!wt.pr && wt.prsKnown !== false) notes.push('pushed but no PR: open a draft PR to claim it')
    }
  }

  if (wt.ahead === 0) {
    if (wt.dirty === 0) {
      notes.push(removalNote(wt.ignored ? 'everything merged, nothing uncommitted' : 'everything merged', wt))
    } else if (!wt.detached) {
      notes.push(`${plural(wt.dirty, 'uncommitted file')}, nothing committed: other agents cannot see it`)
    }
  }

  if (wt.lastActivity) {
    const days = Math.floor((now - wt.lastActivity) / DAY_MS)
    if (days >= STALE_DAYS) notes.push(`idle ${days}d`)
  }
  return notes
}

const ago = (iso, now) => {
  const ms = now - Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const hours = Math.floor(ms / (60 * 60 * 1000))
  if (hours < 1) return `${Math.max(0, Math.floor(ms / 60000))}m ago`
  if (hours < 48) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

const shorten = (path, home) => (home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)

const columns = (rows) => {
  const widths = []
  for (const row of rows) row.forEach((cell, i) => { widths[i] = Math.max(widths[i] ?? 0, cell.length) })
  return rows.map((row) => `  ${row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i]))).join('  ')}`)
}

/** The whole report as text. `worktrees` entries already carry `tool` and `notes`. */
export function formatReport({ now, home, prs, claims, worktrees, warnings, githubOk = true }) {
  const out = [`Agent status  ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC`, '']

  for (const w of warnings) out.push(`! ${w}`)
  if (warnings.length) out.push('')

  out.push(githubOk ? 'Claimed issues' : 'Claimed issues (local worktrees only: GitHub unreachable)')
  if (claims.size === 0) out.push('  none')
  else {
    const sorted = [...claims.entries()].sort(([a], [b]) => a - b)
    out.push(...columns(sorted.map(([issue, sources]) => [`#${issue}`, sources.join(', ')])))
  }
  out.push('')

  out.push('Open PRs')
  if (!githubOk) out.push('  unknown: GitHub unreachable')
  else if (prs.length === 0) out.push('  none')
  else {
    out.push(...columns(prs.map((pr) => [
      `#${pr.number}`,
      pr.isDraft ? 'draft' : 'ready',
      pr.headRefName,
      `${pr.title}${pr.updatedAt ? `  (${ago(pr.updatedAt, now)})` : ''}`,
    ])))
  }
  out.push('')

  out.push('Worktrees')
  if (worktrees.length === 0) out.push('  none')
  for (const wt of worktrees) {
    const who = wt.isRoot ? 'root' : (wt.tool ?? '?')
    out.push(...columns([[who.padEnd(11), (wt.branch ?? '(no branch)').padEnd(30), shorten(wt.path, home)]]))
    for (const note of wt.notes ?? []) out.push(`               - ${note}`)
  }
  out.push('', 'Skip claimed issues. Claim yours with a draft PR. Rules: CLAUDE.md, "Working alongside other agents".')
  return out.join('\n')
}
