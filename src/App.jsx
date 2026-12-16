import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router'
import { UndoProvider } from './context/UndoContext'
import { watchUploadOutbox } from './data/imageStaging'
import Nav from './components/Nav'
import Home from './pages/Home'
import ProtectedRoute from './components/ProtectedRoute'
import { useAuth } from './context/useAuth'
import { useStorage } from './hooks/useStorage'
import { useArtistStorage } from './hooks/useArtistStorage'
import { ideasCodec, conceptsCodec, savedCodec, favouritesCodec } from './data/imageCodec'
import { mergeConventionOverrides } from './data/conventions'
import { backend } from './backend'
import { requestPortableExport } from './data/portableBackup'
import { createRelayClient } from './data/imageJobs/relayClient'
import { pendingImageJobs } from './data/imageJobs/pendingJobs'
import { readCopilotEnabled, saveCopilotEnabled } from './data/copilotFlag'

// Home stays eager — it's the first paint. Every other page is
// route-split so the initial bundle (and the SW precache built from it) stays
// small; each page loads on first navigation and is cached thereafter.
const Plan = lazy(() => import('./pages/Plan'))
const Gallery = lazy(() => import('./pages/Gallery'))
const Brief = lazy(() => import('./pages/Brief'))
const Conventions = lazy(() => import('./pages/Conventions'))
const Studios = lazy(() => import('./pages/Studios'))
const Concepts = lazy(() => import('./pages/Concepts'))
const Settings = lazy(() => import('./pages/Settings'))
const Help = lazy(() => import('./pages/Help'))
const PlacementLab = lazy(() => import('./pages/PlacementLab'))
const Copilot = lazy(() => import('./pages/Copilot'))

// Gate first so the data hooks only mount for a signed-in user. Keyed by that
// user: every collection store under the shell belongs to one identity, so a
// sign-in as someone else remounts the shell instead of handing the previous
// user's in-memory data to the new one (#111).
export default function App() {
  const { user } = useAuth()
  return (
    <ProtectedRoute>
      <AppShell key={user?.id} />
    </ProtectedRoute>
  )
}

// The wall lived at `/` until #220, and a photo on it is a link people keep
// (`/?photo=<artist>.<n>`, #159). Those now open on the wall inside Artists.
function HomeRoute(props) {
  const { search } = useLocation()
  if (new URLSearchParams(search).has('photo')) return <Navigate to={`/gallery${search}`} replace />
  return <Home {...props} />
}

function AppShell() {
  const auth = useAuth()
  const ownerId = auth?.user?.id
  const relay = useMemo(() => createRelayClient({
    baseUrl: backend.capabilities.realAuth && ownerId && ownerId === backend.privateOwnerId
      ? import.meta.env.VITE_AI_RELAY_URL : undefined,
    auth: { async getAccessToken(options) {
      const snapshot = backend.ownerScope.capture()
      if (snapshot.ownerId !== ownerId) throw new Error('owner_changed')
      const token = await backend.auth.getAccessToken(options)
      backend.ownerScope.assertCurrent(snapshot)
      return token
    } },
  }), [ownerId])
  const [artists, setArtists] = useArtistStorage()
  const [ideas, setIdeas] = useStorage('tattoo_ideas', [], ideasCodec)
  const [concepts, setConcepts, commitConcepts] = useStorage('tattoo_concepts', [], conceptsCodec)
  const [boards, setBoards] = useStorage('tattoo_boards', [])
  // Photos saved without an artist; they hang on the wall until given one (#220 K).
  const [saved, setSaved] = useStorage('tattoo_saved', [], savedCodec)
  // Any single photo can be favourited; matched to photos by image ref (#220 K).
  const [favourites, setFavourites] = useStorage('tattoo_favourites', [], favouritesCodec)
  const [conventionOverrides, setConventionOverrides] = useStorage('tattoo_convention_attending', {})
  // Device-local on purpose (no sync collection): a show's line-up is hundreds
  // of rows of someone else's data, re-imported from the source in seconds, and
  // what you keep from it — the artists you add — syncs through the gallery.
  const [conventionLineups, setConventionLineups] = useStorage('tattoo_convention_lineups', {})
  // Device-local for the same reasons, plus one of its own: a winners board
  // carries photos of the winning pieces, which are bulky and belong to whoever
  // shot them. The artists you keep off it sync through the gallery.
  const [conventionWinners, setConventionWinners] = useStorage('tattoo_convention_winners', {})
  const mergedConventions = mergeConventionOverrides(conventionOverrides)
  const [backupRevision, setBackupRevision] = useState(0)
  const [copilotEnabled, setCopilotEnabled] = useState(readCopilotEnabled)

  function toggleCopilot(next) {
    saveCopilotEnabled(next)
    setCopilotEnabled(next)
  }
  // Photos staged while uploads were failing upload on launch and whenever
  // the browser comes back online, not only at the next edit (#115).
  const userId = useAuth()?.user?.id
  useEffect(() => watchUploadOutbox(userId), [userId])

  async function exportFullLibrary() {
    const ownerId = auth?.user?.id
    const ownerSnapshot = backend.ownerScope.capture()
    if (!ownerId || ownerSnapshot.ownerId !== ownerId) throw new Error('Sign in before exporting a portable backup.')
    await requestPortableExport({ artists, ideas, boards, concepts, saved, favourites, conventionOverrides },
      { ownerId, blobs: backend.blobs, assertCurrent: () => backend.ownerScope.assertCurrent(ownerSnapshot) })
    setBackupRevision((value) => value + 1)
  }

  return (
    <div className="bg-ink-black min-h-screen pb-20 md:pb-0 md:pt-[var(--nav-top)]">
      {/* Above the routes so a pending undo survives the surface that offered it
          — a row collapsing, a modal closing, a navigation (#53). */}
      <UndoProvider>
        <Suspense fallback={<div className="min-h-screen" aria-hidden="true" />}>
          <Routes>
            <Route
              path="/"
              element={<HomeRoute artists={artists} setArtists={setArtists} ideas={ideas} concepts={concepts} />}
            />
            <Route path="/plan" element={<Plan artists={artists} setArtists={setArtists} ideas={ideas} mergedConventions={mergedConventions} />} />
            {/* #220 D: Pipeline became Plan; keep old links and bookmarks working. */}
            <Route path="/pipeline" element={<Navigate to="/plan" replace />} />
            <Route path="/gallery" element={<Gallery artists={artists} setArtists={setArtists} saved={saved} setSaved={setSaved} favourites={favourites} setFavourites={setFavourites} ideas={ideas} setIdeas={setIdeas} mergedConventions={mergedConventions} />} />
            <Route path="/brief" element={<Brief ideas={ideas} setIdeas={setIdeas} artists={artists} saved={saved} favourites={favourites} mergedConventions={mergedConventions} boards={boards} setBoards={setBoards} />} />
            <Route path="/conventions" element={<Conventions artists={artists} setArtists={setArtists} ideas={ideas} conventionOverrides={conventionOverrides} setConventionOverrides={setConventionOverrides} conventionLineups={conventionLineups} setConventionLineups={setConventionLineups} conventionWinners={conventionWinners} setConventionWinners={setConventionWinners} />} />
            <Route path="/studios" element={<Studios artists={artists} />} />
            <Route path="/concepts" element={<Concepts concepts={concepts} setConcepts={setConcepts} commitConcepts={commitConcepts} artists={artists} ideas={ideas} setIdeas={setIdeas} backupOwnerId={ownerId} onExportBackup={exportFullLibrary} backupRevision={backupRevision} ownerScope={backend.ownerScope} blobs={backend.blobs} relay={relay} journal={pendingImageJobs} />} />
            <Route path="/boards" element={<Navigate to="/brief?tab=boards" replace />} />
            <Route path="/help" element={<Help />} />
            {/* #189 spike: experimental read-only Q&A behind a Settings flag. */}
            <Route
              path="/copilot"
              element={(
                <Copilot
                  enabled={copilotEnabled}
                  artists={artists}
                  ideas={ideas}
                  mergedConventions={mergedConventions}
                  conventionLineups={conventionLineups}
                />
              )}
            />
            {/* #195 spike: unlinked lab page for the 3D placement view. */}
            <Route path="/lab/placement" element={<PlacementLab />} />
            <Route
              path="/settings"
              element={(
                <Settings
                  onExportBackup={backend.capabilities.realAuth ? exportFullLibrary : undefined}
                  artists={artists}
                  setArtists={setArtists}
                  ideas={ideas}
                  setIdeas={setIdeas}
                  boards={boards}
                  setBoards={setBoards}
                  concepts={concepts}
                  setConcepts={setConcepts}
                  saved={saved}
                  setSaved={setSaved}
                  favourites={favourites}
                  setFavourites={setFavourites}
                  conventionOverrides={conventionOverrides}
                  setConventionOverrides={setConventionOverrides}
                  copilotEnabled={copilotEnabled}
                  onToggleCopilot={toggleCopilot}
                />
              )}
            />
            {/* Legacy deep links (old PWA home screens, bookmarks) */}
            <Route path="/manage" element={<Navigate to="/gallery?mode=manage" replace />} />
            {/* Where a shared screenshot lands. Kept as its own stable URL — the
                manifest's share_target and the iOS Shortcut both point here, so
                intake can move without breaking either. */}
            <Route path="/share" element={<Navigate to="/gallery?shared=1" replace />} />
            {/* Anything else goes home rather than painting a blank page under the
                bottom bar (#161). Inside the gate, so a signed-out visit still sees
                Login first. */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <Nav copilotEnabled={copilotEnabled} />
      </UndoProvider>
    </div>
  )
}
