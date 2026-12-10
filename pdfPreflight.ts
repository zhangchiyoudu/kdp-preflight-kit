import type { PDFDocumentProxy } from 'pdfjs-dist'

export type PdfPageMeta = {
  pageNumber: number
  widthIn: number
  heightIn: number
  boxRead: 'CropBox / visible page box'
  readError?: string
}

export type LoadedPdfBook = {
  fileName: string
  totalPages: number
  inspectedPages: number
  uncheckedPages: number
  failedPages: number[]
  partial: boolean
  pages: PdfPageMeta[]
  renderPage: (pageNumber: number) => Promise<HTMLCanvasElement>
  destroy: () => Promise<void>
}

export type LoadPdfOptions = {
  maxPages?: number
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null

async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, workerModule] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ])
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default
      return pdfjs
    })()
  }
  return pdfjsPromise
}

/**
 * Reads physical page dimensions across up to 828 pages (the KDP paperback maximum)
 * in UI-friendly batches without rasterizing them. Supports cancellation (returning
 * partial results) and per-page error isolation; canvases are rendered lazily on demand.
 */
export async function loadPdfBook(
  file: File,
  maxPagesOrOptions: number | LoadPdfOptions = 828,
): Promise<LoadedPdfBook> {
  const options: LoadPdfOptions = typeof maxPagesOrOptions === 'number'
    ? { maxPages: maxPagesOrOptions }
    : maxPagesOrOptions
  const maxPages = options.maxPages ?? 828
  const { signal, onProgress } = options

  const pdfjs = await getPdfJs()
  const bytes = new Uint8Array(await file.arrayBuffer())
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
  })
  const doc: PDFDocumentProxy = await loadingTask.promise
  const totalPages = doc.numPages
  const targetCount = Math.min(totalPages, maxPages)
  const pages: PdfPageMeta[] = []
  const failedPages: number[] = []
  let partial = false

  onProgress?.(0, targetCount)

  const batchSize = 25
  for (let p = 1; p <= targetCount; p++) {
    if (signal?.aborted) {
      partial = true
      break
    }
    try {
      const page = await doc.getPage(p)
      const viewport = page.getViewport({ scale: 1 })
      if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) || viewport.width <= 0 || viewport.height <= 0) {
        throw new Error('Invalid page box dimensions')
      }
      pages.push({
        pageNumber: p,
        widthIn: Number((viewport.width / 72).toFixed(4)),
        heightIn: Number((viewport.height / 72).toFixed(4)),
        boxRead: 'CropBox / visible page box',
      })
    } catch {
      failedPages.push(p)
      pages.push({
        pageNumber: p,
        widthIn: 0,
        heightIn: 0,
        boxRead: 'CropBox / visible page box',
        readError: 'Page failed to read',
      })
    }
    if (p % batchSize === 0 || p === targetCount) {
      onProgress?.(p, targetCount)
      if (p < targetCount) {
        await new Promise<void>(resolve => window.setTimeout(resolve, 0))
      }
    }
  }

  const cache = new Map<number, HTMLCanvasElement>()

  async function renderPage(pageNumber: number): Promise<HTMLCanvasElement> {
    const cached = cache.get(pageNumber)
    if (cached) return cached
    const page = await doc.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const longEdge = Math.max(base.width, base.height, 1)
    const renderScale = Math.min(2.6, Math.max(1.2, 1600 / longEdge))
    const viewport = page.getViewport({ scale: renderScale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: ctx, viewport }).promise
    // Cap cached rendered pages to keep browser memory light on large manuscripts.
    if (cache.size >= 12) {
      const oldestKey = cache.keys().next().value
      if (oldestKey !== undefined) cache.delete(oldestKey)
    }
    cache.set(pageNumber, canvas)
    return canvas
  }

  async function destroy() {
    cache.clear()
    try {
      await loadingTask.destroy()
    } catch {
      /* Ignore cleanup error on already-destroyed document. */
    }
  }

  const inspectedPages = pages.length
  return {
    fileName: file.name,
    totalPages,
    inspectedPages,
    uncheckedPages: Math.max(0, totalPages - inspectedPages),
    failedPages,
    partial,
    pages,
    renderPage,
    destroy,
  }
}
