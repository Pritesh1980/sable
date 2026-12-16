import { describe, it, expect } from 'vitest'
import {
  PATTERN_THRESHOLDS,
  MIN_PATTERN_CANDIDATES,
  MIN_GROUP_SIZE,
  MAX_PATTERN_CANDIDATES,
  patternCandidates,
  suggestPhotoGroups,
} from '../data/photoPatterns'
import { refIdentity } from '../data/imageRef'

const rec = (n, extra = {}) => ({ id: `p${n}`, image: { key: `user/p${n}.jpg` }, addedAt: n, ...extra })
const unit = (x, y, z) => {
  const n = Math.hypot(x, y, z)
  return [x / n, y / n, z / n]
}
const lookup = (map) => (image) => map[image.key] ?? null
const T = { threshold: 0.9 }

function world() {
  const photos = []
  const map = {}
  const add = (n, v) => {
    const r = rec(n)
    photos.push(r)
    map[r.image.key] = v
  }
  ;[1, 2, 3, 4].forEach((n, i) => add(n, unit(1, 0.02 * i, 0)))
  ;[5, 6, 7].forEach((n, i) => add(n, unit(0, 1, 0.02 * i)))
  add(8, unit(0, 0, 1))
  return { photos, map }
}

describe('constants', () => {
  it('exposes the agreed limits', () => {
    expect(MIN_PATTERN_CANDIDATES).toBe(6)
    expect(MIN_GROUP_SIZE).toBe(3)
    expect(MAX_PATTERN_CANDIDATES).toBe(300)
    expect(PATTERN_THRESHOLDS.tighter).toBeGreaterThan(PATTERN_THRESHOLDS.default)
    expect(PATTERN_THRESHOLDS.default).toBeGreaterThan(PATTERN_THRESHOLDS.broader)
  })
})

describe('suggestPhotoGroups', () => {
  it('finds two clusters and leaves the outlier out', () => {
    const { photos, map } = world()
    const res = suggestPhotoGroups(photos, lookup(map), T)
    expect(res.tooFew).toBe(false)
    expect(res.groups.map((g) => g.photos.length)).toEqual([4, 3])
    const all = res.groups.flatMap((g) => g.photos.map((p) => p.id))
    expect(all).not.toContain('p8')
  })

  it('drops a 2-photo cluster', () => {
    const { photos, map } = world()
    const fewer = photos.filter((p) => p.id !== 'p7')
    const res = suggestPhotoGroups(fewer, lookup(map), T)
    expect(res.groups.map((g) => g.photos.length)).toEqual([4])
  })

  it('reports tooFew with five indexed photos', () => {
    const { photos, map } = world()
    const res = suggestPhotoGroups(photos.slice(0, 5), lookup(map), T)
    expect(res).toMatchObject({ tooFew: true, groups: [] })
  })

  it('counts unindexed photos and keeps them out of groups', () => {
    const { photos, map } = world()
    const extra = [rec(20), rec(21)]
    const res = suggestPhotoGroups([...photos, ...extra], lookup(map), T)
    expect(res.unindexed).toBe(2)
    const all = res.groups.flatMap((g) => g.photos.map((p) => p.id))
    expect(all).not.toContain('p20')
    expect(res.groups.map((g) => g.photos.length)).toEqual([4, 3])
  })

  it('is independent of input order, with a stable key', () => {
    const { photos, map } = world()
    const a = suggestPhotoGroups(photos, lookup(map), T)
    const b = suggestPhotoGroups([...photos].reverse(), lookup(map), T)
    const shape = (r) => r.groups.map((g) => [g.key, g.photos.map((p) => p.id)])
    expect(shape(b)).toEqual(shape(a))
    const g = a.groups[0]
    expect(g.key).toBe(
      g.photos
        .map((p) => refIdentity(p.image))
        .sort()
        .join('|'),
    )
  })

  it('puts the photo closest to the group mean first', () => {
    const photos = [1, 2, 3, 4, 5, 6].map((n) => rec(n))
    const map = {
      'user/p1.jpg': unit(1, 0.1, 0),
      'user/p2.jpg': unit(1, -0.1, 0),
      'user/p3.jpg': unit(1, 0, 0),
      'user/p4.jpg': unit(0, 0, 1),
      'user/p5.jpg': unit(0, 1, 0),
      'user/p6.jpg': unit(0, -1, 0),
    }
    const res = suggestPhotoGroups(photos, lookup(map), { threshold: 0.9 })
    expect(res.groups).toHaveLength(1)
    expect(res.groups[0].photos[0].id).toBe('p3')
    expect(res.groups[0].cohesion).toBeGreaterThan(0.9)
  })

  it('never makes a bigger group at a higher threshold', () => {
    const { photos, map } = world()
    const size = (t) =>
      Math.max(0, ...suggestPhotoGroups(photos, lookup(map), { threshold: t }).groups.map((g) => g.photos.length))
    expect(size(0.999)).toBeLessThanOrEqual(size(0.5))
    expect(size(0.9999)).toBeLessThanOrEqual(size(0.9))
  })

  it('groups photos that share one artist', () => {
    const photos = [1, 2, 3, 4, 5, 6].map((n) => rec(n, { artistId: 'a1' }))
    const map = {}
    photos.forEach((p, i) => {
      map[p.image.key] = i < 4 ? unit(1, 0.01 * i, 0) : unit(0, 1, 0.5 * i)
    })
    const res = suggestPhotoGroups(photos, lookup(map), T)
    expect(res.groups[0].photos).toHaveLength(4)
  })
})

describe('patternCandidates', () => {
  it('drops favourites on a board or in an idea, newest first', () => {
    const favs = [rec(1), rec(2), rec(3), rec(4)]
    const boards = [{ id: 'b', photos: [{ id: 'x', image: favs[0].image, addedAt: 1 }] }]
    const ideas = [{ id: 'i', images: [{ key: 'user/p2.jpg', note: '' }] }]
    const out = patternCandidates(favs, boards, ideas)
    expect(out.map((p) => p.id)).toEqual(['p4', 'p3'])
  })

  it('caps at 300 most recent', () => {
    const favs = Array.from({ length: 305 }, (_, i) => rec(i + 1))
    const out = patternCandidates(favs, [], [])
    expect(out).toHaveLength(300)
    expect(out[0].id).toBe('p305')
    expect(out[299].id).toBe('p6')
  })
})
