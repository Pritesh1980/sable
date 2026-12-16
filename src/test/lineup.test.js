import { describe, it, expect } from 'vitest'
import {
  normaliseHandle,
  parseLineup,
  mergeLineupEntries,
  indexLineup,
  filterLineup,
  groupLineup,
  lineupCounts,
  lineupArtistDraft,
  lineupSourceFor,
  grabberSupportFor,
  MAX_LINEUP_ENTRIES,
} from '../data/lineup'

describe('normaliseHandle', () => {
  it('strips @ and lowercases', () => {
    expect(normaliseHandle('@Kubalizmus')).toBe('kubalizmus')
  })

  it('reads a handle out of an Instagram URL', () => {
    expect(normaliseHandle('https://www.instagram.com/oscarakermo/')).toBe('oscarakermo')
  })

  it('rejects anything outside Instagram\'s handle alphabet', () => {
    expect(normaliseHandle('@héllo')).toBe('')
    expect(normaliseHandle('not a handle')).toBe('')
    expect(normaliseHandle('...')).toBe('')
    expect(normaliseHandle('@' + 'a'.repeat(31))).toBe('')
  })
})

describe('parseLineup', () => {
  it('reads "Name @handle" lines', () => {
    expect(parseLineup('Ate Wamz @atewamz')).toEqual([
      { name: 'Ate Wamz', handle: 'atewamz', note: '' },
    ])
  })

  it('reads a bare handle, leaving the name empty', () => {
    expect(parseLineup('@kubalizmus')).toEqual([
      { name: '', handle: 'kubalizmus', note: '' },
    ])
  })

  it('reads a name with no handle at all', () => {
    expect(parseLineup('Martin Kubala')).toEqual([
      { name: 'Martin Kubala', handle: '', note: '' },
    ])
  })

  it('splits a trailing studio/country detail off the name', () => {
    expect(parseLineup('Carlos Valera (@carl245tattoo) — No Regrets, Cardiff')).toEqual([
      { name: 'Carlos Valera', handle: 'carl245tattoo', note: 'No Regrets, Cardiff' },
    ])
  })

  it('reads an Instagram URL line', () => {
    expect(parseLineup('https://www.instagram.com/oscarakermo/')).toEqual([
      { name: '', handle: 'oscarakermo', note: '' },
    ])
  })

  it('skips blanks, A–Z index letters and obvious page chrome', () => {
    const text = ['Artist List', '', 'A', 'Ate Wamz @atewamz', 'Tickets', 'B', '@bogdan'].join('\n')
    expect(parseLineup(text).map((e) => e.handle)).toEqual(['atewamz', 'bogdan'])
  })

  it('skips prose lines that are far too long to be an artist row', () => {
    expect(parseLineup('x'.repeat(200))).toEqual([])
  })

  it('dedupes by handle, then by name', () => {
    const text = ['Ate Wamz @atewamz', 'ate wamz @AteWamz', 'Martin Kubala', 'martin kubala'].join('\n')
    expect(parseLineup(text)).toHaveLength(2)
  })

  it('keeps the richer duplicate (a name beats a bare handle)', () => {
    const entries = parseLineup(['@atewamz', 'Ate Wamz @atewamz'].join('\n'))
    expect(entries).toEqual([{ name: 'Ate Wamz', handle: 'atewamz', note: '' }])
  })

  it('caps a runaway paste', () => {
    const text = Array.from({ length: MAX_LINEUP_ENTRIES + 50 }, (_, i) => `@artist${i}`).join('\n')
    expect(parseLineup(text)).toHaveLength(MAX_LINEUP_ENTRIES)
  })

  it('tolerates junk input', () => {
    expect(parseLineup()).toEqual([])
    expect(parseLineup(null)).toEqual([])
    expect(parseLineup('   \n\n  ')).toEqual([])
  })
})

describe('mergeLineupEntries', () => {
  it('adds new entries and enriches existing ones without duplicating', () => {
    const existing = [{ name: '', handle: 'atewamz', note: '' }]
    const incoming = [
      { name: 'Ate Wamz', handle: 'atewamz', note: 'Manila' },
      { name: 'Martin Kubala', handle: '', note: '' },
    ]
    expect(mergeLineupEntries(existing, incoming)).toEqual([
      { name: 'Ate Wamz', handle: 'atewamz', note: 'Manila' },
      { name: 'Martin Kubala', handle: '', note: '' },
    ])
  })

  it('upgrades a handle-less row in place when an incoming row adds its @handle', () => {
    const existing = [{ name: 'Chantay Blue', handle: '', note: 'Koxja tattoo, London' }]
    const incoming = [{ name: 'Chantay Blue', handle: 'chantaybluetattoo', note: '' }]
    expect(mergeLineupEntries(existing, incoming)).toEqual([
      { name: 'Chantay Blue', handle: 'chantaybluetattoo', note: 'Koxja tattoo, London' },
    ])
  })

  it('replaces the old note when the upgraded handled row brings a new note', () => {
    const existing = [{ name: 'Caetano Tattoo', handle: '', note: 'No Rush Studio Tattoo, Booth 5' }]
    const incoming = [{ name: 'Caetano Tattoo', handle: 'caetanotattoo', note: 'No Rush Studio Tattoo, Booth 14' }]
    expect(mergeLineupEntries(existing, incoming)).toEqual([
      { name: 'Caetano Tattoo', handle: 'caetanotattoo', note: 'No Rush Studio Tattoo, Booth 14' },
    ])
  })

  it('does not collapse an existing handle-less row when incoming has multiple handles for that name', () => {
    const existing = [{ name: 'Alex', handle: '', note: 'London' }]
    const incoming = [
      { name: 'Alex', handle: 'alex_one', note: '' },
      { name: 'Alex', handle: 'alex_two', note: '' },
    ]
    expect(mergeLineupEntries(existing, incoming)).toHaveLength(3)
  })

  it('does not collapse an existing handle-less row when existing already has a handled namesake', () => {
    const existing = [
      { name: 'Alex Smith', handle: 'alex_one', note: '' },
      { name: 'Alex Smith', handle: '', note: 'Manchester' },
    ]
    const incoming = [{ name: 'Alex Smith', handle: 'alex_two', note: '' }]
    expect(mergeLineupEntries(existing, incoming)).toHaveLength(3)
  })

  it('does not collapse when incoming itself lists both a handled and handle-less row for the name', () => {
    const existing = [{ name: 'Chantay Blue', handle: '', note: 'Koxja tattoo, London' }]
    const incoming = [
      { name: 'Chantay Blue', handle: 'chantaybluetattoo', note: '' },
      { name: 'Chantay Blue', handle: '', note: 'Other studio' },
    ]
    expect(mergeLineupEntries(existing, incoming)).toHaveLength(2)
  })

  it('does not auto-upgrade very short names to avoid collapsing distinct artists', () => {
    const existing = [{ name: 'Sam', handle: '', note: 'Bristol' }]
    const incoming = [{ name: 'Sam', handle: 'samtattoo', note: '' }]
    expect(mergeLineupEntries(existing, incoming)).toHaveLength(2)
  })

  it('absorbs a handle-less incoming duplicate into a unique existing handled row when notes agree', () => {
    const existing = [{ name: 'Chantay Blue', handle: 'chantaybluetattoo', note: '' }]
    const incoming = [{ name: 'Chantay Blue', handle: '', note: 'Koxja tattoo, London' }]
    expect(mergeLineupEntries(existing, incoming)).toEqual([
      { name: 'Chantay Blue', handle: 'chantaybluetattoo', note: 'Koxja tattoo, London' },
    ])

    const conflicting = mergeLineupEntries(
      [{ name: 'Chantay Blue', handle: 'chantaybluetattoo', note: 'Brighton' }],
      [{ name: 'Chantay Blue', handle: '', note: 'Cardiff' }],
    )
    expect(conflicting).toHaveLength(2)
  })

  it('preserves slot order at the 1000-row cap when upgrading a handle-less row', () => {
    const existing = [
      { name: 'Alex Smith', handle: '', note: 'Manchester' },
      ...Array.from({ length: MAX_LINEUP_ENTRIES - 1 }, (_, i) => ({
        name: `Existing ${i}`,
        handle: `existing${i}`,
        note: '',
      })),
    ]
    const merged = mergeLineupEntries(existing, [
      { name: 'Someone New', handle: 'someonenew', note: '' },
      { name: 'Alex Smith', handle: 'alexsmith', note: '' },
    ])
    expect(merged).toHaveLength(MAX_LINEUP_ENTRIES)
    expect(merged[0]).toEqual({ name: 'Alex Smith', handle: 'alexsmith', note: 'Manchester' })
  })

  it('keeps an existing handle-less row separate rather than copying its note onto a handled namesake', () => {
    const existing = [
      { name: 'Alex Smith', handle: 'alex_one', note: '' },
      { name: 'Alex Smith', handle: '', note: 'Manchester' },
    ]
    const merged = mergeLineupEntries(existing, [{ name: 'Alex Smith', handle: '', note: 'Manchester' }])
    expect(merged).toEqual([
      { name: 'Alex Smith', handle: 'alex_one', note: '' },
      { name: 'Alex Smith', handle: '', note: 'Manchester' },
    ])
  })

  it('folds diacritics and Turkish dotless i when matching names during upgrades', () => {
    const existing = [{ name: 'Çağrı Esk', handle: '', note: 'Istanbul' }]
    const incoming = [{ name: 'Cagri Esk', handle: 'cagriesk', note: '' }]
    expect(mergeLineupEntries(existing, incoming)).toEqual([
      { name: 'Cagri Esk', handle: 'cagriesk', note: 'Istanbul' },
    ])
  })
})

const artists = [
  { id: 'oscarakermo', handle: 'oscarakermo', name: 'Oscar Akermo', rank: 6, status: 'shortlisted' },
  { id: 'carlosvalera', handle: 'carl245tattoo', name: 'Carlos Valera', rank: 5 },
  { id: 'zoia.ink', handle: 'zoia.ink', name: '', rank: 1 },
]

describe('indexLineup', () => {
  it('matches a line-up entry to a saved artist by handle', () => {
    const [entry] = indexLineup([{ name: '', handle: 'carl245tattoo', note: '' }], artists)
    expect(entry.savedArtistId).toBe('carlosvalera')
    expect(entry.artist.rank).toBe(5)
  })

  it('matches on the saved artist id when the handle differs', () => {
    const [entry] = indexLineup([{ name: '', handle: 'zoia.ink', note: '' }], artists)
    expect(entry.savedArtistId).toBe('zoia.ink')
  })

  it('falls back to a normalised name match when no handle is listed', () => {
    const [entry] = indexLineup([{ name: 'oscar  akermo', handle: '', note: '' }], artists)
    expect(entry.savedArtistId).toBe('oscarakermo')
  })

  it('leaves an unknown artist unmatched and labels them by handle', () => {
    const [entry] = indexLineup([{ name: '', handle: 'kubalizmus', note: '' }], artists)
    expect(entry.savedArtistId).toBeNull()
    expect(entry.label).toBe('@kubalizmus')
  })

  it('does not match two different artists to the same saved record', () => {
    const indexed = indexLineup(
      [{ name: 'Oscar Akermo', handle: 'oscarakermo', note: '' }, { name: 'Oscar Akermo', handle: 'fakeoscar', note: '' }],
      artists
    )
    expect(indexed.map((e) => e.savedArtistId)).toEqual(['oscarakermo', null])
  })

  it('prefers an exact handle match over an earlier handle-less namesake', () => {
    const indexed = indexLineup(
      [{ name: 'Oscar Akermo', handle: '', note: '' }, { name: 'Oscar Akermo', handle: 'oscarakermo', note: '' }],
      artists
    )
    expect(indexed.map((e) => e.savedArtistId)).toEqual([null, 'oscarakermo'])
  })

  it('skips name fallback when a second row resolves by handle/id to an already-claimed artist', () => {
    const alexArtists = [
      { id: 'oldalex', handle: 'newalex', name: 'Alex Smith', rank: 1 },
      { id: 'otheralex', handle: 'otheralex', name: 'Alex Smith', rank: 2 },
    ]
    const indexed = indexLineup(
      [
        { name: 'Alex Smith', handle: 'newalex', note: '' },
        { name: 'Alex Smith', handle: 'oldalex', note: '' },
      ],
      alexArtists,
    )
    expect(indexed.map((e) => e.savedArtistId)).toEqual(['oldalex', null])
  })

  it('folds diacritics when falling back to normalised names', () => {
    const turkishArtists = [{ id: 'cagriesk', handle: 'cagriesk', name: 'Cagri Esk', rank: 17 }]
    const [entry] = indexLineup([{ name: 'Çağrı Esk', handle: '', note: '' }], turkishArtists)
    expect(entry.savedArtistId).toBe('cagriesk')
  })
})

describe('filterLineup', () => {
  const indexed = indexLineup(
    [
      { name: 'Oscar Akermo', handle: 'oscarakermo', note: '' },
      { name: '', handle: 'kubalizmus', note: '' },
      { name: 'Ate Wamz', handle: 'atewamz', note: 'Manila' },
    ],
    artists
  )

  it('matches on name, handle and note, case-insensitively', () => {
    expect(filterLineup(indexed, { query: 'AKERMO' }).map((e) => e.handle)).toEqual(['oscarakermo'])
    expect(filterLineup(indexed, { query: '@kubal' }).map((e) => e.handle)).toEqual(['kubalizmus'])
    expect(filterLineup(indexed, { query: 'manila' }).map((e) => e.handle)).toEqual(['atewamz'])
  })

  it('narrows to artists already in the gallery, or to new ones', () => {
    expect(filterLineup(indexed, { view: 'saved' }).map((e) => e.handle)).toEqual(['oscarakermo'])
    expect(filterLineup(indexed, { view: 'new' }).map((e) => e.handle)).toEqual(['kubalizmus', 'atewamz'])
  })

  it('returns everything by default', () => {
    expect(filterLineup(indexed, {})).toHaveLength(3)
  })
})

describe('groupLineup', () => {
  it('groups A–Z by label, non-letters last', () => {
    const indexed = indexLineup(
      [
        { name: 'Zoe', handle: '', note: '' },
        { name: '', handle: '_ink', note: '' },
        { name: 'Ate Wamz', handle: '', note: '' },
        { name: 'alpha', handle: '', note: '' },
      ],
      []
    )
    expect(groupLineup(indexed).map((g) => g.letter)).toEqual(['A', 'Z', '#'])
    expect(groupLineup(indexed)[0].entries.map((e) => e.label)).toEqual(['alpha', 'Ate Wamz'])
  })

  // #160: "@" sorts before letters, so handle-only rows all came first in a
  // letter ("@ademtattoo … @arianna.tattoos", then "A Darker Shade").
  it('sorts within a letter as if a handle-only label had no leading @', () => {
    const indexed = indexLineup(
      [
        { name: '', handle: 'arianna.tattoos', note: '' },
        { name: 'Aaron Sidney', handle: '', note: '' },
        { name: '', handle: 'ademtattoo', note: '' },
        { name: 'A Darker Shade', handle: '', note: '' },
        { name: 'Azure Ink', handle: '', note: '' },
      ],
      []
    )
    expect(groupLineup(indexed)[0].entries.map((e) => e.label)).toEqual([
      'A Darker Shade',
      'Aaron Sidney',
      '@ademtattoo',
      '@arianna.tattoos',
      'Azure Ink',
    ])
  })
})

describe('lineupCounts', () => {
  it('counts the line-up and how much of it you already follow', () => {
    const indexed = indexLineup(
      [{ name: '', handle: 'oscarakermo', note: '' }, { name: '', handle: 'kubalizmus', note: '' }],
      artists
    )
    expect(lineupCounts(indexed)).toEqual({ total: 2, saved: 1, fresh: 1 })
  })
})

describe('lineupArtistDraft', () => {
  it('says which line-up the artist was spotted in, as the artist record\'s notes', () => {
    const draft = lineupArtistDraft({ name: 'Martin Kubala', handle: 'kubalizmus', note: 'Booth 12' }, 'Brighton Tattoo Convention 2027')
    expect(draft).toMatchObject({ handle: 'kubalizmus', name: 'Martin Kubala', tags: [] })
    expect(draft).not.toHaveProperty('status')
    expect(draft.notes).toBe('Spotted in the Brighton Tattoo Convention 2027 line-up.')
  })

  it('has no notes when it does not know the show', () => {
    expect(lineupArtistDraft({ name: '', handle: 'x', note: '' }).notes).toBe('')
  })
})

describe('lineupSourceFor', () => {
  it('resolves edition-specific URLs and omits current-only links on past tabs', () => {
    expect(lineupSourceFor({ id: 'uk-tattoo-fest', editionKey: 'uk-tattoo-fest@2027', url: 'https://www.uktattoofest.co.uk/' }, { current: true }))
      .toBe('https://www.uktattoofest.co.uk/artists2027')
    expect(lineupSourceFor({ id: 'uk-tattoo-fest', editionKey: 'uk-tattoo-fest@2026', url: 'https://www.uktattoofest.co.uk/' }, { current: false }))
      .toBe('')
    expect(lineupSourceFor({ id: 'brighton', editionKey: 'brighton@2027', url: 'https://www.brightontattoo.com/' }, { current: true }))
      .toBe('https://www.brightontattoo.com/artists')
    expect(lineupSourceFor({ id: 'brighton', editionKey: 'brighton@2026', url: 'https://www.brightontattoo.com/' }, { current: false }))
      .toBe('')
    expect(lineupSourceFor({ id: 'docks-liverpool', editionKey: 'docks-liverpool@2027', url: '' }, { current: true }))
      .toBe('')
  })
})

describe('grabberSupportFor', () => {
  it('flags embedded Airtable shows and past editions as paste-only', () => {
    const support = grabberSupportFor({ id: 'tattoo-freeze', editionKey: 'tattoo-freeze@2027' }, { current: true })
    expect(support).toEqual({
      supported: false,
      reason: expect.stringMatching(/airtable embed/i),
    })

    expect(grabberSupportFor({ id: 'tattoo-freeze', editionKey: 'tattoo-freeze@2026' }, { current: false })).toEqual({
      supported: false,
    })
    expect(grabberSupportFor({ id: 'brighton', editionKey: 'brighton@2026' }, { current: false })).toEqual({
      supported: false,
    })
    expect(grabberSupportFor({ id: 'big-london', editionKey: 'big-london@2026' }, { current: true })).toEqual({
      supported: true,
    })
    expect(grabberSupportFor({ id: 'brighton', editionKey: 'brighton@2027' }, { current: true })).toEqual({
      supported: true,
    })
    expect(grabberSupportFor(null)).toEqual({ supported: true })
    expect(grabberSupportFor(undefined)).toEqual({ supported: true })
  })
})
