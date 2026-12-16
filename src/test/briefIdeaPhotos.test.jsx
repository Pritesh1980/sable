import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { refIdentity } from '../data/imageRef'

// #292: Brief's idea editor ranks artists by an Idea's reference photos as
// well as its styles, matching Plan and reading the style index only. The
// model loads on a tap, never when opening Brief or an Idea.
const index = new Map()
vi.mock('../data/styleIndex', () => ({
  loadVectors: vi.fn(async (sources) => {
    const out = new Map()
    for (const s of sources) for (const image of s.images || []) {
      const id = refIdentity(image)
      if (id && index.has(id)) out.set(id, index.get(id))
    }
    return out
  }),
  buildStyleIndex: vi.fn(async (sources) => {
    for (const s of sources) for (const image of s.images || []) {
      const id = refIdentity(image)
      if (id) index.set(id, [1, 0, 0])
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
const { buildStyleIndex, loadVectors } = await import('../data/styleIndex')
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
    await waitFor(() => expect(suggestedNames()).toHaveLength(2))
    expect(suggestedNames()[0]).toMatch(/Liner/)
    expect(screen.getByText('Ranked by shared styles, then your artist rank.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('offers a tap to match photos when artists are indexed but the Idea photo is not, without loading the model', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    renderBrief()
    const button = await screen.findByRole('button', { name: /^compare$/i })
    expect(suggestedNames()[0]).toMatch(/Liner/) // still tags only, rank breaks the tie
    expect(getEmbedder).not.toHaveBeenCalled()

    fireEvent.click(button)
    await waitFor(() => expect(buildStyleIndex).toHaveBeenCalled())
    const [[sources]] = buildStyleIndex.mock.calls
    expect(sources.flatMap((s) => s.images)).toEqual([{ key: 'user/u1/dot-ref.jpg', note: '' }])
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
    expect(screen.getByText('Ranked by shared styles and look, then your artist rank.')).toBeInTheDocument()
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
    expect(screen.getByText('Ranked by look, then your artist rank.')).toBeInTheDocument()
    expect(screen.queryByText(/Add style tags above to get artist suggestions/i)).not.toBeInTheDocument()
  })

  it('says when 1 photo could not be read, offers to try again, and keeps tag guidance', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    buildStyleIndex.mockImplementationOnce(async () => {})
    renderBrief([{ ...photoIdea, tags: [] }])
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    expect(await screen.findByText(/1 idea photo couldn't be read\. It may need a connection\./i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
    expect(screen.getByText(/Add style tags above to get artist suggestions/i)).toBeInTheDocument()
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
    await waitFor(() => expect(suggestedNames()).toEqual([expect.stringMatching(/Liner/), expect.stringMatching(/Dotty/)]))
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
  })

  it('keeps the button aria-disabled while comparing and announces completion', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    let release
    buildStyleIndex.mockImplementationOnce(async (sources, { onProgress }) => {
      onProgress?.({ done: 0, total: 1 })
      await new Promise((resolve) => { release = resolve })
      for (const s of sources) for (const image of s.images || []) {
        const id = refIdentity(image)
        if (id) index.set(id, [1, 0, 0])
      }
    })
    renderBrief()
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    const status = await screen.findByText(/comparing idea photos… 0\/1/i)
    expect(status).toHaveAttribute('role', 'status')
    const busyButton = screen.getByRole('button', { name: /comparing…/i })
    expect(busyButton).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(busyButton)
    expect(buildStyleIndex).toHaveBeenCalledTimes(1)
    release()
    const doneStatus = await screen.findByText(/photos compared — artist matches updated\./i)
    expect(doneStatus).toHaveAttribute('role', 'status')
    expect(doneStatus).toBe(status)
  })

  it('re-ranks when an indexed non-artist URL is pasted, and shows visible Linked indicator + aria-pressed', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    index.set('url:https://example.com/custom-dot.jpg', [1, 0, 0])
    renderBrief([{ ...photoIdea, images: [] }])
    await screen.findByDisplayValue('Dot mandala')
    await waitFor(() => expect(suggestedNames()).toEqual([expect.stringMatching(/Liner/), expect.stringMatching(/Dotty/)]))

    fireEvent.change(screen.getByPlaceholderText('Paste image URL…'), { target: { value: 'https://example.com/custom-dot.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
    expect(getEmbedder).not.toHaveBeenCalled()

    const dottyButton = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
    expect(dottyButton).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(dottyButton)
    expect(dottyButton).toHaveAttribute('aria-pressed', 'true')
    expect(within(dottyButton).getByText('Linked')).toBeInTheDocument()
  })

  it('keeps matches beyond the top 8 reachable under Linked Artists with aria-pressed', async () => {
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
    const ninth = screen.getByRole('button', { name: 'Artist 9' })
    expect(ninth).toHaveAttribute('aria-pressed', 'false')
  })

  it('omits both 0 match and Close in look for moderate matches while keeping closest photo', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    // Dotty (z ≈ 0.88) and Liner (z ≈ 0.51) are both moderately closer (0 < z < 1);
    // Liner's images[0] is /line1.jpg, so showing /line2.jpg proves closestImage is used.
    index.set('key:user/u1/dot-ref.jpg', [0.6, 0.8, 0])
    renderBrief([{ ...photoIdea, tags: [] }])
    await waitFor(() => expect(suggestedNames()).toHaveLength(2))
    const list = screen.getByRole('list', { name: 'Matching artists' })
    expect(within(list).queryByText(/0 match/i)).not.toBeInTheDocument()
    expect(within(list).queryByText(/close in look/i)).not.toBeInTheDocument()
    const liner = within(list).getAllByRole('listitem')[1]
    expect(liner).toHaveTextContent(/Liner/)
    expect(liner.querySelector('img')?.getAttribute('src') || '').toMatch(/line2\.jpg$/)
  })

  it('does not re-read the style index when editing a photo note', async () => {
    for (const [k, v] of Object.entries(ARTIST_VECTORS)) index.set(k, v)
    index.set('key:user/u1/dot-ref.jpg', [1, 0, 0])
    renderBrief()
    await waitFor(() => expect(suggestedNames()[0]).toMatch(/Dotty/))
    const initialCalls = loadVectors.mock.calls.length

    const noteInput = screen.getByPlaceholderText('What to borrow from this image…')
    fireEvent.change(noteInput, { target: { value: 'Bold outline' } })
    fireEvent.change(noteInput, { target: { value: 'Bold outline + dot shading' } })

    expect(noteInput).toHaveValue('Bold outline + dot shading')
    expect(loadVectors).toHaveBeenCalledTimes(initialCalls)
  })
})
