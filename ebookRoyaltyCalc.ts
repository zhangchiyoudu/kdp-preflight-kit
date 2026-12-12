// Official Amazon KDP Kindle eBook 35% vs 70% royalty & delivery cost calculator.
// Sources verified against live Amazon KDP Help (en_US, fetched 2026-12-13):
// - Digital Pricing Page / Royalty Options & Delivery Costs: G200634500
// - List Price Requirements (Effective July 7, 2026 $2.99-$12.99 70% band): G200634560

import { MAX_DECIMAL_INPUT_LEN, parseStrictDecimalFraction, type Fraction } from './barcodeCalc'

export type EbookMarketId = 'us' | 'uk' | 'eu' | 'ca' | 'au' | 'jp' | 'in' | 'br' | 'mx'

export interface EbookMarketSpec {
  id: EbookMarketId
  name: string
  domain: string
  currency: string
  symbol: string
  decimals: 0 | 2
  deliveryPerMb: number
  minDelivery: number
  min70: number
  max70: number
  min35Under3Mb: number
  min35_3to10Mb: number
  min35Over10Mb: number
  max35: number
  requiresKdpSelectFor70: boolean
  waivesDeliveryAt10Mb?: boolean
  defaultVatPct: number
}

export const EBOOK_MARKETS: readonly EbookMarketSpec[] = [
  {
    id: 'us', name: 'United States (USD)', domain: 'Amazon.com', currency: 'USD', symbol: '$', decimals: 2,
    deliveryPerMb: 0.15, minDelivery: 0.01, min70: 2.99, max70: 12.99,
    min35Under3Mb: 0.99, min35_3to10Mb: 1.99, min35Over10Mb: 2.99, max35: 200,
    requiresKdpSelectFor70: false, defaultVatPct: 0,
  },
  {
    id: 'uk', name: 'United Kingdom (GBP)', domain: 'Amazon.co.uk', currency: 'GBP', symbol: '£', decimals: 2,
    deliveryPerMb: 0.10, minDelivery: 0.01, min70: 1.77, max70: 12.99,
    min35Under3Mb: 0.77, min35_3to10Mb: 1.25, min35Over10Mb: 1.49, max35: 150,
    requiresKdpSelectFor70: false, defaultVatPct: 0,
  },
  {
    id: 'eu', name: 'Europe (.de/.fr/.es/.it/.nl · EUR)', domain: 'Amazon EU', currency: 'EUR', symbol: '€', decimals: 2,
    deliveryPerMb: 0.12, minDelivery: 0.01, min70: 2.69, max70: 12.99,
    min35Under3Mb: 0.89, min35_3to10Mb: 1.79, min35Over10Mb: 2.69, max35: 215,
    requiresKdpSelectFor70: false, defaultVatPct: 7,
  },
  {
    id: 'ca', name: 'Canada (CAD)', domain: 'Amazon.ca', currency: 'CAD', symbol: 'C$', decimals: 2,
    deliveryPerMb: 0.15, minDelivery: 0.01, min70: 2.99, max70: 12.99,
    min35Under3Mb: 0.99, min35_3to10Mb: 1.99, min35Over10Mb: 2.99, max35: 200,
    requiresKdpSelectFor70: false, defaultVatPct: 0,
  },
  {
    id: 'au', name: 'Australia (AUD)', domain: 'Amazon.com.au', currency: 'AUD', symbol: 'A$', decimals: 2,
    deliveryPerMb: 0.15, minDelivery: 0.01, min70: 3.99, max70: 15.99,
    min35Under3Mb: 0.99, min35_3to10Mb: 1.99, min35Over10Mb: 3.99, max35: 220,
    requiresKdpSelectFor70: false, defaultVatPct: 0,
  },
  {
    id: 'jp', name: 'Japan (JPY · KDP Select for 70%)', domain: 'Amazon.co.jp', currency: 'JPY', symbol: '¥', decimals: 0,
    deliveryPerMb: 1, minDelivery: 1, min70: 250, max70: 1650,
    min35Under3Mb: 99, min35_3to10Mb: 99, min35Over10Mb: 99, max35: 20000,
    requiresKdpSelectFor70: true, waivesDeliveryAt10Mb: true, defaultVatPct: 10,
  },
  {
    id: 'in', name: 'India (INR · KDP Select for 70%)', domain: 'Amazon.in', currency: 'INR', symbol: '₹', decimals: 2,
    deliveryPerMb: 7, minDelivery: 1, min70: 99, max70: 599,
    min35Under3Mb: 49, min35_3to10Mb: 69, min35Over10Mb: 99, max35: 10999,
    requiresKdpSelectFor70: true, defaultVatPct: 0,
  },
  {
    id: 'br', name: 'Brazil (BRL · KDP Select for 70%)', domain: 'Amazon.com.br', currency: 'BRL', symbol: 'R$', decimals: 2,
    deliveryPerMb: 0.30, minDelivery: 0.01, min70: 5.99, max70: 31.99,
    min35Under3Mb: 1.99, min35_3to10Mb: 3.99, min35Over10Mb: 5.99, max35: 400,
    requiresKdpSelectFor70: true, defaultVatPct: 0,
  },
  {
    id: 'mx', name: 'Mexico (MXN · KDP Select for 70%)', domain: 'Amazon.com.mx', currency: 'MXN', symbol: 'MXN $', decimals: 2,
    deliveryPerMb: 1, minDelivery: 1, min70: 34.99, max70: 199.99,
    min35Under3Mb: 11.99, min35_3to10Mb: 23.99, min35Over10Mb: 34.99, max35: 2500,
    requiresKdpSelectFor70: true, defaultVatPct: 0,
  },
] as const

function parseNonNegDecimal(raw: string): { frac: Fraction; norm: string; numVal: number } | null {
  const s = raw.trim()
  if (!s || s.length > MAX_DECIMAL_INPUT_LEN || !/^\d+(\.\d+)?$/.test(s)) return null
  const [rawInt, rawFrac = ''] = s.split('.')
  const intPart = rawInt.replace(/^0+(?=\d)/, '')
  const fracPart = rawFrac.replace(/0+$/, '')
  const norm = fracPart ? `${intPart}.${fracPart}` : intPart
  const num = BigInt(intPart + fracPart)
  const den = 10n ** BigInt(fracPart.length)
  const numVal = Number(norm)
  if (!Number.isFinite(numVal) || numVal < 0) return null
  return { frac: { num, den }, norm, numVal }
}

function decFrac(v: number): Fraction {
  return parseNonNegDecimal(v.toString())!.frac
}

function cmpFrac(a: Fraction, b: Fraction): number {
  const lhs = a.num * b.den
  const rhs = b.num * a.den
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0
}

function roundCurrency(val: number, decimals: 0 | 2): number {
  if (decimals === 0) return Math.round(val + 1e-9)
  return Math.round((val + 1e-9) * 100) / 100
}

export function formatMoney(val: number, market: EbookMarketSpec): string {
  const r = roundCurrency(val, market.decimals)
  return `${market.symbol}${market.decimals === 0 ? r.toLocaleString('en-US') : r.toFixed(2)}`
}

export interface EbookRoyaltyResult {
  market: EbookMarketSpec
  listPriceExact: string
  listPrice: number
  fileMbExact: string
  fileMb: number
  billedMb: number
  vatPctExact: string
  vatPct: number
  kdpSelect: boolean
  vatAmount: number
  netListPrice: number
  deliveryCost: number
  deliveryWaivedJp: boolean
  eligible70: boolean
  reason70: string
  eligible35: boolean
  reason35: string
  min35Required: number
  royalty70: number | null
  royalty35: number | null
  recommendedOption: '70%' | '35%' | 'tie' | 'none'
  recommendedTitle: string
  recommendedDetail: string
  payoutDiff: number
  breakEvenMb: number | null
  breakEvenNote: string
}

export function calculateEbookRoyalty(opts: {
  marketId: EbookMarketId
  listPriceRaw: string
  fileMbRaw: string
  exactFileBytes?: bigint | null
  vatPctRaw: string
  kdpSelect: boolean
}): { result: EbookRoyaltyResult | null; error: string } {
  const market = EBOOK_MARKETS.find((m) => m.id === opts.marketId) ?? EBOOK_MARKETS[0]
  const parsedPrice = parseStrictDecimalFraction(opts.listPriceRaw)
  if (!parsedPrice) {
    return { result: null, error: 'Enter a positive decimal list price (up to 40 characters, e.g., 4.99; scientific notation is not accepted).' }
  }

  let mbFrac: Fraction
  let fileMb: number
  let fileMbExact: string
  if (opts.exactFileBytes !== undefined && opts.exactFileBytes !== null) {
    if (opts.exactFileBytes <= 0n) {
      return { result: null, error: 'Selected file is 0 bytes. Choose a non-empty .epub, .kpf, or .pdf file or type a file size in MB.' }
    }
    mbFrac = { num: opts.exactFileBytes, den: 1_048_576n }
    if (cmpFrac(mbFrac, { num: 650n, den: 1n }) > 0) {
      return { result: null, error: 'Amazon KDP maximum eBook file size is 650 MB.' }
    }
    fileMb = Number(opts.exactFileBytes) / 1_048_576
    fileMbExact = `${fileMb.toFixed(3)} MB (${opts.exactFileBytes.toLocaleString('en-US')} bytes)`
  } else {
    const parsedMb = parseStrictDecimalFraction(opts.fileMbRaw)
    if (!parsedMb) {
      return { result: null, error: 'Enter a positive decimal eBook file size in MB (up to 40 characters, e.g., 2.5 or 15; max KDP upload is 650 MB).' }
    }
    if (cmpFrac(parsedMb.frac, { num: 650n, den: 1n }) > 0) {
      return { result: null, error: 'Amazon KDP maximum eBook file size is 650 MB.' }
    }
    mbFrac = parsedMb.frac
    fileMb = parsedMb.numVal
    fileMbExact = parsedMb.norm
  }
  const parsedVat = parseNonNegDecimal(opts.vatPctRaw === '' ? '0' : opts.vatPctRaw)
  if (!parsedVat || cmpFrac(parsedVat.frac, { num: 50n, den: 1n }) > 0) {
    return { result: null, error: 'Enter a valid VAT / tax rate between 0 and 50 (e.g., 0 for US, 7 for Germany eBooks).' }
  }

  const priceFrac = parsedPrice.frac
  const listPrice = parsedPrice.numVal
  const vatPct = parsedVat.numVal

  // Official KDP VAT deduction: (vatRate / (1 + vatRate)) * listPrice, rounded to currency precision
  const vatAmount = vatPct > 0 ? roundCurrency((vatPct / (100 + vatPct)) * listPrice, market.decimals) : 0
  const netListPrice = Math.max(0, roundCurrency(listPrice - vatAmount, market.decimals))

  // Official KDP Delivery Cost: file size rounded up to nearest KB (1/1024 MB), min currency floor; JP waives >= 10 MB
  const isAtLeast10Mb = cmpFrac(mbFrac, { num: 10n, den: 1n }) >= 0
  const isAtLeast3Mb = cmpFrac(mbFrac, { num: 3n, den: 1n }) >= 0
  const kbCeil = (mbFrac.num * 1024n + mbFrac.den - 1n) / mbFrac.den
  const billedMb = Number(kbCeil) / 1024
  const deliveryWaivedJp = Boolean(market.waivesDeliveryAt10Mb && isAtLeast10Mb)
  const rawDelivery = deliveryWaivedJp ? 0 : Math.max(market.minDelivery, billedMb * market.deliveryPerMb)
  const deliveryCost = deliveryWaivedJp ? 0 : roundCurrency(rawDelivery, market.decimals)

  // Exact BigInt eligibility for 35% option (depends on file size tier)
  const min35Required = isAtLeast10Mb
    ? market.min35Over10Mb
    : isAtLeast3Mb
      ? market.min35_3to10Mb
      : market.min35Under3Mb
  const min35Ok = cmpFrac(priceFrac, decFrac(min35Required)) >= 0
  const max35Ok = cmpFrac(priceFrac, decFrac(market.max35)) <= 0
  const eligible35 = min35Ok && max35Ok
  const reason35 = !min35Ok
    ? `Below ${formatMoney(min35Required, market)} minimum for ${isAtLeast10Mb ? '≥ 10 MB' : isAtLeast3Mb ? '3–10 MB' : '< 3 MB'} files on ${market.domain}.`
    : !max35Ok
      ? `Exceeds ${formatMoney(market.max35, market)} maximum list price on ${market.domain}.`
      : 'Eligible for 35% royalty (no delivery cost deducted).'

  // Exact BigInt eligibility for 70% option (July 7, 2026 expanded price band + KDP Select for BR/JP/MX/IN)
  const min70Ok = cmpFrac(priceFrac, decFrac(market.min70)) >= 0
  const max70Ok = cmpFrac(priceFrac, decFrac(market.max70)) <= 0
  const selectOk = !market.requiresKdpSelectFor70 || opts.kdpSelect
  const eligible70 = min70Ok && max70Ok && selectOk
  let reason70 = `Eligible for 70% royalty (${formatMoney(market.min70, market)}–${formatMoney(market.max70, market)} band, effective July 7, 2026).`
  if (!selectOk) {
    reason70 = `${market.domain} requires KDP Select enrollment to earn 70% royalty; non-Select titles earn 35%.`
  } else if (!min70Ok) {
    reason70 = `Below ${formatMoney(market.min70, market)} minimum for 70% royalty on ${market.domain}.`
  } else if (!max70Ok) {
    reason70 = `Above ${formatMoney(market.max70, market)} maximum for 70% royalty on ${market.domain} (expanded July 7, 2026).`
  }

  // Official formulas (G200634500):
  // 35% = 0.35 * (List Price - VAT)
  // 70% = 0.70 * (List Price - VAT - Delivery Costs)
  const royalty35 = eligible35 ? Math.max(0, roundCurrency(0.35 * netListPrice, market.decimals)) : null
  const royalty70 = eligible70 ? Math.max(0, roundCurrency(0.70 * (netListPrice - deliveryCost), market.decimals)) : null

  // Break-even file size where 70% == 35%: 0.70 * (net - rate * MB) = 0.35 * net => MB = net / (2 * rate)
  let breakEvenMb: number | null = null
  let breakEvenNote = ''
  if (market.waivesDeliveryAt10Mb) {
    breakEvenMb = null
    breakEvenNote = 'Japan (Amazon.co.jp) waives delivery fees at ≥ 10 MB and charges ¥1/MB below 10 MB — so 70% always beats 35% whenever enrolled in KDP Select and priced ¥250–¥1,650.'
  } else {
    breakEvenMb = netListPrice / (2 * market.deliveryPerMb)
    breakEvenNote = `At ${formatMoney(listPrice, market)} (${vatPct > 0 ? `${parsedVat.norm}% VAT → ${formatMoney(netListPrice, market)} net` : '0% VAT'}), files larger than ${breakEvenMb.toFixed(2)} MB earn more under the 35% option.`
  }

  let recommendedOption: '70%' | '35%' | 'tie' | 'none' = 'none'
  let recommendedTitle = 'List price outside KDP bounds'
  let recommendedDetail = reason35
  let payoutDiff = 0

  if (royalty70 !== null && royalty35 !== null) {
    if (royalty70 > royalty35) {
      recommendedOption = '70%'
      payoutDiff = roundCurrency(royalty70 - royalty35, market.decimals)
      recommendedTitle = `70% Royalty wins (+${formatMoney(payoutDiff, market)} / sale)`
      recommendedDetail = deliveryWaivedJp
        ? `Japan waives delivery fees at ≥ 10 MB — 70% earns ${formatMoney(royalty70, market)} vs ${formatMoney(royalty35, market)} at 35%.`
        : `70% earns ${formatMoney(royalty70, market)} after ${formatMoney(deliveryCost, market)} delivery fee, beating 35% (${formatMoney(royalty35, market)}).`
    } else if (royalty35 > royalty70) {
      recommendedOption = '35%'
      payoutDiff = roundCurrency(royalty35 - royalty70, market.decimals)
      recommendedTitle = `35% Royalty wins (+${formatMoney(payoutDiff, market)} / sale)`
      recommendedDetail = `Large ${fileMbExact}${fileMbExact.includes('MB') ? '' : ' MB'} file creates a ${formatMoney(deliveryCost, market)} delivery fee under 70% (${formatMoney(royalty70, market)} net) — choosing 35% earns ${formatMoney(royalty35, market)} with zero delivery cost!`
    } else {
      recommendedOption = 'tie'
      payoutDiff = 0
      recommendedTitle = `Tie — Both 70% & 35% pay ${formatMoney(royalty70, market)} / sale`
      recommendedDetail = `At ${fileMbExact}${fileMbExact.includes('MB') ? '' : ' MB'}, 70% after the ${formatMoney(deliveryCost, market)} delivery fee equals 35% (${formatMoney(0, market)} fee). Compressing images below ${breakEvenMb !== null ? `${breakEvenMb.toFixed(2)} MB` : 'this size'} favors 70%; larger files favor 35%.`
    }
  } else if (royalty70 !== null) {
    recommendedOption = '70%'
    payoutDiff = royalty70
    recommendedTitle = `70% Royalty (${formatMoney(royalty70, market)} / sale)`
    recommendedDetail = reason70
  } else if (royalty35 !== null) {
    recommendedOption = '35%'
    payoutDiff = royalty35
    recommendedTitle = `35% Royalty only (${formatMoney(royalty35, market)} / sale)`
    recommendedDetail = `${reason70} 35% earns ${formatMoney(royalty35, market)} per sale with zero delivery cost.`
  }

  return {
    error: '',
    result: {
      market,
      listPriceExact: parsedPrice.norm,
      listPrice,
      fileMbExact,
      fileMb,
      billedMb,
      vatPctExact: parsedVat.norm,
      vatPct,
      kdpSelect: opts.kdpSelect,
      vatAmount,
      netListPrice,
      deliveryCost,
      deliveryWaivedJp,
      eligible70,
      reason70,
      eligible35,
      reason35,
      min35Required,
      royalty70,
      royalty35,
      recommendedOption,
      recommendedTitle,
      recommendedDetail,
      payoutDiff,
      breakEvenMb,
      breakEvenNote,
    },
  }
}
