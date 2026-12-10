import { inspectPdfBoxesFromBytes } from './pdfBoxParser'

type StartMsg = { type: 'start'; buffer: ArrayBuffer; maxPages: number }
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
    const report = await inspectPdfBoxesFromBytes(bytes, {
      maxPages: msg.maxPages,
      isCancelled: () => cancelled,
      onProgress: (done, total) => {
        self.postMessage({ type: 'progress', done, total })
      },
    })
    self.postMessage({ type: 'done', report })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse PDF page boxes'
    self.postMessage({ type: 'error', message })
  }
}
