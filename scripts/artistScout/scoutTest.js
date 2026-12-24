import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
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
import { normalizeAppUrl, renderHtmlDigest, renderMarkdownDigest, sableAddUrl } from './render.js'
import { sendViaResend } from './send.js'
import { parseArgs, runScout } from './run.js'
import { loadThumbnails } from './thumbnails.js'
import { findLatestBackup, loadScoutEnv } from './config.js'

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }]

// Real 4×2 images of a synthetic solid rectangle; tests need no image dependencies.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWNoCHCAIwZkDgBwmgiBTu9ZGAAAAABJRU5ErkJggg==', 'base64')
const jpeg = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAACAAQBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AHv/Z', 'base64')
const progressiveJpeg = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wgALCAACAAQBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABf/aAAgBAQAAAAEf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oACAEBAAAAEH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==', 'base64')
const thumbRow = {
  file: 'private-crop.png',
  credit: 'Fictional Ink',
  sourceUrl: 'https://example.com/portfolio',
  permission: 'private approval note',
}
const thumbPicks = [{ handle: 'fictional.ink' }]

function scoutTemp(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sable-scout-thumb-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function thumbFixture(t) {
  const dir = scoutTemp(t)
  const assets = path.join(dir, 'thumbs')
  mkdirSync(assets)
  const manifest = path.join(assets, 'private-manifest.json')
  const put = (rows) => writeFileSync(manifest, JSON.stringify(rows))
  writeFileSync(path.join(assets, thumbRow.file), png)
  return { dir, assets, manifest, put }
}

describe('Scout thumbnail manifest', () => {
  it('loads PNG, baseline JPEG and progressive JPEG only for selected canonical handles', (t) => {
    const { assets, manifest, put } = thumbFixture(t)
    for (const [file, bytes, mimeType, extension] of [
      ['private-crop.png', png, 'image/png', 'png'],
      ['baseline.JPG', jpeg, 'image/jpeg', 'jpg'],
      ['progressive.jpeg', progressiveJpeg, 'image/jpeg', 'jpg'],
    ]) {
      writeFileSync(path.join(assets, file), bytes)
      put({ '@Fictional.Ink': { ...thumbRow, file }, 'not.selected': null })
      const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
      assert.equal(byHandle.size, 1)
      assert.deepEqual(byHandle.get('fictional.ink'), {
        cid: 'sable-scout-thumb-1', filename: `sable-scout-thumb-1.${extension}`,
        mimeType, content: bytes.toString('base64'), width: 4, height: 2,
        credit: 'Fictional Ink', sourceUrl: 'https://example.com/portfolio',
      })
      assert.deepEqual(warnings, [])
    }
  })

  it('is quiet for absent opt-in or rows and warns once for an unusable manifest', (t) => {
    const { dir, manifest, put } = thumbFixture(t)
    assert.deepEqual(loadThumbnails('', thumbPicks), { byHandle: new Map(), warnings: [] })
    put({ 'not.selected': null })
    assert.deepEqual(loadThumbnails(manifest, thumbPicks), { byHandle: new Map(), warnings: [] })
    for (const data of [undefined, '{', 'null', '[]']) {
      const file = data === undefined ? path.join(dir, 'missing-private.json') : manifest
      if (data !== undefined) writeFileSync(file, data)
      const { byHandle, warnings } = loadThumbnails(file, thumbPicks)
      assert.equal(byHandle.size, 0)
      assert.equal(warnings.length, 1)
      assert.match(warnings[0], /manifest/i)
      assert.ok(!warnings[0].includes(file))
    }
  })

  it('skips unsafe paths and invalid image containers without exposing local paths', (t) => {
    const { dir, assets, manifest, put } = thumbFixture(t)
    const sibling = path.join(dir, 'thumbs-other')
    mkdirSync(sibling)
    writeFileSync(path.join(sibling, 'outside.png'), png)
    mkdirSync(path.join(assets, 'folder.png'))
    symlinkSync(path.join(sibling, 'outside.png'), path.join(assets, 'escape.png'))

    const zeroWidth = Buffer.from(png)
    zeroWidth.writeUInt32BE(0, 16)
    const tall = Buffer.from(png)
    tall.writeUInt32BE(321, 20)
    const wideJpeg = Buffer.from(progressiveJpeg)
    const sof = wideJpeg.indexOf(Buffer.from([0xff, 0xc2]))
    wideJpeg.writeUInt16BE(321, sof + 7)
    const decoy = Buffer.from([0xff, 0xe1, 0, 15, 0xff, 0xc0, 0, 11, 8, 0, 2, 0, 4, 1, 1, 0x11, 0])
    const oversizeProgressive = Buffer.concat([wideJpeg.subarray(0, 2), decoy, wideJpeg.subarray(2)])
    for (const [file, reason, bytes] of [
      [path.join(sibling, 'outside.png'), /relative|outside/i],
      ['../thumbs-other/outside.png', /outside/i],
      ['escape.png', /outside/i],
      ['folder.png', /regular file/i],
      ['missing.png', /read|missing/i],
      ['corrupt.png', /PNG/i, Buffer.from('not an image')],
      ['mismatch.jpg', /JPEG/i, png],
      ['truncated.png', /PNG/i, png.subarray(0, 33)],
      ['truncated.jpg', /JPEG/i, jpeg.subarray(0, -2)],
      ['zero.png', /dimension/i, zeroWidth],
      ['tall.png', /dimension/i, tall],
      ['wide.jpg', /dimension/i, oversizeProgressive],
      ['heavy.png', /64 KiB/i, Buffer.alloc(64 * 1024 + 1)],
    ]) {
      if (bytes) writeFileSync(path.join(assets, file), bytes)
      put({ 'fictional.ink': { ...thumbRow, file } })
      const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
      assert.equal(byHandle.size, 0, file)
      assert.equal(warnings.length, 1, file)
      assert.match(warnings[0], /@fictional\.ink/)
      assert.match(warnings[0], reason)
      assert.ok(!warnings[0].includes(path.basename(file)) && !warnings[0].includes(dir))
    }
  })

  it('rejects incomplete or ambiguous approvals without reporting private values', (t) => {
    const { manifest, put } = thumbFixture(t)
    for (const [patch, reason] of [
      [{ credit: '   ' }, /credit/i],
      [{ credit: 'Artist\u0000Name' }, /credit/i],
      [{ credit: 'x'.repeat(121) }, /credit/i],
      [{ permission: ' ' }, /permission/i],
      [{ permission: undefined }, /permission/i],
      [{ file: undefined }, /file/i],
      [{ sourceUrl: 'http://example.com' }, /source/i],
      [{ sourceUrl: 'https://user:private-password@example.com' }, /source/i],
    ]) {
      put({ 'fictional.ink': { ...thumbRow, ...patch } })
      const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
      assert.equal(byHandle.size, 0)
      assert.equal(warnings.length, 1)
      assert.match(warnings[0], reason)
      assert.doesNotMatch(warnings[0], /private approval note|private-password|private-crop/)
    }
    put({ 'fictional.ink': thumbRow, '@Fictional.Ink': thumbRow })
    const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
    assert.equal(byHandle.size, 0)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /duplicate|ambiguous/i)
  })

  it('does not use a last-wins approval for repeated JSON member names', (t) => {
    const { manifest } = thumbFixture(t)
    const row = JSON.stringify({ ...thumbRow, credit: 'Artist: [Official] {Studio}' })
    for (const duplicateKey of ['"fictional.ink"', '"fictional\\u002eink"']) {
      writeFileSync(manifest, `{"fictional.ink":null,${duplicateKey}:${row}}`)
      const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
      assert.equal(byHandle.size, 0)
      assert.equal(warnings.length, 1)
      assert.match(warnings[0], /@fictional\.ink:.*duplicate/i)
    }
    writeFileSync(manifest, `{"unselected.ink":null,"unselected.ink":null,"fictional.ink":${row}}`)
    const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
    assert.equal(byHandle.get('fictional.ink').credit, 'Artist: [Official] {Studio}')
    assert.deepEqual(warnings, [])
  })

  it('skips only the selected approval row with repeated fields', (t) => {
    const { manifest } = thumbFixture(t)
    const cleanRow = JSON.stringify({
      ...thumbRow,
      credit: 'Artist: [Official] {Studio}',
      notes: { credit: 'Not an approval field', samples: [{ file: 'nested.png' }] },
    })
    const selected = [...thumbPicks, { handle: 'other.ink' }]
    for (const field of ['"file":"other-private.png"', '"permi\\u0073sion":null']) {
      writeFileSync(manifest, `{
        "fictional.ink":{${field},${cleanRow.slice(1)},
        "other.ink":${cleanRow},
        "unselected.ink":{"file":null,"file":"somewhere.png"}
      }`)
      const { byHandle, warnings } = loadThumbnails(manifest, selected)
      assert.deepEqual([...byHandle.keys()], ['other.ink'])
      assert.equal(warnings.length, 1)
      assert.match(warnings[0], /^@fictional\.ink:.*duplicate.*field/i)
      assert.doesNotMatch(warnings[0], /private|\.png/)
    }
  })

  it('skips PNGs with corrupted chunk data even if the container length is intact', (t) => {
    const { assets, manifest, put } = thumbFixture(t)
    const corrupt = Buffer.from(png)
    corrupt[corrupt.indexOf('IDAT') + 4] ^= 0xff
    writeFileSync(path.join(assets, thumbRow.file), corrupt)
    put({ 'fictional.ink': thumbRow })
    const { byHandle, warnings } = loadThumbnails(manifest, thumbPicks)
    assert.equal(byHandle.size, 0)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /@fictional\.ink:.*PNG/i)
  })
})

const noFetch = async () => { throw new Error('unexpected network call') }

describe('Scout thumbnails in previews and delivery', () => {
  it('requires a manifest argument without consuming --offline', async (t) => {
    const dir = scoutTemp(t)
    const out = path.join(dir, 'out')
    for (const suffix of [[], [' '], ['--offline']]) {
      const fetchImpl = t.mock.fn(noFetch)
      await assert.rejects(
        runScout(['--no-web', '--no-gemini', '--out', out, '--thumbnails', ...suffix], {}, { fetchImpl }),
        /--thumbnails requires a manifest path/
      )
      assert.equal(fetchImpl.mock.callCount(), 0)
      assert.equal(existsSync(out), false)
    }
    assert.equal(parseArgs(['--thumbnails', 'manifest.json', '--offline'], {}).thumbnails, 'manifest.json')
  })

  it('lists the thumbnail opt-in in help', async (t) => {
    const log = t.mock.method(console, 'log', () => {})
    await runScout(['--help'], {}, { fetchImpl: noFetch })
    assert.match(log.mock.calls[0].arguments[0], /--thumbnails <path>/)
  })

  it('keeps the original selection and text in a mixed offline preview', async (t) => {
    const { dir, manifest, put } = thumbFixture(t)
    const log = t.mock.method(console, 'log', () => {})
    const args = ['--offline', '--count', '3', '--history', path.join(dir, 'history.json')]
    const base = await runScout([...args, '--out', path.join(dir, 'base')], {}, { fetchImpl: noFetch })
    const [first, second, third] = base.picksList
    put({
      [first.handle]: { ...thumbRow, file: 'nonexistent-private.png' },
      [second.handle]: {
        ...thumbRow,
        credit: 'Ink <Studio> & Co',
        sourceUrl: 'https://example.com/portfolio?a=1&b=2',
      },
      'unselected.fictional': null,
    })
    const mixed = await runScout(
      [...args, '--out', path.join(dir, 'mixed'), '--thumbnails', manifest], {}, { fetchImpl: noFetch }
    )
    assert.deepEqual(mixed.picksList, base.picksList)
    assert.equal(mixed.md, base.md)
    assert.equal(readFileSync(mixed.htmlPath, 'utf8'), mixed.html)
    assert.equal((mixed.html.match(/src="data:image\/png;base64,/g) || []).length, 1)
    assert.match(mixed.html, /href="https:\/\/example\.com\/portfolio\?a=1&amp;b=2"[^>]*>Ink &lt;Studio&gt; &amp; Co<\/a>/)
    for (const pick of [first, second, third]) assert.ok(mixed.html.includes(`href="${pick.instagramUrl}"`))
    assert.equal((mixed.html.match(/\/gallery\?add=1&amp;handle=/g) || []).length, 3)
    const summary = log.mock.calls.at(-1).arguments[0]
    assert.match(summary, /"thumbnails": 1/)
    assert.equal(mixed.thumbnailWarnings.length, 1)
    assert.ok(mixed.thumbnailWarnings[0].includes(`@${first.handle}`))
    assert.doesNotMatch(summary, /nonexistent-private|private approval note|private-manifest/)
  })

  it('sends only approved CID attachments and leaves the disk preview self-contained', async (t) => {
    const { dir, manifest, put } = thumbFixture(t)
    t.mock.method(console, 'log', () => {})
    const args = ['--offline', '--count', '2', '--app-url', 'https://my-sable.example',
      '--to', 'digest@example.com']
    const base = await runScout([...args, '--out', path.join(dir, 'base'), '--history', path.join(dir, 'base.json')],
      {}, { fetchImpl: noFetch })
    put({ [base.picksList[1].handle]: thumbRow })

    for (const illustrated of [true, false]) {
      const variant = illustrated ? 'mixed' : 'text'
      const payloads = []
      const result = await runScout([
        ...args, '--out', path.join(dir, variant), '--history', path.join(dir, `${variant}.json`),
        ...(illustrated ? ['--thumbnails', manifest] : []), '--send',
      ], { RESEND_API_KEY: 're_fake' }, {
        fetchImpl: async (url, options) => {
          assert.equal(url, 'https://api.resend.com/emails')
          assert.equal(options.method, 'POST')
          payloads.push(JSON.parse(options.body))
          return { ok: true, json: async () => ({ id: 'fake-email' }) }
        },
      })
      assert.equal(payloads.length, 1)
      const [payload] = payloads
      assert.equal(result.sent, true)
      assert.equal(payload.text, base.md)
      assert.doesNotMatch(JSON.stringify(payload), /private-crop|private approval note|private-manifest/)
      assert.doesNotMatch(payload.html, /data:image/)
      if (illustrated) {
        assert.match(result.html, /src="data:image\/png;base64,/)
        assert.equal(result.html, readFileSync(result.htmlPath, 'utf8'))
        assert.deepEqual([...payload.html.matchAll(/src="cid:([^"]+)"/g)].map((match) => match[1]),
          ['sable-scout-thumb-2'])
        assert.deepEqual(payload.attachments, [{
          content_id: 'sable-scout-thumb-2',
          content: png.toString('base64'),
          filename: 'sable-scout-thumb-2.png',
          content_type: 'image/png',
        }])
      } else {
        assert.equal('attachments' in payload, false)
        assert.doesNotMatch(payload.html, /<img\b/)
      }
    }
  })

  it('scales non-square artwork without hiding either artist’s links', () => {
    const picks = ['fictional.ink', 'sample.ink'].map((handle) => ({
      handle, instagramUrl: `https://instagram.com/${handle}/`,
      sourceUrl: `https://example.com/discovery/${handle}`, why: 'Linework',
    }))
    const thumbs = new Map([['fictional.ink', {
      ...thumbRow, width: 320, height: 160, content: png.toString('base64'), mimeType: 'image/png',
    }]])
    const html = renderHtmlDigest({ picks, thumbnails: thumbs })
    assert.deepEqual(html.match(/<img\b[^>]*>/g)?.length, 1)
    assert.match(html, /<img\b[^>]*width="72"[^>]*height="36"/)
    assert.match(html, /<img\b[^>]*alt="[^"]+"/)
    for (const pick of picks) {
      assert.ok(html.includes(`href="${pick.instagramUrl}"`))
      assert.ok(html.includes(`href="${pick.sourceUrl}"`))
    }
    assert.equal((html.match(/\/gallery\?add=1&amp;handle=/g) || []).length, 2)
  })
})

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
      <a href="https://www.instagram.com/no.regrets.studios/">Instagram</a>
      <a href="https://instagram.com/guest.artist_1/">Clara Grech</a>
      <a href="https://www.instagram.com/p/ABC123/">Post link</a>
      <p>Also find https://instagram.com/plain.mention_2 here.</p>
    `
    const found = extractInstagramHandlesFromHtml(html, {
      sourceUrl: 'https://noregrets.tattoo/uk/artists/',
      sourceLabel: 'No Regrets roster',
      studioName: 'No Regrets London',
    })
    assert.deepEqual(found.map((c) => c.handle), ['guest.artist_1', 'plain.mention_2'])
    assert.equal(found[0].name, 'Clara Grech')
    assert.deepEqual(found[0].tags, [])
    assert.equal(found[1].name, 'plain.mention_2')
  })

  it('reads one page per studio website, leaving budget for conventions', async () => {
    const profile = buildTasteProfile({
      artists: ['london', 'cheltenham', 'worcester', 'birmingham'].map((city, i) => ({
        id: city, handle: `artist_${city}`, rank: i + 1, tags: ['realism'], studio: `no-regrets-${city}`,
      })),
      ideas: [],
    })
    const { diagnostics } = await fetchRosterCandidates(profile, {
      fetchImpl: async () => ({ status: 200, ok: true, text: async () => '' }),
      lookupImpl: publicLookup,
    })
    const onStudioSite = diagnostics.checkedUrls.filter((u) => new URL(u).hostname === 'noregrets.tattoo')
    assert.equal(onStudioSite.length, 1)
    assert.ok(diagnostics.checkedUrls.length > 1)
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
      if (url === 'https://noregrets.tattoo/uk/worcester-tattoo-studio/') {
        return {
          status: 200,
          ok: true,
          text: async () => '<nav><a href="/uk/artists/">Our Artists</a></nav>',
        }
      }
      if (url === 'https://noregrets.tattoo/uk/artists/') {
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

    assert.ok(diagnostics.checkedUrls.some((u) => u === 'https://noregrets.tattoo/uk/artists/'))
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
    assert.match(md, /\/gallery\?add=1&handle=shared_pick/)
  })

  it('links each pick to a prefilled Quick Add (#310)', () => {
    const url = new URL(sableAddUrl('https://sable.example/app/', {
      handle: 'ien_levin', name: 'Ien Levin', tags: ['dark-illustrative', 'blackwork'],
    }))
    assert.equal(url.origin + url.pathname, 'https://sable.example/app/gallery')
    assert.equal(url.searchParams.get('add'), '1')
    assert.equal(url.searchParams.get('handle'), 'ien_levin')
    assert.equal(url.searchParams.get('name'), 'Ien Levin')
    assert.equal(url.searchParams.get('tags'), 'dark-illustrative,blackwork')
    // A name that is only the handle adds nothing; no pick keeps the bare link.
    assert.equal(new URL(sableAddUrl('https://sable.example', { handle: 'x1', name: 'x1' })).searchParams.has('name'), false)
    assert.equal(sableAddUrl('https://sable.example'), 'https://sable.example/gallery?add=1')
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

describe('weekly run plumbing (#310)', () => {
  it('finds the newest Sable backup in a folder', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-dl-'))
    try {
      assert.equal(findLatestBackup(dir), null)
      writeFileSync(path.join(dir, 'tattoo-backup-2026-11-01.json'), '{}')
      writeFileSync(path.join(dir, 'tattoo-backup-2026-12-10.json'), '{}')
      writeFileSync(path.join(dir, 'tattoo-backup-2026-12-01.json'), '{}')
      writeFileSync(path.join(dir, 'other-2027-01-01.json'), '{}')
      const found = findLatestBackup(dir, { now: new Date('2026-12-16T09:00:00Z') })
      assert.equal(path.basename(found.path), 'tattoo-backup-2026-12-10.json')
      assert.equal(found.ageDays, 6)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads only known keys from the private env file; the real environment wins', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-env-'))
    try {
      const file = path.join(dir, 'env')
      writeFileSync(file, [
        '# Scout settings',
        'GEMINI_API_KEY=from-file',
        'export SCOUT_EMAIL_TO="me@example.com"',
        "SCOUT_APP_URL='https://sable.example'",
        'PATH=/evil',
        'not a line',
        '',
      ].join('\n'))
      const env = loadScoutEnv(file, { GEMINI_API_KEY: 'from-shell' })
      assert.equal(env.GEMINI_API_KEY, 'from-shell')
      assert.equal(env.SCOUT_EMAIL_TO, 'me@example.com')
      assert.equal(env.SCOUT_APP_URL, 'https://sable.example')
      assert.equal(env.PATH, undefined)
      assert.deepEqual(loadScoutEnv(path.join(dir, 'missing'), { A: '1' }), { A: '1' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('--backup latest resolves from SCOUT_BACKUP_DIR and says how old the backup is', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-latest-'))
    try {
      writeFileSync(path.join(dir, 'tattoo-backup-2026-10-01.json'), JSON.stringify({ version: 2, exportedAt: "2026-10-01T09:00:00Z", data: { artists: [{ handle: "zoia.ink", tags: ["fine-line"], rank: 1 }] } }))
      const out = path.join(dir, 'out')
      const result = await runScout(
        ['--backup', 'latest', '--offline', '--out', out, '--history', path.join(dir, 'h.json')],
        { SCOUT_BACKUP_DIR: dir },
        { fetchImpl: async () => { throw new Error('no network') }, now: new Date('2026-12-16T09:00:00Z') },
      )
      assert.match(result.md, /backup is 76 days old/i)
      await assert.rejects(
        runScout(['--backup', 'latest', '--offline', '--out', out], { SCOUT_BACKUP_DIR: path.join(dir, 'none') }),
        /no tattoo-backup-\*\.json/,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('--deliver (#310)', () => {
  it('writes a preview and names what is missing instead of failing', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-deliver-'))
    try {
      const result = await runScout(
        ['--deliver', '--offline', '--out', path.join(dir, 'out'), '--history', path.join(dir, 'h.json')],
        { RESEND_API_KEY: 're_x' },
        { fetchImpl: async () => { throw new Error('no network') } },
      )
      assert.equal(result.sent, false)
      assert.match(result.delivery, /preview only.*SCOUT_EMAIL_TO.*SCOUT_APP_URL/)
      assert.equal(existsSync(path.join(dir, 'h.json')), false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('sends when Resend, recipient and app URL are all set', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-deliver-'))
    const calls = []
    try {
      const result = await runScout(
        ['--deliver', '--offline', '--out', path.join(dir, 'out'), '--history', path.join(dir, 'h.json')],
        { RESEND_API_KEY: 're_x', SCOUT_EMAIL_TO: 'me@example.com', SCOUT_APP_URL: 'https://sable.example' },
        { fetchImpl: async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('{"id":"e1"}', { status: 200 }) } },
      )
      assert.equal(result.sent, true)
      assert.equal(calls.length, 1)
      assert.match(calls[0].body.html, /https:\/\/sable\.example\/gallery\?add=1&amp;handle=/)
      assert.equal(existsSync(path.join(dir, 'h.json')), true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('review fixes (#310)', () => {
  it('an empty value in the shell switches a key off', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-env-'))
    try {
      const file = path.join(dir, 'env')
      writeFileSync(file, 'RESEND_API_KEY=re_file\nGEMINI_API_KEY=g_file\n')
      const env = loadScoutEnv(file, { RESEND_API_KEY: '' })
      assert.equal(env.RESEND_API_KEY, '')
      assert.equal(env.GEMINI_API_KEY, 'g_file')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('finds Safari-style "name 2.json" copies and searches several folders', () => {
    const a = mkdtempSync(path.join(tmpdir(), 'scout-a-'))
    const b = mkdtempSync(path.join(tmpdir(), 'scout-b-'))
    try {
      writeFileSync(path.join(a, 'tattoo-backup-2026-12-10.json'), '{}')
      writeFileSync(path.join(b, 'tattoo-backup-2026-12-10 2.json'), '{}')
      const later = new Date(Date.now() + 60_000)
      utimesSync(path.join(b, 'tattoo-backup-2026-12-10 2.json'), later, later)
      const found = findLatestBackup([a, path.join(a, 'missing'), b], { now: new Date('2026-12-16T09:00:00Z') })
      assert.equal(path.basename(found.path), 'tattoo-backup-2026-12-10 2.json')
    } finally {
      rmSync(a, { recursive: true, force: true })
      rmSync(b, { recursive: true, force: true })
    }
  })

  it('normalises the app URL: http(s) only, no /gallery, query or hash', () => {
    assert.equal(normalizeAppUrl('https://sable.example/app/gallery?view=wall#x'), 'https://sable.example/app')
    assert.equal(normalizeAppUrl('https://sable.example/'), 'https://sable.example')
    assert.equal(normalizeAppUrl('sable.example'), '')
    assert.equal(normalizeAppUrl('javascript:alert(1)'), '')
    assert.equal(sableAddUrl('https://sable.example/gallery', { handle: 'a1' }), 'https://sable.example/gallery?add=1&handle=a1')
  })

  it('--deliver treats a bad app URL as missing; --send refuses it', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-url-'))
    const env = { RESEND_API_KEY: 're_x', SCOUT_EMAIL_TO: 'me@example.com', SCOUT_APP_URL: 'sable.example' }
    const noFetch = async () => { throw new Error('should not send') }
    try {
      const result = await runScout(['--deliver', '--offline', '--out', dir, '--history', path.join(dir, 'h.json')], env, { fetchImpl: noFetch })
      assert.equal(result.sent, false)
      assert.match(result.delivery, /SCOUT_APP_URL/)
      await assert.rejects(runScout(['--send', '--offline', '--out', dir], env, { fetchImpl: noFetch }), /SCOUT_APP_URL/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('never emails a digest with no picks', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scout-empty-'))
    const history = path.join(dir, 'h.json')
    const opts = { fetchImpl: async () => { throw new Error('should not send') } }
    try {
      for (let i = 0; i < 10; i += 1) {
        const run = await runScout(['--offline', '--count', '20', '--out', dir, '--history', history], {}, opts)
        if (!run.picksList.length) break
        recordDismissals(history, run.picksList.map((p) => p.handle))
      }
      const env = { RESEND_API_KEY: 're_x', SCOUT_EMAIL_TO: 'me@example.com', SCOUT_APP_URL: 'https://sable.example' }
      const result = await runScout(['--deliver', '--offline', '--out', dir, '--history', history], env, opts)
      assert.equal(result.picks, 0)
      assert.equal(result.sent, false)
      assert.match(result.delivery, /no picks/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
