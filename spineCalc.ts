// Official Amazon KDP paperback spine & full-wrap cover calculator math.
// Sources fetched 2026-12-13 (en_US):
// - Create a Paperback Cover: G201953020
// - Paperback Submission Guidelines: G201857950
// - Set Trim Size, Bleed, and Margins: GVBQ3CMEQW3W2VL6
// Note: KDP Hardcover (Case Laminate, GDTKFJPNQCBTMRV6) publishes no public spine formula
// and is intentionally excluded from formula calculation (never fabricated).

export type SpinePaperId = 'white' | 'cream' | 'groundwood' | 'standard-color' | 'premium-color'
export type WorkbenchTrimId = 'trade' | 'square' | 'large' | 'portrait' | 'workbook' | 'landscape'

export interface PaperSpec {
  id: SpinePaperId
  label: string
  factorIn: number
  altFactorIn?: number
  altNote?: string
  defaultMin: number
  defaultMax: number
  wbPaper?: 'white' | 'cream' | 'standard-color' | 'premium-color'
}

export const SPINE_PAPERS: Record<SpinePaperId, PaperSpec> = {
  white: {
    id: 'white',
    label: 'Black & White · White paper (0.002252″/p)',
    factorIn: 0.002252,
    defaultMin: 24,
    defaultMax: 828,
    wbPaper: 'white',
  },
  cream: {
    id: 'cream',
    label: 'Black & White · Cream paper (0.0025″/p)',
    factorIn: 0.0025,
    defaultMin: 24,
    defaultMax: 776,
    wbPaper: 'cream',
  },
  groundwood: {
    id: 'groundwood',
    label: 'Black & White · Groundwood paper (0.00235″/p)',
    factorIn: 0.00235,
    defaultMin: 24,
    defaultMax: 812,
  },
  'standard-color': {
    id: 'standard-color',
    label: 'Standard Color · White paper (0.002252″/p)',
    factorIn: 0.002252,
    altFactorIn: 0.002347,
    altNote: 'G201953020 lists Standard Color at 0.002252″/p, while G201857950 lists a single generic Color factor of 0.002347″/p.',
    defaultMin: 72,
    defaultMax: 600,
    wbPaper: 'standard-color',
  },
  'premium-color': {
    id: 'premium-color',
    label: 'Premium Color · White paper (0.002347″/p)',
    factorIn: 0.002347,
    defaultMin: 24,
    defaultMax: 828,
    wbPaper: 'premium-color',
  },
}

export interface TrimPreset {
  id: string
  label: string
  widthIn: number
  heightIn: number
  wbTrim?: WorkbenchTrimId
  maxByPaper?: Partial<Record<SpinePaperId, number>>
  noStandardColor?: boolean
}

export const PAPERBACK_TRIMS: readonly TrimPreset[] = [
  { id: '6x9', label: '6″ × 9″ (Trade · Default US)', widthIn: 6, heightIn: 9, wbTrim: 'trade' },
  { id: '5x8', label: '5″ × 8″', widthIn: 5, heightIn: 8 },
  { id: '5.06x7.81', label: '5.06″ × 7.81″', widthIn: 5.06, heightIn: 7.81 },
  { id: '5.25x8', label: '5.25″ × 8″', widthIn: 5.25, heightIn: 8 },
  { id: '5.5x8.5', label: '5.5″ × 8.5″ (Digest)', widthIn: 5.5, heightIn: 8.5 },
  { id: '6.14x9.21', label: '6.14″ × 9.21″ (Royal)', widthIn: 6.14, heightIn: 9.21 },
  { id: '6.69x9.61', label: '6.69″ × 9.61″', widthIn: 6.69, heightIn: 9.61 },
  { id: '7x10', label: '7″ × 10″ (Workbook)', widthIn: 7, heightIn: 10, wbTrim: 'workbook' },
  { id: '7.44x9.69', label: '7.44″ × 9.69″', widthIn: 7.44, heightIn: 9.69 },
  { id: '7.5x9.25', label: '7.5″ × 9.25″', widthIn: 7.5, heightIn: 9.25 },
  { id: '8x10', label: '8″ × 10″ (Portrait)', widthIn: 8, heightIn: 10, wbTrim: 'portrait' },
  { id: '8.25x6', label: '8.25″ × 6″ (Landscape)', widthIn: 8.25, heightIn: 6, wbTrim: 'landscape', maxByPaper: { white: 800, cream: 750, groundwood: 784, 'premium-color': 800 } },
  { id: '8.25x8.25', label: '8.25″ × 8.25″', widthIn: 8.25, heightIn: 8.25, maxByPaper: { white: 800, cream: 750, groundwood: 784, 'premium-color': 800 } },
  { id: '8.5x8.5', label: '8.5″ × 8.5″ (Square Picture Book)', widthIn: 8.5, heightIn: 8.5, wbTrim: 'square', maxByPaper: { white: 590, cream: 550, groundwood: 578, 'premium-color': 590 } },
  { id: '8.5x11', label: '8.5″ × 11″ (Coloring / Activity)', widthIn: 8.5, heightIn: 11, wbTrim: 'large', maxByPaper: { white: 590, cream: 550, groundwood: 578, 'premium-color': 590 } },
  { id: '8.27x11.69', label: '8.27″ × 11.69″ (A4)', widthIn: 8.27, heightIn: 11.69, noStandardColor: true, maxByPaper: { white: 780, cream: 730, groundwood: 764, 'premium-color': 590 } },
] as const

export const COVER_BLEED_IN = 0.125
export const SPINE_TEXT_MARGIN_IN = 0.0625
export const MM_PER_IN = 25.4
export const DPI = 300
export const CUSTOM_TRIM_BOUNDS = { minW: 4, maxW: 8.5, minH: 6, maxH: 11.69 } as const

export function pageLimitsForTrim(trimId: string, paperId: SpinePaperId): { min: number; max: number } | null {
  const paper = SPINE_PAPERS[paperId]
  const preset = PAPERBACK_TRIMS.find((t) => t.id === trimId)
  if (preset?.noStandardColor && paperId === 'standard-color') return null
  const max = preset?.maxByPaper?.[paperId] ?? paper.defaultMax
  return { min: paper.defaultMin, max }
}

export interface SpineResult {
  enteredPages: number
  printedPages: number
  roundedUp: boolean
  trimWIn: number
  trimHIn: number
  spineIn: number
  spineMm: number
  spinePxExact: number
  coverWIn: number
  coverHIn: number
  coverWMm: number
  coverHMm: number
  coverWPxExact: number
  coverHPxExact: number
  canvasWPx: number
  canvasHPx: number
  spineTextStatus: 'disallowed' | 'boundary-79' | 'allowed'
  spineSafeTextWidthIn: number
  altSpineIn?: number
  altDeltaIn?: number
  altDeltaMm?: number
}

export function calculatePaperbackCover(
  trimWIn: number,
  trimHIn: number,
  pages: number,
  paperId: SpinePaperId,
): SpineResult | null {
  if (!Number.isFinite(trimWIn) || !Number.isFinite(trimHIn)) return null
  if (
    trimWIn < CUSTOM_TRIM_BOUNDS.minW ||
    trimWIn > CUSTOM_TRIM_BOUNDS.maxW ||
    trimHIn < CUSTOM_TRIM_BOUNDS.minH ||
    trimHIn > CUSTOM_TRIM_BOUNDS.maxH
  ) return null
  if (!Number.isInteger(pages) || pages < 1) return null

  const paper = SPINE_PAPERS[paperId]
  const printedPages = pages % 2 === 0 ? pages : pages + 1
  const roundedUp = printedPages !== pages

  const spineIn = printedPages * paper.factorIn
  const spineMm = spineIn * MM_PER_IN
  const spinePxExact = spineIn * DPI

  const coverWIn = COVER_BLEED_IN + trimWIn + spineIn + trimWIn + COVER_BLEED_IN
  const coverHIn = trimHIn + COVER_BLEED_IN * 2
  const coverWMm = coverWIn * MM_PER_IN
  const coverHMm = coverHIn * MM_PER_IN
  const coverWPxExact = coverWIn * DPI
  const coverHPxExact = coverHIn * DPI

  const canvasWPx = Math.ceil(coverWPxExact - 1e-9)
  const canvasHPx = Math.ceil(coverHPxExact - 1e-9)

  const spineTextStatus: SpineResult['spineTextStatus'] =
    pages < 79 ? 'disallowed' : pages === 79 ? 'boundary-79' : 'allowed'
  const spineSafeTextWidthIn = Math.max(0, spineIn - SPINE_TEXT_MARGIN_IN * 2)

  let altSpineIn: number | undefined
  let altDeltaIn: number | undefined
  let altDeltaMm: number | undefined
  if (paper.altFactorIn !== undefined) {
    altSpineIn = printedPages * paper.altFactorIn
    altDeltaIn = Math.abs(altSpineIn - spineIn)
    altDeltaMm = altDeltaIn * MM_PER_IN
  }

  return {
    enteredPages: pages,
    printedPages,
    roundedUp,
    trimWIn,
    trimHIn,
    spineIn,
    spineMm,
    spinePxExact,
    coverWIn,
    coverHIn,
    coverWMm,
    coverHMm,
    coverWPxExact,
    coverHPxExact,
    canvasWPx,
    canvasHPx,
    spineTextStatus,
    spineSafeTextWidthIn,
    altSpineIn,
    altDeltaIn,
    altDeltaMm,
  }
}
