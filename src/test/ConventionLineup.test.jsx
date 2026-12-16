import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import ConventionLineup from '../components/ConventionLineup'

const convention = { id: 'big-london', name: 'Big London Tattoo Show' }

const artists = [
  { id: 'oscarakermo', handle: 'oscarakermo', name: 'Oscar Akermo', rank: 6, status: 'shortlisted' },
]

const entries = [
  { name: 'Oscar Akermo', handle: 'oscarakermo', note: '' },
  { name: 'Martin Kubala', handle: 'kubalizmus', note: 'Slovakia' },
  { name: 'Ate Wamz', handle: '', note: 'Manila' },
]

function renderLineup(props = {}) {
  return render(
    <ConventionLineup
      convention={convention}
      artists={artists}
      entries={[]}
      attendingIds={[]}
      onImport={vi.fn()}
      onClear={vi.fn()}
      onAddArtist={vi.fn()}
      onToggleAttending={vi.fn()}
      {...props}
    />
  )
}

function open() {
  fireEvent.click(screen.getByRole('button', { name: /artist index/i }))
}

describe('ConventionLineup — import', () => {
  it('offers the import box, and the show’s own list, when nothing is imported yet', () => {
    renderLineup()
    open()
    expect(screen.getByRole('link', { name: /artist list/i })).toHaveAttribute(
      'href',
      'https://www.biglondontattooshow.com/tattoo-artists/artist-list'
    )
    expect(screen.getByLabelText(/paste the line-up/i)).toBeInTheDocument()
  })

  it('parses a pasted list into entries', () => {
    const onImport = vi.fn()
    renderLineup({ onImport })
    open()
    fireEvent.change(screen.getByLabelText(/paste the line-up/i), {
      target: { value: 'A\nOscar Akermo @oscarakermo\nMartin Kubala @kubalizmus — Slovakia' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^import/i }))

    expect(onImport).toHaveBeenCalledTimes(1)
    expect(onImport.mock.calls[0][0]).toEqual([
      { name: 'Oscar Akermo', handle: 'oscarakermo', note: '' },
      { name: 'Martin Kubala', handle: 'kubalizmus', note: 'Slovakia' },
    ])
  })

  it('says so rather than importing nothing when the paste has no artists in it', () => {
    const onImport = vi.fn()
    renderLineup({ onImport })
    open()
    fireEvent.change(screen.getByLabelText(/paste the line-up/i), { target: { value: 'Tickets\nHome' } })
    fireEvent.click(screen.getByRole('button', { name: /^import/i }))

    expect(onImport).not.toHaveBeenCalled()
    expect(screen.getByText(/no artists/i)).toBeInTheDocument()
  })
})

describe('ConventionLineup — the grabber', () => {
  it('copies a bookmarklet aimed at this convention', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })

    renderLineup()
    open()
    fireEvent.click(screen.getByRole('button', { name: /copy the grabber/i }))
    await screen.findByRole('button', { name: /grabber copied/i })

    const code = writeText.mock.calls[0][0]
    expect(code.startsWith('javascript:')).toBe(true)
    const decoded = decodeURIComponent(code.slice('javascript:'.length))
    expect(decoded).toMatch(/,"big-london"\)$/)
    expect(decoded).toContain('instagram.com/')
  })

  it('falls back to showing the code when the clipboard refuses', async () => {
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    })

    renderLineup()
    open()
    fireEvent.click(screen.getByRole('button', { name: /copy the grabber/i }))
    const box = await screen.findByLabelText(/grabber code/i)
    expect(box.value.startsWith('javascript:')).toBe(true)
  })

  it('shows the bookmark setup instructions on demand', () => {
    renderLineup()
    open()
    expect(screen.queryByText(/bookmark any page/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /how to use it/i }))
    expect(screen.getByText(/bookmark any page/i)).toBeInTheDocument()
  })

  it('replaces the grabber with a paste-only notice on embedded sources like Tattoo Freeze', () => {
    const onImport = vi.fn()
    renderLineup({
      convention: { id: 'tattoo-freeze', editionKey: 'tattoo-freeze@2027', name: 'Tattoo Freeze' },
      current: true,
      onImport,
    })
    open()
    expect(screen.queryByRole('button', { name: /copy the grabber/i })).not.toBeInTheDocument()
    expect(screen.getByText(/paste this one in/i)).toBeInTheDocument()
    expect(screen.getByText(/airtable embed/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /artist list/i })).toHaveAttribute(
      'href',
      'https://www.tattoofreeze.com/artists',
    )

    fireEvent.change(screen.getByLabelText(/paste the line-up/i), {
      target: { value: 'Pam Green @pamgreenink' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^import/i }))
    expect(onImport).toHaveBeenCalledWith([{ name: 'Pam Green', handle: 'pamgreenink', note: '' }])
  })

  it('hides the grabber and stale link on past edition tabs and still allows pasting', () => {
    const onImport = vi.fn()
    renderLineup({
      convention: { id: 'tattoo-freeze', editionKey: 'tattoo-freeze@2026', name: 'Tattoo Freeze' },
      current: false,
      onImport,
    })
    open()
    expect(screen.queryByRole('button', { name: /copy the grabber/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/paste this one in/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /artist list/i })).not.toBeInTheDocument()
    expect(screen.getByText(/paste the past line-up here/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/paste the line-up/i), {
      target: { value: 'Pam Green @pamgreenink' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^import/i }))
    expect(onImport).toHaveBeenCalledWith([{ name: 'Pam Green', handle: 'pamgreenink', note: '' }])
  })
})

describe('ConventionLineup — index', () => {
  it('can open already expanded, for a line-up that just arrived', () => {
    renderLineup({ entries, defaultExpanded: true })
    expect(screen.getByLabelText(/search the line-up/i)).toBeInTheDocument()
  })

  it('summarises the line-up against your gallery without being opened', () => {
    renderLineup({ entries })
    expect(screen.getByText(/3 artists/i)).toBeInTheDocument()
    expect(screen.getByText(/1 in your gallery/i)).toBeInTheDocument()
  })

  it('lists every artist, A–Z, with an Instagram link where there is a handle', () => {
    renderLineup({ entries })
    open()
    expect(screen.getByRole('link', { name: '@kubalizmus' })).toHaveAttribute(
      'href',
      'https://instagram.com/kubalizmus'
    )
    expect(screen.getByText('Ate Wamz')).toBeInTheDocument()
    // A–Z: Ate Wamz before Martin Kubala before Oscar Akermo.
    const labels = screen.getAllByTestId('lineup-label').map((el) => el.textContent)
    expect(labels).toEqual(['Ate Wamz', 'Martin Kubala', 'Oscar Akermo'])
  })

  it('searches by name, handle and detail', () => {
    renderLineup({ entries })
    open()
    fireEvent.change(screen.getByLabelText(/search the line-up/i), { target: { value: 'slovakia' } })
    expect(screen.getAllByTestId('lineup-label').map((el) => el.textContent)).toEqual(['Martin Kubala'])
  })

  it('narrows to the artists you already follow', () => {
    renderLineup({ entries })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'In your gallery' }))
    expect(screen.getAllByTestId('lineup-label').map((el) => el.textContent)).toEqual(['Oscar Akermo'])
  })

  it('marks a saved artist with their rank instead of offering to add them again', () => {
    renderLineup({ entries })
    open()
    const row = screen.getByTestId('lineup-row-oscarakermo')
    expect(within(row).getByText('#6')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /^add$/i })).not.toBeInTheDocument()
  })

  it('adds an artist from the index to the gallery', () => {
    const onAddArtist = vi.fn()
    renderLineup({ entries, onAddArtist })
    open()
    const row = screen.getByTestId('lineup-row-kubalizmus')
    fireEvent.click(within(row).getByRole('button', { name: /^add$/i }))
    expect(onAddArtist).toHaveBeenCalledWith(
      expect.objectContaining({ handle: 'kubalizmus', name: 'Martin Kubala', notes: expect.stringMatching(/line-up/i) })
    )
  })

  it('cannot add an artist the list gives no handle for', () => {
    renderLineup({ entries })
    open()
    const rows = screen.getAllByTestId(/^lineup-row-/)
    const wamz = rows.find((r) => r.textContent.includes('Ate Wamz'))
    expect(within(wamz).queryByRole('button', { name: /^add$/i })).not.toBeInTheDocument()
  })

  it('flags a saved artist as attending this convention', () => {
    const onToggleAttending = vi.fn()
    renderLineup({ entries, onToggleAttending })
    open()
    const row = screen.getByTestId('lineup-row-oscarakermo')
    const toggle = within(row).getByRole('button', { name: /attending/i })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(onToggleAttending).toHaveBeenCalledWith('oscarakermo')
  })

  it('shows an already-attending artist as flagged', () => {
    renderLineup({ entries, attendingIds: ['oscarakermo'] })
    open()
    const row = screen.getByTestId('lineup-row-oscarakermo')
    expect(within(row).getByRole('button', { name: /attending/i })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('ConventionLineup — Top picks', () => {
  // docs/05 and Help describe this default (#162); keep them in step.
  it('opens on All, with the search box, and Top picks one tap away', () => {
    renderLineup({ entries })
    open()
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Top picks' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText(/search the line-up/i)).toBeInTheDocument()
  })

  it('Top picks shows the saved artist under Must see, without a search box', () => {
    renderLineup({ entries })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Top picks' }))
    expect(screen.getByRole('heading', { name: /must see/i })).toBeInTheDocument()
    expect(screen.getByText('Oscar Akermo')).toBeInTheDocument()
    expect(screen.queryByLabelText(/search the line-up/i)).not.toBeInTheDocument()
  })

  it('switching back to All restores the search box and A–Z list', () => {
    renderLineup({ entries })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Top picks' }))
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByLabelText(/search the line-up/i)).toBeInTheDocument()
  })
})
