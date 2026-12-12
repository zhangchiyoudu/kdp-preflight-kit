import {
  DESCRIPTION_MAX_CHARS,
  KEYWORD_BOX_MAX_CHARS,
  TITLE_SUBTITLE_MAX_EXCLUSIVE,
  auditKdpMetadata,
  type DescriptionToken,
} from '../metadataCheck'

const titleInput = document.getElementById('kw-title') as HTMLInputElement
const subtitleInput = document.getElementById('kw-subtitle') as HTMLInputElement
const descInput = document.getElementById('kw-desc') as HTMLTextAreaElement

const kwInputs: HTMLInputElement[] = []
const kwMeters: HTMLElement[] = []
const kwNotes: HTMLElement[] = []
for (let i = 1; i <= 7; i++) {
  kwInputs.push(document.getElementById(`kw-box-${i}`) as HTMLInputElement)
  kwMeters.push(document.getElementById(`kw-meter-${i}`) as HTMLElement)
  kwNotes.push(document.getElementById(`kw-note-${i}`) as HTMLElement)
}

const outTitle = document.getElementById('kw-out-title') as HTMLElement
const outTitleSub = document.getElementById('kw-out-title-sub') as HTMLElement
const outKw = document.getElementById('kw-out-kw') as HTMLElement
const outKwSub = document.getElementById('kw-out-kw-sub') as HTMLElement
const outDesc = document.getElementById('kw-out-desc') as HTMLElement
const outDescSub = document.getElementById('kw-out-desc-sub') as HTMLElement
const outStatus = document.getElementById('kw-out-status') as HTMLElement
const outStatusSub = document.getElementById('kw-out-status-sub') as HTMLElement

const titleWarnBox = document.getElementById('kw-title-warns') as HTMLDivElement
const descWarnBox = document.getElementById('kw-desc-warns') as HTMLDivElement
const descPreview = document.getElementById('kw-desc-preview') as HTMLDivElement

const copyKwBtn = document.getElementById('kw-copy-all') as HTMLButtonElement
const copyDescBtn = document.getElementById('kw-copy-desc') as HTMLButtonElement

/**
 * 100% XSS-safe DOM renderer for KDP-allowlisted book description HTML tokens.
 * Never uses innerHTML; only constructs allowlisted element tags with zero attributes
 * and appends literal text via document.createTextNode().
 */
function renderSafePreview(container: HTMLElement, tokens: readonly DescriptionToken[]) {
  container.replaceChildren()
  if (tokens.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'kw-preview-empty'
    empty.textContent = 'Type or paste your KDP book description above to preview KDP-supported HTML safely.'
    container.appendChild(empty)
    return
  }

  const stack: HTMLElement[] = [container]
  for (const tok of tokens) {
    const parent = stack[stack.length - 1]
    if (tok.type === 'text' && tok.value) {
      parent.appendChild(document.createTextNode(tok.value))
    } else if (tok.type === 'void' && tok.tag === 'br') {
      parent.appendChild(document.createElement('br'))
    } else if (tok.type === 'open' && tok.tag) {
      const el = document.createElement(tok.tag)
      parent.appendChild(el)
      stack.push(el)
    } else if (tok.type === 'close' && stack.length > 1) {
      stack.pop()
    }
  }
}

function renderListBox(box: HTMLDivElement, items: readonly string[], isError: boolean) {
  box.replaceChildren()
  if (items.length === 0) {
    box.hidden = true
    box.className = 'kw-alert'
    return
  }
  box.hidden = false
  box.className = isError ? 'kw-alert is-error' : 'kw-alert'
  const ul = document.createElement('ul')
  for (const msg of items) {
    const li = document.createElement('li')
    li.textContent = msg
    ul.appendChild(li)
  }
  box.appendChild(ul)
}

function render() {
  const res = auditKdpMetadata({
    title: titleInput.value,
    subtitle: subtitleInput.value,
    keywords: kwInputs.map((el) => el.value),
    description: descInput.value,
  })

  outTitle.textContent = `${res.combinedTitleChars} / ${TITLE_SUBTITLE_MAX_EXCLUSIVE - 1}`
  outTitleSub.textContent = res.titleOverLimit
    ? `Over limit by ${res.combinedTitleChars - (TITLE_SUBTITLE_MAX_EXCLUSIVE - 1)} chars (KDP requires fewer than 200 combined).`
    : `Title ${res.titleChars} + Subtitle ${res.subtitleChars} chars (${TITLE_SUBTITLE_MAX_EXCLUSIVE - 1 - res.combinedTitleChars} remaining; ${res.titleLongTip ? 'title > 60 chars' : 'title ≤ 60 chars scannable'}).`

  outKw.textContent = `${res.totalKeywordCharsUsed} / ${7 * KEYWORD_BOX_MAX_CHARS}`
  outKwSub.textContent =
    res.overLimitBoxCount > 0
      ? `${res.overLimitBoxCount} box(es) exceed 50 chars · ${res.totalDuplicateHits} duplicate word(s) found.`
      : `${res.totalDuplicateHits} duplicate word(s) across title & 7 boxes.`

  outDesc.textContent = `${res.description.chars} / ${DESCRIPTION_MAX_CHARS}`
  outDescSub.textContent = res.description.overLimit
    ? `Over 4,000-char limit (including HTML tags) by ${res.description.chars - DESCRIPTION_MAX_CHARS}.`
    : `${DESCRIPTION_MAX_CHARS - res.description.chars} chars remaining (counts HTML tags like <b></b>).`

  if (res.totalIssues === 0) {
    outStatus.textContent = 'Clean — 0 warnings'
    outStatusSub.textContent = 'Limits, duplicate words, policy terms, and KDP HTML tags all look clean.'
  } else {
    outStatus.textContent = `${res.totalIssues} item${res.totalIssues === 1 ? '' : 's'} to review`
    outStatusSub.textContent = 'Check highlighted warnings below before pasting into KDP Bookshelf.'
  }

  renderListBox(titleWarnBox, res.titleWarnings, res.titleOverLimit || res.titleWarnings.some((w) => w.includes('prohibited')))

  for (let i = 0; i < 7; i++) {
    const b = res.boxes[i]
    const byteHint = b.bytes !== b.chars ? ` (${b.bytes} B)` : ''
    kwMeters[i].textContent = `${b.chars}/50${byteHint}`
    kwMeters[i].className = b.overLimit ? 'kw-meter is-over' : b.chars > 0 ? 'kw-meter is-ok' : 'kw-meter'

    const notes: string[] = []
    if (b.duplicatesFromTitle.length > 0) {
      notes.push(`Repeats title/subtitle: ${b.duplicatesFromTitle.join(', ')}`)
    }
    if (b.duplicatesFromEarlierBoxes.length > 0) {
      notes.push(`Repeats earlier box: ${b.duplicatesFromEarlierBoxes.join(', ')}`)
    }
    if (b.duplicatesWithinBox.length > 0) {
      notes.push(`Repeats within Box ${b.index}: ${b.duplicatesWithinBox.join(', ')}`)
    }
    notes.push(...b.warnings)

    if (notes.length > 0) {
      kwNotes[i].hidden = false
      kwNotes[i].className = b.overLimit || b.warnings.length > 0 ? 'kw-box-note is-error' : 'kw-box-note'
      kwNotes[i].textContent = notes.join(' · ')
    } else {
      kwNotes[i].hidden = true
      kwNotes[i].className = 'kw-box-note'
      kwNotes[i].textContent = ''
    }
  }

  const allDescMsgs = [...res.description.errors, ...res.description.warnings]
  renderListBox(descWarnBox, allDescMsgs, res.description.errors.length > 0)
  renderSafePreview(descPreview, res.description.tokens)
}

for (const el of [titleInput, subtitleInput, descInput, ...kwInputs]) {
  el.addEventListener('input', render)
}

async function copyFlash(btn: HTMLButtonElement, text: string) {
  try {
    await navigator.clipboard.writeText(text)
    const orig = btn.textContent
    btn.textContent = 'Copied!'
    setTimeout(() => { btn.textContent = orig }, 1400)
  } catch {}
}

copyKwBtn.addEventListener('click', () => {
  const lines = kwInputs.map((el, idx) => `${idx + 1}. ${el.value.trim()}`).join('\n')
  copyFlash(copyKwBtn, lines)
})

copyDescBtn.addEventListener('click', () => {
  copyFlash(copyDescBtn, descInput.value)
})

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-kw-tag]'))) {
  btn.addEventListener('click', () => {
    const snippet = btn.dataset.kwTag || ''
    const start = descInput.selectionStart ?? descInput.value.length
    const end = descInput.selectionEnd ?? descInput.value.length
    descInput.value = descInput.value.slice(0, start) + snippet + descInput.value.slice(end)
    descInput.focus()
    render()
  })
}

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-kw-preset]'))) {
  btn.addEventListener('click', () => {
    const p = btn.dataset.kwPreset
    if (p === 'clean') {
      titleInput.value = 'Quiet Morning Habits'
      subtitleInput.value = 'A Practical Daily Routine for Calm Focus and Clear Thinking'
      const kws = [
        'mindful productivity method',
        'stress relief work life balance',
        'gentle time management system',
        'deep concentration exercises',
        'evening wind down ritual',
        'burnout recovery workbook',
        'simple intentional living',
      ]
      kwInputs.forEach((el, i) => { el.value = kws[i] })
      descInput.value = '<h4>Start every day without rushing</h4><p><b>Quiet Morning Habits</b> shows how small, repeatable cues replace frantic mornings with steady clarity.</p><ul><li>Build a 15-minute routine that survives busy weeks</li><li>Protect focus before email and notifications</li><li>End each day with a two-minute reset</li></ul><p><i>Clear, actionable, and built for real schedules.</i></p>'
    } else if (p === 'traps') {
      titleInput.value = 'The Ultimate Free #1 Bestseller Productivity Notebook Journal Planner Workbook Gift Book for Busy Adults Who Want Guaranteed Instant Success Every Single Day'
      subtitleInput.value = 'A Complete Step-by-Step Guide to Morning Habits, Daily Routines, Time Management, and Deep Focus Notebook Journal'
      const kws = [
        'free #1 bestseller kindle productivity habits guide',
        '"daily routine" amazon kdp morning habits',
        'this keyword box intentionally goes well beyond the fifty character limit',
        'time management focus',
        'time management planner',
        '<b>bold tag</b>',
        '',
      ]
      kwInputs.forEach((el, i) => { el.value = kws[i] })
      descInput.value = '<h1>Unsupported H1</h1><p><b>Unclosed bold text <> with empty brackets and <a href="https://example.com">forbidden link</a>.</p>'
    } else if (p === 'clear') {
      titleInput.value = ''
      subtitleInput.value = ''
      kwInputs.forEach((el) => { el.value = '' })
      descInput.value = ''
    }
    render()
  })
}

render()
