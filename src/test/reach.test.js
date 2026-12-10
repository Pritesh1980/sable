import { describe, it, expect } from 'vitest'
import { artistReach, reachOptions } from '../data/reach'
import { mergeConventionOverrides, editionKey } from '../data/conventions'

// Fixed "now" between Big London 2026 (4–6 Sep) and UK Tattoo Fest 2027 (13–14 Mar).
const NOW = new Date(2026, 11, 9)
const TODAY = '2026-12-09'

const artist = (over = {}) => ({ id: 'a1', handle: 'a1', tags: [], ...over })

describe('artistReach — studio', () => {
  it('gives a confirmed studio its city and miles from Milton Keynes', () => {
    const reach = artistReach(artist({ studio: 'no-regrets-bristol' }), { today: TODAY, conventions: [] })
    expect(reach.studio).toEqual({ id: 'no-regrets-bristol', name: 'No Regrets Bristol', city: 'Bristol', distanceMiles: 80 })
  })

  it('shows nothing for no studio, an unknown id, or a TBC studio', () => {
    for (const studio of [null, undefined, '', 'no-such-studio', 'straight-line', 'fatfugu']) {
      expect(artistReach(artist({ studio }), { today: TODAY, conventions: [] }).studio).toBeNull()
    }
  })
})

describe('artistReach — guest spots', () => {
  const spot = (over) => ({ id: over.city, studio: '', source: '', notes: '', ...over })

  it('picks the soonest upcoming nearby spot, dropping past ones', () => {
    const a = artist({ guestSpots: [
      spot({ city: 'Bristol', startDate: '2027-01-20', endDate: '2027-01-22' }),
      spot({ city: 'London', startDate: '2026-11-01', endDate: '2026-11-03' }), // over
      spot({ city: 'Birmingham', startDate: '2027-01-05', endDate: '2027-01-06' }),
    ] })
    const reach = artistReach(a, { today: TODAY, conventions: [] })
    expect(reach.guestSpot).toMatchObject({ city: 'Birmingham', startDate: '2027-01-05', dates: '5–6 Jan 2027' })
    expect(reach.guestSpot.distanceMiles).toEqual(expect.any(Number))
  })

  it('keeps a spot already under way', () => {
    const a = artist({ guestSpots: [spot({ city: 'London', startDate: '2026-12-08', endDate: '2026-12-12' })] })
    expect(artistReach(a, { today: TODAY, conventions: [] }).guestSpot?.city).toBe('London')
  })

  it('respects the nearby radius and leaves out unknown cities', () => {
    const a = artist({ guestSpots: [
      spot({ city: 'Cardiff', startDate: '2027-01-02', endDate: '2027-01-02' }),
      spot({ city: 'Atlantis', startDate: '2027-01-01', endDate: '2027-01-01' }),
    ] })
    expect(artistReach(a, { today: TODAY, conventions: [], radiusMiles: 50 }).guestSpot).toBeNull()
    expect(artistReach(a, { today: TODAY, conventions: [], radiusMiles: 150 }).guestSpot?.city).toBe('Cardiff')
  })
})

describe('artistReach — conventions', () => {
  it('reads attendance through the user overrides, not just the seed', () => {
    const none = artistReach(artist(), { today: TODAY, conventions: mergeConventionOverrides({}, NOW) })
    expect(none.convention).toBeNull()

    const overrides = { [editionKey('uk-tattoo-fest', 2027)]: ['a1'] }
    const reach = artistReach(artist(), { today: TODAY, conventions: mergeConventionOverrides(overrides, NOW), now: NOW })
    expect(reach.convention).toMatchObject({
      id: 'uk-tattoo-fest', year: 2027, name: 'UK Tattoo Fest', dates: '13–14 March 2027', distanceMiles: 0,
    })
  })

  it('an override that removes a seeded artist wins', () => {
    const merged = mergeConventionOverrides({}, NOW).map((c) => ({
      ...c,
      editions: c.editions.map((e) => ({ ...e, attendingArtistIds: c.id === 'uk-tattoo-fest' ? ['a1'] : [] })),
    }))
    expect(artistReach(artist(), { today: TODAY, conventions: merged, now: NOW }).convention?.id).toBe('uk-tattoo-fest')
    // Same show, but the user's toggle took them off the 2027 list.
    const overridden = mergeConventionOverrides({ [editionKey('uk-tattoo-fest', 2027)]: [] }, NOW)
    expect(artistReach(artist(), { today: TODAY, conventions: overridden, now: NOW }).convention).toBeNull()
  })

  it('never offers an edition that is over', () => {
    const overrides = { [editionKey('big-london', 2026)]: ['a1'] }
    const reach = artistReach(artist(), { today: TODAY, conventions: mergeConventionOverrides(overrides, NOW), now: NOW })
    expect(reach.convention).toBeNull()
  })

  it('picks the soonest of several, a TBC edition after a dated one in the same month', () => {
    const show = (id, distanceMiles, editions) => ({ id, name: id, distanceMiles, editions })
    const conventions = [
      show('later', 10, [{ year: 2027, key: 'later@2027', dates: 'June 2027 (TBC)', startDate: null, endDate: null, endMonth: '2027-06', attendingArtistIds: ['a1'] }]),
      show('sooner', 20, [{ year: 2027, key: 'sooner@2027', dates: '6–7 February 2027', startDate: '2027-02-06', endDate: '2027-02-07', attendingArtistIds: ['a1'] }]),
      show('tbc-feb', 5, [{ year: 2027, key: 'tbc-feb@2027', dates: 'February 2027 (TBC)', startDate: null, endDate: null, endMonth: '2027-02', attendingArtistIds: ['a1'] }]),
    ]
    const reach = artistReach(artist(), { today: TODAY, conventions, now: NOW })
    expect(reach.convention).toMatchObject({ id: 'sooner', dates: '6–7 February 2027' })
    const without = conventions.filter((c) => c.id !== 'sooner')
    expect(artistReach(artist(), { today: TODAY, conventions: without, now: NOW }).convention.id).toBe('tbc-feb')
  })

  it('carries the unconfirmed flag through', () => {
    const conventions = [{ id: 'x', name: 'X', distanceMiles: 30, editions: [
      { year: 2027, key: 'x@2027', dates: '1–2 May 2027', startDate: '2027-05-01', endDate: '2027-05-02', unconfirmed: true, attendingArtistIds: ['a1'] },
    ] }]
    expect(artistReach(artist(), { today: TODAY, conventions, now: NOW }).convention.unconfirmed).toBe(true)
  })
})

describe('reachOptions', () => {
  it('lists dated ways in soonest-first order, then the studio', () => {
    const reach = {
      guestSpot: { city: 'Leeds', dates: '3 Mar 2027', startDate: '2027-03-03', distanceMiles: 140 },
      convention: { id: 'c', name: 'Show', dates: '6–7 February 2027', sortKey: '2027-02-06', distanceMiles: 20 },
      studio: { id: 's', name: 'Studio', city: 'London', distanceMiles: 55 },
    }
    expect(reachOptions(reach).map((o) => o.kind)).toEqual(['convention', 'guestSpot', 'studio'])
  })

  it('is empty when there is no way to reach them', () => {
    expect(reachOptions({ guestSpot: null, convention: null, studio: null })).toEqual([])
  })
})
