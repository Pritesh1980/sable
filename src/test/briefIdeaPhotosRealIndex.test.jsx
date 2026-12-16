import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

// Exercises the real styleIndex + IndexedDB persistence + useIdeaPhotoVectors
// lifecycle (mocking only the CLIP embedder, never styleIndex).
vi.mock('../data/embedder', () => ({
  EMBEDDING_MODEL_ID: 'test-real-index',
  getEmbedder: vi.fn(async () => async (src) => {
    if (src.includes('dot')) return [1, 0, 0]
    if (src.includes('shade')) return [0, 0, 1]
    return [0, 1, 0]
  }),
  getTextEmbedder: vi.fn(async () => async () => [0, 1, 0]),
}))

const { default: Brief } = await import('../pages/Brief')
const { buildStyleIndex, clearStyleIndex } = await import('../data/styleIndex')
const { getEmbedder } = await import('../data/embedder')

const artists = [
  { id: 'liner', handle: 'liner', name: 'Liner', tags: ['fine-line'], images: ['/line1.jpg'], rank: 1 },
  { id: 'dotty', handle: 'dotty', name: 'Dotty', tags: ['blackwork', 'fine-line'], images: ['/dot1.jpg'], rank: 2 },
  { id: 'shader', handle: 'shader', name: 'Shader', tags: ['realism'], images: ['/shade1.jpg'], rank: 3 },
]

const baseIdea = {
  id: 'i1',
  title: 'Custom study',
  description: '',
  placement: '',
  status: 'idea',
  tags: ['fine-line'],
  linkedArtists: [],
  images: [],
}

describe('Brief photo matching against real styleIndex (#292)', () => {
  beforeEach(async () => {
    await clearStyleIndex()
    vi.clearAllMocks()
    localStorage.clear()
    await buildStyleIndex(artists)
    vi.clearAllMocks()
  })

  it('persists a pasted URL vector on Compare and reads it on reopen without loading the model', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/brief?idea=i1']}>
        <Brief ideas={[baseIdea]} setIdeas={vi.fn()} artists={artists} />
      </MemoryRouter>
    )
    await screen.findByDisplayValue('Custom study')
    expect(getEmbedder).not.toHaveBeenCalled()

    fireEvent.change(screen.getByPlaceholderText('Paste image URL…'), { target: { value: 'https://example.com/dot-custom.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))

    await waitFor(() => {
      const first = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
      expect(first).toHaveTextContent(/Dotty/)
    })
    unmount()
    vi.clearAllMocks()

    // Reopen with the persisted URL in the idea — read-only index lookup finds it immediately.
    const saved = { ...baseIdea, images: [{ url: 'https://example.com/dot-custom.jpg', note: '' }] }
    render(
      <MemoryRouter initialEntries={['/brief?idea=i1']}>
        <Brief ideas={[saved]} setIdeas={vi.fn()} artists={artists} />
      </MemoryRouter>
    )
    await waitFor(() => {
      const first = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
      expect(first).toHaveTextContent(/Dotty/)
    })
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
    expect(getEmbedder).not.toHaveBeenCalled()
  })

  it('keeps an already-indexed replacement photo ranked when an earlier Compare finishes, and drops stale errors on remove', async () => {
    await buildStyleIndex([{ id: 'pre', images: ['https://example.com/dot-preindexed.jpg'] }])
    vi.clearAllMocks()

    let resolveSlow
    getEmbedder.mockImplementationOnce(async () => async () => {
      await new Promise((resolve) => { resolveSlow = resolve })
      return [0, 0, 1]
    })

    const idea = { ...baseIdea, images: [{ url: 'https://example.com/slow-a.jpg', note: '' }] }
    render(
      <MemoryRouter initialEntries={['/brief?idea=i1']}>
        <Brief ideas={[idea]} setIdeas={vi.fn()} artists={artists} />
      </MemoryRouter>
    )
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    await waitFor(() => expect(resolveSlow).toBeTypeOf('function'))

    // Remove slow-a and paste preindexed dot photo while slow-a is still comparing.
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    fireEvent.change(screen.getByPlaceholderText('Paste image URL…'), { target: { value: 'https://example.com/dot-preindexed.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    await waitFor(() => {
      const first = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
      expect(first).toHaveTextContent(/Dotty/)
    })

    // slow-a resolves later: must NOT overwrite the replacement photo's vectors or bring back Compare.
    resolveSlow()
    await new Promise((r) => setTimeout(r, 30))
    const first = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
    expect(first).toHaveTextContent(/Dotty/)
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()

    // Now test removing the last photo clears any error alert.
    getEmbedder.mockRejectedValueOnce(new Error('offline'))
    fireEvent.change(screen.getByPlaceholderText('Paste image URL…'), { target: { value: 'https://example.com/fail.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not compare/i)
    while (screen.queryAllByRole('button', { name: 'Remove photo' }).length) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove photo' })[0])
    }
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('refreshes a reopened editor when an in-flight Compare finishes', async () => {
    let resolveSlow
    getEmbedder.mockImplementationOnce(async () => async () => {
      await new Promise((resolve) => { resolveSlow = resolve })
      return [1, 0, 0]
    })

    const idea = { ...baseIdea, images: [{ url: 'https://example.com/dot-reopen.jpg', note: '' }] }
    render(
      <MemoryRouter initialEntries={['/brief']}>
        <Brief ideas={[idea]} setIdeas={vi.fn()} artists={artists} />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('heading', { name: 'Custom study' }))
    fireEvent.click(await screen.findByRole('button', { name: /^compare$/i }))
    await waitFor(() => expect(resolveSlow).toBeTypeOf('function'))

    // Back out and reopen the same idea before Compare finishes.
    fireEvent.click(screen.getByRole('button', { name: '← Back' }))
    fireEvent.click(screen.getByRole('heading', { name: 'Custom study' }))
    expect(await screen.findByRole('button', { name: /^compare$/i })).toBeInTheDocument()

    // Old job finishes writing the vector to IndexedDB -> reopened editor updates automatically.
    resolveSlow()
    await waitFor(() => {
      const first = within(screen.getByRole('list', { name: 'Matching artists' })).getAllByRole('button')[0]
      expect(first).toHaveTextContent(/Dotty/)
    })
    expect(screen.queryByRole('button', { name: /^compare$/i })).not.toBeInTheDocument()
  })
})
