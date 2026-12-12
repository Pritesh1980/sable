import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  buildTasteProfile,
  loadHistory,
  loadInput,
  normalizeHandle,
  recordDismissals,
  recordSent,
} from './profile.js'
import {
  assertPublicHttpsUrl,
  buildGroundedPrompt,
  extractInstagramHandlesFromHtml,
  fetchGeminiGroundedCandidates,
  fetchRosterCandidates,
  mergeAndRankCandidates,
  parseBigLondonLineup,
  safeFetchText,
  verifySourcePage,
} from './sources.js'
import { renderHtmlDigest, renderMarkdownDigest } from './render.js'
import { sendViaResend } from './send.js'
import { runScout } from './run.js'

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }]

describe('profile loader & taste profile', () => {
  it('loads Sable v2 backup, ignores large image blobs, and preserves ideas/dismissed', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sable-scout-'))
    const file = path.join(dir, 'backup.json')
    writeFileSync(file, JSON.stringify({
      version: 2,
      exportedAt: '2026-12-10T10:00:00.000Z',
      data: {
        artists: [
          {
            id: 'a1',
            handle: 'top_ink',
            name: 'Top Ink',
            rank: 1,
            tags: ['dark-illustrative', 'fine-line'],
            styleDescriptor: 'sacred geometry, dotwork',
            studio: 'no-regrets-london',
            images: ['data:image/jpeg;base64,AAAA'],
          },
          {
            id: 'a2',
            handle: 'other_ink',
            rank: 15,
            tags: ['realism'],
            images: [],
          },
        ],
        ideas: [
          { id: 'i1', title: 'Moth forearm', status: 'idea', placement: 'forearm', tags: ['fine-line'] },
          { id: 'i2', title: 'Done chest', status: 'done', placement: 'chest', tags: ['realism'] },
        ],
        dismissedSuggestions: ['AlreadyDismissed'],
      },
    }))

    const loaded = loadInput({ backupPath: file })
    assert.equal(loaded.artists.length, 2)
    assert.equal(loaded.sourceLabel, 'Backup (backup.json)')
    assert.equal('images' in loaded.artists[0], false)

    const profile = buildTasteProfile({
      artists: loaded.artists,
      ideas: loaded.ideas,
      dismissed: loaded.dismissed,
      sentHandles: ['PreviouslySent'],
    })

    assert.equal(profile.tagWeights[0].tag, 'dark-illustrative')
    assert.equal(profile.tagWeights[0].weight, 3)
    assert.equal(profile.activeIdeas.length, 1)
    assert.equal(profile.activeIdeas[0].title, 'Moth forearm')
    assert.ok(profile.excludedHandles.has('top_ink'))
    assert.ok(profile.excludedHandles.has('alreadydismissed'))
    assert.ok(profile.excludedHandles.has('previouslysent'))
    assert.equal(profile.matchedStudios[0].id, 'no-regrets-london')
  })

  it('falls back to DEFAULT_ARTISTS when no backupPath is given', () => {
    const loaded = loadInput()
    assert.ok(loaded.artists.length >= 20)
    assert.equal(loaded.sourceLabel, 'Default Sable library')
  })

  it('persists dismissals and sent handles cleanly', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sable-scout-hist-'))
    const histPath = path.join(dir, 'nested', 'history.json')

    const { added } = recordDismissals(histPath, ['@BadPick', 'https://www.instagram.com/AnotherOne/'])
    assert.deepEqual(added, ['anotherone', 'badpick'])

    recordSent(histPath, [{ handle: 'FreshPick' }], '2026-12-11T00:00:00Z')
    const hist = loadHistory(histPath)
    assert.deepEqual(hist.dismissed, ['anotherone', 'badpick'])
    assert.equal(hist.sent.length, 1)
    assert.equal(hist.sent[0].handle, 'freshpick')
  })
})

describe('SSRF protection & URL safety', () => {
  it('blocks http, loopback, private LAN, metadata IP, DNS-to-private, and internal redirects', async () => {
    await assert.rejects(() => assertPublicHttpsUrl('http://example.com', { lookupImpl: publicLookup }), /HTTPS/i)
    await assert.rejects(() => assertPublicHttpsUrl('https://127.0.0.1/admin', { lookupImpl: publicLookup }), /non-public IP/i)
    await assert.rejects(() => assertPublicHttpsUrl('https://192.168.1.1/cgi', { lookupImpl: publicLookup }), /non-public IP/i)
    await assert.rejects(() => assertPublicHttpsUrl('https://169.254.169.254/latest/meta-data/', { lookupImpl: publicLookup }), /non-public IP/i)
    await assert.rejects(() => assertPublicHttpsUrl('https://[::1]/local', { lookupImpl: publicLookup }), /non-public IP/i)
    await assert.rejects(() => assertPublicHttpsUrl('https://localhost/test', { lookupImpl: publicLookup }), /internal host/i)
    await assert.rejects(
      () => assertPublicHttpsUrl('https://evil.example', { lookupImpl: async () => [{ address: '10.0.0.5', family: 4 }] }),
      /non-public resolved IP/i
    )

    const fetched = []
    const redirectFetch = async (url) => {
      fetched.push(url)
      return {
        status: 302,
        ok: false,
        headers: { get: (k) => (k.toLowerCase() === 'location' ? 'http://127.0.0.1:8080/secret' : '') },
      }
    }
    await assert.rejects(
      () => safeFetchText('https://public-studio.example/artists', { fetchImpl: redirectFetch, lookupImpl: publicLookup }),
      /HTTPS/i
    )
    assert.deepEqual(fetched, ['https://public-studio.example/artists'])
  })
})

describe('studio/convention rosters & subpage crawl budget', () => {
  it('extracts Instagram artist links from studio HTML without fabricating guessed styles', () => {
    const html = `
      <a href="https://www.instagram.com/noregretsuk/">Instagram</a>
      <a href="https://instagram.com/guest.artist_1/">Clara Grech</a>
      <a href="https://www.instagram.com/p/ABC123/">Post link</a>
      <p>Also find https://instagram.com/plain.mention_2 here.</p>
    `
    const found = extractInstagramHandlesFromHtml(html, {
      sourceUrl: 'https://www.noregretsuk.com/artists',
      sourceLabel: 'No Regrets roster',
      studioName: 'No Regrets London',
    })
    assert.deepEqual(found.map((c) => c.handle), ['guest.artist_1', 'plain.mention_2'])
    assert.equal(found[0].name, 'Clara Grech')
    assert.deepEqual(found[0].tags, [])
    assert.equal(found[1].name, 'plain.mention_2')
  })

  it('prioritizes discovered /artists subpages within default maxWebPages = 6 and drops guessed tags', async () => {
    const profile = buildTasteProfile({
      artists: [
        { id: 'zoia', handle: 'zoia.ink', rank: 1, tags: ['dark-illustrative', 'fine-line'], studio: 'no-regrets-worcester' },
      ],
      ideas: [
        { id: 'i1', title: 'Fine line moth', status: 'idea', tags: ['fine-line'] },
      ],
    })

    const fetchMock = async (url) => {
      if (url === 'https://www.noregretsuk.com/') {
        return {
          status: 200,
          ok: true,
          text: async () => '<nav><a href="/artists">Our Artists</a></nav>',
        }
      }
      if (url === 'https://www.noregretsuk.com/artists') {
        return {
          status: 200,
          ok: true,
          text: async () => '<a href="https://instagram.com/subpage_resident/">Subpage Resident</a>',
        }
      }
      return { status: 200, ok: true, text: async () => '' }
    }

    const { candidates, diagnostics } = await fetchRosterCandidates(profile, {
      fetchImpl: fetchMock,
      lookupImpl: publicLookup,
      allowWeb: true,
    })

    assert.ok(diagnostics.checkedUrls.some((u) => u === 'https://www.noregretsuk.com/artists'))
    const resident = candidates.find((c) => c.handle === 'subpage_resident')
    assert.ok(resident)
    assert.deepEqual(resident.tags, [])

    const picks = await mergeAndRankCandidates([resident], profile, { count: 5, verifyUrls: false })
    assert.equal(picks[0].matchedIdeaTitle, '')
    assert.deepEqual(picks[0].tags, [])
  })

  it('parses Big London line-up rows and avoids double-counting same-domain convention hits', async () => {
    const rows = parseBigLondonLineup()
    assert.ok(rows.length > 100)

    const profile = buildTasteProfile({
      artists: [
        { id: 'zoia', handle: 'zoia.ink', rank: 1, tags: ['dark-illustrative', 'fine-line'], studio: 'no-regrets-worcester' },
      ],
    })
    const { candidates } = await fetchRosterCandidates(profile, { allowWeb: false })
    assert.ok(candidates.some((c) => c.origin === 'curated'))
    assert.ok(candidates.some((c) => c.origin === 'studio-mate' || c.origin === 'convention-pick'))

    const [singleDomain] = await mergeAndRankCandidates(
      [
        {
          handle: 'davidcorden',
          name: 'David Corden',
          origin: 'convention-pick',
          sourceUrl: 'https://www.biglondontattooshow.com/tattoo-artists/artist-list',
          verifiedHandle: true,
        },
        {
          handle: 'davidcorden',
          name: 'David Corden',
          origin: 'convention-web',
          sourceUrl: 'https://www.biglondontattooshow.com/',
          verifiedHandle: true,
        },
      ],
      profile,
      { count: 5, verifyUrls: false }
    )
    assert.equal(singleDomain.sourceDomains.size, 1)
  })
})

describe('Gemini Google Search grounding & handle-on-page verification', () => {
  it('keeps GEMINI_API_KEY in header only and binds grounding per candidate rather than globally', async () => {
    const profile = buildTasteProfile({
      artists: [
        { id: 'a1', handle: 'saved_one', rank: 1, tags: ['blackwork', 'fine-line'], studio: 'no-regrets-london' },
      ],
      ideas: [
        { id: 'i1', title: 'Raven backpiece', status: 'idea', placement: 'back', tags: ['blackwork'] },
      ],
    })

    const prompt = buildGroundedPrompt(profile, { count: 4 })
    assert.match(prompt, /saved_one/)
    assert.match(prompt, /Raven backpiece/)

    let capturedUrl = ''
    let capturedOpts = null
    const fetchMock = async (url, opts) => {
      capturedUrl = url
      capturedOpts = opts
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: [
                      '@saved_one | Saved Duplicate | London | blackwork | Should be excluded | https://example.com/1',
                      'real_uk_artist | Mira Vance | Hackney, London | blackwork, fine-line | Intricate blackwork botanicals | https://studio.example.uk/mira',
                      'uncited_artist | Random Name | Bristol | blackwork | No matching chunk | https://unrelated.example.uk/page',
                    ].join('\n'),
                  },
                ],
              },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: 'https://studio.example.uk/mira', title: 'Mira Vance — Studio Roster' } },
                ],
              },
            },
          ],
        }),
      }
    }

    const res = await fetchGeminiGroundedCandidates(profile, { apiKey: 'SECRET_KEY', fetchImpl: fetchMock })
    assert.equal(res.skipped, false)
    assert.equal(capturedUrl.includes('SECRET_KEY'), false)
    assert.equal(capturedUrl.includes('key='), false)
    assert.equal(capturedOpts.headers['x-goog-api-key'], 'SECRET_KEY')
    const body = JSON.parse(capturedOpts.body)
    assert.deepEqual(body.tools, [{ google_search: {} }])
    assert.equal(res.candidates.length, 2)
    assert.equal(res.candidates[0].handle, 'real_uk_artist')
    assert.equal(res.candidates[0].grounded, true)
    assert.equal(res.candidates[1].handle, 'uncited_artist')
    assert.equal(res.candidates[1].grounded, false)
  })

  it('confirms handles only when mentioned verbatim on the fetched source page', async () => {
    const fetchMock = async (url) => {
      if (url === 'https://studio.example.uk/ok') {
        return {
          status: 200,
          ok: true,
          text: async () => '<p>Follow <a href="https://instagram.com/real_artist">Real Artist</a></p>',
        }
      }
      return {
        status: 200,
        ok: true,
        text: async () => '<p>Resident @bobby works here, not anyone else.</p>',
      }
    }

    const confirmed = await verifySourcePage('https://studio.example.uk/ok', 'real_artist', {
      fetchImpl: fetchMock,
      lookupImpl: publicLookup,
    })
    assert.equal(confirmed.ok, true)
    assert.equal(confirmed.handleConfirmed, true)

    const mismatch = await verifySourcePage('https://studio.example.uk/other', 'bob', {
      fetchImpl: fetchMock,
      lookupImpl: publicLookup,
    })
    assert.equal(mismatch.ok, true)
    assert.equal(mismatch.handleConfirmed, false)

    const profile = buildTasteProfile({
      artists: [{ id: 'a1', handle: 'known_one', rank: 1, tags: ['fine-line'] }],
    })
    const [unverifiedPick] = await mergeAndRankCandidates(
      [
        {
          handle: 'bob',
          name: 'Bob',
          tags: ['fine-line'],
          why: 'Suggested handle missing from source',
          origin: 'gemini-grounded',
          sourceUrl: 'https://studio.example.uk/other',
          grounded: true,
        },
      ],
      profile,
      { count: 5, verifyUrls: true, fetchImpl: fetchMock, lookupImpl: publicLookup }
    )
    assert.equal(unverifiedPick.verifiedHandle, false)
    assert.equal(unverifiedPick.verifiedSource, false)

    const md = renderMarkdownDigest({ picks: [unverifiedPick], profile, meta: { generatedAt: '2026-12-11T09:00:00Z' } })
    assert.match(md, /AI suggestion — verify IG handle/)
  })
})

describe('merge, XSS escaping, Resend, and runScout orchestration', () => {
  it('prefers verified roster sourceUrl over unverified Gemini URL and escapes XSS in both HTML and Markdown', async () => {
    const profile = buildTasteProfile({
      artists: [
        { id: 'a1', handle: 'known_one', rank: 1, tags: ['dark-illustrative', 'fine-line'], studio: 'no-regrets-london' },
      ],
      ideas: [
        { id: 'i1', title: 'Botanical sleeve', status: 'idea', tags: ['fine-line'] },
      ],
    })

    const fetchMock = async () => ({
      status: 200,
      ok: true,
      text: async () => '<p>Meet @shared_pick at our studio</p>',
    })
    const picks = await mergeAndRankCandidates(
      [
        {
          handle: 'shared_pick',
          name: 'Ada <img src=x onerror=alert(1)>',
          location: 'London',
          tags: ['fine-line', 'dark-illustrative'],
          why: 'Fine line <script>alert(1)</script> botanicals',
          origin: 'gemini-grounded',
          sourceUrl: 'https://gemini-wrong.example/other',
          grounded: true,
        },
        {
          handle: 'shared_pick',
          name: 'Ada',
          tags: [],
          why: 'Appears on studio page',
          origin: 'studio-web',
          sourceUrl: 'https://studio.example.uk/ada',
          verifiedHandle: true,
        },
        {
          handle: 'other_pick',
          name: 'Bob',
          tags: ['realism'],
          why: 'Color realism',
          origin: 'curated',
          sourceUrl: 'javascript:alert(2)',
        },
      ],
      profile,
      { count: 5, verifyUrls: true, fetchImpl: fetchMock, lookupImpl: publicLookup }
    )

    assert.equal(picks[0].handle, 'shared_pick')
    assert.equal(picks[0].sourceUrl, 'https://studio.example.uk/ada')
    assert.equal(picks[0].matchedIdeaTitle, 'Botanical sleeve')

    const html = renderHtmlDigest({ picks, profile, meta: { generatedAt: '2026-12-11T09:00:00Z' } })
    const md = renderMarkdownDigest({ picks, profile, meta: { generatedAt: '2026-12-11T09:00:00Z' } })
    assert.equal(html.includes('<script>'), false)
    assert.equal(html.includes('<img src=x'), false)
    assert.equal(html.includes('javascript:alert(2)'), false)
    assert.equal(md.includes('<script>'), false)
    assert.equal(md.includes('<img src=x'), false)
    assert.match(md, /&lt;script&gt;alert/)
    assert.match(md, /Botanical sleeve/)
    assert.match(md, /https:\/\/www\.instagram\.com\/shared_pick\//)
    assert.match(md, /\/gallery\?add=1/)
    assert.equal(md.includes('&handle='), false)
  })

  it('requires --app-url on --send and never writes history when Resend fails', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sable-scout-run-'))
    const outDir = path.join(dir, 'out')
    const histPath = path.join(dir, 'history.json')

    await assert.rejects(
      () => runScout(['--offline', '--send', '--to', 'a@b.com', '--out', outDir, '--history', histPath], { RESEND_API_KEY: 're_123' }),
      /--app-url or SCOUT_APP_URL/
    )

    const failingFetch = async () => ({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Resend down' }),
    })

    await assert.rejects(
      () => runScout(
        ['--offline', '--send', '--to', 'a@b.com', '--app-url', 'https://my-sable.example', '--out', outDir, '--history', histPath],
        { RESEND_API_KEY: 're_123' },
        { fetchImpl: failingFetch, lookupImpl: publicLookup }
      ),
      /Resend down/
    )

    const hist = loadHistory(histPath)
    assert.deepEqual(hist.sent, [])
  })

  it('sends formatted payload via Resend when configured', async () => {
    let sentBody = null
    const fetchMock = async (url, opts) => {
      assert.equal(url, 'https://api.resend.com/emails')
      assert.equal(opts.headers.Authorization, 'Bearer re_test')
      sentBody = JSON.parse(opts.body)
      return { ok: true, json: async () => ({ id: 'email_123' }) }
    }

    const out = await sendViaResend({
      apiKey: 're_test',
      from: 'Sable <onboarding@resend.dev>',
      to: 'collector@example.com',
      subject: 'Test Digest',
      html: '<p>Hi</p>',
      text: 'Hi',
      fetchImpl: fetchMock,
    })
    assert.equal(out.id, 'email_123')
    assert.deepEqual(sentBody.to, ['collector@example.com'])
    assert.equal(normalizeHandle('@Test.User'), 'test.user')
  })
})
