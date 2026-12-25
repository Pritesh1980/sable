import { useState } from 'react'
import { Link } from 'react-router'
import Logo from '../components/Logo'
import BackupPanel from '../components/BackupPanel'
import DuplicatePhotos from '../components/DuplicatePhotos'
import { useAuth } from '../context/useAuth'
import { useTheme } from '../context/useTheme'
import { isIOS, getShareShortcutUrl } from '../data/platform'
import { backend } from '../backend'
import { readCopilotEnabled, saveCopilotEnabled } from '../data/copilotFlag'

const MANAGING_ARTISTS_GUIDE_URL =
  'https://github.com/Pritesh1980/sable/blob/main/docs/02-managing-artists.md#share-from-instagram'

// A two-way setting shown as two named buttons, the current one pressed.
function Choice({ label, value, options, onPick }) {
  return (
    <div className="flex items-center justify-between gap-4 mb-3">
      <p className="text-cream text-sm font-body">{label}</p>
      <div role="group" aria-label={label} className="flex border border-ink-border rounded-xs overflow-hidden">
        {options.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            onClick={() => { if (value !== id) onPick() }}
            className={`px-4 min-h-11 min-w-11 text-sm font-body transition-colors ${value === id ? 'bg-ink-muted text-cream' : 'text-cream-muted hover:text-cream'}`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function Settings({ artists, setArtists, ideas, setIdeas, boards, setBoards, concepts, setConcepts, saved, setSaved, favourites, setFavourites, conventionOverrides, setConventionOverrides, onExportBackup, copilotEnabled, onToggleCopilot }) {
  const auth = useAuth()
  const [signOutFailed, setSignOutFailed] = useState(false)
  const { fontSize, toggleFont } = useTheme()
  const onIOS = isIOS()
  const shortcutUrl = onIOS ? getShareShortcutUrl() : ''
  const [localCopilot, setLocalCopilot] = useState(readCopilotEnabled)
  const isCopilotOn = copilotEnabled !== undefined ? Boolean(copilotEnabled) : localCopilot

  function handleToggleCopilot() {
    const next = !isCopilotOn
    if (onToggleCopilot) {
      onToggleCopilot(next)
    } else {
      saveCopilotEnabled(next)
      setLocalCopilot(next)
    }
  }

  return (
    <div className="min-h-screen bg-ink-black max-w-5xl mx-auto px-4 md:px-8 pt-safe-top pb-24">
      {/* Header */}
      <div className="pt-10 pb-6">
        <Logo size={28} className="mb-3 md:hidden" />
        <h1 className="font-display text-5xl text-cream leading-none tracking-tight">Settings</h1>
        <p className="font-mono text-xs text-cream-muted/90 mt-3 tracking-widest">
          Backup, account &amp; appearance
        </p>
      </div>

      {/* Account */}
      {auth?.user && (
        <div className="bg-ink-card border border-ink-border rounded-xs p-4 mb-8">
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-1">Account</p>
          <div className="flex items-center justify-between gap-4">
            <p className="text-cream text-sm font-mono">{auth.user.email}</p>
            <button
              onClick={async () => {
                setSignOutFailed(false)
                try { await auth.signOut() } catch { setSignOutFailed(true) }
              }}
              className="px-4 min-h-11 border border-ink-border hover:border-cream-muted/50 text-cream-muted hover:text-accent text-sm font-body rounded-xs transition-colors"
            >
              Sign out
            </button>
          </div>
          {signOutFailed && (
            <p role="alert" className="text-cream text-sm font-body mt-2 leading-relaxed">
              Couldn&apos;t sign out because Sable can&apos;t reach its server. Nothing on this device has
              changed. Try again when you&apos;re online, so anything not yet synced isn&apos;t lost.
            </p>
          )}
          <p className="text-cream-muted/90 text-xs font-body mt-2 leading-relaxed">
            {backend.kind === 'local'
              ? "Signing out clears displayed caches, not this owner's device-only library. Sign in as the same owner on this device to see it again; this is not a cloud copy."
              : 'Signing out clears displayed caches. Your cloud-stored library syncs when you sign in again.'}
          </p>
        </div>
      )}

      {/* #45: Safari can't register a web app as a share target, so iPhone
          needs a Shortcut instead of the one-tap Share → Sable Android and
          desktop Chrome get. Surfaced only on iOS, where it's relevant. */}
      {onIOS && (
        <div className="bg-ink-card border border-ink-border rounded-xs p-4 mb-8">
          <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-1">Share to Sable</p>
          {shortcutUrl ? (
            <>
              <p className="text-cream-muted/90 text-sm font-body leading-relaxed mb-3">
                Install the Shortcut once, then Share → Sable from Instagram opens
                the capture form. Paste the screenshot or profile link there.
              </p>
              <a
                href={shortcutUrl}
                className="inline-flex items-center px-4 min-h-11 border border-accent/40 hover:border-accent text-accent hover:text-cream text-sm font-body rounded-xs transition-colors"
              >
                Install Share to Sable
              </a>
            </>
          ) : (
            <p className="text-cream-muted/90 text-sm font-body leading-relaxed">
              Safari doesn't let web apps register as share destinations, so sharing a
              screenshot or profile link from Instagram needs a one-off Shortcut.
              Paste the shared input after Sable opens. Follow the{' '}
              <a
                href={MANAGING_ARTISTS_GUIDE_URL}
                target="_blank"
                rel="noreferrer"
                className="text-accent hover:text-accent-hover underline"
              >
                setup guide
              </a>{' '}
              to set it up.
            </p>
          )}
        </div>
      )}

      <BackupPanel
        onExport={onExportBackup}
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
      />

      <DuplicatePhotos
        artists={artists}
        setArtists={setArtists}
        ideas={ideas}
        setIdeas={setIdeas}
        concepts={concepts}
        saved={saved}
        favourites={favourites}
        boards={boards}
      />

      {/* Appearance (#220): these were unlabelled chips at the end of the nav. */}
      <div className="bg-ink-card border border-ink-border rounded-xs p-4 mb-8">
        <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Appearance</p>
        <Choice label="Text size" value={fontSize} onPick={toggleFont} options={[['normal', 'Normal'], ['large', 'Large']]} />
        <p className="text-cream-muted/90 text-xs font-body leading-relaxed mt-1">
          Text size is per-device and doesn't sync.
        </p>
      </div>

      {/* Experimental (#189): opt-in read-only Q&A flag, device-local only. */}
      <div className="bg-ink-card border border-ink-border rounded-xs p-4">
        <p className="text-xs font-mono text-cream-muted tracking-widest uppercase mb-3">Experimental</p>
        <Choice
          label="Sable Copilot"
          value={isCopilotOn ? 'on' : 'off'}
          options={[['off', 'Off'], ['on', 'On']]}
          onPick={handleToggleCopilot}
        />
        <p className="text-cream-muted/90 text-xs font-body leading-relaxed mt-1">
          Read-only Q&amp;A across artists, ideas, shows and guest spots with your Gemini key.
          Sends minimal text metadata only — never free-text notes or photos. On-device switch only — not synced.
        </p>
        {isCopilotOn && (
          <Link
            to="/copilot"
            className="inline-flex items-center min-h-11 min-w-11 px-4 mt-3 border border-accent/40 hover:border-accent text-accent hover:text-cream text-sm font-body rounded-xs transition-colors"
          >
            Open Copilot
          </Link>
        )}
      </div>
    </div>
  )
}
