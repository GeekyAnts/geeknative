import React, { useEffect, useMemo, useState } from 'react'
import { pause, reset, resume, snapshot } from './collector.js'

function isDev() {
  try {
    return Boolean(import.meta.env?.DEV ?? true)
  } catch {
    return true
  }
}

/** Debug metrics panel. Production builds render nothing. */
export function DebugOverlay() {
  if (!isDev()) return null
  return <DebugOverlayLive />
}

function DebugOverlayLive() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('updates')
  const [expanded, setExpanded] = useState(/** @type {string | null} */ (null))
  const [metrics, setMetrics] = useState(snapshot)

  useEffect(() => {
    const id = setInterval(() => setMetrics(snapshot()), 500)
    return () => clearInterval(id)
  }, [])

  const rows = useMemo(() => {
    const filtered = metrics.components.filter((row) => row.component.toLowerCase().includes(query.trim().toLowerCase()))
    return filtered.sort((left, right) => {
      if (sort === 'duration') return right.maxDurationMs - left.maxDurationMs
      return right.updates - left.updates
    })
  }, [metrics, query, sort])

  const slow = [...metrics.components].sort((left, right) => right.maxDurationMs - left.maxDurationMs).slice(0, 3)

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={chipStyle}
      >
        UI updates {metrics.totalUpdates}
      </button>
    )
  }

  return (
    <aside style={panelStyle}>
      <header style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <strong>UI updates</strong>
        <button type="button" onClick={() => setOpen(false)}>Close</button>
      </header>
      <p style={{ margin: '8px 0' }}>
        {metrics.totalUpdates} executions · {metrics.components.length} components
        {metrics.paused ? ' · paused' : ''}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" />
        <button type="button" onClick={() => setSort('updates')}>Sort updates</button>
        <button type="button" onClick={() => setSort('duration')}>Sort duration</button>
        <button type="button" onClick={() => { metrics.paused ? resume() : pause(); setMetrics(snapshot()) }}>
          {metrics.paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" onClick={() => { reset(); setMetrics(snapshot()) }}>Reset</button>
      </div>
      <section>
        <strong>Slow components</strong>
        <ul>
          {slow.map((row) => (
            <li key={`slow-${row.component}`}>{row.component}: {row.maxDurationMs.toFixed(2)} ms</li>
          ))}
        </ul>
      </section>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr>
            <th align="left">Component</th>
            <th align="right">Updates</th>
            <th align="right">Last ms</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <FragmentRow
              key={row.component}
              row={row}
              expanded={expanded === row.component}
              onToggle={() => setExpanded(expanded === row.component ? null : row.component)}
            />
          ))}
        </tbody>
      </table>
      <section>
        <strong>Recent</strong>
        <ul>
          {metrics.history.slice(-8).reverse().map((event, index) => (
            <li key={`${event.timestamp}-${index}`}>{event.component} · {event.reason} · {event.durationMs.toFixed(2)} ms</li>
          ))}
        </ul>
      </section>
    </aside>
  )
}

function FragmentRow({ row, expanded, onToggle }) {
  return (
    <>
      <tr onClick={onToggle} style={{ cursor: 'pointer' }}>
        <td>{row.component}</td>
        <td align="right">{row.updates}</td>
        <td align="right">{row.lastDurationMs.toFixed(2)}</td>
      </tr>
      {expanded
        ? (row.instances ?? []).map((instance) => (
            <tr key={instance.instanceId}>
              <td style={{ paddingLeft: 16 }}>{instance.instanceId}</td>
              <td align="right">{instance.updates}</td>
              <td align="right">{instance.lastDurationMs.toFixed(2)}</td>
            </tr>
          ))
        : null}
    </>
  )
}

const chipStyle = {
  position: 'fixed',
  right: 16,
  bottom: 16,
  zIndex: 40,
  padding: '8px 12px',
  borderRadius: 999,
  border: '1px solid #222',
  background: '#111',
  color: '#fff',
}

const panelStyle = {
  position: 'fixed',
  right: 16,
  bottom: 16,
  zIndex: 40,
  width: 'min(420px, calc(100vw - 32px))',
  maxHeight: '70vh',
  overflow: 'auto',
  padding: 12,
  borderRadius: 12,
  background: '#111',
  color: '#fff',
  fontFamily: 'ui-sans-serif, system-ui, sans-serif',
}
