// Official Amazon KDP 300 DPI image resolution & target pixel math.
// Sources fetched 2026-12-13 (en_US):
// - Format Images in Your Book: G202169030
// - Paperback Submission Guidelines: G201857950
// - Fix Paperback and Hardcover Formatting Issues: G201834260
// - Create a Paperback / Hardcover Cover: G201953020 / GDTKFJPNQCBTMRV6
// - Save Your Manuscript File: G202145060

import { DPI, MM_PER_IN, PAPERBACK_TRIMS } from './spineCalc'
import type { WorkbenchTrimId } from './spineCalc'

export const INTERIOR_BLEED_W_IN = 0.125
export const INTERIOR_BLEED_H_IN = 0.25
export const CUSTOM_PRINT_BOUNDS = { minIn: 0.5, maxIn: 24 } as const

export type DpiVerdict = 'low-res' | 'below-300' | 'meets-300' | 'above-600'

export interface DpiResult {
  pxW: number
  pxH: number
  bleed: boolean
  printedWIn: number
  printedHIn: number
  printedWMm: number
  printedHMm: number
  target300W: number
  target300H: number
  target600W: number
  target600H: number
  dpiX: number
  dpiY: number
  effectiveDpi: number
  verdict: DpiVerdict
  maxPrint300WIn: number
  maxPrint300HIn: number
  maxPrint300WMm: number
  maxPrint300HMm: number
  aspectRatioDiffPct: number
  aspectMismatch: boolean
}

export function calculateEffectiveDpi(
  pxW: number,
  pxH: number,
  trimWIn: number,
  trimHIn: number,
  bleed: boolean,
): DpiResult | null {
  if (!Number.isInteger(pxW) || !Number.isInteger(pxH) || pxW < 1 || pxH < 1) return null
  if (!Number.isFinite(trimWIn) || !Number.isFinite(trimHIn)) return null
  if (
    trimWIn < CUSTOM_PRINT_BOUNDS.minIn ||
    trimWIn > CUSTOM_PRINT_BOUNDS.maxIn ||
    trimHIn < CUSTOM_PRINT_BOUNDS.minIn ||
    trimHIn > CUSTOM_PRINT_BOUNDS.maxIn
  ) return null

  const printedWIn = bleed ? trimWIn + INTERIOR_BLEED_W_IN : trimWIn
  const printedHIn = bleed ? trimHIn + INTERIOR_BLEED_H_IN : trimHIn
  const printedWMm = printedWIn * MM_PER_IN
  const printedHMm = printedHIn * MM_PER_IN

  const target300W = Math.ceil(printedWIn * DPI - 1e-9)
  const target300H = Math.ceil(printedHIn * DPI - 1e-9)
  const target600W = Math.ceil(printedWIn * 600 - 1e-9)
  const target600H = Math.ceil(printedHIn * 600 - 1e-9)

  const dpiX = pxW / printedWIn
  const dpiY = pxH / printedHIn
  const effectiveDpi = Math.min(dpiX, dpiY)

  // Unrounded threshold comparison (e.g., 299.94 DPI is strictly below 300).
  let verdict: DpiVerdict
  if (effectiveDpi < 200) verdict = 'low-res'
  else if (effectiveDpi < 300) verdict = 'below-300'
  else if (effectiveDpi <= 600) verdict = 'meets-300'
  else verdict = 'above-600'

  const maxPrint300WIn = pxW / DPI
  const maxPrint300HIn = pxH / DPI
  const maxPrint300WMm = maxPrint300WIn * MM_PER_IN
  const maxPrint300HMm = maxPrint300HIn * MM_PER_IN

  const imgRatio = pxW / pxH
  const pageRatio = printedWIn / printedHIn
  const aspectRatioDiffPct = (Math.abs(imgRatio - pageRatio) / pageRatio) * 100
  const aspectMismatch = aspectRatioDiffPct > 2

  return {
    pxW,
    pxH,
    bleed,
    printedWIn,
    printedHIn,
    printedWMm,
    printedHMm,
    target300W,
    target300H,
    target600W,
    target600H,
    dpiX,
    dpiY,
    effectiveDpi,
    verdict,
    maxPrint300WIn,
    maxPrint300HIn,
    maxPrint300WMm,
    maxPrint300HMm,
    aspectRatioDiffPct,
    aspectMismatch,
  }
}

export function workbenchTrimForDpiId(trimId: string): WorkbenchTrimId | undefined {
  return PAPERBACK_TRIMS.find((t) => t.id === trimId)?.wbTrim
}
