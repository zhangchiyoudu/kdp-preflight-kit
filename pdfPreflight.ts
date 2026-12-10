import type { PDFDocumentProxy } from 'pdfjs-dist'

export type PdfPageMeta = {
  pageNumber: number
  widthIn: number
  heightIn: number
  boxRead: 'CropBox / visible page box'
}

export type LoadedPdfBook = {
  fileName: string
  totalPages: number
  inspectedPages: number
  uncheckedPages: number
  pages: PdfPageMeta[]
  renderPage: (pageNumber: number) => Promise<HTMLCanvasElement>
  destroy: () => Promise<void>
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
 * without rasterizing them; canvases are rendered lazily on demand with an LRU cap of 12.
 */
export async function loadPdfBook(file: File, maxPages = 828): Promise<LoadedPdfBook> {
  const pdfjs = await getPdfJs()
  const bytes = new Uint8Array(await file.arrayBuffer())
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
  })
  const doc: PDFDocumentProxy = await loadingTask.promise
  const totalPages = doc.numPages
  const count = Math.min(totalPages, maxPages)
  const pages: PdfPageMeta[] = []
  for (let p = 1; p <= count; p++) {
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 1 })
    pages.push({
      pageNumber: p,
      widthIn: Number((viewport.width / 72).toFixed(4)),
      heightIn: Number((viewport.height / 72).toFixed(4)),
      boxRead: 'CropBox / visible page box',
    })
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

  return {
    fileName: file.name,
    totalPages,
    inspectedPages: count,
    uncheckedPages: Math.max(0, totalPages - count),
    pages,
    renderPage,
    destroy,
  }
}
