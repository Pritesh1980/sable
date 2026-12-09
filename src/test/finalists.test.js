import { describe, it, expect } from 'vitest'
import { finalistsLink, finalistsFromParams, MAX_FINALISTS } from '../data/finalists'

const artists = [
  { id: 'a', handle: 'a', rank: 1, tags: ['blackwork'] },
  { id: 'b', handle: 'b', rank: 2, tags: ['blackwork', 'fine-line'] },
  { id: 'c', handle: 'c', rank: 3, tags: ['realism'] },
  { id: 'd', handle: 'd', rank: 4, tags: ['fine-line'] },
]
const idea = { id: 'i1', title: 'Moth', tags: ['blackwork', 'fine-line'], linkedArtists: ['c'] }
const params = (q) => new URLSearchParams(q.replace(/^[^?]*\?/, ''))

describe('finalistsLink', () => {
  it('carries the idea and the artists Plan shows, in order', () => {
    expect(finalistsLink('i 1', ['b', 'a'])).toBe('/gallery?view=compare&idea=i+1&artists=b%2Ca')
  })
  it('leaves artists out when there are none', () => {
    expect(finalistsLink('i1')).toBe('/gallery?view=compare&idea=i1')
  })
})

describe('finalistsFromParams', () => {
  it('is null outside compare, without an idea, or for an idea that has gone', () => {
    expect(finalistsFromParams(params('idea=i1'), [idea], artists)).toBeNull()
    expect(finalistsFromParams(params('view=compare'), [idea], artists)).toBeNull()
    expect(finalistsFromParams(params('view=compare&idea=nope'), [idea], artists)).toBeNull()
  })

  it('uses the artists in the link, in order, then any other linked artist', () => {
    const got = finalistsFromParams(params(finalistsLink('i1', ['b', 'd'])), [idea], artists)
    expect(got.idea).toBe(idea)
    expect(got.ids).toEqual(['b', 'd', 'c'])
  })

  it('drops unknown and repeated ids', () => {
    const got = finalistsFromParams(params('view=compare&idea=i1&artists=zz,b,b'), [idea], artists)
    expect(got.ids).toEqual(['b', 'c'])
  })

  it('falls back to Plan matching (linked first, then shared styles) without a list', () => {
    const got = finalistsFromParams(params('view=compare&idea=i1'), [idea], artists)
    expect(got.ids).toEqual(['c', 'b', 'a'])
  })

  it(`caps the list at ${MAX_FINALISTS}`, () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, handle: `x${i}`, tags: [] }))
    const ids = many.map((a) => a.id)
    const got = finalistsFromParams(params(finalistsLink('i1', ids)), [{ id: 'i1', tags: [] }], many)
    expect(got.ids).toHaveLength(MAX_FINALISTS)
  })
})
