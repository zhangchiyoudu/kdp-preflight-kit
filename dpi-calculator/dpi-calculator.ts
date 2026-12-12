import { PAPERBACK_TRIMS } from '../spineCalc'
import { CUSTOM_PRINT_BOUNDS, calculateEffectiveDpi, workbenchTrimForDpiId } from '../dpiCalc'
import type { DpiResult } from '../dpiCalc'

const trimSelect = document.getElementById('dc-trim') as HTMLSelectElement
const customRow = document.getElementById('dc-custom-row') as HTMLElement
const customWInput = document.getElementById('dc-custom-w') as HTMLInputElement
const customHInput = document.getElementById('dc-custom-h') as HTMLInputElement
const bleedSelect = document.getElementById('dc-bleed') as HTMLSelectElement
const pxWInput = document.getElementById('dc-px-w') as HTMLInputElement
const pxHInput = document.getElementById('dc-px-h') as HTMLInputElement
const fileInput = document.getElementById('dc-file') as HTMLInputElement
const fileStatus = document.getElementById('dc-file-status') as HTMLElement

const alertBox = document.getElementById('dc-alert') as HTMLDivElement
const outDpi = document.getElementById('dc-out-dpi') as HTMLElement
const outDpiSub = document.getElementById('dc-out-dpi-sub') as HTMLElement
const outVerdict = document.getElementById('dc-out-verdict') as HTMLElement
const outVerdictSub = document.getElementById('dc-out-verdict-sub') as HTMLElement
const outTarget = document.getElementById('dc-out-target') as HTMLElement
const outTargetSub = document.getElementById('dc-out-target-sub') as HTMLElement
const outMax = document.getElementById('dc-out-max') as HTMLElement
const outMaxSub = document.getElementById('dc-out-max-sub') as HTMLElement

const copyTargetBtn = document.getElementById('dc-copy-target') as HTMLButtonElement
const wbLink = document.getElementById('dc-wb-link') as HTMLAnchorElement
const gaugeWrap = document.getElementById('dc-gauge-wrap') as HTMLElement

let lastCopyText = ''

function parseStrictPositiveInt(el: HTMLInputElement): number {
  const raw = el.value.trim()
  if (!/^\d+$/.test(raw)) return Number.NaN
  const n = el.valueAsNumber
  if (!Number.isInteger(n) || n < 1) return Number.NaN
  return n
}

function parseStrictPositiveFloat(el: HTMLInputElement): number {
  const raw = el.value.trim()
  if (!/^\d+(\.\d+)?$/.test(raw)) return Number.NaN
  const n = el.valueAsNumber
  if (!Number.isFinite(n) || n <= 0) return Number.NaN
  return n
}

function fmtIn(n: number): string {
  return Number(n.toFixed(3)).toString()
}

function fmt2(n: number): string {
  return (Math.round((n + 1e-9) * 100) / 100).toFixed(2)
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'dc-alert is-error' : 'dc-alert'
  alertBox.textContent = msg
}

function disableWb(label: string) {
  wbLink.removeAttribute('href')
  wbLink.setAttribute('aria-disabled', 'true')
  wbLink.classList.add('is-disabled')
  wbLink.textContent = label
}

function enableWb(href: string, label: string) {
  wbLink.setAttribute('href', href)
  wbLink.removeAttribute('aria-disabled')
  wbLink.classList.remove('is-disabled')
  wbLink.textContent = label
}

function clearOutputs(reason: string) {
  outDpi.textContent = '—'
  outDpiSub.textContent = reason
  outVerdict.textContent = '—'
  outVerdictSub.textContent = '—'
  outTarget.textContent = '—'
  outTargetSub.textContent = '—'
  outMax.textContent = '—'
  outMaxSub.textContent = '—'
  lastCopyText = ''
  copyTargetBtn.disabled = true
  disableWb('Enter valid pixel & print dimensions to preview in Workbench')
  gaugeWrap.innerHTML = ''
}

function renderGauge(r: DpiResult) {
  // Visual 0..600 DPI scale: <200 (0-33.3%), 200-300 (33.3-50%), 300-600 (50-100%)
  const clamped = Math.max(0, Math.min(600, r.effectiveDpi))
  const pct = (clamped / 600) * 100
  const pinColor = r.verdict === 'low-res' ? '#b43c25' : r.verdict === 'below-300' ? '#b87a10' : '#193c32'
  gaugeWrap.innerHTML = `
    <div class="dc-gauge-head">
      <span>Effective Print DPI Scale (0 – 600+ DPI)</span>
      <strong style="color:${pinColor};">${r.effectiveDpi.toFixed(1)} DPI</strong>
    </div>
    <div class="dc-gauge-bar" aria-hidden="true">
      <div class="dc-seg dc-seg-low" style="width:33.33%;"><span>&lt;200 Low Res</span></div>
      <div class="dc-seg dc-seg-mid" style="width:16.67%;"><span>200–299</span></div>
      <div class="dc-seg dc-seg-ok" style="width:50%;"><span>300–600 Recommended</span></div>
      <div class="dc-pin" style="left:${pct.toFixed(2)}%;background:${pinColor};"></div>
    </div>
    <div class="dc-gauge-ticks"><span>0</span><span>200 DPI (KDP low-res)</span><span>300 DPI (Recommended)</span><span>600 DPI</span></div>
  `
}

function render() {
  const trimId = trimSelect.value
  const isCustom = trimId === 'custom'
  customRow.hidden = !isCustom
  const bleed = bleedSelect.value === 'yes'
  const pxW = parseStrictPositiveInt(pxWInput)
  const pxH = parseStrictPositiveInt(pxHInput)

  let trimW = 8.5
  let trimH = 8.5
  const preset = PAPERBACK_TRIMS.find((t) => t.id === trimId)
  if (isCustom) {
    trimW = parseStrictPositiveFloat(customWInput)
    trimH = parseStrictPositiveFloat(customHInput)
  } else if (preset) {
    trimW = preset.widthIn
    trimH = preset.heightIn
  }

  if (!Number.isFinite(trimW) || !Number.isFinite(trimH) ||
    trimW < CUSTOM_PRINT_BOUNDS.minIn || trimW > CUSTOM_PRINT_BOUNDS.maxIn ||
    trimH < CUSTOM_PRINT_BOUNDS.minIn || trimH > CUSTOM_PRINT_BOUNDS.maxIn) {
    setAlert(`Custom placed size must be ${CUSTOM_PRINT_BOUNDS.minIn}–${CUSTOM_PRINT_BOUNDS.maxIn}″ on both width and height (decimals only, no scientific notation).`, true)
    clearOutputs('Waiting for valid printed dimensions')
    return
  }

  if (!Number.isInteger(pxW) || !Number.isInteger(pxH)) {
    setAlert('Enter whole positive integer pixel dimensions (decimals and scientific notation are not accepted).', true)
    clearOutputs('Waiting for valid pixel dimensions')
    return
  }

  const r = calculateEffectiveDpi(pxW, pxH, trimW, trimH, bleed)
  if (!r) {
    setAlert('Unable to calculate DPI for these inputs.', true)
    clearOutputs('Invalid inputs')
    return
  }

  outDpi.textContent = `${r.effectiveDpi.toFixed(1)} DPI`
  outDpiSub.textContent = `Horizontal: ${r.dpiX.toFixed(2)} DPI · Vertical: ${r.dpiY.toFixed(2)} DPI (effective = min of axes on ${fmtIn(r.printedWIn)}″ × ${fmtIn(r.printedHIn)}″)`

  if (r.verdict === 'low-res') {
    outVerdict.textContent = 'Low resolution (<200)'
    outVerdictSub.textContent = 'Official KDP low-resolution zone (<200 DPI). Start from higher-pixel art or print smaller.'
  } else if (r.verdict === 'below-300') {
    outVerdict.textContent = 'Below 300 DPI'
    outVerdictSub.textContent = 'Below KDP’s recommended 300 DPI minimum (not classed as <200 low-res, but softer in print).'
  } else if (r.verdict === 'meets-300') {
    outVerdict.textContent = 'Meets 300 DPI'
    outVerdictSub.textContent = 'Meets KDP’s recommended 300 DPI minimum at this printed size (always confirm in Print Previewer).'
  } else {
    outVerdict.textContent = 'Above 600 DPI'
    outVerdictSub.textContent = 'No set KDP max, but >600 DPI inflates file size (650 MB hard upload cap; 600+ DPI advised only for manga/comic moiré).'
  }

  outTarget.textContent = `${r.target300W} × ${r.target300H} px`
  outTargetSub.textContent = `300 DPI target (rounded up) for ${fmtIn(r.printedWIn)}″ × ${fmtIn(r.printedHIn)}″ (${fmt2(r.printedWMm)} × ${fmt2(r.printedHMm)} mm). Manga/comic 600 DPI: ${r.target600W} × ${r.target600H} px.`
  lastCopyText = `${r.target300W} x ${r.target300H} px`
  copyTargetBtn.disabled = false

  outMax.textContent = `${fmt2(r.maxPrint300WIn)}″ × ${fmt2(r.maxPrint300HIn)}″`
  outMaxSub.textContent = `${fmt2(r.maxPrint300WMm)} × ${fmt2(r.maxPrint300HMm)} mm maximum print size at 300 DPI without upscaling`

  const notes: string[] = []
  if (r.aspectMismatch) {
    notes.push(`Aspect ratio note: your ${r.pxW}×${r.pxH} image ratio differs from the ${fmtIn(r.printedWIn)}″×${fmtIn(r.printedHIn)}″ page by ${r.aspectRatioDiffPct.toFixed(1)}%, so filling the full page requires cropping or stretching.`)
  }
  if (r.verdict === 'below-300' && r.effectiveDpi >= 299) {
    notes.push(`Unrounded precision check: ${r.effectiveDpi.toFixed(2)} DPI is strictly below 300.00 DPI. Round target bleed pixel widths up (e.g., 2588 px, not 2587 px).`)
  }
  setAlert(notes.join(' '), r.verdict === 'low-res')

  const base = wbLink.dataset.base || '../'
  const wbTrim = !isCustom ? workbenchTrimForDpiId(trimId) : undefined
  if (wbTrim) {
    enableWb(
      `${base}?trim=${wbTrim}&view=right&bleed=${r.bleed ? '1' : '0'}#workbench`,
      `Inspect ${trimW}×${trimH} Page Overlay & Download 300 DPI PNG in Workbench →`,
    )
  } else {
    disableWb('Workbench PNG overlay supports 6 preset trims (6×9, 7×10, 8×10, 8.25×6, 8.5×8.5, 8.5×11)')
  }

  renderGauge(r)
}

for (const el of [trimSelect, customWInput, customHInput, bleedSelect, pxWInput, pxHInput]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (!file) return
  const objUrl = URL.createObjectURL(file)
  const img = new Image()
  img.onload = () => {
    URL.revokeObjectURL(objUrl)
    pxWInput.value = String(img.naturalWidth)
    pxHInput.value = String(img.naturalHeight)
    fileStatus.textContent = `Read locally (0 bytes uploaded): ${img.naturalWidth} × ${img.naturalHeight} px`
    render()
  }
  img.onerror = () => {
    URL.revokeObjectURL(objUrl)
    fileStatus.textContent = 'Could not read image dimensions from that file.'
  }
  img.src = objUrl
})

copyTargetBtn.addEventListener('click', async () => {
  if (!lastCopyText) return
  try {
    await navigator.clipboard.writeText(lastCopyText)
    const orig = copyTargetBtn.textContent
    copyTargetBtn.textContent = 'Copied!'
    setTimeout(() => { copyTargetBtn.textContent = orig }, 1400)
  } catch {}
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-dc-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.dcPreset
    fileStatus.textContent = 'Optional: choose a local PNG/JPG/WebP to read its exact pixels in-browser (never uploaded).'
    if (p === 'ai-1024') {
      trimSelect.value = '8.5x8.5'; bleedSelect.value = 'yes'; pxWInput.value = '1024'; pxHInput.value = '1024'
    } else if (p === 'sq-300') {
      trimSelect.value = '8.5x8.5'; bleedSelect.value = 'yes'; pxWInput.value = '2588'; pxHInput.value = '2625'
    } else if (p === 'color-300') {
      trimSelect.value = '8.5x11'; bleedSelect.value = 'yes'; pxWInput.value = '2588'; pxHInput.value = '3375'
    } else if (p === 'trade-300') {
      trimSelect.value = '6x9'; bleedSelect.value = 'no'; pxWInput.value = '1800'; pxHInput.value = '2700'
    } else if (p === 'port-246') {
      trimSelect.value = '8x10'; bleedSelect.value = 'yes'; pxWInput.value = '2000'; pxHInput.value = '3000'
    }
    render()
  })
}

render()
