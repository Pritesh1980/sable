import { afterEach, describe, expect, it } from 'vitest'
import {
  appendWallPhotoToIdea,
  buildLibraryPhotoItems,
  boardPhotoItems,
  buildPhotosIdeaDraft,
  buildWallIdeaDraft,
  canUseInIdea,
  filterLibraryPhotoItems,
  ideaContainsWallPhoto,
  wallIdeaDefaultNote,
  wallIdeaImageRef,
} from '../data/wallIdeas'
import { clearBlobUrls, registerBlobUrl } from '../data/blobUrls'

afterEach(() => {
  clearBlobUrls()
})

describe('wallIdeaImageRef & canUseInIdea', () => {
  it('keeps stored blob keys and static paths without duplicating bytes', () => {
    expect(wallIdeaImageRef({ key: 'user/u1/artists/mora/1.jpg', addedAt: '2026-10-01T00:00:00.000Z' }))
      .toEqual({ key: 'user/u1/artists/mora/1.jpg' })
    expect(wallIdeaImageRef('images/demo/mora.blackfern/fern-1.webp'))
      .toEqual({ url: 'images/demo/mora.blackfern/fern-1.webp' })
    expect(wallIdeaImageRef({ url: 'https://example.com/ink.jpg' }))
      .toEqual({ url: 'https://example.com/ink.jpg' })
    expect(canUseInIdea({ image: { key: 'user/u1/artists/mora/1.jpg' } })).toBe(true)
  })

  it('recovers a blob key from a registered display URL', () => {
    registerBlobUrl('user/u1/saved/s1/a.jpg', 'blob:resolved-a')
    expect(wallIdeaImageRef({ url: 'blob:resolved-a' })).toEqual({ key: 'user/u1/saved/s1/a.jpg' })
  })

  it('rejects transient data:, unmapped blob:, and storage URLs', () => {
    expect(wallIdeaImageRef('data:image/png;base64,abc')).toBeNull()
    expect(wallIdeaImageRef('blob:unsaved')).toBeNull()
    expect(wallIdeaImageRef('https://x.supabase.co/storage/v1/object/sign/bucket/foo.jpg')).toBeNull()
    expect(wallIdeaImageRef(null)).toBeNull()
    expect(canUseInIdea({ image: 'blob:unsaved' })).toBe(false)
  })
})

describe('wallIdeaDefaultNote', () => {
  it('uses handle provenance for attributed photos and saved note for saved photos', () => {
    expect(wallIdeaDefaultNote({ artistId: 'mora', handle: 'mora.blackfern', artistName: 'Mora Vane' }))
      .toBe('From @mora.blackfern')
    expect(wallIdeaDefaultNote({ artistId: 'mora', artistName: 'Mora Vane' }))
      .toBe('From Mora Vane')
    expect(wallIdeaDefaultNote({ artistId: null, savedId: 's1', artistName: 'No artist yet', note: 'Crisp pepper shading' }))
      .toBe('Crisp pepper shading')
    expect(wallIdeaDefaultNote({ artistId: null, savedId: 's2', artistName: 'No artist yet' }))
      .toBe('')
  })
})

describe('buildWallIdeaDraft', () => {
  it('prefills an idea draft from an artist photo with styles and linked artist', () => {
    const item = {
      artistId: 'mora',
      artistName: 'Mora Vane',
      handle: 'mora.blackfern',
      styles: ['fine-line', 'botanical-ignored', 'blackwork'],
      image: { key: 'user/u1/artists/mora/1.jpg' },
    }
    expect(buildWallIdeaDraft(item, { id: 'idea-99' })).toEqual({
      id: 'idea-99',
      title: '',
      description: '',
      status: 'idea',
      placement: '',
      tags: ['fine-line', 'blackwork'],
      linkedArtists: ['mora'],
      images: [{ key: 'user/u1/artists/mora/1.jpg', note: 'From @mora.blackfern' }],
    })
  })

  it('respects linkArtist=false, custom notes, and unattributed saved photos', () => {
    const savedItem = {
      artistId: null,
      savedId: 's1',
      artistName: 'No artist yet',
      styles: [],
      note: 'Elbow web motif',
      image: 'images/demo/saved.webp',
    }
    expect(buildWallIdeaDraft(savedItem, { linkArtist: true })).toEqual({
      title: '',
      description: '',
      status: 'idea',
      placement: '',
      tags: [],
      linkedArtists: [],
      images: [{ url: 'images/demo/saved.webp', note: 'Elbow web motif' }],
    })

    const artistItem = {
      artistId: 'mora',
      handle: 'mora.blackfern',
      styles: ['fine-line'],
      image: { key: 'user/u1/artists/mora/1.jpg' },
    }
    expect(buildWallIdeaDraft(artistItem, { note: 'Custom note', linkArtist: false })).toMatchObject({
      linkedArtists: [],
      images: [{ key: 'user/u1/artists/mora/1.jpg', note: 'Custom note' }],
    })
  })

  it('returns null when the image is transient', () => {
    expect(buildWallIdeaDraft({ artistId: 'mora', image: 'blob:unsaved' })).toBeNull()
  })
})

describe('appendWallPhotoToIdea', () => {
  it('appends the stored ref, preserves existing crop/markup, and optionally links the artist without duplicates', () => {
    const ideas = [
      {
        id: 'i1',
        title: 'Forearm fern',
        description: 'Fine leaves',
        images: [{ key: 'user/u1/ideas/i1/a.jpg', note: 'Existing', briefCrop: { x: 0.2, y: 0.5, zoom: 1.5 } }],
        linkedArtists: ['vesper'],
        tags: ['fine-line'],
        status: 'idea',
      },
      { id: 'i2', title: 'Other', images: [], linkedArtists: [] },
    ]
    const item = {
      artistId: 'mora',
      handle: 'mora.blackfern',
      image: { key: 'user/u1/artists/mora/1.jpg' },
    }

    const updated = appendWallPhotoToIdea(ideas, 'i1', item, { linkArtist: true })
    expect(updated[0]).toEqual({
      ...ideas[0],
      images: [
        ideas[0].images[0],
        { key: 'user/u1/artists/mora/1.jpg', note: 'From @mora.blackfern' },
      ],
      linkedArtists: ['vesper', 'mora'],
    })
    expect(updated[1]).toBe(ideas[1])

    // Does not duplicate the same photo if already in the idea (still links unlinked artist)
    const duplicate = appendWallPhotoToIdea(updated, 'i1', item, { note: 'Duplicate attempt', linkArtist: true })
    expect(duplicate[0].images).toEqual(updated[0].images)

    // Appends a second distinct photo without duplicating linkedArtists
    const secondItem = { ...item, image: { key: 'user/u1/artists/mora/2.jpg' } }
    const again = appendWallPhotoToIdea(updated, 'i1', secondItem, { note: 'Second angle', linkArtist: true })
    expect(again[0].linkedArtists).toEqual(['vesper', 'mora'])
    expect(again[0].images).toHaveLength(3)
  })

  it('detects existing photos in an idea using canonical identity (including mapped blob URLs)', () => {
    registerBlobUrl('user/u1/artists/mora/1.jpg', 'blob:mora-1')
    const idea = { id: 'i1', images: [{ key: 'user/u1/artists/mora/1.jpg' }] }
    expect(ideaContainsWallPhoto(idea, { image: { url: 'blob:mora-1' } })).toBe(true)
    expect(ideaContainsWallPhoto(idea, { image: { key: 'user/u1/artists/mora/2.jpg' } })).toBe(false)
    expect(ideaContainsWallPhoto(idea, { image: 'blob:unsaved' })).toBe(false)
  })

  it('returns original ideas unchanged when target idea is missing or image is un-storable', () => {
    const ideas = [{ id: 'i1', title: 'Test', images: [], linkedArtists: [] }]
    expect(appendWallPhotoToIdea(ideas, 'missing', { image: 'images/demo/a.webp' })).toBe(ideas)
    expect(appendWallPhotoToIdea(ideas, 'i1', { image: 'blob:temp' })).toBe(ideas)
  })
})

describe('buildLibraryPhotoItems & filterLibraryPhotoItems', () => {
  const artists = [
    { id: 'b', rank: 2, name: 'Beta Ink', handle: 'betaink', tags: ['blackwork'], images: ['images/demo/b1.webp'] },
    {
      id: 'a',
      rank: 1,
      name: 'Alpha Studio',
      handle: 'alpha.tat',
      tags: ['fine-line', 'surrealism'],
      images: [{ key: 'user/u1/artists/a/1.jpg' }, 'data:image/png;base64,transient'],
    },
  ]
  const saved = [
    { id: 's1', image: { key: 'user/u1/saved/s1/1.jpg' }, note: 'Moth collarbone reference', addedAt: '2026-10-05T00:00:00.000Z' },
    // Duplicate of artist photo — should deduplicate in favour of artist entry
    { id: 's2', image: 'images/demo/b1.webp', note: 'Dup', addedAt: '2026-10-06T00:00:00.000Z' },
  ]
  const favourites = [
    { id: 'f1', image: { key: 'user/u1/saved/s1/1.jpg' } },
    { id: 'f2', image: { key: 'user/u1/artists/a/1.jpg' } },
  ]

  it('builds deduplicated library items sorted by rank with favourites and already-in-idea flags', () => {
    const items = buildLibraryPhotoItems({
      artists,
      saved,
      favourites,
      existingImages: [{ key: 'user/u1/artists/a/1.jpg', note: 'Already here' }],
    })

    expect(items.map((i) => ({ id: i.id, artistId: i.artistId, isFavourite: i.isFavourite, alreadyInIdea: i.alreadyInIdea }))).toEqual([
      { id: 'key:user/u1/artists/a/1.jpg', artistId: 'a', isFavourite: true, alreadyInIdea: true },
      { id: 'path:/images/demo/b1.webp', artistId: 'b', isFavourite: false, alreadyInIdea: false },
      { id: 'key:user/u1/saved/s1/1.jpg', artistId: null, isFavourite: true, alreadyInIdea: false },
    ])
    expect(items[0].defaultNote).toBe('From @alpha.tat')
    expect(items[2].defaultNote).toBe('Moth collarbone reference')
  })

  it('filters by favourites tab and search query across name, handle, styles, and note', () => {
    const items = buildLibraryPhotoItems({ artists, saved, favourites })
    expect(filterLibraryPhotoItems(items, { tab: 'favourites' })).toHaveLength(2)
    expect(filterLibraryPhotoItems(items, { tab: 'favourites', query: '@alpha' })).toHaveLength(1)
    expect(filterLibraryPhotoItems(items, { tab: 'all', query: 'blackwork' }).map((i) => i.artistId)).toEqual(['b'])
    expect(filterLibraryPhotoItems(items, { tab: 'all', query: 'collarbone' }).map((i) => i.savedId)).toEqual(['s1'])
  })

  it('canonicalizes mapped blob display URLs across favourites, duplicates, and existing idea images, and assigns per-group photo numbers', () => {
    registerBlobUrl('user/u1/artists/a/2.jpg', 'blob:alpha-2')
    const items = buildLibraryPhotoItems({
      artists: [
        {
          id: 'a',
          rank: 1,
          name: 'Alpha Studio',
          handle: 'alpha.tat',
          tags: ['fine-line'],
          images: [{ key: 'user/u1/artists/a/1.jpg' }, { url: 'blob:alpha-2' }],
        },
      ],
      saved: [
        { id: 's1', image: { key: 'user/u1/saved/s1/1.jpg' }, note: 'Moth', addedAt: '2026-10-05T00:00:00.000Z' },
        { id: 's2', image: { url: 'blob:alpha-2' }, note: 'Duplicate mapped display URL', addedAt: '2026-10-06T00:00:00.000Z' },
      ],
      favourites: [{ id: 'f1', image: { url: 'blob:alpha-2' } }],
      existingImages: [{ url: 'blob:alpha-2', note: 'Already added via mapped blob URL' }],
    })

    expect(items.map((i) => ({ id: i.id, photoNumber: i.photoNumber, isFavourite: i.isFavourite, alreadyInIdea: i.alreadyInIdea }))).toEqual([
      { id: 'key:user/u1/artists/a/1.jpg', photoNumber: 1, isFavourite: false, alreadyInIdea: false },
      { id: 'key:user/u1/artists/a/2.jpg', photoNumber: 2, isFavourite: true, alreadyInIdea: true },
      { id: 'key:user/u1/saved/s1/1.jpg', photoNumber: 1, isFavourite: false, alreadyInIdea: false },
    ])
  })
})

describe('buildPhotosIdeaDraft', () => {
  const a = { image: { key: 'user/u1/a.jpg' }, styles: ['blackwork'], artistId: 'a1', handle: 'ash' }
  const b = { image: { key: 'user/u1/b.jpg' }, styles: ['blackwork', 'fine-line', 'bogus'], artistId: 'a2', handle: 'bo' }

  it('unions tags and artists, with default notes', () => {
    const draft = buildPhotosIdeaDraft([a, b, { ...a, image: { key: 'user/u1/c.jpg' } }], { id: 'i1' })
    expect(draft.id).toBe('i1')
    expect(draft.tags).toEqual(['blackwork', 'fine-line'])
    expect(draft.linkedArtists).toEqual(['a1', 'a2'])
    expect(draft.images[0]).toEqual({ key: 'user/u1/a.jpg', note: 'From @ash' })
  })

  it('uses the saved note for saved items', () => {
    const draft = buildPhotosIdeaDraft([{ image: { key: 'user/u1/s.jpg' }, savedId: 's1', note: ' mine ' }])
    expect(draft.images[0].note).toBe('mine')
  })

  it('dedupes by identity', () => {
    expect(buildPhotosIdeaDraft([a, { ...a }]).images).toHaveLength(1)
  })

  it('returns null when nothing is storable', () => {
    expect(buildPhotosIdeaDraft([{ image: 'data:image/png;base64,AAAA' }])).toBeNull()
    expect(buildPhotosIdeaDraft([])).toBeNull()
  })
})

describe('boardPhotoItems', () => {
  it('maps to wall items and falls back for missing ones', () => {
    const wall = [{ image: { key: 'user/u1/a.jpg', addedAt: 'x' }, styles: ['blackwork'], artistId: 'a1' }]
    const board = { photos: [
      { id: 'p1', image: { key: 'user/u1/a.jpg' }, addedAt: '2026-01-01' },
      { id: 'p2', image: { key: 'user/u1/gone.jpg' }, addedAt: '2026-01-02' },
    ] }
    const items = boardPhotoItems(board, wall)
    expect(items[0]).toBe(wall[0])
    expect(items[1]).toEqual({ image: { key: 'user/u1/gone.jpg' }, styles: [], artistId: null })
    expect(boardPhotoItems({}, wall)).toEqual([])
  })
})
