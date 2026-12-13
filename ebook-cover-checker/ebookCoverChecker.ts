import {
  bytesToExactMbInput,
  evaluateEbookCover,
  formatBytesExact,
  parseLocalCoverBinary,
  type CoverColorProfile,
  type CoverFormat,
} from '../ebookCoverCalc'

const DEFAULT_COPY_LABEL = 'Copy Audit Summary'

interface PresetConfig {
  label: string
  width: number
  height: number
  format: CoverFormat
  sizeMb: string
  color: CoverColorProfile
}

const PRESETS: Record<string, PresetConfig> = {
  ideal: { label: 'Ideal KDP (1600×2560 JPG · RGB)', width: 1600, height: 2560, format: 'jpeg', sizeMb: '2.4', color: 'rgb' },
  minimum: { label: 'Minimum Floor (625×1000 JPG)', width: 625, height: 1000, format: 'jpeg', sizeMb: '0.4', color: 'rgb' },
  canvaPng: { label: 'Canva PNG Trap (1600×2560 PNG)', width: 1600, height: 2560, format: 'png', sizeMb: '4.8', color: 'rgb' },
  ratioCmyk: { label: 'Ratio & CMYK Trap (1600×2000)', width: 1600, height: 2000, format: 'jpeg', sizeMb: '8.5', color: 'cmyk' },
  oversized: { label: 'Oversized Trap (6500×10400 · 52 MB)', width: 6500, height: 10400, format: 'tiff', sizeMb: '52', color: 'rgb' },
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null

const widthInput = $<HTMLInputElement>('ec-width')
const heightInput = $<HTMLInputElement>('ec-height')
const formatSelect = $<HTMLSelectElement>('ec-format')
const sizeMbInput = $<HTMLInputElement>('ec-size-mb')
const colorSelect = $<HTMLSelectElement>('ec-color')
const fileInput = $<HTMLInputElement>('ec-file')
const fileStatus = $<HTMLSpanElement>('ec-file-status')
const clearFileBtn = $<HTMLButtonElement>('ec-file-clear')

const errorBox = $<HTMLDivElement>('ec-error')
const resultsWrap = $<HTMLDivElement>('ec-results-wrap')
const verdictBadge = $<HTMLSpanElement>('ec-verdict-badge')
const verdictTitle = $<HTMLDivElement>('ec-verdict-title')
const verdictSub = $<HTMLDivElement>('ec-verdict-sub')
const ratioVal = $<HTMLDivElement>('ec-ratio-val')
const ratioSub = $<HTMLDivElement>('ec-ratio-sub')
const checklistEl = $<HTMLUListElement>('ec-checklist')
const svgWrap = $<HTMLDivElement>('ec-svg-wrap')
const copyBtn = $<HTMLButtonElement>('ec-copy-btn')

const previewCard = $<HTMLDivElement>('ec-preview-card')
const thumbLg = $<HTMLImageElement>('ec-thumb-lg')
const thumbSm = $<HTMLImageElement>('ec-thumb-sm')
const einkToggle = $<HTMLInputElement>('ec-eink-toggle')
const borderNote = $<HTMLParagraphElement>('ec-border-note')

let activeFileBytes: number | null = null
let activeLightBorder: number | null = null
let activeExtMismatch: string | null = null
let activeObjectUrl: string | null = null
let latestSummary = ''
let copyTimer: number | null = null
/** Monotonic token so any in-flight File.arrayBuffer() or Image decode is discarded if preset/clear/new file occurs */
let fileLoadSeq = 0

function clearLocalFileState(resetInput = true) {
  fileLoadSeq++
  activeFileBytes = null
  activeLightBorder = null
  activeExtMismatch = null
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl)
    activeObjectUrl = null
  }
  if (resetInput && fileInput) fileInput.value = ''
  if (fileStatus) fileStatus.textContent = 'Optional: drop or pick a local JPG/TIFF/PNG — inspected 100% in your browser (0 uploads).'
  if (clearFileBtn) clearFileBtn.hidden = true
  if (previewCard) previewCard.hidden = true
  if (thumbLg) thumbLg.removeAttribute('src')
  if (thumbSm) thumbSm.removeAttribute('src')
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function renderRatioSvg(
  widthPx: number,
  heightPx: number,
  ratioDisplay: string,
  meetsMinRatio: boolean,
  recommendedHeightForWidth: number,
) {
  if (!svgWrap) return
  const svgW = 540
  const svgH = 210
  const maxBoxH = 152
  const maxBoxW = 140
  const idealH = maxBoxH
  const idealW = idealH / 1.6

  const userRatio = heightPx / widthPx
  let drawW = idealW
  let drawH = drawW * userRatio
  if (drawH > maxBoxH) {
    drawH = maxBoxH
    drawW = drawH / userRatio
  }
  if (drawW > maxBoxW) {
    drawW = maxBoxW
    drawH = drawW * userRatio
  }

  const anchorX = 34
  const anchorY = 182
  const userX = anchorX
  const userY = anchorY - drawH
  const idealX = anchorX
  const idealY = anchorY - idealH
  const strokeColor = meetsMinRatio ? '#195740' : '#a8421b'
  const fillColor = meetsMinRatio ? 'rgba(25,87,64,0.12)' : 'rgba(168,66,27,0.12)'
  const labelX = Math.max(anchorX + Math.max(idealW, drawW) + 22, 198)

  svgWrap.innerHTML = `
    <svg id="ec-ratio-svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" role="img" aria-label="Visual comparison of your cover aspect ratio ${escapeHtml(ratioDisplay)} against KDP ideal 1.6:1">
      <rect x="0" y="0" width="${svgW}" height="${svgH}" rx="10" fill="#faf8f1" stroke="#dcd4c3" />
      <rect x="${idealX.toFixed(1)}" y="${idealY.toFixed(1)}" width="${idealW.toFixed(1)}" height="${idealH.toFixed(1)}" fill="none" stroke="#8a7e67" stroke-width="1.8" stroke-dasharray="5 4" rx="3" />
      <rect x="${userX.toFixed(1)}" y="${userY.toFixed(1)}" width="${drawW.toFixed(1)}" height="${drawH.toFixed(1)}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="2.2" rx="3" />
      <text x="${anchorX}" y="200" font-size="11" font-family="system-ui, sans-serif" fill="#4f5f58">Dashed: Ideal 1.6:1 (1600×2560)</text>
      <text class="ec-svg-right" x="${labelX}" y="54" font-size="13" font-weight="700" font-family="system-ui, sans-serif" fill="#193c32">Your Cover: ${widthPx.toLocaleString()} × ${heightPx.toLocaleString()} px</text>
      <text class="ec-svg-right" x="${labelX}" y="80" font-size="12.5" font-weight="600" font-family="system-ui, sans-serif" fill="${strokeColor}">Aspect Ratio: ${escapeHtml(ratioDisplay)} (${meetsMinRatio ? 'Meets ≥1.6:1 ideal' : 'Below 1.6:1 ideal'})</text>
      <text class="ec-svg-right" x="${labelX}" y="108" font-size="12" font-family="system-ui, sans-serif" fill="#44574f">KDP Ideal Target: 1,600 × 2,560 px (1.600:1)</text>
      <text class="ec-svg-right" x="${labelX}" y="132" font-size="12" font-family="system-ui, sans-serif" fill="#44574f">Minimum: 625 × 1,000 px · Max: 10,000 × 10,000 px</text>
      <text class="ec-svg-right" x="${labelX}" y="156" font-size="12" font-family="system-ui, sans-serif" fill="#44574f">Min ≥1.6:1 height at your width: ${recommendedHeightForWidth.toLocaleString()} px</text>
    </svg>
  `

  // Live DOM getBBox right-edge clip guard
  const svg = document.getElementById('ec-ratio-svg') as SVGSVGElement | null
  if (svg) {
    const texts = svg.querySelectorAll<SVGTextElement>('text.ec-svg-right')
    texts.forEach(t => {
      try {
        const box = t.getBBox()
        const maxRight = svgW - 10
        if (box.x + box.width > maxRight) {
          t.setAttribute('textLength', String(Math.max(80, Math.floor(maxRight - box.x))))
          t.setAttribute('lengthAdjust', 'spacingAndGlyphs')
        }
      } catch {
        // Ignore if detached
      }
    })
  }
}

function update() {
  if (!widthInput || !heightInput || !formatSelect || !sizeMbInput || !colorSelect) return
  const rawW = widthInput.value.trim()
  const rawH = heightInput.value.trim()
  const w = /^\d+$/.test(rawW) ? Number.parseInt(rawW, 10) : Number.NaN
  const h = /^\d+$/.test(rawH) ? Number.parseInt(rawH, 10) : Number.NaN

  const res = evaluateEbookCover({
    widthPx: w,
    heightPx: h,
    format: formatSelect.value as CoverFormat,
    fileSizeBytes: activeFileBytes,
    manualSizeMb: sizeMbInput.value,
    colorProfile: colorSelect.value as CoverColorProfile,
    lightBorderFraction: activeLightBorder,
    extensionMismatch: activeExtMismatch,
  })

  if (!res.valid) {
    if (errorBox) {
      errorBox.hidden = false
      errorBox.textContent = res.error || 'Please check your input values.'
    }
    if (resultsWrap) resultsWrap.hidden = true
    latestSummary = ''
    return
  }

  if (errorBox) errorBox.hidden = true
  if (resultsWrap) resultsWrap.hidden = false
  latestSummary = res.summaryText

  if (verdictBadge) {
    verdictBadge.className = `ec-pill is-${res.overall}`
    verdictBadge.textContent =
      res.overall === 'pass' ? 'PASS · KDP READY' : res.overall === 'warn' ? 'PASS WITH WARNINGS' : 'FAIL · FIX BEFORE UPLOAD'
  }
  if (verdictTitle) {
    verdictTitle.textContent = `${res.widthPx.toLocaleString()} × ${res.heightPx.toLocaleString()} px`
  }
  if (verdictSub) {
    verdictSub.textContent =
      res.overall === 'pass'
        ? 'Meets official KDP eBook cover specs (G200645690).'
        : res.overall === 'warn'
        ? 'Meets hard minimums, but check the yellow warning items below.'
        : 'One or more blocking KDP cover criteria failed — fix red items before upload.'
  }

  if (ratioVal) ratioVal.textContent = res.ratioDisplay
  if (ratioSub) {
    ratioSub.textContent = res.isExactIdealRatio
      ? 'Exact 1.600:1 KDP ideal aspect ratio'
      : res.meetsMinRatio
      ? 'Meets ≥1.6:1 KDP ideal ratio'
      : `Min ≥1.6:1 height at ${res.widthPx.toLocaleString()} px wide → ${res.recommendedHeightForWidth.toLocaleString()} px`
  }

  if (checklistEl) {
    checklistEl.innerHTML = res.checks
      .map(
        c => `
        <li class="ec-check-item is-${c.status}">
          <div class="ec-check-head">
            <span class="ec-status-tag is-${c.status}">${c.status.toUpperCase()}</span>
            <strong>${escapeHtml(c.label)}</strong>
            <span class="ec-check-summary">${escapeHtml(c.summary)}</span>
          </div>
          <p class="ec-check-detail">${escapeHtml(c.detail)}</p>
        </li>`
      )
      .join('')
  }

  renderRatioSvg(res.widthPx, res.heightPx, res.ratioDisplay, res.meetsMinRatio, res.recommendedHeightForWidth)
}

/**
 * Sample the FULL-RESOLUTION outer 4 px perimeter directly (4 lightweight edge strips, zero downscaling)
 * so narrow 4 px white borders on a 1600×2560 (or 10000×10000) cover are never blended away.
 */
function measureLightBorder(img: HTMLImageElement): number | null {
  try {
    const W = img.naturalWidth
    const H = img.naturalHeight
    if (W < 8 || H < 8) return null
    const band = Math.min(4, Math.floor(Math.min(W, H) / 2))
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null

    let total = 0
    let light = 0
    const scanStrip = (sx: number, sy: number, sw: number, sh: number) => {
      if (sw <= 0 || sh <= 0) return
      canvas.width = sw
      canvas.height = sh
      ctx.clearRect(0, 0, sw, sh)
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
      const data = ctx.getImageData(0, 0, sw, sh).data
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3]
        const lum = a < 20 ? 255 : 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
        total++
        if (lum > 235) light++
      }
    }

    // Top, Bottom, Left (between top & bottom), Right (between top & bottom)
    scanStrip(0, 0, W, band)
    scanStrip(0, H - band, W, band)
    scanStrip(0, band, band, H - 2 * band)
    scanStrip(W - band, band, band, H - 2 * band)

    return total > 0 ? light / total : null
  } catch {
    return null
  }
}

async function handleLocalFile(file: File) {
  clearLocalFileState(false)
  const mySeq = ++fileLoadSeq
  const buf = await file.arrayBuffer()
  if (mySeq !== fileLoadSeq) return

  const parsed = parseLocalCoverBinary(buf, file.name)
  activeFileBytes = parsed.fileSizeBytes
  activeExtMismatch = parsed.extensionMismatch

  if (formatSelect) formatSelect.value = parsed.detectedFormat
  if (sizeMbInput) sizeMbInput.value = bytesToExactMbInput(parsed.fileSizeBytes)
  if (colorSelect) colorSelect.value = parsed.colorProfile
  if (parsed.widthPx && widthInput) widthInput.value = String(parsed.widthPx)
  if (parsed.heightPx && heightInput) heightInput.value = String(parsed.heightPx)

  if (fileStatus) {
    fileStatus.textContent = `Inspected locally: ${file.name} · ${formatBytesExact(parsed.fileSizeBytes)} · Detected ${parsed.detectedFormat.toUpperCase()} (0 uploads)`
  }
  if (clearFileBtn) clearFileBtn.hidden = false

  if (parsed.canBrowserPreview) {
    const url = URL.createObjectURL(file)
    activeObjectUrl = url
    const img = new Image()
    img.onload = () => {
      if (mySeq !== fileLoadSeq) {
        URL.revokeObjectURL(url)
        return
      }
      if (!parsed.widthPx && widthInput) widthInput.value = String(img.naturalWidth)
      if (!parsed.heightPx && heightInput) heightInput.value = String(img.naturalHeight)
      activeLightBorder = measureLightBorder(img)
      if (thumbLg) thumbLg.src = url
      if (thumbSm) thumbSm.src = url
      if (previewCard) previewCard.hidden = false
      if (borderNote) {
        if (activeLightBorder !== null && activeLightBorder >= 0.8) {
          borderNote.textContent = `Light-border alert: ${Math.round(activeLightBorder * 100)}% of full-res outer 4 px edge pixels are near-white (tool threshold ≥80%). Per G200645690, consider adding a 3–4 px medium gray border so the cover stands out on Amazon's white background.`
        } else {
          borderNote.textContent = 'Full-resolution outer 4 px edges have visible contrast against Amazon’s white search page background.'
        }
      }
      update()
    }
    img.onerror = () => {
      if (mySeq !== fileLoadSeq) {
        URL.revokeObjectURL(url)
        return
      }
      update()
    }
    img.src = url
  } else {
    update()
  }
}

// Wire preset chips
document.querySelectorAll<HTMLButtonElement>('[data-ec-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    const key = btn.getAttribute('data-ec-preset') || ''
    const p = PRESETS[key]
    if (!p) return
    clearLocalFileState(true)
    if (widthInput) widthInput.value = String(p.width)
    if (heightInput) heightInput.value = String(p.height)
    if (formatSelect) formatSelect.value = p.format
    if (sizeMbInput) sizeMbInput.value = p.sizeMb
    if (colorSelect) colorSelect.value = p.color
    update()
  })
})

// Only unlock activeFileBytes when the user explicitly edits the file size input!
sizeMbInput?.addEventListener('input', () => {
  activeFileBytes = null
  update()
})
sizeMbInput?.addEventListener('change', () => {
  activeFileBytes = null
  update()
})

// Editing format clears extension mismatch; editing dimensions/color keeps exact activeFileBytes intact
formatSelect?.addEventListener('change', () => {
  activeExtMismatch = null
  update()
})
;[widthInput, heightInput, colorSelect].forEach(el => {
  el?.addEventListener('input', () => update())
  el?.addEventListener('change', () => update())
})

fileInput?.addEventListener('change', () => {
  const f = fileInput.files?.[0]
  if (f) void handleLocalFile(f)
})

clearFileBtn?.addEventListener('click', () => {
  clearLocalFileState(true)
  update()
})

einkToggle?.addEventListener('change', () => {
  const gray = Boolean(einkToggle.checked)
  if (thumbLg) thumbLg.style.filter = gray ? 'grayscale(100%) contrast(1.05)' : ''
  if (thumbSm) thumbSm.style.filter = gray ? 'grayscale(100%) contrast(1.05)' : ''
})

copyBtn?.addEventListener('click', async () => {
  if (!latestSummary || !copyBtn) return
  try {
    await navigator.clipboard.writeText(latestSummary)
    copyBtn.textContent = 'Copied Audit Summary ✓'
    if (copyTimer !== null) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => {
      copyBtn.textContent = DEFAULT_COPY_LABEL
      copyTimer = null
    }, 2200)
  } catch {
    copyBtn.textContent = 'Copy Failed'
  }
})

update()
