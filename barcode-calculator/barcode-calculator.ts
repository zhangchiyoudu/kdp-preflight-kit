import { PAPERBACK_TRIMS } from '../spineCalc'
import {
  HARDCOVER_BARCODE_TRIMS,
  calculateBarcodeZone,
  type BarcodeMode,
  type BarcodeResult,
} from '../barcodeCalc'

const BASE = import.meta.env.BASE_URL

const modeSelect = document.getElementById('bc-mode') as HTMLSelectElement
const trimSelect = document.getElementById('bc-trim') as HTMLSelectElement
const boxWInput = document.getElementById('bc-box-w') as HTMLInputElement
const boxHInput = document.getElementById('bc-box-h') as HTMLInputElement

const alertBox = document.getElementById('bc-alert') as HTMLDivElement
const outBox = document.getElementById('bc-out-box') as HTMLElement
const outBoxSub = document.getElementById('bc-out-box-sub') as HTMLElement
const outVerdict = document.getElementById('bc-out-verdict') as HTMLElement
const outVerdictSub = document.getElementById('bc-out-verdict-sub') as HTMLElement
const outClear = document.getElementById('bc-out-clear') as HTMLElement
const outClearSub = document.getElementById('bc-out-clear-sub') as HTMLElement
const outSafe = document.getElementById('bc-out-safe') as HTMLElement
const outSafeSub = document.getElementById('bc-out-safe-sub') as HTMLElement

const copyBtn = document.getElementById('bc-copy') as HTMLButtonElement
const wbLink = document.getElementById('bc-wb-link') as HTMLAnchorElement
const svgWrap = document.getElementById('bc-svg-wrap') as HTMLElement
const svgCap = document.getElementById('bc-svg-cap') as HTMLElement

let lastCopyText = ''

function parseStrictPositiveFloat(el: HTMLInputElement): number {
  const raw = el.value.trim()
  if (!/^\d+(\.\d+)?$/.test(raw)) return Number.NaN
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return Number.NaN
  return n
}

function fmt2(n: number): string {
  return (Math.round((n + 1e-9) * 100) / 100).toFixed(2)
}

function fmt3(n: number): string {
  return Number(n.toFixed(3)).toString()
}

function populateTrims(mode: BarcodeMode, preferred?: string) {
  const prev = preferred ?? trimSelect.value
  trimSelect.replaceChildren()
  const list = mode === 'hc-ltr' ? HARDCOVER_BARCODE_TRIMS : PAPERBACK_TRIMS
  for (const t of list) {
    const opt = document.createElement('option')
    opt.value = t.id
    opt.textContent = t.label
    trimSelect.appendChild(opt)
  }
  const hasPrev = list.some((t) => t.id === prev)
  trimSelect.value = hasPrev ? prev : '6x9'
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'bc-alert is-error' : 'bc-alert'
  alertBox.textContent = msg
}

function clearOutputs(reason: string) {
  outBox.textContent = '—'
  outBoxSub.textContent = reason
  outVerdict.textContent = '—'
  outVerdictSub.textContent = '—'
  outClear.textContent = '—'
  outClearSub.textContent = '—'
  outSafe.textContent = '—'
  outSafeSub.textContent = '—'
  lastCopyText = ''
  copyBtn.disabled = true
  wbLink.removeAttribute('href')
  wbLink.setAttribute('aria-disabled', 'true')
  wbLink.classList.add('is-disabled')
  wbLink.textContent = 'Enter valid barcode dimensions to preview in Workbench'
  svgWrap.innerHTML = ''
  svgCap.textContent = ''
}

function renderSvg(r: BarcodeResult) {
  const W = 760
  const H = 420
  const isHc = r.mode === 'hc-ltr'
  const totalW = r.trimWIn + r.outerWrapIn + 0.55 // outer wrap + trim + spine visual strip
  const totalH = r.trimHIn + r.outerWrapIn * 2
  const padX = 110
  const padY = 44
  const scale = Math.min((W - padX * 2) / totalW, (H - padY * 2) / totalH)

  const drawW = totalW * scale
  const drawH = totalH * scale
  const x0 = (W - drawW) / 2
  const y0 = (H - drawH) / 2

  const wrapPx = r.outerWrapIn * scale
  const trimWPx = r.trimWIn * scale
  const trimHPx = r.trimHIn * scale
  const spineStripPx = 0.55 * scale
  const hingePx = r.hingeIn * scale

  // LTR & HC: outer wrap on left, trim panel, spine on right
  // RTL: spine on left, trim panel, outer wrap on right
  const trimX = r.spineSide === 'right' ? x0 + wrapPx : x0 + spineStripPx
  const trimY = y0 + wrapPx
  const spineX = r.spineSide === 'right' ? trimX + trimWPx : x0
  const hingeX = isHc ? trimX + trimWPx - hingePx : 0

  const boxWClamped = Math.min(r.boxWIn, r.trimWIn - 0.2) * scale
  const boxHClamped = Math.min(r.boxHIn, r.trimHIn - 0.2) * scale
  const botClearPx = r.bottomFromTrimIn * scale
  const sideClearPx = r.spineOrHingeClearanceIn * scale

  const boxY = Math.max(trimY + 4, trimY + trimHPx - botClearPx - boxHClamped)
  const boxX =
    r.spineSide === 'right'
      ? Math.max(trimX + 4, trimX + trimWPx - hingePx - sideClearPx - boxWClamped)
      : Math.min(trimX + trimWPx - boxWClamped - 4, trimX + sideClearPx)

  const blurbTopH = Math.max(0, boxY - (trimY + 0.25 * scale) - 8)
  const blurbX = r.spineSide === 'right' ? trimX + 0.25 * scale : trimX + 0.25 * scale
  const blurbW = Math.max(0, trimWPx - hingePx - 0.5 * scale)

  const boxColor = r.verdict === 'invalid' ? '#b43c25' : r.verdict === 'warning' ? '#b87a10' : '#193c32'
  const cornerLabel = r.spineSide === 'right' ? 'Lower-Right Back Cover' : 'Lower-Left Back Cover (RTL)'
  const spineLabelX = spineX + spineStripPx / 2
  const dimText = `${fmt3(r.boxWIn)}″×${fmt3(r.boxHIn)}″`
  const estLabelW = dimText.length * 6.5
  const showBarsInside = boxWClamped >= estLabelW + 30 && boxHClamped >= 28
  const showTextInside = boxWClamped >= estLabelW + 10 && boxHClamped >= 20
  const labelCenterX = showBarsInside
    ? boxX + 24 + (boxWClamped - 26) / 2
    : Math.max(trimX + estLabelW / 2 + 6, Math.min(trimX + trimWPx - estLabelW / 2 - 6, boxX + boxWClamped / 2))
  const labelY = showTextInside ? boxY + boxHClamped / 2 + 3.5 : Math.max(trimY + 14, boxY - 6)

  const barsMarkup = showBarsInside
    ? `
      <line x1="${(boxX + 6).toFixed(1)}" y1="${(boxY + 7).toFixed(1)}" x2="${(boxX + 6).toFixed(1)}" y2="${(boxY + boxHClamped - 7).toFixed(1)}" stroke="#193c32" stroke-width="1.8" />
      <line x1="${(boxX + 10.5).toFixed(1)}" y1="${(boxY + 7).toFixed(1)}" x2="${(boxX + 10.5).toFixed(1)}" y2="${(boxY + boxHClamped - 7).toFixed(1)}" stroke="#193c32" stroke-width="1.1" />
      <line x1="${(boxX + 15).toFixed(1)}" y1="${(boxY + 7).toFixed(1)}" x2="${(boxX + 15).toFixed(1)}" y2="${(boxY + boxHClamped - 7).toFixed(1)}" stroke="#193c32" stroke-width="2.2" />
      <line x1="${(boxX + 20.5).toFixed(1)}" y1="${(boxY + 7).toFixed(1)}" x2="${(boxX + 20.5).toFixed(1)}" y2="${(boxY + boxHClamped - 7).toFixed(1)}" stroke="#193c32" stroke-width="1.2" />
    `
    : ''

  const pillMarkup = !showTextInside
    ? `<rect x="${(labelCenterX - estLabelW / 2 - 4).toFixed(1)}" y="${(labelY - 10).toFixed(1)}" width="${(estLabelW + 8).toFixed(1)}" height="14" rx="3" fill="#ffffff" fill-opacity="0.92" stroke="${boxColor}" stroke-width="0.8" />`
    : ''

  svgWrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Back cover barcode placement diagram for ${r.trimLabel}">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#faf8f1" />
      <text x="${W / 2}" y="26" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="13" font-weight="700" fill="#193c32">${cornerLabel} · ${r.trimWIn}″ × ${r.trimHIn}″</text>

      <!-- Outer bleed / wrap envelope -->
      <rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${drawW.toFixed(1)}" height="${drawH.toFixed(1)}" fill="#f6e7e3" stroke="#b43c25" stroke-width="1.6" stroke-dasharray="6 4" />

      <!-- Back cover trim rectangle -->
      <rect x="${trimX.toFixed(1)}" y="${trimY.toFixed(1)}" width="${trimWPx.toFixed(1)}" height="${trimHPx.toFixed(1)}" fill="#ffffff" stroke="#193c32" stroke-width="2" />

      <!-- Spine panel indicator -->
      <rect x="${spineX.toFixed(1)}" y="${trimY.toFixed(1)}" width="${spineStripPx.toFixed(1)}" height="${trimHPx.toFixed(1)}" fill="#193c32" fill-opacity="0.12" stroke="#193c32" stroke-width="1.5" />
      <text x="${spineLabelX.toFixed(1)}" y="${(trimY + trimHPx / 2).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="11" font-weight="700" fill="#193c32" transform="rotate(-90 ${spineLabelX.toFixed(1)} ${(trimY + trimHPx / 2).toFixed(1)})">SPINE</text>

      <!-- Hardcover 10mm hinge zone -->
      ${isHc ? `<rect x="${hingeX.toFixed(1)}" y="${trimY.toFixed(1)}" width="${hingePx.toFixed(1)}" height="${trimHPx.toFixed(1)}" fill="#fef3d1" stroke="#b87a10" stroke-width="1.2" stroke-dasharray="4 3" />` : ''}

      <!-- Safe blurb area above barcode -->
      ${blurbTopH > 26 && blurbW > 40 ? `
        <rect x="${blurbX.toFixed(1)}" y="${(trimY + 0.25 * scale).toFixed(1)}" width="${blurbW.toFixed(1)}" height="${blurbTopH.toFixed(1)}" fill="#e9f4ee" stroke="#2d6a55" stroke-width="1.2" stroke-dasharray="4 3" />
        <text x="${(blurbX + blurbW / 2).toFixed(1)}" y="${(trimY + 0.25 * scale + blurbTopH / 2 + 4).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="12" font-weight="700" fill="#193c32">Safe Blurb Zone</text>
      ` : ''}

      <!-- Barcode reservation box -->
      <rect x="${boxX.toFixed(1)}" y="${boxY.toFixed(1)}" width="${boxWClamped.toFixed(1)}" height="${boxHClamped.toFixed(1)}" fill="#ffffff" stroke="${boxColor}" stroke-width="2.4" />
      ${barsMarkup}
      ${pillMarkup}
      <text x="${labelCenterX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="10" font-weight="800" fill="${boxColor}">${dimText}</text>
    </svg>
  `

  svgCap.textContent = isHc
    ? `Red dashed = 15 mm (approx. 0.591″) board wrap · Gold dashed = 0.4″ (10 mm) hinge · Barcode box ${fmt3(r.boxWIn)}″×${fmt3(r.boxHIn)}″ sits ≥ ${r.bottomFromTrimIn}″ (${r.bottomFromTrimMmKdp}) from bottom and ≥ ${r.spineOrHingeClearanceIn}″ from hinge.`
    : `Red dashed = 0.125″ cover bleed · Solid box = ${r.trimWIn}″×${r.trimHIn}″ back-cover trim · Barcode box ${fmt3(r.boxWIn)}″×${fmt3(r.boxHIn)}″ sits ≥ ${r.bottomFromTrimIn}″ (${r.bottomFromTrimMmKdp}) from trim and spine (${r.spineSide === 'left' ? 'RTL: front cover left, back cover right' : 'LTR: back cover left, front cover right'}).`
}

function render() {
  const mode = modeSelect.value as BarcodeMode
  const trimId = trimSelect.value
  const boxW = parseStrictPositiveFloat(boxWInput)
  const boxH = parseStrictPositiveFloat(boxHInput)

  if (!Number.isFinite(boxW) || !Number.isFinite(boxH)) {
    setAlert('Enter positive decimal inches for barcode width and height (e.g., 2 and 1.2; scientific notation is not accepted).', true)
    clearOutputs('Waiting for valid barcode dimensions')
    return
  }

  const r = calculateBarcodeZone(mode, trimId, boxW, boxH, BASE)
  if (!r) {
    setAlert('Unable to compute barcode placement for these inputs.', true)
    clearOutputs('Invalid inputs')
    return
  }

  outBox.textContent = `${fmt3(r.boxWIn)}″ × ${fmt3(r.boxHIn)}″`
  outBoxSub.textContent = `${fmt2(r.boxWMm)} × ${fmt2(r.boxHMm)} mm · ${r.boxPxW} × ${r.boxPxH} px at 300 DPI (vector preferred; 100% K black on solid white)`

  outVerdict.textContent = r.verdictTitle
  outVerdictSub.textContent = r.verdictDetail

  outClear.textContent = `≥ ${r.bottomFromTrimIn}″ bottom · ≥ ${r.spineOrHingeClearanceIn}″ ${r.mode === 'hc-ltr' ? 'hinge' : 'spine'}`
  outClearSub.textContent = `KDP Help: ${r.bottomFromTrimMmKdp} from bottom trim & ${r.spineOrHingeClearanceMmKdp}. From outer ${r.mode === 'hc-ltr' ? '15 mm wrap' : '0.125″ bleed'} edge: ≥ ${fmt3(r.bottomFromOuterIn)}″ (${r.bottomFromOuterPx} px at 300 DPI).`

  outSafe.textContent = `${fmt2(r.safeBlurbWidthIn)}″ × ${fmt2(r.safeBlurbTopHeightIn)}″`
  outSafeSub.textContent = `Clear back-cover blurb area above the barcode zone (0.25″ outer margin; ${r.mode === 'hc-ltr' ? 'excludes 0.4″ hinge' : 'excludes 0.25″ spine safety'}).`

  lastCopyText = `KDP Barcode (${r.mode.toUpperCase()} ${r.trimWIn}x${r.trimHIn} in): Box ${fmt3(r.boxWIn)} x ${fmt3(r.boxHIn)} in (${r.boxPxW} x ${r.boxPxH} px @ 300 DPI), bottom >= ${r.bottomFromTrimIn} in (${r.bottomFromTrimMmKdp}), ${r.mode === 'hc-ltr' ? 'hinge' : 'spine'} >= ${r.spineOrHingeClearanceIn} in`
  copyBtn.disabled = false

  if (r.verdict === 'invalid') {
    setAlert(r.verdictDetail, true)
  } else if (r.verdict === 'warning') {
    setAlert(r.verdictDetail, false)
  } else if (r.mode === 'pb-rtl') {
    setAlert('RTL Paperback: front cover is left of spine, back cover is right of spine, and barcode goes in the lower-left corner of the back cover. Japanese two-stage barcodes are not supported.', false)
  } else {
    setAlert('', false)
  }

  if (r.wbHref) {
    wbLink.setAttribute('href', r.wbHref)
    wbLink.removeAttribute('aria-disabled')
    wbLink.classList.remove('is-disabled')
    wbLink.textContent = `Preview ${r.trimWIn}×${r.trimHIn} ${r.mode === 'hc-ltr' ? 'Hardcover' : r.mode === 'pb-rtl' ? 'RTL Paperback' : 'Paperback'} Cover in Workbench →`
  } else {
    wbLink.removeAttribute('href')
    wbLink.setAttribute('aria-disabled', 'true')
    wbLink.classList.add('is-disabled')
    wbLink.textContent = r.wbNote
  }

  renderSvg(r)
}

modeSelect.addEventListener('change', () => {
  populateTrims(modeSelect.value as BarcodeMode)
  render()
})

for (const el of [trimSelect, boxWInput, boxHInput]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

copyBtn.addEventListener('click', async () => {
  if (!lastCopyText) return
  try {
    await navigator.clipboard.writeText(lastCopyText)
    const orig = copyBtn.textContent
    copyBtn.textContent = 'Copied!'
    setTimeout(() => { copyBtn.textContent = orig }, 1400)
  } catch {}
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-bc-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.bcPreset
    if (p === 'pb-ltr-6x9') {
      modeSelect.value = 'pb-ltr'; populateTrims('pb-ltr', '6x9'); boxWInput.value = '2'; boxHInput.value = '1.2'
    } else if (p === 'pb-rtl-6x9') {
      modeSelect.value = 'pb-rtl'; populateTrims('pb-rtl', '6x9'); boxWInput.value = '2'; boxHInput.value = '1.2'
    } else if (p === 'hc-6x9') {
      modeSelect.value = 'hc-ltr'; populateTrims('hc-ltr', '6x9'); boxWInput.value = '2'; boxHInput.value = '1.2'
    } else if (p === 'pb-min') {
      modeSelect.value = 'pb-ltr'; populateTrims('pb-ltr', '5x8'); boxWInput.value = '1.4'; boxHInput.value = '0.8'
    }
    render()
  })
}

populateTrims('pb-ltr', '6x9')
render()
