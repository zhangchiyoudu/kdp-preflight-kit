// Official Amazon KDP interior bleed, 300 DPI Canva/Procreate pixel & safe-zone calculator.
// Sources verified against KDP Help (en_US, fetched 2026-12-13):
// - Set Trim Size, Bleed, and Margins: GVBQ3CMEQW3W2VL6
// - Paperback Submission Guidelines: G201857950

import { PAPERBACK_TRIMS, SPINE_PAPERS } from './spineCalc'
import type { WorkbenchTrimId } from './spineCalc'
import { HARDCOVER_BARCODE_TRIMS, parseStrictDecimalFraction, type Fraction } from './barcodeCalc'

export type BleedBinding = 'paperback' | 'hardcover' | 'custom'

export const MM_PER_IN = 25.4
export const BLEED_W_ADD: Fraction = { num: 1n, den: 8n } // +0.125 in (outside edge only)
export const BLEED_H_ADD: Fraction = { num: 1n, den: 4n } // +0.25 in (top + bottom)
export const CUSTOM_MIN_W: Fraction = { num: 4n, den: 1n }
export const CUSTOM_MAX_W: Fraction = { num: 85n, den: 10n }
export const CUSTOM_MIN_H: Fraction = { num: 6n, den: 1n }
export const CUSTOM_MAX_H: Fraction = { num: 1169n, den: 100n }

function addFrac(a: Fraction, b: Fraction): Fraction {
  return { num: a.num * b.den + b.num * a.den, den: a.den * b.den }
}

function mulInt(a: Fraction, k: bigint): Fraction {
  return { num: a.num * k, den: a.den }
}

function cmpFrac(a: Fraction, b: Fraction): number {
  const lhs = a.num * b.den
  const rhs = b.num * a.den
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0
}

function ceil300Frac(f: Fraction): number {
  return Number((f.num * 300n + f.den - 1n) / f.den)
}

function fracToNumber(f: Fraction): number {
  return Number(f.num) / Number(f.den)
}

/** Exact decimal string for a terminating decimal fraction (power-of-10 or power-of-2 denominator). */
function formatExactFrac(f: Fraction): string {
  // Reduce by 2s and 5s so any terminating decimal + 0.125/0.25 formats with exact digits
  let num = f.num
  let den = f.den
  let twos = 0
  while (den % 2n === 0n) { den /= 2n; twos++ }
  let fives = 0
  while (den % 5n === 0n) { den /= 5n; fives++ }
  if (den !== 1n) {
    return (Number(f.num) / Number(f.den)).toFixed(3)
  }
  const decimals = Math.max(twos, fives)
  if (twos < decimals) num *= 2n ** BigInt(decimals - twos)
  if (fives < decimals) num *= 5n ** BigInt(decimals - fives)
  const digits = num.toString().padStart(decimals + 1, '0')
  const intPart = decimals === 0 ? digits : digits.slice(0, digits.length - decimals)
  const fracPart = decimals === 0 ? '' : digits.slice(digits.length - decimals).replace(/0+$/, '')
  return fracPart ? `${intPart}.${fracPart}` : intPart
}

export function getInsideGutterIn(pages: number): { inVal: number; label: string; tier: string } {
  if (pages <= 150) return { inVal: 0.375, label: '0.375″', tier: '24–150 pages' }
  if (pages <= 300) return { inVal: 0.5, label: '0.500″', tier: '151–300 pages' }
  if (pages <= 500) return { inVal: 0.625, label: '0.625″', tier: '301–500 pages' }
  if (pages <= 700) return { inVal: 0.75, label: '0.750″', tier: '501–700 pages' }
  return { inVal: 0.875, label: '0.875″', tier: '701–828 pages' }
}

export interface BleedResult {
  binding: BleedBinding
  trimId: string
  trimLabel: string
  bleed: boolean
  pages: number
  trimWExact: string
  trimHExact: string
  trimWIn: number
  trimHIn: number
  pdfWExact: string
  pdfHExact: string
  pdfWIn: number
  pdfHIn: number
  pdfWMm: number
  pdfHMm: number
  pdfPxW: number
  pdfPxH: number
  noBleedPxW: number
  noBleedPxH: number
  bleedWExact: string
  bleedHExact: string
  bleedPxW: number
  bleedPxH: number
  spreadWExact: string
  spreadHExact: string
  spreadPxW: number
  spreadPxH: number
  insideGutterIn: number
  insideGutterLabel: string
  insideGutterTier: string
  outsideMinMarginIn: number
  outsideMinMarginLabel: string
  wbHref: string | null
  wbNote: string
}

export function calculateBleedSpec(opts: {
  binding: BleedBinding
  trimId: string
  customWRaw: string
  customHRaw: string
  bleed: boolean
  pagesRaw: string
  baseUrl: string
}): { result: BleedResult | null; error: string } {
  const { binding, trimId, customWRaw, customHRaw, bleed, pagesRaw, baseUrl } = opts

  const pTrim = pagesRaw.trim()
  if (!/^\d+$/.test(pTrim)) {
    return { result: null, error: 'Enter a whole page count between 24 and 828 (e.g., 120; decimals and scientific notation are not accepted).' }
  }
  const pages = Number(pTrim)
  const minPages = binding === 'hardcover' ? 75 : 24
  const maxPagesGlobal = binding === 'hardcover' ? 550 : 828
  if (!Number.isSafeInteger(pages) || pages < minPages || pages > maxPagesGlobal) {
    return {
      result: null,
      error:
        binding === 'hardcover'
          ? 'KDP Case Laminate Hardcover interior page counts range from 75 to 550 pages (cover calculator starts at 76).'
          : 'KDP Paperback interior page counts range from 24 to 828 pages (trim-specific caps apply, e.g., 590p for 8.5×11).',
    }
  }

  let wFrac: Fraction
  let hFrac: Fraction
  let trimWExact: string
  let trimHExact: string
  let trimLabel: string
  let pbWbTrim: WorkbenchTrimId | undefined
  let pbWhiteMax = 828

  if (binding === 'custom') {
    const pw = parseStrictDecimalFraction(customWRaw)
    const ph = parseStrictDecimalFraction(customHRaw)
    if (!pw || !ph) {
      return { result: null, error: 'Enter positive decimal inches (up to 40 characters) for custom trim width and height (e.g., 5.25 and 8).' }
    }
    if (cmpFrac(pw.frac, CUSTOM_MIN_W) < 0 || cmpFrac(pw.frac, CUSTOM_MAX_W) > 0) {
      return { result: null, error: 'KDP custom paperback width must be between 4″ and 8.5″ (101.6–215.9 mm).' }
    }
    if (cmpFrac(ph.frac, CUSTOM_MIN_H) < 0 || cmpFrac(ph.frac, CUSTOM_MAX_H) > 0) {
      return { result: null, error: 'KDP custom paperback height must be between 6″ and 11.69″ (152.4–296.9 mm).' }
    }
    wFrac = pw.frac
    hFrac = ph.frac
    trimWExact = pw.norm
    trimHExact = ph.norm
    trimLabel = `Custom ${trimWExact}″ × ${trimHExact}″`
  } else if (binding === 'hardcover') {
    const hc = HARDCOVER_BARCODE_TRIMS.find((t) => t.id === trimId) ?? HARDCOVER_BARCODE_TRIMS[1]
    const pw = parseStrictDecimalFraction(hc.widthIn)!
    const ph = parseStrictDecimalFraction(hc.heightIn)!
    wFrac = pw.frac
    hFrac = ph.frac
    trimWExact = pw.norm
    trimHExact = ph.norm
    trimLabel = hc.label
  } else {
    const pb = PAPERBACK_TRIMS.find((t) => t.id === trimId) ?? PAPERBACK_TRIMS[0]
    const pw = parseStrictDecimalFraction(pb.widthIn)!
    const ph = parseStrictDecimalFraction(pb.heightIn)!
    wFrac = pw.frac
    hFrac = ph.frac
    trimWExact = pw.norm
    trimHExact = ph.norm
    trimLabel = pb.label
    pbWbTrim = pb.wbTrim
    pbWhiteMax = pb.maxByPaper?.white ?? SPINE_PAPERS.white.defaultMax
  }

  const bleedWFrac = addFrac(wFrac, BLEED_W_ADD)
  const bleedHFrac = addFrac(hFrac, BLEED_H_ADD)

  const pdfWFrac = bleed ? bleedWFrac : wFrac
  const pdfHFrac = bleed ? bleedHFrac : hFrac

  // 2-page spread for illustrators: 2*trimW + 0.25 (left outer + right outer) when bleed, else 2*trimW
  const spreadWFrac = bleed ? addFrac(mulInt(wFrac, 2n), BLEED_H_ADD) : mulInt(wFrac, 2n)
  const spreadHFrac = bleed ? bleedHFrac : hFrac

  const gutter = getInsideGutterIn(pages)
  const outsideMinMarginIn = bleed ? 0.375 : 0.25
  const outsideMinMarginLabel = bleed ? '0.375″ (0.25″ safe + 0.125″ bleed)' : '0.250″ (from trim edge)'

  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  let wbHref: string | null = null
  let wbNote = ''
  if (binding === 'paperback' && pbWbTrim && pages <= pbWhiteMax) {
    wbHref = `${base}?trim=${pbWbTrim}&view=right&bleed=${bleed ? '1' : '0'}&pages=${pages}#workbench`
  } else if (binding === 'paperback' && pbWbTrim && pages > pbWhiteMax) {
    wbNote = `Page count ${pages} exceeds the ${pbWhiteMax}-page white-paper max for ${trimLabel}; reduce pages to audit in Workbench.`
  } else if (binding === 'hardcover') {
    wbNote = 'Workbench hardcover mode previews full-wrap covers (76–550p); use the exact interior dimensions above to set up your hardcover manuscript PDF.'
  } else {
    wbNote = 'Workbench interior audit supports 6 preset trims (6×9, 7×10, 8×10, 8.25×6, 8.5×8.5, 8.5×11); copy the exact PDF & pixel specs above for custom/other trims.'
  }

  return {
    error: '',
    result: {
      binding,
      trimId,
      trimLabel,
      bleed,
      pages,
      trimWExact,
      trimHExact,
      trimWIn: fracToNumber(wFrac),
      trimHIn: fracToNumber(hFrac),
      pdfWExact: formatExactFrac(pdfWFrac),
      pdfHExact: formatExactFrac(pdfHFrac),
      pdfWIn: fracToNumber(pdfWFrac),
      pdfHIn: fracToNumber(pdfHFrac),
      pdfWMm: fracToNumber(pdfWFrac) * MM_PER_IN,
      pdfHMm: fracToNumber(pdfHFrac) * MM_PER_IN,
      pdfPxW: ceil300Frac(pdfWFrac),
      pdfPxH: ceil300Frac(pdfHFrac),
      noBleedPxW: ceil300Frac(wFrac),
      noBleedPxH: ceil300Frac(hFrac),
      bleedWExact: formatExactFrac(bleedWFrac),
      bleedHExact: formatExactFrac(bleedHFrac),
      bleedPxW: ceil300Frac(bleedWFrac),
      bleedPxH: ceil300Frac(bleedHFrac),
      spreadWExact: formatExactFrac(spreadWFrac),
      spreadHExact: formatExactFrac(spreadHFrac),
      spreadPxW: ceil300Frac(spreadWFrac),
      spreadPxH: ceil300Frac(spreadHFrac),
      insideGutterIn: gutter.inVal,
      insideGutterLabel: gutter.label,
      insideGutterTier: gutter.tier,
      outsideMinMarginIn,
      outsideMinMarginLabel,
      wbHref,
      wbNote,
    },
  }
}
