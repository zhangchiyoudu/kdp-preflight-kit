import {
  SAMPLE_REJECTION_EMAIL,
  decodeKdpRejectionText,
  type DecodedIssue,
  type DecodedPreset,
} from '../rejectionDecoder'

const BASE = import.meta.env.BASE_URL

const PRESETS: Record<string, string> = {
  multi: SAMPLE_REJECTION_EMAIL,
  spine:
    'Your 6" x 9" paperback cover has text on the spine, but paperbacks with fewer than 79 pages cannot have spine text. Also keep text and graphics at least 0.25" clear of the back cover barcode area.',
  gutter:
    'Text or images fall outside the margins on pages 12, 14-16. Insufficient gutter (inside margin) for a 320-page 6" x 9" paperback with no bleed.',
  'pdf-struct':
    'Remove crop marks and trim marks from your interior PDF. Your PDF also contains unembedded fonts, unflattened transparency layers, and is password protected / encrypted.',
  blank:
    'Interior file has too many consecutive blank pages on pages 4-9 and unedited template placeholder text left on page 1.',
}

const inputEl = document.getElementById('rd-input') as HTMLTextAreaElement
const clearBtn = document.getElementById('rd-clear') as HTMLButtonElement
const statusEl = document.getElementById('rd-status') as HTMLElement
const metaEl = document.getElementById('rd-meta') as HTMLElement
const presetBoxEl = document.getElementById('rd-preset-box') as HTMLElement
const issuesEl = document.getElementById('rd-issues') as HTMLElement
const recipesWrapEl = document.getElementById('rd-recipes-wrap') as HTMLElement
const recipesEl = document.getElementById('rd-recipes') as HTMLElement

const indexSearchEl = document.getElementById('rd-index-search') as HTMLInputElement
const indexClearEl = document.getElementById('rd-index-clear') as HTMLButtonElement
const indexCountEl = document.getElementById('rd-index-count') as HTMLElement
const indexEmptyEl = document.getElementById('rd-index-empty') as HTMLElement
const indexCards = Array.from(document.querySelectorAll<HTMLElement>('[data-rd-index-card]'))

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/(\d)\s*[×✕]\s*(\d)/g, '$1x$2')
    .replace(/[″“”]/g, '"')
    .replace(/[′‘’]/g, "'")
}

function workbenchUrlForPreset(preset: DecodedPreset): string {
  const params = new URLSearchParams()
  if (preset.binding) params.set('binding', preset.binding)
  if (preset.trimId) params.set('trim', preset.trimId)
  if (preset.view) params.set('view', preset.view)
  if (typeof preset.bleed === 'boolean') params.set('bleed', preset.bleed ? '1' : '0')
  if (preset.pages) params.set('pages', String(preset.pages))
  const qs = params.toString()
  return qs ? `${BASE}?${qs}#workbench` : `${BASE}#workbench`
}

function calculatorLinkForIssue(issue: DecodedIssue): { label: string; href: string } | null {
  switch (issue.id) {
    case 'low-resolution':
      return { label: 'Open 300 DPI Checker', href: `${BASE}dpi-calculator/` }
    case 'gutter-margin':
    case 'outside-margin':
    case 'bleed-insufficient':
    case 'page-size-mismatch':
      return { label: 'Open Margin & Bleed Calculator', href: `${BASE}margin-calculator/` }
    case 'spine-text-margin':
    case 'spine-min-pages':
    case 'cover-size-mismatch':
      return { label: 'Open Spine & Cover Calculator', href: `${BASE}spine-calculator/` }
    default:
      return null
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function renderDecode() {
  const raw = inputEl.value
  const trimmed = raw.trim()
  clearBtn.hidden = trimmed.length === 0

  issuesEl.replaceChildren()
  metaEl.replaceChildren()
  presetBoxEl.replaceChildren()
  recipesEl.replaceChildren()
  metaEl.hidden = true
  presetBoxEl.hidden = true
  recipesWrapEl.hidden = true

  if (!trimmed) {
    statusEl.textContent =
      'Paste a KDP rejection email or Print Previewer message above, or click a sample preset. All parsing runs locally in your browser (0 bytes uploaded).'
    return
  }

  const res = decodeKdpRejectionText(raw, BASE)

  // Extracted metadata chips (pages + dimensions)
  if (res.extractedPages.length > 0 || res.detectedDimensions.length > 0) {
    metaEl.hidden = false
    if (res.extractedPages.length > 0) {
      metaEl.appendChild(
        el('span', 'rd-chip-meta', `Flagged pages: ${res.extractedPages.join(', ')}`),
      )
    }
    if (res.detectedDimensions.length > 0) {
      metaEl.appendChild(
        el('span', 'rd-chip-meta', `Detected dimensions: ${res.detectedDimensions.join(' | ')}`),
      )
    }
  }

  // Suggested Workbench preset(s)
  const presetsToShow = res.suggestedPreset ? [res.suggestedPreset] : res.presetChoices
  if (presetsToShow.length > 0) {
    presetBoxEl.hidden = false
    presetBoxEl.appendChild(
      el('strong', 'rd-preset-title', 'Suggested Workbench preflight setup:'),
    )
    const linkRow = el('div', 'rd-preset-links')
    for (const p of presetsToShow) {
      const a = el('a', 'rd-wb-btn', `Open Workbench (${p.summary}) →`)
      a.href = workbenchUrlForPreset(p)
      linkRow.appendChild(a)
    }
    presetBoxEl.appendChild(linkRow)
  }

  if (res.unrecognized) {
    statusEl.textContent =
      'No specific KDP error pattern matched that text yet. Try pasting the full rejection sentence (including words like bleed, margin, gutter, DPI, font, spine, barcode, crop marks, or blank pages), or run your PDF directly in the Workbench.'
    const card = el('div', 'rd-fallback')
    card.appendChild(
      el(
        'p',
        undefined,
        'Quick fallback: check page dimensions and bleed in the Margin Calculator, verify image pixels in the 300 DPI Checker, or drop your PDF into the 3-Layer PDF Preflight Workbench (0 bytes uploaded).',
      ),
    )
    const links = el('div', 'rd-issue-links')
    const wb = el('a', 'rd-link-primary', 'Inspect PDF in Workbench →')
    wb.href = `${BASE}#workbench`
    const mc = el('a', 'rd-link-sec', 'Margin & Bleed Calculator')
    mc.href = `${BASE}margin-calculator/`
    const dc = el('a', 'rd-link-sec', '300 DPI Checker')
    dc.href = `${BASE}dpi-calculator/`
    links.append(wb, mc, dc)
    card.appendChild(links)
    issuesEl.appendChild(card)
    return
  }

  statusEl.textContent = `Decoded ${res.issues.length} KDP ${res.issues.length === 1 ? 'issue' : 'issues'} locally in your browser (0 network requests).`

  for (const issue of res.issues) {
    const card = el('article', 'rd-issue-card')
    const head = el('div', 'rd-issue-head')
    head.appendChild(el('h3', undefined, issue.title))
    head.appendChild(el('span', 'rd-basis', issue.basis))
    card.appendChild(head)

    const pWhy = el('p')
    pWhy.append(el('strong', undefined, 'Why it happens: '), document.createTextNode(issue.whyItHappens))
    const pCheck = el('p')
    pCheck.append(el('strong', undefined, 'What to check: '), document.createTextNode(issue.whatToCheck))
    const pNext = el('p')
    pNext.append(el('strong', undefined, 'Recommended fix: '), document.createTextNode(issue.nextAction))
    card.append(pWhy, pCheck, pNext)

    const links = el('div', 'rd-issue-links')
    const calc = calculatorLinkForIssue(issue)
    if (calc) {
      const a = el('a', 'rd-link-primary', `${calc.label} →`)
      a.href = calc.href
      links.appendChild(a)
    }
    if (issue.guideHref && issue.guideLabel) {
      const g = el('a', 'rd-link-sec', `${issue.guideLabel} →`)
      g.href = issue.guideHref
      links.appendChild(g)
    }
    if (links.childElementCount > 0) card.appendChild(links)
    issuesEl.appendChild(card)
  }

  if (res.fixRecipes.length > 0) {
    recipesWrapEl.hidden = false
    for (const recipe of res.fixRecipes) {
      const box = el('div', 'rd-recipe-card')
      box.appendChild(el('h3', undefined, recipe.title))
      box.appendChild(el('p', 'rd-recipe-summary', recipe.summary))
      const appGrid = el('div', 'rd-recipe-apps')
      for (const step of recipe.steps) {
        const col = el('div', 'rd-recipe-app')
        col.appendChild(el('strong', undefined, step.app))
        col.appendChild(el('p', undefined, step.text))
        appGrid.appendChild(col)
      }
      box.appendChild(appGrid)
      if (recipe.guideHref && recipe.guideLabel) {
        const links = el('div', 'rd-issue-links')
        const g = el('a', 'rd-link-sec', `${recipe.guideLabel} →`)
        g.href = recipe.guideHref
        links.appendChild(g)
        box.appendChild(links)
      }
      recipesEl.appendChild(box)
    }
  }
}

function applyIndexFilter() {
  const q = normalizeSearchText(indexSearchEl.value.trim())
  const tokens = q ? q.split(/\s+/).filter(Boolean) : []
  let shown = 0
  for (const card of indexCards) {
    const haystack = normalizeSearchText(`${card.textContent || ''} ${card.dataset.rdSearch || ''}`)
    const match = tokens.length === 0 || tokens.every((t) => haystack.includes(t))
    card.hidden = !match
    if (match) shown++
  }
  indexCountEl.textContent = `Showing ${shown} of ${indexCards.length} rejection categories`
  indexEmptyEl.hidden = shown > 0
  indexClearEl.hidden = q.length === 0
}

inputEl.addEventListener('input', renderDecode)
clearBtn.addEventListener('click', () => {
  inputEl.value = ''
  renderDecode()
  inputEl.focus()
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-rd-preset]'))) {
  btn.addEventListener('click', () => {
    const key = btn.dataset.rdPreset || 'multi'
    inputEl.value = PRESETS[key] || SAMPLE_REJECTION_EMAIL
    renderDecode()
  })
}

indexSearchEl.addEventListener('input', applyIndexFilter)
indexSearchEl.addEventListener('search', applyIndexFilter)
indexClearEl.addEventListener('click', () => {
  indexSearchEl.value = ''
  applyIndexFilter()
  indexSearchEl.focus()
})

// Load default illustrative example so visitors immediately see decoded output
inputEl.value = SAMPLE_REJECTION_EMAIL
renderDecode()
applyIndexFilter()
