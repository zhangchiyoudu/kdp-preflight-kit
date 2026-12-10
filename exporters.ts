import type { AnyTrim, Geometry, PageView, PdfDiagnosis } from './geometry'
import type { PageBoxInspection } from './pdfBoxParser'
import type { FontAuditEntry, PageDeepAudit, PdfStructureSummary } from './pdfDeepAudit'

const fmtIn = (n: number) => Number(n.toFixed(3)).toString()
const fmtIn4 = (n: number) => n.toFixed(4)
const fmtSigned4 = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(4)}`
const fmtMm = (n: number) => (Math.round((n + 1e-9) * 100) / 100).toFixed(2)

export type PdfReportRow = {
  pageNumber: number
  boxRead: string
  readError?: string
  diagnosis: PdfDiagnosis | null
  boxes?: PageBoxInspection | null
  deep?: PageDeepAudit | null
}

export type PdfReportMeta = {
  trim: AnyTrim
  geometry: Geometry
  pages: number
  bleed: boolean
  bindingEligibility: string
  inspectedPages: number
  totalPages: number
  uncheckedPages: number
  failedPages: number[]
  partial: boolean
  coverMultiPageWarning: boolean
  boxScan?: {
    inspectedPages: number
    uncheckedPages: number
    partial: boolean
  } | null
  deepScan?: {
    inspectedPages: number
    uncheckedPages: number
    partial: boolean
    hasCoverageGaps: boolean
    fonts: FontAuditEntry[]
    totalRasterPlacements: number
    totalMaskPlacements: number
    lowPpiCount: number
    structure?: PdfStructureSummary | null
  } | null
}

function csvCell(value: string | number): string {
  const str = String(value)
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`
  return str
}

function pdfRowStatusAndNote(row: PdfReportRow): { status: string; note: string } {
  if (row.readError || !row.diagnosis) {
    return { status: 'READ_ERROR', note: row.readError ?? 'Page failed to read' }
  }
  const d = row.diagnosis
  if (d.exactMatch) return { status: 'EXACT', note: 'Matches target within 0.005 in' }
  if (d.nearMatch) return { status: 'NEAR', note: 'Minor delta (within 0.020 in)' }
  if (d.missingBleed) return { status: 'MISMATCH', note: 'Missing 0.125 in outer bleed (matches trim size)' }
  if (d.looksLikeSpread) return { status: 'MISMATCH', note: '2-page spread detected (KDP expects single pages)' }
  if (d.rotated) return { status: 'MISMATCH', note: 'Rotated orientation' }
  return { status: 'MISMATCH', note: 'Page dimensions differ from target' }
}

/**
 * Generates an RFC-4180 local CSV preflight report containing measurements only.
 * Filenames, manuscript text, and thumbnails are omitted by default for privacy.
 */
export function buildPdfPreflightCsv(rows: PdfReportRow[], meta: PdfReportMeta): string {
  const hasBoxes = Boolean(meta.boxScan) || rows.some(r => Boolean(r.boxes))
  const hasDeep = Boolean(meta.deepScan) || rows.some(r => Boolean(r.deep))
  const header = [
    'page_number',
    'measured_box',
    'expected_width',
    'expected_height',
    'actual_width',
    'actual_height',
    'unit',
    'width_delta',
    'height_delta',
    'status',
    'note',
    'binding_eligibility',
    'inspected_pages',
    'total_pages',
    'failed_pages',
    'scan_state',
    ...(hasBoxes
      ? [
          'media_box_in',
          'media_source',
          'crop_box_in',
          'crop_source',
          'trim_box_in',
          'trim_source',
          'bleed_box_in',
          'bleed_source',
          'rotate_deg',
          'user_unit',
          'box_severity',
          'box_flags',
          'box_scan_state',
          'box_unchecked_pages',
        ]
      : []),
    ...(hasDeep
      ? [
          'unembedded_fonts_used',
          'unembedded_fonts_selected_only',
          'unembedded_fonts_declared_only',
          'raster_images',
          'low_ppi_images',
          'min_raster_ppi',
          'coverage_gaps',
          'annotations_count',
          'annotation_subtypes',
          'transparency_state',
          'ocg_used',
          'deep_scan_state',
          'deep_unchecked_pages',
        ]
      : []),
  ]
  const expectedW = fmtIn4(meta.geometry.width)
  const expectedH = fmtIn4(meta.geometry.height)
  const failedList = meta.failedPages.length > 0 ? meta.failedPages.join(';') : 'none'
  const scanState = meta.partial ? 'PARTIAL' : meta.uncheckedPages > 0 ? 'CAPPED' : 'COMPLETE'
  const boxScanState = meta.boxScan
    ? (meta.boxScan.partial ? 'PARTIAL' : meta.boxScan.uncheckedPages > 0 ? 'CAPPED' : 'COMPLETE')
    : 'COMPLETE'
  const deepScanState = meta.deepScan
    ? (meta.deepScan.partial ? 'PARTIAL' : meta.deepScan.uncheckedPages > 0 ? 'CAPPED' : 'COMPLETE')
    : 'COMPLETE'
  const fmtBoxDims = (w: number, h: number, src: string) => (src === 'invalid' ? 'INVALID' : `${fmtIn4(w)}x${fmtIn4(h)}`)

  const lines = [header.join(',')]
  for (const row of rows) {
    const { status, note } = pdfRowStatusAndNote(row)
    const d = row.diagnosis
    const b = row.boxes
    const dp = row.deep
    const baseCols: (string | number)[] = [
      row.pageNumber,
      row.boxRead,
      expectedW,
      expectedH,
      d ? fmtIn4(d.widthIn) : '',
      d ? fmtIn4(d.heightIn) : '',
      'in',
      d ? fmtSigned4(d.widthDelta) : '',
      d ? fmtSigned4(d.heightDelta) : '',
      status,
      note,
      meta.bindingEligibility,
      meta.inspectedPages,
      meta.totalPages,
      failedList,
      scanState,
    ]
    if (hasBoxes) {
      if (b) {
        baseCols.push(
          fmtBoxDims(b.mediaBox.widthIn, b.mediaBox.heightIn, b.mediaBox.source),
          b.mediaBox.source,
          fmtBoxDims(b.cropBox.widthIn, b.cropBox.heightIn, b.cropBox.source),
          b.cropBox.source,
          fmtBoxDims(b.trimBox.widthIn, b.trimBox.heightIn, b.trimBox.source),
          b.trimBox.source,
          fmtBoxDims(b.bleedBox.widthIn, b.bleedBox.heightIn, b.bleedBox.source),
          b.bleedBox.source,
          b.rotate,
          b.userUnit,
          b.severity.toUpperCase(),
          b.flags.length > 0 ? b.flags.join(';') : 'NONE',
          boxScanState,
          meta.boxScan?.uncheckedPages ?? 0,
        )
      } else {
        baseCols.push('', 'unscanned', '', 'unscanned', '', 'unscanned', '', 'unscanned', '', '', 'UNSCANNED', 'UNSCANNED', boxScanState, meta.boxScan?.uncheckedPages ?? 0)
      }
    }
    if (hasDeep) {
      if (dp) {
        const rasterCount = dp.imagePlacements.filter(p => p.kind === 'RASTER').length
        const annotSubtypes = Object.entries(dp.structure.annotations.bySubtype)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}:${v}`)
          .join(';')
        const transpState = dp.structure.transparencyUsed
          ? 'USED'
          : dp.structure.transparencyGroupInvoked
            ? 'GROUP_INVOKED'
            : dp.structure.transparencyDeclared
              ? 'DECLARED_ONLY'
              : 'NONE'
        const ocgState = dp.structure.ocgUsed && dp.structure.ocgAnnotUsed
          ? 'CONTENT+ANNOT'
          : dp.structure.ocgUsed
            ? 'CONTENT'
            : dp.structure.ocgAnnotUsed
              ? 'ANNOT'
              : 'NO'
        baseCols.push(
          dp.unembeddedFontsUsed.length > 0 ? dp.unembeddedFontsUsed.join(';') : 'none',
          dp.unembeddedFontsSelectedOnly.length > 0 ? dp.unembeddedFontsSelectedOnly.join(';') : 'none',
          dp.unembeddedFontsDeclaredOnly.length > 0 ? dp.unembeddedFontsDeclaredOnly.join(';') : 'none',
          rasterCount,
          dp.lowPpiCount,
          dp.minRasterPpi !== null ? String(dp.minRasterPpi) : '',
          dp.coverageGaps.length > 0 ? dp.coverageGaps.join(';') : 'NONE',
          dp.structure.annotations.total,
          annotSubtypes || 'none',
          transpState,
          ocgState,
          deepScanState,
          meta.deepScan?.uncheckedPages ?? 0,
        )
      } else {
        baseCols.push('unscanned', 'unscanned', 'unscanned', '', '', '', 'UNSCANNED', '', 'unscanned', 'UNSCANNED', 'UNSCANNED', deepScanState, meta.deepScan?.uncheckedPages ?? 0)
      }
    }
    lines.push(baseCols.map(csvCell).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

/**
 * Generates a human-readable plain-text local preflight report (measurements only;
 * filenames, manuscript text, and thumbnails omitted by default).
 */
export function buildPdfPreflightTxt(rows: PdfReportRow[], meta: PdfReportMeta): string {
  const { geometry, trim, pages, bleed } = meta
  const hasBoxes = Boolean(meta.boxScan) || rows.some(r => Boolean(r.boxes))
  const hasDeep = Boolean(meta.deepScan) || rows.some(r => Boolean(r.deep))
  const exactCount = rows.filter(r => !r.readError && r.diagnosis?.exactMatch).length
  const nearCount = rows.filter(r => !r.readError && r.diagnosis?.nearMatch).length
  const mismatchCount = rows.filter(r => !r.readError && r.diagnosis && !r.diagnosis.exactMatch && !r.diagnosis.nearMatch).length
  const failedCount = meta.failedPages.length
  const scanState = meta.partial
    ? `PARTIAL (cancelled after ${meta.inspectedPages}/${meta.totalPages} pages)`
    : meta.uncheckedPages > 0
      ? `CAPPED (inspected P1-P${meta.inspectedPages} of ${meta.totalPages}; ${meta.uncheckedPages} unchecked)`
      : `COMPLETE (${meta.inspectedPages}/${meta.totalPages} pages)`
  const modeDesc = geometry.hardcover
    ? `Hardcover Case Laminate Preview (LTR) · Spine ${fmtMm(geometry.hardcover.spineMm)} mm`
    : geometry.view === 'cover'
      ? `Paperback Full-Wrap Cover (${geometry.direction.toUpperCase()}) · Spine ${fmtIn(geometry.spineWidth)} in`
      : `Paperback Interior (${geometry.direction.toUpperCase()}) · ${bleed ? 'With 0.125 in Bleed' : 'No Bleed'}`

  const headerLines = [
    'The Proof Desk — Local KDP PDF Page-Dimension Preflight Report',
    'Privacy: Generated 100% locally in your browser (filename, text, and thumbnails omitted).',
    `Setup: ${trim.width} x ${trim.height} in · ${modeDesc} · ${pages}p`,
    `Expected Page Box: ${fmtIn4(geometry.width)} x ${fmtIn4(geometry.height)} in (CropBox / visible page box via PDF.js)`,
    `Binding Eligibility: ${meta.bindingEligibility}`,
    `Scan State: ${scanState}`,
    `Summary: Exact ${exactCount} | Near ${nearCount} | Mismatch ${mismatchCount} | Read Error ${failedCount}`,
    `Failed Pages: ${failedCount > 0 ? meta.failedPages.map(p => `P${p}`).join(', ') : 'None'}`,
  ]
  if (meta.boxScan) {
    const boxState = meta.boxScan.partial
      ? `PARTIAL (${meta.boxScan.inspectedPages}/${meta.totalPages} pages; ${meta.boxScan.uncheckedPages} unchecked)`
      : `COMPLETE (${meta.boxScan.inspectedPages}/${meta.totalPages} pages; ${meta.boxScan.uncheckedPages} unchecked)`
    headerLines.push(`Print Page Boxes Scan: ${boxState}`)
  }
  if (meta.deepScan) {
    const deepState = meta.deepScan.partial
      ? `PARTIAL (${meta.deepScan.inspectedPages}/${meta.totalPages} pages; ${meta.deepScan.uncheckedPages} unchecked${meta.deepScan.hasCoverageGaps ? '; coverage gaps noted' : ''})`
      : `COMPLETE (${meta.deepScan.inspectedPages}/${meta.totalPages} pages; ${meta.deepScan.uncheckedPages} unchecked)`
    const unembeddedDrawn = meta.deepScan.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length > 0)
    const unembeddedUnused = meta.deepScan.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length === 0)
    headerLines.push(
      `Fonts & Image PPI Scan: ${deepState}`,
      `Fonts: ${meta.deepScan.fonts.length} total | ${unembeddedDrawn.length} NOT_EMBEDDED drawn (${unembeddedDrawn.map(f => f.baseFont).join(', ') || 'None'}) | ${unembeddedUnused.length} NOT_EMBEDDED unused/selected-only (${unembeddedUnused.map(f => f.baseFont).join(', ') || 'None'})`,
      `Embedded Images: ${meta.deepScan.totalRasterPlacements} raster placements (${meta.deepScan.lowPpiCount} below 300 PPI) | ${meta.deepScan.totalMaskPlacements} mask placements`,
    )
    const st = meta.deepScan.structure
    if (st) {
      const subParts = Object.entries(st.annotationBySubtype)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${v}`)
        .join(', ')
      const invokedOnlyTransp = st.transparencyGroupInvokedPages.filter(p => !st.transparencyUsedPages.includes(p))
      const declaredOnlyTransp = st.transparencyDeclaredPages.filter(
        p => !st.transparencyUsedPages.includes(p) && !st.transparencyGroupInvokedPages.includes(p),
      )
      const fmtPages = (arr: number[]) => (arr.length > 0 ? arr.slice(0, 12).map(p => `P${p}`).join(', ') + (arr.length > 12 ? '…' : '') : 'None')
      headerLines.push(
        `PDF Structure (KDP G202145060 · counts/types only, text/URLs/titles omitted): Encryption ${st.encryption} (permissions: ${st.permissions}) | Outlines/Bookmarks: ${st.outlineCount} | AcroForm terminal fields: ${st.acroFormFieldCount}${st.acroFormPresent && st.acroFormEmpty ? ' (empty AcroForm)' : ''} | XFA: ${st.xfa} | Annotations: ${st.annotationTotal}${subParts ? ` (${subParts}${st.linkedWidgetCount > 0 ? `; ${st.linkedWidgetCount} linked to AcroForm` : ''})` : ''} | OCG layers declared: ${st.ocgDeclaredCount} (content: ${fmtPages(st.ocgUsedPages)}; annotations: ${fmtPages(st.ocgAnnotPages)}) | Transparency painted: ${fmtPages(st.transparencyUsedPages)} | Invoked transparency group (verify visual effect by rendering): ${fmtPages(invokedOnlyTransp)} | Declared-only: ${fmtPages(declaredOnlyTransp)}${st.partial ? ' | PARTIAL' : ''}`,
      )
    }
  }
  if (meta.coverMultiPageWarning) {
    headerLines.push(`Cover Warning: Loaded PDF has ${meta.totalPages} pages; KDP full-wrap covers must be 1 continuous spread page.`)
  }
  headerLines.push(
    'Scope: Measures PDF page geometry, font embedding streams, and per-placement raster PPI only (verify visual sharpness, licensing, missing glyphs, and live bleed in KDP Print Previewer).',
    '',
    [
      'page_number\tmeasured_box\texpected_in\tactual_in\tunit\twidth_delta\theight_delta\tstatus',
      ...(hasBoxes ? ['media_box_in\tcrop_box_in\ttrim_box_in\tbleed_box_in\tbox_sources\trotate_unit\tbox_flags'] : []),
      ...(hasDeep ? ['unembedded_fonts\tlow_ppi_images\tmin_raster_ppi\tannotations\ttransparency\tocg_used\tcoverage_gaps'] : []),
      'note',
    ].join('\t'),
  )

  const fmtBoxDims = (w: number, h: number, src: string) => (src === 'invalid' ? 'INVALID' : `${fmtIn4(w)}x${fmtIn4(h)}`)
  const rowLines = rows.map(row => {
    const { status, note } = pdfRowStatusAndNote(row)
    const d = row.diagnosis
    const expected = `${fmtIn4(geometry.width)}x${fmtIn4(geometry.height)}`
    const actual = d ? `${fmtIn4(d.widthIn)}x${fmtIn4(d.heightIn)}` : 'N/A'
    const dw = d ? fmtSigned4(d.widthDelta) : 'N/A'
    const dh = d ? fmtSigned4(d.heightDelta) : 'N/A'
    const cols: string[] = [`P${row.pageNumber}`, row.boxRead, expected, actual, 'in', dw, dh, status]
    if (hasBoxes) {
      const b = row.boxes
      if (b) {
        cols.push(
          fmtBoxDims(b.mediaBox.widthIn, b.mediaBox.heightIn, b.mediaBox.source),
          fmtBoxDims(b.cropBox.widthIn, b.cropBox.heightIn, b.cropBox.source),
          fmtBoxDims(b.trimBox.widthIn, b.trimBox.heightIn, b.trimBox.source),
          fmtBoxDims(b.bleedBox.widthIn, b.bleedBox.heightIn, b.bleedBox.source),
          `M:${b.mediaBox.source}/C:${b.cropBox.source}/T:${b.trimBox.source}/B:${b.bleedBox.source}`,
          `${b.rotate}deg/u=${b.userUnit}`,
          b.flags.length > 0 ? b.flags.join(';') : 'NONE',
        )
      } else {
        cols.push('UNSCANNED', 'UNSCANNED', 'UNSCANNED', 'UNSCANNED', 'unscanned', 'N/A', 'UNSCANNED')
      }
    }
    if (hasDeep) {
      const dp = row.deep
      if (dp) {
        const unemb = [
          ...dp.unembeddedFontsUsed,
          ...dp.unembeddedFontsSelectedOnly.map(f => `${f}(selected-only)`),
          ...dp.unembeddedFontsDeclaredOnly.map(f => `${f}(declared-only)`),
        ]
        const transpState = dp.structure.transparencyUsed
          ? 'USED'
          : dp.structure.transparencyGroupInvoked
            ? 'GROUP_INVOKED'
            : dp.structure.transparencyDeclared
              ? 'DECLARED_ONLY'
              : 'NONE'
        const ocgState = dp.structure.ocgUsed && dp.structure.ocgAnnotUsed
          ? 'CONTENT+ANNOT'
          : dp.structure.ocgUsed
            ? 'CONTENT'
            : dp.structure.ocgAnnotUsed
              ? 'ANNOT'
              : 'NO'
        cols.push(
          unemb.length > 0 ? unemb.join(';') : 'none',
          String(dp.lowPpiCount),
          dp.minRasterPpi !== null ? String(dp.minRasterPpi) : 'N/A',
          String(dp.structure.annotations.total),
          transpState,
          ocgState,
          dp.coverageGaps.length > 0 ? dp.coverageGaps.join(';') : 'NONE',
        )
      } else {
        cols.push('UNSCANNED', 'UNSCANNED', 'N/A', 'UNSCANNED', 'UNSCANNED', 'UNSCANNED', 'UNSCANNED')
      }
    }
    cols.push(note)
    return cols.join('\t')
  })

  return `${[...headerLines, ...rowLines].join('\n')}\n`
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Injects an exact PNG pHYs chunk (11811 px/m = 300 DPI) immediately after IHDR
 * so Photoshop, Affinity, GIMP, and print tools read the intended physical inch size.
 */
export function injectPngDpi(pngBytes: Uint8Array, dpi = 300): Uint8Array {
  // Verify PNG signature + IHDR chunk length (8 sig + 4 len + 4 'IHDR' + 13 data + 4 crc = 33 bytes)
  if (pngBytes.length < 33 || pngBytes[0] !== 0x89 || pngBytes[1] !== 0x50 || pngBytes[2] !== 0x4e || pngBytes[3] !== 0x47) {
    return pngBytes
  }
  const pxPerMeter = Math.round(dpi / 0.0254) // 11811 for 300 DPI
  const chunk = new Uint8Array(4 + 4 + 9 + 4) // length + type + data + crc
  const view = new DataView(chunk.buffer)
  view.setUint32(0, 9, false)
  chunk[4] = 0x70 // 'p'
  chunk[5] = 0x48 // 'H'
  chunk[6] = 0x59 // 'Y'
  chunk[7] = 0x73 // 's'
  view.setUint32(8, pxPerMeter, false)
  view.setUint32(12, pxPerMeter, false)
  chunk[16] = 1 // unit specifier: 1 = meter
  view.setUint32(17, crc32(chunk.subarray(4, 17)), false)

  // Insert right after IHDR (byte offset 33)
  const insertAt = 33
  const out = new Uint8Array(pngBytes.length + chunk.length)
  out.set(pngBytes.subarray(0, insertAt), 0)
  out.set(chunk, insertAt)
  out.set(pngBytes.subarray(insertAt), insertAt + chunk.length)
  return out
}

export async function canvasToDpiPngBlob(canvas: HTMLCanvasElement, dpi = 300): Promise<Blob> {
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    if (canvas.toBlob) {
      canvas.toBlob(b => {
        if (b && b.size > 0) resolve(b)
        else reject(new Error('Empty PNG blob'))
      }, 'image/png')
    } else {
      reject(new Error('toBlob unavailable'))
    }
  })
  const rawBytes = new Uint8Array(await rawBlob.arrayBuffer())
  const stamped = injectPngDpi(rawBytes, dpi)
  const copy = new Uint8Array(stamped.byteLength)
  copy.set(stamped)
  return new Blob([copy.buffer], { type: 'image/png' })
}

/**
 * Generates an exact 300 DPI PNG guide template (e.g. 2588×2625 px for 8.5"×8.5" w/ bleed,
 * or full-wrap cover with exact spine width, spine text safe margin & LTR ISBN barcode box)
 * ready to import into Canva, Procreate, Photoshop, or Affinity as an alignment overlay.
 */
export function render300DpiTemplateCanvas(
  trim: AnyTrim,
  bleed: boolean,
  view: PageView,
  pages: number,
  geometry: Geometry,
): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas')
  canvas.width = geometry.targetWidth
  canvas.height = geometry.targetHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const dpi = 300
  const { width, height, bleed: bleedIn, outerSafe, pageWidth, gutter, trimWidth, spineWidth, printedPages, spineTextAllowed, spineTextSafeMargin, hardcover } = geometry

  // Light warm drafting background so template is readable in both light and dark editors
  ctx.fillStyle = '#fffdf8'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.save()
  ctx.scale(dpi, dpi)

  // Subtle 0.5-inch drafting grid
  ctx.strokeStyle = 'rgba(25, 60, 50, 0.06)'
  ctx.lineWidth = 1 / dpi
  for (let x = 0.5; x < width; x += 0.5) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let y = 0.5; y < height; y += 0.5) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }

  if (hardcover) {
    const wrap = hardcover.wrapIn
    const boardW = hardcover.frontBoardWidthIn
    const boardH = hardcover.frontBoardHeightIn
    const hinge = hardcover.hingeIn
    const safeInset = hardcover.safeInsetIn
    const spineX = wrap + boardW

    // Red 15 mm (0.591") outer wrap zone
    ctx.fillStyle = 'rgba(207, 51, 37, 0.24)'
    ctx.fillRect(0, 0, width, wrap)
    ctx.fillRect(0, height - wrap, width, wrap)
    ctx.fillRect(0, wrap, wrap, height - 2 * wrap)
    ctx.fillRect(width - wrap, wrap, wrap, height - 2 * wrap)

    ctx.strokeStyle = '#b3342d'
    ctx.lineWidth = 3 / dpi
    ctx.strokeRect(wrap, wrap, width - 2 * wrap, height - 2 * wrap)

    // 10 mm spine hinge bands (inside back & front boards)
    ctx.fillStyle = 'rgba(49, 89, 74, 0.16)'
    ctx.fillRect(spineX - hinge, wrap, hinge, boardH)
    ctx.fillRect(spineX + spineWidth, wrap, hinge, boardH)

    // Spine zone
    ctx.fillStyle = 'rgba(24, 62, 57, 0.2)'
    ctx.fillRect(spineX, 0, spineWidth, height)
    ctx.strokeStyle = '#193c32'
    ctx.lineWidth = 3 / dpi
    ctx.setLineDash([0.12, 0.08])
    ctx.beginPath()
    ctx.moveTo(spineX, 0)
    ctx.lineTo(spineX, height)
    ctx.moveTo(spineX + spineWidth, 0)
    ctx.lineTo(spineX + spineWidth, height)
    ctx.moveTo(spineX - hinge, wrap)
    ctx.lineTo(spineX - hinge, wrap + boardH)
    ctx.moveTo(spineX + spineWidth + hinge, wrap)
    ctx.lineTo(spineX + spineWidth + hinge, wrap + boardH)
    ctx.stroke()
    ctx.setLineDash([])

    if (spineTextAllowed && spineWidth > spineTextSafeMargin * 2 + 0.02) {
      ctx.strokeStyle = '#ab680a'
      ctx.lineWidth = 2.5 / dpi
      ctx.setLineDash([0.08, 0.06])
      ctx.strokeRect(
        spineX + spineTextSafeMargin,
        wrap + safeInset,
        spineWidth - spineTextSafeMargin * 2,
        boardH - 2 * safeInset,
      )
      ctx.setLineDash([])
    }

    // Safe boxes inside boards (16 mm / 0.635" from outer board edges; outside 10 mm hinge)
    const panels = [
      { x: wrap + safeInset, w: boardW - safeInset - hinge, title: 'BACK BOARD (LTR)' },
      { x: spineX + spineWidth + hinge, w: boardW - safeInset - hinge, title: 'FRONT BOARD (LTR)' },
    ]
    for (const panel of panels) {
      const safeY = wrap + safeInset
      const safeH = boardH - 2 * safeInset
      ctx.strokeStyle = '#ab680a'
      ctx.lineWidth = 3 / dpi
      ctx.setLineDash([0.1, 0.07])
      ctx.strokeRect(panel.x, safeY, panel.w, safeH)
      ctx.setLineDash([])

      ctx.fillStyle = 'rgba(25, 60, 50, 0.5)'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 0.25px Georgia, serif'
      ctx.fillText(panel.title, panel.x + panel.w / 2, height * 0.42)
      ctx.font = '500 0.14px "SFMono-Regular", Consolas, monospace'
      ctx.fillText(
        `Board: ${fmtMm(hardcover.frontBoardWidthMm)} × ${fmtMm(hardcover.frontBoardHeightMm)} mm · Wrap 15 mm · Hinge 10 mm`,
        panel.x + panel.w / 2,
        height * 0.42 + 0.34,
      )
      ctx.fillText('REFERENCE PREVIEW — verify print file against KDP Cover Calculator', panel.x + panel.w / 2, height * 0.42 + 0.58)
    }

    // Hardcover LTR ISBN barcode: 2.0" × 1.2", at least 0.76" (19 mm) from bottom of cover & 0.25" (6 mm) from spine hinge
    const bcW = 2.0
    const bcH = 1.2
    const bcX = spineX - hinge - 0.25 - bcW
    const bcY = height - 0.76 - bcH
    if (bcX > wrap + 0.1 && bcY > wrap + 0.1) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(bcX, bcY, bcW, bcH)
      ctx.strokeStyle = '#193c32'
      ctx.lineWidth = 3 / dpi
      ctx.strokeRect(bcX, bcY, bcW, bcH)
      ctx.fillStyle = '#193c32'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 0.18px "SFMono-Regular", Consolas, monospace'
      ctx.fillText('ISBN BARCODE (LTR)', bcX + bcW / 2, bcY + bcH / 2 - 0.18)
      ctx.font = '500 0.125px "Helvetica Neue", Arial, sans-serif'
      ctx.fillStyle = '#526159'
      ctx.fillText('2.0" × 1.2" · ≥0.76" bottom · ≥0.25" hinge', bcX + bcW / 2, bcY + bcH / 2 + 0.14)
    }

    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(25, 60, 50, 0.62)'
    ctx.font = '600 0.12px "SFMono-Regular", Consolas, monospace'
    ctx.fillText(
      `KDP Hardcover Preview (LTR · Ref Only) · ${trim.width}"×${trim.height}" · ${pages}p ${geometry.paper.label.split(' ')[0]} · Full ${fmtMm(hardcover.fullWidthMm)}×${fmtMm(hardcover.fullHeightMm)} mm (${fmtIn(width)}"×${fmtIn(height)}") · Spine ${fmtMm(hardcover.spineMm)} mm`,
      width / 2,
      height - wrap - 0.18,
    )
  } else if (view === 'cover') {
    const isRtl = geometry.direction === 'rtl'
    const dirLabel = isRtl ? 'RTL' : 'LTR'
    const spineX = bleedIn + trimWidth
    // Red 0.125" outer bleed zone
    ctx.fillStyle = 'rgba(207, 51, 37, 0.24)'
    ctx.fillRect(0, 0, width, bleedIn)
    ctx.fillRect(0, height - bleedIn, width, bleedIn)
    ctx.fillRect(0, bleedIn, bleedIn, height - 2 * bleedIn)
    ctx.fillRect(width - bleedIn, bleedIn, bleedIn, height - 2 * bleedIn)

    ctx.strokeStyle = '#b3342d'
    ctx.lineWidth = 3 / dpi
    ctx.strokeRect(bleedIn, bleedIn, width - 2 * bleedIn, height - 2 * bleedIn)

    // Spine zone
    ctx.fillStyle = 'rgba(24, 62, 57, 0.14)'
    ctx.fillRect(spineX, 0, spineWidth, height)
    ctx.strokeStyle = '#193c32'
    ctx.lineWidth = 3 / dpi
    ctx.setLineDash([0.12, 0.08])
    ctx.beginPath()
    ctx.moveTo(spineX, 0)
    ctx.lineTo(spineX, height)
    ctx.moveTo(spineX + spineWidth, 0)
    ctx.lineTo(spineX + spineWidth, height)
    ctx.stroke()
    ctx.setLineDash([])

    // Spine text safe margin (0.0625" on each side when >= 80 printed pages)
    if (spineTextAllowed && spineWidth > spineTextSafeMargin * 2 + 0.02) {
      const innerSpineX = spineX + spineTextSafeMargin
      const innerSpineW = spineWidth - spineTextSafeMargin * 2
      ctx.strokeStyle = '#ab680a'
      ctx.lineWidth = 2.5 / dpi
      ctx.setLineDash([0.08, 0.06])
      ctx.strokeRect(innerSpineX, bleedIn + 0.125, innerSpineW, height - 2 * (bleedIn + 0.125))
      ctx.setLineDash([])
    }

    // Back & front safe margins (0.125" inset inside trim)
    // LTR: Back | Spine | Front. RTL (Hebrew, Yiddish, Japanese): Front | Spine | Back.
    const inset = 0.125
    const panels = [
      { x: bleedIn + inset, w: trimWidth - 2 * inset, title: isRtl ? 'FRONT COVER (RTL)' : 'BACK COVER (LTR)' },
      { x: spineX + spineWidth + inset, w: trimWidth - 2 * inset, title: isRtl ? 'BACK COVER (RTL)' : 'FRONT COVER (LTR)' },
    ]
    for (const panel of panels) {
      const safeY = bleedIn + inset
      const safeH = height - 2 * (bleedIn + inset)
      ctx.strokeStyle = '#ab680a'
      ctx.lineWidth = 3 / dpi
      ctx.setLineDash([0.1, 0.07])
      ctx.strokeRect(panel.x, safeY, panel.w, safeH)
      ctx.setLineDash([])

      // Panel label
      ctx.fillStyle = 'rgba(25, 60, 50, 0.45)'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 0.26px Georgia, serif'
      ctx.fillText(panel.title, panel.x + panel.w / 2, height * 0.42)
      ctx.font = '500 0.15px "SFMono-Regular", Consolas, monospace'
      ctx.fillText(`Trim: ${trim.width}" × ${trim.height}" · Canvas: ${fmtIn(width)}" × ${fmtIn(height)}"`, panel.x + panel.w / 2, height * 0.42 + 0.34)
      ctx.fillText('Keep live text inside dashed amber box & off spine folds', panel.x + panel.w / 2, height * 0.42 + 0.58)
    }

    // ISBN barcode box (2.0" × 1.2"):
    // LTR: lower-right of left-hand back cover (0.25" from spine).
    // RTL: mirrored x' = W - x - bcW -> lower-left of right-hand back cover (0.25" from spine).
    const bcW = 2.0
    const bcH = 1.2
    const bcX = isRtl ? spineX + spineWidth + 0.25 : spineX - 0.25 - bcW
    const bcY = height - bleedIn - 0.25 - bcH
    if (bcX > bleedIn + 0.1 && bcX + bcW < width - bleedIn - 0.1 && bcY > bleedIn + 0.1) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(bcX, bcY, bcW, bcH)
      ctx.strokeStyle = '#193c32'
      ctx.lineWidth = 3 / dpi
      ctx.strokeRect(bcX, bcY, bcW, bcH)
      ctx.fillStyle = '#193c32'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 0.19px "SFMono-Regular", Consolas, monospace'
      ctx.fillText(`ISBN BARCODE (${dirLabel})`, bcX + bcW / 2, bcY + bcH / 2 - 0.18)
      ctx.font = '500 0.13px "Helvetica Neue", Arial, sans-serif'
      ctx.fillStyle = '#526159'
      ctx.fillText('2.0" × 1.2" KDP zone (min 1.4"×0.8")', bcX + bcW / 2, bcY + bcH / 2 + 0.08)
      ctx.fillText(isRtl ? 'Right-hand back cover · near spine' : 'Left-hand back cover · near spine', bcX + bcW / 2, bcY + bcH / 2 + 0.3)
    }

    // Footer metadata line
    const pageTag = printedPages !== pages ? `${pages}→${printedPages}p` : `${pages}p`
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(25, 60, 50, 0.58)'
    ctx.font = '600 0.125px "SFMono-Regular", Consolas, monospace'
    ctx.fillText(
      `KDP Cover Template (${dirLabel}) · ${pageTag} ${geometry.paper.label.split(' ')[0]} · Spine ${fmtIn(spineWidth)}" · Set canvas ${fmtIn(width)}"×${fmtIn(height)}" (${geometry.targetWidth}×${geometry.targetHeight} px @ 300 DPI)`,
      width / 2,
      height - bleedIn - 0.18,
    )
  } else {
    const isRtl = geometry.direction === 'rtl'
    const sides: ('left' | 'right')[] = view === 'spread' ? ['left', 'right'] : [view]
    sides.forEach((side, i) => {
      const x = i * pageWidth
      const left = side === 'left'
      const outerX = left ? x : x + pageWidth - bleedIn
      const gutterX = left ? x + pageWidth - gutter : x
      const safeX = left ? x + outerSafe : x + gutter
      const safeW = pageWidth - outerSafe - gutter
      const safeH = height - 2 * outerSafe

      if (bleedIn > 0) {
        ctx.fillStyle = 'rgba(207, 51, 37, 0.24)'
        ctx.fillRect(x, 0, pageWidth, bleedIn)
        ctx.fillRect(x, height - bleedIn, pageWidth, bleedIn)
        ctx.fillRect(outerX, bleedIn, bleedIn, height - 2 * bleedIn)

        ctx.strokeStyle = '#b3342d'
        ctx.lineWidth = 3 / dpi
        ctx.beginPath()
        ctx.moveTo(left ? x + pageWidth : x, bleedIn)
        const trimX = left ? outerX + bleedIn : outerX
        ctx.lineTo(trimX, bleedIn)
        ctx.lineTo(trimX, height - bleedIn)
        ctx.lineTo(left ? x + pageWidth : x, height - bleedIn)
        ctx.stroke()
      }

      // Spine / gutter hatch
      ctx.fillStyle = 'rgba(24, 62, 57, 0.14)'
      ctx.fillRect(gutterX, 0, gutter, height)
      ctx.strokeStyle = 'rgba(25, 60, 50, 0.28)'
      ctx.lineWidth = 2 / dpi
      ctx.save()
      ctx.beginPath()
      ctx.rect(gutterX, 0, gutter, height)
      ctx.clip()
      for (let y = -gutter; y < height + gutter; y += 0.2) {
        ctx.beginPath()
        ctx.moveTo(gutterX, y)
        ctx.lineTo(gutterX + gutter, y - gutter)
        ctx.stroke()
      }
      ctx.restore()

      // Safe margin box
      ctx.strokeStyle = '#ab680a'
      ctx.lineWidth = 3 / dpi
      ctx.setLineDash([0.1, 0.07])
      ctx.strokeRect(safeX, outerSafe, safeW, safeH)
      ctx.setLineDash([])

      // Center guide info
      const cx = safeX + safeW / 2
      const cy = height / 2
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = 'rgba(25, 60, 50, 0.5)'
      ctx.font = '700 0.28px Georgia, serif'
      ctx.fillText(
        view === 'spread'
          ? (isRtl
              ? (left ? 'LEFT PAGE (ODD · RTL)' : 'RIGHT PAGE (EVEN · RTL)')
              : (left ? 'LEFT PAGE (VERSO)' : 'RIGHT PAGE (RECTO)'))
          : `${side.toUpperCase()} PAGE TEMPLATE${isRtl ? ' (RTL)' : ''}`,
        cx,
        cy - 0.35,
      )
      ctx.font = '600 0.16px "SFMono-Regular", Consolas, monospace'
      ctx.fillText(`Trim ${trim.width}" × ${trim.height}" · ${bleed ? '3-Side 0.125" Bleed' : 'No Bleed'}`, cx, cy)
      ctx.fillText(`Import size: ${fmtIn(width)}" × ${fmtIn(height)}" (${geometry.targetWidth} × ${geometry.targetHeight} px @ 300 DPI)`, cx, cy + 0.26)
      ctx.font = '500 0.14px "Helvetica Neue", Arial, sans-serif'
      ctx.fillStyle = 'rgba(130, 82, 16, 0.72)'
      ctx.fillText(`Keep text & faces inside dashed safe box · ${gutter}" spine gutter`, cx, cy + 0.56)
    })

    if (view === 'spread') {
      ctx.strokeStyle = '#193c32'
      ctx.lineWidth = 3 / dpi
      ctx.beginPath()
      ctx.moveTo(pageWidth, 0)
      ctx.lineTo(pageWidth, height)
      ctx.stroke()
    }
  }

  ctx.restore()
  return canvas
}
