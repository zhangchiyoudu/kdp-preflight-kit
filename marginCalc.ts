// Official Amazon KDP interior margin, gutter & bleed calculator math.
// Sources fetched 2026-12-13 (en_US):
// - Set Trim Size, Bleed, and Margins: GVBQ3CMEQW3W2VL6
// - Paperback Submission Guidelines: G201857950
// - Build Your Book (Word Windows/Mac): G202145400 / GLRF8JDXY5LPE3TX
// - Hardcover / Format Your Hardcover: GAVW3FZZAKA2KY3B / GKYZRXFBZH2LDXAK

import { CUSTOM_TRIM_BOUNDS, DPI, MM_PER_IN, PAPERBACK_TRIMS, pageLimitsForTrim } from './spineCalc'
import type { SpinePaperId, WorkbenchTrimId } from './spineCalc'

export type MarginBinding = 'paperback' | 'hardcover'

export interface HardcoverTrimOption {
  id: string
  label: string
  widthIn: number
  heightIn: number
}

export const HARDCOVER_TRIMS: readonly HardcoverTrimOption[] = [
  { id: '5.5x8.5', label: '5.5″ × 8.5″ (Hardcover)', widthIn: 5.5, heightIn: 8.5 },
  { id: '6x9', label: '6″ × 9″ (Hardcover)', widthIn: 6, heightIn: 9 },
  { id: '6.14x9.21', label: '6.14″ × 9.21″ (Hardcover)', widthIn: 6.14, heightIn: 9.21 },
  { id: '7x10', label: '7″ × 10″ (Hardcover)', widthIn: 7, heightIn: 10 },
  { id: '8.25x11', label: '8.25″ × 11″ (Hardcover)', widthIn: 8.25, heightIn: 11 },
] as const

export const GUTTER_BRACKETS = [
  { min: 24, max: 150, gutterIn: 0.375, kdpMm: 9.6 },
  { min: 151, max: 300, gutterIn: 0.5, kdpMm: 12.7 },
  { min: 301, max: 500, gutterIn: 0.625, kdpMm: 15.9 },
  { min: 501, max: 700, gutterIn: 0.75, kdpMm: 19.1 },
  { min: 701, max: 828, gutterIn: 0.875, kdpMm: 22.3 },
] as const

export const INTERIOR_BLEED_W_IN = 0.125
export const INTERIOR_BLEED_H_IN = 0.25
export const OUTSIDE_NO_BLEED_IN = 0.25
export const OUTSIDE_BLEED_IN = 0.375
export const OUTSIDE_NO_BLEED_KDP_MM = 6.4
export const OUTSIDE_BLEED_KDP_MM = 9.6

export function gutterForPages(pages: number): { gutterIn: number; kdpMm: number; bracketMin: number; bracketMax: number } | null {
  if (!Number.isInteger(pages)) return null
  const b = GUTTER_BRACKETS.find((row) => pages >= row.min && pages <= row.max)
  return b ? { gutterIn: b.gutterIn, kdpMm: b.kdpMm, bracketMin: b.min, bracketMax: b.max } : null
}

export function marginPageLimits(
  binding: MarginBinding,
  trimId: string,
  paperId: SpinePaperId,
): { min: number; max: number } | null {
  if (binding === 'hardcover') {
    if (paperId === 'groundwood' || paperId === 'standard-color') return null
    if (!HARDCOVER_TRIMS.some((t) => t.id === trimId)) return null
    return { min: 75, max: 550 }
  }
  return pageLimitsForTrim(trimId, paperId)
}

export interface MarginResult {
  binding: MarginBinding
  bleed: boolean
  enteredPages: number
  printedPages: number
  roundedUp: boolean
  trimWIn: number
  trimHIn: number
  pageWIn: number
  pageHIn: number
  pageWMm: number
  pageHMm: number
  pageWPxExact: number
  pageHPxExact: number
  canvasWPx: number
  canvasHPx: number
  gutterIn: number
  gutterMm: number
  gutterKdpMm: number
  bracketMin: number
  bracketMax: number
  outsideIn: number
  outsideMm: number
  outsideKdpMm: number
  liveWIn: number
  liveHIn: number
  liveWMm: number
  liveHMm: number
  liveWPxExact: number
  liveHPxExact: number
}

export function calculateInteriorMargins(
  binding: MarginBinding,
  trimWIn: number,
  trimHIn: number,
  pages: number,
  bleed: boolean,
): MarginResult | null {
  if (!Number.isFinite(trimWIn) || !Number.isFinite(trimHIn)) return null
  if (
    trimWIn < CUSTOM_TRIM_BOUNDS.minW ||
    trimWIn > CUSTOM_TRIM_BOUNDS.maxW ||
    trimHIn < CUSTOM_TRIM_BOUNDS.minH ||
    trimHIn > CUSTOM_TRIM_BOUNDS.maxH
  ) return null
  if (!Number.isInteger(pages) || pages < 24 || pages > 828) return null
  if (binding === 'hardcover' && (pages < 75 || pages > 550)) return null

  const printedPages = pages % 2 === 0 ? pages : pages + 1
  const roundedUp = printedPages !== pages
  const g = gutterForPages(printedPages)
  if (!g) return null

  const pageWIn = bleed ? trimWIn + INTERIOR_BLEED_W_IN : trimWIn
  const pageHIn = bleed ? trimHIn + INTERIOR_BLEED_H_IN : trimHIn
  const outsideIn = bleed ? OUTSIDE_BLEED_IN : OUTSIDE_NO_BLEED_IN

  const liveWIn = pageWIn - g.gutterIn - outsideIn
  const liveHIn = pageHIn - outsideIn * 2
  if (liveWIn <= 0 || liveHIn <= 0) return null

  const pageWPxExact = pageWIn * DPI
  const pageHPxExact = pageHIn * DPI

  return {
    binding,
    bleed,
    enteredPages: pages,
    printedPages,
    roundedUp,
    trimWIn,
    trimHIn,
    pageWIn,
    pageHIn,
    pageWMm: pageWIn * MM_PER_IN,
    pageHMm: pageHIn * MM_PER_IN,
    pageWPxExact,
    pageHPxExact,
    canvasWPx: Math.ceil(pageWPxExact - 1e-9),
    canvasHPx: Math.ceil(pageHPxExact - 1e-9),
    gutterIn: g.gutterIn,
    gutterMm: g.gutterIn * MM_PER_IN,
    gutterKdpMm: g.kdpMm,
    bracketMin: g.bracketMin,
    bracketMax: g.bracketMax,
    outsideIn,
    outsideMm: outsideIn * MM_PER_IN,
    outsideKdpMm: bleed ? OUTSIDE_BLEED_KDP_MM : OUTSIDE_NO_BLEED_KDP_MM,
    liveWIn,
    liveHIn,
    liveWMm: liveWIn * MM_PER_IN,
    liveHMm: liveHIn * MM_PER_IN,
    liveWPxExact: liveWIn * DPI,
    liveHPxExact: liveHIn * DPI,
  }
}

export function workbenchTrimForId(trimId: string): WorkbenchTrimId | undefined {
  return PAPERBACK_TRIMS.find((t) => t.id === trimId)?.wbTrim
}
