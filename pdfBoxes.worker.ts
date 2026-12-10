import { inspectPdfBoxesFromBytes } from './pdfBoxParser'
import { inspectPdfFontsAndImagesFromBytes } from './pdfDeepAudit'

type StartMsg = { type: 'start'; mode: 'boxes' | 'fonts-images'; buffer: ArrayBuffer; maxPages: number }
type CancelMsg = { type: 'cancel' }

let cancelled = false

self.onmessage = async (event: MessageEvent<StartMsg | CancelMsg>) => {
  const msg = event.data
  if (msg.type === 'cancel') {
    cancelled = true
    return
  }
  cancelled = false
  try {
    const bytes = new Uint8Array(msg.buffer)
    const opts = {
      maxPages: msg.maxPages,
      isCancelled: () => cancelled,
      onProgress: (done: number, total: number) => {
        self.postMessage({ type: 'progress', done, total })
      },
    }
    const report = msg.mode === 'fonts-images'
      ? await inspectPdfFontsAndImagesFromBytes(bytes, opts)
      : await inspectPdfBoxesFromBytes(bytes, opts)
    self.postMessage({ type: 'done', report })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to inspect PDF internals'
    self.postMessage({ type: 'error', message })
  }
}
