import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { UndoProvider } from '../context/UndoContext'
import { registerBlobUrl, clearBlobUrls } from '../data/blobUrls'
import Brief from '../pages/Brief'

vi.mock('../data/styleIndex', () => ({
  loadVectors: vi.fn(async () => new Map()),
  buildStyleIndex: vi.fn(async () => {}),
}))

const keyFor = (n) => `user/u1/artists/mora/${n}.jpg`
const ARTISTS = [
  {
    id: 'mora',
    name: 'Mora Vane',
    handle: 'mora.blackfern',
    rank: 1,
    tags: ['fine-line'],
    images: [1, 2, 3, 4].map((n) => ({ key: keyFor(n) })),
  },
]
const photo = (n) => ({ id: `p${n}`, image: { key: keyFor(n) }, addedAt: n })

const spy = {}

function Harness({ boards: initialBoards = [], ideas: initialIdeas = [] }) {
  const [boards, setBoards] = useState(initialBoards)
  const [ideas, setIdeas] = useState(initialIdeas)
  useEffect(() => {
    spy.boards = boards
    spy.ideas = ideas
  })
  return (
    <MemoryRouter initialEntries={['/brief?tab=boards']}>
      <UndoProvider>
        <Brief
          ideas={ideas}
          setIdeas={setIdeas}
          boards={boards}
          setBoards={setBoards}
          artists={ARTISTS}
          favourites={[]}
        />
      </UndoProvider>
    </MemoryRouter>
  )
}

const board = (extra = {}) => ({
  id: 'b1', name: 'Sleeve', description: '', ideaIds: [], cover: '', photos: [photo(1), photo(2)], ...extra,
})

beforeEach(() => {
  clearBlobUrls()
  for (const n of [1, 2, 3, 4]) registerBlobUrl(keyFor(n), `data:image/png;base64,${btoa(`m${n}`)}`)
})
afterEach(() => {
  cleanup()
  clearBlobUrls()
})

function openBoard() {
  fireEvent.click(screen.getByText('Sleeve'))
}

describe('board photos editor', () => {
  it('lists photos and removes one from the draft', () => {
    render(<Harness boards={[board()]} />)
    openBoard()
    expect(screen.getByText('Photos (2)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }))
    expect(screen.getByText('Photos (1)')).toBeInTheDocument()
  })

  it('adds photos from the library picker', () => {
    render(<Harness boards={[board()]} />)
    openBoard()
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }))
    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    fireEvent.click(within(picker).getByRole('button', { name: 'All photos (4)' }))
    fireEvent.click(within(picker).getByRole('button', { name: /^Photo 3 by/ }))
    fireEvent.click(within(picker).getByRole('button', { name: /^Photo 4 by/ }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add 2 photos' }))
    expect(screen.getByText('Photos (4)')).toBeInTheDocument()
  })

  it('uses board wording in the picker and hides the idea-only options', () => {
    render(<Harness boards={[board()]} />)
    openBoard()
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }))
    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    fireEvent.click(within(picker).getByRole('button', { name: 'All photos (4)' }))
    expect(within(picker).getAllByText('On board')).toHaveLength(2)
    expect(within(picker).queryByText('In idea')).toBeNull()
    expect(within(picker).getByRole('button', { name: /^Photo 1 by .*already on this board$/ })).toBeDisabled()
    fireEvent.click(within(picker).getByRole('button', { name: /^Photo 3 by/ }))
    expect(within(picker).queryByText('Add artist / photo note')).toBeNull()
    expect(within(picker).queryByText(/Also link/)).toBeNull()
  })

  it('shows In an idea on a photo an idea already holds', () => {
    const idea = { id: 'i0', title: 'Old', tags: [], images: [{ key: keyFor(1) }], linkedArtists: [], status: 'idea' }
    render(<Harness boards={[board()]} ideas={[idea]} />)
    openBoard()
    expect(screen.getAllByText('In an idea')).toHaveLength(1)
  })

  function selectBoth() {
    fireEvent.click(screen.getByRole('button', { name: 'Select photo 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select photo 2' }))
  }

  it('Make idea needs a name on an unnamed board', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'New board' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }))
    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    fireEvent.click(within(picker).getByRole('button', { name: 'All photos (4)' }))
    fireEvent.click(within(picker).getByRole('button', { name: /^Photo 1 by/ }))
    fireEvent.click(within(picker).getByRole('button', { name: /^Photo 2 by/ }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add 2 photos' }))
    selectBoth()
    fireEvent.click(screen.getByRole('button', { name: 'Make idea (2)' }))
    expect(screen.getByText('Name the board first.')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Idea title…')).toBeNull()
    expect(spy.boards).toHaveLength(0)
    expect(spy.ideas).toHaveLength(0)
  })

  it('saves the board, opens the idea with the photos, and links it on Save', () => {
    render(<Harness boards={[board()]} />)
    openBoard()
    fireEvent.change(screen.getByPlaceholderText('Board name…'), { target: { value: 'Sleeve 2' } })
    selectBoth()
    fireEvent.click(screen.getByRole('button', { name: 'Make idea (2)' }))
    expect(spy.boards[0].name).toBe('Sleeve 2')
    expect(screen.getByPlaceholderText('Idea title…')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Idea title…'), { target: { value: 'Forearm piece' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(spy.ideas).toHaveLength(1)
    expect(spy.ideas[0].images).toHaveLength(2)
    expect(spy.boards[0].ideaIds).toEqual([spy.ideas[0].id])
    expect(screen.getByPlaceholderText('Board name…')).toBeInTheDocument()
  })

  it('Cancel adds no idea, leaves ideaIds, and returns to the board', () => {
    render(<Harness boards={[board()]} />)
    openBoard()
    selectBoth()
    fireEvent.click(screen.getByRole('button', { name: 'Make idea (2)' }))
    fireEvent.click(screen.getByRole('button', { name: /Back/ }))
    expect(spy.ideas).toHaveLength(0)
    expect(spy.boards[0].ideaIds).toEqual([])
    expect(screen.getByPlaceholderText('Board name…')).toBeInTheDocument()
  })

  it('selects a photo by tapping the photo itself, and shows the hint only while nothing is selected', () => {
    render(<Harness boards={[board()]} />)
    openBoard()
    expect(screen.getByText('Select photos to make an idea from them.')).toBeInTheDocument()
    const tile = screen.getByRole('button', { name: 'Select photo 1' })
    // Tapping the photo itself (the tile, not the corner circle) toggles selection.
    fireEvent.click(tile.closest('li').querySelector('[data-photo-tap]'))
    expect(tile).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(tile.closest('li').querySelector('[data-photo-tap]'))
    expect(tile).toHaveAttribute('aria-pressed', 'false')
    // The corner circle toggles too.
    fireEvent.click(tile)
    expect(tile).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Select photos to make an idea from them.')).toBeNull()
  })

  it('leaves a photo that is not ready unselectable', () => {
    // Key 9 is not registered, so it never resolves to a display url.
    const unready = { id: 'p9', image: { key: keyFor(9) }, addedAt: 9 }
    render(<Harness boards={[board({ photos: [photo(1), unready] })]} />)
    openBoard()
    expect(screen.getByRole('button', { name: 'Select photo 2' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Select photo 1' })).toBeEnabled()
  })

  it('clears Name the board first once a name is typed', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'New board' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add photos' }))
    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    fireEvent.click(within(picker).getByRole('button', { name: 'All photos (4)' }))
    fireEvent.click(within(picker).getByRole('button', { name: /^Photo 1 by/ }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add photo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select photo 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Make idea (1)' }))
    expect(screen.getByText('Name the board first.')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Board name…'), { target: { value: 'Sleeve' } })
    expect(screen.queryByText('Name the board first.')).toBeNull()
  })

  it('counts photos on the board list card', () => {
    const idea = { id: 'i0', title: 'Old', tags: [], images: [], linkedArtists: [], status: 'idea' }
    const { unmount } = render(<Harness boards={[board({ name: 'Photos only' })]} />)
    expect(screen.getByText('2 photos')).toBeInTheDocument()
    expect(screen.queryByText('0 ideas')).toBeNull()
    unmount()
    const both = render(<Harness boards={[board({ name: 'Both', ideaIds: ['i0'], photos: [photo(1)] })]} ideas={[idea]} />)
    expect(screen.getByText('1 idea · 1 photo')).toBeInTheDocument()
    both.unmount()
    render(<Harness boards={[board({ name: 'Ideas only', ideaIds: ['i0'], photos: [] })]} ideas={[idea]} />)
    expect(screen.getByText('1 idea')).toBeInTheDocument()
  })
})
