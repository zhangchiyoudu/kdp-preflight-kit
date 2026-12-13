import {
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

function clearLocalFileState(resetInput = true) {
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

function renderRatioSvg(widthPx: number, heightPx: number, ratioDisplay: string, meetsMinRatio: boolean) {
  if (!svgWrap) return
  const svgW = 540
  const svgH = 210
  // Draw target 1.6:1 box on left, user's box overlaid from same bottom-left anchor
  const maxBoxH = 152
  const maxBoxW = 140
  const idealH = maxBoxH
  const idealW = idealH / 1.6 // 95 px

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
      <text class="ec-svg-right" x="${labelX}" y="156" font-size="12" font-family="system-ui, sans-serif" fill="#44574f">1.6:1 Height at your width: ${Math.round(widthPx * 1.6).toLocaleString()} px</text>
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
      : `Ideal 1.6:1 at ${res.widthPx.toLocaleString()} px wide → ${res.recommendedHeightForWidth.toLocaleString()} px tall`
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

  renderRatioSvg(res.widthPx, res.heightPx, res.ratioDisplay, res.meetsMinRatio)
}

function measureLightBorder(img: HTMLImageElement): number | null {
  try {
    const sampleW = Math.min(320, img.naturalWidth)
    const sampleH = Math.min(512, img.naturalHeight)
    if (sampleW < 16 || sampleH < 16) return null
    const canvas = document.createElement('canvas')
    canvas.width = sampleW
    canvas.height = sampleH
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, sampleW, sampleH)
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data
    const band = 4
    let total = 0
    let light = 0
    for (let y = 0; y < sampleH; y++) {
      for (let x = 0; x < sampleW; x++) {
        if (x < band || x >= sampleW - band || y < band || y >= sampleH - band) {
          const idx = (y * sampleW + x) * 4
          const r = data[idx]
          const g = data[idx + 1]
          const b = data[idx + 2]
          const a = data[idx + 3]
          const lum = a < 20 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b
          total++
          if (lum > 235) light++
        }
      }
    }
    return total > 0 ? light / total : null
  } catch {
    return null
  }
}

async function handleLocalFile(file: File) {
  clearLocalFileState(false)
  const buf = await file.arrayBuffer()
  const parsed = parseLocalCoverBinary(buf, file.name)
  activeFileBytes = parsed.fileSizeBytes
  activeExtMismatch = parsed.extensionMismatch

  if (formatSelect) formatSelect.value = parsed.detectedFormat
  if (sizeMbInput) sizeMbInput.value = (parsed.fileSizeBytes / 1_000_000).toFixed(2)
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
      if (!parsed.widthPx && widthInput) widthInput.value = String(img.naturalWidth)
      if (!parsed.heightPx && heightInput) heightInput.value = String(img.naturalHeight)
      activeLightBorder = measureLightBorder(img)
      if (thumbLg) thumbLg.src = url
      if (thumbSm) thumbSm.src = url
      if (previewCard) previewCard.hidden = false
      if (borderNote) {
        if (activeLightBorder !== null && activeLightBorder >= 0.8) {
          borderNote.textContent = `Light-border alert: ${Math.round(activeLightBorder * 100)}% of outer edge pixels are near-white. Per G200645690, consider adding a 3–4 px medium gray border so the cover stands out on Amazon's white background.`
        } else {
          borderNote.textContent = 'Outer cover edges have visible contrast against Amazon’s white search page background.'
        }
      }
      update()
    }
    img.onerror = () => {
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

// Manual edits detach local file-size/border lock so user can simulate changes freely
;[widthInput, heightInput, formatSelect, sizeMbInput, colorSelect].forEach(el => {
  el?.addEventListener('input', () => {
    activeFileBytes = null
    activeExtMismatch = null
    activeLightBorder = null
    update()
  })
  el?.addEventListener('change', () => {
    activeFileBytes = null
    activeExtMismatch = null
    activeLightBorder = null
    update()
  })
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
