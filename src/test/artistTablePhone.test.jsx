import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { UndoProvider } from '../context/UndoContext'
import ArtistTable from '../components/ArtistTable'

// #303: Manage's table must fit a 320px phone. jsdom has no layout, so the
// fit itself is proven in e2e/manageTable.e2e.js; this pins the wiring.
afterEach(cleanup)

const artist = {
  id: 'a1', handle: 'johndarktattoo_', name: '', rank: 1,
  images: [], tags: [], notes: '', studio: null,
}

function renderTable() {
  render(
    <UndoProvider undoWindowMs={5000}>
      <ArtistTable artists={[artist]} onSaveImages={vi.fn()} onUpdate={vi.fn()} onRemove={vi.fn()} />
    </UndoProvider>
  )
}

const instagramLinks = () => screen.queryAllByRole('link', { name: /Instagram/ })

describe('Manage table on a phone (#303)', () => {
  it('hides the Instagram column below sm and lets long handles wrap', () => {
    renderTable()
    expect(screen.getByRole('columnheader', { name: 'Instagram' }).className).toMatch(/\bhidden sm:table-cell\b/)
    const [column] = instagramLinks()
    expect(column.closest('td').className).toMatch(/\bhidden sm:table-cell\b/)
    expect(screen.getByText('@johndarktattoo_').closest('td').className).toContain('[overflow-wrap:anywhere]')
  })

  it('keeps the phone Instagram link out of the closed row, so a tap on the name opens it', () => {
    renderTable()
    // Closed: only the sm-and-up column link exists.
    expect(instagramLinks()).toHaveLength(1)
    fireEvent.click(screen.getByText('@johndarktattoo_'))
    expect(screen.getByRole('button', { name: 'Remove artist' })).toBeInTheDocument()
    const links = instagramLinks()
    expect(links).toHaveLength(2)
    const phone = links.find((link) => link.className.includes('sm:hidden'))
    expect(phone).toHaveAttribute('href', 'https://www.instagram.com/johndarktattoo_/')
    expect(phone).toHaveAttribute('target', '_blank')
  })

  it('lets the open row\'s Notes and Studio fields shrink to the card', () => {
    renderTable()
    fireEvent.click(screen.getByText('@johndarktattoo_'))
    expect(screen.getByPlaceholderText('Notes about this artist…').className).toMatch(/\bmin-w-0\b/)
    const studio = within(screen.getByText('Studio').parentElement).getByRole('combobox')
    expect(studio.className).toMatch(/\bmax-w-full\b/)
  })
})
