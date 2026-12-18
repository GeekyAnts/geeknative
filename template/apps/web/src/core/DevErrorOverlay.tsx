import { useEffect, useState } from 'react'
import { strings } from '#/generated/strings'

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
    <div className="fixed inset-x-0 bottom-0 z-50 p-lg">
      <div className="flex max-h-[50vh] flex-col gap-sm overflow-hidden rounded-lg bg-error p-md text-on-error">
        <div className="flex shrink-0 items-center gap-md">
          <p className="min-w-0 flex-1 text-title">{report.kind === 'build' ? 'Build error' : 'Logic error'}</p>
          <button
            type="button"
            className="inline-flex min-h-touch-target shrink-0 items-center rounded-full bg-on-error px-lg py-xs text-label text-error"
            onClick={() => setReport(null)}
          >
            {strings.devErrorDismiss}
          </button>
        </div>
        <div className="flex min-h-0 flex-col gap-sm overflow-auto">
          <p className="text-body whitespace-pre-wrap">{report.message}</p>
          {location ? <p className="font-mono text-body">{location}</p> : null}
          {report.at ? <p className="font-mono text-body">{strings.devErrorInLocation({ at: report.at })}</p> : null}
          {report.trace ? <pre className="font-mono text-caption whitespace-pre-wrap">{report.trace}</pre> : null}
        </div>
      </div>
    </div>
  )
}
