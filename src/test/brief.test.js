import { describe, it, expect } from 'vitest'
import { IDEA_STATUSES } from '../data/brief'

describe('IDEA_STATUSES', () => {
  it('contains idea, booked, done', () => {
    const keys = IDEA_STATUSES.map((s) => s.value)
    expect(keys).toContain('idea')
    expect(keys).toContain('booked')
    expect(keys).toContain('done')
  })

  it('each status has a value and label', () => {
    IDEA_STATUSES.forEach((s) => {
      expect(s.value).toBeTruthy()
      expect(s.label).toBeTruthy()
    })
  })
})
