import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { refIdentity } from '../data/imageRef'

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
  buildStyleIndex: vi.fn(async () => {}),
}))
vi.mock('../data/photoPatterns', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, suggestPhotoGroups: vi.fn(actual.suggestPhotoGroups) }
})

const { default: FindPatterns } = await import('../components/FindPatterns')
const { buildStyleIndex, loadVectors } = await import('../data/styleIndex')
const { suggestPhotoGroups, PATTERN_THRESHOLDS } = await import('../data/photoPatterns')

const artists = [{ id: 'a1', images: ['/a1.jpg'] }]
const favs = Array.from({ length: 6 }, (_, i) => ({
  id: `f${i}`,
  image: { key: `user/u1/f${i}.jpg` },
  addedAt: 100 - i,
}))
const vecs = [
  [1, 0, 0], [1, 0.05, 0], [1, 0, 0.05],
  [0, 1, 0], [0.05, 1, 0], [0, 1, 0.05],
]
function indexFavs() {
  favs.forEach((f, i) => index.set(refIdentity(f.image), vecs[i]))
}

function setup(props = {}) {
  const onKeep = vi.fn()
  const onClose = vi.fn()
  render(
    <FindPatterns favourites={favs} boards={[]} ideas={[]} artists={artists} onKeep={onKeep} onClose={onClose} {...props} />,
  )
  return { onKeep, onClose }
}

beforeEach(() => {
  index.clear()
  index.set('path:/a1.jpg', [0, 0, 1])
  vi.clearAllMocks()
})

describe('FindPatterns', () => {
  it('only reads the index on open, and builds after Compare is tapped', async () => {
    buildStyleIndex.mockImplementationOnce(async () => indexFavs())
    setup()
    const compare = await screen.findByRole('button', { name: 'Compare your favourites' })
    expect(loadVectors).toHaveBeenCalled()
    expect(buildStyleIndex).not.toHaveBeenCalled()
    fireEvent.click(compare)
    expect(buildStyleIndex).toHaveBeenCalledTimes(1)
    expect(await screen.findAllByRole('button', { name: 'Keep as board' })).toHaveLength(2)
  })

  it('renders one card per group', async () => {
    indexFavs()
    setup()
    expect(await screen.findAllByRole('button', { name: 'Keep as board' })).toHaveLength(2)
    expect(buildStyleIndex).not.toHaveBeenCalled()
  })

  it('disables Keep until named, and keeps without an unticked photo', async () => {
    indexFavs()
    const { onKeep } = setup()
    const keeps = await screen.findAllByRole('button', { name: 'Keep as board' })
    expect(keeps[0]).toBeDisabled()
    const card = keeps[0].closest('li')
    const photos = card.querySelectorAll('button[aria-pressed]')
    expect(photos).toHaveLength(3)
    expect(photos[0]).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(photos[0])
    expect(photos[0]).toHaveAttribute('aria-pressed', 'false')
    fireEvent.change(card.querySelector('input'), { target: { value: 'Florals' } })
    expect(keeps[0]).toBeEnabled()
    fireEvent.click(keeps[0])
    expect(onKeep).toHaveBeenCalledTimes(1)
    const board = onKeep.mock.calls[0][0]
    const group = suggestPhotoGroups.mock.results.at(-1).value.groups[0].photos
    expect(group).toHaveLength(3)
    expect(board.photos.map((p) => p.image)).toEqual([group[1].image, group[2].image])
    expect(board.photos.map((p) => p.image)).not.toContainEqual(group[0].image)
    for (const p of board.photos) {
      expect(p.id).toBeTruthy()
      expect(p.image.key).toMatch(/^user\/u1\//)
    }
    expect(board).toMatchObject({ name: 'Florals', description: '', cover: '', ideaIds: [] })
    expect(board.id).toBeTruthy()
    // that group's card is gone
    expect(screen.getAllByRole('button', { name: 'Keep as board' })).toHaveLength(1)
  })

  it('re-groups with the Broader and Tighter thresholds', async () => {
    indexFavs()
    setup()
    await screen.findAllByRole('button', { name: 'Keep as board' })
    fireEvent.click(screen.getByRole('radio', { name: 'Broader' }))
    expect(suggestPhotoGroups.mock.lastCall[2]).toEqual({ threshold: PATTERN_THRESHOLDS.broader })
    fireEvent.click(screen.getByRole('radio', { name: 'Tighter' }))
    expect(suggestPhotoGroups.mock.lastCall[2]).toEqual({ threshold: PATTERN_THRESHOLDS.tighter })
  })

  it('shows an error with a retry when the build fails', async () => {
    buildStyleIndex.mockRejectedValueOnce(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setup()
    fireEvent.click(await screen.findByRole('button', { name: 'Compare your favourites' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not compare/)
    buildStyleIndex.mockImplementationOnce(async () => indexFavs())
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findAllByRole('button', { name: 'Keep as board' })).toHaveLength(2)
  })

  it('says patterns need more favourites when fewer than 6 are indexed', async () => {
    favs.slice(0, 5).forEach((f, i) => index.set(refIdentity(f.image), vecs[i]))
    setup({ favourites: favs.slice(0, 5) })
    expect(await screen.findByText(/Patterns need at least 6 favourites that aren.t on a board or in an idea yet\./)).toBeInTheDocument()
  })

  it('shows Stop while comparing and Stop ends the run', async () => {
    buildStyleIndex.mockImplementationOnce(async (_s, { signal }) => {
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    })
    setup()
    fireEvent.click(await screen.findByRole('button', { name: 'Compare your favourites' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('opens with no artist vectors indexed and still offers Compare', async () => {
    index.clear()
    setup()
    expect(await screen.findByRole('button', { name: 'Compare your favourites' })).toBeInTheDocument()
    expect(screen.queryByText(/index your artists/i)).toBeNull()
  })

  it('says too few straight away with fewer than 6 candidates, with no Compare and no build', async () => {
    index.clear()
    setup({ favourites: favs.slice(0, 5) })
    expect(await screen.findByText(/Patterns need at least 6 favourites that aren.t on a board or in an idea yet\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compare your favourites' })).toBeNull()
    expect(buildStyleIndex).not.toHaveBeenCalled()
  })

  it('does not call stopped photos unreadable', async () => {
    buildStyleIndex.mockImplementationOnce(async (_s, { signal }) => {
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    })
    setup()
    fireEvent.click(await screen.findByRole('button', { name: 'Compare your favourites' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
    expect(screen.queryByText(/could not be read/)).toBeNull()
  })

  it('closes on Escape', async () => {
    indexFavs()
    const { onClose } = setup()
    await screen.findAllByRole('button', { name: 'Keep as board' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
