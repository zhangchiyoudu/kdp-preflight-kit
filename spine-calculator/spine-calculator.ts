import {
  CUSTOM_TRIM_BOUNDS,
  PAPERBACK_TRIMS,
  SPINE_PAPERS,
  calculatePaperbackCover,
  pageLimitsForTrim,
} from '../spineCalc'
import type { SpinePaperId, SpineResult } from '../spineCalc'

const trimSelect = document.getElementById('sc-trim') as HTMLSelectElement
const customRow = document.getElementById('sc-custom-row') as HTMLElement
const customWInput = document.getElementById('sc-custom-w') as HTMLInputElement
const customHInput = document.getElementById('sc-custom-h') as HTMLInputElement
const paperSelect = document.getElementById('sc-paper') as HTMLSelectElement
const pagesInput = document.getElementById('sc-pages') as HTMLInputElement

const alertBox = document.getElementById('sc-alert') as HTMLDivElement
const outSpine = document.getElementById('sc-out-spine') as HTMLElement
const outSpineSub = document.getElementById('sc-out-spine-sub') as HTMLElement
const outCover = document.getElementById('sc-out-cover') as HTMLElement
const outCoverSub = document.getElementById('sc-out-cover-sub') as HTMLElement
const outPx = document.getElementById('sc-out-px') as HTMLElement
const outPxSub = document.getElementById('sc-out-px-sub') as HTMLElement
const outSpineText = document.getElementById('sc-out-text') as HTMLElement
const outSpineTextSub = document.getElementById('sc-out-text-sub') as HTMLElement

const copyPxBtn = document.getElementById('sc-copy-px') as HTMLButtonElement
const wbLink = document.getElementById('sc-wb-link') as HTMLAnchorElement
const svgWrap = document.getElementById('sc-svg-wrap') as HTMLElement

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

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'sc-alert is-error' : 'sc-alert'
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
  outSpine.textContent = '—'
  outSpineSub.textContent = reason
  outCover.textContent = '—'
  outCoverSub.textContent = '—'
  outPx.textContent = '—'
  outPxSub.textContent = '—'
  outSpineText.textContent = '—'
  outSpineTextSub.textContent = '—'
  lastCopyText = ''
  copyPxBtn.disabled = true
  disableWb('Enter a valid paperback spec to preview cover in Workbench')
  svgWrap.innerHTML = ''
}

function renderBlueprintSvg(r: SpineResult) {
  const vbW = 760
  const vbH = 260
  const padX = 56
  const padY = 38
  const maxW = vbW - padX * 2
  const maxH = vbH - padY * 2 - 14
  const scale = Math.min(maxW / r.coverWIn, maxH / r.coverHIn)

  const totalW = r.coverWIn * scale
  const totalH = r.coverHIn * scale
  const x0 = (vbW - totalW) / 2
  const y0 = padY + (maxH - totalH) / 2

  const bleedPx = 0.125 * scale
  const panelW = r.trimWIn * scale
  const spineW = r.spineIn * scale
  const trimX = x0 + bleedPx
  const trimY = y0 + bleedPx
  const trimH = totalH - bleedPx * 2
  const spineX = trimX + panelW
  const frontX = spineX + spineW
  const spineCenterX = spineX + spineW / 2
  const spineColor = r.spineTextStatus === 'disallowed' ? '#fdf3f1' : '#e8f4ee'
  const spineStroke = r.spineTextStatus === 'disallowed' ? '#b43c25' : '#193c32'
  const thinHighlight = spineW < 4
    ? `<line x1="${spineCenterX.toFixed(2)}" y1="${trimY.toFixed(1)}" x2="${spineCenterX.toFixed(2)}" y2="${(trimY + trimH).toFixed(1)}" stroke="${spineStroke}" stroke-width="2.4" />`
    : ''

  svgWrap.innerHTML = `
    <svg viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Proportional flat-wrap paperback cover blueprint: ${r.coverWIn.toFixed(4)} by ${r.coverHIn.toFixed(2)} inches" style="width:100%;height:auto;display:block;">
      <rect x="${x0.toFixed(2)}" y="${y0.toFixed(2)}" width="${totalW.toFixed(2)}" height="${totalH.toFixed(2)}" fill="#fef9eb" stroke="#b43c25" stroke-width="1.6" stroke-dasharray="5 4" rx="2" />
      <rect x="${trimX.toFixed(2)}" y="${trimY.toFixed(2)}" width="${panelW.toFixed(2)}" height="${trimH.toFixed(2)}" fill="#ffffff" stroke="#193c32" stroke-width="1.5" />
      <rect x="${spineX.toFixed(2)}" y="${trimY.toFixed(2)}" width="${spineW.toFixed(2)}" height="${trimH.toFixed(2)}" fill="${spineColor}" stroke="${spineStroke}" stroke-width="1.5" />
      <rect x="${frontX.toFixed(2)}" y="${trimY.toFixed(2)}" width="${panelW.toFixed(2)}" height="${trimH.toFixed(2)}" fill="#ffffff" stroke="#193c32" stroke-width="1.5" />
      ${thinHighlight}
      <text x="${(trimX + panelW / 2).toFixed(1)}" y="${(trimY + trimH / 2 - 4).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="12" font-weight="700" fill="#193c32">BACK COVER</text>
      <text x="${(trimX + panelW / 2).toFixed(1)}" y="${(trimY + trimH / 2 + 13).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="11" fill="#52655c">${r.trimWIn}″ × ${r.trimHIn}″</text>
      <text x="${(frontX + panelW / 2).toFixed(1)}" y="${(trimY + trimH / 2 - 4).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="12" font-weight="700" fill="#193c32">FRONT COVER</text>
      <text x="${(frontX + panelW / 2).toFixed(1)}" y="${(trimY + trimH / 2 + 13).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="11" fill="#52655c">${r.trimWIn}″ × ${r.trimHIn}″</text>
      <text x="${(spineX + spineW / 2).toFixed(1)}" y="${(y0 - 11).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="12" font-weight="700" fill="${spineStroke}">Spine ${r.spineIn.toFixed(4)}″ (${r.spineMm.toFixed(2)} mm)</text>
      <text x="${(vbW / 2).toFixed(1)}" y="${(y0 + totalH + 22).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="12" font-weight="700" fill="#193c32">Total full-wrap PDF (incl. 0.125″ outer bleed): ${r.coverWIn.toFixed(4)}″ × ${r.coverHIn.toFixed(2)}″  (${r.canvasWPx} × ${r.canvasHPx} px @ 300 DPI)</text>
    </svg>
  `
}

function render() {
  const trimId = trimSelect.value
  const isCustom = trimId === 'custom'
  customRow.hidden = !isCustom
  const paperId = paperSelect.value as SpinePaperId
  const paper = SPINE_PAPERS[paperId]
  const pages = parseStrictPositiveInt(pagesInput)

  let trimW = 6
  let trimH = 9
  const preset = PAPERBACK_TRIMS.find((t) => t.id === trimId)
  if (isCustom) {
    trimW = parseStrictPositiveFloat(customWInput)
    trimH = parseStrictPositiveFloat(customHInput)
  } else if (preset) {
    trimW = preset.widthIn
    trimH = preset.heightIn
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

  const limits = pageLimitsForTrim(trimId, paperId)
  if (!limits) {
    setAlert(`Standard Color paper is not offered for ${preset?.label || 'this trim size'} on KDP. Choose White, Cream, or Premium Color.`, true)
    clearOutputs('Unavailable trim & paper combination')
    return
  }

  if (pages < limits.min || pages > limits.max) {
    setAlert(`For ${isCustom ? `${trimW}″×${trimH}″` : preset?.label} on ${paper.label.split(' (')[0]}, KDP requires ${limits.min}–${limits.max} pages.`, true)
    clearOutputs(`Page count outside ${limits.min}–${limits.max}p limit`)
    return
  }

  const r = calculatePaperbackCover(trimW, trimH, pages, paperId)
  if (!r) {
    setAlert('Unable to calculate cover dimensions for these inputs.', true)
    clearOutputs('Invalid inputs')
    return
  }

  outSpine.textContent = `${r.spineIn.toFixed(4)}″`
  outSpineSub.textContent = `${r.spineMm.toFixed(2)} mm · ${r.spinePxExact.toFixed(1)} px @ 300 DPI (${r.printedPages} printed pages × ${paper.factorIn}″)`

  outCover.textContent = `${r.coverWIn.toFixed(4)}″ × ${r.coverHIn.toFixed(2)}″`
  outCoverSub.textContent = `${r.coverWMm.toFixed(2)} × ${r.coverHMm.toFixed(2)} mm (includes 0.125″ bleed on all 4 outside edges)`

  outPx.textContent = `${r.canvasWPx} × ${r.canvasHPx} px`
  outPxSub.textContent = `300 DPI canvas (rounded up from exact ${r.coverWPxExact.toFixed(2)} × ${r.coverHPxExact.toFixed(0)} px)`
  lastCopyText = `${r.canvasWPx} x ${r.canvasHPx} px`
  copyPxBtn.disabled = false

  if (r.spineTextStatus === 'disallowed') {
    outSpineText.textContent = 'No spine text'
    outSpineTextSub.textContent = `Under 79 pages (${r.enteredPages}p): KDP rejects spine text on thin paperbacks.`
  } else if (r.spineTextStatus === 'boundary-79') {
    outSpineText.textContent = '79p boundary'
    outSpineTextSub.textContent = `KDP wording varies at 79p (rounds to 80 printed pages; Cover Creator requires 80p). Keep ≥ 0.0625″ (1.6 mm) clear each side.`
  } else {
    outSpineText.textContent = 'Spine text OK'
    outSpineTextSub.textContent = `Keep ≥ 0.0625″ (1.6 mm) from each fold → max text height/width across spine: ${r.spineSafeTextWidthIn.toFixed(4)}″ (${(r.spineSafeTextWidthIn * 25.4).toFixed(2)} mm).`
  }

  const notes: string[] = []
  if (r.roundedUp) {
    notes.push(`Odd manuscript (${r.enteredPages}p) rounds up to ${r.printedPages} printed pages on double-sided sheets; spine is calculated on ${r.printedPages}p.`)
  }
  if (r.altSpineIn !== undefined && r.altDeltaIn !== undefined && r.altDeltaMm !== undefined) {
    notes.push(`Official KDP discrepancy note: G201953020 lists Standard Color at 0.002252″/p (used above), while G201857950 lists a single generic Color factor of 0.002347″/p (${r.altSpineIn.toFixed(4)}″ spine, a ${r.altDeltaIn.toFixed(4)}″ / ${r.altDeltaMm.toFixed(2)} mm difference at ${r.printedPages}p). Confirm against KDP’s official Cover Calculator.`)
  }
  if (paperId === 'groundwood') {
    notes.push('Groundwood paper (0.00235″/p per G201857950) is supported in this calculator, but not yet in the Workbench PNG overlay preview.')
  }
  setAlert(notes.join(' '), false)

  const base = wbLink.dataset.base || '../'
  if (preset?.wbTrim && paper.wbPaper) {
    enableWb(
      `${base}?trim=${preset.wbTrim}&view=cover&paper=${paper.wbPaper}&pages=${r.enteredPages}#workbench`,
      `Open ${preset.widthIn}×${preset.heightIn} Cover Overlay & 300 DPI PNG in Workbench →`,
    )
  } else if (paperId === 'groundwood') {
    disableWb('Workbench PNG overlay not yet available for Groundwood paper')
  } else {
    disableWb('Workbench PNG overlay supports 6 preset trims (6×9, 7×10, 8×10, 8.25×6, 8.5×8.5, 8.5×11)')
  }

  renderBlueprintSvg(r)
}

for (const el of [trimSelect, customWInput, customHInput, paperSelect, pagesInput]) {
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

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sc-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.scPreset
    if (p === '6x9-300-white') {
      trimSelect.value = '6x9'; paperSelect.value = 'white'; pagesInput.value = '300'
    } else if (p === '6x9-300-cream') {
      trimSelect.value = '6x9'; paperSelect.value = 'cream'; pagesInput.value = '300'
    } else if (p === '8.5x8.5-32-prem') {
      trimSelect.value = '8.5x8.5'; paperSelect.value = 'premium-color'; pagesInput.value = '32'
    } else if (p === '8.5x11-102-white') {
      trimSelect.value = '8.5x11'; paperSelect.value = 'white'; pagesInput.value = '102'
    } else if (p === '6x9-150-std') {
      trimSelect.value = '6x9'; paperSelect.value = 'standard-color'; pagesInput.value = '150'
    }
    render()
  })
}

function applyUrlParams() {
  const sp = new URLSearchParams(window.location.search)
  const qTrim = sp.get('trim')?.trim() || ''
  const qPaper = sp.get('paper')?.trim() || ''
  const qPages = sp.get('pages')?.trim() || ''
  if (!qTrim && !qPaper && !qPages) return

  const validTrim = PAPERBACK_TRIMS.some((t) => t.id === qTrim) ? qTrim : null
  const validPaper = Object.prototype.hasOwnProperty.call(SPINE_PAPERS, qPaper) ? (qPaper as SpinePaperId) : null
  const nextTrim = validTrim ?? trimSelect.value
  const nextPaper = validPaper ?? (paperSelect.value as SpinePaperId)
  const limits = pageLimitsForTrim(nextTrim, nextPaper)
  if (!limits) return

  if (validTrim) trimSelect.value = validTrim
  if (validPaper) paperSelect.value = validPaper
  if (/^\d+$/.test(qPages) && qPages.length <= 4) {
    const n = Number(qPages)
    if (Number.isInteger(n) && n >= limits.min && n <= limits.max) {
      pagesInput.value = String(n)
    }
  }
}

applyUrlParams()
render()
