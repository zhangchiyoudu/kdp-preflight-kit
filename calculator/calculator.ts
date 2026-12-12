import {
  ED_MARKETS,
  ED_RATE,
  MARKET_META,
  MAX_LIST_PRICE,
  ROYALTY_THRESHOLDS,
  calculatePrintingCost,
  calculateRoyalty,
  derivedMinListPrice,
  formatMoney,
  royaltyRate,
} from '../kdpRates'
import type { CalcBinding, CalcInk, Market } from '../kdpRates'

const bindingEl = document.getElementById('calc-binding') as HTMLSelectElement
const marketEl = document.getElementById('calc-market') as HTMLSelectElement
const inkEl = document.getElementById('calc-ink') as HTMLSelectElement
const trimEl = document.getElementById('calc-trim') as HTMLSelectElement
const pagesEl = document.getElementById('calc-pages') as HTMLInputElement
const priceEl = document.getElementById('calc-price') as HTMLInputElement
const useMinBtn = document.getElementById('calc-use-min') as HTMLButtonElement

const alertEl = document.getElementById('calc-alert') as HTMLDivElement
const costValEl = document.getElementById('out-cost') as HTMLElement
const costDetailEl = document.getElementById('out-cost-detail') as HTMLElement
const royValEl = document.getElementById('out-royalty') as HTMLElement
const royDetailEl = document.getElementById('out-royalty-detail') as HTMLElement
const minValEl = document.getElementById('out-min') as HTMLElement
const minDetailEl = document.getElementById('out-min-detail') as HTMLElement
const edValEl = document.getElementById('out-ed') as HTMLElement
const edDetailEl = document.getElementById('out-ed-detail') as HTMLElement
const wbLinkEl = document.getElementById('calc-wb-link') as HTMLAnchorElement

let lastMinPrice: number | null = null

function syncInkOptions() {
  const binding = bindingEl.value as CalcBinding
  for (const opt of Array.from(inkEl.options)) {
    const unsupported = binding === 'hardcover' && (opt.value === 'groundwood' || opt.value === 'standardColor')
    opt.disabled = unsupported
  }
  if (binding === 'hardcover' && (inkEl.value === 'groundwood' || inkEl.value === 'standardColor')) {
    inkEl.value = 'black'
  }
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertEl.hidden = true
    alertEl.textContent = ''
    return
  }
  alertEl.hidden = false
  alertEl.className = isError ? 'calc-alert is-error' : 'calc-alert'
  alertEl.textContent = msg
}

function updateWorkbenchLink(binding: CalcBinding, ink: CalcInk, pages: number, large: boolean) {
  const base = wbLinkEl.dataset.base || '../'
  const safePages = Number.isFinite(pages) ? Math.max(24, Math.min(828, Math.round(pages))) : 200
  if (binding === 'hardcover') {
    const trim = large ? 'hc-7x10' : 'hc-6x9'
    const paper = ink === 'premiumColor' ? 'premium-color' : 'white'
    wbLinkEl.href = `${base}?binding=hardcover&trim=${trim}&paper=${paper}&pages=${Math.max(76, Math.min(550, safePages))}#workbench`
  } else {
    const trim = large ? 'large' : 'trade'
    const paper = ink === 'premiumColor' ? 'premium-color' : ink === 'standardColor' ? 'standard-color' : 'white'
    wbLinkEl.href = `${base}?trim=${trim}&view=cover&paper=${paper}&pages=${safePages}#workbench`
  }
}

function render() {
  syncInkOptions()
  const binding = bindingEl.value as CalcBinding
  const market = marketEl.value as Market
  const ink = inkEl.value as CalcInk
  const large = trimEl.value === 'large'
  const pages = Number.parseInt(pagesEl.value, 10)
  const listPrice = Number.parseFloat(priceEl.value)
  const meta = MARKET_META[market]
  const threshold = ROYALTY_THRESHOLDS[binding][market]
  const maxList = MAX_LIST_PRICE[binding][market]

  updateWorkbenchLink(binding, ink, pages, large)
  lastMinPrice = null
  useMinBtn.disabled = true

  if (!Number.isInteger(pages) || pages < 1) {
    setAlert('Enter a whole page count (e.g., 24–828 for paperback, 75–550 for hardcover).', true)
    costValEl.textContent = '—'
    costDetailEl.textContent = 'Waiting for valid page count'
    royValEl.textContent = '—'
    royDetailEl.textContent = '—'
    minValEl.textContent = '—'
    minDetailEl.textContent = '—'
    edValEl.textContent = '—'
    edDetailEl.textContent = '—'
    return
  }

  const breakdown = calculatePrintingCost(binding, ink, market, pages, large)
  if (!breakdown) {
    let reason = 'This combination is outside published KDP cost tables.'
    if (binding === 'hardcover' && (market === 'CA' || market === 'AU' || market === 'JP')) {
      reason = market === 'JP'
        ? 'Hardcover publishing is not supported on Amazon.co.jp per KDP Help.'
        : `KDP’s Hardcover Printing Cost page (GHT976ZKSKUXBB6H) does not list ${meta.label}. Check KDP Bookshelf for live availability.`
    } else if (binding === 'paperback' && ink === 'standardColor' && market === 'AU') {
      reason = 'KDP’s Paperback Printing Cost page (G201834340) does not publish a Standard Color row for Amazon.com.au.'
    } else if (binding === 'hardcover' && ink === 'black' && pages === 109) {
      reason = 'KDP’s Hardcover B&W table jumps from 75–108 pages to 110–550 pages (109 is unlisted). Because printed books use even sheet counts, enter 108 or 110 pages.'
    } else if (binding === 'paperback' && ink === 'groundwood' && pages === 113) {
      reason = 'KDP’s Groundwood table covers 24–112 and 114–828 pages (113 is unlisted). Try an even page count such as 112 or 114.'
    } else if (binding === 'paperback' && ink === 'premiumColor' && pages === 41) {
      reason = 'KDP’s Premium Color paperback table covers 24–40 and 42–828 pages (41 is unlisted). Try an even page count such as 40 or 42.'
    } else if (binding === 'paperback' && ink === 'standardColor' && (pages < 72 || pages > 600)) {
      reason = 'Standard Color paperbacks require 72–600 pages.'
    } else if (binding === 'hardcover' && (pages < 75 || pages > 550)) {
      reason = 'KDP hardcover cost tables cover 75–550 pages (note: KDP’s live Cover Calculator starts at 76 pages).'
    } else if (binding === 'paperback' && (pages < 24 || pages > 828)) {
      reason = 'KDP paperback cost tables cover 24–828 pages (actual max varies by trim & paper — e.g., 590p for 8.5″×8.5″ white/premium).'
    }
    setAlert(reason, true)
    costValEl.textContent = 'Not listed'
    costDetailEl.textContent = 'Unlisted in KDP official cost table (not estimated)'
    royValEl.textContent = '—'
    royDetailEl.textContent = '—'
    minValEl.textContent = '—'
    minDetailEl.textContent = '—'
    edValEl.textContent = '—'
    edDetailEl.textContent = '—'
    return
  }

  costValEl.textContent = formatMoney(market, breakdown.cost)
  costDetailEl.textContent = breakdown.fixedOnly
    ? `Fixed-only band (${breakdown.bandMin}–${breakdown.bandMax}p, ${large ? 'Large' : 'Regular'} trim)`
    : `${meta.symbol}${breakdown.fixed.toFixed(meta.decimals)} fixed + ${pages} × ${breakdown.perPage} ${meta.currency}/p (${large ? 'Large' : 'Regular'} trim)`

  const minPrice = derivedMinListPrice(binding, market, breakdown.cost)
  if (minPrice !== null) {
    const roundedMin = Number(minPrice.toFixed(meta.decimals))
    lastMinPrice = roundedMin
    useMinBtn.disabled = false
    minValEl.textContent = formatMoney(market, roundedMin)
    minDetailEl.textContent = `Derived across 50% (≤${meta.symbol}${threshold[0]}) & 60% (≥${meta.symbol}${threshold[1]}) bands; confirm exact cent rounding in KDP Bookshelf.`
  } else {
    minValEl.textContent = '—'
    minDetailEl.textContent = '—'
  }

  const notes: string[] = []
  if (binding === 'hardcover' && pages === 75) {
    notes.push('Note: KDP’s cost table starts at 75p, while KDP’s live Cover Calculator enforces 76–550p.')
  }
  if (binding === 'paperback' && ink === 'black' && pages === 110 && market !== 'AU') {
    notes.push('Note: KDP’s table notes 24–110p black-ink paperbacks incur the fixed cost only.')
  }

  if (!Number.isFinite(listPrice) || listPrice <= 0) {
    royValEl.textContent = '—'
    royDetailEl.textContent = 'Enter a tax-exclusive list price above'
    edValEl.textContent = '—'
    edDetailEl.textContent = '—'
    setAlert(notes.join(' '), false)
    return
  }

  const rate = royaltyRate(binding, market, listPrice)
  if (rate === null) {
    royValEl.textContent = 'Undefined band'
    royDetailEl.textContent = `Price falls in KDP’s unlisted gap between ${threshold[0]} and ${threshold[1]} ${meta.currency}`
    notes.push(`KDP’s royalty table lists 50% ≤ ${threshold[0]} and 60% ≥ ${threshold[1]} ${meta.currency}; prices strictly between them are undefined in KDP Help.`)
  } else {
    const net = calculateRoyalty(rate, listPrice, breakdown.cost)
    royValEl.textContent = formatMoney(market, net)
    royDetailEl.textContent = `${Math.round(rate * 100)}% rate × ${meta.symbol}${listPrice.toFixed(meta.decimals)} − ${formatMoney(market, breakdown.cost)} (excl. VAT/GST)`
    if (minPrice !== null && listPrice < Number(minPrice.toFixed(meta.decimals))) {
      notes.push(`Entered list price is below the derived minimum (${formatMoney(market, minPrice)}); KDP will not allow negative royalties.`)
    }
    if (maxList !== undefined && listPrice > maxList) {
      notes.push(`Entered list price exceeds KDP’s published maximum of ${formatMoney(market, maxList)}.`)
    }
  }

  if (binding === 'hardcover') {
    edValEl.textContent = 'Not eligible'
    edDetailEl.textContent = 'KDP Hardcovers are not eligible for Expanded Distribution.'
  } else if (!ED_MARKETS.includes(market)) {
    edValEl.textContent = 'US / UK only'
    edDetailEl.textContent = 'Expanded Distribution applies to eligible paperbacks distributed via Amazon.com or Amazon.co.uk.'
  } else {
    const edNet = calculateRoyalty(ED_RATE, listPrice, breakdown.cost)
    edValEl.textContent = formatMoney(market, edNet)
    edDetailEl.textContent = `40% × ${meta.symbol}${listPrice.toFixed(meta.decimals)} − printing cost (eligible trims/papers only; excl. taxes/withholding)`
  }

  const hasError = (minPrice !== null && listPrice < Number(minPrice.toFixed(meta.decimals))) || (maxList !== undefined && listPrice > maxList) || rate === null
  setAlert(notes.join(' '), hasError)
}

for (const el of [bindingEl, marketEl, inkEl, trimEl, pagesEl, priceEl]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

useMinBtn.addEventListener('click', () => {
  if (lastMinPrice !== null) {
    const meta = MARKET_META[marketEl.value as Market]
    priceEl.value = lastMinPrice.toFixed(meta.decimals)
    render()
  }
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.preset
    if (p === 'pb-us-300') {
      bindingEl.value = 'paperback'; marketEl.value = 'US'; inkEl.value = 'black'; trimEl.value = 'regular'; pagesEl.value = '300'; priceEl.value = '14.99'
    } else if (p === 'pb-us-pic') {
      bindingEl.value = 'paperback'; marketEl.value = 'US'; inkEl.value = 'premiumColor'; trimEl.value = 'large'; pagesEl.value = '32'; priceEl.value = '12.99'
    } else if (p === 'hc-us-300') {
      bindingEl.value = 'hardcover'; marketEl.value = 'US'; inkEl.value = 'black'; trimEl.value = 'regular'; pagesEl.value = '300'; priceEl.value = '21.99'
    } else if (p === 'pb-uk-55') {
      bindingEl.value = 'paperback'; marketEl.value = 'UK'; inkEl.value = 'black'; trimEl.value = 'regular'; pagesEl.value = '55'; priceEl.value = '8.99'
    } else if (p === 'pb-eu-150') {
      bindingEl.value = 'paperback'; marketEl.value = 'EU'; inkEl.value = 'standardColor'; trimEl.value = 'regular'; pagesEl.value = '150'; priceEl.value = '14.99'
    }
    render()
  })
}

render()
