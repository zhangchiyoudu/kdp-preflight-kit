import {
  EBOOK_MARKETS,
  calculateEbookRoyalty,
  formatMoney,
  type EbookMarketId,
  type EbookRoyaltyResult,
} from '../ebookRoyaltyCalc'

const marketSelect = document.getElementById('eb-market') as HTMLSelectElement
const priceInput = document.getElementById('eb-price') as HTMLInputElement
const mbInput = document.getElementById('eb-mb') as HTMLInputElement
const vatInput = document.getElementById('eb-vat') as HTMLInputElement
const selectCheck = document.getElementById('eb-select') as HTMLInputElement
const fileInput = document.getElementById('eb-file') as HTMLInputElement
const fileNote = document.getElementById('eb-file-note') as HTMLElement

const alertBox = document.getElementById('eb-alert') as HTMLDivElement
const outWinner = document.getElementById('eb-out-winner') as HTMLElement
const outWinnerSub = document.getElementById('eb-out-winner-sub') as HTMLElement
const out70 = document.getElementById('eb-out-70') as HTMLElement
const out70Sub = document.getElementById('eb-out-70-sub') as HTMLElement
const out35 = document.getElementById('eb-out-35') as HTMLElement
const out35Sub = document.getElementById('eb-out-35-sub') as HTMLElement
const outBreak = document.getElementById('eb-out-break') as HTMLElement
const outBreakSub = document.getElementById('eb-out-break-sub') as HTMLElement

const copyBtn = document.getElementById('eb-copy') as HTMLButtonElement
const svgWrap = document.getElementById('eb-svg-wrap') as HTMLElement
const svgCap = document.getElementById('eb-svg-cap') as HTMLElement

let lastCopyText = ''
let selectedFileBytes: bigint | null = null

function populateMarkets() {
  marketSelect.replaceChildren()
  for (const m of EBOOK_MARKETS) {
    const opt = document.createElement('option')
    opt.value = m.id
    opt.textContent = m.name
    marketSelect.appendChild(opt)
  }
  marketSelect.value = 'us'
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.className = 'eb-alert'
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'eb-alert is-error' : 'eb-alert'
  alertBox.textContent = msg
}

function clearOutputs(reason: string) {
  outWinner.textContent = '—'
  outWinnerSub.textContent = reason
  out70.textContent = '—'
  out70Sub.textContent = '—'
  out35.textContent = '—'
  out35Sub.textContent = '—'
  outBreak.textContent = '—'
  outBreakSub.textContent = '—'
  lastCopyText = ''
  copyBtn.disabled = true
  svgWrap.innerHTML = ''
  svgCap.textContent = ''
}

function fmtCompactNum(s: string): string {
  return s.length > 7 ? `${s.slice(0, 6)}…` : s
}

function renderSvg(r: EbookRoyaltyResult) {
  const W = 760
  const H = 340
  const padR = 36
  const padT = 46
  const padB = 54
  const plotH = H - padT - padB

  const maxMb = Math.max(
    20,
    Math.ceil((r.breakEvenMb ?? 15) * 1.45),
    Math.ceil(r.fileMb * 1.25),
  )
  const clampedMaxMb = Math.min(650, maxMb)

  const maxPay = Math.max(
    0.5,
    r.netListPrice * 0.72,
    r.royalty70 ?? 0,
    r.royalty35 ?? 0,
  )

  const pay35Val = Math.max(0, 0.35 * r.netListPrice)
  const yMaxLabel = formatMoney(maxPay, r.market)
  const y35Label = formatMoney(pay35Val, r.market)
  const y0Label = formatMoney(0, r.market)
  const maxLabelChars = Math.max(yMaxLabel.length, y35Label.length, y0Label.length)
  const padL = Math.max(84, Math.ceil(maxLabelChars * 7.6) + 20)
  const plotW = W - padL - padR

  const xOf = (mb: number) => padL + (Math.min(mb, clampedMaxMb) / clampedMaxMb) * plotW
  const yOf = (pay: number) => padT + plotH - (Math.max(0, Math.min(pay, maxPay)) / maxPay) * plotH

  // 35% line (flat across MB)
  const y35 = yOf(pay35Val)

  // 70% curve polyline (handles JP >= 10 MB step-up cleanly!)
  const pts70: string[] = []
  const steps = 60
  for (let i = 0; i <= steps; i++) {
    const mb = (clampedMaxMb * i) / steps
    const fee = r.market.waivesDeliveryAt10Mb && mb >= 10 ? 0 : Math.max(r.market.minDelivery, mb * r.market.deliveryPerMb)
    const pay70 = Math.max(0, 0.70 * (r.netListPrice - fee))
    pts70.push(`${xOf(mb).toFixed(1)},${yOf(pay70).toFixed(1)}`)
  }

  const curX = xOf(r.fileMb)
  const curY70 = r.royalty70 !== null ? yOf(r.royalty70) : null
  const curY35 = r.royalty35 !== null ? yOf(r.royalty35) : null

  const hasBreak = r.breakEvenMb !== null && r.breakEvenMb > 0 && r.breakEvenMb <= clampedMaxMb
  const bx = hasBreak ? xOf(r.breakEvenMb!) : 0
  const by = hasBreak ? y35 : 0

  const midMb = Math.round(clampedMaxMb / 2)
  const titleText = `35% vs 70% Royalty by File Size · ${r.market.domain} (${r.market.symbol}${fmtCompactNum(r.listPriceExact)})`

  svgWrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="35% vs 70% KDP eBook royalty crossover chart for ${r.market.domain}">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#faf8f1" />
      <text x="${W / 2}" y="26" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="13" font-weight="700" fill="#193c32">${titleText}</text>

      <!-- Axes -->
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#193c32" stroke-width="1.6" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="#193c32" stroke-width="1.6" />

      <!-- Horizontal guide at 35% -->
      <line x1="${padL}" y1="${y35.toFixed(1)}" x2="${padL + plotW}" y2="${y35.toFixed(1)}" stroke="#b87a10" stroke-width="2.6" stroke-dasharray="7 5" />

      <!-- 70% curve -->
      <polyline points="${pts70.join(' ')}" fill="none" stroke="${r.eligible70 ? '#193c32' : '#96a19b'}" stroke-width="3" />

      <!-- Current file vertical line -->
      <line x1="${curX.toFixed(1)}" y1="${padT}" x2="${curX.toFixed(1)}" y2="${padT + plotH}" stroke="#b43c25" stroke-width="1.5" stroke-dasharray="4 3" />
      ${curY70 !== null ? `<circle cx="${curX.toFixed(1)}" cy="${curY70.toFixed(1)}" r="5.5" fill="#193c32" stroke="#ffffff" stroke-width="2" />` : ''}
      ${curY35 !== null ? `<circle cx="${curX.toFixed(1)}" cy="${curY35.toFixed(1)}" r="5.5" fill="#b87a10" stroke="#ffffff" stroke-width="2" />` : ''}

      <!-- Break-even crossover marker -->
      ${hasBreak ? `
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="6" fill="#b43c25" stroke="#ffffff" stroke-width="2" />
      ` : ''}

      <!-- Y-axis ticks -->
      <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="#495d54">${yMaxLabel}</text>
      <text x="${padL - 8}" y="${(y35 + 4).toFixed(1)}" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="11" font-weight="700" fill="#8d5308">${y35Label}</text>
      <text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="#495d54">${y0Label}</text>

      <!-- X-axis ticks -->
      <text x="${padL}" y="${padT + plotH + 20}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="#495d54">0 MB</text>
      <text x="${(padL + plotW / 2).toFixed(1)}" y="${padT + plotH + 20}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="#495d54">${midMb} MB</text>
      <text x="${padL + plotW}" y="${padT + plotH + 20}" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="#495d54">${clampedMaxMb} MB</text>
      <text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="11.5" font-weight="700" fill="#193c32">Converted eBook File Size (MB)</text>
    </svg>
  `

  const mbUnitLabel = r.fileMbExact.includes('MB') ? r.fileMbExact : `${r.fileMbExact} MB`
  svgCap.textContent = r.breakEvenMb !== null
    ? `Solid dark green = 70% royalty after delivery fee · Gold dashed = 35% royalty (0 fee) · Red dashed = your ${mbUnitLabel} file · Red dot = ${r.breakEvenMb.toFixed(2)} MB break-even crossover.`
    : `Solid dark green = 70% royalty (Japan waives delivery fee at ≥ 10 MB) · Gold dashed = 35% royalty · Red dashed = your ${mbUnitLabel} file.`
}

function render() {
  const { result: r, error } = calculateEbookRoyalty({
    marketId: marketSelect.value as EbookMarketId,
    listPriceRaw: priceInput.value,
    fileMbRaw: mbInput.value,
    exactFileBytes: selectedFileBytes,
    vatPctRaw: vatInput.value,
    kdpSelect: selectCheck.checked,
  })

  if (error || !r) {
    setAlert(error || 'Enter valid list price, file size, and VAT values.', true)
    clearOutputs('Waiting for valid eBook inputs')
    return
  }

  outWinner.textContent = r.recommendedTitle
  outWinnerSub.textContent = r.recommendedDetail

  if (r.royalty70 !== null) {
    out70.textContent = `${formatMoney(r.royalty70, r.market)} / sale`
    out70Sub.textContent = `0.70 × (${formatMoney(r.netListPrice, r.market)} net − ${formatMoney(r.deliveryCost, r.market)} delivery${r.deliveryWaivedJp ? ' · JP ≥10 MB waived' : ` at ${formatMoney(r.market.deliveryPerMb, r.market)}/MB`}). ${r.vatPct > 0 ? `VAT deducted: ${formatMoney(r.vatAmount, r.market)}.` : ''}`
  } else {
    out70.textContent = 'Not eligible'
    out70Sub.textContent = r.reason70
  }

  const mbLabel = r.fileMbExact.includes('MB') ? r.fileMbExact : `${r.fileMbExact} MB`
  if (r.royalty35 !== null) {
    out35.textContent = `${formatMoney(r.royalty35, r.market)} / sale`
    out35Sub.textContent = `0.35 × ${formatMoney(r.netListPrice, r.market)} net · ${formatMoney(0, r.market)} delivery cost (min price for ${mbLabel}: ${formatMoney(r.min35Required, r.market)}).`
  } else {
    out35.textContent = 'Not eligible'
    out35Sub.textContent = r.reason35
  }

  outBreak.textContent = r.breakEvenMb !== null ? `${r.breakEvenMb.toFixed(2)} MB` : 'No crossover (JP ≥ 10 MB)'
  outBreakSub.textContent = r.breakEvenNote

  lastCopyText = `KDP eBook (${r.market.domain}, ${r.market.symbol}${r.listPriceExact}, ${mbLabel}, ${r.vatPctExact}% VAT): 70% = ${r.royalty70 !== null ? formatMoney(r.royalty70, r.market) : 'ineligible'} (delivery ${formatMoney(r.deliveryCost, r.market)}) | 35% = ${r.royalty35 !== null ? formatMoney(r.royalty35, r.market) : 'ineligible'} | Best: ${r.recommendedOption}`
  copyBtn.disabled = false

  if (r.recommendedOption === 'none') {
    setAlert(r.reason35, true)
  } else if (r.recommendedOption === '35%' && r.eligible70) {
    setAlert(`Delivery-fee crossover alert: at ${mbLabel}, 35% beats 70% by ${formatMoney(r.payoutDiff, r.market)} per sale. Either select 35% or compress images below ${r.breakEvenMb?.toFixed(2)} MB.`, false)
  } else if (!r.eligible70 && r.market.requiresKdpSelectFor70 && !r.kdpSelect) {
    setAlert(r.reason70, false)
  } else {
    setAlert('', false)
  }

  renderSvg(r)
}

marketSelect.addEventListener('change', () => {
  const m = EBOOK_MARKETS.find((x) => x.id === marketSelect.value)
  if (m) {
    vatInput.value = String(m.defaultVatPct)
    priceInput.value = m.id === 'jp' ? '500' : m.id === 'in' ? '199' : m.id === 'mx' ? '99' : m.id === 'br' ? '14.99' : '4.99'
  }
  render()
})

mbInput.addEventListener('input', () => {
  selectedFileBytes = null
  render()
})
mbInput.addEventListener('change', () => {
  selectedFileBytes = null
  render()
})

for (const el of [priceInput, vatInput, selectCheck]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0]
  if (!f) return
  selectedFileBytes = BigInt(f.size)
  const mb = f.size / 1_048_576
  mbInput.value = f.size > 0 ? mb.toFixed(3) : '0'
  fileNote.textContent = `Read locally from exact bytes (0 bytes uploaded): ${f.size.toLocaleString('en-US')} bytes (≈ ${mb.toFixed(3)} MB). Tier checks use exact byte count; KDP's final converted file size after upload may differ slightly.`
  render()
})

copyBtn.addEventListener('click', async () => {
  if (!lastCopyText) return
  try {
    await navigator.clipboard.writeText(lastCopyText)
    const orig = copyBtn.textContent
    copyBtn.textContent = 'Copied!'
    setTimeout(() => { copyBtn.textContent = orig }, 1400)
  } catch {}
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-eb-preset]'))) {
  btn.addEventListener('click', () => {
    selectedFileBytes = null
    fileInput.value = ''
    const p = btn.dataset.ebPreset
    fileNote.textContent = 'Optional: pick a local .epub, .kpf, or .pdf to read its exact size in MB locally — 0 bytes leave your device.'
    if (p === 'us-novel') {
      marketSelect.value = 'us'; priceInput.value = '4.99'; mbInput.value = '2'; vatInput.value = '0'; selectCheck.checked = false
    } else if (p === 'us-illustrated') {
      marketSelect.value = 'us'; priceInput.value = '2.99'; mbInput.value = '15'; vatInput.value = '0'; selectCheck.checked = false
    } else if (p === 'us-2026-1299') {
      marketSelect.value = 'us'; priceInput.value = '12.99'; mbInput.value = '10'; vatInput.value = '0'; selectCheck.checked = false
    } else if (p === 'de-vat') {
      marketSelect.value = 'eu'; priceInput.value = '2.99'; mbInput.value = '1'; vatInput.value = '7'; selectCheck.checked = false
    }
    render()
  })
}

populateMarkets()
render()
