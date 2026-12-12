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

interface Fraction {
  num: bigint
  den: bigint
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) {
    const t = x % y
    x = y
    y = t
  }
  return x === 0n ? 1n : x
}

function reduceFraction(num: bigint, den: bigint): Fraction {
  const g = gcdBigInt(num, den)
  return { num: num / g, den: den / g }
}

function decimalToFraction(value: number): Fraction {
  const s = value.toString()
  if (/^\d+(\.\d+)?$/.test(s)) {
    const [intPart, fracPart = ''] = s.split('.')
    const den = 10n ** BigInt(fracPart.length)
    const num = BigInt(intPart + fracPart)
    return reduceFraction(num, den)
  }
  const den = 1_000_000n
  const num = BigInt(Math.round(value * 1_000_000))
  return reduceFraction(num, den)
}

function addFraction(a: Fraction, bNum: bigint, bDen: bigint): Fraction {
  return reduceFraction(a.num * bDen + bNum * a.den, a.den * bDen)
}

function ceilTargetPx(dim: Fraction, targetDpi: bigint): number {
  const scaled = dim.num * targetDpi
  return Number((scaled + dim.den - 1n) / dim.den)
}

function meetsDpiAxis(px: bigint, dim: Fraction, threshold: bigint): boolean {
  return px * dim.den >= threshold * dim.num
}

function exceedsDpiAxis(px: bigint, dim: Fraction, threshold: bigint): boolean {
  return px * dim.den > threshold * dim.num
}

function exactAxisDpiNumber(px: bigint, dim: Fraction, fallbackIn: number): number {
  const num = px * dim.den
  const den = dim.num
  if (num <= BigInt(Number.MAX_SAFE_INTEGER) && den <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(num) / Number(den)
  }
  return Number(px) / fallbackIn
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

  const trimWFrac = decimalToFraction(trimWIn)
  const trimHFrac = decimalToFraction(trimHIn)
  const printedWFrac = bleed ? addFraction(trimWFrac, 1n, 8n) : trimWFrac
  const printedHFrac = bleed ? addFraction(trimHFrac, 1n, 4n) : trimHFrac

  const printedWIn = Number(printedWFrac.num) / Number(printedWFrac.den)
  const printedHIn = Number(printedHFrac.num) / Number(printedHFrac.den)
  const printedWMm = printedWIn * MM_PER_IN
  const printedHMm = printedHIn * MM_PER_IN

  const target300W = ceilTargetPx(printedWFrac, 300n)
  const target300H = ceilTargetPx(printedHFrac, 300n)
  const target600W = ceilTargetPx(printedWFrac, 600n)
  const target600H = ceilTargetPx(printedHFrac, 600n)

  const pxWBig = BigInt(pxW)
  const pxHBig = BigInt(pxH)
  const dpiX = exactAxisDpiNumber(pxWBig, printedWFrac, printedWIn)
  const dpiY = exactAxisDpiNumber(pxHBig, printedHFrac, printedHIn)
  const effectiveDpi = Math.min(dpiX, dpiY)

  // Exact fixed-point rational cross-multiplication (avoids IEEE-754 boundary drift
  // while keeping unrounded strictness, e.g., 2587×2625 on 8.625×8.75 = 299.94 < 300).
  let verdict: DpiVerdict
  if (!meetsDpiAxis(pxWBig, printedWFrac, 200n) || !meetsDpiAxis(pxHBig, printedHFrac, 200n)) {
    verdict = 'low-res'
  } else if (!meetsDpiAxis(pxWBig, printedWFrac, 300n) || !meetsDpiAxis(pxHBig, printedHFrac, 300n)) {
    verdict = 'below-300'
  } else if (exceedsDpiAxis(pxWBig, printedWFrac, 600n) && exceedsDpiAxis(pxHBig, printedHFrac, 600n)) {
    verdict = 'above-600'
  } else {
    verdict = 'meets-300'
  }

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
