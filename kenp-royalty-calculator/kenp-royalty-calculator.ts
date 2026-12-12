import {
  calculateKenpRoyalty,
  formatUsdFromCents,
  type KenpEstimateResult,
} from '../kenpCalc'

const monthlyInput = document.getElementById('kn-monthly') as HTMLInputElement
const rateInput = document.getElementById('kn-rate') as HTMLInputElement
const bookKenpInput = document.getElementById('kn-book-kenp') as HTMLInputElement
const priceInput = document.getElementById('kn-price') as HTMLInputElement
const mbInput = document.getElementById('kn-mb') as HTMLInputElement

const errBox = document.getElementById('kn-error') as HTMLElement
const outMonthly = document.getElementById('kn-out-monthly') as HTMLElement
const outMonthlySub = document.getElementById('kn-out-monthly-sub') as HTMLElement
const outFull = document.getElementById('kn-out-full') as HTMLElement
const outFullSub = document.getElementById('kn-out-full-sub') as HTMLElement
const outSale = document.getElementById('kn-out-sale') as HTMLElement
const outSaleSub = document.getElementById('kn-out-sale-sub') as HTMLElement
const outVerdict = document.getElementById('kn-out-verdict') as HTMLElement
const outVerdictSub = document.getElementById('kn-out-verdict-sub') as HTMLElement

const warnBox = document.getElementById('kn-warns') as HTMLElement
const svgHost = document.getElementById('kn-svg-host') as HTMLElement
const svgCap = document.getElementById('kn-svg-cap') as HTMLElement
const copyBtn = document.getElementById('kn-copy') as HTMLButtonElement

let lastSummary = ''

function renderSvg(res: KenpEstimateResult) {
  const items = res.scenarios
  const maxCents = Math.max(...items.map((s) => s.monthlyCents), 1)
  const leftLabels = items.map((s) => (s.rateLabel.length > 10 ? `${s.rateLabel.slice(0, 9)}…` : s.rateLabel))
  const rightLabels = items.map((s) => `${formatUsdFromCents(s.monthlyCents)}${s.isCurrent ? ' ★' : ''}`)
  const maxLeftChars = Math.max(...leftLabels.map((s) => s.length), 7)
  const maxRightChars = Math.max(...rightLabels.map((s) => s.length), 9)

  const padL = Math.max(82, Math.ceil(maxLeftChars * 8.4) + 20)
  const padR = Math.max(114, Math.ceil(maxRightChars * 8.4) + 22)
  const padT = 28
  const rowH = 34
  const padB = 18
  const W = Math.max(640, padL + padR + 260)
  const H = padT + items.length * rowH + padB
  const chartW = W - padL - padR

  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Monthly KENP royalty sensitivity across assumed per-page rates')
  svg.style.width = '100%'
  svg.style.height = 'auto'
  svg.style.display = 'block'

  const bg = document.createElementNS(ns, 'rect')
  bg.setAttribute('x', '0')
  bg.setAttribute('y', '0')
  bg.setAttribute('width', String(W))
  bg.setAttribute('height', String(H))
  bg.setAttribute('rx', '10')
  bg.setAttribute('fill', '#faf8f1')
  svg.appendChild(bg)

  const title = document.createElementNS(ns, 'text')
  title.setAttribute('x', '16')
  title.setAttribute('y', '18')
  title.setAttribute('fill', '#495d54')
  title.setAttribute('font-size', '11')
  title.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
  title.setAttribute('font-weight', '700')
  title.textContent = `RATE SENSITIVITY (${res.monthlyKenp.toLocaleString('en-US')} KENP / MONTH · ILLUSTRATIVE SCENARIOS)`
  svg.appendChild(title)

  items.forEach((s, i) => {
    const y = padT + i * rowH
    const barW = res.monthlyKenp === 0 ? 4 : Math.max(6, Math.round((s.monthlyCents / maxCents) * chartW))

    const lbl = document.createElementNS(ns, 'text')
    lbl.setAttribute('x', String(padL - 10))
    lbl.setAttribute('y', String(y + 20))
    lbl.setAttribute('text-anchor', 'end')
    lbl.setAttribute('fill', s.isCurrent ? '#193c32' : '#495d54')
    lbl.setAttribute('font-size', '12')
    lbl.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
    lbl.setAttribute('font-weight', s.isCurrent ? '800' : '600')
    lbl.textContent = leftLabels[i]
    svg.appendChild(lbl)

    const track = document.createElementNS(ns, 'rect')
    track.setAttribute('x', String(padL))
    track.setAttribute('y', String(y + 6))
    track.setAttribute('width', String(chartW))
    track.setAttribute('height', '20')
    track.setAttribute('rx', '6')
    track.setAttribute('fill', '#ede8db')
    svg.appendChild(track)

    const rect = document.createElementNS(ns, 'rect')
    rect.setAttribute('x', String(padL))
    rect.setAttribute('y', String(y + 6))
    rect.setAttribute('width', String(barW))
    rect.setAttribute('height', '20')
    rect.setAttribute('rx', '6')
    rect.setAttribute('fill', s.isCurrent ? '#193c32' : '#7a978b')
    svg.appendChild(rect)

    const val = document.createElementNS(ns, 'text')
    val.setAttribute('x', String(padL + chartW + 10))
    val.setAttribute('y', String(y + 20))
    val.setAttribute('fill', s.isCurrent ? '#193c32' : '#364b42')
    val.setAttribute('font-size', '12')
    val.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
    val.setAttribute('font-weight', s.isCurrent ? '800' : '700')
    val.textContent = rightLabels[i]
    svg.appendChild(val)
  })

  svgHost.replaceChildren(svg)
  svgCap.textContent = `Dark green ★ = your entered rate ($${res.rateNorm}/page). Actual KDP Select Global Fund rates vary monthly by marketplace.`
}

function render() {
  const out = calculateKenpRoyalty({
    monthlyKenpRaw: monthlyInput.value,
    bookKenpRaw: bookKenpInput.value,
    rateRaw: rateInput.value,
    listPriceRaw: priceInput.value,
    fileMbRaw: mbInput.value,
  })

  if (!out.ok) {
    errBox.hidden = false
    errBox.textContent = out.errors.join(' ')
    outMonthly.textContent = '—'
    outMonthlySub.textContent = 'Fix input error above to calculate.'
    outFull.textContent = '—'
    outFullSub.textContent = ''
    outSale.textContent = '—'
    outSaleSub.textContent = ''
    outVerdict.textContent = '—'
    outVerdictSub.textContent = ''
    warnBox.hidden = true
    svgHost.replaceChildren()
    svgCap.textContent = ''
    lastSummary = ''
    copyBtn.disabled = true
    return
  }

  errBox.hidden = true
  copyBtn.disabled = false
  const r = out.result

  outMonthly.textContent = formatUsdFromCents(r.monthlyCents)
  outMonthlySub.textContent = `${r.monthlyKenp.toLocaleString('en-US')} KENP × $${r.rateNorm}/p (~${r.equivalentFullReads.toFixed(1)} full-book reads at ${r.payableBookKenp.toLocaleString('en-US')} payable KENP).`

  outFull.textContent = formatUsdFromCents(r.fullReadCents)
  outFullSub.textContent = r.cappedBy3000
    ? `Capped at 3,000 KENP/customer (${r.bookKenp.toLocaleString('en-US')} entered; ${r.uncappedLossPages.toLocaleString('en-US')} pages unpaid).`
    : `1 full read (${r.payableBookKenp.toLocaleString('en-US')} KENP × $${r.rateNorm}/p, within 3,000-page cap).`

  if (r.directSaleBestCents === null) {
    outSale.textContent = 'N/A (Ineligible)'
    outSaleSub.textContent = r.directSaleIneligibleReason || 'Outside Amazon.com allowed KDP eBook list-price range.'
    outVerdict.textContent = 'N/A'
    outVerdictSub.textContent = 'Direct sale comparison paused: enter a valid Amazon.com eBook list price for this file size (G200634560).'
  } else {
    outSale.textContent = formatUsdFromCents(r.directSaleBestCents)
    outSaleSub.textContent = `Amazon.com $${Number(r.directSalePriceExact).toFixed(2)} (${r.directSaleBestOption === 'Tie' ? '35% & 70% tie' : `${r.directSaleBestOption} best option`}, ${mbInput.value.trim()} MB).`

    if (r.borrowVsSaleVerdict === 'borrow' && r.borrowVsSaleDeltaCents !== null) {
      outVerdict.textContent = `Full read +${formatUsdFromCents(r.borrowVsSaleDeltaCents)}`
      outVerdictSub.textContent = `1 complete Kindle+ borrow (${formatUsdFromCents(r.fullReadCents)}) pays more than 1 direct sale (${formatUsdFromCents(r.directSaleBestCents)}).`
    } else if (r.borrowVsSaleVerdict === 'sale' && r.borrowVsSaleDeltaCents !== null) {
      const ratio = r.borrowsPerDirectSale !== null ? ` (~${r.borrowsPerDirectSale.toFixed(2)} full borrows = 1 sale)` : ''
      outVerdict.textContent = `Direct sale +${formatUsdFromCents(r.borrowVsSaleDeltaCents)}`
      outVerdictSub.textContent = `1 direct sale (${formatUsdFromCents(r.directSaleBestCents)}) beats 1 full borrow (${formatUsdFromCents(r.fullReadCents)})${ratio}.`
    } else {
      outVerdict.textContent = 'Exact tie'
      outVerdictSub.textContent = `1 complete Kindle+ read and 1 direct sale both pay ${formatUsdFromCents(r.fullReadCents)}.`
    }
  }

  warnBox.hidden = false
  warnBox.className = r.cappedBy3000 || r.directSaleBestCents === null ? 'kn-alert is-error' : 'kn-alert'
  const ul = document.createElement('ul')
  for (const w of r.warnings) {
    const li = document.createElement('li')
    li.textContent = w
    ul.appendChild(li)
  }
  warnBox.replaceChildren(ul)

  const directLine =
    r.directSaleBestCents === null
      ? `Direct US eBook Sale ($${Number(r.directSalePriceExact).toFixed(2)}, ${mbInput.value.trim()} MB): Ineligible (${r.directSaleIneligibleReason})`
      : `Direct US eBook Sale ($${Number(r.directSalePriceExact).toFixed(2)}, ${mbInput.value.trim()} MB): ${formatUsdFromCents(r.directSaleBestCents)} (${r.directSaleBestOption})`

  lastSummary = [
    `KDP Select / Kindle+ KENP Estimate (Illustrative Rate: $${r.rateNorm}/page)`,
    `Monthly KENP Read: ${r.monthlyKenp.toLocaleString('en-US')} -> Est. ${formatUsdFromCents(r.monthlyCents)} (~${r.equivalentFullReads.toFixed(1)} full reads)`,
    `Book KENP Length: ${r.bookKenp.toLocaleString('en-US')} (Payable: ${r.payableBookKenp.toLocaleString('en-US')} max 3,000 cap) -> Full Read: ${formatUsdFromCents(r.fullReadCents)}`,
    directLine,
    'Note: KDP Select Global Fund rates fluctuate monthly and are announced near the 15th of the following month.',
  ].join('\n')

  renderSvg(r)
}

for (const el of [monthlyInput, rateInput, bookKenpInput, priceInput, mbInput]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

const PRESETS: Record<string, { monthly: string; rate: string; book: string; price: string; mb: string }> = {
  novel: { monthly: '100000', rate: '0.0045', book: '350', price: '4.99', mb: '2' },
  epic: { monthly: '150000', rate: '0.0045', book: '900', price: '4.99', mb: '3' },
  boxset: { monthly: '120000', rate: '0.0045', book: '3600', price: '9.99', mb: '6' },
  novella: { monthly: '50000', rate: '0.0042', book: '120', price: '2.99', mb: '1.5' },
}

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-kn-preset]'))) {
  btn.addEventListener('click', () => {
    const p = PRESETS[btn.dataset.knPreset || 'novel']
    if (!p) return
    monthlyInput.value = p.monthly
    rateInput.value = p.rate
    bookKenpInput.value = p.book
    priceInput.value = p.price
    mbInput.value = p.mb
    render()
  })
}

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-kn-rate]'))) {
  btn.addEventListener('click', () => {
    rateInput.value = btn.dataset.knRate || '0.0045'
    render()
  })
}

copyBtn.addEventListener('click', async () => {
  if (!lastSummary) return
  try {
    await navigator.clipboard.writeText(lastSummary)
    const orig = copyBtn.textContent
    copyBtn.textContent = 'Copied!'
    setTimeout(() => { copyBtn.textContent = orig }, 1400)
  } catch {
    copyBtn.textContent = 'Copy failed'
    setTimeout(() => { copyBtn.textContent = 'Copy KENP Summary' }, 1400)
  }
})

render()
