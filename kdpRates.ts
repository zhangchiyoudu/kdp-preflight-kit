// Official Amazon KDP printing cost & royalty rates (fetched 2026-12-13, en_US):
// - Paperback Printing Cost: G201834340
// - Hardcover Printing Cost: GHT976ZKSKUXBB6H
// - Paperback Royalty: G201834330
// - Hardcover Royalty: G77F3WPD3KQLJTFS
// - Expanded Distribution: GQTT4W3T5AYK7L45
// - Print Options: G201834180
// Unlisted marketplace/ink combinations are intentionally omitted (never fabricated).

export type Market = 'US' | 'UK' | 'EU' | 'CA' | 'AU' | 'PL' | 'SE' | 'JP'
export type CalcBinding = 'paperback' | 'hardcover'
export type CalcInk = 'black' | 'groundwood' | 'standardColor' | 'premiumColor'

export const MARKET_META: Record<Market, { label: string; currency: string; symbol: string; decimals: number }> = {
  US: { label: 'Amazon.com (US)', currency: 'USD', symbol: '$', decimals: 2 },
  UK: { label: 'Amazon.co.uk (UK)', currency: 'GBP', symbol: '£', decimals: 2 },
  EU: { label: 'Amazon EU (DE/ES/FR/IT/NL/IE/BE)', currency: 'EUR', symbol: '€', decimals: 2 },
  CA: { label: 'Amazon.ca (Canada)', currency: 'CAD', symbol: 'CA$', decimals: 2 },
  AU: { label: 'Amazon.com.au (Australia)', currency: 'AUD', symbol: 'A$', decimals: 2 },
  PL: { label: 'Amazon.pl (Poland)', currency: 'PLN', symbol: 'PLN ', decimals: 2 },
  SE: { label: 'Amazon.se (Sweden)', currency: 'SEK', symbol: 'SEK ', decimals: 2 },
  JP: { label: 'Amazon.co.jp (Japan)', currency: 'JPY', symbol: '¥', decimals: 0 },
}

export const LARGE_TRIM = { widthGtIn: 6.12, heightGtIn: 9, widthGtMm: 155.5, heightGtMm: 228.6 } as const
export const isLargeTrim = (wIn: number, hIn: number) => wIn > 6.12 || hIn > 9

// Tuple: [regularFixed, regularPerPage, largeFixed, largePerPage]
type Row = readonly [number, number, number, number]
interface Band {
  min: number
  max: number
  rows: Partial<Record<Market, Row>>
  minByMarket?: Partial<Record<Market, number>>
  maxByMarket?: Partial<Record<Market, number>>
}

export const PAPERBACK_COST: Record<CalcInk, Band[]> = {
  black: [
    {
      min: 24,
      max: 110,
      maxByMarket: { AU: 108 },
      rows: {
        US: [2.30, 0, 2.84, 0],
        CA: [2.99, 0, 3.53, 0],
        UK: [1.93, 0, 2.15, 0],
        EU: [2.05, 0, 2.48, 0],
        PL: [9.58, 0, 11.61, 0],
        SE: [22.84, 0, 27.67, 0],
        AU: [4.74, 0, 5.28, 0],
        JP: [422, 0, 530, 0],
      },
    },
    {
      min: 110,
      max: 828,
      rows: {
        US: [1.00, 0.012, 1.00, 0.017],
        CA: [1.26, 0.016, 1.26, 0.021],
        UK: [0.85, 0.010, 0.85, 0.012],
        EU: [0.75, 0.012, 0.75, 0.016],
        PL: [3.51, 0.056, 3.51, 0.075],
        SE: [8.37, 0.134, 8.37, 0.179],
        AU: [2.42, 0.022, 2.42, 0.027],
        JP: [206, 2, 206, 3],
      },
    },
  ],
  groundwood: [
    {
      min: 24,
      max: 112,
      rows: {
        US: [2.23, 0, 2.75, 0],
        CA: [2.90, 0, 3.42, 0],
        UK: [1.88, 0, 2.08, 0],
        EU: [1.98, 0, 2.39, 0],
        PL: [9.26, 0, 11.21, 0],
        SE: [22.12, 0, 26.74, 0],
        AU: [4.62, 0, 5.14, 0],
        JP: [411.20, 0, 513.80, 0],
      },
    },
    {
      min: 114,
      max: 828,
      rows: {
        US: [1.00, 0.0114, 1.00, 0.0162],
        CA: [1.26, 0.0152, 1.26, 0.0200],
        UK: [0.85, 0.0095, 0.85, 0.0114],
        EU: [0.75, 0.0114, 0.75, 0.0152],
        PL: [3.51, 0.0532, 3.51, 0.0713],
        SE: [8.37, 0.1273, 8.37, 0.1701],
        AU: [2.42, 0.0209, 2.42, 0.0257],
        JP: [206, 1.9, 206, 2.85],
      },
    },
  ],
  premiumColor: [
    {
      min: 24,
      max: 40,
      rows: {
        US: [3.60, 0, 4.20, 0],
        CA: [4.66, 0, 5.26, 0],
        UK: [2.59, 0, 3.24, 0],
        EU: [2.85, 0, 3.61, 0],
        PL: [12.86, 0, 15.32, 0],
        SE: [30.65, 0, 36.51, 0],
        AU: [5.82, 0, 6.42, 0],
        JP: [475, 0, 475, 0],
      },
    },
    {
      min: 42,
      max: 828,
      rows: {
        US: [1.00, 0.065, 1.00, 0.08],
        CA: [1.26, 0.085, 1.26, 0.10],
        UK: [0.85, 0.0435, 0.85, 0.0598],
        EU: [0.75, 0.0525, 0.75, 0.0715],
        PL: [3.51, 0.267, 3.51, 0.337],
        SE: [8.37, 0.636, 8.37, 0.804],
        AU: [2.42, 0.085, 2.42, 0.100],
        JP: [206, 4, 206, 5],
      },
    },
  ],
  // AU is intentionally absent (unlisted on KDP G201834340)
  standardColor: [
    {
      min: 72,
      max: 600,
      rows: {
        US: [1.00, 0.0255, 1.00, 0.0402],
        CA: [1.26, 0.037, 1.26, 0.052],
        UK: [0.85, 0.020, 0.85, 0.027],
        EU: [0.75, 0.024, 0.75, 0.035],
        PL: [3.51, 0.112, 3.51, 0.164],
        SE: [8.37, 0.268, 8.37, 0.3691],
        JP: [206, 3.50, 206, 4.50],
      },
    },
  ],
}

// Hardcover cost page GHT976ZKSKUXBB6H lists US, UK, EU, PL, SE only.
export const HARDCOVER_COST: Partial<Record<CalcInk, Band[]>> = {
  black: [
    {
      min: 75,
      max: 108,
      rows: {
        UK: [5.23, 0, 5.45, 0],
        US: [6.80, 0, 7.49, 0],
        EU: [5.95, 0, 6.35, 0],
        PL: [27.85, 0, 29.87, 0],
        SE: [66.38, 0, 71.21, 0],
      },
    },
    {
      min: 110,
      max: 550,
      rows: {
        UK: [4.15, 0.010, 4.15, 0.012],
        US: [5.65, 0.012, 5.65, 0.017],
        EU: [4.65, 0.012, 4.65, 0.016],
        PL: [20.34, 0.056, 20.34, 0.075],
        SE: [48.49, 0.134, 48.49, 0.179],
      },
    },
  ],
  premiumColor: [
    {
      min: 75,
      max: 550,
      rows: {
        UK: [4.15, 0.045, 4.15, 0.060],
        US: [5.65, 0.065, 5.65, 0.080],
        EU: [4.65, 0.057, 4.65, 0.072],
        PL: [21.78, 0.267, 21.78, 0.337],
        SE: [51.91, 0.636, 51.91, 0.804],
      },
    },
  ],
}

export const ROYALTY_THRESHOLDS: Record<CalcBinding, Record<Market, readonly [number, number]>> = {
  paperback: {
    US: [9.98, 9.99],
    EU: [9.98, 9.99],
    UK: [7.98, 7.99],
    CA: [13.98, 13.99],
    AU: [13.98, 13.99],
    JP: [999, 1000],
    PL: [39, 40],
    SE: [109, 110],
  },
  hardcover: {
    US: [9.98, 9.99],
    EU: [9.98, 9.99],
    UK: [7.98, 7.99],
    CA: [13.98, 13.99],
    AU: [13.98, 13.99],
    JP: [999, 1000],
    PL: [39, 40],
    SE: [98, 99],
  },
}

export const MAX_LIST_PRICE: Record<CalcBinding, Partial<Record<Market, number>>> = {
  paperback: { US: 250, CA: 350, UK: 250, EU: 250, PL: 1200, SE: 2500, AU: 350, JP: 30000 },
  hardcover: { US: 250, UK: 250, EU: 250, PL: 1200, SE: 2500 },
}

export const ED_RATE = 0.40
export const ED_MARKETS: readonly Market[] = ['US', 'UK']

export interface CostBreakdown {
  cost: number
  fixed: number
  perPage: number
  fixedOnly: boolean
  bandMin: number
  bandMax: number
}

export function calculatePrintingCost(
  binding: CalcBinding,
  ink: CalcInk,
  market: Market,
  pages: number,
  large: boolean,
): CostBreakdown | null {
  if (!Number.isInteger(pages)) return null
  const table = binding === 'paperback' ? PAPERBACK_COST : HARDCOVER_COST
  const bands = table[ink]
  if (!bands) return null
  for (const b of bands) {
    const min = b.minByMarket?.[market] ?? b.min
    const max = b.maxByMarket?.[market] ?? b.max
    if (pages < min || pages > max) continue
    const r = b.rows[market]
    if (!r) return null
    const fixed = large ? r[2] : r[0]
    const perPage = large ? r[3] : r[1]
    return {
      cost: fixed + pages * perPage,
      fixed,
      perPage,
      fixedOnly: perPage === 0,
      bandMin: min,
      bandMax: max,
    }
  }
  return null
}

export function royaltyRate(binding: CalcBinding, market: Market, listPrice: number): 0.5 | 0.6 | null {
  const t = ROYALTY_THRESHOLDS[binding][market]
  if (!t || !Number.isFinite(listPrice) || listPrice <= 0) return null
  if (listPrice >= t[1]) return 0.6
  if (listPrice <= t[0]) return 0.5
  return null
}

export function calculateRoyalty(rate: number, listPrice: number, cost: number): number {
  return rate * listPrice - cost
}

// Derived from KDP's cost / rate rule across the 50% and 60% royalty bands,
// rounded up to the currency minor unit and verified so rate * min - cost >= 0.
export function derivedMinListPrice(binding: CalcBinding, market: Market, cost: number): number | null {
  const t = ROYALTY_THRESHOLDS[binding][market]
  const meta = MARKET_META[market]
  if (!t || !meta || !Number.isFinite(cost) || cost <= 0) return null
  const factor = 10 ** meta.decimals
  const ceilMinor = (val: number) => Math.ceil(val * factor - 1e-9) / factor

  const at50 = ceilMinor(cost / 0.5)
  if (at50 <= t[0]) {
    const net50 = 0.5 * at50 - cost
    if (net50 >= -1e-9) return at50
    const bumped = Math.round((at50 + 1 / factor) * factor) / factor
    if (bumped <= t[0]) return bumped
  }

  let at60 = Math.max(ceilMinor(cost / 0.6), t[1])
  while (0.6 * at60 - cost < -1e-9) {
    at60 = Math.round((at60 + 1 / factor) * factor) / factor
  }
  return at60
}

export function formatMoney(market: Market, amount: number): string {
  const meta = MARKET_META[market]
  const clean = Math.abs(amount) < 1e-9 ? 0 : amount
  const sign = clean < 0 ? '-' : ''
  const abs = Math.abs(clean).toFixed(meta.decimals)
  if (meta.symbol.trim() === meta.currency) {
    return `${sign}${meta.symbol}${abs}`
  }
  return `${sign}${meta.symbol}${abs} ${meta.currency}`
}
