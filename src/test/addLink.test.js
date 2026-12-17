import { describe, it, expect } from 'vitest'
import { parseAddLink } from '../data/addLink'

const params = (q) => new URLSearchParams(q)

describe('parseAddLink (#310)', () => {
  it('returns null when the link carries no artist', () => {
    expect(parseAddLink(params('add=1'))).toBeNull()
    expect(parseAddLink(params(''))).toBeNull()
  })

  it('reads handle, name and tags', () => {
    expect(parseAddLink(params('add=1&handle=ien_levin&name=Ien%20Levin&tags=dark-illustrative,blackwork')))
      .toEqual({ handle: 'ien_levin', name: 'Ien Levin', tags: ['dark-illustrative', 'blackwork'] })
  })

  it('normalises the handle like everywhere else and drops one that is not a handle', () => {
    expect(parseAddLink(params('handle=@Mico.Tattoo'))).toEqual({ handle: 'mico.tattoo', name: '', tags: [] })
    expect(parseAddLink(params('handle=<script>&name=X'))).toEqual({ handle: '', name: 'X', tags: [] })
  })

  it('uses Quick Add\'s own handle rules: Instagram hosts only, no reserved paths (codex review)', () => {
    expect(parseAddLink(params('handle=https://fakeinstagram.com/someone'))).toBeNull()
    expect(parseAddLink(params('handle=reel'))).toBeNull()
    expect(parseAddLink(params('handle=https://www.instagram.com/Ien_Levin/')).handle).toBe('ien_levin')
  })

  it('keeps only the six style tags, once each', () => {
    expect(parseAddLink(params('handle=a1&tags=realism,javascript:alert(1),realism,neo-trad')).tags).toEqual(['realism'])
  })

  it('caps the name and strips control characters', () => {
    const long = 'n'.repeat(200)
    expect(parseAddLink(params(`handle=a1&name=${long}`)).name).toHaveLength(80)
    expect(parseAddLink(params('handle=a1&name=A%0AB%09C')).name).toBe('A B C')
  })

  it('returns null when nothing survives validation', () => {
    expect(parseAddLink(params('handle=!!!&tags=nope'))).toBeNull()
  })
})
