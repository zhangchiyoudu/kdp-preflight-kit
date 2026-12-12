// Official Amazon KDP Select / Kindle+ KENP Page-Read Royalty Estimator.
// Sources verified against live Amazon KDP Help (en_US, fetched 2026-12-13):
// - Kindle Edition Normalized Page (KENP) & 3,000-page cap per customer: G5HHMLVVEW48MQYW
// - Royalties in Kindle+ & KDP Select Global Fund: G201541130
// - Digital Pricing Page (US 70% vs 35% comparison, July 7, 2026 $2.99-$12.99 band): G200634500 / G200634560

import { MAX_DECIMAL_INPUT_LEN, type Fraction } from './barcodeCalc'
import { calculateEbookRoyalty, EBOOK_MARKETS } from './ebookRoyaltyCalc'

export const KENP_CAP_PER_CUSTOMER = 3000 // G5HHMLVVEW48MQYW: max 3,000 KENP Read per title per customer
export const MAX_MONTHLY_KENP = 50_000_000
export const MAX_BOOK_KENP = 10_000

const US_MARKET = EBOOK_MARKETS[0] // Amazon.com (USD)

function parseStrictNonNegInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(trimmed)) return null
  const s = trimmed.replace(/,/g, '')
  if (s.length > 10) return null
  const n = Number(s)
  if (!Number.isSafeInteger(n) || n < min || n > max) return null
  return n
}

function parseStrictRateFraction(raw: string): { frac: Fraction; norm: string; numVal: number } | null {
  const s = raw.trim()
  if (!s || s.length > MAX_DECIMAL_INPUT_LEN || !/^\d+(\.\d+)?$/.test(s)) return null
  const [rawInt, rawFrac = ''] = s.split('.')
  const intPart = rawInt.replace(/^0+(?=\d)/, '')
  const fracPart = rawFrac.replace(/0+$/, '')
  const norm = fracPart ? `${intPart}.${fracPart}` : intPart
  const num = BigInt(intPart + fracPart)
  const den = 10n ** BigInt(fracPart.length)
  // Valid assumed KENP rate: strictly >= $0.0001 and <= $0.1000 per page
  // i.e. 1/10000 <= num/den <= 1/10
  if (num * 10000n < den || num * 10n > den) return null
  return { frac: { num, den }, norm, numVal: Number(norm) }
}

/** Exact half-up rounding of a non-negative BigInt fraction to cents (integer cents). */
function roundFracToCents(num: bigint, den: bigint): number {
  const scaledNum = num * 100n
  const q = scaledNum / den
  const r = scaledNum % den
  const rounded = r * 2n >= den ? q + 1n : q
  return Number(rounded)
}

export function formatUsdFromCents(cents: number): string {
  const neg = cents < 0
  const abs = Math.abs(cents)
  const dollars = Math.floor(abs / 100)
  const rem = abs % 100
  return `${neg ? '-' : ''}$${dollars.toLocaleString('en-US')}.${String(rem).padStart(2, '0')}`
}

export interface KenpScenarioPoint {
  rateLabel: string
  rateValue: number
  monthlyCents: number
  fullReadCents: number
  isCurrent: boolean
}

export interface KenpEstimateResult {
  monthlyKenp: number
  bookKenp: number
  payableBookKenp: number
  cappedBy3000: boolean
  uncappedLossPages: number
  rateNorm: string
  rateNum: number
  monthlyCents: number
  fullReadCents: number
  equivalentFullReads: number
  directSalePriceExact: string
  directSaleBestOption: '70%' | '35%' | 'Tie' | 'Ineligible'
  directSaleBestCents: number | null
  directSaleIneligibleReason: string | null
  directSale70Eligible: boolean
  borrowVsSaleVerdict: 'borrow' | 'sale' | 'tie' | 'unavailable'
  borrowVsSaleDeltaCents: number | null
  borrowsPerDirectSale: number | null
  scenarios: KenpScenarioPoint[]
  warnings: string[]
}

export function calculateKenpRoyalty(opts: {
  monthlyKenpRaw: string
  bookKenpRaw: string
  rateRaw: string
  listPriceRaw: string
  fileMbRaw: string
}): { ok: true; result: KenpEstimateResult } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const monthlyKenp = parseStrictNonNegInt(opts.monthlyKenpRaw, 0, MAX_MONTHLY_KENP)
  const bookKenp = parseStrictNonNegInt(opts.bookKenpRaw, 1, MAX_BOOK_KENP)
  const rate = parseStrictRateFraction(opts.rateRaw)

  if (monthlyKenp === null) {
    errors.push(`Enter a whole-number Monthly KENP Read between 0 and ${MAX_MONTHLY_KENP.toLocaleString('en-US')}.`)
  }
  if (bookKenp === null) {
    errors.push(`Enter a whole-number Book KENP Length between 1 and ${MAX_BOOK_KENP.toLocaleString('en-US')}.`)
  }
  if (rate === null) {
    errors.push('Enter a valid assumed KENP rate between $0.0001 and $0.1000 per page (decimal only, no scientific notation).')
  }

  const ebookCheck = calculateEbookRoyalty({
    marketId: 'us',
    listPriceRaw: opts.listPriceRaw,
    fileMbRaw: opts.fileMbRaw,
    vatPctRaw: '0',
    kdpSelect: true,
  })
  if (!ebookCheck.result) {
    errors.push(`Direct eBook sale comparison (${US_MARKET.domain}): ${ebookCheck.error}`)
  }

  if (errors.length > 0 || monthlyKenp === null || bookKenp === null || rate === null || !ebookCheck.result) {
    return { ok: false, errors }
  }

  const payableBookKenp = Math.min(bookKenp, KENP_CAP_PER_CUSTOMER)
  const cappedBy3000 = bookKenp > KENP_CAP_PER_CUSTOMER
  const uncappedLossPages = Math.max(0, bookKenp - KENP_CAP_PER_CUSTOMER)

  const monthlyCents = roundFracToCents(BigInt(monthlyKenp) * rate.frac.num, rate.frac.den)
  const fullReadCents = roundFracToCents(BigInt(payableBookKenp) * rate.frac.num, rate.frac.den)
  const equivalentFullReads = monthlyKenp / payableBookKenp

  const er = ebookCheck.result
  const r70Cents = er.eligible70 && er.royalty70 !== null ? Math.round(er.royalty70 * 100) : null
  const r35Cents = er.eligible35 && er.royalty35 !== null ? Math.round(er.royalty35 * 100) : null

  let directSaleBestOption: '70%' | '35%' | 'Tie' | 'Ineligible' = 'Ineligible'
  let directSaleBestCents: number | null = null
  let directSaleIneligibleReason: string | null = null
  if (r70Cents !== null && r35Cents !== null) {
    if (r70Cents > r35Cents) {
      directSaleBestOption = '70%'
      directSaleBestCents = r70Cents
    } else if (r35Cents > r70Cents) {
      directSaleBestOption = '35%'
      directSaleBestCents = r35Cents
    } else {
      directSaleBestOption = 'Tie'
      directSaleBestCents = r70Cents
    }
  } else if (r70Cents !== null) {
    directSaleBestOption = '70%'
    directSaleBestCents = r70Cents
  } else if (r35Cents !== null) {
    directSaleBestOption = '35%'
    directSaleBestCents = r35Cents
  } else {
    directSaleIneligibleReason = er.reason35 || er.reason70 || `List price $${er.listPrice.toFixed(2)} at ${opts.fileMbRaw.trim()} MB is outside Amazon.com’s allowed KDP eBook price range.`
  }

  let borrowVsSaleVerdict: 'borrow' | 'sale' | 'tie' | 'unavailable' = 'unavailable'
  let borrowVsSaleDeltaCents: number | null = null
  let borrowsPerDirectSale: number | null = null
  if (directSaleBestCents !== null) {
    if (fullReadCents > directSaleBestCents) {
      borrowVsSaleVerdict = 'borrow'
      borrowVsSaleDeltaCents = fullReadCents - directSaleBestCents
    } else if (directSaleBestCents > fullReadCents) {
      borrowVsSaleVerdict = 'sale'
      borrowVsSaleDeltaCents = directSaleBestCents - fullReadCents
    } else {
      borrowVsSaleVerdict = 'tie'
      borrowVsSaleDeltaCents = 0
    }
    borrowsPerDirectSale = fullReadCents > 0 ? directSaleBestCents / fullReadCents : null
  }

  const baseRates = ['0.0035', '0.0040', '0.0045', '0.0050', '0.0055']
  const scenarioRates = baseRates.map((rStr) => {
    const parsed = parseStrictRateFraction(rStr)!
    return {
      rateLabel: `$${rStr}`,
      rateValue: parsed.numVal,
      monthlyCents: roundFracToCents(BigInt(monthlyKenp) * parsed.frac.num, parsed.frac.den),
      fullReadCents: roundFracToCents(BigInt(payableBookKenp) * parsed.frac.num, parsed.frac.den),
      isCurrent: parsed.frac.num * rate.frac.den === rate.frac.num * parsed.frac.den,
    }
  })

  if (!scenarioRates.some((s) => s.isCurrent)) {
    scenarioRates.push({
      rateLabel: `$${rate.norm}`,
      rateValue: rate.numVal,
      monthlyCents,
      fullReadCents,
      isCurrent: true,
    })
    scenarioRates.sort((a, b) => a.rateValue - b.rateValue)
  }

  const warnings: string[] = []
  if (cappedBy3000) {
    warnings.push(
      `Your book length (${bookKenp.toLocaleString('en-US')} KENP) exceeds Amazon KDP’s official 3,000-KENP cap per title per customer (G5HHMLVVEW48MQYW). The extra ${uncappedLossPages.toLocaleString('en-US')} pages earn $0 per borrower — full-read payout above is capped at 3,000 KENP.`
    )
  }
  if (directSaleBestCents === null) {
    warnings.push(
      `Direct Amazon.com eBook comparison paused: ${directSaleIneligibleReason} (G200634560).`
    )
  } else if (!er.eligible70) {
    warnings.push(
      `At $${er.listPrice.toFixed(2)} on Amazon.com, direct eBook sales earn 35% (outside the July 2026 $2.99–$12.99 70% band), so comparison uses the 35% payout (${formatUsdFromCents(directSaleBestCents)}).`
    )
  }
  warnings.push(
    'Illustrative scenario only: Amazon does not guarantee a fixed KENP rate. Each month’s rate equals that marketplace’s KDP Select Global Fund divided by total KENP read/listened, announced near the 15th of the following month (G5HHMLVVEW48MQYW).'
  )

  return {
    ok: true,
    result: {
      monthlyKenp,
      bookKenp,
      payableBookKenp,
      cappedBy3000,
      uncappedLossPages,
      rateNorm: rate.norm,
      rateNum: rate.numVal,
      monthlyCents,
      fullReadCents,
      equivalentFullReads,
      directSalePriceExact: er.listPriceExact,
      directSaleBestOption,
      directSaleBestCents,
      directSaleIneligibleReason,
      directSale70Eligible: er.eligible70,
      borrowVsSaleVerdict,
      borrowVsSaleDeltaCents,
      borrowsPerDirectSale,
      scenarios: scenarioRates,
      warnings,
    },
  }
}
