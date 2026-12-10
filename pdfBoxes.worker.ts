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
    const rawMsg = err instanceof Error ? err.message : 'Failed to inspect PDF internals'
    const isEncrypted =
      (err instanceof Error && err.name === 'EncryptedPDFError') ||
      /encrypted/i.test(rawMsg)
    const message = isEncrypted
      ? 'Encrypted or password-protected PDF detected (permissions: unknown). Amazon KDP requires unlocked, unencrypted PDFs — remove password/security restrictions and re-export.'
      : `Could not parse PDF internals: ${rawMsg}`
    self.postMessage({ type: 'error', message })
  }
}
