import { SPINE_PAPERS, type SpinePaperId } from '../spineCalc'
import {
  MAX_CHAPTERS,
  MAX_MATTER_PAGES,
  MAX_WORDS,
  countWordsInText,
  estimateKdpPages,
  formatDuration,
  papersForBinding,
  parseStrictInt,
  trimsForBinding,
  type WordCalcBinding,
  type WordCountEstimateResult,
} from '../wordCountCalc'

const wordsInput = document.getElementById('wc-words') as HTMLInputElement
const bindingSelect = document.getElementById('wc-binding') as HTMLSelectElement
const trimSelect = document.getElementById('wc-trim') as HTMLSelectElement
const paperSelect = document.getElementById('wc-paper') as HTMLSelectElement
const fontSelect = document.getElementById('wc-font') as HTMLSelectElement
const spacingSelect = document.getElementById('wc-spacing') as HTMLSelectElement
const chaptersInput = document.getElementById('wc-chapters') as HTMLInputElement
const matterInput = document.getElementById('wc-matter') as HTMLInputElement
const fileInput = document.getElementById('wc-file') as HTMLInputElement
const fileNote = document.getElementById('wc-file-note') as HTMLElement

const errBox = document.getElementById('wc-error') as HTMLElement
const outPages = document.getElementById('wc-out-pages') as HTMLElement
const outPagesSub = document.getElementById('wc-out-pages-sub') as HTMLElement
const outWpp = document.getElementById('wc-out-wpp') as HTMLElement
const outWppSub = document.getElementById('wc-out-wpp-sub') as HTMLElement
const outTime = document.getElementById('wc-out-time') as HTMLElement
const outTimeSub = document.getElementById('wc-out-time-sub') as HTMLElement
const outKdp = document.getElementById('wc-out-kdp') as HTMLElement
const outKdpSub = document.getElementById('wc-out-kdp-sub') as HTMLElement

const warnBox = document.getElementById('wc-warns') as HTMLElement
const svgHost = document.getElementById('wc-svg-host') as HTMLElement
const svgCap = document.getElementById('wc-svg-cap') as HTMLElement
const copyBtn = document.getElementById('wc-copy') as HTMLButtonElement
const wbLink = document.getElementById('wc-link-wb') as HTMLAnchorElement
const spineLink = document.getElementById('wc-link-spine') as HTMLAnchorElement
const wbNote = document.getElementById('wc-wb-note') as HTMLElement

const DEFAULT_FILE_NOTE = 'Optional: drop or choose a local .txt / .md draft to count words locally (0 uploads).'
let lastSummaryText = ''

function setWbDisabled(label: string, note: string) {
  wbLink.removeAttribute('href')
  wbLink.setAttribute('aria-disabled', 'true')
  wbLink.classList.add('is-disabled')
  wbLink.textContent = label
  wbNote.textContent = note
  wbNote.hidden = !note
}

function setWbEnabled(href: string, label: string, note = '') {
  wbLink.href = href
  wbLink.removeAttribute('aria-disabled')
  wbLink.classList.remove('is-disabled')
  wbLink.textContent = label
  wbNote.textContent = note
  wbNote.hidden = !note
}

function populateSelectors(keepTrim?: string, keepPaper?: string) {
  const binding = bindingSelect.value as WordCalcBinding
  const trims = trimsForBinding(binding)
  trimSelect.replaceChildren()
  for (const t of trims) {
    const opt = document.createElement('option')
    opt.value = t.id
    opt.textContent = `${t.label}${t.isLarge ? ' [Large]' : ''}`
    trimSelect.appendChild(opt)
  }
  trimSelect.value = trims.some((t) => t.id === keepTrim) ? keepTrim! : '6x9'

  const papers = papersForBinding(binding)
  paperSelect.replaceChildren()
  for (const p of papers) {
    const opt = document.createElement('option')
    opt.value = p
    opt.textContent =
      binding === 'hardcover'
        ? SPINE_PAPERS[p].label.replace(/\s*\([^)]+\)/, '')
        : SPINE_PAPERS[p].label
    paperSelect.appendChild(opt)
  }
  paperSelect.value = papers.includes(keepPaper as SpinePaperId) ? keepPaper! : 'cream'
}

function renderSvgChart(res: WordCountEstimateResult) {
  const bars = res.comparisonBars
  const maxPages = Math.max(...bars.map((b) => (res.binding === 'paperback' ? b.evenPages : b.pages)), 1)
  const labels = bars.map((b) => `${b.shortLabel}″`)
  const maxLabelChars = Math.max(...labels.map((s) => s.length), 6)
  const padL = Math.max(82, maxLabelChars * 8.5 + 22)
  const padR = 112
  const padT = 26
  const rowH = 34
  const padB = 18
  const W = 640
  const H = padT + bars.length * rowH + padB
  const chartW = W - padL - padR

  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Estimated page count across popular KDP trim sizes')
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
  title.setAttribute('x', String(padL))
  title.setAttribute('y', '17')
  title.setAttribute('fill', '#495d54')
  title.setAttribute('font-size', '11')
  title.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
  title.setAttribute('font-weight', '700')
  title.textContent = `ESTIMATED PAGES BY KDP TRIM (${res.words.toLocaleString('en-US')} WORDS · ${fontSelect.value} PT)`
  svg.appendChild(title)

  bars.forEach((b, i) => {
    const val = res.binding === 'paperback' ? b.evenPages : b.pages
    const y = padT + i * rowH
    const barW = Math.max(8, Math.round((val / maxPages) * chartW))

    const lbl = document.createElementNS(ns, 'text')
    lbl.setAttribute('x', String(padL - 10))
    lbl.setAttribute('y', String(y + 20))
    lbl.setAttribute('text-anchor', 'end')
    lbl.setAttribute('fill', b.isSelected ? '#193c32' : '#495d54')
    lbl.setAttribute('font-size', '12.5')
    lbl.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
    lbl.setAttribute('font-weight', b.isSelected ? '800' : '600')
    lbl.textContent = `${b.shortLabel}″`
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
    rect.setAttribute('fill', !b.fitsKdp ? '#aa4b31' : b.isSelected ? '#193c32' : '#6f8f82')
    svg.appendChild(rect)

    const valTxt = document.createElementNS(ns, 'text')
    valTxt.setAttribute('x', String(padL + chartW + 10))
    valTxt.setAttribute('y', String(y + 20))
    valTxt.setAttribute('fill', !b.fitsKdp ? '#aa4b31' : '#193c32')
    valTxt.setAttribute('font-size', '12')
    valTxt.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
    valTxt.setAttribute('font-weight', b.isSelected ? '800' : '700')
    valTxt.textContent = `${val}p${b.isSelected ? ' ★' : ''}${!b.fitsKdp ? ' !' : ''}`
    svg.appendChild(valTxt)
  })

  svgHost.replaceChildren(svg)
  const bindingLabel = res.binding === 'hardcover' ? 'Case Laminate Hardcover (5 official trims)' : 'Paperback'
  svgCap.textContent = `${bindingLabel} · Dark green = selected trim (${res.trim.label}); terracotta with "!" = outside KDP’s ${res.limits.min}–${res.limits.max}p limit for this paper stock.`
}

function render() {
  const words = parseStrictInt(wordsInput.value, 1, MAX_WORDS)
  const chapters = parseStrictInt(chaptersInput.value, 0, MAX_CHAPTERS)
  const matter = parseStrictInt(matterInput.value, 0, MAX_MATTER_PAGES)

  const errs: string[] = []
  if (words === null) errs.push(`Enter a whole-number word count between 1 and ${MAX_WORDS.toLocaleString('en-US')} (no decimals or scientific notation).`)
  if (chapters === null) errs.push(`Enter a whole-number chapter count between 0 and ${MAX_CHAPTERS}.`)
  if (matter === null) errs.push(`Enter front + back matter pages between 0 and ${MAX_MATTER_PAGES}.`)

  if (errs.length > 0) {
    errBox.hidden = false
    errBox.textContent = errs.join(' ')
    outPages.textContent = '—'
    outPagesSub.textContent = 'Fix input error above to calculate.'
    outWpp.textContent = '—'
    outWppSub.textContent = ''
    outTime.textContent = '—'
    outTimeSub.textContent = ''
    outKdp.textContent = '—'
    outKdpSub.textContent = ''
    warnBox.hidden = true
    svgHost.replaceChildren()
    svgCap.textContent = ''
    lastSummaryText = ''
    setWbDisabled('Cover Preview Disabled (Fix Input)', 'Enter valid whole numbers above before opening a cover preview.')
    spineLink.href = `${wbLink.dataset.base || '../'}spine-calculator/`
    return
  }

  errBox.hidden = true
  const binding = bindingSelect.value as WordCalcBinding
  const res = estimateKdpPages({
    words: words!,
    trimId: trimSelect.value,
    binding,
    paper: paperSelect.value as SpinePaperId,
    fontSizePt: Number(fontSelect.value),
    lineSpacing: Number(spacingSelect.value),
    chapters: chapters!,
    frontBackPages: matter!,
  })

  outPages.textContent = `~${res.kdpPrintedPages} pages`
  outPagesSub.textContent =
    binding === 'paperback'
      ? `Est. range ${res.lowPages}–${res.highPages}p (body ${res.bodyPages}p + ${res.chapterPadPages}p ch. pad + ${res.frontBackPages}p matter; rounded to even).`
      : `Est. range ${res.lowPages}–${res.highPages}p (body ${res.bodyPages}p + ${res.chapterPadPages}p ch. pad + ${res.frontBackPages}p matter).`

  outWpp.textContent = `~${res.wordsPerPage} w/p`
  outWppSub.textContent = `${res.trim.label} at ${fontSelect.value} pt / ${spacingSelect.value}× spacing · KDP min gutter ${res.gutter.tierLabel}.`

  outTime.textContent = formatDuration(res.readMinutes250)
  outTimeSub.textContent = `Silent reading (~250 WPM) · Audiobook ~${formatDuration(res.audioMinutes150)} (~150 WPM).`

  if (res.status === 'ok') {
    const spineStr =
      res.spineWidthIn !== null
        ? `Est. spine ~${res.spineWidthIn.toFixed(3)}″ (${(res.spineWidthIn * 25.4).toFixed(1)} mm) · ${res.spineTextEligible ? 'Spine text OK (≥79p)' : 'No spine text (<79p)'}.`
        : 'Fits KDP Hardcover 75–550p range (KDP publishes no public hardcover spine formula).'
    outKdp.textContent = `Fits KDP (${res.limits.min}–${res.limits.max}p)`
    outKdpSub.textContent = spineStr
  } else {
    outKdp.textContent = res.status === 'below-min' ? `Below ${res.limits.min}p min` : res.status === 'above-max' ? `Over ${res.limits.max}p max` : 'Unsupported'
    outKdpSub.textContent = `Official limit for ${res.trim.label} is ${res.limits.min}–${res.limits.max} pages.`
  }

  if (res.warnings.length > 0) {
    warnBox.hidden = false
    warnBox.className = res.status === 'ok' ? 'wc-alert' : 'wc-alert is-error'
    const ul = document.createElement('ul')
    for (const w of res.warnings) {
      const li = document.createElement('li')
      li.textContent = w
      ul.appendChild(li)
    }
    warnBox.replaceChildren(ul)
  } else {
    warnBox.hidden = true
    warnBox.replaceChildren()
  }

  // Strict Workbench cover deep-link: never silently substitute mismatched trim, paper, or out-of-range page counts
  const baseUrl = wbLink.dataset.base || '../'
  if (binding === 'paperback' && res.status === 'ok') {
    spineLink.href = `${baseUrl}spine-calculator/?trim=${encodeURIComponent(res.trim.id)}&paper=${encodeURIComponent(res.paper)}&pages=${res.kdpPrintedPages}`
  } else {
    spineLink.href = `${baseUrl}spine-calculator/`
  }
  if (res.status !== 'ok') {
    setWbDisabled(
      'Cover Preview Disabled (Out of KDP Limit)',
      `Estimated ${res.kdpPrintedPages}p is outside KDP’s ${res.limits.min}–${res.limits.max}p range for ${res.trim.label} — adjust trim, font, or word count first.`
    )
  } else if (binding === 'hardcover') {
    if (res.kdpPrintedPages < 76) {
      setWbDisabled(
        'Cover Preview Requires ≥76p Hardcover',
        'KDP Print Options lists 75p minimum for Hardcover, but KDP’s Cover Calculator and Workbench templates start at 76p.'
      )
    } else if (res.trim.hcWbTrim && (res.paper === 'white' || res.paper === 'cream' || res.paper === 'premium-color')) {
      setWbEnabled(
        `${baseUrl}?binding=hardcover&trim=${res.trim.hcWbTrim}&paper=${res.paper}&pages=${res.kdpPrintedPages}#workbench`,
        `Preview Hardcover Cover (${res.kdpPrintedPages}p) →`
      )
    } else {
      setWbDisabled(
        'Cover Preview Unavailable for Selection',
        'Verify this hardcover configuration directly in KDP’s official Cover Calculator.'
      )
    }
  } else if (res.trim.pbWbTrim && res.paper !== 'groundwood') {
    setWbEnabled(
      `${baseUrl}?trim=${res.trim.pbWbTrim}&view=cover&paper=${res.paper}&pages=${res.kdpPrintedPages}#workbench`,
      `Preview ${res.trim.shortLabel}″ Cover (${res.kdpPrintedPages}p) →`
    )
  } else {
    const reason =
      res.paper === 'groundwood'
        ? 'Workbench cover presets do not include Groundwood paper — use the Spine Calculator for exact Groundwood (0.00235″/p) full-wrap cover math.'
        : `Workbench cover presets cover 6 flagship trims; use the Spine Calculator for exact ${res.trim.label} (${res.kdpPrintedPages}p) full-wrap cover math.`
    const spineHref = `${baseUrl}spine-calculator/?trim=${encodeURIComponent(res.trim.id)}&paper=${encodeURIComponent(res.paper)}&pages=${res.kdpPrintedPages}`
    setWbEnabled(spineHref, `Open Spine Calculator (${res.trim.shortLabel}″ · ${res.kdpPrintedPages}p) →`, reason)
  }

  lastSummaryText = [
    `KDP Word Count Estimate (${res.words.toLocaleString('en-US')} words, ${res.trim.label}, ${binding})`,
    `Estimated print pages: ~${res.kdpPrintedPages}p (typical range ${res.lowPages}-${res.highPages}p, ~${res.wordsPerPage} words/page)`,
    `Reading time: ~${formatDuration(res.readMinutes250)} silent (250 WPM) | ~${formatDuration(res.audioMinutes150)} audiobook (150 WPM)`,
    `KDP min inside gutter: ${res.gutter.tierLabel} | Official page limits: ${res.limits.min}-${res.limits.max}p`,
    res.spineWidthIn !== null ? `Est. paperback spine: ~${res.spineWidthIn.toFixed(3)} in (${(res.spineWidthIn * 25.4).toFixed(1)} mm)` : 'Hardcover spine: verify in KDP Cover Calculator',
  ].join('\n')

  renderSvgChart(res)
}

bindingSelect.addEventListener('change', () => {
  populateSelectors(trimSelect.value, paperSelect.value)
  render()
})
wordsInput.addEventListener('input', () => {
  if (fileInput.value) {
    fileInput.value = ''
    fileNote.textContent = DEFAULT_FILE_NOTE
  }
  render()
})
for (const el of [trimSelect, paperSelect, fontSelect, spacingSelect, chaptersInput, matterInput]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

fileInput.addEventListener('change', async () => {
  const f = fileInput.files?.[0]
  if (!f) return
  if (f.size === 0) {
    fileNote.textContent = 'Selected file is empty (0 bytes).'
    return
  }
  if (f.size > 25 * 1024 * 1024) {
    fileNote.textContent = 'File exceeds 25 MB local text limit — paste or enter your word count manually.'
    return
  }
  try {
    const txt = await f.text()
    const stats = countWordsInText(txt)
    if (stats.words === 0) {
      fileNote.textContent = `Read "${f.name}" locally (0 uploads), but found 0 words.`
      return
    }
    const capped = Math.min(stats.words, MAX_WORDS)
    wordsInput.value = String(capped)
    fileNote.textContent = `Read "${f.name}" locally (0 bytes uploaded): ${stats.words.toLocaleString('en-US')} words (${stats.chars.toLocaleString('en-US')} chars)${stats.words > MAX_WORDS ? ` — capped at ${MAX_WORDS.toLocaleString('en-US')} for calculator` : ''}.`
    render()
  } catch {
    fileNote.textContent = 'Could not read file as plain text (.txt / .md).'
  }
})

const PRESETS: Record<string, { words: number; binding: WordCalcBinding; trim: string; paper: SpinePaperId; font: string; spacing: string; chapters: number; matter: number }> = {
  novel: { words: 80000, binding: 'paperback', trim: '6x9', paper: 'cream', font: '11', spacing: '1.25', chapters: 24, matter: 8 },
  nonfiction: { words: 45000, binding: 'paperback', trim: '6x9', paper: 'white', font: '12', spacing: '1.25', chapters: 12, matter: 10 },
  novella: { words: 20000, binding: 'paperback', trim: '5x8', paper: 'cream', font: '11', spacing: '1.25', chapters: 10, matter: 6 },
  epic: { words: 160000, binding: 'paperback', trim: '6x9', paper: 'cream', font: '10', spacing: '1.15', chapters: 40, matter: 8 },
  hardcover: { words: 70000, binding: 'hardcover', trim: '6x9', paper: 'cream', font: '11', spacing: '1.25', chapters: 20, matter: 10 },
}

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-wc-preset]'))) {
  btn.addEventListener('click', () => {
    const p = PRESETS[btn.dataset.wcPreset || 'novel']
    if (!p) return
    bindingSelect.value = p.binding
    populateSelectors(p.trim, p.paper)
    wordsInput.value = String(p.words)
    fontSelect.value = p.font
    spacingSelect.value = p.spacing
    chaptersInput.value = String(p.chapters)
    matterInput.value = String(p.matter)
    fileInput.value = ''
    fileNote.textContent = DEFAULT_FILE_NOTE
    render()
  })
}

copyBtn.addEventListener('click', async () => {
  if (!lastSummaryText) return
  try {
    await navigator.clipboard.writeText(lastSummaryText)
    const orig = copyBtn.textContent
    copyBtn.textContent = 'Copied!'
    setTimeout(() => { copyBtn.textContent = orig }, 1400)
  } catch {
    copyBtn.textContent = 'Copy failed'
    setTimeout(() => { copyBtn.textContent = 'Copy Estimate Summary' }, 1400)
  }
})

populateSelectors('6x9', 'cream')
render()
