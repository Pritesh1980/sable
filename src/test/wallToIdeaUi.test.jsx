import { StrictMode, useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { AuthContext } from '../context/auth-context'
import { UndoProvider } from '../context/UndoContext'
import { createOwnerScope } from '../backend/ownerScope'
import { registerBlobUrl, clearBlobUrls } from '../data/blobUrls'
import WallView from '../components/WallView'
import WallViewer from '../components/WallViewer'
import WallIdeaDialog from '../components/WallIdeaDialog'
import Brief from '../pages/Brief'

vi.mock('../data/styleIndex', () => ({
  loadVectors: vi.fn(async () => new Map()),
  buildStyleIndex: vi.fn(async () => {}),
}))

const ARTISTS = [
  {
    id: 'mora',
    name: 'Mora Vane',
    handle: 'mora.blackfern',
    rank: 1,
    tags: ['fine-line', 'blackwork'],
    images: [{ key: 'user/u1/artists/mora/1.jpg' }],
  },
  {
    id: 'vesper',
    name: 'Vesper Ash',
    handle: 'vesper_noctis',
    rank: 2,
    tags: ['dark-illustrative'],
    images: ['images/demo/vesper_noctis/raven.webp'],
  },
]

const SAVED = [
  {
    id: 's1',
    image: { key: 'user/u1/saved/s1/a.jpg' },
    note: 'Fine web shading on elbow',
    addedAt: '2026-10-05T00:00:00.000Z',
  },
]

const TRANSIENT_SAVED = [
  {
    id: 's-temp',
    image: 'blob:temp-photo',
    addedAt: '2026-10-06T00:00:00.000Z',
  },
]

const FAVOURITES = [
  { id: 'f1', image: { key: 'user/u1/artists/mora/1.jpg' }, addedAt: '2026-10-06T00:00:00.000Z' },
]

let owner = 'u1'
let scope

beforeEach(() => {
  localStorage.clear()
  clearBlobUrls()
  owner = 'u1'
  scope = createOwnerScope({ privateMode: true, getOwnerId: () => owner })
  registerBlobUrl('user/u1/artists/mora/1.jpg', 'data:image/png;base64,bW9yYTE=')
  registerBlobUrl('user/u1/saved/s1/a.jpg', 'data:image/png;base64,c2F2ZWQx')
})

afterEach(() => {
  cleanup()
  clearBlobUrls()
  vi.restoreAllMocks()
})

const spy = {}

function AppHarness({
  initialEntries = ['/gallery?photo=mora.1'],
  initialIdeas = [],
  artists = ARTISTS,
  saved = SAVED,
  favourites = FAVOURITES,
  extraWallElement = null,
  strict = false,
}) {
  const [ideas, setIdeas] = useState(initialIdeas)
  useEffect(() => {
    spy.ideas = ideas
    spy.setIdeas = setIdeas
  }, [ideas])

  const content = (
    <AuthContext.Provider value={{ user: { id: owner } }}>
      <UndoProvider>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route
              path="/gallery"
              element={(
                <>
                  {extraWallElement}
                  <WallView
                    artists={artists}
                    ideas={ideas}
                    setIdeas={setIdeas}
                    ownerScope={scope}
                    saved={saved}
                    favourites={favourites}
                  />
                </>
              )}
            />
            <Route
              path="/brief"
              element={(
                <Brief
                  ideas={ideas}
                  setIdeas={setIdeas}
                  artists={artists}
                  saved={saved}
                  favourites={favourites}
                  ownerScope={scope}
                />
              )}
            />
          </Routes>
        </MemoryRouter>
      </UndoProvider>
    </AuthContext.Provider>
  )
  return strict ? <StrictMode>{content}</StrictMode> : content
}

function LocationProbe() {
  const loc = useLocation()
  return <output aria-label="current-route">{`${loc.pathname}${loc.search}`}</output>
}

describe('WallViewer → Idea bridge', () => {
  it('adds an artist photo to an existing idea preserving { key }, note, artist link, and in-viewer Open idea link', async () => {
    render(
      <AppHarness
        initialEntries={['/gallery?photo=mora.1']}
        initialIdeas={[
          { id: 'idea-1', title: 'Botanical study', description: 'Soft foliage', tags: ['fine-line'], placement: 'forearm', linkedArtists: [], images: [], status: 'idea' },
          { id: 'idea-2', title: 'Back piece', description: '', tags: [], placement: '', linkedArtists: ['mora'], images: [], status: 'done' },
        ]}
      />
    )

    fireEvent.click(screen.getAllByRole('button', { name: /use in idea/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Use in idea' })
    expect(dialog).toBeInTheDocument()
    expect(dialog.parentElement.className).toContain('env(safe-area-inset-bottom)')
    // Pre-mounted status live region exists empty before adding so iOS VoiceOver hears the update
    const liveStatus = screen.getByRole('status')
    expect(liveStatus).toHaveTextContent('')

    // Search away, then re-select Botanical study via radiogroup semantics
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search ideas' }), { target: { value: 'Botanical' } })
    expect(within(dialog).queryByRole('radio', { name: 'Back piece' })).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Botanical study' }))

    expect(within(dialog).getByRole('textbox', { name: 'Reference note' })).toHaveValue('From @mora.blackfern')
    const linkCheckbox = within(dialog).getByRole('checkbox', { name: /also link @mora\.blackfern to this idea/i })
    expect(linkCheckbox).toBeChecked()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add image to idea' }))

    expect(screen.queryByRole('dialog', { name: 'Use in idea' })).not.toBeInTheDocument()
    // Viewer stays open and updates the mounted live region + visual Open idea banner
    expect(screen.getByRole('dialog', { name: /Mora Vane — image 1 of 1/i })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Added to Botanical study')
    expect(screen.getAllByText('Added to Botanical study')).toHaveLength(2)

    expect(spy.ideas[0].images).toEqual([{ key: 'user/u1/artists/mora/1.jpg', note: 'From @mora.blackfern' }])
    expect(spy.ideas[0].linkedArtists).toEqual(['mora'])

    // Reopening Use in idea shows Botanical study disabled because it already holds this photo
    fireEvent.click(screen.getAllByRole('button', { name: /use in idea/i })[0])
    const reopenDialog = screen.getByRole('dialog', { name: 'Use in idea' })
    const alreadyOption = within(reopenDialog).getByRole('radio', { name: 'Botanical study, already has this photo' })
    expect(alreadyOption).toBeDisabled()
    fireEvent.click(within(reopenDialog).getByRole('button', { name: 'Cancel' }))

    fireEvent.click(screen.getByRole('button', { name: 'Open idea' }))
    expect(await screen.findByDisplayValue('Botanical study')).toBeInTheDocument()
    expect(screen.getByDisplayValue('From @mora.blackfern')).toBeInTheDocument()
  })

  it('opens on U key (ignored in inputs and behind More like this) and Escape peels only the dialog', async () => {
    render(
      <AppHarness
        initialEntries={['/gallery?photo=mora.1']}
        initialIdeas={[{ id: 'idea-1', title: 'Sleeve', linkedArtists: ['mora'], images: [], tags: [], status: 'idea' }]}
        extraWallElement={<input aria-label="outside-input" />}
      />
    )

    const inputEl = screen.getByLabelText('outside-input')
    inputEl.focus()
    fireEvent.keyDown(inputEl, { key: 'u' })
    expect(screen.queryByRole('dialog', { name: 'Use in idea' })).toBeNull()
    inputEl.blur()

    // While More like this is on top, U does nothing
    fireEvent.click(screen.getAllByRole('button', { name: /^More like this/ })[0])
    await screen.findByRole('dialog', { name: 'More like this' })
    fireEvent.keyDown(window, { key: 'u' })
    expect(screen.queryByRole('dialog', { name: 'Use in idea' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close more like this' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'More like this' })).toBeNull())

    // U opens Use in idea
    fireEvent.keyDown(window, { key: 'u' })
    const dialog = screen.getByRole('dialog', { name: 'Use in idea' })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('@mora.blackfern is already linked to this idea.')).toBeInTheDocument()

    // Escape closes ONLY Use in idea, leaving WallViewer open
    const unhandled = fireEvent.keyDown(document, { key: 'Escape' })
    expect(unhandled).toBe(false)
    expect(screen.queryByRole('dialog', { name: 'Use in idea' })).toBeNull()
    expect(screen.getByRole('dialog', { name: /Mora Vane — image 1 of 1/i })).toBeInTheDocument()
  })

  it('handles saved photos without an artist and disables Use in idea for transient refs', () => {
    const view = render(
      <AppHarness
        initialEntries={['/gallery?photo=s:s1']}
        initialIdeas={[{ id: 'idea-1', title: 'Elbow piece', linkedArtists: [], images: [], tags: [], status: 'idea' }]}
      />
    )

    fireEvent.click(screen.getAllByRole('button', { name: /use in idea/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Use in idea' })
    expect(within(dialog).getByRole('textbox', { name: 'Reference note' })).toHaveValue('Fine web shading on elbow')
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add image to idea' }))
    expect(spy.ideas[0].images).toEqual([{ key: 'user/u1/saved/s1/a.jpg', note: 'Fine web shading on elbow' }])
    view.unmount()

    // Transient blob URL disables the button and U shortcut
    render(
      <AppHarness
        initialEntries={['/gallery?photo=s:s-temp']}
        artists={[]}
        saved={TRANSIENT_SAVED}
        favourites={[]}
      />
    )
    expect(screen.getAllByRole('button', { name: /use in idea/i })[0]).toBeDisabled()
    fireEvent.keyDown(window, { key: 'u' })
    expect(screen.queryByRole('dialog', { name: 'Use in idea' })).toBeNull()
  })

  it('creates a new prefilled draft Idea on /brief under StrictMode without saving until Add/Save', async () => {
    render(<AppHarness initialEntries={['/gallery?photo=mora.1']} strict />)

    fireEvent.click(screen.getAllByRole('button', { name: /use in idea/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Use in idea' })
    expect(within(dialog).getByRole('radio', { name: 'New idea' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Add to existing idea' }))
    expect(within(dialog).getByText(/No saved ideas yet/i)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add image to idea' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'New idea' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create idea' }))

    const titleInput = await screen.findByPlaceholderText('Idea title…')
    expect(titleInput).toHaveValue('')
    expect(screen.getByDisplayValue('From @mora.blackfern')).toBeInTheDocument()
    expect(spy.ideas).toHaveLength(0)

    fireEvent.change(titleInput, { target: { value: 'Forearm fern study' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))

    await waitFor(() => expect(spy.ideas).toHaveLength(1))
    expect(spy.ideas[0]).toMatchObject({
      title: 'Forearm fern study',
      tags: ['fine-line', 'blackwork'],
      linkedArtists: ['mora'],
      images: [{ key: 'user/u1/artists/mora/1.jpg', note: 'From @mora.blackfern' }],
    })
  })

  it('ignores window image paste while Use in idea is open and restores paste once closed', () => {
    const onPasteImage = vi.fn()
    const item = {
      artistId: 'mora',
      artistName: 'Mora Vane',
      handle: 'mora.blackfern',
      styles: ['fine-line'],
      image: { key: 'user/u1/artists/mora/1.jpg' },
      imageIndex: 0,
    }

    function ViewerWithIdeaDialog() {
      const [ideaOpen, setIdeaOpen] = useState(true)
      return (
        <MemoryRouter>
          <UndoProvider>
            <WallViewer
              items={[item]}
              initialIndex={0}
              open
              onClose={() => {}}
              onPasteImage={onPasteImage}
              onUseInIdea={() => setIdeaOpen(true)}
            />
            {ideaOpen && (
              <WallIdeaDialog
                item={item}
                ideas={[]}
                onClose={() => setIdeaOpen(false)}
                onConfirm={() => setIdeaOpen(false)}
              />
            )}
          </UndoProvider>
        </MemoryRouter>
      )
    }

    render(<ViewerWithIdeaDialog />)
    const dialog = screen.getByRole('dialog', { name: 'Use in idea' })
    const noteInput = within(dialog).getByRole('textbox', { name: 'Reference note' })
    noteInput.focus()

    const file = new File(['img'], 'clip.png', { type: 'image/png' })
    fireEvent.paste(noteInput, { clipboardData: { files: [file] } })
    fireEvent.paste(window, { clipboardData: { files: [file] } })
    expect(onPasteImage).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Use in idea' })).toBeNull()

    fireEvent.paste(window, { clipboardData: { files: [file] } })
    expect(onPasteImage).toHaveBeenCalledTimes(1)
    expect(onPasteImage).toHaveBeenCalledWith('mora', file)
  })
})

describe('Brief IdeaModal → LibraryPhotoPicker', () => {
  function BriefHarness({ initialIdeas, favourites = FAVOURITES, artists = ARTISTS }) {
    const [ideas, setIdeas] = useState(initialIdeas)
    useEffect(() => {
      spy.briefIdeas = ideas
      spy.setBriefIdeas = setIdeas
    }, [ideas])
    return (
      <MemoryRouter initialEntries={['/brief']}>
        <UndoProvider>
          <Brief ideas={ideas} setIdeas={setIdeas} artists={artists} saved={SAVED} favourites={favourites} />
          <LocationProbe />
        </UndoProvider>
      </MemoryRouter>
    )
  }

  it('defaults to Favourites when present, filters library photos, closes only on Escape, and preserves partial-patch save safety', async () => {
    render(
      <BriefHarness
        initialIdeas={[
          {
            id: 'i1',
            title: 'Existing idea',
            description: 'Initial desc',
            tags: ['blackwork'],
            placement: 'forearm',
            images: [{ key: 'user/u1/artists/mora/1.jpg', note: 'Already here' }],
            linkedArtists: [],
            status: 'idea',
          },
        ]}
      />
    )

    fireEvent.click(screen.getByText('Existing idea'))
    fireEvent.click(screen.getByRole('button', { name: /Choose from Wall & Favourites/i }))

    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    expect(picker).toBeInTheDocument()
    expect(picker.parentElement.className).toContain('env(safe-area-inset-bottom)')
    expect(within(picker).getByRole('button', { name: 'Add photo' }).closest('footer').className).toContain('env(safe-area-inset-bottom)')
    // Favourites tab is active by default and disables photos already in the idea
    expect(within(picker).getByRole('button', { name: /Favourites \(1\)/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(picker).getByRole('button', { name: 'Photo 1 by @mora.blackfern, already in this idea' })).toBeDisabled()

    // Escape closes ONLY LibraryPhotoPicker, keeping IdeaModal open
    expect(fireEvent.keyDown(document, { key: 'Escape' })).toBe(false)
    expect(screen.queryByRole('dialog', { name: 'Choose from library' })).toBeNull()
    expect(screen.getByDisplayValue('Existing idea')).toBeInTheDocument()

    // Reopen, switch to All photos, search, and pick Vesper + Saved photo
    fireEvent.click(screen.getByRole('button', { name: /Choose from Wall & Favourites/i }))
    const picker2 = screen.getByRole('dialog', { name: 'Choose from library' })
    fireEvent.click(within(picker2).getByRole('button', { name: /All photos \(3\)/ }))
    fireEvent.change(within(picker2).getByRole('searchbox', { name: 'Search photos' }), { target: { value: 'elbow' } })
    fireEvent.click(within(picker2).getByRole('button', { name: 'Saved photo 1: Fine web shading on elbow' }))
    fireEvent.change(within(picker2).getByRole('searchbox', { name: 'Search photos' }), { target: { value: '@vesper' } })
    fireEvent.click(within(picker2).getByRole('button', { name: 'Photo 1 by @vesper_noctis' }))

    fireEvent.click(within(picker2).getByRole('button', { name: 'Add 2 photos' }))
    expect(screen.queryByRole('dialog', { name: 'Choose from library' })).toBeNull()

    // Concurrent external edit to description (untouched by this composer) must survive Save (#63)
    act(() => {
      spy.setBriefIdeas((prev) => prev.map((i) => (i.id === 'i1' ? { ...i, description: 'Synced description' } : i)))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
    expect(spy.briefIdeas[0].description).toBe('Synced description')
    expect(spy.briefIdeas[0].linkedArtists).toEqual(['vesper'])
    expect(spy.briefIdeas[0].images).toEqual([
      { key: 'user/u1/artists/mora/1.jpg', note: 'Already here' },
      { key: 'user/u1/saved/s1/a.jpg', note: 'Fine web shading on elbow' },
      { url: 'images/demo/vesper_noctis/raven.webp', note: 'From @vesper_noctis' },
    ])
  })

  it('defaults to All photos when there are no favourites and allows opting out of notes/linking', () => {
    render(
      <BriefHarness
        favourites={[]}
        initialIdeas={[
          { id: 'i2', title: 'Fresh study', description: '', tags: [], placement: '', images: [], linkedArtists: [], status: 'idea' },
        ]}
      />
    )

    fireEvent.click(screen.getByText('Fresh study'))
    fireEvent.click(screen.getByRole('button', { name: /Choose from Wall & Favourites/i }))
    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    expect(within(picker).getByRole('button', { name: /All photos \(3\)/ })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(picker).getByRole('button', { name: 'Photo 1 by @mora.blackfern' }))
    fireEvent.click(within(picker).getByRole('checkbox', { name: /Add artist \/ photo note/i }))
    fireEvent.click(within(picker).getByRole('checkbox', { name: /Also link @mora\.blackfern to this idea/i }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add photo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))

    expect(spy.briefIdeas[0].linkedArtists).toEqual([])
    expect(spy.briefIdeas[0].images).toEqual([{ key: 'user/u1/artists/mora/1.jpg', note: '' }])
  })

  it('gives same-artist photos distinct state-free accessible names across selection toggles', () => {
    registerBlobUrl('user/u1/artists/mora/2.jpg', 'data:image/png;base64,bW9yYTI=')
    const multiArtists = [
      { ...ARTISTS[0], images: [{ key: 'user/u1/artists/mora/1.jpg' }, { key: 'user/u1/artists/mora/2.jpg' }] },
    ]
    render(
      <BriefHarness
        artists={multiArtists}
        favourites={[]}
        initialIdeas={[
          { id: 'i3', title: 'Multi study', description: '', tags: [], placement: '', images: [], linkedArtists: [], status: 'idea' },
        ]}
      />
    )

    fireEvent.click(screen.getByText('Multi study'))
    fireEvent.click(screen.getByRole('button', { name: /Choose from Wall & Favourites/i }))
    const picker = screen.getByRole('dialog', { name: 'Choose from library' })

    const firstTile = within(picker).getByRole('button', { name: 'Photo 1 by @mora.blackfern' })
    const secondTile = within(picker).getByRole('button', { name: 'Photo 2 by @mora.blackfern' })
    expect(firstTile).toHaveAttribute('aria-pressed', 'false')
    expect(secondTile).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(firstTile)
    expect(within(picker).getByRole('button', { name: 'Photo 1 by @mora.blackfern' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps UndoToast above LibraryPhotoPicker and preserves Undo-restored photos when adding from library (#63)', () => {
    render(
      <BriefHarness
        favourites={[]}
        initialIdeas={[
          {
            id: 'i4',
            title: 'Undo study',
            description: '',
            tags: [],
            placement: '',
            images: [
              { key: 'user/u1/artists/mora/1.jpg', note: 'First fern' },
              { url: 'images/demo/vesper_noctis/raven.webp', note: 'Raven' },
            ],
            linkedArtists: ['vesper'],
            status: 'idea',
          },
        ]}
      />
    )

    fireEvent.click(screen.getByText('Undo study'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove photo' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
    expect(spy.briefIdeas[0].images).toEqual([{ url: 'images/demo/vesper_noctis/raven.webp', note: 'Raven' }])

    // Reopen while Undo toast is visible, then open LibraryPhotoPicker
    fireEvent.click(screen.getByText('Undo study'))
    fireEvent.click(screen.getByRole('button', { name: /Choose from Wall & Favourites/i }))

    const picker = screen.getByRole('dialog', { name: 'Choose from library' })
    const pickerBackdrop = picker.parentElement
    const undoBtn = screen.getByRole('button', { name: 'Undo' })
    const undoBanner = undoBtn.closest('[data-undo-toast]')
    expect(pickerBackdrop.className).toContain('z-[55]')
    expect(undoBanner.className).toContain('z-[60]')

    // Trigger Undo while reopened modal sits open; saved record restores First fern
    fireEvent.click(undoBtn)
    expect(spy.briefIdeas[0].images).toHaveLength(2)

    // Pick Saved photo via library picker and Save: both the Undo-restored photo and new pick survive
    fireEvent.click(within(picker).getByRole('button', { name: 'Saved photo 1: Fine web shading on elbow' }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Add photo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))

    expect(spy.briefIdeas[0].images).toEqual([
      { key: 'user/u1/artists/mora/1.jpg', note: 'First fern' },
      { url: 'images/demo/vesper_noctis/raven.webp', note: 'Raven' },
      { key: 'user/u1/saved/s1/a.jpg', note: 'Fine web shading on elbow' },
    ])
  })
})
