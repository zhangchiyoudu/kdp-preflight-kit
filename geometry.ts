export const trims = [
  { id: 'square', width: 8.5, height: 8.5, label: '8.5″ × 8.5″ · Square' },
  { id: 'portrait', width: 8, height: 10, label: '8″ × 10″ · Portrait' },
  { id: 'landscape', width: 8.25, height: 6, label: '8.25″ × 6″ · Landscape' },
  { id: 'workbook', width: 7, height: 10, label: '7″ × 10″ · Workbook' },
  { id: 'trade', width: 6, height: 9, label: '6″ × 9″ · Trade' },
  { id: 'large', width: 8.5, height: 11, label: '8.5″ × 11″ · Activity' },
] as const

/**
 * Official Amazon KDP US Case Laminate Hardcover trim sizes (5 trims only).
 * Source: https://kdp.amazon.com/en_US/help/topic/G201834180 & https://kdp.amazon.com/cover-calculator
 */
export const hardcoverTrims = [
  { id: 'hc-5.5x8.5', width: 5.5, height: 8.5, label: '5.5″ × 8.5″ · Hardcover' },
  { id: 'hc-6x9', width: 6, height: 9, label: '6″ × 9″ · Hardcover' },
  { id: 'hc-6.14x9.21', width: 6.14, height: 9.21, label: '6.14″ × 9.21″ · Hardcover' },
  { id: 'hc-7x10', width: 7, height: 10, label: '7″ × 10″ · Hardcover' },
  { id: 'hc-8.25x11', width: 8.25, height: 11, label: '8.25″ × 11″ · Hardcover' },
] as const

export const paperStocks = [
  { id: 'premium-color', label: 'Premium color (picture books)', thickness: 0.002347 },
  { id: 'standard-color', label: 'Standard color', thickness: 0.002252 },
  { id: 'white', label: 'Black & white · White paper', thickness: 0.002252 },
  { id: 'cream', label: 'Black & white · Cream paper', thickness: 0.0025 },
] as const

/**
 * Standard Color is not available for KDP Case Laminate Hardcover.
 */
export const hardcoverPaperStocks = [
  { id: 'white', label: 'Black & white · White paper', thickness: 0.002252 },
  { id: 'cream', label: 'Black & white · Cream paper', thickness: 0.0025 },
  { id: 'premium-color', label: 'Premium color · White paper', thickness: 0.002347 },
] as const

export type BindingType = 'paperback' | 'hardcover'
export type ReadingDirection = 'ltr' | 'rtl'
export type Trim = (typeof trims)[number]
export type HardcoverTrim = (typeof hardcoverTrims)[number]
export type AnyTrim = Trim | HardcoverTrim
export type PaperStock = (typeof paperStocks)[number]
export type HardcoverPaperStock = (typeof hardcoverPaperStocks)[number]
export type PageView = 'right' | 'left' | 'spread' | 'cover'

export const MM_PER_INCH = 25.4
export const HARDCOVER_PAGE_LIMITS: PageRange = { min: 76, max: 550 }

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

export function pageRangeFor(
  trim: AnyTrim,
  paper: PaperStock | HardcoverPaperStock,
  view: PageView,
  binding: BindingType = 'paperback',
): PageRange {
  if (binding === 'hardcover') return HARDCOVER_PAGE_LIMITS
  const pbTrimId = trim.id as Trim['id']
  const pbLimits = KDP_PAGE_LIMITS[pbTrimId] ?? KDP_PAGE_LIMITS.square
  if (view === 'cover') return pbLimits[paper.id as PaperStock['id']] ?? pbLimits.white
  const stocks = Object.values(pbLimits)
  return {
    min: Math.min(...stocks.map(s => s.min)),
    max: Math.max(...stocks.map(s => s.max)),
  }
}

export function validatePageCount(
  pages: number,
  trim: AnyTrim,
  paper: PaperStock | HardcoverPaperStock,
  view: PageView,
  binding: BindingType = 'paperback',
) {
  const range = pageRangeFor(trim, paper, view, binding)
  const isInt = Number.isInteger(pages)
  const valid = isInt && pages >= range.min && pages <= range.max
  const clamped = Number.isFinite(pages)
    ? Math.min(range.max, Math.max(range.min, Math.round(pages)))
    : range.min
  const reason = valid
    ? ''
    : binding === 'hardcover'
      ? `KDP Cover Calculator enforces ${range.min}–${range.max} pages for Case Laminate hardcover (Print Options table lists 75–550; entered ${pages}).`
      : view === 'cover'
        ? `KDP requires ${range.min}–${range.max} pages for ${trim.width}″ × ${trim.height}″ on ${paper.label} (entered ${pages}).`
        : `KDP paperback range for ${trim.width}″ × ${trim.height}″ is ${range.min}–${range.max} pages (entered ${pages}).`
  return { valid, min: range.min, max: range.max, clamped, reason }
}

/**
 * KDP prints paperback sheets in even page counts; an odd manuscript page count is
 * rounded up by 1 blank final page when computing spine thickness.
 * Note: Hardcover Cover Calculator uses the entered page count directly (accepts odd counts).
 */
export function printedPageCount(pages: number, binding: BindingType = 'paperback') {
  if (binding === 'hardcover') return pages
  return pages % 2 === 0 ? pages : pages + 1
}

export function gutterForPages(pages: number) {
  if (pages <= 150) return 0.375
  if (pages <= 300) return 0.5
  if (pages <= 500) return 0.625
  if (pages <= 700) return 0.75
  return 0.875
}

export type HardcoverMetrics = {
  wrapMm: number
  hingeMm: number
  safeInsetMm: number
  frontBoardWidthMm: number
  frontBoardHeightMm: number
  spineMm: number
  fullWidthMm: number
  fullHeightMm: number
  wrapIn: number
  hingeIn: number
  safeInsetIn: number
  frontBoardWidthIn: number
  frontBoardHeightIn: number
}

export function pageGeometry(
  trim: AnyTrim,
  withBleed: boolean,
  view: PageView,
  pages: number,
  paper: PaperStock | HardcoverPaperStock = paperStocks[0],
  binding: BindingType = 'paperback',
  direction: ReadingDirection = 'ltr',
) {
  const effectiveDirection: ReadingDirection = binding === 'hardcover' ? 'ltr' : direction
  const printedPages = printedPageCount(pages, binding)
  const pageLimits = pageRangeFor(trim, paper, view, binding)

  if (binding === 'hardcover') {
    // Keep unrounded mm intermediates matching KDP US Case Laminate Cover Calculator, convert to inches last.
    const wrapMm = 15
    const hingeMm = 10
    const safeInsetMm = 16 // 0.635" / 16 mm from board edge per KDP Hardcover Help
    const trimWidthMm = trim.width * MM_PER_INCH
    const trimHeightMm = trim.height * MM_PER_INCH
    const frontBoardWidthMm = trimWidthMm + 5
    const frontBoardHeightMm = trimHeightMm + 6
    const spineMm = 4.8 + pages * paper.thickness * MM_PER_INCH
    const fullWidthMm = 2 * frontBoardWidthMm + spineMm + 2 * wrapMm
    const fullHeightMm = frontBoardHeightMm + 2 * wrapMm

    const wrapIn = wrapMm / MM_PER_INCH
    const hingeIn = hingeMm / MM_PER_INCH
    const safeInsetIn = safeInsetMm / MM_PER_INCH
    const frontBoardWidthIn = frontBoardWidthMm / MM_PER_INCH
    const frontBoardHeightIn = frontBoardHeightMm / MM_PER_INCH
    const spineWidth = spineMm / MM_PER_INCH
    const width = fullWidthMm / MM_PER_INCH
    const height = fullHeightMm / MM_PER_INCH

    const hardcover: HardcoverMetrics = {
      wrapMm,
      hingeMm,
      safeInsetMm,
      frontBoardWidthMm,
      frontBoardHeightMm,
      spineMm,
      fullWidthMm,
      fullHeightMm,
      wrapIn,
      hingeIn,
      safeInsetIn,
      frontBoardWidthIn,
      frontBoardHeightIn,
    }

    return {
      binding,
      direction: effectiveDirection,
      width,
      height,
      pageWidth: frontBoardWidthIn + wrapIn,
      trimWidth: trim.width,
      trimHeight: trim.height,
      bleed: wrapIn,
      view: 'cover' as PageView,
      gutter: gutterForPages(pages),
      outerSafe: wrapIn + safeInsetIn,
      printedPages,
      spineWidth,
      spineTextAllowed: pages >= 80,
      spineTextSafeMargin: 0.0625,
      pageLimits,
      paper,
      hardcover,
      targetWidth: Math.ceil(width * 300),
      targetHeight: Math.ceil(height * 300),
    }
  }

  if (view === 'cover') {
    const bleed = 0.125
    const spineWidth = Number((printedPages * paper.thickness).toFixed(4))
    const width = Number((trim.width * 2 + spineWidth + 2 * bleed).toFixed(4))
    const height = Number((trim.height + 2 * bleed).toFixed(4))
    return {
      binding,
      direction: effectiveDirection,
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
      hardcover: null as HardcoverMetrics | null,
      targetWidth: Math.ceil(width * 300),
      targetHeight: Math.ceil(height * 300),
    }
  }
  const bleed = withBleed ? 0.125 : 0
  const pageWidth = trim.width + bleed
  const width = pageWidth * (view === 'spread' ? 2 : 1)
  const height = trim.height + 2 * bleed
  return {
    binding,
    direction: effectiveDirection,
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
    hardcover: null as HardcoverMetrics | null,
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
  const rawBinding = params.get('binding')
  const rawTrimParam = params.get('trim')
  const rawDir = params.get('dir')
  const isHardcover = rawBinding === 'hardcover' || Boolean(rawTrimParam?.startsWith('hc-'))
  const binding: BindingType = isHardcover ? 'hardcover' : 'paperback'
  const direction: ReadingDirection = !isHardcover && rawDir === 'rtl' ? 'rtl' : 'ltr'

  if (binding === 'hardcover') {
    const hcTrim = hardcoverTrims.find(t => t.id === rawTrimParam) ?? hardcoverTrims[1] // default 6x9
    const hcPaper = hardcoverPaperStocks.find(p => p.id === params.get('paper')) ?? hardcoverPaperStocks[0] // default white
    const rawPages = Number(params.get('pages'))
    const pageCheck = Number.isInteger(rawPages) && rawPages > 0
      ? validatePageCount(rawPages, hcTrim, hcPaper, 'cover', 'hardcover')
      : null
    const pages = pageCheck ? (pageCheck.valid ? rawPages : pageCheck.clamped) : 100
    const pagesAdjusted = Boolean(pageCheck && !pageCheck.valid)
    return {
      binding,
      direction: 'ltr' as ReadingDirection,
      trim: undefined as Trim | undefined,
      hcTrim,
      view: 'cover' as PageView,
      paper: undefined as PaperStock | undefined,
      hcPaper,
      pages,
      pagesAdjusted,
      bleed: true as boolean | undefined,
    }
  }

  const trim = trims.find(t => t.id === rawTrimParam)
  const rawView = params.get('view')
  const view: PageView | undefined =
    rawView === 'right' || rawView === 'left' || rawView === 'spread' || rawView === 'cover' ? rawView : undefined
  const paper = paperStocks.find(p => p.id === params.get('paper'))
  const rawPages = Number(params.get('pages'))
  const effectiveTrim = trim ?? trims[0]
  const effectivePaper = paper ?? paperStocks[0]
  const effectiveView = view ?? 'right'
  const pageCheck = Number.isInteger(rawPages) && rawPages > 0
    ? validatePageCount(rawPages, effectiveTrim, effectivePaper, effectiveView, 'paperback')
    : null
  const pages = pageCheck ? (pageCheck.valid ? rawPages : pageCheck.clamped) : undefined
  const pagesAdjusted = Boolean(pageCheck && !pageCheck.valid)
  const rawBleed = params.get('bleed')
  const bleed = rawBleed === '0' ? false : rawBleed === '1' ? true : undefined
  return {
    binding,
    direction,
    trim,
    hcTrim: hardcoverTrims[1],
    view,
    paper,
    hcPaper: hardcoverPaperStocks[0],
    pages,
    pagesAdjusted,
    bleed,
  }
}

export function buildSetupSearch(setup: {
  binding?: BindingType
  direction?: ReadingDirection
  trimId: AnyTrim['id']
  view: PageView
  bleed: boolean
  pages: number
  paperId: PaperStock['id'] | HardcoverPaperStock['id']
}) {
  const params = new URLSearchParams()
  if (setup.binding === 'hardcover') {
    params.set('binding', 'hardcover')
    params.set('trim', setup.trimId)
    params.set('paper', setup.paperId)
    params.set('pages', String(setup.pages))
    return `?${params.toString()}`
  }
  params.set('trim', setup.trimId)
  params.set('view', setup.view)
  params.set('pages', String(setup.pages))
  if (setup.view === 'cover') {
    params.set('paper', setup.paperId)
  } else {
    params.set('bleed', setup.bleed ? '1' : '0')
  }
  if (setup.direction === 'rtl') {
    params.set('dir', 'rtl')
  }
  return `?${params.toString()}`
}
