import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

// #290: Plan ranks artists by an Idea's reference photos as well as its styles,
// reading the style index only. The model loads on a tap, never on open.
const index = new Map()
vi.mock('../data/styleIndex', () => ({
  loadVectors: vi.fn(async (sources) => {
    const out = new Map()
    for (const s of sources) for (const image of s.images || []) {
      const id = typeof image === 'string' ? `path:${image}` : `key:${image.key}`
      if (index.has(id)) out.set(id, index.get(id))
    }
    return out
  }),
  buildStyleIndex: vi.fn(async (sources) => {
    for (const s of sources) for (const image of s.images || []) {
      if (image.key) index.set(`key:${image.key}`, [1, 0, 0])
    }
  }),
}))
vi.mock('../data/embedder', () => ({
  EMBEDDING_MODEL_ID: 'test',
  getEmbedder: vi.fn(() => { throw new Error('model must not load on open') }),
  getTextEmbedder: vi.fn(() => { throw new Error('model must not load on open') }),
}))

const { default: Plan } = await import('../pages/Plan')
const { buildStyleIndex } = await import('../data/styleIndex')
const { getEmbedder } = await import('../data/embedder')

const artists = [
  { id: 'liner', handle: 'liner', name: 'Liner', tags: ['fine-line'], images: ['/line1.jpg', '/line2.jpg'], rank: 1 },
  { id: 'dotty', handle: 'dotty', name: 'Dotty', tags: ['blackwork', 'fine-line'], images: ['/line1.jpg', '/dot1.jpg'], rank: 2 },
  { id: 'shader', handle: 'shader', name: 'Shader', tags: ['realism'], images: ['/shade1.jpg'], rank: 3 },
]
const ARTIST_VECTORS = {
  'path:/line1.jpg': [0, 1, 0],
  'path:/line2.jpg': [0.1, 0.9, 0],
  'path:/dot1.jpg': [1, 0, 0],
  'path:/shade1.jpg': [0, 0, 1],
}
const photoIdea = {
  id: 'i1', title: 'Dot mandala', status: 'idea', tags: ['fine-line'], linkedArtists: [],
  images: [{ key: 'user/u1/dot-ref.jpg', note: '' }],
}

function renderPlan(ideas = [photoIdea]) {
  return render(
    <MemoryRouter initialEntries={['/plan']}>
      <Plan artists={artists} ideas={ideas} setArtists={vi.fn()} today="2027-02-01" />
    </MemoryRouter>
  )
}
const names = (title) =>
  within(screen.getByRole('list', { name: `Artists for ${title}` }))
    .getAllByRole('link')
    .map((a) => a.textContent)

describe('Plan matches Ideas by their photos (#290)', () => {
  beforeEach(() => {
    index.clear()
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('ranks by tags alone, with no prompt, on a device with no style index', async () => {
    renderPlan()
    expect(names('Dot mandala')[0]).toMatch(/Liner/)
    await waitFor(() => expect(names('Dot mandala')).toHaveLength(2))
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('offers a tap to match photos when artists are indexed but the Idea photo is not, without loading the model', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderPlan()
    const button = await screen.findByRole('button', { name: /^compare$/i })
    expect(names('Dot mandala')[0]).toMatch(/Liner/) // still tags only, rank breaks the tie
    expect(getEmbedder).not.toHaveBeenCalled()

    fireEvent.click(button)
    await waitFor(() => expect(buildStyleIndex).toHaveBeenCalled())
    const [[sources]] = buildStyleIndex.mock.calls
    expect(sources.flatMap((s) => s.images)).toEqual([{ key: 'user/u1/dot-ref.jpg', note: '' }])
    await waitFor(() => expect(names('Dot mandala')[0]).toMatch(/Dotty/))
  })

  it('ranks by photos once the Idea photo is indexed, showing the closest photo and why', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    index.set('key:user/u1/dot-ref.jpg', [1, 0, 0])
    renderPlan()
    await waitFor(() => expect(names('Dot mandala')[0]).toMatch(/Dotty/))
    const list = screen.getByRole('list', { name: 'Artists for Dot mandala' })
    const dotty = within(list).getAllByRole('listitem')[0]
    expect(within(dotty).getByText(/close in look/i)).toBeInTheDocument()
    expect(dotty.querySelector('img')?.getAttribute('src') || '').toMatch(/dot1\.jpg$/)
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('says which photos could not be read, and offers to try again', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    buildStyleIndex.mockImplementationOnce(async () => {}) // nothing could be embedded
    renderPlan()
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    expect(await screen.findByText(/1 idea photo couldn't be read/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })

  it('still offers to compare when an Idea reuses the only indexed artist photo', async () => {
    index.set('path:/dot1.jpg', [1, 0, 0])
    const idea = { ...photoIdea, images: ['/dot1.jpg', { key: 'user/u1/dot-ref.jpg', note: '' }] }
    renderPlan([idea])
    // Before the fix, the shared photo hid the artist index entirely.
    expect(await screen.findByRole('button', { name: /^compare$/i })).toBeInTheDocument()
  })

  it('leaves an Idea without photos exactly as before', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderPlan([{ ...photoIdea, images: [] }])
    await new Promise((r) => setTimeout(r, 0))
    expect(names('Dot mandala')).toEqual([expect.stringMatching(/Liner/), expect.stringMatching(/Dotty/)])
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
  })
})
