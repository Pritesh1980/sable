import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

// #292: Brief's idea editor ranks artists by an Idea's reference photos as
// well as its styles, matching Plan and reading the style index only. The
// model loads on a tap, never when opening Brief or an Idea.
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

const { default: Brief } = await import('../pages/Brief')
const { default: Plan } = await import('../pages/Plan')
const { buildStyleIndex } = await import('../data/styleIndex')
const { getEmbedder } = await import('../data/embedder')

const artists = [
  { id: 'liner', handle: 'liner', name: 'Liner', tags: ['fine-line'], images: ['/line1.jpg', '/line2.jpg'], rank: 1 },
  { id: 'dotty', handle: 'dotty', name: 'Dotty', tags: ['blackwork'], images: ['/line1.jpg', '/dot1.jpg'], rank: 2 },
  { id: 'shader', handle: 'shader', name: 'Shader', tags: ['realism'], images: ['/shade1.jpg'], rank: 3 },
]
const ARTIST_VECTORS = {
  'path:/line1.jpg': [0, 1, 0],
  'path:/line2.jpg': [0.1, 0.9, 0],
  'path:/dot1.jpg': [1, 0, 0],
  'path:/shade1.jpg': [0, 0, 1],
}
const photoIdea = {
  id: 'i1',
  title: 'Dot mandala',
  description: '',
  placement: '',
  status: 'idea',
  tags: ['fine-line'],
  linkedArtists: [],
  images: [{ key: 'user/u1/dot-ref.jpg', note: '' }],
}

function renderBrief(ideas = [photoIdea], route = '/brief?idea=i1') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Brief ideas={ideas} setIdeas={vi.fn()} artists={artists} />
    </MemoryRouter>
  )
}

const suggestedNames = () =>
  within(screen.getByRole('list', { name: 'Matching artists' }))
    .getAllByRole('button')
    .map((button) => button.textContent)

describe('Brief matches Ideas by their photos (#292)', () => {
  beforeEach(() => {
    index.clear()
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('never loads the model when opening Brief or opening an idea editor', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderBrief([photoIdea], '/brief')
    expect(getEmbedder).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('heading', { name: 'Dot mandala' }))
    await screen.findByRole('button', { name: /^compare$/i })
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('ranks by tags alone, with no prompt, on a device with no style index', async () => {
    renderBrief()
    await screen.findByDisplayValue('Dot mandala')
    await waitFor(() => expect(suggestedNames()).toHaveLength(1))
    expect(suggestedNames()[0]).toMatch(/Liner/)
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('offers a tap to match photos when artists are indexed but the Idea photo is not, without loading the model', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderBrief()
    const button = await screen.findByRole('button', { name: /^compare$/i })
    expect(suggestedNames()).toHaveLength(1)
    expect(suggestedNames()[0]).toMatch(/Liner/)
    expect(getEmbedder).not.toHaveBeenCalled()

    fireEvent.click(button)
    await waitFor(() => expect(buildStyleIndex).toHaveBeenCalled())
    const [[sources]] = buildStyleIndex.mock.calls
    expect(sources.flatMap((s) => s.images)).toEqual([{ key: 'user/u1/dot-ref.jpg', note: '' }])
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
  })

  it('ranks by photos once the Idea photo is indexed, showing the closest photo and why', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    index.set('key:user/u1/dot-ref.jpg', [1, 0, 0])
    renderBrief()
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
    const list = screen.getByRole('list', { name: 'Matching artists' })
    const dotty = within(list).getAllByRole('listitem')[0]
    expect(within(dotty).getByText(/close in look/i)).toBeInTheDocument()
    expect(within(dotty).queryByText(/0 match/i)).not.toBeInTheDocument()
    expect(dotty.querySelector('img')?.getAttribute('src') || '').toMatch(/dot1\.jpg$/)
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('matches Plan’s suggestions for the same Idea', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    index.set('key:user/u1/dot-ref.jpg', [1, 0, 0])
    const { unmount } = render(
      <MemoryRouter initialEntries={['/plan']}>
        <Plan artists={artists} ideas={[photoIdea]} setArtists={vi.fn()} today="2027-02-01" />
      </MemoryRouter>
    )
    await waitFor(() => {
      const planNames = within(screen.getByRole('list', { name: 'Artists for Dot mandala' }))
        .getAllByRole('link')
        .map((a) => (a.textContent.includes('Dotty') ? 'dotty' : a.textContent.includes('Liner') ? 'liner' : 'shader'))
      expect(planNames).toEqual(['dotty', 'liner'])
    })
    unmount()

    renderBrief()
    await waitFor(() => {
      const briefIds = suggestedNames().map((text) =>
        text.includes('Dotty') ? 'dotty' : text.includes('Liner') ? 'liner' : 'shader'
      )
      expect(briefIds).toEqual(['dotty', 'liner'])
    })
  })

  it('suggests visual matches even when an Idea has no style tags yet', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    const untagged = { ...photoIdea, tags: [] }
    renderBrief([untagged])
    const button = await screen.findByRole('button', { name: /^compare$/i })
    expect(screen.queryByRole('list', { name: 'Matching artists' })).not.toBeInTheDocument()

    fireEvent.click(button)
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
    expect(screen.queryByText(/Add style tags above to get artist suggestions/i)).not.toBeInTheDocument()
  })

  it('says which photos could not be read, and offers to try again', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    buildStyleIndex.mockImplementationOnce(async () => {})
    renderBrief()
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    expect(await screen.findByText(/1 idea photo couldn't be read/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })

  it('shows an error alert when comparing fails', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    buildStyleIndex.mockRejectedValueOnce(new Error('offline'))
    renderBrief()
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not compare the photos/i)
  })

  it('still offers to compare when an Idea reuses the only indexed artist photo', async () => {
    index.set('path:/dot1.jpg', [1, 0, 0])
    const idea = { ...photoIdea, images: ['/dot1.jpg', { key: 'user/u1/dot-ref.jpg', note: '' }] }
    renderBrief([idea])
    expect(await screen.findByRole('button', { name: /^compare$/i })).toBeInTheDocument()
  })

  it('leaves an Idea without photos exactly as before', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderBrief([{ ...photoIdea, images: [] }])
    await screen.findByDisplayValue('Dot mandala')
    await waitFor(() => expect(suggestedNames()).toEqual([expect.stringMatching(/Liner/)]))
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
  })

  it('shows comparing progress while embedding on tap', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    let release
    buildStyleIndex.mockImplementationOnce(async (_sources, { onProgress }) => {
      onProgress?.({ done: 0, total: 1 })
      await new Promise((resolve) => { release = resolve })
    })
    renderBrief()
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    const status = await screen.findByText(/comparing idea photos… 0\/1/i)
    expect(status).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByText(/comparing idea photos/i)).toBeNull())
  })

  it('re-ranks when an indexed photo is added inside the editor, and toggles artist linking', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderBrief([{ ...photoIdea, images: [] }])
    await screen.findByDisplayValue('Dot mandala')
    await waitFor(() => expect(suggestedNames()).toEqual([expect.stringMatching(/Liner/)]))

    fireEvent.change(screen.getByPlaceholderText('Paste image URL…'), { target: { value: '/dot1.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
    expect(getEmbedder).not.toHaveBeenCalled()

    const dottyButton = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
    expect(dottyButton).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(dottyButton)
    expect(dottyButton).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps matches beyond the top 8 reachable under Linked Artists', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: `a${i + 1}`,
      handle: `artist${i + 1}`,
      name: `Artist ${i + 1}`,
      tags: ['fine-line'],
      images: [],
      rank: i + 1,
    }))
    render(
      <MemoryRouter initialEntries={['/brief?idea=i1']}>
        <Brief ideas={[{ ...photoIdea, images: [] }]} setIdeas={vi.fn()} artists={many} />
      </MemoryRouter>
    )
    await screen.findByDisplayValue('Dot mandala')
    const matched = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')
    expect(matched).toHaveLength(8)
    expect(screen.getByRole('button', { name: 'Artist 9' })).toBeInTheDocument()
  })

  it('labels moderately closer photo matches without showing 0 match', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    // Equally close to dot and line, slightly above average vs shade1 (z > 0, z < 1).
    index.set('key:user/u1/dot-ref.jpg', [0.7, 0.7, 0])
    renderBrief([{ ...photoIdea, tags: [] }])
    await waitFor(() => expect(suggestedNames().length).toBeGreaterThan(0))
    const list = screen.getByRole('list', { name: 'Matching artists' })
    expect(within(list).queryByText(/0 match/i)).not.toBeInTheDocument()
    expect(within(list).getAllByText(/look match/i).length).toBeGreaterThan(0)
  })
})
