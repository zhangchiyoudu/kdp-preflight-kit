// Official Amazon KDP back-cover ISBN barcode size, clearance & safe-zone calculator.
// Sources verified against KDP Help (en_US, fetched 2026-12-13):
// - Barcodes: G5HDYGP4BXLX4RUW
// - Create a Paperback Cover: G201953020
// - Create a Hardcover Cover: GDTKFJPNQCBTMRV6

import { PAPERBACK_TRIMS } from './spineCalc'
import type { WorkbenchTrimId } from './spineCalc'

export type BarcodeMode = 'pb-ltr' | 'pb-rtl' | 'hc-ltr'

export interface HardcoverTrimOption {
  id: string
  label: string
  widthIn: number
  heightIn: number
  hcWbTrim: 'hc-5.5x8.5' | 'hc-6x9' | 'hc-6.14x9.21' | 'hc-7x10' | 'hc-8.25x11'
}

export const HARDCOVER_BARCODE_TRIMS: readonly HardcoverTrimOption[] = [
  { id: '5.5x8.5', label: '5.5″ × 8.5″ (Hardcover)', widthIn: 5.5, heightIn: 8.5, hcWbTrim: 'hc-5.5x8.5' },
  { id: '6x9', label: '6″ × 9″ (Hardcover)', widthIn: 6, heightIn: 9, hcWbTrim: 'hc-6x9' },
  { id: '6.14x9.21', label: '6.14″ × 9.21″ (Hardcover)', widthIn: 6.14, heightIn: 9.21, hcWbTrim: 'hc-6.14x9.21' },
  { id: '7x10', label: '7″ × 10″ (Hardcover)', widthIn: 7, heightIn: 10, hcWbTrim: 'hc-7x10' },
  { id: '8.25x11', label: '8.25″ × 11″ (Hardcover)', widthIn: 8.25, heightIn: 11, hcWbTrim: 'hc-8.25x11' },
] as const

export const MM_PER_IN = 25.4
export const DPI = 300
export const SUGGESTED_BARCODE_W_IN = 2.0
export const SUGGESTED_BARCODE_H_IN = 1.2
export const MIN_PB_BARCODE_W_IN = 1.4
export const MIN_PB_BARCODE_H_IN = 0.8
export const PB_BLEED_IN = 0.125
export const PB_CLEARANCE_IN = 0.25
export const HC_WRAP_MM = 15
export const HC_WRAP_IN = HC_WRAP_MM / MM_PER_IN // ~0.5906 in
export const HC_HINGE_MM = 10
export const HC_HINGE_IN = 0.4 // KDP prints 0.4 in (10 mm)
export const HC_BOTTOM_CLEARANCE_IN = 0.76 // KDP prints 0.76 in (19 mm)
export const HC_HINGE_CLEARANCE_IN = 0.25 // KDP prints 0.25 in (6 mm) from spine hinge

export interface Fraction {
  num: bigint
  den: bigint
}

export const MAX_DECIMAL_INPUT_LEN = 40

export function normalizeDecimalString(raw: string): string | null {
  const s = raw.trim()
  if (!s || s.length > MAX_DECIMAL_INPUT_LEN || !/^\d+(\.\d+)?$/.test(s)) return null
  const [rawInt, rawFrac = ''] = s.split('.')
  const intPart = rawInt.replace(/^0+(?=\d)/, '')
  const fracPart = rawFrac.replace(/0+$/, '')
  return fracPart ? `${intPart}.${fracPart}` : intPart
}

export function parseStrictDecimalFraction(input: string | number): { frac: Fraction; norm: string; numVal: number } | null {
  const raw = typeof input === 'number' ? (Number.isFinite(input) ? input.toString() : '') : input
  const norm = normalizeDecimalString(raw)
  if (!norm) return null
  const [i, f = ''] = norm.split('.')
  const num = BigInt(i + f)
  if (num <= 0n) return null
  const den = 10n ** BigInt(f.length)
  const numVal = Number(norm)
  if (!Number.isFinite(numVal) || numVal < 0) return null
  return { frac: { num, den }, norm, numVal }
}

function parseDec(v: number): Fraction {
  const parsed = parseStrictDecimalFraction(v)
  if (parsed) return parsed.frac
  return { num: BigInt(Math.round(v * 1_000_000)), den: 1_000_000n }
}

function cmpFrac(a: Fraction, bNum: bigint, bDen: bigint): number {
  const lhs = a.num * bDen
  const rhs = bNum * a.den
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0
}

function subFrac(a: Fraction, b: Fraction): Fraction {
  return { num: a.num * b.den - b.num * a.den, den: a.den * b.den }
}

function ceil300Frac(f: Fraction): number {
  return Number((f.num * 300n + f.den - 1n) / f.den)
}

function ceil300(v: number): number {
  return ceil300Frac(parseDec(v))
}

export type BarcodeVerdict = 'compliant' | 'warning' | 'invalid'

export interface BarcodeResult {
  mode: BarcodeMode
  trimId: string
  trimLabel: string
  trimWIn: number
  trimHIn: number
  boxWIn: number
  boxHIn: number
  boxWExact: string
  boxHExact: string
  boxWMm: number
  boxHMm: number
  boxPxW: number
  boxPxH: number
  bottomFromTrimIn: number
  bottomFromTrimMmKdp: string
  bottomFromOuterIn: number
  bottomFromOuterPx: number
  spineOrHingeClearanceIn: number
  spineOrHingeClearanceMmKdp: string
  spineSide: 'right' | 'left'
  outerWrapIn: number
  hingeIn: number
  safeBlurbTopHeightIn: number
  safeBlurbWidthIn: number
  verdict: BarcodeVerdict
  verdictTitle: string
  verdictDetail: string
  wbHref: string | null
  wbNote: string
}

export function calculateBarcodeZone(
  mode: BarcodeMode,
  trimId: string,
  boxWInput: string | number,
  boxHInput: string | number,
  baseUrl: string,
): BarcodeResult | null {
  const parsedW = parseStrictDecimalFraction(boxWInput)
  const parsedH = parseStrictDecimalFraction(boxHInput)
  if (!parsedW || !parsedH) return null

  const wFrac = parsedW.frac
  const hFrac = parsedH.frac
  const boxWIn = parsedW.numVal
  const boxHIn = parsedH.numVal
  const boxWExact = parsedW.norm
  const boxHExact = parsedH.norm

  const isHc = mode === 'hc-ltr'
  const isRtl = mode === 'pb-rtl'
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`

  let trimWIn = 6
  let trimHIn = 9
  let trimLabel = '6″ × 9″'
  let pbWbTrim: WorkbenchTrimId | undefined
  let hcWbTrim: HardcoverTrimOption['hcWbTrim'] | undefined

  if (isHc) {
    const hc = HARDCOVER_BARCODE_TRIMS.find((t) => t.id === trimId) ?? HARDCOVER_BARCODE_TRIMS[1]
    trimWIn = hc.widthIn
    trimHIn = hc.heightIn
    trimLabel = hc.label
    hcWbTrim = hc.hcWbTrim
  } else {
    const pb = PAPERBACK_TRIMS.find((t) => t.id === trimId) ?? PAPERBACK_TRIMS[0]
    trimWIn = pb.widthIn
    trimHIn = pb.heightIn
    trimLabel = pb.label
    pbWbTrim = pb.wbTrim
  }

  const outerWrapIn = isHc ? HC_WRAP_IN : PB_BLEED_IN
  const hingeIn = isHc ? HC_HINGE_IN : 0
  const bottomFromTrimIn = isHc ? HC_BOTTOM_CLEARANCE_IN : PB_CLEARANCE_IN
  const bottomFromTrimMmKdp = isHc ? '19 mm' : '6.3 mm'
  const spineOrHingeClearanceIn = isHc ? HC_HINGE_CLEARANCE_IN : PB_CLEARANCE_IN
  const spineOrHingeClearanceMmKdp = isHc ? '6 mm (outside 10 mm hinge)' : '6.3 mm'
  const bottomFromOuterIn = bottomFromTrimIn + outerWrapIn
  const bottomFromOuterPx = isHc ? Math.ceil(bottomFromOuterIn * DPI - 1e-9) : ceil300(bottomFromOuterIn)

  const maxAvailWFrac = subFrac(
    subFrac(subFrac(parseDec(trimWIn), parseDec(hingeIn)), parseDec(spineOrHingeClearanceIn)),
    { num: 1n, den: 4n },
  )
  const maxAvailHFrac = subFrac(subFrac(parseDec(trimHIn), parseDec(bottomFromTrimIn)), { num: 1n, den: 4n })
  const maxAvailW = Number(maxAvailWFrac.num) / Number(maxAvailWFrac.den)
  const maxAvailH = Number(maxAvailHFrac.num) / Number(maxAvailHFrac.den)

  let verdict: BarcodeVerdict = 'compliant'
  let verdictTitle = 'Matches KDP suggested 2″ × 1.2″ box'
  let verdictDetail = isHc
    ? 'Meets Case Laminate hardcover 2″ × 1.2″ size at 300 DPI, ≥ 0.76″ from bottom and ≥ 0.25″ from the 0.4″ spine hinge.'
    : 'Matches KDP’s suggested 2″ × 1.2″ barcode box with ≥ 0.25″ clearance from trim and spine.'

  const fitsBackCover =
    cmpFrac(wFrac, maxAvailWFrac.num, maxAvailWFrac.den) <= 0 &&
    cmpFrac(hFrac, maxAvailHFrac.num, maxAvailHFrac.den) <= 0

  if (!fitsBackCover) {
    verdict = 'invalid'
    verdictTitle = 'Exceeds available back-cover space'
    verdictDetail = `A ${boxWExact}″ × ${boxHExact}″ box leaves insufficient clearance on a ${trimWIn}″ × ${trimHIn}″ back cover (max fitting box with clearance: ${maxAvailW.toFixed(2)}″ × ${maxAvailH.toFixed(2)}″).`
  } else if (isHc) {
    const exactW = cmpFrac(wFrac, 2n, 1n) === 0
    const exactH = cmpFrac(hFrac, 12n, 10n) === 0
    if (!exactW || !exactH) {
      verdict = 'warning'
      verdictTitle = 'Differs from KDP hardcover 2″ × 1.2″ spec'
      verdictDetail = 'KDP Hardcover Help (GDTKFJPNQCBTMRV6) specifies 2″ × 1.2″ at 300 DPI — if a custom hardcover barcode is non-compliant, KDP replaces it with a 2″ × 1.2″ white box.'
    }
  } else {
    const meetsMinW = cmpFrac(wFrac, 14n, 10n) >= 0
    const meetsMinH = cmpFrac(hFrac, 8n, 10n) >= 0
    const isSuggested = cmpFrac(wFrac, 2n, 1n) === 0 && cmpFrac(hFrac, 12n, 10n) === 0
    if (!meetsMinW || !meetsMinH) {
      verdict = 'invalid'
      verdictTitle = 'Below KDP 1.4″ × 0.8″ paperback minimum'
      verdictDetail = 'KDP Barcodes Help (G5HDYGP4BXLX4RUW) sets a minimum custom paperback barcode size of 1.4″ × 0.8″ (35.56 × 20.3 mm). Smaller barcodes risk scan failure and replacement.'
    } else if (!isSuggested) {
      verdict = 'compliant'
      verdictTitle = 'Within paperback minimum (≥ 1.4″ × 0.8″)'
      verdictDetail = 'Meets KDP’s 1.4″ × 0.8″ minimum custom barcode size (suggested standard is 2″ × 1.2″). Ensure 100% black on solid white, upright, and unflattened.'
    }
  }

  const safeBlurbTopHeightIn = Math.max(0, trimHIn - bottomFromTrimIn - boxHIn - 0.25)
  const safeBlurbWidthIn = Math.max(0, trimWIn - hingeIn - 0.5)

  let wbHref: string | null = null
  let wbNote = ''
  if (isHc && hcWbTrim) {
    wbHref = `${base}?binding=hardcover&trim=${hcWbTrim}&paper=white&pages=200#workbench`
  } else if (!isHc && pbWbTrim) {
    wbHref = `${base}?trim=${pbWbTrim}&view=cover&paper=white&pages=200${isRtl ? '&dir=rtl' : ''}#workbench`
  } else {
    wbNote = 'Workbench cover overlay supports 6 paperback presets (6×9, 7×10, 8×10, 8.25×6, 8.5×8.5, 8.5×11) & all 5 hardcover trims.'
  }

  return {
    mode,
    trimId,
    trimLabel,
    trimWIn,
    trimHIn,
    boxWIn,
    boxHIn,
    boxWExact,
    boxHExact,
    boxWMm: boxWIn * MM_PER_IN,
    boxHMm: boxHIn * MM_PER_IN,
    boxPxW: ceil300Frac(wFrac),
    boxPxH: ceil300Frac(hFrac),
    bottomFromTrimIn,
    bottomFromTrimMmKdp,
    bottomFromOuterIn,
    bottomFromOuterPx,
    spineOrHingeClearanceIn,
    spineOrHingeClearanceMmKdp,
    spineSide: isRtl ? 'left' : 'right',
    outerWrapIn,
    hingeIn,
    safeBlurbTopHeightIn,
    safeBlurbWidthIn,
    verdict,
    verdictTitle,
    verdictDetail,
    wbHref,
    wbNote,
  }
}
