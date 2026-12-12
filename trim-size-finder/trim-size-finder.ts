import type { SpinePaperId } from '../spineCalc'
import {
  TRIM_CATALOG,
  evaluateTrim,
  type EvaluatedTrim,
  type TrimBindingFilter,
} from '../trimFinderData'

const BASE = import.meta.env.BASE_URL

const bindingSelect = document.getElementById('tf-binding') as HTMLSelectElement
const paperSelect = document.getElementById('tf-paper') as HTMLSelectElement
const bleedSelect = document.getElementById('tf-bleed') as HTMLSelectElement
const pagesInput = document.getElementById('tf-pages') as HTMLInputElement
const regularOnlyChk = document.getElementById('tf-regular-only') as HTMLInputElement
const edOnlyChk = document.getElementById('tf-ed-only') as HTMLInputElement
const resetBtn = document.getElementById('tf-reset') as HTMLButtonElement

const alertBox = document.getElementById('tf-alert') as HTMLDivElement
const countEl = document.getElementById('tf-count') as HTMLElement
const gridEl = document.getElementById('tf-grid') as HTMLElement
const emptyEl = document.getElementById('tf-empty') as HTMLElement

function fmtIn(n: number): string {
  return Number(n.toFixed(3)).toString()
}

function fmtMm(n: number): string {
  return (Math.round((n + 1e-9) * 100) / 100).toFixed(2)
}

function parseOptionalStrictPages(el: HTMLInputElement): { valid: boolean; value: number | null } {
  const raw = el.value.trim()
  if (!raw) return { valid: true, value: null }
  if (!/^\d+$/.test(raw)) return { valid: false, value: null }
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 9999) return { valid: false, value: null }
  return { valid: true, value: n }
}

function setAlert(msg: string, isError = false) {
  if (!msg) {
    alertBox.hidden = true
    alertBox.textContent = ''
    return
  }
  alertBox.hidden = false
  alertBox.className = isError ? 'tf-alert is-error' : 'tf-alert'
  alertBox.textContent = msg
}

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag)
  if (className) n.className = className
  if (text !== undefined) n.textContent = text
  return n
}

function matchesPages(ev: EvaluatedTrim, binding: TrimBindingFilter, pages: number): boolean {
  if (binding === 'paperback') {
    return Boolean(ev.pbLimits && pages >= ev.pbLimits.min && pages <= ev.pbLimits.max)
  }
  if (binding === 'hardcover') {
    return Boolean(ev.hcLimits && pages >= ev.hcLimits.min && pages <= ev.hcLimits.max)
  }
  const okPb = Boolean(ev.pbLimits && pages >= ev.pbLimits.min && pages <= ev.pbLimits.max)
  const okHc = Boolean(ev.hcLimits && pages >= ev.hcLimits.min && pages <= ev.hcLimits.max)
  return okPb || okHc
}

function renderCard(
  ev: EvaluatedTrim,
  binding: TrimBindingFilter,
  paperId: SpinePaperId,
  bleed: boolean,
  targetPages: number | null,
) {
  const { item } = ev
  const card = node('article', 'tf-card')

  const top = node('div', 'tf-card-top')
  const titleWrap = node('div')
  titleWrap.appendChild(node('p', 'tf-cat', item.category))
  titleWrap.appendChild(node('h2', undefined, item.label))
  top.appendChild(titleWrap)

  const badges = node('div', 'tf-badges')
  badges.appendChild(
    node('span', item.isLarge ? 'tf-badge is-large' : 'tf-badge is-regular', item.isLarge ? 'Large Trim' : 'Regular Trim'),
  )
  if (item.supportsHardcover) {
    badges.appendChild(node('span', 'tf-badge is-hc', item.supportsPaperback ? 'PB + Hardcover' : 'Hardcover Only'))
  } else {
    badges.appendChild(node('span', 'tf-badge', 'Paperback Only'))
  }
  if (ev.edStatus === 'eligible') {
    badges.appendChild(node('span', 'tf-badge is-ed', 'ED Eligible (PB)'))
  } else if (ev.edStatus === 'not-listed') {
    badges.appendChild(node('span', 'tf-badge', 'ED Not Listed'))
  } else {
    badges.appendChild(node('span', 'tf-badge is-no-ed', 'No Expanded Dist.'))
  }
  top.appendChild(badges)
  card.appendChild(top)

  const specs = node('dl', 'tf-specs')

  const addSpec = (dt: string, dd: string) => {
    const row = node('div', 'tf-spec-row')
    row.appendChild(node('dt', undefined, dt))
    row.appendChild(node('dd', undefined, dd))
    specs.appendChild(row)
  }

  addSpec(
    bleed ? 'PDF page size (with bleed)' : 'PDF page size (no bleed)',
    `${fmtIn(ev.pageWIn)}″ × ${fmtIn(ev.pageHIn)}″ (${fmtMm(ev.pageWMm)} × ${fmtMm(ev.pageHMm)} mm)`,
  )
  addSpec('300 DPI canvas (ceil)', `${ev.px300W} × ${ev.px300H} px`)

  const limitParts: string[] = []
  if (ev.pbLimits && binding !== 'hardcover') {
    const okTag = targetPages !== null && (targetPages < ev.pbLimits.min || targetPages > ev.pbLimits.max) ? ' (out of range)' : ''
    limitParts.push(`PB: ${ev.pbLimits.min}–${ev.pbLimits.max}p${okTag}`)
  }
  if (ev.hcLimits && binding !== 'paperback') {
    const okTag = targetPages !== null && (targetPages < ev.hcLimits.min || targetPages > ev.hcLimits.max) ? ' (out of range)' : ''
    limitParts.push(`HC: ${ev.hcLimits.min}–${ev.hcLimits.max}p†${okTag}`)
  }
  addSpec('Official page limits', limitParts.join(' · '))
  card.appendChild(specs)

  if (item.footnote) {
    card.appendChild(node('p', 'tf-footnote', item.footnote))
  }

  const actions = node('div', 'tf-actions')
  const copyBtn = node('button', 'tf-copy-btn', `Copy ${ev.px300W} × ${ev.px300H} px`)
  copyBtn.type = 'button'
  const copyText = `${ev.px300W} x ${ev.px300H} px`
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copyText)
      const orig = copyBtn.textContent
      copyBtn.textContent = 'Copied!'
      setTimeout(() => { copyBtn.textContent = orig }, 1200)
    } catch {}
  })
  actions.appendChild(copyBtn)

  const pbWbAllowed =
    binding !== 'hardcover' &&
    Boolean(item.pbWbTrim) &&
    Boolean(ev.pbLimits) &&
    paperId !== 'groundwood' &&
    (targetPages === null || (targetPages >= ev.pbLimits!.min && targetPages <= ev.pbLimits!.max))

  const hcWbAllowed =
    binding !== 'paperback' &&
    Boolean(item.hcWbTrim) &&
    Boolean(ev.hcLimits) &&
    (targetPages === null || (targetPages >= 76 && targetPages <= 550))

  if (pbWbAllowed) {
    const pbPages = targetPages ?? (paperId === 'standard-color' ? 100 : 100)
    const a = node('a', 'tf-wb-link', 'Open PB in Workbench →')
    a.href = `${BASE}?trim=${item.pbWbTrim}&view=right&bleed=${bleed ? '1' : '0'}&paper=${paperId}&pages=${pbPages}#workbench`
    actions.appendChild(a)
  }
  if (hcWbAllowed) {
    const hcPages = targetPages ?? 120
    const a = node('a', 'tf-wb-link', 'Open HC in Workbench →')
    a.href = `${BASE}?binding=hardcover&trim=${item.hcWbTrim}&paper=${paperId}&pages=${hcPages}#workbench`
    actions.appendChild(a)
  }
  if (!pbWbAllowed && !hcWbAllowed) {
    actions.appendChild(
      node(
        'span',
        'tf-wb-note',
        'No Workbench preset for this trim/paper/page combo — use copy px & calculators',
      ),
    )
  }

  const mcLink = node('a', 'tf-sec-link', 'Margins')
  mcLink.href = `${BASE}margin-calculator/`
  const scLink = node('a', 'tf-sec-link', 'Spine')
  scLink.href = `${BASE}spine-calculator/`
  const dcLink = node('a', 'tf-sec-link', '300 DPI')
  dcLink.href = `${BASE}dpi-calculator/`
  actions.append(mcLink, scLink, dcLink)
  card.appendChild(actions)

  return card
}

function render() {
  const binding = bindingSelect.value as TrimBindingFilter
  const paperId = paperSelect.value as SpinePaperId
  const bleed = bleedSelect.value === 'yes'
  const regularOnly = regularOnlyChk.checked
  const edOnly = edOnlyChk.checked
  const parsedPages = parseOptionalStrictPages(pagesInput)

  gridEl.replaceChildren()
  emptyEl.hidden = true

  if (!parsedPages.valid) {
    setAlert('Enter a whole positive integer page count (24–828), or leave blank to view all trims. Decimals and scientific notation are not accepted.', true)
    countEl.textContent = 'Waiting for valid page count'
    return
  }

  const notes: string[] = []
  if (binding === 'hardcover' && (paperId === 'groundwood' || paperId === 'standard-color')) {
    notes.push('KDP Case Laminate Hardcover supports B&W White, B&W Cream, and Premium Color only (Groundwood and Standard Color are Paperback-only).')
  }
  if (binding === 'hardcover' && edOnly) {
    notes.push('KDP Hardcovers are not eligible for Expanded Distribution (Paperbacks only).')
  }
  if (parsedPages.value !== null && parsedPages.value < 24) {
    notes.push('KDP minimum paperback page count is 24 pages (72 pages for Standard Color; 75 pages for Hardcover, 76 in live Cover Calculator).')
  }
  setAlert(notes.join(' '), false)

  const matches: EvaluatedTrim[] = []
  for (const item of TRIM_CATALOG) {
    const ev = evaluateTrim(item, binding, paperId, bleed)
    if (!ev) continue
    if (regularOnly && item.isLarge) continue
    if (edOnly && ev.edStatus !== 'eligible') continue
    if (parsedPages.value !== null && !matchesPages(ev, binding, parsedPages.value)) continue
    matches.push(ev)
  }

  countEl.textContent = `Showing ${matches.length} of ${TRIM_CATALOG.length} standard KDP trims`
  if (matches.length === 0) {
    emptyEl.hidden = false
    return
  }

  for (const ev of matches) {
    gridEl.appendChild(renderCard(ev, binding, paperId, bleed, parsedPages.value))
  }
}

for (const el of [bindingSelect, paperSelect, bleedSelect, pagesInput, regularOnlyChk, edOnlyChk]) {
  el.addEventListener('input', render)
  el.addEventListener('change', render)
}

resetBtn.addEventListener('click', () => {
  bindingSelect.value = 'all'
  paperSelect.value = 'white'
  bleedSelect.value = 'yes'
  pagesInput.value = ''
  regularOnlyChk.checked = false
  edOnlyChk.checked = false
  render()
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tf-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.tfPreset
    bindingSelect.value = 'all'
    paperSelect.value = 'white'
    bleedSelect.value = 'yes'
    pagesInput.value = ''
    regularOnlyChk.checked = false
    edOnlyChk.checked = false

    if (p === 'novel-ed') {
      bindingSelect.value = 'paperback'
      paperSelect.value = 'cream'
      bleedSelect.value = 'no'
      pagesInput.value = '300'
      regularOnlyChk.checked = true
      edOnlyChk.checked = true
    } else if (p === 'picture-color') {
      bindingSelect.value = 'paperback'
      paperSelect.value = 'premium-color'
      bleedSelect.value = 'yes'
      pagesInput.value = '32'
      edOnlyChk.checked = true
    } else if (p === 'hardcover-5') {
      bindingSelect.value = 'hardcover'
      paperSelect.value = 'white'
      bleedSelect.value = 'no'
      pagesInput.value = '200'
    } else if (p === 'thick-650') {
      bindingSelect.value = 'paperback'
      paperSelect.value = 'white'
      bleedSelect.value = 'no'
      pagesInput.value = '650'
    }
    render()
  })
}

render()
