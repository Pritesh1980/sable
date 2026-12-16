import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import Copilot from '../pages/Copilot'
import { NOTHING_SENT_SUMMARY, SENT_SUMMARY } from '../data/copilot'
import { GEMINI_TEXT_MODEL } from '../data/discovery'

function renderCopilot(props = {}) {
  return render(
    <MemoryRouter>
      <Copilot {...props} />
    </MemoryRouter>
  )
}

describe('Copilot page', () => {
  beforeEach(() => localStorage.clear())

  it('renders an off-state Settings gate when disabled', () => {
    renderCopilot({ enabled: false })
    expect(screen.getByRole('heading', { name: 'Sable Copilot' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open settings/i })).toHaveAttribute('href', '/settings')
    expect(screen.queryByRole('button', { name: 'Ask' })).toBeNull()
  })

  it('prompts for a Gemini key on AI setup and disables Ask when missing', () => {
    renderCopilot({ enabled: true })
    expect(screen.getByRole('link', { name: /open ai setup/i })).toHaveAttribute('href', '/concepts')
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled()
  })

  it('fills the textarea from example prompts without sending automatically', () => {
    const ask = vi.fn()
    renderCopilot({ enabled: true, apiKey: 'test-key', ask })

    const sampleBtn = screen.getByRole('button', {
      name: /which top-ranked artists fit my ideas/i,
    })
    fireEvent.click(sampleBtn)

    expect(screen.getByLabelText(/your question/i)).toHaveValue(sampleBtn.textContent)
    expect(ask).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled()
  })

  it('renders answer, deep-link citations, tools called, and Sent to Gemini disclosure', async () => {
    const ask = vi.fn().mockResolvedValueOnce({
      declined: false,
      answer: 'Zoia (#1) matches Botanical forearm study and is in London next month.',
      toolCalls: [
        { name: 'match_artists_for_idea', args: { ideaTitle: 'Botanical' }, ok: true, summary: '1 artists for "Botanical"' },
      ],
      citations: [
        { kind: 'artist', id: 'zoia', label: 'Zoia', detail: '#1 · London', to: '/gallery?artist=zoia' },
        { kind: 'idea', id: 'idea-1', label: 'Botanical forearm study', detail: 'forearm · idea', to: '/brief?idea=idea-1' },
      ],
      sentToGemini: true,
      sentSummary: SENT_SUMMARY,
      model: GEMINI_TEXT_MODEL,
    })

    renderCopilot({ enabled: true, apiKey: 'test-key', ask })
    fireEvent.change(screen.getByLabelText(/your question/i), {
      target: { value: 'Who fits my botanical idea near London?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))

    expect(await screen.findByText(/Zoia \(#1\) matches Botanical forearm study/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Zoia/i })).toHaveAttribute('href', '/gallery?artist=zoia')
    expect(screen.getByRole('link', { name: /Botanical forearm study/i })).toHaveAttribute('href', '/brief?idea=idea-1')

    expect(screen.getByRole('region', { name: 'Tools called' })).toHaveTextContent('match_artists_for_idea')
    const disclosure = screen.getByRole('region', { name: 'Sent to Gemini' })
    expect(disclosure).toHaveTextContent(SENT_SUMMARY)
    expect(disclosure).toHaveTextContent(GEMINI_TEXT_MODEL)
  })

  it('renders local decline and replaces previous answers when asking a new question', async () => {
    const ask = vi
      .fn()
      .mockResolvedValueOnce({
        declined: false,
        answer: 'First answer about Carlos.',
        toolCalls: [{ name: 'list_artists', args: {}, ok: true, summary: '1 of 1 artists' }],
        citations: [],
        sentToGemini: true,
        sentSummary: SENT_SUMMARY,
        model: GEMINI_TEXT_MODEL,
      })
      .mockResolvedValueOnce({
        declined: true,
        answer: 'Copilot is read-only and cannot edit records.',
        toolCalls: [],
        citations: [],
        sentToGemini: false,
        sentSummary: NOTHING_SENT_SUMMARY,
        model: GEMINI_TEXT_MODEL,
      })

    renderCopilot({ enabled: true, apiKey: 'test-key', ask })
    fireEvent.change(screen.getByLabelText(/your question/i), { target: { value: 'List my artists' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByText('First answer about Carlos.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/your question/i), { target: { value: 'Delete Zoia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))

    await waitFor(() => {
      expect(screen.queryByText('First answer about Carlos.')).toBeNull()
    })
    expect(screen.getByText('Declined')).toBeInTheDocument()
    expect(screen.getByText('Copilot is read-only and cannot edit records.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Sent to Gemini' })).toHaveTextContent(NOTHING_SENT_SUMMARY)
  })

  it('shows an accessible alert on request failure', async () => {
    const ask = vi.fn().mockRejectedValueOnce(new Error('Gemini quota exceeded'))
    renderCopilot({ enabled: true, apiKey: 'test-key', ask })

    fireEvent.change(screen.getByLabelText(/your question/i), { target: { value: 'Who fits?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini quota exceeded')
  })
})
