import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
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
  const view = render(
    <FindPatterns favourites={favs} boards={[]} ideas={[]} artists={artists} onKeep={onKeep} onClose={onClose} {...props} />,
  )
  return { onKeep, onClose, view }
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
    fireEvent.click(screen.getByRole('button', { name: 'Broader' }))
    expect(suggestPhotoGroups.mock.lastCall[2]).toEqual({ threshold: PATTERN_THRESHOLDS.broader })
    fireEvent.click(screen.getByRole('button', { name: 'Tighter' }))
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

  it('shows a Kept status, then a completion message when fewer than 6 remain after a keep', async () => {
    indexFavs()
    const { view, onKeep } = setup()
    const keeps = await screen.findAllByRole('button', { name: 'Keep as board' })
    const card = keeps[0].closest('li')
    fireEvent.change(card.querySelector('input'), { target: { value: 'Florals' } })
    fireEvent.click(keeps[0])
    expect(screen.getByRole('status')).toHaveTextContent('Kept “Florals” as a board.')
    // The parent now holds the kept photos on a board, so fewer than 6 candidates remain.
    const board = onKeep.mock.calls[0][0]
    view.rerender(
      <FindPatterns favourites={favs} boards={[board]} ideas={[]} artists={artists} onKeep={onKeep} onClose={() => {}} />,
    )
    expect(await screen.findByText('Nothing left to group: the rest of your favourites are on boards or in ideas.')).toBeInTheDocument()
    expect(screen.queryByText(/Patterns need at least/)).toBeNull()
  })

  it('shows the plain too-few copy when nothing was kept in this visit', async () => {
    indexFavs()
    setup({ favourites: favs.slice(0, 5) })
    expect(await screen.findByText(/Patterns need at least 6/)).toBeInTheDocument()
    expect(screen.queryByText(/Nothing left to group/)).toBeNull()
  })

  it('does not say Try Broader at Broader, and hides the zero-groups message while comparing', async () => {
    // Six mutually unrelated favourites: no groups at any setting.
    favs.forEach((f, i) => index.set(refIdentity(f.image), [0, 0, 0, 0, 0, 0].map((_, j) => (i === j ? 1 : 0))))
    setup()
    expect(await screen.findByText(/No groups of look-alikes at this setting\. Try Broader\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Broader' }))
    expect(screen.getByText('No look-alike groups among these favourites yet.')).toBeInTheDocument()
    expect(screen.queryByText(/Try Broader/)).toBeNull()
  })

  it('never shows the zero-groups message under the Compare prompt or progress', async () => {
    setup()
    await screen.findByRole('button', { name: 'Compare your favourites' })
    expect(screen.queryByText(/look-alike/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Broader' })).toBeNull()
  })

  it('says what Compare does, using the exact copy', async () => {
    setup()
    expect(await screen.findByText('Compare 6 favourites on this phone to group photos that look alike. Nothing is uploaded; the first time downloads the image model, which takes a moment.')).toBeInTheDocument()
  })

  it('shows Preparing the image model until the first photo completes', async () => {
    let report
    let finish
    buildStyleIndex.mockImplementationOnce(async (_s, { onProgress }) => {
      report = onProgress
      onProgress({ done: 0, total: 6 })
      await new Promise((resolve) => { finish = resolve })
    })
    setup()
    fireEvent.click(await screen.findByRole('button', { name: 'Compare your favourites' }))
    expect(await screen.findByText('Preparing the image model (first time only)…')).toBeInTheDocument()
    expect(screen.queryByText(/Comparing photos/)).toBeNull()
    act(() => report({ done: 1, total: 6 }))
    expect(await screen.findByText('Comparing photos: 1 of 6')).toBeInTheDocument()
    expect(screen.queryByText(/Preparing the image model/)).toBeNull()
    finish()
  })

  it('offers no second Compare when every missing photo was unreadable', async () => {
    buildStyleIndex.mockImplementationOnce(async () => {})
    setup()
    fireEvent.click(await screen.findByRole('button', { name: 'Compare your favourites' }))
    expect(await screen.findByText('6 photos could not be read.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compare your favourites' })).toBeNull()
    expect(screen.queryByText(/Compare 6 favourites/)).toBeNull()
  })

  it('has a labelled Grouping toggle group with a summary line, shown only once groups exist', async () => {
    indexFavs()
    setup()
    await screen.findAllByRole('button', { name: 'Keep as board' })
    const group = screen.getByRole('group', { name: 'Grouping' })
    expect(group).toBeInTheDocument()
    expect(screen.getByText('Grouping')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Tighter' }))
    expect(screen.getByRole('button', { name: 'Tighter' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('6 favourites · 2 patterns')).toBeInTheDocument()
  })

  it('hints how to leave a photo out and marks ticked photos with a visible tick', async () => {
    indexFavs()
    setup()
    const keeps = await screen.findAllByRole('button', { name: 'Keep as board' })
    const card = keeps[0].closest('li')
    expect(card).toHaveTextContent('Tap a photo to leave it out.')
    const photos = card.querySelectorAll('button[aria-pressed]')
    expect(photos[0].querySelector('svg')).not.toBeNull()
    fireEvent.click(photos[0])
    expect(photos[0].querySelector('svg')).toBeNull()
  })

  it('keeps the Grouping control and summary when one photo can never be read', async () => {
    indexFavs()
    const seven = [...favs, { id: 'f6', image: { key: 'user/u1/f6.jpg' }, addedAt: 1 }]
    setup({ favourites: seven })
    fireEvent.click(await screen.findByRole('button', { name: 'Compare your favourites' }))
    expect(await screen.findByText('1 photo could not be read.')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Grouping' })).toBeInTheDocument()
    expect(screen.getByText('7 favourites · 2 patterns')).toBeInTheDocument()
  })
})
