// Official Amazon KDP standard US paperback (16 trims) & Case Laminate hardcover (5 trims)
// trim size, bleed, Regular vs Large trim tier, page limit, and Expanded Distribution matrix.
// Sources verified against KDP Help (en_US, fetched 2026-12-13):
// - Set Trim Size, Bleed, and Margins: GVBQ3CMEQW3W2VL6
// - Printing Cost: G201834340 / GHT976ZKSKUXBB6H
// - Hardcover Formatting & Cover Specs: GDTKFJPNQCBTMRV6
// - Expanded Distribution: G201834280

import { PAPERBACK_TRIMS, pageLimitsForTrim } from './spineCalc'
import type { SpinePaperId, WorkbenchTrimId } from './spineCalc'

export type TrimBindingFilter = 'all' | 'paperback' | 'hardcover'
export type EdEligibility = 'eligible' | 'not-eligible' | 'not-listed'

export interface TrimCatalogItem {
  id: string
  label: string
  shortLabel: string
  category: string
  widthIn: number
  heightIn: number
  isLarge: boolean
  supportsPaperback: boolean
  supportsHardcover: boolean
  pbWbTrim?: WorkbenchTrimId
  hcWbTrim?: 'hc-5.5x8.5' | 'hc-6x9' | 'hc-6.14x9.21' | 'hc-7x10' | 'hc-8.25x11'
  pbEd: Partial<Record<SpinePaperId, EdEligibility>> | 'not-listed'
  footnote?: string
}

const MM_PER_IN = 25.4

function parseDec(v: number): { num: bigint; den: bigint } {
  const s = v.toString()
  const [i, f = ''] = s.split('.')
  return { num: BigInt(i + f), den: 10n ** BigInt(f.length) }
}

function addFrac(a: { num: bigint; den: bigint }, bn: bigint, bd: bigint) {
  return { num: a.num * bd + bn * a.den, den: a.den * bd }
}

function ceil300(frac: { num: bigint; den: bigint }): number {
  return Number((frac.num * 300n + frac.den - 1n) / frac.den)
}

export function isLargeTrim(widthIn: number, heightIn: number): boolean {
  // Official KDP threshold (strictly greater than 6.12 in wide OR 9 in tall).
  return widthIn > 6.12 || heightIn > 9
}

export const HARDCOVER_PAPERS: readonly SpinePaperId[] = ['white', 'cream', 'premium-color']

export const TRIM_CATALOG: readonly TrimCatalogItem[] = [
  {
    id: '5x8',
    label: '5″ × 8″',
    shortLabel: '5×8',
    category: 'Fiction / Pocket Trade',
    widthIn: 5,
    heightIn: 8,
    isLarge: false,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'eligible', cream: 'eligible', groundwood: 'eligible', 'standard-color': 'eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '5.06x7.81',
    label: '5.06″ × 7.81″',
    shortLabel: '5.06×7.81',
    category: 'Compact Novel',
    widthIn: 5.06,
    heightIn: 7.81,
    isLarge: false,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '5.25x8',
    label: '5.25″ × 8″',
    shortLabel: '5.25×8',
    category: 'Fiction / Memoir',
    widthIn: 5.25,
    heightIn: 8,
    isLarge: false,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'eligible', cream: 'eligible', groundwood: 'eligible', 'standard-color': 'eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '5.5x8.5',
    label: '5.5″ × 8.5″ (Digest)',
    shortLabel: '5.5×8.5',
    category: 'Fiction / Nonfiction Digest',
    widthIn: 5.5,
    heightIn: 8.5,
    isLarge: false,
    supportsPaperback: true,
    supportsHardcover: true,
    hcWbTrim: 'hc-5.5x8.5',
    pbEd: { white: 'eligible', cream: 'eligible', groundwood: 'eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
    footnote: 'KDP’s table prints 5.626″ bleed width for 5.5″×8.5″, whereas KDP’s formula (5.5 + 0.125) equals 5.625″; confirm in KDP’s template.',
  },
  {
    id: '6x9',
    label: '6″ × 9″ (Trade · Default US)',
    shortLabel: '6×9',
    category: 'Most Popular Trade / Nonfiction',
    widthIn: 6,
    heightIn: 9,
    isLarge: false,
    supportsPaperback: true,
    supportsHardcover: true,
    pbWbTrim: 'trade',
    hcWbTrim: 'hc-6x9',
    pbEd: { white: 'eligible', cream: 'eligible', groundwood: 'eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
  },
  {
    id: '6.14x9.21',
    label: '6.14″ × 9.21″ (Royal)',
    shortLabel: '6.14×9.21',
    category: 'Royal Trade / UK Nonfiction',
    widthIn: 6.14,
    heightIn: 9.21,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: true,
    hcWbTrim: 'hc-6.14x9.21',
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
  },
  {
    id: '6.69x9.61',
    label: '6.69″ × 9.61″',
    shortLabel: '6.69×9.61',
    category: 'Academic / Technical',
    widthIn: 6.69,
    heightIn: 9.61,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '7x10',
    label: '7″ × 10″ (Workbook)',
    shortLabel: '7×10',
    category: 'Workbook / Cookbook / Textbook',
    widthIn: 7,
    heightIn: 10,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: true,
    pbWbTrim: 'workbook',
    hcWbTrim: 'hc-7x10',
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
  },
  {
    id: '7.44x9.69',
    label: '7.44″ × 9.69″',
    shortLabel: '7.44×9.69',
    category: 'Reference / Manual',
    widthIn: 7.44,
    heightIn: 9.69,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '7.5x9.25',
    label: '7.5″ × 9.25″',
    shortLabel: '7.5×9.25',
    category: 'Study Guide / Handbook',
    widthIn: 7.5,
    heightIn: 9.25,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '8x10',
    label: '8″ × 10″ (Portrait)',
    shortLabel: '8×10',
    category: 'Portrait Picture / Cookbook',
    widthIn: 8,
    heightIn: 10,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbWbTrim: 'portrait',
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
  },
  {
    id: '8.25x6',
    label: '8.25″ × 6″ (Landscape)',
    shortLabel: '8.25×6',
    category: 'Landscape Picture Book',
    widthIn: 8.25,
    heightIn: 6,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbWbTrim: 'landscape',
    pbEd: { white: 'not-eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'not-eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '8.25x8.25',
    label: '8.25″ × 8.25″',
    shortLabel: '8.25×8.25',
    category: 'Compact Square Picture Book',
    widthIn: 8.25,
    heightIn: 8.25,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: { white: 'not-eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'not-eligible', 'premium-color': 'not-eligible' },
  },
  {
    id: '8.5x8.5',
    label: '8.5″ × 8.5″ (Square Picture Book)',
    shortLabel: '8.5×8.5',
    category: 'Children’s Picture / Coloring Book',
    widthIn: 8.5,
    heightIn: 8.5,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbWbTrim: 'square',
    pbEd: { white: 'not-eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
  },
  {
    id: '8.5x11',
    label: '8.5″ × 11″ (Letter / Coloring)',
    shortLabel: '8.5×11',
    category: 'Coloring / Activity / Workbook',
    widthIn: 8.5,
    heightIn: 11,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbWbTrim: 'large',
    pbEd: { white: 'eligible', cream: 'not-eligible', groundwood: 'not-eligible', 'standard-color': 'eligible', 'premium-color': 'eligible' },
    footnote: 'Note: KDP excludes coloring books and low-content books from Expanded Distribution regardless of trim size.',
  },
  {
    id: '8.27x11.69',
    label: '8.27″ × 11.69″ (A4)',
    shortLabel: '8.27×11.69',
    category: 'International A4 Manual / Workbook',
    widthIn: 8.27,
    heightIn: 11.69,
    isLarge: true,
    supportsPaperback: true,
    supportsHardcover: false,
    pbEd: 'not-listed',
    footnote: 'Standard Color is not available for 8.27″ × 11.69″ (A4), and KDP does not list A4 in the US Expanded Distribution trim chart.',
  },
  {
    id: '8.25x11',
    label: '8.25″ × 11″ (Hardcover Only)',
    shortLabel: '8.25×11',
    category: 'Large Case Laminate Hardcover',
    widthIn: 8.25,
    heightIn: 11,
    isLarge: true,
    supportsPaperback: false,
    supportsHardcover: true,
    hcWbTrim: 'hc-8.25x11',
    pbEd: 'not-listed',
    footnote: '8.25″ × 11″ is a Case Laminate hardcover-only standard trim (75–550p; live Cover Calculator starts at 76p). Hardcovers are not eligible for Expanded Distribution.',
  },
] as const

export interface EvaluatedTrim {
  item: TrimCatalogItem
  pbLimits: { min: number; max: number } | null
  hcLimits: { min: number; max: number } | null
  edStatus: EdEligibility
  pageWIn: number
  pageHIn: number
  pageWMm: number
  pageHMm: number
  px300W: number
  px300H: number
}

export function evaluateTrim(
  item: TrimCatalogItem,
  binding: TrimBindingFilter,
  paperId: SpinePaperId,
  bleed: boolean,
): EvaluatedTrim | null {
  if (binding === 'paperback' && !item.supportsPaperback) return null
  if (binding === 'hardcover' && !item.supportsHardcover) return null

  const pbLimits =
    item.supportsPaperback && PAPERBACK_TRIMS.some((t) => t.id === item.id)
      ? pageLimitsForTrim(item.id, paperId)
      : null
  const hcLimits =
    item.supportsHardcover && HARDCOVER_PAPERS.includes(paperId)
      ? { min: 75, max: 550 }
      : null

  if (binding === 'paperback' && !pbLimits) return null
  if (binding === 'hardcover' && !hcLimits) return null
  if (binding === 'all' && !pbLimits && !hcLimits) return null

  let edStatus: EdEligibility = 'not-eligible'
  if (binding === 'hardcover' || !item.supportsPaperback) {
    edStatus = 'not-eligible'
  } else if (item.pbEd === 'not-listed') {
    edStatus = 'not-listed'
  } else {
    edStatus = item.pbEd[paperId] ?? 'not-eligible'
  }

  const wFrac = bleed ? addFrac(parseDec(item.widthIn), 1n, 8n) : parseDec(item.widthIn)
  const hFrac = bleed ? addFrac(parseDec(item.heightIn), 1n, 4n) : parseDec(item.heightIn)
  const pageWIn = Number(wFrac.num) / Number(wFrac.den)
  const pageHIn = Number(hFrac.num) / Number(hFrac.den)

  return {
    item,
    pbLimits,
    hcLimits,
    edStatus,
    pageWIn,
    pageHIn,
    pageWMm: pageWIn * MM_PER_IN,
    pageHMm: pageHIn * MM_PER_IN,
    px300W: ceil300(wFrac),
    px300H: ceil300(hFrac),
  }
}
