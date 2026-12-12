import { PAPERBACK_TRIMS } from '../spineCalc'
import { HARDCOVER_BARCODE_TRIMS } from '../barcodeCalc'
import {
  calculateBleedSpec,
  type BleedBinding,
  type BleedResult,
} from '../bleedCalc'

const BASE = import.meta.env.BASE_URL

const bindingSelect = document.getElementById('bl-binding') as HTMLSelectElement
const trimField = document.getElementById('bl-trim-field') as HTMLLabelElement
const trimSelect = document.getElementById('bl-trim') as HTMLSelectElement
const customRow = document.getElementById('bl-custom-row') as HTMLDivElement
const customWInput = document.getElementById('bl-custom-w') as HTMLInputElement
const customHInput = document.getElementById('bl-custom-h') as HTMLInputElement
const bleedSelect = document.getElementById('bl-bleed') as HTMLSelectElement
const pagesInput = document.getElementById('bl-pages') as HTMLInputElement

const alertBox = document.getElementById('bl-alert') as HTMLDivElement
const outPdf = document.getElementById('bl-out-pdf') as HTMLElement
const outPdfSub = document.getElementById('bl-out-pdf-sub') as HTMLElement
const outPx = document.getElementById('bl-out-px') as HTMLElement
const outPxSub = document.getElementById('bl-out-px-sub') as HTMLElement
const outSpread = document.getElementById('bl-out-spread') as HTMLElement
const outSpreadSub = document.getElementById('bl-out-spread-sub') as HTMLElement
const outMargins = document.getElementById('bl-out-margins') as HTMLElement
const outMarginsSub = document.getElementById('bl-out-margins-sub') as HTMLElement

const copyPxBtn = document.getElementById('bl-copy-px') as HTMLButtonElement
const copySpecBtn = document.getElementById('bl-copy-spec') as HTMLButtonElement
const wbLink = document.getElementById('bl-wb-link') as HTMLAnchorElement
const svgWrap = document.getElementById('bl-svg-wrap') as HTMLElement
const svgCap = document.getElementById('bl-svg-cap') as HTMLElement

let lastCopyPx = ''
let lastCopySpec = ''

function fmt2(n: number): string {
  return (Math.round((n + 1e-9) * 100) / 100).toFixed(2)
}

function fmtSvgDim(exact: string): string {
  return exact.length > 7 ? `${exact.slice(0, 6)}…` : exact
}

function populateTrims(binding: BleedBinding, preferred?: string) {
  if (binding === 'custom') {
    trimField.hidden = true
    customRow.hidden = false
    return
  }
  trimField.hidden = false
  customRow.hidden = true
  const prev = preferred ?? trimSelect.value
  trimSelect.replaceChildren()
  const list = binding === 'hardcover' ? HARDCOVER_BARCODE_TRIMS : PAPERBACK_TRIMS
  for (const t of list) {
    const opt = document.createElement('option')
    opt.value = t.id
    opt.textContent = t.label
    trimSelect.appendChild(opt)
  }
  trimSelect.value = list.some((t) => t.id === prev) ? prev : '6x9'
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.className = 'bl-alert'
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'bl-alert is-error' : 'bl-alert'
  alertBox.textContent = msg
}

function clearOutputs(reason: string) {
  outPdf.textContent = '—'
  outPdfSub.textContent = reason
  outPx.textContent = '—'
  outPxSub.textContent = '—'
  outSpread.textContent = '—'
  outSpreadSub.textContent = '—'
  outMargins.textContent = '—'
  outMarginsSub.textContent = '—'
  lastCopyPx = ''
  lastCopySpec = ''
  copyPxBtn.disabled = true
  copySpecBtn.disabled = true
  wbLink.removeAttribute('href')
  wbLink.setAttribute('aria-disabled', 'true')
  wbLink.classList.add('is-disabled')
  wbLink.textContent = 'Enter valid trim & page count to preview in Workbench'
  svgWrap.innerHTML = ''
  svgCap.textContent = ''
}

function renderSvg(r: BleedResult) {
  const W = 760
  const H = 430
  const padX = 110
  const padY = 48
  const bleedW = r.bleed ? 0.125 : 0
  const totalW = r.trimWIn + bleedW + 0.55 // spine strip + trim + outer bleed
  const totalH = r.trimHIn + bleedW * 2
  const scale = Math.min((W - padX * 2) / totalW, (H - padY * 2) / totalH)

  const spinePx = 0.55 * scale
  const trimWPx = r.trimWIn * scale
  const trimHPx = r.trimHIn * scale
  const bleedPx = bleedW * scale
  const drawW = totalW * scale
  const drawH = totalH * scale

  const x0 = (W - drawW) / 2
  const y0 = (H - drawH) / 2

  // Right-hand (odd) interior page: spine on LEFT (0 bleed), bleed on TOP, BOTTOM, RIGHT
  const spineX = x0
  const trimX = x0 + spinePx
  const trimY = y0 + bleedPx
  const pdfX = trimX
  const pdfY = y0
  const pdfWPx = trimWPx + bleedPx
  const pdfHPx = trimHPx + bleedPx * 2

  const gutterPx = r.insideGutterIn * scale
  const outerSafeFromTrimPx = 0.25 * scale
  const safeX = trimX + gutterPx
  const safeY = trimY + outerSafeFromTrimPx
  const safeW = Math.max(0, trimWPx - gutterPx - outerSafeFromTrimPx)
  const safeH = Math.max(0, trimHPx - outerSafeFromTrimPx * 2)

  const headerText = `${r.bleed ? '3-Side Bleed Page' : 'No-Bleed Page'} · PDF ${fmtSvgDim(r.pdfWExact)}″ × ${fmtSvgDim(r.pdfHExact)}″`
  const spineLabelX = spineX + spinePx / 2

  svgWrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Single-page KDP interior bleed and safe-zone blueprint for ${r.trimLabel}">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#faf8f1" />
      <text x="${W / 2}" y="26" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="13" font-weight="700" fill="#193c32">${headerText}</text>

      <!-- Spine fold indicator (0" bleed on inside edge) -->
      <rect x="${spineX.toFixed(1)}" y="${trimY.toFixed(1)}" width="${spinePx.toFixed(1)}" height="${trimHPx.toFixed(1)}" fill="#193c32" fill-opacity="0.12" stroke="#193c32" stroke-width="1.4" />
      <text x="${spineLabelX.toFixed(1)}" y="${(trimY + trimHPx / 2).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="10.5" font-weight="700" fill="#193c32" transform="rotate(-90 ${spineLabelX.toFixed(1)} ${(trimY + trimHPx / 2).toFixed(1)})">SPINE · 0″ BLEED</text>

      <!-- Full PDF page (red bleed outer area on top/bottom/outside only when bleed=true) -->
      <rect x="${pdfX.toFixed(1)}" y="${pdfY.toFixed(1)}" width="${pdfWPx.toFixed(1)}" height="${pdfHPx.toFixed(1)}" fill="${r.bleed ? '#f6e7e3' : '#ffffff'}" stroke="${r.bleed ? '#b43c25' : '#193c32'}" stroke-width="1.8" ${r.bleed ? 'stroke-dasharray="6 4"' : ''} />

      <!-- Final trimmed page -->
      <rect x="${trimX.toFixed(1)}" y="${trimY.toFixed(1)}" width="${trimWPx.toFixed(1)}" height="${trimHPx.toFixed(1)}" fill="#ffffff" stroke="#193c32" stroke-width="2" />

      <!-- Inside gutter strip -->
      <rect x="${trimX.toFixed(1)}" y="${trimY.toFixed(1)}" width="${gutterPx.toFixed(1)}" height="${trimHPx.toFixed(1)}" fill="#fef3d1" fill-opacity="0.8" />

      <!-- Safe text / live elements zone -->
      ${safeW > 36 && safeH > 36 ? `
        <rect x="${safeX.toFixed(1)}" y="${safeY.toFixed(1)}" width="${safeW.toFixed(1)}" height="${safeH.toFixed(1)}" fill="#e9f4ee" stroke="#2d6a55" stroke-width="1.3" stroke-dasharray="4 3" />
        <text x="${(safeX + safeW / 2).toFixed(1)}" y="${(safeY + safeH / 2 - 4).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="12" font-weight="700" fill="#193c32">Safe Text Zone</text>
        <text x="${(safeX + safeW / 2).toFixed(1)}" y="${(safeY + safeH / 2 + 14).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="10.5" font-weight="600" fill="#29463c">${r.pdfPxW} × ${r.pdfPxH} px</text>
      ` : ''}
    </svg>
  `

  svgCap.textContent = r.bleed
    ? `Red dashed = +0.125″ outer bleed on 3 sides (top, bottom, outside; 0″ on spine) · Solid box = ${r.trimWExact}″×${r.trimHExact}″ trim · Gold strip = ${r.insideGutterLabel} inside gutter (${r.insideGutterTier}) · Green dashed = safe zone (≥ 0.375″ from outer PDF edges).`
    : `Solid box = ${r.trimWExact}″×${r.trimHExact}″ No-Bleed PDF page · Gold strip = ${r.insideGutterLabel} inside gutter (${r.insideGutterTier}) · Green dashed = safe zone (≥ 0.25″ from outer trim edges; keep all art and backgrounds inside).`
}

function render() {
  const binding = bindingSelect.value as BleedBinding
  const { result: r, error } = calculateBleedSpec({
    binding,
    trimId: trimSelect.value,
    customWRaw: customWInput.value,
    customHRaw: customHInput.value,
    bleed: bleedSelect.value === 'bleed',
    pagesRaw: pagesInput.value,
    baseUrl: BASE,
  })

  if (error || !r) {
    setAlert(error || 'Enter valid trim and page count values.', true)
    clearOutputs('Waiting for valid trim & page count')
    return
  }

  outPdf.textContent = `${r.pdfWExact}″ × ${r.pdfHExact}″`
  outPdfSub.textContent = r.bleed
    ? `${fmt2(r.pdfWMm)} × ${fmt2(r.pdfHMm)} mm · Trim ${r.trimWExact}″×${r.trimHExact}″ + 0.125″ W (outside only) + 0.25″ H (top & bottom).`
    : `${fmt2(r.pdfWMm)} × ${fmt2(r.pdfHMm)} mm · Matches trim size exactly (no artwork touches the trim edge).`

  outPx.textContent = `${r.pdfPxW} × ${r.pdfPxH} px`
  outPxSub.textContent = r.bleed
    ? `Set this exact pixel canvas in Canva/Procreate at 300 DPI — and leave Canva’s “Crop marks and bleed” UNCHECKED on export. (No-bleed: ${r.noBleedPxW} × ${r.noBleedPxH} px)`
    : `Exact 300 DPI pixel canvas for No Bleed. If even one page has edge-to-edge art, switch to With Bleed (${r.bleedWExact}″ × ${r.bleedHExact}″ / ${r.bleedPxW} × ${r.bleedPxH} px).`

  outSpread.textContent = `${r.spreadWExact}″ × ${r.spreadHExact}″`
  outSpreadSub.textContent = `${r.spreadPxW} × ${r.spreadPxH} px at 300 DPI for drawing 2-page spreads — split into single ${r.pdfWExact}″ × ${r.pdfHExact}″ pages before KDP upload.`

  outMargins.textContent = `${r.insideGutterLabel} gutter · ${r.bleed ? '0.375″' : '0.250″'} outer`
  outMarginsSub.textContent = `For ${r.pages} pages (${r.insideGutterTier}): inside gutter ≥ ${r.insideGutterLabel}, outside/top/bottom ≥ ${r.outsideMinMarginLabel}.`

  lastCopyPx = `${r.pdfPxW} x ${r.pdfPxH} px`
  lastCopySpec = `KDP ${r.bleed ? 'Bleed' : 'No-Bleed'} (${r.trimLabel}, ${r.pages}p): PDF ${r.pdfWExact} x ${r.pdfHExact} in (${fmt2(r.pdfWMm)} x ${fmt2(r.pdfHMm)} mm) | Canva 300 DPI ${r.pdfPxW} x ${r.pdfPxH} px | Gutter >= ${r.insideGutterLabel}, Outer >= ${r.bleed ? '0.375' : '0.25'} in`
  copyPxBtn.disabled = false
  copySpecBtn.disabled = false

  if (r.binding === 'paperback' && r.wbNote && r.wbNote.includes('exceeds')) {
    setAlert(r.wbNote, false)
  } else if (r.binding === 'hardcover' && r.pages === 75) {
    setAlert('Note: KDP Print Options lists 75–550 pages for hardcover, but KDP’s official Cover Calculator starts at 76 pages. Use at least 76 pages if you need a hardcover cover template.', false)
  } else {
    setAlert('', false)
  }

  if (r.wbHref) {
    wbLink.setAttribute('href', r.wbHref)
    wbLink.removeAttribute('aria-disabled')
    wbLink.classList.remove('is-disabled')
    wbLink.textContent = `Audit ${r.trimWExact}×${r.trimHExact} ${r.bleed ? 'Bleed' : 'No-Bleed'} PDF in Workbench →`
  } else {
    wbLink.removeAttribute('href')
    wbLink.setAttribute('aria-disabled', 'true')
    wbLink.classList.add('is-disabled')
    wbLink.textContent = r.wbNote
  }

  renderSvg(r)
}

bindingSelect.addEventListener('change', () => {
  populateTrims(bindingSelect.value as BleedBinding)
  render()
})

for (const el of [trimSelect, customWInput, customHInput, bleedSelect, pagesInput]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

async function copyWithFlash(btn: HTMLButtonElement, text: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    const orig = btn.textContent
    btn.textContent = 'Copied!'
    setTimeout(() => { btn.textContent = orig }, 1400)
  } catch {}
}

copyPxBtn.addEventListener('click', () => copyWithFlash(copyPxBtn, lastCopyPx))
copySpecBtn.addEventListener('click', () => copyWithFlash(copySpecBtn, lastCopySpec))

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-bl-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.blPreset
    if (p === 'pb-6x9') {
      bindingSelect.value = 'paperback'; populateTrims('paperback', '6x9'); bleedSelect.value = 'bleed'; pagesInput.value = '200'
    } else if (p === 'pic-85x85') {
      bindingSelect.value = 'paperback'; populateTrims('paperback', '8.5x8.5'); bleedSelect.value = 'bleed'; pagesInput.value = '32'
    } else if (p === 'color-85x11') {
      bindingSelect.value = 'paperback'; populateTrims('paperback', '8.5x11'); bleedSelect.value = 'bleed'; pagesInput.value = '100'
    } else if (p === 'custom-525x8') {
      bindingSelect.value = 'custom'; populateTrims('custom'); customWInput.value = '5.25'; customHInput.value = '8'; bleedSelect.value = 'no-bleed'; pagesInput.value = '180'
    }
    render()
  })
}

populateTrims('paperback', '6x9')
render()
