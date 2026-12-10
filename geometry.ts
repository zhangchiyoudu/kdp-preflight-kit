export const trims = [
  { id: 'square', width: 8.5, height: 8.5, label: '8.5″ × 8.5″ · Square' },
  { id: 'portrait', width: 8, height: 10, label: '8″ × 10″ · Portrait' },
  { id: 'landscape', width: 8.25, height: 6, label: '8.25″ × 6″ · Landscape' },
  { id: 'workbook', width: 7, height: 10, label: '7″ × 10″ · Workbook' },
  { id: 'trade', width: 6, height: 9, label: '6″ × 9″ · Trade' },
  { id: 'large', width: 8.5, height: 11, label: '8.5″ × 11″ · Activity' },
] as const

export const paperStocks = [
  { id: 'premium-color', label: 'Premium color (picture books)', thickness: 0.002347 },
  { id: 'standard-color', label: 'Standard color', thickness: 0.002252 },
  { id: 'white', label: 'Black & white · White paper', thickness: 0.002252 },
  { id: 'cream', label: 'Black & white · Cream paper', thickness: 0.0025 },
] as const

export type Trim = (typeof trims)[number]
export type PaperStock = (typeof paperStocks)[number]
export type PageView = 'right' | 'left' | 'spread' | 'cover'

export type PageRange = { min: number; max: number }

/**
 * Official Amazon KDP US paperback page-count limits by trim size & ink/paper stock.
 * Source: https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6
 */
export const KDP_PAGE_LIMITS: Record<Trim['id'], Record<PaperStock['id'], PageRange>> = {
  trade: {
    white: { min: 24, max: 828 },
    cream: { min: 24, max: 776 },
    'standard-color': { min: 72, max: 600 },
    'premium-color': { min: 24, max: 828 },
  },
  workbook: {
    white: { min: 24, max: 828 },
    cream: { min: 24, max: 776 },
    'standard-color': { min: 72, max: 600 },
    'premium-color': { min: 24, max: 828 },
  },
  portrait: {
    white: { min: 24, max: 828 },
    cream: { min: 24, max: 776 },
    'standard-color': { min: 72, max: 600 },
    'premium-color': { min: 24, max: 828 },
  },
  landscape: {
    white: { min: 24, max: 800 },
    cream: { min: 24, max: 750 },
    'standard-color': { min: 72, max: 600 },
    'premium-color': { min: 24, max: 800 },
  },
  square: {
    white: { min: 24, max: 590 },
    cream: { min: 24, max: 550 },
    'standard-color': { min: 72, max: 600 },
    'premium-color': { min: 24, max: 590 },
  },
  large: {
    white: { min: 24, max: 590 },
    cream: { min: 24, max: 550 },
    'standard-color': { min: 72, max: 600 },
    'premium-color': { min: 24, max: 590 },
  },
}

export function pageRangeFor(trim: Trim, paper: PaperStock, view: PageView): PageRange {
  if (view === 'cover') return KDP_PAGE_LIMITS[trim.id][paper.id]
  const stocks = Object.values(KDP_PAGE_LIMITS[trim.id])
  return {
    min: Math.min(...stocks.map(s => s.min)),
    max: Math.max(...stocks.map(s => s.max)),
  }
}

export function validatePageCount(pages: number, trim: Trim, paper: PaperStock, view: PageView) {
  const range = pageRangeFor(trim, paper, view)
  const isInt = Number.isInteger(pages)
  const valid = isInt && pages >= range.min && pages <= range.max
  const clamped = Number.isFinite(pages)
    ? Math.min(range.max, Math.max(range.min, Math.round(pages)))
    : range.min
  const reason = valid
    ? ''
    : view === 'cover'
      ? `KDP requires ${range.min}–${range.max} pages for ${trim.width}″ × ${trim.height}″ on ${paper.label} (entered ${pages}).`
      : `KDP paperback range for ${trim.width}″ × ${trim.height}″ is ${range.min}–${range.max} pages (entered ${pages}).`
  return { valid, min: range.min, max: range.max, clamped, reason }
}

/**
 * KDP prints paperback sheets in even page counts; an odd manuscript page count is
 * rounded up by 1 blank final page when computing spine thickness.
 */
export function printedPageCount(pages: number) {
  return pages % 2 === 0 ? pages : pages + 1
}

export function gutterForPages(pages: number) {
  if (pages <= 150) return 0.375
  if (pages <= 300) return 0.5
  if (pages <= 500) return 0.625
  if (pages <= 700) return 0.75
  return 0.875
}

export function pageGeometry(
  trim: Trim,
  withBleed: boolean,
  view: PageView,
  pages: number,
  paper: PaperStock = paperStocks[0],
) {
  const printedPages = printedPageCount(pages)
  const pageLimits = pageRangeFor(trim, paper, view)
  if (view === 'cover') {
    const bleed = 0.125
    const spineWidth = Number((printedPages * paper.thickness).toFixed(4))
    const width = Number((trim.width * 2 + spineWidth + 2 * bleed).toFixed(4))
    const height = Number((trim.height + 2 * bleed).toFixed(4))
    return {
      width,
      height,
      pageWidth: trim.width + bleed,
      trimWidth: trim.width,
      trimHeight: trim.height,
      bleed,
      view,
      gutter: gutterForPages(printedPages),
      outerSafe: bleed + 0.125,
      printedPages,
      spineWidth,
      spineTextAllowed: printedPages >= 80,
      spineTextSafeMargin: 0.0625,
      pageLimits,
      paper,
      targetWidth: Math.ceil(width * 300),
      targetHeight: Math.ceil(height * 300),
    }
  }
  const bleed = withBleed ? 0.125 : 0
  const pageWidth = trim.width + bleed
  const width = pageWidth * (view === 'spread' ? 2 : 1)
  const height = trim.height + 2 * bleed
  return {
    width,
    height,
    pageWidth,
    trimWidth: trim.width,
    trimHeight: trim.height,
    bleed,
    view,
    gutter: gutterForPages(printedPages),
    outerSafe: bleed + 0.25,
    printedPages,
    spineWidth: 0,
    spineTextAllowed: false,
    spineTextSafeMargin: 0.0625,
    pageLimits,
    paper,
    targetWidth: Math.ceil(width * 300),
    targetHeight: Math.ceil(height * 300),
  }
}

export type Geometry = ReturnType<typeof pageGeometry>

export function diagnose(width: number, height: number, geometry: Geometry) {
  // Fill the sheet without stretching. The constraining axis sets print density.
  const dpi = Math.min(width / geometry.width, height / geometry.height)
  const ratioError = (width / height) / (geometry.width / geometry.height) - 1
  return { dpi, enoughPixels: dpi >= 300, ratioError, matchesShape: Math.abs(ratioError) <= 0.01 }
}

export type PdfMatchLevel = 'exact' | 'near' | 'mismatch'

export function diagnosePdfPage(widthIn: number, heightIn: number, geometry: Geometry) {
  const exactTolerance = 0.005 // ≤ 0.36 pt rounding variance
  const nearTolerance = 0.02   // ≤ 1.44 pt minor discrepancy; flagged as near, never "Exact"
  const widthDelta = Number((widthIn - geometry.width).toFixed(4))
  const heightDelta = Number((heightIn - geometry.height).toFixed(4))
  const absW = Math.abs(widthDelta)
  const absH = Math.abs(heightDelta)
  const exactMatch = absW <= exactTolerance && absH <= exactTolerance
  const nearMatch = !exactMatch && absW <= nearTolerance && absH <= nearTolerance
  const matchLevel: PdfMatchLevel = exactMatch ? 'exact' : nearMatch ? 'near' : 'mismatch'
  const missingBleed =
    !exactMatch &&
    geometry.view !== 'cover' &&
    geometry.bleed > 0 &&
    Math.abs(widthIn - geometry.trimWidth) <= nearTolerance &&
    Math.abs(heightIn - geometry.trimHeight) <= nearTolerance
  const looksLikeSpread =
    !exactMatch &&
    (geometry.view === 'right' || geometry.view === 'left') &&
    Math.abs(widthIn - geometry.pageWidth * 2) <= 0.05 &&
    Math.abs(heightIn - geometry.height) <= nearTolerance
  const rotated =
    !exactMatch &&
    !nearMatch &&
    Math.abs(geometry.width - geometry.height) > 0.05 &&
    Math.abs(widthIn - geometry.height) <= nearTolerance &&
    Math.abs(heightIn - geometry.width) <= nearTolerance
  return {
    widthIn,
    heightIn,
    widthDelta,
    heightDelta,
    exactMatch,
    nearMatch,
    matchLevel,
    matchesSize: exactMatch,
    missingBleed,
    looksLikeSpread,
    rotated,
  }
}

export type PdfDiagnosis = ReturnType<typeof diagnosePdfPage>

export function parseSetupFromSearch(search: string) {
  const params = new URLSearchParams(search)
  const trim = trims.find(t => t.id === params.get('trim'))
  const rawView = params.get('view')
  const view: PageView | undefined =
    rawView === 'right' || rawView === 'left' || rawView === 'spread' || rawView === 'cover' ? rawView : undefined
  const paper = paperStocks.find(p => p.id === params.get('paper'))
  const rawPages = Number(params.get('pages'))
  const effectiveTrim = trim ?? trims[0]
  const effectivePaper = paper ?? paperStocks[0]
  const effectiveView = view ?? 'right'
  const pageCheck = Number.isInteger(rawPages) && rawPages > 0
    ? validatePageCount(rawPages, effectiveTrim, effectivePaper, effectiveView)
    : null
  const pages = pageCheck ? (pageCheck.valid ? rawPages : pageCheck.clamped) : undefined
  const pagesAdjusted = Boolean(pageCheck && !pageCheck.valid)
  const rawBleed = params.get('bleed')
  const bleed = rawBleed === '0' ? false : rawBleed === '1' ? true : undefined
  return { trim, view, paper, pages, pagesAdjusted, bleed }
}

export function buildSetupSearch(setup: {
  trimId: Trim['id']
  view: PageView
  bleed: boolean
  pages: number
  paperId: PaperStock['id']
}) {
  const params = new URLSearchParams()
  params.set('trim', setup.trimId)
  params.set('view', setup.view)
  params.set('pages', String(setup.pages))
  if (setup.view === 'cover') {
    params.set('paper', setup.paperId)
  } else {
    params.set('bleed', setup.bleed ? '1' : '0')
  }
  return `?${params.toString()}`
}
