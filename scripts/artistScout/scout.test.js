import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
  buildGroundedPrompt,
  extractInstagramHandlesFromHtml,
  fetchGeminiGroundedCandidates,
  fetchRosterCandidates,
  mergeAndRankCandidates,
  parseBigLondonLineup,
} from './sources.js'
import { renderHtmlDigest, renderMarkdownDigest } from './render.js'
import { sendViaResend } from './send.js'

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

describe('studio/convention rosters & HTML extraction', () => {
  it('extracts Instagram artist links from studio HTML and drops brand handles', () => {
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
    assert.equal(found[1].name, 'plain.mention_2')
  })

  it('parses Big London line-up rows and matches studio-mates without web access', async () => {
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
  })
})

describe('Gemini Google Search grounding', () => {
  it('sends GEMINI_API_KEY in header only (never URL), enables google_search, and parses grounded hits', async () => {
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
    assert.equal(res.candidates.length, 1)
    assert.equal(res.candidates[0].handle, 'real_uk_artist')
    assert.equal(res.candidates[0].grounded, true)
  })
})

describe('merge, verification, render, and Resend', () => {
  it('dedupes, verifies non-IG URLs, boosts dual-source + idea matches, and keeps output XSS-safe', async () => {
    const profile = buildTasteProfile({
      artists: [
        { id: 'a1', handle: 'known_one', rank: 1, tags: ['dark-illustrative', 'fine-line'], studio: 'no-regrets-london' },
      ],
      ideas: [
        { id: 'i1', title: 'Botanical sleeve', status: 'idea', tags: ['fine-line'] },
      ],
    })

    const fetchMock = async () => ({ status: 200, ok: true })
    const picks = await mergeAndRankCandidates(
      [
        {
          handle: 'shared_pick',
          name: 'Ada <script>alert(1)</script>',
          location: 'London',
          tags: ['fine-line', 'dark-illustrative'],
          why: 'Fine line botanicals',
          origin: 'gemini-grounded',
          sourceUrl: 'https://studio.example.uk/ada',
          grounded: true,
        },
        {
          handle: 'shared_pick',
          name: 'Ada',
          tags: ['fine-line'],
          why: 'Appears on studio page',
          origin: 'studio-web',
          sourceUrl: 'https://studio.example.uk/ada',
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
      { count: 5, verifyUrls: true, fetchImpl: fetchMock }
    )

    assert.equal(picks[0].handle, 'shared_pick')
    assert.equal(picks[0].verifiedSource, true)
    assert.equal(picks[0].matchedIdeaTitle, 'Botanical sleeve')

    const html = renderHtmlDigest({ picks, profile, meta: { generatedAt: '2026-12-11T09:00:00Z' } })
    const md = renderMarkdownDigest({ picks, profile, meta: { generatedAt: '2026-12-11T09:00:00Z' } })
    assert.equal(html.includes('<script>'), false)
    assert.equal(html.includes('javascript:alert(2)'), false)
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.match(md, /Botanical sleeve/)
    assert.match(md, /https:\/\/www\.instagram\.com\/shared_pick\//)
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
    const rawHistory = readFileSync(new URL('./profile.js', import.meta.url), 'utf8')
    assert.ok(rawHistory.length > 0)
  })
})
