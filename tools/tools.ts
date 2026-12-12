const filterButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-stage-filter]'))
const toolCards = Array.from(document.querySelectorAll<HTMLElement>('[data-tool-stages]'))
const toolCountEl = document.getElementById('th-tool-count')

const guideSearch = document.getElementById('th-guide-search') as HTMLInputElement | null
const guideClear = document.getElementById('th-guide-clear') as HTMLButtonElement | null
const guideItems = Array.from(document.querySelectorAll<HTMLElement>('[data-guide-item]'))
const guideCountEl = document.getElementById('th-guide-count')
const guideEmptyEl = document.getElementById('th-guide-empty')

function applyStageFilter(stage: string) {
  let shown = 0
  for (const btn of filterButtons) {
    const active = btn.dataset.stageFilter === stage
    btn.setAttribute('aria-pressed', active ? 'true' : 'false')
    btn.classList.toggle('is-active', active)
  }
  for (const card of toolCards) {
    const stages = (card.dataset.toolStages || '').split(/\s+/).filter(Boolean)
    const match = stage === 'all' || stages.includes(stage)
    card.hidden = !match
    if (match) shown++
  }
  if (toolCountEl) {
    toolCountEl.textContent = `Showing ${shown} of ${toolCards.length} free tools`
  }
}

for (const btn of filterButtons) {
  btn.addEventListener('click', () => {
    applyStageFilter(btn.dataset.stageFilter || 'all')
  })
}

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/(\d)\s*[×✕]\s*(\d)/g, '$1x$2')
    .replace(/[″“”]/g, '"')
    .replace(/[′‘’]/g, "'")
}

function applyGuideFilter() {
  const q = normalizeSearchText((guideSearch?.value || '').trim())
  const tokens = q ? q.split(/\s+/).filter(Boolean) : []
  let shown = 0
  for (const item of guideItems) {
    const haystack = normalizeSearchText(`${item.textContent || ''} ${item.dataset.guideSearch || ''}`)
    const match = tokens.length === 0 || tokens.every((tok) => haystack.includes(tok))
    item.hidden = !match
    if (match) shown++
  }
  if (guideCountEl) {
    guideCountEl.textContent = `Showing ${shown} of ${guideItems.length} free KDP guides`
  }
  if (guideEmptyEl) {
    guideEmptyEl.hidden = shown > 0
  }
  if (guideClear) {
    guideClear.hidden = q.length === 0
  }
}

if (guideSearch) {
  guideSearch.addEventListener('input', applyGuideFilter)
  guideSearch.addEventListener('search', applyGuideFilter)
}
if (guideClear && guideSearch) {
  guideClear.addEventListener('click', () => {
    guideSearch.value = ''
    applyGuideFilter()
    guideSearch.focus()
  })
}

applyStageFilter('all')
applyGuideFilter()
