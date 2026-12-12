// Book Word Count to Amazon KDP Print Page Count, Reading Time & Spine Estimator.
// Combines transparent printable-area typesetting math with official Amazon KDP Help rules:
// - Set Trim Size, Bleed, and Margins (page limits & 5 gutter tiers): GVBQ3CMEQW3W2VL6
// - Create a Paperback Cover (5 paper spine multipliers & 79/80p spine text rule): G201953020
// - Hardcover Formatting (5 Case Laminate trims, 75-550p / 76p cover template): GDTKFJPNQCBTMRV6

import { SPINE_PAPERS, pageLimitsForTrim, type SpinePaperId } from './spineCalc'
import { HARDCOVER_PAPERS, TRIM_CATALOG, type TrimCatalogItem } from './trimFinderData'

export type WordCalcBinding = 'paperback' | 'hardcover'

export const MAX_WORDS = 500_000
export const MAX_CHAPTERS = 200
export const MAX_MATTER_PAGES = 100

// Calibrated to standard 6x9 trade book typesetting (11 pt serif, 1.25 spacing, ~305 words/page on 4.75 x 7.50 in text box).
const BASE_WPP_PER_SQIN = 305 / (4.75 * 7.5)

export function parseStrictInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(trimmed)) return null
  const s = trimmed.replace(/,/g, '')
  if (s.length > 9) return null
  const n = Number(s)
  if (!Number.isSafeInteger(n) || n < min || n > max) return null
  return n
}

export function countWordsInText(text: string): { words: number; chars: number; cjkChars: number } {
  const normalized = text.normalize('NFKC')
  // Strip common Markdown headings/formatting markers lightly without dropping words
  const cjkMatches = normalized.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []
  const nonCjk = normalized.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, ' ')
  const latinWords = nonCjk.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []
  return {
    words: latinWords.length + cjkMatches.length,
    chars: normalized.length,
    cjkChars: cjkMatches.length,
  }
}

export function kdpMinInsideGutterIn(pages: number): { inVal: number; tierLabel: string } {
  if (pages <= 150) return { inVal: 0.375, tierLabel: '24–150p → 0.375″ (9.6 mm)' }
  if (pages <= 300) return { inVal: 0.5, tierLabel: '151–300p → 0.500″ (12.7 mm)' }
  if (pages <= 500) return { inVal: 0.625, tierLabel: '301–500p → 0.625″ (15.9 mm)' }
  if (pages <= 700) return { inVal: 0.75, tierLabel: '501–700p → 0.750″ (19.1 mm)' }
  return { inVal: 0.875, tierLabel: '701–828p → 0.875″ (22.3 mm)' }
}

export function trimsForBinding(binding: WordCalcBinding): readonly TrimCatalogItem[] {
  return TRIM_CATALOG.filter((t) => (binding === 'hardcover' ? t.supportsHardcover : t.supportsPaperback))
}

export function papersForBinding(binding: WordCalcBinding): readonly SpinePaperId[] {
  return binding === 'hardcover' ? HARDCOVER_PAPERS : ['white', 'cream', 'groundwood', 'standard-color', 'premium-color']
}

export function limitsForTrimBinding(
  trim: TrimCatalogItem,
  binding: WordCalcBinding,
  paper: SpinePaperId
): { supported: boolean; min: number; max: number; note?: string } {
  if (binding === 'hardcover') {
    if (!trim.supportsHardcover) return { supported: false, min: 75, max: 550, note: `${trim.label} is paperback-only on KDP.` }
    if (!HARDCOVER_PAPERS.includes(paper)) {
      return { supported: false, min: 75, max: 550, note: 'KDP Hardcover supports White, Cream, and Premium Color only.' }
    }
    return {
      supported: true,
      min: 75,
      max: 550,
      note: 'KDP Print Options lists 75–550p for Hardcover; KDP Cover Calculator templates start at 76p.',
    }
  }
  const lim = pageLimitsForTrim(trim.id, paper)
  if (!lim) return { supported: false, min: SPINE_PAPERS[paper].defaultMin, max: SPINE_PAPERS[paper].defaultMax, note: `${trim.label} is not listed for ${SPINE_PAPERS[paper].label.split(' (')[0]} on KDP.` }
  return { supported: true, min: lim.min, max: lim.max }
}

export interface WordCountEstimateInput {
  words: number
  trimId: string
  binding: WordCalcBinding
  paper: SpinePaperId
  fontSizePt: number
  lineSpacing: number
  chapters: number
  frontBackPages: number
}

export interface TrimComparisonBar {
  trimId: string
  shortLabel: string
  pages: number
  evenPages: number
  wordsPerPage: number
  isSelected: boolean
  fitsKdp: boolean
  isLarge: boolean
}

export interface WordCountEstimateResult {
  trim: TrimCatalogItem
  binding: WordCalcBinding
  paper: SpinePaperId
  words: number
  wordsPerPage: number
  bodyPages: number
  chapterPadPages: number
  frontBackPages: number
  estimatedPages: number
  lowPages: number
  highPages: number
  kdpPrintedPages: number
  gutter: { inVal: number; tierLabel: string }
  limits: { supported: boolean; min: number; max: number; note?: string }
  fitsKdpRange: boolean
  status: 'ok' | 'below-min' | 'above-max' | 'unsupported'
  spineWidthIn: number | null
  spineTextEligible: boolean | null
  readMinutes250: number
  audioMinutes150: number
  comparisonBars: TrimComparisonBar[]
  warnings: string[]
}

function estimateRawForTrim(
  trim: TrimCatalogItem,
  words: number,
  fontSizePt: number,
  lineSpacing: number,
  chapters: number,
  frontBackPages: number
): { wordsPerPage: number; bodyPages: number; chapterPadPages: number; estimatedPages: number } {
  const outsideMargin = 0.625
  const topBottom = 1.5
  const scaleFactor = (11 / fontSizePt) * ((11 * 1.25) / (fontSizePt * lineSpacing))

  // Two-pass gutter iteration so thick books automatically widen their inside margin
  let insideMargin = 0.625
  let wordsPerPage = 250
  let bodyPages = 1
  const chapterPadPages = Math.round(chapters * 0.5)
  let total = frontBackPages + chapterPadPages + 1

  for (let pass = 0; pass < 2; pass++) {
    const textW = Math.max(2.0, trim.widthIn - insideMargin - outsideMargin)
    const textH = Math.max(3.5, trim.heightIn - topBottom)
    wordsPerPage = Math.max(60, Math.round(BASE_WPP_PER_SQIN * textW * textH * scaleFactor))
    bodyPages = Math.max(1, Math.ceil(words / wordsPerPage))
    total = bodyPages + chapterPadPages + frontBackPages
    insideMargin = Math.max(0.625, kdpMinInsideGutterIn(total).inVal)
  }

  return { wordsPerPage, bodyPages, chapterPadPages, estimatedPages: total }
}

const PB_COMPARE_TRIM_IDS = ['5x8', '5.25x8', '5.5x8.5', '6x9', '7x10'] as const
const HC_COMPARE_TRIM_IDS = ['5.5x8.5', '6x9', '6.14x9.21', '7x10', '8.25x11'] as const

export function estimateKdpPages(input: WordCountEstimateInput): WordCountEstimateResult {
  const trim = TRIM_CATALOG.find((t) => t.id === input.trimId) || TRIM_CATALOG.find((t) => t.id === '6x9')!
  const raw = estimateRawForTrim(
    trim,
    input.words,
    input.fontSizePt,
    input.lineSpacing,
    input.chapters,
    input.frontBackPages
  )

  const lowPages = Math.max(1, Math.round(raw.bodyPages * 0.88) + raw.chapterPadPages + input.frontBackPages)
  const highPages = Math.max(raw.estimatedPages, Math.round(raw.bodyPages * 1.12) + raw.chapterPadPages + input.frontBackPages)
  const kdpPrintedPages =
    input.binding === 'paperback'
      ? raw.estimatedPages % 2 === 1
        ? raw.estimatedPages + 1
        : raw.estimatedPages
      : raw.estimatedPages

  const limits = limitsForTrimBinding(trim, input.binding, input.paper)
  const gutter = kdpMinInsideGutterIn(kdpPrintedPages)
  const warnings: string[] = []

  let status: WordCountEstimateResult['status'] = 'ok'
  if (!limits.supported) {
    status = 'unsupported'
    if (limits.note) warnings.push(limits.note)
  } else if (kdpPrintedPages < limits.min) {
    status = 'below-min'
    warnings.push(
      `Estimated ${kdpPrintedPages} pages is below KDP’s ${limits.min}-page minimum for ${trim.label} ${input.binding} (${SPINE_PAPERS[input.paper].label.split(' (')[0]}). Consider a smaller trim size, larger font, or more front/back matter.`
    )
  } else if (kdpPrintedPages > limits.max) {
    status = 'above-max'
    warnings.push(
      `Estimated ${kdpPrintedPages} pages exceeds KDP’s ${limits.max}-page maximum for ${trim.label} ${input.binding} (${SPINE_PAPERS[input.paper].label.split(' (')[0]}). Switch to a wider trim (e.g. 6″×9″ or 7″×10″), tighten typography, or split into two volumes.`
    )
  }

  if (input.binding === 'hardcover' && kdpPrintedPages === 75) {
    warnings.push('KDP Print Options lists 75 pages minimum for Hardcover, but KDP’s official Cover Calculator starts at 76 pages — add 1 page if you need an official cover template.')
  }

  let spineWidthIn: number | null = null
  let spineTextEligible: boolean | null = null
  if (input.binding === 'paperback' && limits.supported) {
    spineWidthIn = kdpPrintedPages * SPINE_PAPERS[input.paper].factorIn
    spineTextEligible = raw.estimatedPages >= 79
    if (!spineTextEligible) {
      warnings.push('Under 79 pages (80 printed pages): KDP prohibits spine text on thin paperbacks (G201953020).')
    }
  }

  if (trim.isLarge) {
    warnings.push(`${trim.label} exceeds 6.12″ W or 9″ H, so KDP classifies it as a Large Trim with higher per-page print costs than Regular trims (such as 6″×9″).`)
  }

  const compareIds: string[] =
    input.binding === 'hardcover' ? [...HC_COMPARE_TRIM_IDS] : [...PB_COMPARE_TRIM_IDS]
  if (!compareIds.includes(trim.id)) compareIds.push(trim.id)
  const comparisonBars: TrimComparisonBar[] = compareIds
    .map((id) => TRIM_CATALOG.find((t) => t.id === id))
    .filter((t): t is TrimCatalogItem => Boolean(t))
    .map((t) => {
      const r = estimateRawForTrim(t, input.words, input.fontSizePt, input.lineSpacing, input.chapters, input.frontBackPages)
      const evenP = r.estimatedPages % 2 === 1 ? r.estimatedPages + 1 : r.estimatedPages
      const cmpLim = limitsForTrimBinding(t, input.binding, input.paper)
      const cmpCount = input.binding === 'paperback' ? evenP : r.estimatedPages
      return {
        trimId: t.id,
        shortLabel: t.shortLabel,
        pages: r.estimatedPages,
        evenPages: evenP,
        wordsPerPage: r.wordsPerPage,
        isSelected: t.id === trim.id,
        fitsKdp: cmpLim.supported && cmpCount >= cmpLim.min && cmpCount <= cmpLim.max,
        isLarge: t.isLarge,
      }
    })

  return {
    trim,
    binding: input.binding,
    paper: input.paper,
    words: input.words,
    wordsPerPage: raw.wordsPerPage,
    bodyPages: raw.bodyPages,
    chapterPadPages: raw.chapterPadPages,
    frontBackPages: input.frontBackPages,
    estimatedPages: raw.estimatedPages,
    lowPages,
    highPages,
    kdpPrintedPages,
    gutter,
    limits,
    fitsKdpRange: status === 'ok',
    status,
    spineWidthIn,
    spineTextEligible,
    readMinutes250: Math.max(1, Math.round(input.words / 250)),
    audioMinutes150: Math.max(1, Math.round(input.words / 150)),
    comparisonBars,
    warnings,
  }
}

export function formatDuration(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  if (hrs === 0) return `${mins} min`
  return mins === 0 ? `${hrs} hr` : `${hrs} hr ${mins} min`
}
