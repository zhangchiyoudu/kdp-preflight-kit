// Free Amazon KDP Ads ACOS, Break-Even CPC & Royalty Profit Calculator.
// Reuses exact official Amazon KDP royalty engines:
// - Kindle eBook 35% vs 70% (July 7, 2026 Amazon.com $2.99-$12.99 band & $0.15/MB): G200634500 / G200634560
// - Paperback Printing Cost & 50%/60% Royalty: G201834340 / G201834330
// - Hardcover Printing Cost & 50%/60% Royalty: GHT976ZKSKUXBB6H / G77F3WPD3KQLJTFS

import { MAX_DECIMAL_INPUT_LEN } from './barcodeCalc'
import { calculateEbookRoyalty } from './ebookRoyaltyCalc'
import {
  MAX_LIST_PRICE,
  calculatePrintingCost,
  calculateRoyalty,
  derivedMinListPrice,
  royaltyRate,
  type CalcInk,
} from './kdpRates'

export type AdsBookMode = 'ebook' | 'paperback' | 'hardcover' | 'manual'
export type AdsTrimTier = 'regular' | 'large'

export interface AdsCalcInput {
  mode: AdsBookMode
  listPriceRaw: string
  fileMbRaw: string
  pagesRaw: string
  ink: CalcInk
  trimTier: AdsTrimTier
  manualRoyaltyRaw: string
  cpcRaw: string
  cvrPctRaw: string
  readThroughRaw: string
}

export interface AdsCvrScenario {
  cvrPct: number
  cvrLabel: string
  clicksPerSale: number
  cpa: number
  actualAcosPct: number
  netProfitBase: number
  netProfitTotal: number
  isCurrent: boolean
}

export interface AdsCalcResult {
  mode: AdsBookMode
  modeSummary: string
  listPrice: number
  deliveryOrPrintCost: number | null
  royaltyTierLabel: string
  royaltyPerSale: number
  readThroughBonus: number
  totalValuePerSale: number
  breakEvenAcosPct: number
  breakEvenAcosWithBonusPct: number
  breakEvenRoas: number
  breakEvenRoasWithBonus: number
  cpc: number
  cpcExact: string
  cvrPct: number
  clicksPerSale: number
  maxCpcBase: number
  maxCpcBaseExact: string
  maxCpcWithBonus: number
  maxCpcWithBonusExact: string
  cpa: number
  actualAcosPct: number
  netProfitBase: number
  netProfitTotal: number
  verdict: 'profit' | 'breakeven' | 'loss'
  scenarios: AdsCvrScenario[]
  warnings: string[]
}

interface ExactDec {
  intVal: bigint
  scale: number
  numVal: number
  norm: string
}

function parseStrictNonNegExact(raw: string, min: number, max: number): ExactDec | null {
  const s = raw.trim()
  if (!s || s.length > MAX_DECIMAL_INPUT_LEN || !/^\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < min || n > max) return null
  const [rawInt, rawFrac = ''] = s.split('.')
  const intPart = rawInt.replace(/^0+(?=\d)/, '') || '0'
  const fracPart = rawFrac.replace(/0+$/, '')
  const intVal = BigInt(intPart + fracPart)
  const scale = fracPart.length
  const norm = fracPart ? `${intPart}.${fracPart}` : intPart
  return { intVal, scale, numVal: n, norm }
}

/** Format an exact terminating decimal (intVal / 10^scale) as USD with >= 2 decimals and NO precision loss. */
function formatExactTerminatingUsd(intVal: bigint, scale: number): string {
  const neg = intVal < 0n
  const abs = neg ? -intVal : intVal
  const pow = 10n ** BigInt(scale)
  const whole = abs / pow
  const rem = abs % pow
  const remStr = scale > 0 ? rem.toString().padStart(scale, '0').replace(/0+$/, '') : ''
  const finalFrac = remStr.length === 0 ? '00' : remStr.length === 1 ? `${remStr}0` : remStr
  const wholeFmt = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${neg ? '-' : ''}$${wholeFmt}.${finalFrac}`
}

/** Exact half-up rounding of a signed BigInt fraction (num / den, den > 0) to integer cents. */
function roundSignedFracToCents(num: bigint, den: bigint): number {
  const neg = num < 0n
  const absNum = neg ? -num : num
  const scaled = absNum * 100n
  const q = scaled / den
  const r = scaled % den
  const rounded = r * 2n >= den ? q + 1n : q
  return neg ? -Number(rounded) : Number(rounded)
}

function parseStrictNonNegDecimal(raw: string, min: number, max: number): number | null {
  const parsed = parseStrictNonNegExact(raw, min, max)
  return parsed ? parsed.numVal : null
}

function parseStrictInt(raw: string, min: number, max: number): number | null {
  const s = raw.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) return null
  const clean = s.replace(/,/g, '')
  if (clean.length > 9) return null
  const n = Number(clean)
  if (!Number.isSafeInteger(n) || n < min || n > max) return null
  return n
}

export function formatUsd(val: number, signed = false): string {
  const rounded = Math.round(val * 100) / 100
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded
  const neg = clean < 0
  const absStr = Math.abs(clean).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  if (neg) return `-$${absStr}`
  if (signed && clean > 0) return `+$${absStr}`
  return `$${absStr}`
}

/** Format CPC preserving sub-cent precision (2 to 4 decimals, stripping trailing zeros beyond 2). */
export function formatCpc(val: number): string {
  const rounded = Math.round(val * 10000) / 10000
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded
  const fixed4 = clean.toFixed(4)
  const [intPart, frac4] = fixed4.split('.')
  const trimmedFrac = frac4.replace(/0+$/, '')
  const finalFrac = trimmedFrac.length <= 2 ? frac4.slice(0, 2) : trimmedFrac
  return `$${Number(intPart).toLocaleString('en-US')}.${finalFrac}`
}

function normalizeExactDecimalUsd(raw: string): string {
  const s = raw.trim()
  const [rawInt, rawFrac = ''] = s.split('.')
  const intPart = rawInt.replace(/^0+(?=\d)/, '') || '0'
  const trimmedFrac = rawFrac.replace(/0+$/, '')
  const finalFrac = trimmedFrac.length === 0 ? '00' : trimmedFrac.length === 1 ? `${trimmedFrac}0` : trimmedFrac
  return `$${intPart}.${finalFrac}`
}

export function formatPct(val: number): string {
  const rounded = Math.round(val * 10) / 10
  return `${rounded.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
}

export function calculateKdpAds(input: AdsCalcInput): { ok: true; result: AdsCalcResult } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const warnings: string[] = []

  const cpcDec = parseStrictNonNegExact(input.cpcRaw, 0.01, 50)
  const cvrDec = parseStrictNonNegExact(input.cvrPctRaw, 0.1, 100)
  const bonusDec = parseStrictNonNegExact(input.readThroughRaw, 0, 500)
  const cpc = cpcDec ? cpcDec.numVal : null
  const cvrPct = cvrDec ? cvrDec.numVal : null
  const readThroughBonus = bonusDec ? bonusDec.numVal : null

  if (cpc === null) {
    errors.push('Enter a valid Cost Per Click (CPC) between $0.01 and $50.00 (plain decimal, no scientific notation).')
  }
  if (cvrPct === null) {
    errors.push('Enter a valid Conversion Rate between 0.1% and 100% (e.g. 10 for 1 sale per 10 clicks).')
  }
  if (readThroughBonus === null) {
    errors.push('Enter an optional Read-Through / KU Bonus per Sale between $0.00 and $500.00.')
  }

  let listPrice = 0
  let royaltyPerSale = 0
  let deliveryOrPrintCost: number | null = null
  let royaltyTierLabel = ''
  let modeSummary = ''

  if (input.mode === 'ebook') {
    const eb = calculateEbookRoyalty({
      marketId: 'us',
      listPriceRaw: input.listPriceRaw,
      fileMbRaw: input.fileMbRaw,
      vatPctRaw: '0',
      kdpSelect: true,
    })
    if (!eb.result) {
      errors.push(`Kindle eBook (Amazon.com): ${eb.error}`)
    } else {
      const r = eb.result
      listPrice = r.listPrice
      const r70 = r.eligible70 && r.royalty70 !== null ? r.royalty70 : null
      const r35 = r.eligible35 && r.royalty35 !== null ? r.royalty35 : null
      if (r70 === null && r35 === null) {
        errors.push(
          `Amazon.com eBook list price $${r.listPrice.toFixed(2)} at ${input.fileMbRaw.trim()} MB is ineligible for both 70% and 35% KDP royalties (${r.reason35 || r.reason70 || 'outside allowed bounds'}).`
        )
      } else if (r70 !== null && (r35 === null || r70 >= r35)) {
        royaltyPerSale = r70
        deliveryOrPrintCost = r.deliveryCost
        royaltyTierLabel = r35 !== null && Math.abs(r70 - r35) < 1e-9 ? '70% / 35% Exact Tie' : '70% eBook Royalty'
        modeSummary = `Kindle eBook (Amazon.com · $${listPrice.toFixed(2)} · ${input.fileMbRaw.trim()} MB · ${royaltyTierLabel})`
      } else if (r35 !== null) {
        royaltyPerSale = r35
        deliveryOrPrintCost = 0
        royaltyTierLabel = '35% eBook Royalty ($0 delivery)'
        modeSummary = `Kindle eBook (Amazon.com · $${listPrice.toFixed(2)} · ${input.fileMbRaw.trim()} MB · 35%)`
        if (r70 !== null && r35 > r70) {
          warnings.push(
            `At ${input.fileMbRaw.trim()} MB, KDP’s 35% eBook option (${formatUsd(r35)}) beats 70% (${formatUsd(r70)}) because 70% deducts $0.15/MB delivery fees — calculations below use the higher 35% royalty.`
          )
        } else if (!r.eligible70) {
          warnings.push(
            `At $${listPrice.toFixed(2)} on Amazon.com, this eBook is outside the July 7, 2026 $2.99–$12.99 70% band, so calculations use the 35% royalty (${formatUsd(r35)}).`
          )
        }
      }
      if (royaltyPerSale <= 0 && errors.length === 0) {
        errors.push('Net eBook royalty must be greater than $0.00 to calculate break-even ACOS.')
      }
    }
  } else if (input.mode === 'paperback' || input.mode === 'hardcover') {
    const binding = input.mode
    const ink: CalcInk =
      binding === 'hardcover' && (input.ink === 'groundwood' || input.ink === 'standardColor')
        ? 'black'
        : input.ink
    const maxPages = binding === 'hardcover' ? 550 : ink === 'standardColor' ? 600 : 828
    const minPages = binding === 'hardcover' ? 75 : ink === 'standardColor' ? 72 : 24
    const pages = parseStrictInt(input.pagesRaw, minPages, maxPages)
    const parsedPrice = parseStrictNonNegDecimal(input.listPriceRaw, 0.01, MAX_LIST_PRICE[binding].US ?? 250)

    if (pages === null) {
      errors.push(`Enter a whole-number page count between ${minPages} and ${maxPages} for US ${binding}.`)
    }
    if (parsedPrice === null) {
      errors.push(`Enter a US ${binding} list price between $0.01 and $${(MAX_LIST_PRICE[binding].US ?? 250).toFixed(2)}.`)
    }

    if (pages !== null && parsedPrice !== null) {
      const large = input.trimTier === 'large'
      const breakdown = calculatePrintingCost(binding, ink, 'US', pages, large)
      if (!breakdown) {
        errors.push(
          `Page count ${pages} is unlisted in KDP’s official US ${binding} cost table for this ink type (e.g., 41p Premium Color PB, 113p Groundwood PB, or 109p B&W Hardcover are unlisted). Try an even page count.`
        )
      } else {
        const minPrice = derivedMinListPrice(binding, 'US', breakdown.cost)
        const rate = royaltyRate(binding, 'US', parsedPrice)
        if (rate === null) {
          errors.push('US print list prices strictly between $9.98 and $9.99 fall in KDP’s undefined royalty band gap — use $9.98 or $9.99.')
        } else if (minPrice !== null && parsedPrice + 1e-9 < minPrice) {
          errors.push(
            `List price $${parsedPrice.toFixed(2)} is below KDP’s derived minimum list price ($${minPrice.toFixed(2)}) for a ${pages}-page ${large ? 'Large' : 'Regular'}-trim US ${binding} (printing cost ${formatUsd(breakdown.cost)}).`
          )
        } else {
          const rawRoyalty = calculateRoyalty(rate, parsedPrice, breakdown.cost)
          const roundedRoyalty = Math.round(rawRoyalty * 100) / 100
          if (roundedRoyalty <= 0) {
            errors.push(
              `At $${parsedPrice.toFixed(2)}, printing cost (${formatUsd(breakdown.cost)}) leaves $0.00 net royalty — raise list price above $${(minPrice ?? parsedPrice).toFixed(2)} to compute break-even ACOS.`
            )
          } else {
            listPrice = parsedPrice
            deliveryOrPrintCost = Math.round(breakdown.cost * 100) / 100
            royaltyPerSale = roundedRoyalty
            royaltyTierLabel = `${Math.round(rate * 100)}% US Print Royalty`
            const inkName =
              ink === 'black'
                ? 'B&W'
                : ink === 'groundwood'
                  ? 'Groundwood'
                  : ink === 'standardColor'
                    ? 'Standard Color'
                    : 'Premium Color'
            modeSummary = `US ${binding === 'paperback' ? 'Paperback' : 'Hardcover'} (${pages}p · ${inkName} · ${large ? 'Large' : 'Regular'} trim · $${listPrice.toFixed(2)})`
            if (binding === 'hardcover' && pages === 75) {
              warnings.push('Note: KDP Hardcover print cost tables start at 75p, while KDP’s Cover Calculator starts at 76p.')
            }
          }
        }
      }
    }
  } else {
    const parsedPrice = parseStrictNonNegDecimal(input.listPriceRaw, 0.01, 500)
    const parsedRoyalty = parseStrictNonNegDecimal(input.manualRoyaltyRaw, 0.01, 500)
    if (parsedPrice === null) {
      errors.push('Enter a valid List Price between $0.01 and $500.00.')
    }
    if (parsedRoyalty === null) {
      errors.push('Enter a valid Net Royalty per Sale between $0.01 and $500.00.')
    }
    if (parsedPrice !== null && parsedRoyalty !== null) {
      if (parsedRoyalty > parsedPrice) {
        errors.push('Net Royalty per Sale cannot exceed List Price — enter any extra series read-through or KU value in the Optional Read-Through Bonus field instead.')
      } else {
        listPrice = parsedPrice
        royaltyPerSale = Math.round(parsedRoyalty * 100) / 100
        deliveryOrPrintCost = null
        royaltyTierLabel = 'Custom / Manual Net Royalty'
        modeSummary = `Manual Book ($${listPrice.toFixed(2)} list · ${formatUsd(royaltyPerSale)} net royalty)`
      }
    }
  }

  if (errors.length > 0 || cpc === null || cvrPct === null || readThroughBonus === null || !cpcDec || !cvrDec || !bonusDec) {
    return { ok: false, errors }
  }

  const royaltyCents = BigInt(Math.round(royaltyPerSale * 100))
  const bonusCents = BigInt(Math.round(readThroughBonus * 100))
  const totalValueCents = royaltyCents + bonusCents
  const totalValuePerSale = Number(totalValueCents) / 100

  const breakEvenAcosPct = (royaltyPerSale / listPrice) * 100
  const breakEvenAcosWithBonusPct = (totalValuePerSale / listPrice) * 100
  const breakEvenRoas = listPrice / royaltyPerSale
  const breakEvenRoasWithBonus = listPrice / totalValuePerSale

  // Exact terminating decimal Max CPC = (cents / 100) * (cvrInt / 10^cvrScale / 100)
  // = (cents * cvrInt) / 10^(4 + cvrScale)
  const maxCpcScale = 4 + cvrDec.scale
  const maxCpcBaseExact = formatExactTerminatingUsd(royaltyCents * cvrDec.intVal, maxCpcScale)
  const maxCpcWithBonusExact = formatExactTerminatingUsd(totalValueCents * cvrDec.intVal, maxCpcScale)

  const clicksPerSale = 100 / cvrPct
  const maxCpcBase = royaltyPerSale * (cvrPct / 100)
  const maxCpcWithBonus = totalValuePerSale * (cvrPct / 100)

  // Exact BigInt rational CPA = (cpcInt / 10^cpcScale) * 100 / (cvrInt / 10^cvrScale)
  // = (cpcInt * 100 * 10^cvrScale) / (cvrInt * 10^cpcScale)
  const cpaNum = cpcDec.intVal * 100n * (10n ** BigInt(cvrDec.scale))
  const cpaDen = cvrDec.intVal * (10n ** BigInt(cpcDec.scale))
  const cpaCents = roundSignedFracToCents(cpaNum, cpaDen)
  const cpa = Number(cpaNum) / Number(cpaDen)
  const actualAcosPct = (cpa / listPrice) * 100

  // Exact BigInt net profit fraction = (valueCents / 100) - (cpaNum / cpaDen)
  // = (valueCents * cpaDen - cpaNum * 100) / (100 * cpaDen)
  const netBaseNum = royaltyCents * cpaDen - cpaNum * 100n
  const netTotalNum = totalValueCents * cpaDen - cpaNum * 100n
  const netDen = 100n * cpaDen
  const roundedNetBaseCents = roundSignedFracToCents(netBaseNum, netDen)
  const roundedNetTotalCents = roundSignedFracToCents(netTotalNum, netDen)
  const netProfitBase = roundedNetBaseCents / 100
  const netProfitTotal = roundedNetTotalCents / 100

  const verdict: AdsCalcResult['verdict'] =
    roundedNetTotalCents > 0 ? 'profit' : roundedNetTotalCents < 0 ? 'loss' : 'breakeven'

  if (readThroughBonus > 0) {
    warnings.push(
      `Includes your optional +${formatUsd(readThroughBonus)} read-through / KU bonus per sale (user-supplied estimate, not guaranteed by Amazon). Book-1-only break-even ACOS is ${formatPct(breakEvenAcosPct)} (exact max CPC ${maxCpcBaseExact}).`
    )
  }
  if (cpc < 0.02) {
    warnings.push('Note: Amazon Ads US Sponsored Products typically enforces a $0.02 minimum CPC bid.')
  }

  const baseCvrs = [5, 8, 10, 15, 20]
  const scenarios: AdsCvrScenario[] = baseCvrs.map((r) => {
    const cps = 100 / r
    const scCpaNum = cpcDec.intVal * 100n
    const scCpaDen = BigInt(r) * (10n ** BigInt(cpcDec.scale))
    const scCpa = Number(scCpaNum) / Number(scCpaDen)
    const scNetBase = roundSignedFracToCents(royaltyCents * scCpaDen - scCpaNum * 100n, 100n * scCpaDen) / 100
    const scNetTotal = roundSignedFracToCents(totalValueCents * scCpaDen - scCpaNum * 100n, 100n * scCpaDen) / 100
    return {
      cvrPct: r,
      cvrLabel: `${r}%`,
      clicksPerSale: cps,
      cpa: scCpa,
      actualAcosPct: (scCpa / listPrice) * 100,
      netProfitBase: scNetBase,
      netProfitTotal: scNetTotal,
      isCurrent: Math.abs(r - cvrPct) < 1e-9,
    }
  })

  if (!scenarios.some((s) => s.isCurrent)) {
    scenarios.push({
      cvrPct,
      cvrLabel: `${cvrDec.norm}%`,
      clicksPerSale,
      cpa: cpaCents / 100,
      actualAcosPct,
      netProfitBase,
      netProfitTotal,
      isCurrent: true,
    })
    scenarios.sort((a, b) => a.cvrPct - b.cvrPct)
  }

  return {
    ok: true,
    result: {
      mode: input.mode,
      modeSummary,
      listPrice,
      deliveryOrPrintCost,
      royaltyTierLabel,
      royaltyPerSale,
      readThroughBonus,
      totalValuePerSale,
      breakEvenAcosPct,
      breakEvenAcosWithBonusPct,
      breakEvenRoas,
      breakEvenRoasWithBonus,
      cpc,
      cpcExact: normalizeExactDecimalUsd(input.cpcRaw),
      cvrPct,
      clicksPerSale,
      maxCpcBase,
      maxCpcBaseExact,
      maxCpcWithBonus,
      maxCpcWithBonusExact,
      cpa: cpaCents / 100,
      actualAcosPct,
      netProfitBase,
      netProfitTotal,
      verdict,
      scenarios,
      warnings,
    },
  }
}
