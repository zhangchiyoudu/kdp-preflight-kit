import {
  calculateKdpAds,
  formatCpc,
  formatPct,
  formatUsd,
  type AdsBookMode,
  type AdsCalcResult,
  type AdsTrimTier,
} from '../adsAcosCalc'
import type { CalcInk } from '../kdpRates'

const modeSelect = document.getElementById('ad-mode') as HTMLSelectElement
const priceInput = document.getElementById('ad-price') as HTMLInputElement
const mbInput = document.getElementById('ad-mb') as HTMLInputElement
const pagesInput = document.getElementById('ad-pages') as HTMLInputElement
const inkSelect = document.getElementById('ad-ink') as HTMLSelectElement
const trimSelect = document.getElementById('ad-trim') as HTMLSelectElement
const manualRoyInput = document.getElementById('ad-manual-royalty') as HTMLInputElement

const fieldMb = document.getElementById('ad-field-mb') as HTMLElement
const fieldPages = document.getElementById('ad-field-pages') as HTMLElement
const fieldInk = document.getElementById('ad-field-ink') as HTMLElement
const fieldTrim = document.getElementById('ad-field-trim') as HTMLElement
const fieldManualRoy = document.getElementById('ad-field-manual-royalty') as HTMLElement

const cpcInput = document.getElementById('ad-cpc') as HTMLInputElement
const cvrInput = document.getElementById('ad-cvr') as HTMLInputElement
const bonusInput = document.getElementById('ad-bonus') as HTMLInputElement

const errBox = document.getElementById('ad-error') as HTMLElement
const warnBox = document.getElementById('ad-warns') as HTMLElement
const outBeAcos = document.getElementById('ad-out-be-acos') as HTMLElement
const outBeAcosSub = document.getElementById('ad-out-be-acos-sub') as HTMLElement
const outMaxCpc = document.getElementById('ad-out-max-cpc') as HTMLElement
const outMaxCpcSub = document.getElementById('ad-out-max-cpc-sub') as HTMLElement
const outActualAcos = document.getElementById('ad-out-actual-acos') as HTMLElement
const outActualAcosSub = document.getElementById('ad-out-actual-acos-sub') as HTMLElement
const outNetCard = document.getElementById('ad-card-net') as HTMLElement
const outNet = document.getElementById('ad-out-net') as HTMLElement
const outNetSub = document.getElementById('ad-out-net-sub') as HTMLElement

const svgHost = document.getElementById('ad-svg-host') as HTMLElement
const svgCap = document.getElementById('ad-svg-cap') as HTMLElement
const copyBtn = document.getElementById('ad-copy') as HTMLButtonElement

const DEFAULT_COPY_LABEL = 'Copy ACOS & Profit Summary'
let lastSummary = ''
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

function syncModeFields() {
  const mode = modeSelect.value as AdsBookMode
  fieldMb.hidden = mode !== 'ebook'
  fieldPages.hidden = mode !== 'paperback' && mode !== 'hardcover'
  fieldInk.hidden = mode !== 'paperback' && mode !== 'hardcover'
  fieldTrim.hidden = mode !== 'paperback' && mode !== 'hardcover'
  fieldManualRoy.hidden = mode !== 'manual'

  for (const opt of Array.from(inkSelect.options)) {
    const unsupported = mode === 'hardcover' && (opt.value === 'groundwood' || opt.value === 'standardColor')
    opt.disabled = unsupported
  }
  if (mode === 'hardcover' && (inkSelect.value === 'groundwood' || inkSelect.value === 'standardColor')) {
    inkSelect.value = 'black'
  }
}

function renderSvgChart(res: AdsCalcResult) {
  const ns = 'http://www.w3.org/2000/svg'
  const w = 660
  const rowH = 38
  const topPad = 46
  const botPad = 24
  const h = topPad + res.scenarios.length * rowH + botPad
  const padL = 88
  const padR = 172
  const chartW = w - padL - padR
  const zeroX = padL + chartW / 2

  const maxAbs = Math.max(
    1,
    ...res.scenarios.map((s) => Math.abs(s.netProfitTotal))
  )

  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
  svg.setAttribute('width', '100%')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Net profit or loss per Amazon Ads sale across conversion rates')

  const bg = document.createElementNS(ns, 'rect')
  bg.setAttribute('x', '0')
  bg.setAttribute('y', '0')
  bg.setAttribute('width', String(w))
  bg.setAttribute('height', String(h))
  bg.setAttribute('rx', '12')
  bg.setAttribute('fill', '#faf8f1')
  bg.setAttribute('stroke', '#d6cebd')
  svg.appendChild(bg)

  const title = document.createElementNS(ns, 'text')
  title.setAttribute('x', '16')
  title.setAttribute('y', '26')
  title.setAttribute('fill', '#193c32')
  title.setAttribute('font-size', '12.5')
  title.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
  title.setAttribute('font-weight', '700')
  const displayCpc = res.cpcExact.length > 10 ? `≈${formatCpc(res.cpc)}` : res.cpcExact
  title.textContent = `Net Profit / Loss per Ad Sale at ${displayCpc} CPC (by Conversion Rate)`
  svg.appendChild(title)

  const zeroLine = document.createElementNS(ns, 'line')
  zeroLine.setAttribute('x1', String(zeroX))
  zeroLine.setAttribute('x2', String(zeroX))
  zeroLine.setAttribute('y1', String(topPad - 6))
  zeroLine.setAttribute('y2', String(h - botPad + 2))
  zeroLine.setAttribute('stroke', '#8c8370')
  zeroLine.setAttribute('stroke-width', '1.5')
  zeroLine.setAttribute('stroke-dasharray', '4 3')
  svg.appendChild(zeroLine)

  const zeroLbl = document.createElementNS(ns, 'text')
  zeroLbl.setAttribute('x', String(zeroX))
  zeroLbl.setAttribute('y', String(h - 7))
  zeroLbl.setAttribute('text-anchor', 'middle')
  zeroLbl.setAttribute('fill', '#60736a')
  zeroLbl.setAttribute('font-size', '11')
  zeroLbl.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
  zeroLbl.textContent = '$0.00 break-even'
  svg.appendChild(zeroLbl)

  res.scenarios.forEach((sc, idx) => {
    const y = topPad + idx * rowH
    const profit = sc.netProfitTotal
    const roundedCents = Math.round(profit * 100)
    const isPos = roundedCents > 0
    const isNeg = roundedCents < 0
    const halfMax = chartW / 2 - 4
    const barW = roundedCents === 0 ? 3 : Math.max(4, Math.round((Math.abs(profit) / maxAbs) * halfMax))

    const lbl = document.createElementNS(ns, 'text')
    lbl.setAttribute('x', String(padL - 10))
    lbl.setAttribute('y', String(y + 20))
    lbl.setAttribute('text-anchor', 'end')
    lbl.setAttribute('fill', sc.isCurrent ? '#193c32' : '#495d54')
    lbl.setAttribute('font-size', '12.5')
    lbl.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
    lbl.setAttribute('font-weight', sc.isCurrent ? '800' : '600')
    const rawLbl = `${sc.cvrLabel} CVR`
    lbl.textContent = rawLbl.length > 10 ? `${rawLbl.slice(0, 9)}…` : rawLbl
    svg.appendChild(lbl)

    const track = document.createElementNS(ns, 'rect')
    track.setAttribute('x', String(padL))
    track.setAttribute('y', String(y + 6))
    track.setAttribute('width', String(chartW))
    track.setAttribute('height', '20')
    track.setAttribute('rx', '6')
    track.setAttribute('fill', '#ede8db')
    svg.appendChild(track)

    const bar = document.createElementNS(ns, 'rect')
    bar.setAttribute('x', String(isNeg ? zeroX - barW : zeroX))
    bar.setAttribute('y', String(y + 6))
    bar.setAttribute('width', String(barW))
    bar.setAttribute('height', '20')
    bar.setAttribute('rx', '5')
    bar.setAttribute(
      'fill',
      isPos
        ? sc.isCurrent
          ? '#193c32'
          : '#5a8a73'
        : isNeg
          ? sc.isCurrent
            ? '#aa4b31'
            : '#cf7d65'
          : '#7d8a84'
    )
    svg.appendChild(bar)

    const valTxt = document.createElementNS(ns, 'text')
    valTxt.setAttribute('x', String(padL + chartW + 10))
    valTxt.setAttribute('y', String(y + 20))
    valTxt.setAttribute('fill', isNeg ? '#9a3620' : '#193c32')
    valTxt.setAttribute('font-size', '11.5')
    valTxt.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
    valTxt.setAttribute('font-weight', sc.isCurrent ? '800' : '600')
    const compactVal = `${formatUsd(profit, true)}${sc.isCurrent ? ' ★' : ''}`
    const fullVal = `${formatUsd(profit, true)} (${formatPct(sc.actualAcosPct)})${sc.isCurrent ? ' ★' : ''}`
    valTxt.setAttribute('data-compact', compactVal)
    valTxt.textContent = fullVal.length > 20 ? compactVal : fullVal
    svg.appendChild(valTxt)
  })

  svgHost.replaceChildren(svg)
  // Live getBBox guard so right-side labels (and ★) never clip on any OS font metric
  for (const t of Array.from(svg.querySelectorAll<SVGTextElement>('text[data-compact]'))) {
    try {
      const box = t.getBBox()
      if (box.x + box.width > w - 8) {
        t.textContent = t.getAttribute('data-compact') || t.textContent
        const box2 = t.getBBox()
        if (box2.x + box2.width > w - 8) {
          t.setAttribute('font-size', '10')
        }
      }
    } catch {
      // Ignore if SVG is not laid out
    }
  }
  svgCap.textContent = `Active row (★): ${res.cvrPct}% CVR (${res.clicksPerSale.toFixed(1)} clicks/sale) at ${res.cpcExact} CPC → CPA ${formatUsd(res.cpa)}, Actual ACOS ${formatPct(res.actualAcosPct)}, Net ${formatUsd(res.netProfitTotal, true)}/sale.`
}

function render() {
  syncModeFields()
  const out = calculateKdpAds({
    mode: modeSelect.value as AdsBookMode,
    listPriceRaw: priceInput.value,
    fileMbRaw: mbInput.value,
    pagesRaw: pagesInput.value,
    ink: inkSelect.value as CalcInk,
    trimTier: trimSelect.value as AdsTrimTier,
    manualRoyaltyRaw: manualRoyInput.value,
    cpcRaw: cpcInput.value,
    cvrPctRaw: cvrInput.value,
    readThroughRaw: bonusInput.value,
  })

  if (!out.ok) {
    errBox.hidden = false
    errBox.textContent = out.errors.join(' ')
    warnBox.hidden = true
    warnBox.replaceChildren()
    outBeAcos.textContent = '—'
    outBeAcosSub.textContent = 'Fix input error above to calculate.'
    outMaxCpc.textContent = '—'
    outMaxCpcSub.textContent = ''
    outActualAcos.textContent = '—'
    outActualAcosSub.textContent = ''
    outNetCard.className = 'ad-card'
    outNet.textContent = '—'
    outNetSub.textContent = ''
    svgHost.replaceChildren()
    svgCap.textContent = ''
    lastSummary = ''
    copyBtn.disabled = true
    return
  }

  errBox.hidden = true
  copyBtn.disabled = false
  const r = out.result

  outBeAcos.textContent = formatPct(r.readThroughBonus > 0 ? r.breakEvenAcosWithBonusPct : r.breakEvenAcosPct)
  outBeAcosSub.textContent =
    r.readThroughBonus > 0
      ? `Total w/ read-through (${formatUsd(r.totalValuePerSale)} ÷ $${r.listPrice.toFixed(2)}) · Book-1-only: ${formatPct(r.breakEvenAcosPct)} · ROAS ${r.breakEvenRoasWithBonus.toFixed(2)}×.`
      : `${formatUsd(r.royaltyPerSale)} royalty ÷ $${r.listPrice.toFixed(2)} list (${r.royaltyTierLabel}) · Break-even ROAS ${r.breakEvenRoas.toFixed(2)}×.`

  const activeMaxCpc = r.readThroughBonus > 0 ? r.maxCpcWithBonus : r.maxCpcBase
  const activeMaxCpcExact = r.readThroughBonus > 0 ? r.maxCpcWithBonusExact : r.maxCpcBaseExact
  const activeMaxCpcCent = formatUsd(activeMaxCpc)
  const approxNote = activeMaxCpcExact !== activeMaxCpcCent ? ` (≈${activeMaxCpcCent} rounded)` : ''

  outMaxCpc.textContent = activeMaxCpcExact
  outMaxCpcSub.textContent =
    r.readThroughBonus > 0
      ? `Exact max CPC at ${r.cvrPct}% CVR w/ read-through${approxNote} (Book-1-only: ${r.maxCpcBaseExact} · ${r.clicksPerSale.toFixed(1)} clicks/sale).`
      : `Exact break-even CPC at ${r.cvrPct}% CVR${approxNote} (~${r.clicksPerSale.toFixed(1)} clicks per sale).`

  outActualAcos.textContent = formatPct(r.actualAcosPct)
  outActualAcosSub.textContent = `Simulated CPA ${formatUsd(r.cpa)} (${r.cpcExact} CPC × ${r.clicksPerSale.toFixed(1)} clicks/sale).`

  outNetCard.className =
    r.verdict === 'profit'
      ? 'ad-card is-profit'
      : r.verdict === 'loss'
        ? 'ad-card is-loss'
        : 'ad-card'
  outNet.textContent = formatUsd(r.netProfitTotal, true)
  outNetSub.textContent =
    r.verdict === 'profit'
      ? `Profitable ad sale (+${formatUsd(r.netProfitTotal)} after ${formatUsd(r.cpa)} ad spend).`
      : r.verdict === 'loss'
        ? `Losing ${formatUsd(Math.abs(r.netProfitTotal))}/sale — lower CPC below ${activeMaxCpcExact} or raise CVR.`
        : `Exact break-even ($0.00 net per ad sale after ${formatUsd(r.cpa)} ad spend).`

  if (r.warnings.length > 0) {
    warnBox.hidden = false
    const ul = document.createElement('ul')
    for (const w of r.warnings) {
      const li = document.createElement('li')
      li.textContent = w
      ul.appendChild(li)
    }
    warnBox.replaceChildren(ul)
  } else {
    warnBox.hidden = true
    warnBox.replaceChildren()
  }

  const costLine =
    r.deliveryOrPrintCost !== null
      ? `KDP ${r.mode === 'ebook' ? 'delivery' : 'printing'} cost: ${formatUsd(r.deliveryOrPrintCost)}`
      : 'Custom manual royalty mode'
  const baseCent = formatUsd(r.maxCpcBase)
  const baseApprox = r.maxCpcBaseExact !== baseCent ? ` (≈${baseCent} rounded)` : ''
  const bonusCent = formatUsd(r.maxCpcWithBonus)
  const bonusApprox = r.maxCpcWithBonusExact !== bonusCent ? ` (≈${bonusCent} rounded)` : ''
  lastSummary = [
    `KDP Amazon Ads ACOS & Profit Estimate — ${r.modeSummary}`,
    `${costLine} | Net royalty/sale: ${formatUsd(r.royaltyPerSale)}${r.readThroughBonus > 0 ? ` (+${formatUsd(r.readThroughBonus)} optional read-through = ${formatUsd(r.totalValuePerSale)})` : ''}`,
    `Break-even ACOS: ${formatPct(r.breakEvenAcosPct)} (ROAS ${r.breakEvenRoas.toFixed(2)}x)${r.readThroughBonus > 0 ? ` | With read-through: ${formatPct(r.breakEvenAcosWithBonusPct)}` : ''}`,
    `Max break-even CPC at ${r.cvrPct}% CVR: ${r.maxCpcBaseExact}${baseApprox}${r.readThroughBonus > 0 ? ` (${r.maxCpcWithBonusExact}${bonusApprox} w/ read-through)` : ''}`,
    `Simulated at ${r.cpcExact} CPC & ${r.cvrPct}% CVR (${r.clicksPerSale.toFixed(1)} clicks/sale): CPA ${formatUsd(r.cpa)} | Actual ACOS ${formatPct(r.actualAcosPct)} | Net ${formatUsd(r.netProfitTotal, true)}/sale`,
  ].join('\n')

  renderSvgChart(r)
}

const PRESETS: Record<
  string,
  {
    mode: AdsBookMode
    price: string
    mb?: string
    pages?: string
    ink?: CalcInk
    trim?: AdsTrimTier
    manualRoy?: string
    cpc: string
    cvr: string
    bonus: string
  }
> = {
  ebook: { mode: 'ebook', price: '4.99', mb: '2', cpc: '0.28', cvr: '10', bonus: '0' },
  boxset: { mode: 'ebook', price: '12.99', mb: '10', cpc: '0.45', cvr: '10', bonus: '0' },
  paperback: { mode: 'paperback', price: '14.99', pages: '300', ink: 'black', trim: 'regular', cpc: '0.35', cvr: '10', bonus: '0' },
  hardcover: { mode: 'hardcover', price: '24.99', pages: '300', ink: 'black', trim: 'regular', cpc: '0.44', cvr: '8', bonus: '0' },
  series: { mode: 'ebook', price: '0.99', mb: '2', cpc: '0.25', cvr: '12', bonus: '3.50' },
}

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-ad-preset]'))) {
  btn.addEventListener('click', () => {
    const p = PRESETS[btn.dataset.adPreset || '']
    if (!p) return
    modeSelect.value = p.mode
    priceInput.value = p.price
    if (p.mb !== undefined) mbInput.value = p.mb
    if (p.pages !== undefined) pagesInput.value = p.pages
    if (p.ink !== undefined) inkSelect.value = p.ink
    if (p.trim !== undefined) trimSelect.value = p.trim
    if (p.manualRoy !== undefined) manualRoyInput.value = p.manualRoy
    cpcInput.value = p.cpc
    cvrInput.value = p.cvr
    bonusInput.value = p.bonus
    render()
  })
}

for (const el of [modeSelect, priceInput, mbInput, pagesInput, inkSelect, trimSelect, manualRoyInput, cpcInput, cvrInput, bonusInput]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

copyBtn.addEventListener('click', async () => {
  if (!lastSummary) return
  if (copyResetTimer !== null) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
  try {
    await navigator.clipboard.writeText(lastSummary)
    copyBtn.textContent = 'Copied Summary!'
    copyResetTimer = setTimeout(() => {
      copyBtn.textContent = DEFAULT_COPY_LABEL
      copyResetTimer = null
    }, 1600)
  } catch {
    copyBtn.textContent = 'Clipboard blocked'
    copyResetTimer = setTimeout(() => {
      copyBtn.textContent = DEFAULT_COPY_LABEL
      copyResetTimer = null
    }, 1600)
  }
})

render()
