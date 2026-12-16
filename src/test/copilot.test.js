import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  COPILOT_FLAG_KEY,
  readCopilotEnabled,
  saveCopilotEnabled,
} from '../data/copilotFlag'
import {
  MAX_TOOL_ROUNDS,
  NO_TOOL_DECLINE_MESSAGE,
  NOTHING_SENT_SUMMARY,
  SENT_SUMMARY,
  askCopilot,
  buildCitations,
  detectUnsupportedQuestion,
  executeCopilotTool,
  validateToolCall,
} from '../data/copilot'
import { GEMINI_TEXT_MODEL } from '../data/discovery'
import { DEFAULT_STUDIOS } from '../data/artists'
import { addDaysIso } from '../data/guestSpots'

const FIXED_NOW = new Date('2026-07-01T12:00:00Z')
const TODAY = '2026-07-01'

function sampleLibrary() {
  const artists = [
    {
      id: 'zoia',
      handle: 'zoia.ink',
      name: 'Zoia',
      rank: 1,
      tags: ['dark-illustrative', 'fine-line'],
      studio: 'no-regrets-london',
      notes: 'CANARY_ARTIST_NOTE',
      styleNote: 'CANARY_STYLE_NOTE',
      styleDescriptor: 'CANARY_STYLE_DESC',
      images: ['CANARY_ARTIST_PHOTO', { key: 'user/a/1.png', note: 'CANARY_PHOTO_NOTE' }],
      guestSpots: [
        {
          id: 'gs-1',
          city: 'London',
          studio: 'Hollow Ward',
          startDate: addDaysIso(TODAY, 14),
          endDate: addDaysIso(TODAY, 16),
          source: 'https://instagram.com/CANARY_SPOT_URL',
          notes: 'CANARY_SPOT_NOTE',
        },
        {
          id: 'gs-past',
          city: 'Birmingham',
          studio: 'Old Shop',
          startDate: addDaysIso(TODAY, -20),
          endDate: addDaysIso(TODAY, -19),
          notes: 'CANARY_PAST_SPOT_NOTE',
        },
        {
          id: 'gs-far',
          city: 'Lisbon',
          studio: 'Rua Ink',
          startDate: addDaysIso(TODAY, 10),
          endDate: addDaysIso(TODAY, 12),
          notes: 'CANARY_ABROAD_SPOT_NOTE',
        },
      ],
    },
    {
      id: 'mora',
      handle: 'mora.blackfern',
      name: 'Mora Vane',
      rank: 4,
      tags: ['fine-line'],
      studio: 'no-regrets-bristol',
      guestSpots: [
        {
          id: 'gs-2',
          city: 'Manchester',
          studio: 'Glasshouse',
          startDate: addDaysIso(TODAY, 30),
          endDate: addDaysIso(TODAY, 31),
        },
      ],
    },
    {
      id: 'carlos',
      handle: 'carl245tattoo',
      name: 'Carlos Valera',
      rank: 12,
      tags: ['realism', 'dark-fantasy'],
      studio: null,
      guestSpots: [],
    },
  ]

  const ideas = [
    {
      id: 'idea-1',
      title: 'Botanical forearm study',
      description: 'CANARY_IDEA_DESC',
      notes: 'CANARY_IDEA_NOTE',
      tags: ['dark-illustrative', 'fine-line'],
      placement: 'forearm',
      status: 'idea',
      linkedArtists: ['mora'],
      images: [{ url: 'CANARY_IDEA_PHOTO', note: 'CANARY_IDEA_PHOTO_NOTE' }],
      referenceImages: ['CANARY_REF_IMAGE'],
    },
    {
      id: 'idea-2',
      title: 'Marble titan sleeve',
      description: 'CANARY_IDEA_2_DESC',
      tags: ['realism'],
      placement: 'sleeve',
      status: 'booked',
      linkedArtists: [],
      images: [],
    },
  ]

  const conventions = [
    {
      id: 'big-london',
      name: 'Big London Tattoo Show',
      location: 'ExCeL London',
      summary: 'CANARY_CONV_SUMMARY',
      url: 'https://example.test/CANARY_CONV_URL',
      distanceMiles: 55,
      editions: [
        {
          year: 2026,
          key: 'big-london@2026',
          dates: '4–6 September 2026',
          startDate: '2026-09-04',
          endDate: '2026-09-06',
          endMonth: null,
          unconfirmed: false,
          attendingArtistIds: ['zoia'],
        },
        {
          year: 2025,
          key: 'big-london@2025',
          dates: '5–7 September 2025',
          startDate: '2025-09-05',
          endDate: '2025-09-07',
          endMonth: null,
          unconfirmed: false,
          attendingArtistIds: ['carlos'],
        },
      ],
    },
    {
      id: 'docks-liverpool',
      name: 'Liverpool Expo',
      location: 'Exhibition Centre',
      summary: 'CANARY_CONV_2_SUMMARY',
      distanceMiles: 175,
      editions: [
        {
          year: 2027,
          key: 'docks-liverpool@2027',
          dates: 'May 2027 (dates TBC)',
          startDate: null,
          endDate: null,
          endMonth: '2027-05',
          unconfirmed: false,
          attendingArtistIds: ['carlos'],
        },
      ],
    },
  ]

  const conventionLineups = {
    'big-london@2026': {
      cleared: true,
      entries: [
        { name: 'Mora Vane', handle: 'mora.blackfern', note: 'CANARY_LINEUP_NOTE' },
        { name: 'Guest Exhibitor', handle: 'guest_one', note: 'CANARY_LINEUP_SECRET_NOTE' },
      ],
    },
  }

  return { artists, ideas, conventions, conventionLineups, studios: DEFAULT_STUDIOS }
}

describe('copilotFlag', () => {
  beforeEach(() => localStorage.clear())

  it('defaults to false and toggles cleanly in localStorage', () => {
    expect(readCopilotEnabled()).toBe(false)
    saveCopilotEnabled(true)
    expect(localStorage.getItem(COPILOT_FLAG_KEY)).toBe('1')
    expect(readCopilotEnabled()).toBe(true)
    saveCopilotEnabled(false)
    expect(localStorage.getItem(COPILOT_FLAG_KEY)).toBeNull()
    expect(readCopilotEnabled()).toBe(false)
  })
})

describe('validateToolCall', () => {
  it('rejects unknown tools, non-plain objects, and unexpected keys', () => {
    expect(validateToolCall('delete_artist', {}).ok).toBe(false)
    expect(validateToolCall('list_artists', null).ok).toBe(false)
    expect(validateToolCall('list_artists', ['bad']).ok).toBe(false)
    expect(validateToolCall('list_artists', 'bad').ok).toBe(false)
    expect(validateToolCall('list_artists', { extraKey: 1 }).ok).toBe(false)
  })

  it('rejects out-of-range numbers, invalid enums, and bad dates', () => {
    expect(validateToolCall('list_artists', { tag: 'watercolor' }).ok).toBe(false)
    expect(validateToolCall('list_artists', { maxRank: 0 }).ok).toBe(false)
    expect(validateToolCall('list_artists', { maxRank: 1.5 }).ok).toBe(false)
    expect(validateToolCall('list_artists', { limit: 99 }).ok).toBe(false)
    expect(validateToolCall('list_artists', { query: 'x'.repeat(81) }).ok).toBe(false)

    expect(validateToolCall('list_ideas', { status: 'archived' }).ok).toBe(false)
    expect(validateToolCall('match_artists_for_idea', {}).ok).toBe(false)

    expect(validateToolCall('list_conventions', { maxDistanceMiles: -5 }).ok).toBe(false)
    expect(validateToolCall('list_conventions', { beforeDate: '2026-02-30' }).ok).toBe(false)
    expect(validateToolCall('list_conventions', { artistIds: Array(31).fill('a') }).ok).toBe(false)

    expect(validateToolCall('find_nearby_guest_spots', { days: 0 }).ok).toBe(false)
    expect(validateToolCall('search_convention_lineups', { conventionId: 'not-a-show' }).ok).toBe(false)
  })

  it('accepts valid read-only arguments', () => {
    expect(validateToolCall('list_artists', { tag: 'fine-line', maxRank: 5, limit: 10 })).toEqual({
      ok: true,
      args: { tag: 'fine-line', maxRank: 5, limit: 10 },
    })
    expect(validateToolCall('match_artists_for_idea', { ideaTitle: 'Botanical' })).toEqual({
      ok: true,
      args: { ideaTitle: 'Botanical' },
    })
  })
})

describe('executeCopilotTool', () => {
  it('lists and filters artists sorted by rank without notes or photos', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(lib.studios.map((s) => [s.id, s])),
      storedLineups: lib.conventionLineups,
      now: FIXED_NOW,
    }

    const res = executeCopilotTool('list_artists', { tag: 'fine-line', maxRank: 5 }, context)
    expect(res.payload.totalMatching).toBe(2)
    expect(res.payload.artists.map((a) => a.id)).toEqual(['zoia', 'mora'])
    expect(res.payload.artists[0]).toMatchObject({
      id: 'zoia',
      name: 'Zoia',
      handle: 'zoia.ink',
      rank: 1,
      studioName: 'No Regrets London',
      studioCity: 'London',
      studioDistanceMiles: 55,
    })
  })

  it('matches artists for an idea (linked first, then style overlap and rank)', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(lib.studios.map((s) => [s.id, s])),
      storedLineups: lib.conventionLineups,
      now: FIXED_NOW,
    }

    const res = executeCopilotTool('match_artists_for_idea', { ideaTitle: 'botanical' }, context)
    expect(res.payload.idea.id).toBe('idea-1')
    expect(res.payload.matches.map((m) => m.id)).toEqual(['mora', 'zoia'])
    expect(res.payload.matches[0].linked).toBe(true)

    const missing = executeCopilotTool('match_artists_for_idea', { ideaTitle: 'nonexistent' }, context)
    expect(missing.payload.error).toMatch(/No matching/i)
    expect(missing.payload.matches).toEqual([])
  })

  it('lists ideas filtered by title, tag, and status', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(),
      storedLineups: {},
      now: FIXED_NOW,
    }
    const res = executeCopilotTool('list_ideas', { status: 'booked' }, context)
    expect(res.payload.totalMatching).toBe(1)
    expect(res.payload.ideas[0]).toEqual({
      id: 'idea-2',
      title: 'Marble titan sleeve',
      tags: ['realism'],
      placement: 'sleeve',
      status: 'booked',
      linkedArtistIds: [],
    })
  })

  it('lists conventions with worth-the-trip verdict and saved attendees/lineup', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(lib.studios.map((s) => [s.id, s])),
      storedLineups: lib.conventionLineups,
      now: FIXED_NOW,
    }
    const res = executeCopilotTool('list_conventions', { maxDistanceMiles: 100 }, context)
    expect(res.payload.conventions).toHaveLength(1)
    const show = res.payload.conventions[0]
    expect(show.id).toBe('big-london')
    expect(show.year).toBe(2026)
    expect(show.worthTheTrip).toEqual({ verdict: 'go', label: 'Worth the trip' })
    expect(show.attendingArtists.map((a) => a.id)).toEqual(['zoia'])
    expect(show.lineupSavedArtists.map((a) => a.id)).toEqual(['mora'])

    const withPast = executeCopilotTool('list_conventions', { includePast: true, artistIds: ['carlos'] }, context)
    expect(withPast.payload.conventions.map((c) => c.editionKey)).toEqual(['big-london@2025', 'docks-liverpool@2027'])
  })

  it('finds upcoming guest spots within radius and excludes past or unknown-distance cities', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(),
      storedLineups: {},
      now: FIXED_NOW,
    }
    const within100 = executeCopilotTool('find_nearby_guest_spots', { maxDistanceMiles: 100 }, context)
    expect(within100.payload.guestSpots).toHaveLength(1)
    expect(within100.payload.guestSpots[0]).toMatchObject({
      artistId: 'zoia',
      city: 'London',
      distanceMiles: 55,
    })

    const within150 = executeCopilotTool('find_nearby_guest_spots', { maxDistanceMiles: 150 }, context)
    expect(within150.payload.guestSpots.map((s) => s.city)).toEqual(['London', 'Manchester'])
  })

  it('searches line-up name/handle only and strips line-up notes', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(),
      storedLineups: lib.conventionLineups,
      now: FIXED_NOW,
    }

    // Searching by hidden note must NOT match
    const byHiddenNote = executeCopilotTool('search_convention_lineups', {
      query: 'CANARY_LINEUP_SECRET_NOTE',
      savedOnly: false,
    }, context)
    expect(byHiddenNote.payload.matches).toEqual([])

    const savedHits = executeCopilotTool('search_convention_lineups', { query: 'mora' }, context)
    expect(savedHits.payload.matches).toHaveLength(1)
    expect(savedHits.payload.matches[0]).toMatchObject({
      showId: 'big-london',
      savedArtistId: 'mora',
      handle: 'mora.blackfern',
      rank: 4,
    })
  })

  it('never leaks any free-text notes, summaries, URLs, or photo refs in tool outputs', () => {
    const lib = sampleLibrary()
    const context = {
      ...lib,
      studiosById: new Map(lib.studios.map((s) => [s.id, s])),
      storedLineups: lib.conventionLineups,
      now: FIXED_NOW,
    }

    const outputs = [
      executeCopilotTool('list_artists', {}, context),
      executeCopilotTool('list_ideas', {}, context),
      executeCopilotTool('match_artists_for_idea', { ideaId: 'idea-1' }, context),
      executeCopilotTool('list_conventions', { includePast: true }, context),
      executeCopilotTool('find_nearby_guest_spots', { maxDistanceMiles: 500 }, context),
      executeCopilotTool('search_convention_lineups', { savedOnly: false, includePast: true }, context),
    ]
    const serialized = JSON.stringify(outputs)
    expect(serialized).not.toContain('CANARY_')
  })
})

describe('detectUnsupportedQuestion & buildCitations', () => {
  it('declines empty, mutation, photo, private-note, and external lookup requests', () => {
    expect(detectUnsupportedQuestion('')).toBeTruthy()
    expect(detectUnsupportedQuestion('Move Zoia to rank 1')).toBeTruthy()
    expect(detectUnsupportedQuestion('Can you delete my Botanical idea?')).toBeTruthy()
    expect(detectUnsupportedQuestion('Describe the photos on Zoia')).toBeTruthy()
    expect(detectUnsupportedQuestion('Search my notes for shading')).toBeTruthy()
    expect(detectUnsupportedQuestion('Who won at Big London?')).toBeTruthy()
  })

  it('allows valid read-only questions across artists, ideas, and shows', () => {
    expect(
      detectUnsupportedQuestion('Which top-ranked artists fit my Botanical idea and are at a nearby show or guest spot?')
    ).toBeNull()
    expect(detectUnsupportedQuestion('Show upcoming conventions within 100 miles')).toBeNull()
    expect(detectUnsupportedQuestion('Are any artists linked to Marble titan sleeve appearing soon?')).toBeNull()
  })

  it('builds deduplicated deep-link citations prioritizing records mentioned in answer text', () => {
    const citations = buildCitations(
      [
        {
          kind: 'artist',
          id: 'carlos',
          label: 'Carlos Valera',
          detail: '#12',
          to: '/gallery?artist=carlos',
          tokens: ['Carlos Valera'],
        },
        {
          kind: 'artist',
          id: 'zoia',
          label: 'Zoia',
          detail: '#1 · London',
          to: '/gallery?artist=zoia',
          tokens: ['Zoia'],
        },
        {
          kind: 'artist',
          id: 'zoia-dup',
          label: 'Zoia',
          detail: '#1 · London',
          to: '/gallery?artist=zoia',
          tokens: ['Zoia'],
        },
      ],
      'Zoia (#1) fits your idea.'
    )

    expect(citations).toHaveLength(2)
    expect(citations[0]).toEqual({
      kind: 'artist',
      id: 'zoia',
      label: 'Zoia',
      detail: '#1 · London',
      to: '/gallery?artist=zoia',
    })
  })
})

describe('askCopilot', () => {
  it('declines locally with zero fetch calls when the question is unsupported', async () => {
    const fetchMock = vi.fn()
    const reply = await askCopilot('SECRET_KEY', 'Delete artist Zoia', sampleLibrary(), {
      fetchImpl: fetchMock,
      now: FIXED_NOW,
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(reply.declined).toBe(true)
    expect(reply.sentToGemini).toBe(false)
    expect(reply.sentSummary).toBe(NOTHING_SENT_SUMMARY)
    expect(reply.citations).toEqual([])
  })

  it('runs multi-round function calling with x-goog-api-key header only and zero canary leakage', async () => {
    const lib = sampleLibrary()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  { functionCall: { name: 'match_artists_for_idea', args: { ideaTitle: 'Botanical' } } },
                  { functionCall: { name: 'list_artists', args: { badArg: true } } },
                ],
              },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      name: 'find_nearby_guest_spots',
                      args: { artistIds: ['zoia'], maxDistanceMiles: 100 },
                    },
                  },
                ],
              },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    text: 'Zoia (#1) fits Botanical forearm study and has a guest spot in London.',
                  },
                ],
              },
            },
          ],
        }),
      })

    const reply = await askCopilot(
      'SECRET_KEY',
      'Which top-ranked artists fit my Botanical idea and have a nearby guest spot?',
      lib,
      { fetchImpl: fetchMock, now: FIXED_NOW }
    )

    expect(fetchMock).toHaveBeenCalledTimes(3)
    for (const [url, opts] of fetchMock.mock.calls) {
      expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TEXT_MODEL}:generateContent`)
      expect(url).not.toContain('key=')
      expect(url).not.toContain('SECRET_KEY')
      expect(opts.headers['x-goog-api-key']).toBe('SECRET_KEY')
      expect(opts.body).not.toContain('CANARY_')
    }

    // Invalid arg from Gemini produced a structured tool error passed back in round 2
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body)
    const toolResponses = secondBody.contents[2].parts
    expect(toolResponses[1].functionResponse.response.error).toMatch(/Unexpected argument/)

    expect(reply.declined).toBe(false)
    expect(reply.sentToGemini).toBe(true)
    expect(reply.sentSummary).toBe(SENT_SUMMARY)
    expect(reply.model).toBe(GEMINI_TEXT_MODEL)
    expect(reply.toolCalls.map((t) => [t.name, t.ok])).toEqual([
      ['match_artists_for_idea', true],
      ['list_artists', false],
      ['find_nearby_guest_spots', true],
    ])
    expect(reply.citations.map((c) => c.to)).toContain('/gallery?artist=zoia#guest-spots')
    expect(reply.citations.map((c) => c.to)).toContain('/brief?idea=idea-1')
  })

  it('coerces a zero-tool-call Gemini response into a safe refusal', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'I guess @someone is in London.' }],
            },
          },
        ],
      }),
    })

    const reply = await askCopilot('SECRET_KEY', 'Which artists fit my vibe?', sampleLibrary(), {
      fetchImpl: fetchMock,
      now: FIXED_NOW,
    })

    expect(reply.declined).toBe(true)
    expect(reply.answer).toBe(NO_TOOL_DECLINE_MESSAGE)
    expect(reply.citations).toEqual([])
    expect(reply.sentToGemini).toBe(true)
  })

  it('caps runaway tool-call rounds cleanly', async () => {
    const loopResponse = {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ functionCall: { name: 'list_artists', args: { limit: 1 } } }],
            },
          },
        ],
      }),
    }
    const fetchMock = vi.fn().mockResolvedValue(loopResponse)

    const reply = await askCopilot('SECRET_KEY', 'List my top artists', sampleLibrary(), {
      fetchImpl: fetchMock,
      now: FIXED_NOW,
    })

    expect(fetchMock).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS)
    expect(reply.declined).toBe(true)
    expect(reply.toolCalls).toHaveLength(MAX_TOOL_ROUNDS)
  })
})
