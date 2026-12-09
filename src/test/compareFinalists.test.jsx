import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, Link } from 'react-router'
import Gallery from '../pages/Gallery'
import CompareView from '../components/CompareView'
import { finalistsLink } from '../data/finalists'
import { mergeConventionOverrides, editionKey } from '../data/conventions'

// #293: Plan opens Compare on an Idea's finalists, with the Idea's photos at
// the top and each artist's reach under their name.

const IMG = 'images/demo/mora.blackfern/fern-v4.webp'
const NOW = new Date(2026, 11, 9)
const artists = [
  { id: 'a', handle: 'ana_ink', name: 'Ana', tags: ['blackwork'], images: [IMG], rank: 1, studio: 'no-regrets-bristol' },
  { id: 'b', handle: 'ben_ink', name: 'Ben', tags: ['blackwork'], images: [IMG], rank: 2, studio: null },
  { id: 'c', handle: 'cleo_ink', name: 'Cleo', tags: ['fine-line'], images: [IMG], rank: 3, studio: 'straight-line' },
]
const idea = { id: 'i1', title: 'Moth on the forearm', tags: ['blackwork'], linkedArtists: ['c'], images: [{ url: IMG, note: 'The moth' }] }

function renderAt(url, props = {}) {
  render(
    <MemoryRouter initialEntries={['/plan', url]} initialIndex={1}>
      <Link to="/gallery?artist=a">Outside link to Ana</Link>
      <Routes>
        <Route path="/plan" element={<h1>Plan page</h1>} />
        <Route path="/gallery" element={<Gallery artists={artists} setArtists={vi.fn()} ideas={[idea]} {...props} />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => localStorage.clear())

describe('Compare finalists', () => {
  it('opens on the Idea with its photos pinned and the first finalists in the columns', () => {
    renderAt(finalistsLink('i1', ['b', 'a']))
    expect(screen.getByRole('heading', { name: 'Moth on the forearm' })).toBeInTheDocument()
    const photos = screen.getByRole('list', { name: /reference photos for moth/i })
    expect(within(photos).getByRole('img', { name: 'The moth' })).toBeInTheDocument()
    // Phone: two columns, in Plan's order.
    const columns = screen.getAllByTestId('compare-column')
    expect(columns.map((c) => within(c).getByRole('heading').textContent)).toEqual(['Ben', 'Ana'])
    expect(screen.getByRole('button', { name: 'Compare artists' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('offers every finalist, linked ones included, and swaps one in', () => {
    renderAt(finalistsLink('i1', ['b', 'a']))
    const group = screen.getByRole('group', { name: 'Finalists to compare' })
    const chips = within(group).getAllByRole('button')
    expect(chips.map((b) => b.textContent)).toEqual(['Ben', 'Ana', 'Cleo'])
    fireEvent.click(within(group).getByRole('button', { name: 'Cleo' }))
    const names = screen.getAllByTestId('compare-column').map((c) => within(c).getByRole('heading').textContent)
    expect(names).toEqual(['Ben', 'Cleo'])
    expect(within(group).getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps the finalists when the Compare tab is tapped again', () => {
    renderAt(finalistsLink('i1', ['b', 'a']))
    fireEvent.click(screen.getByRole('button', { name: 'Compare artists' }))
    expect(screen.getByRole('heading', { name: 'Moth on the forearm' })).toBeInTheDocument()
  })

  it('has no finalist row when every finalist already has a column', () => {
    renderAt(finalistsLink('i1', ['c']))
    expect(screen.getAllByTestId('compare-column')).toHaveLength(1)
    expect(screen.queryByRole('group', { name: 'Finalists to compare' })).not.toBeInTheDocument()
  })

  it('keeps the comparison when another link rewrites the query (Nearby soon)', () => {
    renderAt(finalistsLink('i1', ['b', 'a']))
    fireEvent.click(screen.getByRole('link', { name: 'Outside link to Ana' }))
    expect(screen.getByText('Finalists for')).toBeInTheDocument()
    expect(screen.getAllByTestId('compare-column').map((c) => within(c).getByRole('heading').textContent)).toEqual(['Ben', 'Ana'])
  })

  it('opens the photo, not Compare, when a link carries both', () => {
    renderAt(`${finalistsLink('i1', ['b'])}&photo=x`)
    expect(screen.queryByText('Finalists for')).not.toBeInTheDocument()
  })

  it('links back to Plan', () => {
    renderAt(finalistsLink('i1', ['a']))
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }))
    expect(screen.getByRole('heading', { name: 'Plan page' })).toBeInTheDocument()
  })

  it('is plain Compare for an idea that has gone', () => {
    renderAt('/gallery?view=compare&idea=gone')
    expect(screen.queryByText('Finalists for')).not.toBeInTheDocument()
    expect(screen.getByText('Select artists to compare side by side.')).toBeInTheDocument()
  })
})

describe('Compare reach', () => {
  it('shows studio miles, nothing for a TBC studio, and an attended convention', () => {
    const conventions = mergeConventionOverrides({ [editionKey('uk-tattoo-fest', 2027)]: ['c'] }, NOW)
    render(
      <MemoryRouter>
        <CompareView artists={artists} onOpenArtist={() => {}} finalists={{ idea, ids: ['a', 'c'] }} conventions={conventions} now={NOW} />
      </MemoryRouter>
    )
    const [ana, cleo] = screen.getAllByTestId('compare-column')
    expect(within(ana).getByRole('list', { name: 'Ways to get tattooed' })).toHaveTextContent(/Studio: Bristol.*about 80 miles from Milton Keynes/)
    const cleoReach = within(cleo).getByRole('list', { name: 'Ways to get tattooed' })
    expect(cleoReach).toHaveTextContent(/Convention: UK Tattoo Fest · 13–14 March 2027/)
    expect(cleoReach).toHaveTextContent('in Milton Keynes')
    expect(cleoReach.querySelector('[data-reach="studio"]')).toBeNull()
    expect(screen.getByText(/Miles are approximate, from Milton Keynes/)).toBeInTheDocument()
  })
})
