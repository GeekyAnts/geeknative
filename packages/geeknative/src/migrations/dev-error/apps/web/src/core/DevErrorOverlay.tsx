import { useEffect, useState } from 'react'

type DevReport = {
  kind?: string
  message: string
  location?: { file?: string; line?: number; column?: number }
  at?: string
  trace?: string
}

/**
 * Debug panel for a shared-logic failure. Vite already draws its own overlay for
 * TypeScript and React compile errors, so this one does not repeat those.
 * Production builds drop the panel because `import.meta.env.DEV` is false.
 */
export function DevErrorOverlay() {
  if (!import.meta.env.DEV) return null
  return <DevErrorOverlayLive />
}

function DevErrorOverlayLive() {
  const [report, setReport] = useState<DevReport | null>(null)
  useEffect(() => {
    const onError = (event: Event) => {
      const detail = (event as CustomEvent<DevReport>).detail
      if (!detail || typeof detail.message !== 'string') return
      setReport(detail)
    }
    window.addEventListener('geeknative-error', onError)
    return () => window.removeEventListener('geeknative-error', onError)
  }, [])
  if (!report) return null
  const location = report.location?.file
    ? `${report.location.file}:${report.location.line}:${report.location.column ?? 1}`
    : null
  return (
    <div className="fixed inset-x-4 bottom-4 z-50 max-h-[50vh] overflow-auto rounded-lg border border-red-800 bg-red-950 p-4 text-red-50 shadow-lg">
      <div className="flex items-start justify-between gap-4">
        <p className="font-semibold">{report.kind === 'build' ? 'Build error' : 'Logic error'}</p>
        <button type="button" className="text-sm underline" onClick={() => setReport(null)}>
          Dismiss
        </button>
      </div>
      <p className="mt-2 whitespace-pre-wrap">{report.message}</p>
      {location ? <p className="mt-2 font-mono text-sm">{location}</p> : null}
      {report.at ? <p className="mt-1 font-mono text-sm">in {report.at}</p> : null}
      {report.trace ? <pre className="mt-2 overflow-auto font-mono text-xs whitespace-pre-wrap">{report.trace}</pre> : null}
    </div>
  )
}
