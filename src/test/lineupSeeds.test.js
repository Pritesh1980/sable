import { describe, it, expect } from 'vitest'
import { LINEUP_SEEDS, isProvisionalLineup, seedEntriesFor, mergeLineupSeeds, floorplanFor } from '../data/lineupSeeds'
import { CONVENTIONS } from '../data/conventions'
import { indexLineup, lineupCounts } from '../data/lineup'
import { DEFAULT_ARTISTS, DEFAULT_STUDIOS } from '../data/artists'
import { worthTheTrip } from '../data/worthTheTrip'

describe('the shipped Big London line-up', () => {
  it('parses to the artists the show published', () => {
    const entries = seedEntriesFor('big-london@2026')
    expect(entries.length).toBe(466)
    expect(entries[0]).toEqual({
      name: '666 Trinidad',
      handle: '666trinidad',
      note: 'Bonjour Tattoo Parlour, Booth 454',
    })
  })

  it('keeps a booth number on every entry, since that is the point of it', () => {
    const missing = seedEntriesFor('big-london@2026').filter((e) => !/Booth /.test(e.note))
    expect(missing).toEqual([])
  })

  it('carries a handle for all but the two rows the show lists without one', () => {
    const noHandle = seedEntriesFor('big-london@2026').filter((e) => !e.handle)
    expect(noHandle.map((e) => e.name)).toEqual(['Caetano Tattoo'])
  })

  // The whole reason to ship the list: it tells you who you already follow.
  it('cross-references against the saved gallery', () => {
    const indexed = indexLineup(seedEntriesFor('big-london@2026'), DEFAULT_ARTISTS)
    const mine = indexed.filter((e) => e.savedArtistId).map((e) => e.savedArtistId).sort()
    expect(mine).toEqual(['andro', 'berkbosveren', 'carlosvalera', 'johndarktattoo', 'silas_balaio', 'tattoo_amir'])
    expect(lineupCounts(indexed).saved).toBe(6)
  })

  it('is only claimed for the editions that actually have one', () => {
    expect(Object.keys(LINEUP_SEEDS).sort()).toEqual([
      'big-london@2026',
      'brighton@2027',
      'tattoo-freeze@2027',
    ])
    expect(seedEntriesFor('brighton@2026')).toEqual([])
    expect(seedEntriesFor('tattoo-freeze@2026')).toEqual([])
    expect(seedEntriesFor(undefined)).toEqual([])
  })

  // #178: the 2026 exhibitor list is not who is coming in 2027.
  it('is not shown as the line-up of the next edition', () => {
    expect(seedEntriesFor('big-london@2027')).toEqual([])
    expect(mergeLineupSeeds({}, 'big-london@2027')).toEqual([])
  })

  it('still answers to the bare show id, read as its 2026 edition', () => {
    expect(seedEntriesFor('big-london')).toHaveLength(466)
  })
})

describe('the shipped 2027 line-ups', () => {
  it('parses Brighton 2027 exhibitors and cross-references saved artists and studios', () => {
    const entries = seedEntriesFor('brighton@2027')
    expect(entries).toHaveLength(359)
    expect(entries[0]).toEqual({
      name: '33',
      handle: '33.tattoo',
      note: '33.tattoo, Nottingham',
    })

    const indexed = indexLineup(entries, DEFAULT_ARTISTS)
    const mine = indexed.filter((e) => e.savedArtistId).map((e) => e.savedArtistId).sort()
    expect(mine).toEqual(['adamblakeytattoos', 'johndarktattoo'])

    const brighton2027 = CONVENTIONS
      .find((c) => c.id === 'brighton')
      .editions.find((e) => e.year === 2027)
    expect(brighton2027.attendingArtistIds).toEqual(mine)

    const verdict = worthTheTrip({
      distanceMiles: 95,
      artists: DEFAULT_ARTISTS,
      studios: DEFAULT_STUDIOS,
      attendingIds: brighton2027.attendingArtistIds,
      entries,
      provisional: true,
    })
    expect(verdict.verdict).toBe('go')
    expect(verdict.reasons).toEqual(['2 of your artists, best #20', '2 at studios you follow'])
    expect(floorplanFor('brighton@2027')).toBeNull()
  })

  it('parses Tattoo Freeze 2027 exhibitors cleanly without dropping shared handles', () => {
    const entries = seedEntriesFor('tattoo-freeze@2027')
    expect(entries).toHaveLength(135)
    expect(entries.find((e) => e.handle === 'alicelowndestattoos').note).toBe('Lady Rouge Tattoo Parlour')
    expect(entries.find((e) => e.handle === 'chloejadeytattoos')).toEqual({
      name: 'Chloe Jadey',
      handle: 'chloejadeytattoos',
      note: 'Last November Ink',
    })
    expect(entries.find((e) => e.handle === 'leahvonmunster')).toEqual({
      name: 'Leah Munster',
      handle: 'leahvonmunster',
      note: 'Good Ship Tattoo',
    })
    expect(entries.find((e) => e.name === 'Pam Green')).toEqual({
      name: 'Pam Green',
      handle: '',
      note: 'ABH Tattooing',
    })
    expect(entries.find((e) => e.name === 'Wayne Green')).toEqual({
      name: 'Wayne Green',
      handle: '',
      note: 'ABH Tattooing',
    })

    const indexed = indexLineup(entries, DEFAULT_ARTISTS)
    expect(indexed.filter((e) => e.savedArtistId)).toEqual([])
    expect(worthTheTrip({
      distanceMiles: 68,
      artists: DEFAULT_ARTISTS,
      studios: DEFAULT_STUDIOS,
      attendingIds: [],
      entries,
      provisional: true,
    })).toEqual({
      verdict: 'unknown',
      label: 'Too early to say',
      reasons: ['line-up still growing'],
      provisional: true,
    })
    expect(floorplanFor('tattoo-freeze@2027')).toBeNull()
  })

  it('marks pre-show 2027 snapshots provisional until the user imports or clears them', () => {
    expect(isProvisionalLineup({}, 'tattoo-freeze@2027')).toBe(true)
    expect(isProvisionalLineup({}, 'brighton@2027')).toBe(true)
    expect(isProvisionalLineup({}, 'big-london@2026')).toBe(false)
    expect(isProvisionalLineup({ 'tattoo-freeze@2027': { entries: [], cleared: true } }, 'tattoo-freeze@2027')).toBe(false)
    expect(isProvisionalLineup({ 'tattoo-freeze@2027': { entries: [{ name: 'X', handle: 'x', note: '' }] } }, 'tattoo-freeze@2027')).toBe(false)
  })
})

describe('mergeLineupSeeds', () => {
  it('serves the shipped list when nothing has been imported', () => {
    expect(mergeLineupSeeds({}, 'big-london@2026').length).toBe(466)
  })

  it('adds an imported artist to the shipped list without duplicating it', () => {
    const stored = {
      'big-london@2026': {
        entries: [
          { name: 'Someone New', handle: 'someonenew', note: '' },
          { name: '666 Trinidad', handle: '666trinidad', note: 'Bonjour Tattoo Parlour, Booth 454' },
        ],
      },
    }
    const merged = mergeLineupSeeds(stored, 'big-london@2026')
    expect(merged.length).toBe(467)
    expect(merged.some((e) => e.handle === 'someonenew')).toBe(true)
  })

  it('lets an import correct a shipped entry rather than sitting alongside it', () => {
    const stored = {
      'big-london@2026': {
        entries: [{ name: '666 Trinidad', handle: '666trinidad', note: 'Moved, Booth 999' }],
      },
    }
    const merged = mergeLineupSeeds(stored, 'big-london@2026')
    expect(merged.length).toBe(466)
    expect(merged.find((e) => e.handle === '666trinidad').note).toBe('Moved, Booth 999')
  })

  it('upgrades a handle-less shipped entry in place when re-imported with a handle (#267)', () => {
    const brightonMerged = mergeLineupSeeds(
      { 'brighton@2027': { entries: [{ name: 'Chantay Blue', handle: 'chantaybluetattoo', note: '' }] } },
      'brighton@2027',
    )
    expect(brightonMerged).toHaveLength(359)
    expect(brightonMerged.filter((e) => e.name === 'Chantay Blue')).toEqual([
      { name: 'Chantay Blue', handle: 'chantaybluetattoo', note: 'Koxja tattoo, London' },
    ])

    const tfMerged = mergeLineupSeeds(
      { 'tattoo-freeze@2027': { entries: [{ name: 'Pam Green', handle: 'pamgreenink', note: '' }] } },
      'tattoo-freeze@2027',
    )
    expect(tfMerged).toHaveLength(135)
    expect(tfMerged.find((e) => e.name === 'Pam Green')).toEqual({
      name: 'Pam Green',
      handle: 'pamgreenink',
      note: 'ABH Tattooing',
    })
    expect(tfMerged.find((e) => e.name === 'Wayne Green')).toEqual({
      name: 'Wayne Green',
      handle: '',
      note: 'ABH Tattooing',
    })
  })

  it('stays cleared when the list has been cleared, rather than resurrecting the seed', () => {
    expect(mergeLineupSeeds({ 'big-london@2026': { entries: [], cleared: true } }, 'big-london@2026')).toEqual([])
  })

  it('returns imported entries for a convention with no shipped list', () => {
    const stored = { 'uk-tattoo-fest@2027': { entries: [{ name: 'X', handle: 'x', note: '' }] } }
    expect(mergeLineupSeeds(stored, 'uk-tattoo-fest@2027')).toHaveLength(1)
  })

  // Imports stored before #178 were keyed by show id alone, and were all for
  // the 2026 editions — the only ones the app knew about.
  it('reads an import stored under the bare show id as the 2026 edition', () => {
    const stored = {
      'big-london': { entries: [], cleared: true },
      'uk-tattoo-fest': { entries: [{ name: 'X', handle: 'x', note: '' }] },
    }
    expect(mergeLineupSeeds(stored, 'big-london@2026')).toEqual([])
    expect(mergeLineupSeeds(stored, 'uk-tattoo-fest@2026')).toHaveLength(1)
    expect(mergeLineupSeeds(stored, 'uk-tattoo-fest@2027')).toEqual([])
  })
})

// Floor plans belong to one edition, like line-ups (#178, #190): the 2026 plan
// is not where anyone stands in 2027.
describe('floorplanFor', () => {
  it('gives Big London 2026 its plan, with an entrance and the booth positions', () => {
    const plan = floorplanFor('big-london@2026')
    expect(Object.keys(plan.booths)).toHaveLength(398)
    expect(plan.entrance).toHaveLength(2)
    expect(plan.aspect).toBeCloseTo(4233 / 6400)
  })

  it('reads a bare show id as its 2026 edition', () => {
    expect(floorplanFor('big-london')).toBe(floorplanFor('big-london@2026'))
  })

  it('has no plan for an edition nobody has published one for', () => {
    expect(floorplanFor('big-london@2027')).toBeNull()
    expect(floorplanFor('brighton@2026')).toBeNull()
  })
})
