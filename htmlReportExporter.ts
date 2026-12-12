import { matchFixRecipes, type FixRecipeId } from './fixRecipes'

export type LayerRunState = 'NOT_RUN' | 'COMPLETE' | 'PARTIAL' | 'CAPPED'

export type FlaggedPageSnapshot = {
  pageNumber: number
  measuredWidthIn: number | null
  measuredHeightIn: number | null
  widthDeltaIn: number | null
  heightDeltaIn: number | null
  sizeStatus: 'EXACT' | 'NEAR' | 'MISMATCH' | 'READ_ERROR'
  sizeCode: 'EXACT' | 'NEAR' | 'MISSING_BLEED' | 'SPREAD' | 'ROTATED' | 'DIMENSION_DIFF' | 'READ_ERROR'
  boxSeverity: 'NOT_RUN' | 'OK' | 'INFO' | 'WARN'
  boxFlags: string[]
  unembeddedDrawnCount: number
  lowPpiCount: number
  minPpi: number | null
  transparencyState: 'NOT_RUN' | 'NONE' | 'USED' | 'DECLARED_ONLY'
  annotationCount: number
}

/**
 * Strictly allowlisted, privacy-safe preflight report snapshot.
 * Never includes source filenames, file paths, author metadata, manuscript text,
 * thumbnails, hyperlinks, raw font names, bookmark/annotation text, exception strings,
 * or pasted rejection emails.
 */
export type HtmlReportSnapshot = {
  generatedDate: string
  sampleExcerpt: boolean
  setup: {
    binding: 'Paperback' | 'Case Laminate Hardcover'
    trimLabel: string
    direction: 'LTR' | 'RTL'
    viewLabel: string
    bleedLabel: 'With Bleed' | 'No Bleed' | 'Cover Wrap'
    paperLabel: string
    expectedWidthIn: number
    expectedHeightIn: number
    targetPxWidth: number
    targetPxHeight: number
    configuredPages: number
    bindingValid: boolean
    bindingRangeMin: number
    bindingRangeMax: number
    coverMultiPageWarning: boolean
  }
  layer1: {
    state: LayerRunState
    inspectedPages: number
    totalPages: number
    uncheckedPages: number
    failedPageCount: number
    exactCount: number
    nearCount: number
    mismatchCount: number
    readErrorCount: number
  }
  layer2: {
    state: LayerRunState
    inspectedPages: number
    uncheckedPages: number
    warnPageCount: number
    infoPageCount: number
  }
  layer3: {
    state: LayerRunState
    inspectedPages: number
    uncheckedPages: number
    hasCoverageGaps: boolean
    unembeddedDrawnFonts: number
    unembeddedSelectedOnlyFonts: number
    unembeddedDeclaredOnlyFonts: number
    totalRasterPlacements: number
    totalMaskPlacements: number
    lowPpiCount: number
    minRasterPpi: number | null
    transparencyPages: number
    ocgLayerCount: number
    bookmarkCount: number
    annotationTotal: number
    encryptedDetected: boolean
  }
  flaggedPages: FlaggedPageSnapshot[]
  matchedRecipeIds: FixRecipeId[]
}

const SAFE_BOX_FLAGS = new Set([
  'DISJOINT_CROPBOX',
  'CROP_OUTSIDE_MEDIA',
  'TRIM_OUTSIDE_MEDIA',
  'BLEED_OUTSIDE_MEDIA',
  'HIDDEN_MEDIABOX_AREA',
  'INVALID_BOX',
  'READ_ERROR',
])

const SIZE_CODE_LABELS: Record<FlaggedPageSnapshot['sizeCode'], string> = {
  EXACT: 'Exact target size',
  NEAR: 'Minor delta (<= 0.020 in)',
  MISSING_BLEED: 'Missing 0.125 in outer bleed',
  SPREAD: '2-page spread detected',
  ROTATED: 'Rotated orientation',
  DIMENSION_DIFF: 'Dimensions differ from target',
  READ_ERROR: 'Page failed to read',
}

function fmtIn4(n: number): string {
  return Number.isFinite(n) ? n.toFixed(4) : '0.0000'
}

function fmtSigned4(n: number): string {
  if (!Number.isFinite(n)) return '0.0000'
  return `${n > 0 ? '+' : ''}${n.toFixed(4)}`
}

function sanitizeInt(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0
}

function computeVerdict(snap: HtmlReportSnapshot): {
  code: 'ISSUES_FOUND' | 'INCOMPLETE_CHECKS' | 'ALL_RUN_CHECKS_CLEAR'
  title: string
  detail: string
} {
  const hasCoverageGap =
    snap.layer1.state !== 'COMPLETE' ||
    snap.layer1.uncheckedPages > 0 ||
    snap.layer1.readErrorCount > 0 ||
    snap.layer2.state !== 'COMPLETE' ||
    snap.layer2.uncheckedPages > 0 ||
    snap.layer3.state !== 'COMPLETE' ||
    snap.layer3.uncheckedPages > 0 ||
    snap.layer3.hasCoverageGaps

  const hasIssues =
    snap.flaggedPages.length > 0 ||
    snap.setup.coverMultiPageWarning ||
    (!snap.sampleExcerpt && !snap.setup.bindingValid) ||
    snap.layer3.unembeddedDrawnFonts > 0 ||
    snap.layer3.lowPpiCount > 0 ||
    snap.layer3.transparencyPages > 0 ||
    snap.layer3.bookmarkCount > 0 ||
    snap.layer3.annotationTotal > 0 ||
    snap.layer3.ocgLayerCount > 0 ||
    snap.layer3.encryptedDetected

  if (hasIssues) {
    return {
      code: 'ISSUES_FOUND',
      title: hasCoverageGap
        ? 'Actionable Issues Found (Checks Partially Covered)'
        : 'Actionable Issues Found',
      detail: hasCoverageGap
        ? 'One or more KDP print risks were detected, and not all 3 inspection layers completed across every page. Review both the flagged pages and coverage gaps below.'
        : 'One or more KDP print risks were detected across the inspected pages. Apply the matched fixes below and re-check before uploading to KDP Print Previewer.',
    }
  }

  if (hasCoverageGap) {
    return {
      code: 'INCOMPLETE_CHECKS',
      title: 'Checks Incomplete — Cannot Mark All Clear',
      detail: 'No issues were found in the checks that ran, but one or more layers were not run, stopped early, capped, or had unreadable content. Run all 3 layers across all pages for full coverage.',
    }
  }

  return {
    code: 'ALL_RUN_CHECKS_CLEAR',
    title: 'All 3 Local Preflight Layers Clear',
    detail: 'All inspected pages matched target dimensions, page boxes, font embedding, 300 PPI, and structure checks. Final print approval always remains with Amazon KDP Print Previewer.',
  }
}

const INLINE_REPORT_CSS = `
  @page { size: auto; margin: 13mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #f6f5ee;
    color: #16211c;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 13px;
    line-height: 1.5;
  }
  .wrap { max-width: 920px; margin: 0 auto; padding: 24px 20px 36px; }
  .sheet {
    background: #ffffff;
    border: 1px solid #cfd5c9;
    border-radius: 8px;
    padding: 24px 26px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 2px solid #193c32;
  }
  .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #193c32; }
  h1 { margin: 4px 0 2px; font-size: 22px; line-height: 1.2; color: #141d18; }
  .sub { margin: 0; font-size: 12px; color: #4d5d55; }
  .meta-box { text-align: right; font-size: 11.5px; color: #4d5d55; }
  .verdict {
    margin: 16px 0;
    padding: 13px 15px;
    border-radius: 6px;
    border: 1.5px solid #193c32;
    background: #eef5ee;
  }
  .verdict.warn { border-color: #9c3b28; background: #fdf1ee; }
  .verdict.incomplete { border-color: #8f5609; background: #fdf7e6; }
  .verdict strong { display: block; font-size: 15px; color: #141d18; margin-bottom: 3px; }
  .verdict p { margin: 0; font-size: 12.5px; color: #2b3a33; }
  h2 {
    margin: 20px 0 8px;
    font-size: 14.5px;
    color: #193c32;
    border-bottom: 1px solid #d9ded3;
    padding-bottom: 4px;
  }
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .card {
    border: 1px solid #cfd5c9;
    border-radius: 6px;
    padding: 10px 12px;
    background: #faf9f3;
    break-inside: avoid;
  }
  .card-title { font-size: 11px; font-weight: 700; text-transform: uppercase; color: #4d5d55; letter-spacing: 0.04em; }
  .card-val { font-size: 14px; font-weight: 700; color: #141d18; margin: 3px 0; }
  .card-note { font-size: 11.5px; color: #45544c; margin: 0; overflow-wrap: anywhere; }
  .kv { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12px; }
  .kv th, .kv td { border: 1px solid #d7dcd1; padding: 6px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
  .kv.flagged-table th:first-child, .kv.flagged-table td:first-child { white-space: nowrap; overflow-wrap: normal; word-break: normal; width: 1%; }
  .kv th { background: #f0f2ea; color: #193c32; font-weight: 700; }
  .mono { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; font-size: 11.5px; }
  .badge {
    display: inline-block;
    max-width: 100%;
    border: 1px solid #55645c;
    border-radius: 3px;
    padding: 1px 6px;
    font-size: 10.5px;
    font-weight: 700;
    margin: 1px 3px 1px 0;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .badge-fail { border-color: #9c3b28; color: #8c2f1f; background: #fbeae6; }
  .badge-warn { border-color: #8f5609; color: #784606; background: #fcf3dc; }
  .badge-ok { border-color: #25533b; color: #1d4a33; background: #e9f3eb; }
  .recipe {
    border: 1px solid #cfd5c9;
    border-radius: 6px;
    padding: 11px 13px;
    background: #faf9f3;
    margin-bottom: 10px;
    break-inside: avoid;
  }
  .recipe strong { display: block; font-size: 13.5px; color: #193c32; margin-bottom: 3px; }
  .recipe p { margin: 0 0 6px; font-size: 12px; color: #45544c; }
  .recipe ul { margin: 0; padding-left: 18px; font-size: 12px; }
  .recipe li { margin-bottom: 3px; }
  .foot {
    margin-top: 20px;
    padding-top: 10px;
    border-top: 1px solid #cfd5c9;
    font-size: 11px;
    color: #526159;
    display: grid;
    gap: 4px;
  }
  @media screen and (max-width: 680px) {
    .wrap { padding: 12px 10px 24px; }
    .sheet { padding: 16px 14px; }
    .grid { grid-template-columns: minmax(0, 1fr); }
    .meta-box { text-align: left; }
    .kv.setup-table, .kv.setup-table tbody, .kv.setup-table tr, .kv.setup-table th, .kv.setup-table td {
      display: block;
      width: 100%;
    }
    .kv.setup-table tr {
      border: 1px solid #d7dcd1;
      border-radius: 6px;
      margin-bottom: 8px;
      overflow: hidden;
    }
    .kv.setup-table th, .kv.setup-table td { border: 0; }
    .kv.setup-table td { border-top: 1px solid #e4e7de; }
    .kv.flagged-table thead { display: none; }
    .kv.flagged-table, .kv.flagged-table tbody, .kv.flagged-table tr, .kv.flagged-table td {
      display: block;
      width: 100%;
    }
    .kv.flagged-table tr {
      border: 1px solid #cfd5c9;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      background: #faf9f3;
    }
    .kv.flagged-table td {
      border: 0;
      padding: 4px 0;
      width: 100% !important;
      white-space: normal !important;
    }
    .kv.flagged-table td + td {
      border-top: 1px solid #e3e6dc;
      margin-top: 4px;
      padding-top: 6px;
    }
    .kv.flagged-table td::before {
      content: attr(data-label);
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      color: #4d5d55;
      margin-bottom: 2px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    }
  }
  @media print {
    html, body { background: #ffffff; color: #000000; }
    .wrap { max-width: none; padding: 0; }
    .sheet { border: 0; border-radius: 0; padding: 0; }
    h2 { break-after: avoid; page-break-after: avoid; }
    h2 + .grid, h2 + .kv, h2 + .sub, h2 + .recipe { break-before: avoid; page-break-before: avoid; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .card, .verdict, .recipe, .recipe li { break-inside: avoid; page-break-inside: avoid; background: #ffffff !important; }
    .recipe > strong, .recipe > p { break-after: avoid; page-break-after: avoid; }
    .badge { background: #ffffff !important; color: #000000 !important; border: 1px solid #000000 !important; }
  }
`.trim()

function el(doc: Document, tag: string, className?: string, text?: string): HTMLElement {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * Generates a self-contained, zero-script, zero-network, print-ready HTML report
 * using strict DOM textContent construction (OWASP XSS prevention) and allowlisted data only.
 */
export function buildOfflineHtmlReport(snapshot: HtmlReportSnapshot): string {
  const doc = document.implementation.createHTMLDocument('The Proof Desk — KDP Preflight Report')
  doc.documentElement.setAttribute('lang', 'en')

  const metaCharset = doc.createElement('meta')
  metaCharset.setAttribute('charset', 'utf-8')
  doc.head.appendChild(metaCharset)

  const metaViewport = doc.createElement('meta')
  metaViewport.setAttribute('name', 'viewport')
  metaViewport.setAttribute('content', 'width=device-width, initial-scale=1')
  doc.head.appendChild(metaViewport)

  const metaCsp = doc.createElement('meta')
  metaCsp.setAttribute('http-equiv', 'Content-Security-Policy')
  metaCsp.setAttribute(
    'content',
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; script-src 'none'; base-uri 'none'; form-action 'none';",
  )
  doc.head.appendChild(metaCsp)

  const style = doc.createElement('style')
  style.textContent = INLINE_REPORT_CSS
  doc.head.appendChild(style)

  const wrap = el(doc, 'div', 'wrap')
  const sheet = el(doc, 'main', 'sheet')
  wrap.appendChild(sheet)
  doc.body.appendChild(wrap)

  // Header
  const head = el(doc, 'header', 'head')
  const leftHead = el(doc, 'div')
  leftHead.appendChild(el(doc, 'div', 'brand', 'The Proof Desk · Offline KDP Preflight Report'))
  leftHead.appendChild(el(doc, 'h1', undefined, 'Print PDF Preflight Audit Summary'))
  leftHead.appendChild(
    el(
      doc,
      'p',
      'sub',
      'Sanitized client-ready report · Generated 100% locally · Zero filenames, text, links, or manuscript data included.',
    ),
  )
  const rightHead = el(doc, 'div', 'meta-box')
  rightHead.appendChild(el(doc, 'div', undefined, `Report Date: ${snapshot.generatedDate}`))
  rightHead.appendChild(
    el(
      doc,
      'div',
      undefined,
      snapshot.sampleExcerpt ? 'Mode: 4-page built-in sample excerpt' : 'Mode: Local PDF inspection',
    ),
  )
  head.appendChild(leftHead)
  head.appendChild(rightHead)
  sheet.appendChild(head)

  // Verdict banner
  const verdict = computeVerdict(snapshot)
  const verdictClass =
    verdict.code === 'ISSUES_FOUND'
      ? 'verdict warn'
      : verdict.code === 'INCOMPLETE_CHECKS'
        ? 'verdict incomplete'
        : 'verdict'
  const verdictBox = el(doc, 'section', verdictClass)
  verdictBox.appendChild(el(doc, 'strong', undefined, verdict.title))
  verdictBox.appendChild(el(doc, 'p', undefined, verdict.detail))
  sheet.appendChild(verdictBox)

  // 1. Preset & Coverage Summary
  sheet.appendChild(el(doc, 'h2', undefined, '1. Inspection Coverage & Setup'))

  const grid = el(doc, 'div', 'grid')

  const l1Card = el(doc, 'div', 'card')
  l1Card.appendChild(el(doc, 'div', 'card-title', 'Layer 1 · Page Dimensions'))
  l1Card.appendChild(
    el(
      doc,
      'div',
      'card-val',
      `${snapshot.layer1.state} (${sanitizeInt(snapshot.layer1.inspectedPages)} / ${sanitizeInt(snapshot.layer1.totalPages)}p)`,
    ),
  )
  l1Card.appendChild(
    el(
      doc,
      'p',
      'card-note',
      `Exact: ${sanitizeInt(snapshot.layer1.exactCount)} · Near: ${sanitizeInt(snapshot.layer1.nearCount)} · Mismatch: ${sanitizeInt(snapshot.layer1.mismatchCount)} · Read errors: ${sanitizeInt(snapshot.layer1.readErrorCount)} · Unchecked: ${sanitizeInt(snapshot.layer1.uncheckedPages)}`,
    ),
  )
  grid.appendChild(l1Card)

  const totalDocPages = sanitizeInt(snapshot.layer1.totalPages)

  const l2Card = el(doc, 'div', 'card')
  l2Card.appendChild(el(doc, 'div', 'card-title', 'Layer 2 · 4 PDF Page Boxes'))
  l2Card.appendChild(
    el(
      doc,
      'div',
      'card-val',
      snapshot.layer2.state === 'NOT_RUN'
        ? 'NOT RUN (Coverage gap)'
        : `${snapshot.layer2.state} (${sanitizeInt(snapshot.layer2.inspectedPages)} / ${totalDocPages}p checked)`,
    ),
  )
  l2Card.appendChild(
    el(
      doc,
      'p',
      'card-note',
      snapshot.layer2.state === 'NOT_RUN'
        ? `Print box inspection was not run (${totalDocPages} unchecked).`
        : `Checked: ${sanitizeInt(snapshot.layer2.inspectedPages)}/${totalDocPages}p · Unchecked: ${sanitizeInt(snapshot.layer2.uncheckedPages)} · Warn pages: ${sanitizeInt(snapshot.layer2.warnPageCount)} · Advisory pages: ${sanitizeInt(snapshot.layer2.infoPageCount)}`,
    ),
  )
  grid.appendChild(l2Card)

  const l3Card = el(doc, 'div', 'card')
  l3Card.appendChild(el(doc, 'div', 'card-title', 'Layer 3 · Fonts, PPI & Structure'))
  l3Card.appendChild(
    el(
      doc,
      'div',
      'card-val',
      snapshot.layer3.state === 'NOT_RUN'
        ? 'NOT RUN (Coverage gap)'
        : `${snapshot.layer3.state} (${sanitizeInt(snapshot.layer3.inspectedPages)} / ${totalDocPages}p checked)`,
    ),
  )
  l3Card.appendChild(
    el(
      doc,
      'p',
      'card-note',
      snapshot.layer3.state === 'NOT_RUN'
        ? `Fonts, embedded image PPI, and KDP structure audit was not run (${totalDocPages} unchecked).`
        : `Checked: ${sanitizeInt(snapshot.layer3.inspectedPages)}/${totalDocPages}p · Unchecked: ${sanitizeInt(snapshot.layer3.uncheckedPages)} · Checked-page parser gaps: ${snapshot.layer3.hasCoverageGaps ? 'YES' : 'None'} · Unembedded drawn fonts: ${sanitizeInt(snapshot.layer3.unembeddedDrawnFonts)} · <300 PPI images: ${sanitizeInt(snapshot.layer3.lowPpiCount)} · Min PPI: ${snapshot.layer3.minRasterPpi !== null ? snapshot.layer3.minRasterPpi.toFixed(1) : 'N/A'} · Transparency pages: ${sanitizeInt(snapshot.layer3.transparencyPages)} · Bookmarks: ${sanitizeInt(snapshot.layer3.bookmarkCount)} · Annotations: ${sanitizeInt(snapshot.layer3.annotationTotal)}`,
    ),
  )
  grid.appendChild(l3Card)
  sheet.appendChild(grid)

  // Setup KV table
  const setupTable = el(doc, 'table', 'kv setup-table')
  const setupBody = doc.createElement('tbody')
  const setupRows: [string, string][] = [
    ['Binding & Trim Preset', `${snapshot.setup.binding} · ${snapshot.setup.trimLabel} · ${snapshot.setup.direction}`],
    ['View & Bleed Mode', `${snapshot.setup.viewLabel} · ${snapshot.setup.bleedLabel} · ${snapshot.setup.paperLabel}`],
    [
      'Target Page Size',
      `${fmtIn4(snapshot.setup.expectedWidthIn)}" x ${fmtIn4(snapshot.setup.expectedHeightIn)}" (${sanitizeInt(snapshot.setup.targetPxWidth)} x ${sanitizeInt(snapshot.setup.targetPxHeight)} px @ 300 DPI)`,
    ],
    [
      'Binding Page-Count Check',
      snapshot.sampleExcerpt
        ? `Sample excerpt (${sanitizeInt(snapshot.layer1.totalPages)}p demo; real KDP range ${sanitizeInt(snapshot.setup.bindingRangeMin)}-${sanitizeInt(snapshot.setup.bindingRangeMax)}p)`
        : snapshot.setup.bindingValid
          ? `PASS (${sanitizeInt(snapshot.setup.configuredPages)}p within ${sanitizeInt(snapshot.setup.bindingRangeMin)}-${sanitizeInt(snapshot.setup.bindingRangeMax)}p)`
          : `OUT OF RANGE (${sanitizeInt(snapshot.setup.configuredPages)}p; KDP requires ${sanitizeInt(snapshot.setup.bindingRangeMin)}-${sanitizeInt(snapshot.setup.bindingRangeMax)}p)`,
    ],
  ]
  if (snapshot.setup.coverMultiPageWarning) {
    setupRows.push(['Cover Page-Count Warning', 'Cover mode expects a single 1-page full-wrap cover PDF.'])
  }
  if (snapshot.layer3.state !== 'NOT_RUN') {
    setupRows.push([
      'Document-Level Structure',
      `Raster placements: ${sanitizeInt(snapshot.layer3.totalRasterPlacements)} · Mask placements: ${sanitizeInt(snapshot.layer3.totalMaskPlacements)} · OCG layers: ${sanitizeInt(snapshot.layer3.ocgLayerCount)} · Bookmarks: ${sanitizeInt(snapshot.layer3.bookmarkCount)} · Annotations: ${sanitizeInt(snapshot.layer3.annotationTotal)} · Encrypted: ${snapshot.layer3.encryptedDetected ? 'YES' : 'No'}`,
    ])
  }
  for (const [k, v] of setupRows) {
    const tr = doc.createElement('tr')
    tr.appendChild(el(doc, 'th', undefined, k))
    tr.appendChild(el(doc, 'td', undefined, v))
    setupBody.appendChild(tr)
  }
  setupTable.appendChild(setupBody)
  sheet.appendChild(setupTable)

  // 2. Flagged Pages Table
  sheet.appendChild(
    el(
      doc,
      'h2',
      undefined,
      `2. Flagged Pages & Measured Deltas (${snapshot.flaggedPages.length} flagged page${snapshot.flaggedPages.length === 1 ? '' : 's'})`,
    ),
  )

  if (snapshot.flaggedPages.length === 0) {
    sheet.appendChild(
      el(
        doc,
        'p',
        'sub',
        'No individual pages were flagged by the layers that ran. Check Section 1 above for any unrun layers or document-level notices.',
      ),
    )
  } else {
    const table = el(doc, 'table', 'kv flagged-table')
    const thead = doc.createElement('thead')
    const headRow = doc.createElement('tr')
    for (const col of ['Page', 'Measured (in)', 'Delta W / H (in)', 'Size Status', 'Boxes / Deep Findings']) {
      headRow.appendChild(el(doc, 'th', undefined, col))
    }
    thead.appendChild(headRow)
    table.appendChild(thead)

    const tbody = doc.createElement('tbody')
    for (const row of snapshot.flaggedPages) {
      const tr = doc.createElement('tr')
      const pageTd = el(doc, 'td', 'mono', `P${sanitizeInt(row.pageNumber)}`)
      pageTd.setAttribute('data-label', 'Page')
      tr.appendChild(pageTd)

      const measTd = el(
        doc,
        'td',
        'mono',
        row.measuredWidthIn !== null && row.measuredHeightIn !== null
          ? `${fmtIn4(row.measuredWidthIn)} x ${fmtIn4(row.measuredHeightIn)}`
          : 'UNREADABLE',
      )
      measTd.setAttribute('data-label', 'Measured (in)')
      tr.appendChild(measTd)

      const deltaTd = el(
        doc,
        'td',
        'mono',
        row.widthDeltaIn !== null && row.heightDeltaIn !== null
          ? `${fmtSigned4(row.widthDeltaIn)} / ${fmtSigned4(row.heightDeltaIn)}`
          : 'N/A',
      )
      deltaTd.setAttribute('data-label', 'Delta W / H (in)')
      tr.appendChild(deltaTd)

      const sizeTd = doc.createElement('td')
      sizeTd.setAttribute('data-label', 'Size Status')
      const sizeBadgeClass =
        row.sizeStatus === 'EXACT' ? 'badge badge-ok' : row.sizeStatus === 'NEAR' ? 'badge badge-warn' : 'badge badge-fail'
      sizeTd.appendChild(el(doc, 'span', sizeBadgeClass, row.sizeStatus))
      sizeTd.appendChild(el(doc, 'div', 'card-note', SIZE_CODE_LABELS[row.sizeCode] ?? 'Check dimensions'))
      tr.appendChild(sizeTd)

      const findTd = doc.createElement('td')
      findTd.setAttribute('data-label', 'Boxes / Deep Findings')
      const safeFlags = row.boxFlags.filter(f => SAFE_BOX_FLAGS.has(f))
      if (row.boxSeverity === 'WARN' || row.boxSeverity === 'INFO') {
        findTd.appendChild(
          el(
            doc,
            'span',
            row.boxSeverity === 'WARN' ? 'badge badge-warn' : 'badge',
            safeFlags.length > 0 ? `BOX: ${safeFlags.join(', ')}` : `BOX_${row.boxSeverity}`,
          ),
        )
      }
      if (row.unembeddedDrawnCount > 0) {
        findTd.appendChild(
          el(doc, 'span', 'badge badge-fail', `UNEMBEDDED_DRAWN_FONTS: ${sanitizeInt(row.unembeddedDrawnCount)}`),
        )
      }
      if (row.lowPpiCount > 0) {
        const minStr = row.minPpi !== null ? ` (min ${row.minPpi.toFixed(1)} PPI)` : ''
        findTd.appendChild(
          el(doc, 'span', 'badge badge-fail', `LOW_PPI_IMAGES: ${sanitizeInt(row.lowPpiCount)}${minStr}`),
        )
      }
      if (row.transparencyState === 'USED') {
        findTd.appendChild(el(doc, 'span', 'badge badge-warn', 'TRANSPARENCY_USED'))
      }
      if (row.annotationCount > 0) {
        findTd.appendChild(
          el(doc, 'span', 'badge badge-warn', `ANNOTATIONS: ${sanitizeInt(row.annotationCount)}`),
        )
      }
      if (findTd.childNodes.length === 0) {
        findTd.appendChild(el(doc, 'span', 'card-note', 'Size finding only'))
      }
      tr.appendChild(findTd)
      tbody.appendChild(tr)
    }
    table.appendChild(tbody)
    sheet.appendChild(table)
  }

  // 3. Matched Fix Steps
  const recipes = matchFixRecipes(snapshot.matchedRecipeIds, '/')
  sheet.appendChild(
    el(
      doc,
      'h2',
      undefined,
      `3. Recommended Fix Steps (${recipes.length} matched recipe${recipes.length === 1 ? '' : 's'})`,
    ),
  )

  if (recipes.length === 0) {
    sheet.appendChild(
      el(
        doc,
        'p',
        'sub',
        'No matched fix recipes triggered for the layers that ran. Always verify your final uploaded PDF inside Amazon KDP Print Previewer.',
      ),
    )
  } else {
    for (const recipe of recipes) {
      const box = el(doc, 'section', 'recipe')
      box.appendChild(el(doc, 'strong', undefined, recipe.title))
      box.appendChild(el(doc, 'p', undefined, recipe.summary))
      const ul = doc.createElement('ul')
      for (const step of recipe.steps) {
        const li = doc.createElement('li')
        li.appendChild(el(doc, 'b', undefined, `${step.app}: `))
        li.appendChild(doc.createTextNode(step.text))
        ul.appendChild(li)
      }
      box.appendChild(ul)
      sheet.appendChild(box)
    }
  }

  // Footer & print instructions
  const foot = el(doc, 'footer', 'foot')
  foot.appendChild(
    el(
      doc,
      'div',
      undefined,
      'Print / Save as PDF Tip: Open this file in any browser, press Ctrl+P / Cmd+P, select Save as PDF, and uncheck "Headers and footers" in browser print settings so local file paths are not stamped on the page.',
    ),
  )
  foot.appendChild(
    el(
      doc,
      'div',
      undefined,
      'Privacy Guarantee: This standalone HTML file contains zero JavaScript, zero external resources, and omits source filenames, paths, raw font names, manuscript text, links, bookmark/annotation text, and rejection emails.',
    ),
  )
  foot.appendChild(
    el(
      doc,
      'div',
      undefined,
      'Disclaimer: Reports measurements against published Amazon KDP print specifications to help reduce rejection risk. Final print approval always stays with Amazon KDP Print Previewer.',
    ),
  )
  sheet.appendChild(foot)

  return `<!doctype html>\n${doc.documentElement.outerHTML}\n`
}
