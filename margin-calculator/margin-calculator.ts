import { CUSTOM_TRIM_BOUNDS, PAPERBACK_TRIMS, SPINE_PAPERS } from '../spineCalc'
import type { SpinePaperId } from '../spineCalc'
import {
  HARDCOVER_TRIMS,
  calculateInteriorMargins,
  marginPageLimits,
  workbenchTrimForId,
} from '../marginCalc'
import type { MarginBinding, MarginResult } from '../marginCalc'

const bindingSelect = document.getElementById('mc-binding') as HTMLSelectElement
const trimSelect = document.getElementById('mc-trim') as HTMLSelectElement
const customRow = document.getElementById('mc-custom-row') as HTMLElement
const customWInput = document.getElementById('mc-custom-w') as HTMLInputElement
const customHInput = document.getElementById('mc-custom-h') as HTMLInputElement
const paperSelect = document.getElementById('mc-paper') as HTMLSelectElement
const pagesInput = document.getElementById('mc-pages') as HTMLInputElement
const bleedSelect = document.getElementById('mc-bleed') as HTMLSelectElement

const alertBox = document.getElementById('mc-alert') as HTMLDivElement
const outPage = document.getElementById('mc-out-page') as HTMLElement
const outPageSub = document.getElementById('mc-out-page-sub') as HTMLElement
const outGutter = document.getElementById('mc-out-gutter') as HTMLElement
const outGutterSub = document.getElementById('mc-out-gutter-sub') as HTMLElement
const outOutside = document.getElementById('mc-out-outside') as HTMLElement
const outOutsideSub = document.getElementById('mc-out-outside-sub') as HTMLElement
const outLive = document.getElementById('mc-out-live') as HTMLElement
const outLiveSub = document.getElementById('mc-out-live-sub') as HTMLElement

const copyPxBtn = document.getElementById('mc-copy-px') as HTMLButtonElement
const wbLink = document.getElementById('mc-wb-link') as HTMLAnchorElement
const svgWrap = document.getElementById('mc-svg-wrap') as HTMLElement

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

function syncOptionsForBinding() {
  const binding = bindingSelect.value as MarginBinding
  const hcIds = new Set(HARDCOVER_TRIMS.map((t) => t.id))
  const pbIds = new Set([...PAPERBACK_TRIMS.map((t) => t.id), 'custom'])
  for (const opt of Array.from(trimSelect.options)) {
    const dis = binding === 'hardcover' ? !hcIds.has(opt.value) : !pbIds.has(opt.value)
    opt.disabled = dis
  }
  if (binding === 'hardcover' && !hcIds.has(trimSelect.value)) {
    trimSelect.value = '6x9'
  } else if (binding === 'paperback' && !pbIds.has(trimSelect.value)) {
    trimSelect.value = '6x9'
  }
  for (const opt of Array.from(paperSelect.options)) {
    const dis = binding === 'hardcover' && (opt.value === 'groundwood' || opt.value === 'standard-color')
    opt.disabled = dis
  }
  if (binding === 'hardcover' && (paperSelect.value === 'groundwood' || paperSelect.value === 'standard-color')) {
    paperSelect.value = 'white'
  }
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'mc-alert is-error' : 'mc-alert'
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
  outPage.textContent = '—'
  outPageSub.textContent = reason
  outGutter.textContent = '—'
  outGutterSub.textContent = '—'
  outOutside.textContent = '—'
  outOutsideSub.textContent = '—'
  outLive.textContent = '—'
  outLiveSub.textContent = '—'
  lastCopyText = ''
  copyPxBtn.disabled = true
  disableWb('Enter a valid interior spec to preview in Workbench')
  svgWrap.innerHTML = ''
}

function fmtIn(n: number): string {
  return Number(n.toFixed(3)).toString()
}

function fmtMm(n: number): string {
  return (Math.round((n + 1e-9) * 100) / 100).toFixed(2)
}

function renderSpreadSvg(r: MarginResult) {
  const vbW = 760
  const vbH = 290
  const padX = 56
  const padY = 42
  const maxW = vbW - padX * 2
  const maxH = vbH - padY * 2 - 14
  const spreadWIn = r.pageWIn * 2
  const scale = Math.min(maxW / spreadWIn, maxH / r.pageHIn)

  const pageW = r.pageWIn * scale
  const pageH = r.pageHIn * scale
  const totalW = pageW * 2
  const x0 = (vbW - totalW) / 2
  const y0 = padY + (maxH - pageH) / 2
  const foldX = x0 + pageW

  const bleedPx = r.bleed ? 0.125 * scale : 0
  const gutterPx = r.gutterIn * scale
  const outsidePx = r.outsideIn * scale

  // Left page (verso): outer edge on left, gutter on right (at foldX)
  const leftLiveX = x0 + outsidePx
  const leftLiveY = y0 + outsidePx
  const liveW = r.liveWIn * scale
  const liveH = r.liveHIn * scale

  // Right page (recto): gutter on left (at foldX), outer edge on right
  const rightLiveX = foldX + gutterPx
  const rightLiveY = y0 + outsidePx

  // Trim outline (only distinct when bleed is enabled; 3 outer sides per page, NO bleed at foldX)
  const trimOverlay = r.bleed
    ? `
      <rect x="${(x0 + bleedPx).toFixed(2)}" y="${(y0 + bleedPx).toFixed(2)}" width="${(r.trimWIn * scale).toFixed(2)}" height="${(r.trimHIn * scale).toFixed(2)}" fill="none" stroke="#193c32" stroke-width="1.3" />
      <rect x="${foldX.toFixed(2)}" y="${(y0 + bleedPx).toFixed(2)}" width="${(r.trimWIn * scale).toFixed(2)}" height="${(r.trimHIn * scale).toFixed(2)}" fill="none" stroke="#193c32" stroke-width="1.3" />
    `
    : ''

  svgWrap.innerHTML = `
    <svg viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Proportional two-page interior spread diagram: ${fmtIn(r.pageWIn)} by ${fmtIn(r.pageHIn)} inches per page" style="width:100%;height:auto;display:block;">
      <rect x="${x0.toFixed(2)}" y="${y0.toFixed(2)}" width="${totalW.toFixed(2)}" height="${pageH.toFixed(2)}" fill="${r.bleed ? '#fef9eb' : '#ffffff'}" stroke="${r.bleed ? '#b43c25' : '#193c32'}" stroke-width="1.6" stroke-dasharray="${r.bleed ? '5 4' : 'none'}" />
      <rect x="${(foldX - gutterPx).toFixed(2)}" y="${y0.toFixed(2)}" width="${(gutterPx * 2).toFixed(2)}" height="${pageH.toFixed(2)}" fill="#e5f1eb" />
      ${trimOverlay}
      <rect x="${leftLiveX.toFixed(2)}" y="${leftLiveY.toFixed(2)}" width="${liveW.toFixed(2)}" height="${liveH.toFixed(2)}" fill="#ffffff" stroke="#b87a10" stroke-width="1.4" stroke-dasharray="4 3" />
      <rect x="${rightLiveX.toFixed(2)}" y="${rightLiveY.toFixed(2)}" width="${liveW.toFixed(2)}" height="${liveH.toFixed(2)}" fill="#ffffff" stroke="#b87a10" stroke-width="1.4" stroke-dasharray="4 3" />
      <line x1="${foldX.toFixed(2)}" y1="${(y0 - 6).toFixed(2)}" x2="${foldX.toFixed(2)}" y2="${(y0 + pageH + 6).toFixed(2)}" stroke="#193c32" stroke-width="2" />
      <text x="${(leftLiveX + liveW / 2).toFixed(1)}" y="${(leftLiveY + liveH / 2 - 5).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="11.5" font-weight="700" fill="#193c32">LEFT (EVEN)</text>
      <text x="${(leftLiveX + liveW / 2).toFixed(1)}" y="${(leftLiveY + liveH / 2 + 11).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#52655c">Live ${fmtIn(r.liveWIn)}″ × ${fmtIn(r.liveHIn)}″</text>
      <text x="${(rightLiveX + liveW / 2).toFixed(1)}" y="${(rightLiveY + liveH / 2 - 5).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="11.5" font-weight="700" fill="#193c32">RIGHT (ODD)</text>
      <text x="${(rightLiveX + liveW / 2).toFixed(1)}" y="${(rightLiveY + liveH / 2 + 11).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#52655c">Live ${fmtIn(r.liveWIn)}″ × ${fmtIn(r.liveHIn)}″</text>
      <text x="${foldX.toFixed(1)}" y="${(y0 - 14).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="12" font-weight="700" fill="#193c32">Inside Gutter: ${fmtIn(r.gutterIn)}″ (KDP ${r.gutterKdpMm} mm) each side</text>
    </svg>
    <p class="mc-svg-cap">Single PDF page: <strong>${fmtIn(r.pageWIn)}″ × ${fmtIn(r.pageHIn)}″</strong> (${r.canvasWPx} × ${r.canvasHPx} px @ 300 DPI) · Top/Bottom/Outside ≥ <strong>${fmtIn(r.outsideIn)}″</strong> (KDP table ${r.outsideKdpMm} mm; exact ${fmtMm(r.outsideMm)} mm)${r.bleed ? ' · Dashed red = 3-side outer bleed (+0.125″ W / +0.25″ H)' : ''} · Dashed amber = live safe area.</p>
  `
}

function render() {
  syncOptionsForBinding()
  const binding = bindingSelect.value as MarginBinding
  const trimId = trimSelect.value
  const isCustom = binding === 'paperback' && trimId === 'custom'
  customRow.hidden = !isCustom
  const paperId = paperSelect.value as SpinePaperId
  const bleed = bleedSelect.value === 'yes'
  const pages = parseStrictPositiveInt(pagesInput)

  let trimW = 6
  let trimH = 9
  const pbPreset = PAPERBACK_TRIMS.find((t) => t.id === trimId)
  const hcPreset = HARDCOVER_TRIMS.find((t) => t.id === trimId)
  if (isCustom) {
    trimW = parseStrictPositiveFloat(customWInput)
    trimH = parseStrictPositiveFloat(customHInput)
  } else if (binding === 'hardcover' && hcPreset) {
    trimW = hcPreset.widthIn
    trimH = hcPreset.heightIn
  } else if (pbPreset) {
    trimW = pbPreset.widthIn
    trimH = pbPreset.heightIn
  }

  if (!Number.isFinite(trimW) || !Number.isFinite(trimH) ||
    trimW < CUSTOM_TRIM_BOUNDS.minW || trimW > CUSTOM_TRIM_BOUNDS.maxW ||
    trimH < CUSTOM_TRIM_BOUNDS.minH || trimH > CUSTOM_TRIM_BOUNDS.maxH) {
    setAlert(`Custom paperback trim must be ${CUSTOM_TRIM_BOUNDS.minW}–${CUSTOM_TRIM_BOUNDS.maxW}″ wide and ${CUSTOM_TRIM_BOUNDS.minH}–${CUSTOM_TRIM_BOUNDS.maxH}″ tall (decimals only, no scientific notation).`, true)
    clearOutputs('Waiting for valid trim dimensions')
    return
  }

  if (!Number.isInteger(pages)) {
    setAlert('Enter a whole positive integer page count (decimals and scientific notation are not accepted).', true)
    clearOutputs('Waiting for valid whole-number page count')
    return
  }

  const limits = marginPageLimits(binding, trimId, paperId)
  if (!limits) {
    setAlert('This binding, trim size, and paper combination is not supported on KDP.', true)
    clearOutputs('Unsupported trim & paper combination')
    return
  }

  if (pages < limits.min || pages > limits.max) {
    const paperLabel = SPINE_PAPERS[paperId].label.split(' (')[0]
    setAlert(`For ${binding === 'hardcover' ? 'Case Laminate Hardcover' : 'Paperback'} (${isCustom ? `${trimW}″×${trimH}″` : trimId}) on ${paperLabel}, KDP requires ${limits.min}–${limits.max} pages.`, true)
    clearOutputs(`Page count outside ${limits.min}–${limits.max}p limit`)
    return
  }

  const r = calculateInteriorMargins(binding, trimW, trimH, pages, bleed)
  if (!r) {
    setAlert('Unable to compute margins for these inputs.', true)
    clearOutputs('Invalid inputs')
    return
  }

  outPage.textContent = `${fmtIn(r.pageWIn)}″ × ${fmtIn(r.pageHIn)}″`
  outPageSub.textContent = `${fmtMm(r.pageWMm)} × ${fmtMm(r.pageHMm)} mm · 300 DPI canvas: ${r.canvasWPx} × ${r.canvasHPx} px${r.bleed ? ' (+0.125″ W / +0.25″ H bleed)' : ' (exact trim size)'}`
  lastCopyText = `${r.canvasWPx} x ${r.canvasHPx} px`
  copyPxBtn.disabled = false

  outGutter.textContent = `${fmtIn(r.gutterIn)}″ (KDP ${r.gutterKdpMm} mm)`
  outGutterSub.textContent = `Exact inch conversion: ${fmtMm(r.gutterMm)} mm (use KDP’s ${r.gutterKdpMm} mm minimum if entering mm). ${r.bracketMin}–${r.bracketMax}p bracket · Mirror Margins ON → Inside = ${fmtIn(r.gutterIn)}″, Gutter = 0.`

  outOutside.textContent = `≥ ${fmtIn(r.outsideIn)}″ (KDP ${r.outsideKdpMm} mm)`
  outOutsideSub.textContent = r.bleed
    ? `Exact conversion: ${fmtMm(r.outsideMm)} mm (use KDP’s ${r.outsideKdpMm} mm in mm apps). Measured from bleed PDF edge (= 0.125″ bleed + 0.25″ safe inside trim).`
    : `Exact conversion: ${fmtMm(r.outsideMm)} mm (use KDP’s ${r.outsideKdpMm} mm in mm apps) for no-bleed interiors.`

  outLive.textContent = `${fmtIn(r.liveWIn)}″ × ${fmtIn(r.liveHIn)}″`
  outLiveSub.textContent = `${fmtMm(r.liveWMm)} × ${fmtMm(r.liveHMm)} mm · ${r.liveWPxExact.toFixed(1).replace(/\.0$/, '')} × ${r.liveHPxExact.toFixed(1).replace(/\.0$/, '')} px @ 300 DPI safe area`

  const notes: string[] = []
  if (r.roundedUp) {
    notes.push(`Odd manuscript (${r.enteredPages}p) rounds up to ${r.printedPages} printed pages on double-sided sheets (stays in the ${r.bracketMin}–${r.bracketMax}p gutter tier).`)
  }
  if (binding === 'hardcover') {
    notes.push('KDP publishes no separate hardcover interior margin table; Format Your Hardcover (GKYZRXFBZH2LDXAK) links directly to GVBQ3CMEQW3W2VL6 (75–550p across 5 hardcover trims).')
  }
  setAlert(notes.join(' '), false)

  const base = wbLink.dataset.base || '../'
  const wbTrim = binding === 'paperback' ? workbenchTrimForId(trimId) : undefined
  if (wbTrim) {
    enableWb(
      `${base}?trim=${wbTrim}&view=right&pages=${r.enteredPages}&bleed=${r.bleed ? '1' : '0'}#workbench`,
      `Inspect ${trimW}×${trimH} Interior Overlay & Audit PDF in Workbench →`,
    )
  } else if (binding === 'hardcover') {
    disableWb('Workbench interior overlay currently targets paperback presets (confirm hardcover in KDP Print Previewer)')
  } else {
    disableWb('Workbench interior overlay supports 6 preset trims (6×9, 7×10, 8×10, 8.25×6, 8.5×8.5, 8.5×11)')
  }

  renderSpreadSvg(r)
}

for (const el of [bindingSelect, trimSelect, customWInput, customHInput, paperSelect, pagesInput, bleedSelect]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

copyPxBtn.addEventListener('click', async () => {
  if (!lastCopyText) return
  try {
    await navigator.clipboard.writeText(lastCopyText)
    const orig = copyPxBtn.textContent
    copyPxBtn.textContent = 'Copied!'
    setTimeout(() => { copyPxBtn.textContent = orig }, 1400)
  } catch {}
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mc-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.mcPreset
    bindingSelect.value = 'paperback'
    syncOptionsForBinding()
    if (p === '6x9-300-nobleed') {
      trimSelect.value = '6x9'; paperSelect.value = 'white'; pagesInput.value = '300'; bleedSelect.value = 'no'
    } else if (p === '6x9-301-bleed') {
      trimSelect.value = '6x9'; paperSelect.value = 'white'; pagesInput.value = '301'; bleedSelect.value = 'yes'
    } else if (p === '8.5x8.5-32-bleed') {
      trimSelect.value = '8.5x8.5'; paperSelect.value = 'premium-color'; pagesInput.value = '32'; bleedSelect.value = 'yes'
    } else if (p === '8.5x11-102-bleed') {
      trimSelect.value = '8.5x11'; paperSelect.value = 'white'; pagesInput.value = '102'; bleedSelect.value = 'yes'
    } else if (p === '6x9-701-nobleed') {
      trimSelect.value = '6x9'; paperSelect.value = 'white'; pagesInput.value = '701'; bleedSelect.value = 'no'
    }
    render()
  })
}

render()
