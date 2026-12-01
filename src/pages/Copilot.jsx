import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import Logo from '../components/Logo'
import { askCopilot } from '../data/copilot'

const EXAMPLE_QUESTIONS = [
  'Which top-ranked artists fit my ideas and are at a nearby show or guest spot?',
  'Which upcoming shows within 100 miles have my saved artists?',
  'Who has a nearby guest spot soon?',
]

function readStoredGeminiKey() {
  try {
    return localStorage.getItem('gemini_api_key') || ''
  } catch {
    return ''
  }
}

function formatArgs(args) {
  const entries = Object.entries(args || {})
  if (entries.length === 0) return 'no filters'
  return entries.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')
}

export default function Copilot({
  enabled = false,
  artists = [],
  ideas = [],
  mergedConventions = [],
  conventionLineups = {},
  apiKey,
  ask = askCopilot,
}) {
  const questionId = useId()
  const requestIdRef = useRef(0)
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  const resolvedKey = (apiKey !== undefined ? apiKey : readStoredGeminiKey()).trim()

  async function handleSubmit(e) {
    e.preventDefault()
    if (!enabled || !resolvedKey || loading || !question.trim()) return

    const reqId = ++requestIdRef.current
    setLoading(true)
    setResult(null)
    setError('')

    try {
      const reply = await ask(resolvedKey, question, {
        artists,
        ideas,
        conventions: mergedConventions,
        conventionLineups,
      })
      if (reqId === requestIdRef.current) setResult(reply)
    } catch (err) {
      if (reqId === requestIdRef.current) {
        setError(err?.message || 'Could not reach Gemini. Check your connection and Gemini key.')
      }
    } finally {
      if (reqId === requestIdRef.current) setLoading(false)
    }
  }

  function handleClear() {
    requestIdRef.current += 1
    setQuestion('')
    setLoading(false)
    setResult(null)
    setError('')
  }

  const paragraphs = result?.answer
    ? String(result.answer).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    : []

  return (
    <div className="min-h-screen bg-v2-ink max-w-4xl mx-auto px-4 md:px-8 pt-safe-top pb-24 text-v2-cream">
      <div className="pt-8 md:pt-10 pb-6">
        <Logo size={28} className="mb-3 md:hidden" />
        <p className="font-v2-ui text-xs uppercase tracking-[0.2em] text-v2-accent">Experimental</p>
        <h1 className="font-v2-display text-4xl md:text-5xl text-v2-cream leading-none tracking-tight mt-1">
          Sable Copilot
        </h1>
        <p className="font-v2-ui text-sm text-v2-muted mt-3 leading-relaxed">
          Ask one read-only question across your saved artists, ideas, shows, and nearby guest spots.
        </p>
      </div>

      {!enabled ? (
        <section
          aria-label="Copilot off"
          className="bg-v2-surface border border-v2-hairline rounded-xs p-5"
        >
          <p className="font-v2-ui text-sm text-v2-cream leading-relaxed">
            Sable Copilot is turned off. Enable the experimental switch in Settings to ask read-only
            questions with your Gemini key.
          </p>
          <Link
            to="/settings"
            className="mt-4 inline-flex items-center justify-center min-h-11 min-w-11 px-4 border border-v2-accent/60 hover:border-v2-accent text-v2-cream font-v2-ui text-sm rounded-xs outline-hidden focus-visible:ring-2 focus-visible:ring-v2-accent transition-colors"
          >
            Open Settings
          </Link>
        </section>
      ) : (
        <>
          {!resolvedKey && (
            <section
              aria-label="Gemini key needed"
              className="bg-v2-surface border border-v2-hairline rounded-xs p-4 mb-6"
            >
              <p className="font-v2-ui text-sm text-v2-cream leading-relaxed">
                Copilot needs a Gemini key stored on this device. Add one under AI setup on the AI page.
              </p>
              <Link
                to="/concepts"
                className="mt-3 inline-flex items-center justify-center min-h-11 min-w-11 px-4 border border-v2-hairline hover:border-v2-accent text-v2-cream font-v2-ui text-sm rounded-xs outline-hidden focus-visible:ring-2 focus-visible:ring-v2-accent transition-colors"
              >
                Open AI setup
              </Link>
            </section>
          )}

          <div className="mb-6">
            <p className="font-v2-ui text-xs uppercase tracking-widest text-v2-muted mb-2">
              Try asking
            </p>
            <div className="flex flex-col gap-2">
              {EXAMPLE_QUESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setQuestion(prompt)}
                  className="text-left min-h-11 min-w-11 px-3.5 py-2.5 bg-v2-surface border border-v2-hairline hover:border-v2-accent rounded-xs font-v2-ui text-sm text-v2-cream outline-hidden focus-visible:ring-2 focus-visible:ring-v2-accent transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="bg-v2-surface border border-v2-hairline rounded-xs p-4"
          >
            <label
              htmlFor={questionId}
              className="block font-v2-ui text-xs uppercase tracking-widest text-v2-muted mb-2"
            >
              Your question
            </label>
            <textarea
              id={questionId}
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Which top-ranked artists fit my ideas and are at a nearby show or guest spot?"
              className="w-full bg-v2-ink border border-v2-hairline rounded-xs px-3 py-2.5 font-v2-ui text-sm text-v2-cream placeholder:text-v2-muted outline-hidden focus-visible:ring-2 focus-visible:ring-v2-accent"
            />
            <div className="flex flex-wrap items-center gap-3 mt-3">
              <button
                type="submit"
                disabled={!resolvedKey || loading || !question.trim()}
                className="inline-flex items-center justify-center min-h-11 min-w-11 px-5 bg-v2-accent text-v2-cream font-v2-ui text-sm rounded-xs disabled:opacity-50 outline-hidden focus-visible:ring-2 focus-visible:ring-v2-cream transition-opacity"
              >
                {loading ? 'Checking library…' : 'Ask'}
              </button>
              {(question || result || error) && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center justify-center min-h-11 min-w-11 px-4 border border-v2-hairline hover:border-v2-muted text-v2-muted hover:text-v2-cream font-v2-ui text-sm rounded-xs outline-hidden focus-visible:ring-2 focus-visible:ring-v2-accent transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="font-v2-ui text-xs text-v2-muted mt-3 leading-relaxed">
              Read-only · single question (no chat history). Sends minimal text metadata only with
              your Gemini key — never free-text notes or photos.
            </p>
          </form>

          {error && (
            <div
              role="alert"
              className="mt-6 bg-v2-surface border border-v2-accent rounded-xs p-4"
            >
              <p className="font-v2-ui text-sm text-v2-cream">{error}</p>
            </div>
          )}

          <div aria-live="polite" className="mt-6 space-y-4">
            {result && (
              <>
                <section
                  aria-label="Copilot answer"
                  className="bg-v2-surface border border-v2-hairline rounded-xs p-5"
                >
                  <p
                    className={`font-v2-ui text-xs uppercase tracking-widest mb-2 ${
                      result.declined ? 'text-v2-accent' : 'text-v2-muted'
                    }`}
                  >
                    {result.declined ? 'Declined' : 'Answer'}
                  </p>
                  <div className="space-y-3">
                    {paragraphs.map((para, idx) => (
                      <p key={idx} className="font-v2-ui text-sm text-v2-cream leading-relaxed whitespace-pre-line">
                        {para}
                      </p>
                    ))}
                  </div>
                </section>

                {result.citations?.length > 0 && (
                  <section
                    aria-label="Referenced records"
                    className="bg-v2-surface border border-v2-hairline rounded-xs p-4"
                  >
                    <h2 className="font-v2-ui text-xs uppercase tracking-widest text-v2-muted mb-3">
                      Referenced in Sable
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {result.citations.map((citation) => (
                        <Link
                          key={`${citation.kind}-${citation.id}`}
                          to={citation.to}
                          className="flex items-center justify-between gap-3 min-h-11 min-w-11 px-3.5 py-2.5 bg-v2-ink border border-v2-hairline hover:border-v2-accent rounded-xs outline-hidden focus-visible:ring-2 focus-visible:ring-v2-accent transition-colors"
                        >
                          <span className="min-w-0">
                            <span className="block font-v2-ui text-sm text-v2-cream truncate">
                              {citation.label}
                            </span>
                            <span className="block font-v2-ui text-xs text-v2-muted truncate">
                              {citation.detail}
                            </span>
                          </span>
                          <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-v2-muted" />
                        </Link>
                      ))}
                    </div>
                  </section>
                )}

                <section
                  aria-label="Tools called"
                  className="bg-v2-surface border border-v2-hairline rounded-xs p-4"
                >
                  <h2 className="font-v2-ui text-xs uppercase tracking-widest text-v2-muted mb-2">
                    Tools called
                  </h2>
                  {result.toolCalls?.length > 0 ? (
                    <ul className="space-y-1.5">
                      {result.toolCalls.map((tool, idx) => (
                        <li key={`${tool.name}-${idx}`} className="font-v2-ui text-xs text-v2-cream">
                          <span className="text-v2-accent">{tool.name}</span>
                          <span className="text-v2-muted"> ({formatArgs(tool.args)})</span>
                          {' — '}
                          <span>{tool.ok ? tool.summary : tool.error}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="font-v2-ui text-xs text-v2-muted">No tools called.</p>
                  )}
                </section>

                <section
                  aria-label="Sent to Gemini"
                  className="bg-v2-surface border border-v2-hairline rounded-xs p-4"
                >
                  <h2 className="font-v2-ui text-xs uppercase tracking-widest text-v2-muted mb-1">
                    Sent to Gemini
                  </h2>
                  <p className="font-v2-ui text-xs text-v2-cream leading-relaxed">
                    {result.sentSummary}
                  </p>
                  {result.sentToGemini && result.model && (
                    <p className="font-v2-ui text-xs text-v2-muted mt-1">
                      Model: {result.model}
                    </p>
                  )}
                </section>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
