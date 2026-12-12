import type { BindingType, PageView } from './geometry'
import { hardcoverTrims, trims } from './geometry'
import { matchFixRecipes, type FixRecipe, type FixRecipeId } from './fixRecipes'

export type RejectionIssueId =
  | 'spine-text-margin'
  | 'spine-min-pages'
  | 'gutter-margin'
  | 'outside-margin'
  | 'bleed-insufficient'
  | 'page-size-mismatch'
  | 'cover-size-mismatch'
  | 'barcode-placement'
  | 'unembedded-fonts'
  | 'transparency-layers'
  | 'low-resolution'
  | 'crop-marks'
  | 'blank-pages'
  | 'placeholder-text'
  | 'encrypted-pdf'

export type DecodedIssue = {
  id: RejectionIssueId
  title: string
  basis: 'KDP help / previewer pattern' | 'General PDF check'
  whyItHappens: string
  whatToCheck: string
  nextAction: string
  fixRecipeId?: FixRecipeId
  guideLabel?: string
  guideHref?: string
}

export type DecodedPreset = {
  binding?: BindingType
  trimId?: string
  trimLabel?: string
  view?: PageView
  bleed?: boolean
  pages?: number
  summary: string
}

export type RejectionDecodeResult = {
  issues: DecodedIssue[]
  fixRecipes: FixRecipe[]
  extractedPages: number[]
  detectedDimensions: string[]
  suggestedPreset: DecodedPreset | null
  presetChoices: DecodedPreset[]
  unrecognized: boolean
}

export const SAMPLE_REJECTION_EMAIL = [
  'Sample KDP Print Previewer / email issues (illustrative example):',
  '- Insufficient bleed on pages 2, 3: Background art must extend 0.125" (3.2 mm) beyond the trim line.',
  '- Page size does not match trim size: expected 8.625" x 8.75" (8.5" x 8.5" paperback with bleed), submitted 8.5" x 8.5".',
  '- Unembedded font errors detected on page 3. All fonts should be fully embedded.',
  '- Image resolution is below 300 DPI on page 3. Ensure transparencies and layers are flattened on page 4.',
].join('\n')

type TrimLookup = {
  binding: BindingType
  id: string
  width: number
  height: number
  label: string
  bleedWidth: number
  bleedHeight: number
}

const PAPERBACK_LOOKUPS: TrimLookup[] = trims.map(t => ({
  binding: 'paperback',
  id: t.id,
  width: t.width,
  height: t.height,
  label: t.label,
  bleedWidth: +(t.width + 0.125).toFixed(3),
  bleedHeight: +(t.height + 0.25).toFixed(3),
}))

const HARDCOVER_LOOKUPS: TrimLookup[] = hardcoverTrims.map(t => ({
  binding: 'hardcover',
  id: t.id,
  width: t.width,
  height: t.height,
  label: t.label,
  bleedWidth: +(t.width + 0.125).toFixed(3),
  bleedHeight: +(t.height + 0.25).toFixed(3),
}))

function approxEq(a: number, b: number, tol = 0.04) {
  return Math.abs(a - b) <= tol
}

function extractPageNumbers(text: string): number[] {
  const found = new Set<number>()
  // Exclude total-page modifiers (e.g., "320-page 6x9 paperback") and dimension pairs
  // (e.g., `6" x 9"`, `7×10`) so trim widths after "-page" are never misread as page numbers.
  const cleaned = text
    .replace(/\b\d{1,2}(?:\.\d{1,3})?\s*(?:"|″|in(?:ch(?:es)?)?)?\s*(?:x|×|by)\s*\d{1,2}(?:\.\d{1,3})?\s*(?:"|″|in(?:ch(?:es)?)?)?/gi, ' ')
    .replace(/\b\d{2,3}[\s-]+page\b/gi, ' ')
  const pattern = /\bpages?\s*(?:#\s*)?(\d{1,3}(?:\s*(?:,|and|&|-|–|to)\s*\d{1,3})*)/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(cleaned)) !== null) {
    const raw = match[1]
    const tokens = raw.split(/\s*(?:,|and|&)\s*/i)
    for (const token of tokens) {
      const range = token.match(/^(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})$/i)
      if (range) {
        const start = Number(range[1])
        const end = Number(range[2])
        if (start >= 1 && end >= start && end - start <= 20 && end <= 828) {
          for (let p = start; p <= end; p++) found.add(p)
        } else {
          if (start >= 1 && start <= 828) found.add(start)
          if (end >= 1 && end <= 828) found.add(end)
        }
      } else {
        const single = Number(token.trim())
        if (Number.isInteger(single) && single >= 1 && single <= 828) {
          found.add(single)
        }
      }
    }
  }
  return Array.from(found).sort((a, b) => a - b).slice(0, 24)
}

function extractBookPageCount(text: string): number | undefined {
  const explicit = text.match(/page\s*count\s*(?:is|of|:)?\s*(\d{2,3})\b/i)
  if (explicit) {
    const n = Number(explicit[1])
    if (n >= 24 && n <= 828) return n
  }
  const countMatches = Array.from(text.matchAll(/\b(\d{2,3})[\s-]+pages?\b/gi))
  for (const m of countMatches) {
    const n = Number(m[1])
    const before = text.slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0).toLowerCase()
    if (n === 79 && /fewer|less|under|minimum|at least/.test(before)) continue
    if (n >= 24 && n <= 828) return n
  }
  return undefined
}

type DimensionMention = {
  w: number
  h: number
  raw: string
  role: 'expected' | 'submitted' | 'neutral'
}

function extractDimensionPairs(text: string): DimensionMention[] {
  const pairs: DimensionMention[] = []
  const re = /(\d{1,2}(?:\.\d{1,3})?)\s*(?:"|″|in(?:ch(?:es)?)?)?\s*(?:x|×|by)\s*(\d{1,2}(?:\.\d{1,3})?)\s*(?:"|″|in(?:ch(?:es)?)?)?/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const w = Number(m[1])
    const h = Number(m[2])
    if (w >= 4 && w <= 24 && h >= 4 && h <= 16) {
      const idx = m.index ?? 0
      const prefix = text.slice(Math.max(0, idx - 36), idx).toLowerCase()
      // Determine whichever cue word appears closest before this dimension pair
      const expIdx = Math.max(
        prefix.lastIndexOf('expected'),
        prefix.lastIndexOf('should be'),
        prefix.lastIndexOf('required'),
        prefix.lastIndexOf('target'),
      )
      const subIdx = Math.max(
        prefix.lastIndexOf('submitted'),
        prefix.lastIndexOf('uploaded'),
        prefix.lastIndexOf('actual'),
        prefix.lastIndexOf('received'),
        prefix.lastIndexOf('current'),
      )
      let role: DimensionMention['role'] = 'neutral'
      if (expIdx >= 0 && expIdx >= subIdx) role = 'expected'
      else if (subIdx >= 0 && subIdx > expIdx) role = 'submitted'
      pairs.push({ w, h, raw: `${w}″ × ${h}″`, role })
    }
  }
  return pairs
}

type TrimMatch = {
  lookup: TrimLookup
  matchedBleedSize: boolean
  role: DimensionMention['role']
}

function matchTrimCandidates(pairs: DimensionMention[], preferHardcover: boolean): TrimMatch[] {
  const ordered = preferHardcover
    ? [...HARDCOVER_LOOKUPS, ...PAPERBACK_LOOKUPS]
    : [...PAPERBACK_LOOKUPS, ...HARDCOVER_LOOKUPS]

  const candidates: TrimMatch[] = []
  for (const pair of pairs) {
    let found: { lookup: TrimLookup; matchedBleedSize: boolean } | null = null
    for (const item of ordered) {
      if (approxEq(pair.w, item.bleedWidth) && approxEq(pair.h, item.bleedHeight)) {
        found = { lookup: item, matchedBleedSize: true }
        break
      }
    }
    if (!found) {
      for (const item of ordered) {
        if (approxEq(pair.w, item.width) && approxEq(pair.h, item.height)) {
          found = { lookup: item, matchedBleedSize: false }
          break
        }
      }
    }
    if (found) {
      candidates.push({ ...found, role: pair.role })
    }
  }
  return candidates
}

function buildPartialPreset(opts: {
  binding?: BindingType
  trim?: TrimLookup
  view?: PageView
  bleed?: boolean
  pages?: number
}): DecodedPreset | null {
  const { binding, trim, view, bleed, pages } = opts
  const hasAny = Boolean(binding || trim || view || typeof bleed === 'boolean' || typeof pages === 'number')
  if (!hasAny) return null

  const parts: string[] = []
  if (trim) parts.push(trim.label)
  if (binding === 'hardcover') {
    parts.push('Hardcover Cover')
  } else {
    if (view === 'cover') parts.push('Full Cover')
    if (typeof bleed === 'boolean') parts.push(bleed ? 'With Bleed' : 'No Bleed')
  }
  if (typeof pages === 'number') parts.push(`${pages}p`)

  const missingNote: string[] = []
  if (!trim) missingNote.push('keeps current trim')
  if (typeof bleed !== 'boolean' && binding !== 'hardcover' && view !== 'cover') missingNote.push('keeps current bleed')
  if (typeof pages !== 'number') missingNote.push('keeps current page count')

  const suffix = missingNote.length > 0 && missingNote.length < 3 ? ` (${missingNote.join(', ')})` : ''
  return {
    binding,
    trimId: trim?.id,
    trimLabel: trim?.label,
    view,
    bleed,
    pages,
    summary: `${parts.join(' · ')}${suffix}`,
  }
}

export function decodeKdpRejectionText(rawText: string, baseUrl: string): RejectionDecodeResult {
  const text = rawText.trim()
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`

  if (!text) {
    return {
      issues: [],
      fixRecipes: [],
      extractedPages: [],
      detectedDimensions: [],
      suggestedPreset: null,
      presetChoices: [],
      unrecognized: false,
    }
  }

  const issues: DecodedIssue[] = []
  const seen = new Set<RejectionIssueId>()
  const add = (issue: DecodedIssue) => {
    if (!seen.has(issue.id)) {
      seen.add(issue.id)
      issues.push(issue)
    }
  }

  const mentionsHardcover = /\bhardcover\b|\bcase\s*laminate\b/i.test(text)
  const mentionsPaperback = /\bpaperback\b/i.test(text)
  const mentionsCover = /\bcover\b|\bspine\b|\bbarcode\b|\bback\s*cover\b|\bfront\s*cover\b/i.test(text)
  const mentionsNoBleed = /\bno[\s-]*bleed\b|\bwithout\s+bleed\b/i.test(text)
  const mentionsBleed = /\bbleed\b|0\.125|3\.2\s*mm|beyond\s+the\s+trim/i.test(text)

  // 1. Spine text too close to edge
  if (/\bspine\b/i.test(text) && /(too\s+close|too\s+little\s+space|0\.0625|1\.6\s*mm|wrap\s+onto|edge|margin|shift)/i.test(text)) {
    add({
      id: 'spine-text-margin',
      title: 'Spine text too close to spine folds',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP requires spine text to leave at least 0.0625″ (1.6 mm) clear on both sides of the spine to absorb bindery shift.',
      whatToCheck: 'Switch the Workbench to Full Cover mode, verify your exact page count and paper stock, and inspect the spine text safe strip.',
      nextAction: 'Shrink spine font size or center spine text strictly inside the safe strip (0.0625″ clear on both sides).',
      guideLabel: 'Paperback Spine Width & Cover guide',
      guideHref: `${base}guides/paperback-spine-width/`,
    })
  }

  // 2. Fewer than 79 pages for spine text
  if (/(fewer\s+than\s+79|under\s+79|less\s+than\s+79|\b79\s*pages?\b.*spine|spine.*\b79\s*pages?\b|can'?t\s+have\s+text\s+on\s+the\s+spine)/i.test(text)) {
    add({
      id: 'spine-min-pages',
      title: 'Book is under KDP’s 79-page minimum for spine text',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'Amazon KDP does not allow spine text on paperbacks with fewer than 79 pages (80 pages in Cover Creator).',
      whatToCheck: 'Check your manuscript page count — if it is under 79 pages, the spine must remain blank (background color/art only).',
      nextAction: 'Remove all text from the spine panel and re-export your single-page cover PDF.',
      guideLabel: 'KDP Spine Text 79-Page Minimum guide',
      guideHref: `${base}guides/kdp-spine-text-minimum-pages/`,
    })
  }

  // 3. Insufficient gutter / inside margin
  if (/\bgutter\b|\binside\s+margin/i.test(text)) {
    add({
      id: 'gutter-margin',
      title: 'Insufficient gutter (inside binding margin)',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP increases minimum inside (gutter) margin by page count: 24–150p = 0.375″, 151–300p = 0.5″, 301–500p = 0.625″, 501–700p = 0.75″, 701–828p = 0.875″.',
      whatToCheck: 'Turn on the Workbench Gutter & Safe overlays with your real page count to see whether text or page numbers enter the binding zone.',
      nextAction: 'Increase the inside/gutter margin in Word, InDesign, or Canva (mirrored left/right pages) and keep all text inside the safe box.',
      guideLabel: 'KDP Gutter Margins by Page Count guide',
      guideHref: `${base}guides/kdp-gutter-margins/`,
    })
  }

  // 4. Content outside margins / live area
  if (/(outside\s+the\s+margins?|live\s+area|safe\s+zone|extend\s+into\s+the\s+gutter|text\s+or\s+images?.*outside.*margin)/i.test(text)) {
    add({
      id: 'outside-margin',
      title: 'Text or essential elements outside the safe margin',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP requires essential text and borders to stay at least 0.25″ inside trim (no bleed) or 0.375″ inside the bleed edge (with bleed), plus the page-count gutter.',
      whatToCheck: 'Drop your PDF into the Workbench and step through the flagged page numbers with Trim, Safe, and Gutter overlays enabled.',
      nextAction: 'Move text, page numbers, speech bubbles, and intentional borders inward away from the red trim/safe lines.',
      guideLabel: 'Bleed vs No Bleed & Safe Margin guide',
      guideHref: `${base}guides/bleed-vs-no-bleed/`,
    })
  }

  // 5. Insufficient bleed
  if (mentionsBleed && !mentionsNoBleed) {
    add({
      id: 'bleed-insufficient',
      title: 'Insufficient 3-side bleed (+0.125″ outside, +0.25″ height)',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'For full-bleed interiors, artwork must extend 0.125″ (3.2 mm) past the top, bottom, and outside trim edges — and the PDF page size itself must include that bleed.',
      whatToCheck: 'Drop your interior PDF in the Workbench with "With bleed" selected to see exact 4-decimal width/height diffs on every page.',
      nextAction: 'Resize your document canvas to exact KDP bleed dimensions (e.g. 8.625″ × 8.75″ for 8.5″ × 8.5″) and pull edge art all the way out.',
      fixRecipeId: 'bleed-size',
      guideLabel: 'Bleed vs No Bleed guide',
      guideHref: `${base}guides/bleed-vs-no-bleed/`,
    })
  }

  // Split into sentence/line clauses so cover-size vs interior-size mismatches are not cross-triggered
  // and affirmative statements ("The cover/interior page size is correct.") never false-positive.
  const clauses = text
    .split(/[\n\r]+|(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean)
  const coverClauseRe = /\b(?:cover|full[\s-]?wrap|wrap\s+width|hardcover\s+cover|paperback\s+cover)\b/i
  const nonPageSizeSubjectRe = /\b(?:font|text|type|barcode|image|logo|margin)\s+size\b/i
  const interiorSizeSubjectRe =
    /(?:\bpage\s+size\b|\btrim\s+size\b|\binterior\s+(?:size|dimensions?)\b|\bmanuscript\s+(?:size|dimensions?)\b|\bdocument\s+(?:size|dimensions?)\b|\bpdf\s+(?:size|dimensions?)\b|expected[\s\S]{0,60}submitted|submitted[\s\S]{0,60}expected)/i
  const sizeMismatchEvidenceRe =
    /(?:expected[\s\S]{0,60}submitted|submitted[\s\S]{0,60}expected|wrong\s+size|size\s+mismatch|\bmismatch(?:ed|es)?\b|discrepanc|(?:do|does|did)\s+not\s+match|(?:doesn'?t|don'?t|didn'?t)\s+match|\bnot\s+correct\b|\bincorrect\b|\binvalid\b|too\s+(?:small|large|wide|narrow|short|tall)|resize\s+(?:your\s+)?(?:cover|manuscript|interior|file|pdf|pages?)|single[\s-]?page\s+(?:cover|wrap)|multi[\s-]?page\s+cover|exceeds?\s+(?:the\s+)?(?:trim|page|cover|max)|smaller\s+than|larger\s+than|differ(?:s|ent)?\s+from|(?:must|should)\s+be\s+\d)/i

  // 6. Page size ≠ trim size (interior PDF only; requires explicit page/trim subject + mismatch evidence)
  const hasInteriorSizeMismatch = clauses.some((c) => {
    if (!sizeMismatchEvidenceRe.test(c) || nonPageSizeSubjectRe.test(c)) return false
    if (coverClauseRe.test(c) && !/(page\s+size|interior|manuscript)/i.test(c)) return false
    return interiorSizeSubjectRe.test(c)
  })
  if (hasInteriorSizeMismatch) {
    add({
      id: 'page-size-mismatch',
      title: 'PDF page size does not match selected KDP trim + bleed',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'Even one mismatched page (such as a blank, copyright, or spread page) causes KDP Print Previewer to reject the interior PDF.',
      whatToCheck: 'Run Layer 1 in the Workbench to scan every page (up to 828p) and filter to the exact mismatched page numbers.',
      nextAction: 'Re-export every page as single pages at one uniform KDP dimension (never mixed sizes or 2-page reader spreads).',
      fixRecipeId: 'bleed-size',
      guideLabel: '8.5″ × 8.5″ Bleed Size guide',
      guideHref: `${base}guides/8-5x8-5-bleed-size/`,
    })
  }

  // 7. Cover size / dimensions mismatch (requires cover subject + explicit mismatch evidence, excluding font/barcode size)
  const hasCoverSizeMismatch = clauses.some(
    (c) => coverClauseRe.test(c) && sizeMismatchEvidenceRe.test(c) && !nonPageSizeSubjectRe.test(c),
  )
  if (hasCoverSizeMismatch) {
    add({
      id: 'cover-size-mismatch',
      title: 'Full-wrap cover PDF dimensions do not match book specs',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'Cover wrap width depends on trim width × 2 + spine thickness (page count × paper factor) + 0.25″ bleed (or hardcover board wrap). Changing page count or paper stock changes cover width.',
      whatToCheck: 'Switch the Workbench to Cover mode with your exact binding, trim, paper stock, and final interior page count, then drop your 1-page cover PDF.',
      nextAction: 'Rebuild the cover canvas to the exact recalculated wrap width/height and verify against KDP Cover Calculator.',
      guideLabel: mentionsHardcover ? 'Hardcover Cover Size guide' : 'Paperback Spine Width & Cover guide',
      guideHref: mentionsHardcover ? `${base}guides/hardcover-cover-size/` : `${base}guides/paperback-spine-width/`,
    })
  }

  // 7b. Back-cover ISBN barcode placement / validation
  if (/\bbar\s*codes?\b|two-stage\s+bar\s*code/i.test(text)) {
    add({
      id: 'barcode-placement',
      title: 'Back-cover ISBN barcode size, placement, or scan issue',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP suggests 2″ × 1.2″ (min 1.4″ × 0.8″), ≥0.25″ from spine and trim (hardcover: ≥0.76″ bottom, ≥0.25″ hinge), 100% black on solid white, upright, unflattened; text or images in the barcode area trigger rejection.',
      whatToCheck: 'Switch the Workbench to Cover mode (LTR, RTL, or Hardcover) and verify your back-cover blurb and artwork stay completely clear of the barcode zone shown on KDP’s official cover template.',
      nextAction: 'Easiest fix: remove your custom barcode and keep the barcode area empty so KDP adds a compliant barcode for free — or fix size/100% K black/clearance per KDP Barcodes Help.',
      guideLabel: 'KDP Barcode Size & Placement guide',
      guideHref: `${base}guides/kdp-barcode-placement/`,
    })
  }

  // 8. Unembedded fonts
  if (/(unembedded|not\s+embedded|embed(?:ded)?\s+(?:all\s+)?fonts?|fonts?\s+(?:are|were|must\s+be|should\s+be)\s+(?:not\s+)?(?:fully\s+)?embedded)/i.test(text)) {
    add({
      id: 'unembedded-fonts',
      title: 'Fonts are not fully embedded in the PDF',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP requires all drawn fonts to be Embedded or Embedded Subset so characters do not substitute or shift at the press.',
      whatToCheck: 'Drop your PDF into the Workbench and click "Check fonts & images" (Layer 3) to list every unembedded drawn font and exact page.',
      nextAction: 'Re-export with font embedding enabled (PDF/X-1a in InDesign/Affinity, or Save → Embed fonts in Word) and confirm in Acrobat Properties → Fonts.',
      fixRecipeId: 'embed-fonts',
      guideLabel: 'KDP Font Embedding guide',
      guideHref: `${base}guides/kdp-embed-fonts/`,
    })
  }

  // 9. Transparency / layers not flattened
  if (/(transparenc|flatten|unflattened|\blayers?\b)/i.test(text)) {
    add({
      id: 'transparency-layers',
      title: 'Transparencies or layers need flattening (G202145060)',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'Drop shadows, translucent overlays, and unmerged layers can print as dark boxes or missing elements on press.',
      whatToCheck: 'Run Layer 3 ("Check fonts & images") in the Workbench to pinpoint which pages actually draw transparency or declare OCG layers.',
      nextAction: 'Export PDF/X-1a (InDesign/Affinity) or flatten effects in your source app without unnecessarily rasterizing crisp body text.',
      fixRecipeId: 'transparency-structure',
      guideLabel: 'Flatten Transparency & Structure guide',
      guideHref: `${base}guides/kdp-flatten-pdf-transparency/`,
    })
  }

  // 10. Low image resolution (<300 DPI)
  if (/(resolution|300\s*dpi|dots\s+per\s+inch|low[\s-]?res|blurry|pixelated|under\s+300|below\s+300|\bppi\b)/i.test(text)) {
    add({
      id: 'low-resolution',
      title: 'Embedded images below 300 effective DPI / PPI',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP recommends at least 300 DPI at the actual printed size on the page. Scaling up a small image drops its effective PPI.',
      whatToCheck: 'Run Layer 3 ("Check fonts & images") in the Workbench to inspect unrounded effective PPI per image placement.',
      nextAction: 'Replace flagged images with higher-pixel originals or reduce their placed size, and turn off PDF downsampling on export.',
      fixRecipeId: 'low-ppi',
      guideLabel: 'KDP 300 DPI Resolution guide',
      guideHref: `${base}guides/kdp-300-dpi/`,
    })
  }

  // 11. Crop marks / printer marks / surrounding white space
  if (/(crop\s*marks?|printer\s*marks?|trim\s*marks?|registration\s*marks?|surrounding\s+white\s+space)/i.test(text)) {
    add({
      id: 'crop-marks',
      title: 'Crop marks, printer marks, or extra white border detected',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP forbids crop marks and printer marks, and extra MediaBox area outside CropBox can shift sizing.',
      whatToCheck: 'Run Layer 2 ("Check print boxes") in the Workbench to compare MediaBox vs CropBox/TrimBox and reveal hidden margins.',
      nextAction: 'Re-export directly at exact KDP dimensions with all crop/bleed/printer marks unchecked (do not just crop a PDF in Acrobat).',
      fixRecipeId: 'crop-marks-box',
      guideLabel: 'Crop Marks & Page Boxes guide',
      guideHref: `${base}guides/kdp-pdf-crop-marks/`,
    })
  }

  // 12. Too many consecutive blank pages
  if (/(blank\s+pages?|consecutive\s+blank)/i.test(text)) {
    add({
      id: 'blank-pages',
      title: 'Too many consecutive blank pages',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP allows no more than 4 consecutive blank pages at the beginning or middle of a manuscript, and no more than 10 at the end.',
      whatToCheck: 'Count consecutive blank pages in your interior PDF (especially around chapter breaks or back matter).',
      nextAction: 'Remove extra blank pages or add intentional content (such as section titles or notes lines) where appropriate.',
      guideLabel: 'KDP Page Count & Blank Page Rules guide',
      guideHref: `${base}guides/kdp-page-count-requirements/`,
    })
  }

  // 13. Template placeholder text
  if (/(placeholder|template\s+text|lorem\s+ipsum|sample\s+text)/i.test(text)) {
    add({
      id: 'placeholder-text',
      title: 'Unedited template placeholder text left in file',
      basis: 'KDP help / previewer pattern',
      whyItHappens: 'KDP rejects manuscripts or covers that still contain default template instructions, guide labels, or placeholder text.',
      whatToCheck: 'Inspect cover template layers and front/back matter pages for leftover guide text or hidden template layers.',
      nextAction: 'Delete or hide template guide layers before exporting your final print PDF.',
    })
  }

  // 14. General PDF readability check (not an official KDP verbatim quote)
  if (/(encrypted|password[\s-]?protect|locked\s+pdf|security\s+restriction)/i.test(text)) {
    add({
      id: 'encrypted-pdf',
      title: 'Password-protected or encrypted PDF',
      basis: 'General PDF check',
      whyItHappens: 'Print upload pipelines require an unlocked PDF without password protection or printing restrictions.',
      whatToCheck: 'Check File → Properties → Security in Adobe Acrobat Reader to confirm Security Method is "No Security".',
      nextAction: 'Re-export an unlocked, unencrypted PDF from your source app before uploading.',
    })
  }

  const extractedPages = extractPageNumbers(text)
  const detectedPairs = extractDimensionPairs(text)
  const detectedDimensions = Array.from(new Set(detectedPairs.map(p => p.raw))).slice(0, 6)
  const bookPages = extractBookPageCount(text)

  const explicitBinding: BindingType | undefined = mentionsHardcover
    ? 'hardcover'
    : mentionsPaperback
      ? 'paperback'
      : undefined
  const explicitView: PageView | undefined = mentionsHardcover
    ? 'cover'
    : (mentionsCover && !seen.has('page-size-mismatch') && !seen.has('bleed-insufficient'))
      ? 'cover'
      : undefined
  const explicitBleed: boolean | undefined = mentionsNoBleed
    ? false
    : mentionsBleed
      ? true
      : undefined

  // Prioritize `expected` dimensions first; ignore `submitted` if an `expected` or `neutral` candidate exists.
  const allCandidates = matchTrimCandidates(detectedPairs, mentionsHardcover)
  const expectedCandidates = allCandidates.filter(c => c.role === 'expected')
  const neutralCandidates = allCandidates.filter(c => c.role === 'neutral')
  const primaryPool = expectedCandidates.length > 0
    ? expectedCandidates
    : neutralCandidates.length > 0
      ? neutralCandidates
      : allCandidates

  // Deduplicate candidates by binding + trimId (prefer matchedBleedSize=true if same trim appears twice)
  const uniqueByTrim = new Map<string, TrimMatch>()
  for (const c of primaryPool) {
    const key = `${c.lookup.binding}:${c.lookup.id}`
    const prev = uniqueByTrim.get(key)
    if (!prev || (!prev.matchedBleedSize && c.matchedBleedSize)) {
      uniqueByTrim.set(key, c)
    }
  }
  const distinctTrims = Array.from(uniqueByTrim.values())

  let suggestedPreset: DecodedPreset | null = null
  const presetChoices: DecodedPreset[] = []

  if (distinctTrims.length === 1) {
    const chosen = distinctTrims[0]
    const bleedVal = chosen.matchedBleedSize ? true : explicitBleed
    const viewVal = chosen.lookup.binding === 'hardcover'
      ? 'cover'
      : explicitView ?? (seen.has('page-size-mismatch') || seen.has('bleed-insufficient') ? 'right' : undefined)
    suggestedPreset = buildPartialPreset({
      binding: chosen.lookup.binding,
      trim: chosen.lookup,
      view: viewVal,
      bleed: bleedVal,
      pages: bookPages,
    })
  } else if (distinctTrims.length > 1) {
    // Multiple conflicting trims detected: let the user choose explicitly instead of silently guessing
    for (const c of distinctTrims) {
      const p = buildPartialPreset({
        binding: c.lookup.binding,
        trim: c.lookup,
        view: c.lookup.binding === 'hardcover' ? 'cover' : explicitView,
        bleed: c.matchedBleedSize ? true : explicitBleed,
        pages: bookPages,
      })
      if (p) presetChoices.push(p)
    }
  } else {
    // No trim size explicitly detected: only suggest the explicitly mentioned parameters (preserve current trim!)
    suggestedPreset = buildPartialPreset({
      binding: explicitBinding,
      view: explicitView,
      bleed: explicitBleed,
      pages: bookPages,
    })
  }

  const recipeIds = issues
    .map(i => i.fixRecipeId)
    .filter((id): id is FixRecipeId => Boolean(id))
  const fixRecipes = matchFixRecipes(recipeIds, base)

  return {
    issues,
    fixRecipes,
    extractedPages,
    detectedDimensions,
    suggestedPreset,
    presetChoices,
    unrecognized: issues.length === 0,
  }
}
