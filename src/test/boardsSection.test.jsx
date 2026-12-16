import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

vi.mock('../data/styleIndex', () => ({
  loadVectors: vi.fn(async () => new Map()),
  buildStyleIndex: vi.fn(async () => {}),
}))

const { default: BoardsSection } = await import('../components/BoardsSection')
const { loadVectors, buildStyleIndex } = await import('../data/styleIndex')

const favs = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `f${i}`, image: { key: `user/u1/f${i}.jpg` }, addedAt: i }))

function setup(favourites = [], route = '/brief?tab=boards') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <BoardsSection boards={[]} setBoards={() => {}} ideas={[]} artists={[]} favourites={favourites} />
    </MemoryRouter>,
  )
}

describe('BoardsSection', () => {
  it('with no ideas shows an enabled + and the new empty-state copy', () => {
    setup()
    expect(screen.getByRole('button', { name: 'New board' })).toBeEnabled()
    expect(screen.getByText('A board collects photos and ideas that belong together.')).toBeInTheDocument()
  })

  it('opens the board editor from + even with no ideas', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'New board' }))
    expect(screen.getByPlaceholderText('Board name…')).toBeInTheDocument()
  })

  it('offers Find patterns only from 6 favourites', () => {
    const { unmount } = setup(favs(5))
    expect(screen.queryByRole('button', { name: 'Find patterns' })).toBeNull()
    unmount()
    setup(favs(6))
    expect(screen.getByRole('button', { name: 'Find patterns' })).toBeInTheDocument()
  })

  it('opens Find patterns without building the index', async () => {
    setup(favs(6))
    fireEvent.click(screen.getByRole('button', { name: 'Find patterns' }))
    expect(screen.getByRole('dialog', { name: 'Find patterns' })).toBeInTheDocument()
    expect(buildStyleIndex).not.toHaveBeenCalled()
    expect(loadVectors).toHaveBeenCalled()
  })
})
