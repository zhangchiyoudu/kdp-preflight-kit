import type { DeepBoxReport } from './pdfBoxParser'

export type { BoxSource, DeepBoxReport, DisplayRectIn, PageBoxFlag, PageBoxInspection, ParsedBox, RawRect } from './pdfBoxParser'

export class BoxInspectorLoadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BoxInspectorLoadError'
  }
}

let boxWorkerBooted = false

export function isBoxInspectorReady() {
  return boxWorkerBooted
}

/**
 * Inspects MediaBox, CropBox, TrimBox, BleedBox, Rotate, and UserUnit in a dedicated
 * local Web Worker from a fresh read of the original File (never reusing PDF.js's
 * transferred ArrayBuffer). Supports cancellation and releases Worker memory on exit.
 */
export async function inspectPdfPrintBoxes(
  file: File,
  options: {
    maxPages?: number
    signal?: AbortSignal
    onProgress?: (done: number, total: number) => void
  } = {},
): Promise<DeepBoxReport> {
  const maxPages = options.maxPages ?? 828
  const buffer = await file.arrayBuffer()

  return new Promise<DeepBoxReport>((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./pdfBoxes.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      reject(new BoxInspectorLoadError('Print-box inspector worker could not be started in this browser.'))
      return
    }

    let settled = false
    const cleanup = () => {
      options.signal?.removeEventListener('abort', onAbort)
      worker.terminate()
    }

    const onAbort = () => {
      try {
        worker.postMessage({ type: 'cancel' })
      } catch {
        /* Worker may already be terminating. */
      }
    }

    if (options.signal) {
      if (options.signal.aborted) {
        cleanup()
        reject(new Error('Cancelled before start'))
        return
      }
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data
      if (!data) return
      if (data.type === 'progress') {
        boxWorkerBooted = true
        options.onProgress?.(data.done, data.total)
        return
      }
      if (data.type === 'done' && !settled) {
        boxWorkerBooted = true
        settled = true
        cleanup()
        resolve(data.report as DeepBoxReport)
        return
      }
      if (data.type === 'error' && !settled) {
        settled = true
        cleanup()
        reject(new Error(data.message || 'Could not parse PDF page-box dictionaries.'))
      }
    }

    worker.onerror = () => {
      if (settled) return
      settled = true
      cleanup()
      if (!boxWorkerBooted) {
        reject(
          new BoxInspectorLoadError(
            'Print-box inspector module could not be downloaded (offline or network interrupted). Reconnect and click Retry.',
          ),
        )
      } else {
        reject(new Error('Print-box inspector encountered a worker error while parsing this PDF.'))
      }
    }

    worker.postMessage({ type: 'start', buffer, maxPages }, [buffer])
  })
}
