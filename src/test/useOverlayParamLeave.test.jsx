import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import useOverlayParam from '../hooks/useOverlayParam'

function Harness() {
  const photo = useOverlayParam('photo')
  const location = useLocation()
  return (
    <div>
      <output aria-label="path">{`${location.pathname}${location.search}`}</output>
      <output aria-label="req">{location.state?.conceptIdeaRequest || ''}</output>
      <button type="button" onClick={() => photo.open('mora.1')}>Open</button>
      <button type="button" onClick={() => photo.leave('/brief', { state: { conceptIdeaRequest: 'req-123' } })}>
        Leave
      </button>
    </div>
  )
}

function renderHarness(initialEntry) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/gallery" element={<Harness />} />
        <Route path="/brief" element={<Harness />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('useOverlayParam.leave navigation options', () => {
  it('forwards location.state when leaving a pushed overlay', () => {
    renderHarness('/gallery')
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(screen.getByLabelText('path')).toHaveTextContent('/gallery?photo=mora.1')

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(screen.getByLabelText('path')).toHaveTextContent('/brief')
    expect(screen.getByLabelText('req')).toHaveTextContent('req-123')
  })

  it('forwards location.state when leaving a deep-linked overlay', () => {
    renderHarness('/gallery?photo=mora.1')
    expect(screen.getByLabelText('path')).toHaveTextContent('/gallery?photo=mora.1')

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(screen.getByLabelText('path')).toHaveTextContent('/brief')
    expect(screen.getByLabelText('req')).toHaveTextContent('req-123')
  })
})
