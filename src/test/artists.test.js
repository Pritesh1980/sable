import { describe, it, expect } from 'vitest'
import { DEFAULT_ARTISTS, DEFAULT_STUDIOS, STYLE_TAGS, createArtist, parseInstagramHandle } from '../data/artists'

describe('DEFAULT_ARTISTS data integrity', () => {
  it('has no tier field on any artist', () => {
    const withTier = DEFAULT_ARTISTS.filter((a) => 'tier' in a)
    expect(withTier).toHaveLength(0)
  })

  // Seed image paths are persisted and synced verbatim, so they must carry no
  // deploy base — not '/' and not '/sable/'. The base is applied at display
  // time by resolveAssetPath; a based path stored in a record would break the
  // moment the app moves to a different base.
  it('stores image paths base-relative, with no leading slash', () => {
    const based = DEFAULT_ARTISTS.flatMap((a) => a.images || []).filter((p) => p.startsWith('/'))
    expect(based).toEqual([])
  })

  it('has unique IDs', () => {
    const ids = DEFAULT_ARTISTS.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has unique ranks', () => {
    const ranks = DEFAULT_ARTISTS.map((a) => a.rank)
    expect(new Set(ranks).size).toBe(ranks.length)
  })

  it('has sequential ranks starting from 1', () => {
    const ranks = DEFAULT_ARTISTS.map((a) => a.rank).sort((a, b) => a - b)
    ranks.forEach((r, i) => expect(r).toBe(i + 1))
  })

  it('has 30 artists', () => {
    expect(DEFAULT_ARTISTS).toHaveLength(30)
  })

  it('every assigned studio ID exists in DEFAULT_STUDIOS', () => {
    const studioIds = new Set(DEFAULT_STUDIOS.map((s) => s.id))
    const invalid = DEFAULT_ARTISTS.filter((a) => a.studio !== null && !studioIds.has(a.studio))
    expect(invalid).toHaveLength(0)
  })

  it('every artist has required fields', () => {
    for (const a of DEFAULT_ARTISTS) {
      expect(a).toHaveProperty('id')
      expect(a).toHaveProperty('handle')
      expect(a).toHaveProperty('tags')
      expect(a).toHaveProperty('rank')
      expect(a).toHaveProperty('studio')
    }
  })

  it('every artist has a non-empty styleNote and styleDescriptor', () => {
    for (const a of DEFAULT_ARTISTS) {
      expect(typeof a.styleNote).toBe('string')
      expect(a.styleNote.trim().length).toBeGreaterThan(0)
      expect(typeof a.styleDescriptor).toBe('string')
      expect(a.styleDescriptor.trim().length).toBeGreaterThan(0)
    }
  })

  it('every artist tag is a known STYLE_TAG', () => {
    const valid = new Set(STYLE_TAGS)
    for (const a of DEFAULT_ARTISTS) {
      for (const tag of a.tags) expect(valid.has(tag)).toBe(true)
    }
  })
})

describe('DEFAULT_STUDIOS data integrity', () => {
  it('has unique IDs', () => {
    const ids = DEFAULT_STUDIOS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  // noregretsuk.com lapsed in 2026; the studios moved to noregrets.tattoo.
  it('links every No Regrets studio to its own page on the current site', () => {
    const urls = DEFAULT_STUDIOS.filter((s) => s.id.startsWith('no-regrets-')).map((s) => s.url)
    expect(urls).toHaveLength(6)
    for (const url of urls) expect(url).toMatch(/^https:\/\/noregrets\.tattoo\/uk\/[a-z-]+\/$/)
    expect(new Set(urls).size).toBe(urls.length)
  })
})

describe('createArtist', () => {
  const existing = [
    { id: 'zoia.ink', handle: 'zoia.ink', name: '', rank: 1 },
    { id: 'oscarakermo', handle: 'oscarakermo', name: 'Oscar Akermo', rank: 4 },
  ]

  it('creates an artist with defaults and rank after the current max', () => {
    const { generation, ...artist } = createArtist({ handle: 'new_artist', name: 'New Artist' }, existing)
    expect(typeof generation).toBe('string')
    expect(generation).not.toBe('')
    expect(artist).toEqual({
      id: 'new_artist',
      handle: 'new_artist',
      name: 'New Artist',
      tags: [],
      images: [],
      rank: 5,
      notes: '',
      studio: null,
    })
  })

  it('starts at rank 1 when the list is empty', () => {
    expect(createArtist({ handle: 'first', name: '' }, []).rank).toBe(1)
  })

  it('returns null for a duplicate handle, case-insensitively', () => {
    expect(createArtist({ handle: 'zoia.ink', name: '' }, existing)).toBeNull()
    expect(createArtist({ handle: 'OscarAkermo', name: '' }, existing)).toBeNull()
  })

  // #80: a re-add after delete must get a different identity even with the
  // exact same handle — this is what lets a stale save from before the
  // delete be rejected even though the id (handle) still matches.
  it('assigns a fresh generation every call, even for the same handle twice in a row', () => {
    const first = createArtist({ handle: 'zoia.ink', name: '' }, [])
    const second = createArtist({ handle: 'zoia.ink', name: '' }, []) // simulates delete then re-add
    expect(first.generation).not.toBe(second.generation)
    expect(first.id).toBe(second.id) // same handle → same id, by design
  })
})

describe('parseInstagramHandle', () => {
  it.each([
    'https://www.instagram.com/p/ABC123/',
    'https://www.instagram.com/reel/ABC123/',
    'https://www.instagram.com/stories/mora.blackfern/123/',
    'https://instagram.com.evil.invalid/mora.blackfern/',
    'https://evil.invalid/instagram.com/mora.blackfern/',
    'https://www.instagram.com/%ZZ/',
    'https://user:password@instagram.com/mora.blackfern/',
    'two handles',
    'a'.repeat(31),
  ])('rejects non-profile input %s', (input) => {
    expect(parseInstagramHandle(input)).toBe('')
  })
  it('strips @ and whitespace', () => {
    expect(parseInstagramHandle(' @zoia.ink ')).toBe('zoia.ink')
  })

  it('extracts the handle from a full Instagram URL', () => {
    expect(parseInstagramHandle('https://www.instagram.com/zoia.ink/?hl=en')).toBe('zoia.ink')
    expect(parseInstagramHandle('http://instagram.com/oscarakermo')).toBe('oscarakermo')
    expect(parseInstagramHandle('instagram.com/johndarktattoo_/')).toBe('johndarktattoo_')
  })

  it('passes a bare handle through', () => {
    expect(parseInstagramHandle('tattoo__amir')).toBe('tattoo__amir')
  })

  it('returns empty string for empty or junk input', () => {
    expect(parseInstagramHandle('')).toBe('')
    expect(parseInstagramHandle('   ')).toBe('')
    expect(parseInstagramHandle('https://www.instagram.com/')).toBe('')
  })
})

describe('createArtist with tags', () => {
  it('accepts optional tags, and writes no status (#220 D)', () => {
    const artist = createArtist(
      { handle: 'new_one', name: '', tags: ['blackwork', 'dark-fantasy'], status: 'shortlisted' },
      []
    )
    expect(artist.tags).toEqual(['blackwork', 'dark-fantasy'])
    expect(artist).not.toHaveProperty('status')
  })

  it('still defaults tags when omitted', () => {
    const artist = createArtist({ handle: 'plain', name: '' }, [])
    expect(artist.tags).toEqual([])
  })
})

// Adding from a line-up or the winners board says where you found the artist.
// That has to reach the record: it's what ArtistDetail shows under Notes.
describe('createArtist notes', () => {
  it('keeps the notes the draft carries', () => {
    const artist = createArtist({ handle: 'kubalizmus', name: '', notes: 'Spotted in the Brighton line-up.' }, [])
    expect(artist.notes).toBe('Spotted in the Brighton line-up.')
  })

  it('starts with empty notes when the draft has none', () => {
    expect(createArtist({ handle: 'plain', name: '' }, []).notes).toBe('')
  })
})
