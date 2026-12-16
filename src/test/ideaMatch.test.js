import { describe, it, expect } from 'vitest'
import { vectorLookup } from '../data/embeddings'
import { artistsForIdea, matchArtistsForIdea } from '../data/planning'
import {
  ideaPhotoVectors,
  visualScores,
  rankArtistsForIdeaPhotos,
  artistsForIdeaPhotos,
  VISUAL_WEIGHT,
} from '../data/ideaMatch'

// Three directions: "dot" (x), "line" (y), "shade" (z). Idea photos are blob
// keys, as stored; artist photos are static paths.
const vecs = {
  'path:/dot1.jpg': [1, 0, 0],
  'path:/dot2.jpg': [0.9, 0.1, 0],
  'path:/line1.jpg': [0, 1, 0],
  'path:/line2.jpg': [0.1, 0.9, 0.1],
  'path:/shade1.jpg': [0, 0, 1],
  'key:user/u1/idea-dot.jpg': [1, 0.05, 0],
  'key:user/u1/idea-line.jpg': [0, 1, 0.05],
}
const getVec = vectorLookup(new Map(Object.entries(vecs)))

const artists = [
  { id: 'dotty', rank: 3, tags: ['blackwork'], images: ['/line1.jpg', '/dot1.jpg', '/dot2.jpg'] },
  { id: 'liner', rank: 1, tags: ['fine-line'], images: ['/line1.jpg', '/line2.jpg'] },
  { id: 'shader', rank: 2, tags: ['realism'], images: ['/shade1.jpg'] },
  { id: 'blank', rank: 4, tags: ['fine-line'], images: ['/nothing.jpg'] }, // not indexed
]

const dotIdea = {
  id: 'i1',
  tags: ['fine-line'],
  images: [{ key: 'user/u1/idea-dot.jpg', note: '' }],
}

describe('ideaPhotoVectors', () => {
  it('looks idea photos up by their stored ref, skipping unindexed ones', () => {
    const idea = { images: [{ key: 'user/u1/idea-dot.jpg', note: 'x' }, { key: 'user/u1/missing.jpg', note: '' }] }
    expect(ideaPhotoVectors(idea, getVec)).toEqual([vecs['key:user/u1/idea-dot.jpg']])
  })

  it('is empty with no photos or no index', () => {
    expect(ideaPhotoVectors({ images: [] }, getVec)).toEqual([])
    expect(ideaPhotoVectors(dotIdea, null)).toEqual([])
  })
})

describe('visualScores', () => {
  it('scores every indexed artist and picks their closest photo', () => {
    const scores = visualScores([vecs['key:user/u1/idea-dot.jpg']], artists, getVec)
    expect([...scores.keys()].sort()).toEqual(['dotty', 'liner', 'shader'])
    expect(scores.get('dotty').closestImage).toBe('/dot1.jpg')
    expect(scores.get('dotty').similarity).toBeGreaterThan(scores.get('liner').similarity)
  })

  it('takes the closest photo over all idea photos', () => {
    const scores = visualScores(
      [vecs['key:user/u1/idea-dot.jpg'], vecs['key:user/u1/idea-line.jpg']],
      artists,
      getVec,
    )
    // Under the dot photo alone liner's closest is line2; the line photo wins.
    expect(scores.get('liner').closestImage).toBe('/line1.jpg')
  })
})

describe('rankArtistsForIdeaPhotos', () => {
  it('is exactly the tag ranking when the idea has no indexed photos', () => {
    const idea = { ...dotIdea, images: [] }
    expect(rankArtistsForIdeaPhotos(idea, artists, getVec)).toEqual(matchArtistsForIdea(idea, artists))
  })

  it('is exactly the tag ranking when there is no index', () => {
    expect(rankArtistsForIdeaPhotos(dotIdea, artists, null)).toEqual(matchArtistsForIdea(dotIdea, artists))
  })

  it('is exactly the tag ranking when no artist is indexed', () => {
    expect(rankArtistsForIdeaPhotos(dotIdea, artists, vectorLookup(new Map([['key:user/u1/idea-dot.jpg', [1, 0, 0]]]))))
      .toEqual(matchArtistsForIdea(dotIdea, artists))
  })

  it('is the tag ranking at weight 0, with the closest photo attached', () => {
    const ranked = rankArtistsForIdeaPhotos(dotIdea, artists, getVec, { weight: 0 })
    expect(ranked.map((m) => m.artist.id)).toEqual(matchArtistsForIdea(dotIdea, artists).map((m) => m.artist.id))
    expect(ranked.find((m) => m.artist.id === 'liner').closestImage).toBe('/line2.jpg')
  })

  it('lets a strong visual match outrank a shared tag at a high weight', () => {
    const ranked = rankArtistsForIdeaPhotos(dotIdea, artists, getVec, { weight: 10 })
    expect(ranked[0].artist.id).toBe('dotty')
    expect(ranked[0].overlap).toBe(0)
    expect(ranked[0].similarity).toBeGreaterThan(0.8)
  })

  it('never surfaces a visually below-average artist with no shared style', () => {
    const ranked = rankArtistsForIdeaPhotos(dotIdea, artists, getVec, { weight: 10 })
    expect(ranked.map((m) => m.artist.id)).not.toContain('shader')
  })

  it('ranks an idea with photos but no styles by the photos', () => {
    const idea = { ...dotIdea, tags: [] }
    const ranked = rankArtistsForIdeaPhotos(idea, artists, getVec)
    expect(ranked[0].artist.id).toBe('dotty')
  })

  // #295: the proxy eval peaked near 0.5 and was picked at the cautious end,
  // so by default the photos reorder artists within a style rather than
  // overruling one: a shared style beats one standard deviation of look.
  it('keeps a shared style ahead of a closer look by default', () => {
    const pair = [
      { id: 'tagged', rank: 2, tags: ['fine-line'], images: ['/line1.jpg'] },
      { id: 'looker', rank: 1, tags: ['realism'], images: ['/dot1.jpg'] },
    ]
    const ranked = rankArtistsForIdeaPhotos(dotIdea, pair, getVec)
    expect(ranked.map((m) => m.artist.id)).toEqual(['tagged', 'looker'])
  })

  it('defaults to the weight the eval chose', () => {
    expect(rankArtistsForIdeaPhotos(dotIdea, artists, getVec))
      .toEqual(rankArtistsForIdeaPhotos(dotIdea, artists, getVec, { weight: VISUAL_WEIGHT }))
  })
})

describe('clamping the visual part', () => {
  it('stops a far-looking artist losing points, so indexing never ranks them below an unindexed one', () => {
    const scored = (clamp) => rankArtistsForIdeaPhotos(dotIdea, artists, getVec, { weight: 10, clamp })
    const ids = (ms) => ms.map((m) => m.artist.id)
    expect(ids(scored(false)).indexOf('liner')).toBeGreaterThan(ids(scored(false)).indexOf('blank'))
    expect(ids(scored(true)).indexOf('liner')).toBeLessThan(ids(scored(true)).indexOf('blank'))
  })
})

describe('artistsForIdeaPhotos', () => {
  it('is exactly artistsForIdea without indexed photos', () => {
    const idea = { ...dotIdea, linkedArtists: ['shader'], images: [] }
    expect(artistsForIdeaPhotos(idea, artists, getVec)).toEqual(artistsForIdea(idea, artists))
    expect(artistsForIdeaPhotos(idea, artists, null)).toEqual(artistsForIdea(idea, artists))
  })

  it('keeps linked artists first and shows the closest photo only for artists closer than average', () => {
    const idea = { ...dotIdea, linkedArtists: ['shader'] }
    const rows = artistsForIdeaPhotos(idea, artists, getVec, 3, { weight: 10 })
    // An unindexed artist counts as visually average, so it outranks liner,
    // whose photos are far from the Idea's.
    expect(rows.map((r) => r.artist.id)).toEqual(['shader', 'dotty', 'blank'])
    expect(rows[0]).toMatchObject({ linked: true })
    expect(rows[0].closestImage).toBeUndefined() // shader looks nothing like the Idea
    expect(rows[1]).toMatchObject({ linked: false, closestImage: '/dot1.jpg', overlapTags: [], closeInLook: true })
    expect(rows[2].closeInLook).toBeUndefined()
  })

  it('leaves the photo out for an artist with no indexed photos', () => {
    const idea = { ...dotIdea, linkedArtists: ['blank'] }
    const rows = artistsForIdeaPhotos(idea, artists, getVec)
    expect(rows[0].artist.id).toBe('blank')
    expect(rows[0].closestImage).toBeUndefined()
  })
})
