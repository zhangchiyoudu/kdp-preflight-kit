// Official Amazon KDP Metadata Checker: Title/Subtitle (<200 chars), 7 Keyword Slots (50 chars each),
// duplicate-word detector, policy scanner, and 4,000-char Book Description HTML validator + XSS-safe tokenizer.
// Sources verified against live Amazon KDP Help (en_US, fetched 2026-12-13):
// - Book Details / Title & Subtitle (<200 chars): G201097560
// - Make Your Book More Discoverable with Keywords (7 slots, >60-char title tip): G201298500
// - Book Description & Supported HTML Tags (4,000 chars incl. tags): G201189630

export const TITLE_SUBTITLE_MAX_EXCLUSIVE = 200 // KDP G201097560: "fewer than 200 characters"
export const TITLE_SCAN_TIP_CHARS = 60 // KDP G201298500: "over 60 characters"
export const KEYWORD_BOX_MAX_CHARS = 50
export const DESCRIPTION_MAX_CHARS = 4000

export const KDP_ALLOWED_TAGS = new Set(['p', 'br', 'b', 'em', 'i', 'u', 'h4', 'h5', 'h6', 'ol', 'ul', 'li'])
const VOID_TAGS = new Set(['br'])

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from',
  'in', 'into', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this',
  'to', 'with', 'your', 'you',
])

const PROHIBITED_TERMS: readonly { pattern: RegExp; label: string; scope: 'both' | 'keyword' }[] = [
  { pattern: /\bfree\b/i, label: '"free" (promotional claim prohibited by KDP)', scope: 'both' },
  { pattern: /\bbest[\s-]*seller\b|\bbestselling\b/i, label: '"bestseller / bestselling" (subjective/promotional claim)', scope: 'both' },
  { pattern: /#\s*1\b|\bnumber\s+one\b/i, label: '"#1 / number one" (unverifiable rank claim)', scope: 'both' },
  { pattern: /\bon\s+sale\b|\bdiscount(?:ed)?\b|\blimited\s+time\b|\bcheap\b/i, label: 'temporary sale/pricing claim ("on sale", "discount", "limited time")', scope: 'both' },
  { pattern: /\bnew\s+release\b|\bavailable\s+now\b/i, label: 'time-sensitive claim ("new release", "available now")', scope: 'both' },
  { pattern: /\bamazon\b|\bkindle\b|\bkdp\b/i, label: 'Amazon/Kindle/KDP trademark term', scope: 'keyword' },
  { pattern: /\bguaranteed\b|\b100%\s*guaranteed\b/i, label: '"guaranteed" (prohibited claim)', scope: 'both' },
]

const GENERIC_TITLE_STUFF = ['notebook', 'journal', 'workbook', 'planner', 'diary', 'gifts', 'gift', 'books', 'book']

export function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length
}

function extractWords(text: string): string[] {
  const normalized = text.normalize('NFKC').toLowerCase()
  const tokens = (normalized.match(/[\p{L}\p{N}']+/gu) || [])
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w) && (w.length >= 2 || /[^\x00-\x7F]/.test(w)))
  if (tokens.length > 0) return tokens
  const trimmed = normalized.trim().replace(/\s+/g, ' ')
  return trimmed.length >= 2 ? [trimmed] : []
}

export interface KeywordBoxAnalysis {
  index: number
  text: string
  chars: number
  bytes: number
  overLimit: boolean
  duplicatesFromTitle: string[]
  duplicatesFromEarlierBoxes: string[]
  duplicatesWithinBox: string[]
  warnings: string[]
}

export interface DescriptionToken {
  type: 'text' | 'open' | 'close' | 'void'
  tag?: string
  value?: string
}

export interface DescriptionAnalysis {
  chars: number
  overLimit: boolean
  errors: string[]
  warnings: string[]
  tokens: DescriptionToken[]
  safeHtmlCharCount: number
}

export interface MetadataAuditResult {
  titleChars: number
  subtitleChars: number
  combinedTitleChars: number
  titleOverLimit: boolean
  titleLongTip: boolean
  titleWarnings: string[]
  boxes: KeywordBoxAnalysis[]
  overLimitBoxCount: number
  totalDuplicateHits: number
  totalKeywordCharsUsed: number
  description: DescriptionAnalysis
  totalIssues: number
}

export function validateKdpDescriptionHtml(raw: string): DescriptionAnalysis {
  const chars = raw.length
  const overLimit = chars > DESCRIPTION_MAX_CHARS
  const errors: string[] = []
  const warnings: string[] = []
  const tokens: DescriptionToken[] = []

  if (overLimit) {
    errors.push(`Book description is ${chars} characters (exceeds KDP’s 4,000-character limit including HTML tags by ${chars - DESCRIPTION_MAX_CHARS}).`)
  }

  if (/<>\s*/.test(raw)) {
    errors.push('Contains empty brackets "<>" — KDP Help (G201189630) warns empty brackets cause invisible formatting glitches.')
  }

  const stack: string[] = []
  const tagRe = /<([^<>]*)>/g
  let lastIdx = 0
  let m: RegExpExecArray | null

  while ((m = tagRe.exec(raw)) !== null) {
    if (m.index > lastIdx) {
      tokens.push({ type: 'text', value: raw.slice(lastIdx, m.index) })
    }
    const inner = m[1].trim()
    lastIdx = tagRe.lastIndex

    if (!inner) {
      continue
    }

    const closeMatch = /^\/\s*([a-z0-9]+)$/i.exec(inner)
    const openMatch = /^([a-z0-9]+)(\s*\/)?$/i.exec(inner)
    const attrMatch = /^([a-z0-9]+)\s+[\s\S]+$/i.exec(inner)

    if (closeMatch) {
      const tag = closeMatch[1].toLowerCase()
      if (!KDP_ALLOWED_TAGS.has(tag)) {
        errors.push(`Unsupported closing tag </${tag}> (KDP only supports p, br, b, em, i, u, h4-h6, ol, ul, li).`)
      } else if (VOID_TAGS.has(tag)) {
        warnings.push(`Void tag <br> does not need a closing </br> tag.`)
      } else if (stack.length === 0 || stack[stack.length - 1] !== tag) {
        errors.push(`Mismatched or unexpected closing tag </${tag}>.`)
      } else {
        stack.pop()
        tokens.push({ type: 'close', tag })
      }
    } else if (openMatch) {
      const tag = openMatch[1].toLowerCase()
      const selfClose = Boolean(openMatch[2])
      if (!KDP_ALLOWED_TAGS.has(tag)) {
        errors.push(`Unsupported HTML tag <${tag}> — KDP Help (G201189630) does not support <${tag}> (note: h1-h3 are not allowed; use h4-h6).`)
      } else if (VOID_TAGS.has(tag)) {
        tokens.push({ type: 'void', tag: 'br' })
      } else if (selfClose) {
        errors.push(`Non-void tag <${tag}/> should use an opening <${tag}> and closing </${tag}> pair.`)
      } else {
        if (tag === 'li' && !stack.includes('ul') && !stack.includes('ol')) {
          errors.push('<li> must be wrapped inside a <ul> or <ol> list.')
        }
        stack.push(tag)
        tokens.push({ type: 'open', tag })
      }
    } else if (attrMatch) {
      const tag = attrMatch[1].toLowerCase()
      errors.push(`Attributes inside <${tag} ...> are not permitted in KDP book descriptions (strip class/style/href/onclick attributes).`)
    } else {
      errors.push(`Malformed angle-bracket sequence "<${inner.slice(0, 24)}>".`)
    }
  }

  if (lastIdx < raw.length) {
    const tail = raw.slice(lastIdx)
    if (tail.includes('<') || tail.includes('>')) {
      warnings.push('Unmatched "<" or ">" character detected; escape literal angle brackets as &lt; or &gt; if intended as text.')
    }
    tokens.push({ type: 'text', value: tail })
  }

  for (const unclosed of [...stack].reverse()) {
    errors.push(`Unclosed <${unclosed}> tag — add </${unclosed}> before publishing on KDP.`)
  }

  return {
    chars,
    overLimit,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
    tokens,
    safeHtmlCharCount: chars,
  }
}

export function auditKdpMetadata(opts: {
  title: string
  subtitle: string
  keywords: readonly string[]
  description: string
}): MetadataAuditResult {
  const title = opts.title
  const subtitle = opts.subtitle
  const titleChars = title.length
  const subtitleChars = subtitle.length
  const combinedTitleChars = titleChars + subtitleChars
  const titleOverLimit = combinedTitleChars >= TITLE_SUBTITLE_MAX_EXCLUSIVE
  const titleLongTip = titleChars > TITLE_SCAN_TIP_CHARS

  const titleWarnings: string[] = []
  if (titleOverLimit) {
    titleWarnings.push(`Title + Subtitle is ${combinedTitleChars} characters — KDP Help (G201097560) requires fewer than 200 characters (max 199).`)
  }
  if (titleLongTip) {
    titleWarnings.push(`Title alone is ${titleChars} characters — KDP Help (G201298500) notes customers are more likely to skim past titles over 60 characters.`)
  }
  const combinedText = `${title} ${subtitle}`
  if (/<[^>]+>/.test(combinedText)) {
    titleWarnings.push('HTML tags are prohibited in Title and Subtitle fields.')
  }
  for (const rule of PROHIBITED_TERMS) {
    if (rule.scope === 'both' && rule.pattern.test(combinedText)) {
      titleWarnings.push(`Title/Subtitle contains ${rule.label}.`)
    }
  }
  const titleWordCounts = new Map<string, number>()
  for (const w of extractWords(combinedText)) {
    titleWordCounts.set(w, (titleWordCounts.get(w) || 0) + 1)
  }
  for (const gw of GENERIC_TITLE_STUFF) {
    if ((titleWordCounts.get(gw) || 0) >= 2) {
      titleWarnings.push(`Repeated generic word "${gw}" in Title/Subtitle — KDP Help (G201097560) prohibits keyword stuffing in titles.`)
    }
  }

  const titleWordSet = new Set(extractWords(combinedText))
  const seenBoxWords = new Set<string>()
  const boxes: KeywordBoxAnalysis[] = []
  let overLimitBoxCount = 0
  let totalDuplicateHits = 0
  let totalKeywordCharsUsed = 0

  for (let i = 0; i < 7; i++) {
    const raw = opts.keywords[i] ?? ''
    const chars = raw.length
    const bytes = utf8ByteLength(raw)
    const overLimit = chars > KEYWORD_BOX_MAX_CHARS
    if (overLimit) overLimitBoxCount++
    totalKeywordCharsUsed += chars

    const warnings: string[] = []
    if (overLimit) {
      warnings.push(`Box ${i + 1} is ${chars}/50 characters (trim ${chars - KEYWORD_BOX_MAX_CHARS} chars).`)
    }
    if (/<[^>]+>/.test(raw)) {
      warnings.push('HTML tags are prohibited in KDP keywords.')
    }
    if (/"[^"]*"/.test(raw)) {
      warnings.push('Remove quotation marks — KDP indexes individual words and phrases without quotes.')
    }
    for (const rule of PROHIBITED_TERMS) {
      if (rule.pattern.test(raw)) {
        warnings.push(`Contains ${rule.label}.`)
      }
    }

    const words = extractWords(raw)
    const dupTitleSet = new Set<string>()
    const dupEarlierBoxSet = new Set<string>()
    const dupWithinBoxSet = new Set<string>()
    const localSeen = new Set<string>()

    for (const w of words) {
      const inTitle = titleWordSet.has(w)
      const inEarlier = !inTitle && seenBoxWords.has(w)
      const inSelf = localSeen.has(w)
      if (inTitle) dupTitleSet.add(w)
      if (inEarlier) dupEarlierBoxSet.add(w)
      if (inSelf) dupWithinBoxSet.add(w)
      localSeen.add(w)
    }
    for (const w of localSeen) seenBoxWords.add(w)

    const duplicatesFromTitle = [...dupTitleSet]
    const duplicatesFromEarlierBoxes = [...dupEarlierBoxSet]
    const duplicatesWithinBox = [...dupWithinBoxSet]
    totalDuplicateHits += duplicatesFromTitle.length + duplicatesFromEarlierBoxes.length + duplicatesWithinBox.length

    boxes.push({
      index: i + 1,
      text: raw,
      chars,
      bytes,
      overLimit,
      duplicatesFromTitle,
      duplicatesFromEarlierBoxes,
      duplicatesWithinBox,
      warnings: [...new Set(warnings)],
    })
  }

  const description = validateKdpDescriptionHtml(opts.description)
  const totalIssues =
    titleWarnings.length +
    boxes.reduce(
      (acc, b) =>
        acc +
        b.warnings.length +
        b.duplicatesFromTitle.length +
        b.duplicatesFromEarlierBoxes.length +
        b.duplicatesWithinBox.length,
      0
    ) +
    description.errors.length +
    description.warnings.length

  return {
    titleChars,
    subtitleChars,
    combinedTitleChars,
    titleOverLimit,
    titleLongTip,
    titleWarnings: [...new Set(titleWarnings)],
    boxes,
    overLimitBoxCount,
    totalDuplicateHits,
    totalKeywordCharsUsed,
    description,
    totalIssues,
  }
}
