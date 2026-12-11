# Backlog

[Open backlog issues on GitHub](https://github.com/Pritesh1980/sable/issues?q=is%3Aissue%20is%3Aopen%20label%3Abacklog)
are the source of truth for Sable's public backlog.

```bash
gh issue list --repo Pritesh1980/sable --state open --label backlog
```

Run `npm run agents:status` to see claimed issues, open PRs and worktrees before
proposing or starting work. Skip claimed issues. Backlog issues may also carry
`in-progress` for an active claim, `deployment` for work blocked on hosting, or
`question` for a proposal awaiting owner review.

Track public work in GitHub issues; keep this file as a pointer only.
