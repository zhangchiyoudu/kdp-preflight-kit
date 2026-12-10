import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from 'pdf-lib'

export type FontEmbedStatus =
  | 'EMBEDDED_SUBSET'
  | 'EMBEDDED_STREAM'
  | 'NOT_EMBEDDED'
  | 'TYPE3'
  | 'UNKNOWN'

export type FontAuditEntry = {
  id: string
  baseFont: string
  subtype: string
  status: FontEmbedStatus
  streamKey: 'FontFile' | 'FontFile2' | 'FontFile3' | null
  /** Pages where this font actually drew at least one non-empty character via Tj / ' / " / TJ. */
  usedPages: number[]
  /** Pages where this font was selected via Tf but never drew any characters. */
  selectedOnlyPages: number[]
  /** Pages where this font was only declared in /Resources /Font (not even selected via Tf). */
  declaredOnlyPages: number[]
}

export type ImagePlacementKind = 'RASTER' | 'IMAGE_MASK' | 'SOFT_MASK'

export type ImagePlacementEntry = {
  pageNumber: number
  resourceName: string
  kind: ImagePlacementKind
  pixelWidth: number
  pixelHeight: number
  printedWidthIn: number | null
  printedHeightIn: number | null
  /** Unrounded effective PPI along X/Y/min axes for exact threshold evaluation. */
  rawPpiX: number | null
  rawPpiY: number | null
  rawMinPpi: number | null
  /** Formatted display PPI (keeps 2 decimals in (299.9, 300) so e.g. 299.958 never rounds to 300.0). */
  ppiX: number | null
  ppiY: number | null
  minPpi: number | null
  sheared: boolean
  singular: boolean
  below300: boolean
  hasSoftMask: boolean
}

export type CoverageGap =
  | 'INLINE_IMAGE'
  | 'TILING_PATTERN'
  | 'TYPE3_FONT'
  | 'ANNOTATION_AP'
  | 'STREAM_BYTES_BUDGET_EXCEEDED'
  | 'STREAM_OPS_BUDGET_EXCEEDED'
  | 'FORM_DEPTH_EXCEEDED'
  | 'UNSUPPORTED_STREAM_FILTER'

export type PageDeepAudit = {
  pageNumber: number
  userUnit: number
  /** Unembedded fonts that actually drew non-empty text on this page. */
  unembeddedFontsUsed: string[]
  /** Unembedded fonts selected via Tf without drawing text on this page. */
  unembeddedFontsSelectedOnly: string[]
  /** Unembedded fonts only present in /Resources /Font on this page. */
  unembeddedFontsDeclaredOnly: string[]
  imagePlacements: ImagePlacementEntry[]
  lowPpiCount: number
  minRasterPpi: number | null
  coverageGaps: CoverageGap[]
  readError?: string
}

export type DeepFontImageReport = {
  totalPages: number
  inspectedPages: number
  uncheckedPages: number
  failedPages: number[]
  partial: boolean
  hasCoverageGaps: boolean
  fonts: FontAuditEntry[]
  pages: PageDeepAudit[]
  lowPpiPlacements: ImagePlacementEntry[]
  totalRasterPlacements: number
  totalMaskPlacements: number
}

type Mat6 = [number, number, number, number, number, number]
const IDENTITY: Mat6 = [1, 0, 0, 1, 0, 0]

const MAX_DECODED_BYTES_PER_PAGE = 2 * 1024 * 1024 // 2 MiB decoded content stream budget per page
const MAX_OPS_PER_PAGE = 50000
const MAX_FORM_DEPTH = 8
const MAX_Q_DEPTH = 64

function mulMatrix(m: Mat6, c: Mat6): Mat6 {
  return [
    m[0] * c[0] + m[1] * c[2],
    m[0] * c[1] + m[1] * c[3],
    m[2] * c[0] + m[3] * c[2],
    m[2] * c[1] + m[3] * c[3],
    m[4] * c[0] + m[5] * c[2] + c[4],
    m[4] * c[1] + m[5] * c[3] + c[5],
  ]
}

function formatDisplayPpi(raw: number): number {
  // Keep 2 decimals near the 300 PPI boundary so e.g. 299.958 displays as 299.96 instead of 300.0
  if (raw < 300 && raw >= 299.9) {
    const two = Number(raw.toFixed(2))
    return two >= 300 ? Number(raw.toFixed(3)) : two
  }
  return Number(raw.toFixed(1))
}

function lookupDict(obj: unknown, context: PDFDocument['context']): PDFDict | undefined {
  if (obj instanceof PDFRef) return context.lookupMaybe(obj, PDFDict)
  return obj instanceof PDFDict ? obj : undefined
}

function lookupArray(obj: unknown, context: PDFDocument['context']): PDFArray | undefined {
  if (obj instanceof PDFRef) return context.lookupMaybe(obj, PDFArray)
  return obj instanceof PDFArray ? obj : undefined
}

function lookupNumber(obj: unknown, context: PDFDocument['context']): number | null {
  const res = obj instanceof PDFRef ? context.lookup(obj) : obj
  if (res instanceof PDFNumber) {
    const n = res.asNumber()
    return Number.isFinite(n) ? n : null
  }
  return null
}

function lookupName(obj: unknown, context: PDFDocument['context']): string | null {
  const res = obj instanceof PDFRef ? context.lookup(obj) : obj
  if (res instanceof PDFName) return res.decodeText()
  return null
}

function lookupBool(obj: unknown, context: PDFDocument['context']): boolean {
  const res = obj instanceof PDFRef ? context.lookup(obj) : obj
  return res instanceof PDFBool ? res.asBoolean() : false
}

function parseUserUnit(node: PDFDict, context: PDFDocument['context']): number {
  const raw = node.get(PDFName.of('UserUnit'))
  if (raw === undefined) return 1
  const val = lookupNumber(raw, context)
  return val && val > 0 ? val : 1
}

function lookupInheritedResources(node: PDFDict, context: PDFDocument['context']): PDFDict | undefined {
  const resKey = PDFName.of('Resources')
  const parentKey = PDFName.of('Parent')
  const visited = new Set<PDFDict>()
  let cur: PDFDict | undefined = node
  while (cur && !visited.has(cur)) {
    visited.add(cur)
    const raw = cur.get(resKey)
    if (raw !== undefined) {
      const d = lookupDict(raw, context)
      if (d) return d
    }
    const pRaw: unknown = cur.get(parentKey)
    cur = lookupDict(pRaw, context)
  }
  return undefined
}

function hasValidFontStream(desc: PDFDict, context: PDFDocument['context']): 'FontFile' | 'FontFile2' | 'FontFile3' | null {
  for (const key of ['FontFile', 'FontFile2', 'FontFile3'] as const) {
    const raw = desc.get(PDFName.of(key))
    if (raw === undefined) continue
    const resolved = raw instanceof PDFRef ? context.lookup(raw) : raw
    if (resolved instanceof PDFStream) {
      const size = resolved.getContentsSize()
      if (size > 0) return key
    }
  }
  return null
}

function inspectFontDict(
  fontRefOrDict: unknown,
  fallbackName: string,
  context: PDFDocument['context'],
): Omit<FontAuditEntry, 'usedPages' | 'selectedOnlyPages' | 'declaredOnlyPages'> {
  const id = fontRefOrDict instanceof PDFRef ? `${fontRefOrDict.objectNumber}:${fontRefOrDict.generationNumber}` : `inline:${fallbackName}`
  const dict = lookupDict(fontRefOrDict, context)
  if (!dict) {
    return { id, baseFont: fallbackName, subtype: 'Unknown', status: 'UNKNOWN', streamKey: null }
  }
  const subtype = lookupName(dict.get(PDFName.of('Subtype')), context) ?? 'Unknown'
  const baseFont = lookupName(dict.get(PDFName.of('BaseFont')), context)
    ?? lookupName(dict.get(PDFName.of('Name')), context)
    ?? fallbackName
  if (subtype === 'Type3') {
    return { id, baseFont, subtype, status: 'TYPE3', streamKey: null }
  }

  let descriptor: PDFDict | undefined
  if (subtype === 'Type0') {
    const descArr = lookupArray(dict.get(PDFName.of('DescendantFonts')), context)
    if (descArr && descArr.size() > 0) {
      const cidDict = lookupDict(descArr.get(0), context)
      if (cidDict) {
        descriptor = lookupDict(cidDict.get(PDFName.of('FontDescriptor')), context)
      }
    }
  } else {
    descriptor = lookupDict(dict.get(PDFName.of('FontDescriptor')), context)
  }

  const streamKey = descriptor ? hasValidFontStream(descriptor, context) : null
  if (streamKey) {
    const isSubset = /^[A-Z]{6}\+/.test(baseFont)
    return {
      id,
      baseFont,
      subtype,
      status: isSubset ? 'EMBEDDED_SUBSET' : 'EMBEDDED_STREAM',
      streamKey,
    }
  }
  if (subtype === 'Type1' || subtype === 'TrueType' || subtype === 'MMType1' || subtype === 'Type0') {
    return { id, baseFont, subtype, status: 'NOT_EMBEDDED', streamKey: null }
  }
  return { id, baseFont, subtype, status: 'UNKNOWN', streamKey: null }
}

type StreamToken =
  | { type: 'num'; value: number }
  | { type: 'name'; value: string }
  | { type: 'str'; nonEmpty: boolean }
  | { type: 'arr'; hasNonEmptyStr: boolean }
  | { type: 'op'; value: string }
  | { type: 'other' }

function isWs(c: number): boolean {
  return c === 0x00 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20
}

function isHexDigit(c: number): boolean {
  return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66)
}

function isDelim(c: number): boolean {
  return c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25
}

/**
 * Lightweight, allocation-conscious PDF content-stream scanner that extracts
 * graphics state (q/Q/cm), font selection (Tf) & actual non-empty text drawing
 * (Tj / ' / " / TJ), XObject invocation (Do), pattern drawing (scn/SCN), and inline images (BI).
 */
function scanContentStream(
  bytes: Uint8Array,
  budget: { opsRemaining: number; gaps: Set<CoverageGap> },
  onOp: (op: string, operands: StreamToken[]) => void,
) {
  const len = bytes.length
  let i = 0
  let operands: StreamToken[] = []

  const readLiteralString = (): boolean => {
    let depth = 1
    let byteCount = 0
    i++ // skip '('
    while (i < len && depth > 0) {
      const ch = bytes[i++]
      if (ch === 0x5c) {
        if (i < len) {
          const next = bytes[i++]
          // Line continuation \<LF> or \<CR><LF> adds 0 bytes
          if (next === 0x0d && i < len && bytes[i] === 0x0a) i++
          else if (next !== 0x0a && next !== 0x0d) byteCount++
        }
        continue
      }
      if (ch === 0x28) { depth++; byteCount++ }
      else if (ch === 0x29) { depth--; if (depth > 0) byteCount++ }
      else byteCount++
    }
    return byteCount > 0
  }

  const readHexString = (): boolean => {
    let hexDigits = 0
    i++ // skip '<'
    while (i < len && bytes[i] !== 0x3e) {
      if (isHexDigit(bytes[i])) hexDigits++
      i++
    }
    if (i < len) i++
    return hexDigits > 0
  }

  const readToken = (): StreamToken | null => {
    while (i < len) {
      const c = bytes[i]
      if (isWs(c)) { i++; continue }
      if (c === 0x25) {
        while (i < len && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++
        continue
      }
      break
    }
    if (i >= len) return null
    const c = bytes[i]

    // Literal string (...)
    if (c === 0x28) {
      return { type: 'str', nonEmpty: readLiteralString() }
    }

    // Dict <<...>> or hex string <...>
    if (c === 0x3c) {
      if (i + 1 < len && bytes[i + 1] === 0x3c) {
        let depth = 1
        i += 2
        while (i < len && depth > 0) {
          if (bytes[i] === 0x3c && i + 1 < len && bytes[i + 1] === 0x3c) { depth++; i += 2 }
          else if (bytes[i] === 0x3e && i + 1 < len && bytes[i + 1] === 0x3e) { depth--; i += 2 }
          else if (bytes[i] === 0x28) { readLiteralString() }
          else i++
        }
        return { type: 'other' }
      }
      return { type: 'str', nonEmpty: readHexString() }
    }

    // Array [...] — detect whether any string element inside is non-empty (for TJ)
    if (c === 0x5b) {
      let depth = 1
      let hasNonEmptyStr = false
      i++
      while (i < len && depth > 0) {
        const ch = bytes[i]
        if (ch === 0x5b) { depth++; i++ }
        else if (ch === 0x5d) { depth--; i++ }
        else if (ch === 0x28) { if (readLiteralString()) hasNonEmptyStr = true }
        else if (ch === 0x3c && !(i + 1 < len && bytes[i + 1] === 0x3c)) { if (readHexString()) hasNonEmptyStr = true }
        else i++
      }
      return { type: 'arr', hasNonEmptyStr }
    }

    // Name /Foo
    if (c === 0x2f) {
      i++
      const start = i
      while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) i++
      let name = ''
      for (let k = start; k < i; k++) name += String.fromCharCode(bytes[k])
      if (name.includes('#')) {
        name = name.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      }
      return { type: 'name', value: name }
    }

    // Number or operator
    const start = i
    while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) i++
    if (i === start) { i++; return { type: 'other' } }
    let word = ''
    for (let k = start; k < i; k++) word += String.fromCharCode(bytes[k])

    const first = word.charCodeAt(0)
    if ((first >= 0x30 && first <= 0x39) || first === 0x2d || first === 0x2b || first === 0x2e) {
      const num = Number(word)
      if (Number.isFinite(num)) return { type: 'num', value: num }
    }
    if (word === 'true' || word === 'false' || word === 'null') return { type: 'other' }
    return { type: 'op', value: word }
  }

  while (i < len) {
    if (budget.opsRemaining <= 0) {
      budget.gaps.add('STREAM_OPS_BUDGET_EXCEEDED')
      return
    }
    const tok = readToken()
    if (!tok) break
    if (tok.type === 'op') {
      budget.opsRemaining--
      if (tok.value === 'BI') {
        budget.gaps.add('INLINE_IMAGE')
        while (i < len) {
          if (bytes[i] === 0x45 && i + 1 < len && bytes[i + 1] === 0x49) {
            const prevOk = i === 0 || isWs(bytes[i - 1])
            const nextOk = i + 2 >= len || isWs(bytes[i + 2]) || isDelim(bytes[i + 2])
            if (prevOk && nextOk) { i += 2; break }
          }
          i++
        }
        operands = []
        continue
      }
      onOp(tok.value, operands)
      operands = []
    } else {
      if (operands.length < 16) operands.push(tok)
    }
  }
}

function decodeStreamBytes(
  stream: PDFStream,
  budget: { bytesRemaining: number; gaps: Set<CoverageGap> },
): Uint8Array | null {
  try {
    let decoded: Uint8Array
    if (stream instanceof PDFRawStream) {
      const filter = stream.dict.get(PDFName.of('Filter'))
      decoded = filter ? decodePDFRawStream(stream).decode() : stream.getContents()
    } else {
      decoded = stream.getContents()
    }
    if (decoded.byteLength > budget.bytesRemaining) {
      budget.gaps.add('STREAM_BYTES_BUDGET_EXCEEDED')
      return null
    }
    budget.bytesRemaining -= decoded.byteLength
    return decoded
  } catch {
    budget.gaps.add('UNSUPPORTED_STREAM_FILTER')
    return null
  }
}

function extractPageStreams(pageNode: PDFDict, context: PDFDocument['context']): PDFStream[] {
  const contents = pageNode.get(PDFName.of('Contents'))
  if (!contents) return []
  const resolved = contents instanceof PDFRef ? context.lookup(contents) : contents
  if (resolved instanceof PDFStream) return [resolved]
  if (resolved instanceof PDFArray) {
    const out: PDFStream[] = []
    for (let k = 0; k < resolved.size(); k++) {
      const item = resolved.get(k)
      const s = item instanceof PDFRef ? context.lookup(item) : item
      if (s instanceof PDFStream) out.push(s)
    }
    return out
  }
  return []
}

function parseFormMatrix(formDict: PDFDict, context: PDFDocument['context']): Mat6 {
  const arr = lookupArray(formDict.get(PDFName.of('Matrix')), context)
  if (!arr || arr.size() !== 6) return IDENTITY
  const nums: number[] = []
  for (let k = 0; k < 6; k++) {
    const n = lookupNumber(arr.get(k), context)
    if (n === null) return IDENTITY
    nums.push(n)
  }
  return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]]
}

type ActiveFontState = { refOrDict: unknown; resName: string } | null
type GState = {
  ctm: Mat6
  font: ActiveFontState
  fillTilingPattern: boolean
  strokeTilingPattern: boolean
  textRenderMode: number
}

export async function inspectPdfFontsAndImagesFromBytes(
  bytes: Uint8Array,
  options: {
    maxPages?: number
    isCancelled?: () => boolean
    onProgress?: (done: number, total: number) => void
  } = {},
): Promise<DeepFontImageReport> {
  const maxPages = options.maxPages ?? 828
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: false,
    updateMetadata: false,
  })
  const context = doc.context
  const pdfPages = doc.getPages()
  const totalPages = pdfPages.length
  const targetCount = Math.min(totalPages, maxPages)

  const fontRegistry = new Map<string, FontAuditEntry>()
  const pageAudits: PageDeepAudit[] = []
  const failedPages: number[] = []
  const allLowPpi: ImagePlacementEntry[] = []
  let totalRasterPlacements = 0
  let totalMaskPlacements = 0
  let partial = false
  let anyCoverageGap = false

  options.onProgress?.(0, targetCount)

  const registerFont = (
    fontRefOrDict: unknown,
    fallbackName: string,
    pageNumber: number,
    tier: 'declared' | 'selected' | 'used',
  ): FontAuditEntry => {
    const meta = inspectFontDict(fontRefOrDict, fallbackName, context)
    let entry = fontRegistry.get(meta.id)
    if (!entry) {
      entry = { ...meta, usedPages: [], selectedOnlyPages: [], declaredOnlyPages: [] }
      fontRegistry.set(meta.id, entry)
    }
    const rm = (arr: number[], v: number) => {
      const idx = arr.indexOf(v)
      if (idx >= 0) arr.splice(idx, 1)
    }
    if (tier === 'used') {
      if (!entry.usedPages.includes(pageNumber)) entry.usedPages.push(pageNumber)
      rm(entry.selectedOnlyPages, pageNumber)
      rm(entry.declaredOnlyPages, pageNumber)
    } else if (tier === 'selected') {
      if (!entry.usedPages.includes(pageNumber) && !entry.selectedOnlyPages.includes(pageNumber)) {
        entry.selectedOnlyPages.push(pageNumber)
      }
      rm(entry.declaredOnlyPages, pageNumber)
    } else {
      if (
        !entry.usedPages.includes(pageNumber) &&
        !entry.selectedOnlyPages.includes(pageNumber) &&
        !entry.declaredOnlyPages.includes(pageNumber)
      ) {
        entry.declaredOnlyPages.push(pageNumber)
      }
    }
    return entry
  }

  const batchSize = 15
  for (let i = 0; i < targetCount; i++) {
    if (options.isCancelled?.()) {
      partial = true
      break
    }
    const pageNumber = i + 1
    try {
      const pageNode = pdfPages[i].node
      const userUnit = parseUserUnit(pageNode, context)
      const pageResources = lookupInheritedResources(pageNode, context)
      const placements: ImagePlacementEntry[] = []
      const gaps = new Set<CoverageGap>()
      const pageUsedUnembedded = new Set<string>()
      const pageSelUnembedded = new Set<string>()
      const pageDeclUnembedded = new Set<string>()
      const budget = {
        bytesRemaining: MAX_DECODED_BYTES_PER_PAGE,
        opsRemaining: MAX_OPS_PER_PAGE,
        gaps,
      }

      const annots = lookupArray(pageNode.get(PDFName.of('Annots')), context)
      if (annots) {
        for (let a = 0; a < annots.size(); a++) {
          const ad = lookupDict(annots.get(a), context)
          if (ad && ad.get(PDFName.of('AP')) !== undefined) {
            gaps.add('ANNOTATION_AP')
            break
          }
        }
      }

      const registerDeclaredFontsInResources = (res: PDFDict | undefined) => {
        if (!res) return
        const fontDict = lookupDict(res.get(PDFName.of('Font')), context)
        if (fontDict) {
          for (const [k, v] of fontDict.entries()) {
            const entry = registerFont(v, k.decodeText(), pageNumber, 'declared')
            if (
              entry.status === 'NOT_EMBEDDED' &&
              !pageUsedUnembedded.has(entry.baseFont) &&
              !pageSelUnembedded.has(entry.baseFont)
            ) {
              pageDeclUnembedded.add(entry.baseFont)
            }
          }
        }
      }

      registerDeclaredFontsInResources(pageResources)

      const recordImagePlacement = (
        resName: string,
        imgDict: PDFDict,
        ctm: Mat6,
        kindOverride?: ImagePlacementKind,
      ) => {
        const wPx = lookupNumber(imgDict.get(PDFName.of('Width')), context) ?? 0
        const hPx = lookupNumber(imgDict.get(PDFName.of('Height')), context) ?? 0
        const isImageMask = lookupBool(imgDict.get(PDFName.of('ImageMask')), context)
        const smaskRef = imgDict.get(PDFName.of('SMask'))
        const kind: ImagePlacementKind = kindOverride ?? (isImageMask ? 'IMAGE_MASK' : 'RASTER')

        const [a, b, c, d] = ctm
        const wPts = Math.hypot(a, b)
        const hPts = Math.hypot(c, d)
        const det = a * d - b * c
        const singular = wPts <= 1e-6 || hPts <= 1e-6 || Math.abs(det) <= 1e-9 || wPx <= 0 || hPx <= 0

        let rawPpiX: number | null = null
        let rawPpiY: number | null = null
        let rawMinPpi: number | null = null
        let ppiX: number | null = null
        let ppiY: number | null = null
        let minPpi: number | null = null
        let printedWidthIn: number | null = null
        let printedHeightIn: number | null = null
        let sheared = false

        if (!singular) {
          printedWidthIn = Number(((wPts * userUnit) / 72).toFixed(4))
          printedHeightIn = Number(((hPts * userUnit) / 72).toFixed(4))
          rawPpiX = (72 * wPx) / (userUnit * wPts)
          rawPpiY = (72 * hPx) / (userUnit * hPts)
          rawMinPpi = Math.min(rawPpiX, rawPpiY)
          ppiX = formatDisplayPpi(rawPpiX)
          ppiY = formatDisplayPpi(rawPpiY)
          minPpi = formatDisplayPpi(rawMinPpi)
          const cosTheta = Math.abs(a * c + b * d) / (wPts * hPts)
          sheared = cosTheta > 0.05
        }

        // Compare unrounded rawMinPpi against 300 so e.g. 299.958 is NEVER missed by rounding!
        const below300 = kind === 'RASTER' && rawMinPpi !== null && rawMinPpi < 300
        const entry: ImagePlacementEntry = {
          pageNumber,
          resourceName: resName,
          kind,
          pixelWidth: Math.round(wPx),
          pixelHeight: Math.round(hPx),
          printedWidthIn,
          printedHeightIn,
          rawPpiX,
          rawPpiY,
          rawMinPpi,
          ppiX,
          ppiY,
          minPpi,
          sheared,
          singular,
          below300,
          hasSoftMask: smaskRef !== undefined,
        }
        placements.push(entry)
        if (kind === 'RASTER') {
          totalRasterPlacements++
          if (below300) allLowPpi.push(entry)
        } else {
          totalMaskPlacements++
        }

        if (!kindOverride && smaskRef !== undefined) {
          const smObj = smaskRef instanceof PDFRef ? context.lookup(smaskRef) : smaskRef
          if (smObj instanceof PDFStream) {
            recordImagePlacement(`${resName}/SMask`, smObj.dict, ctm, 'SOFT_MASK')
          }
        }
      }

      const isTilingPatternName = (patName: string, patDict: PDFDict | undefined): boolean => {
        if (!patDict) return false
        const pv = patDict.get(PDFName.of(patName))
        if (pv === undefined) return false
        const pObj = pv instanceof PDFRef ? context.lookup(pv) : pv
        const pDict = pObj instanceof PDFStream ? pObj.dict : (pObj instanceof PDFDict ? pObj : undefined)
        return Boolean(pDict && lookupNumber(pDict.get(PDFName.of('PatternType')), context) === 1)
      }

      const traverseStreams = (
        streams: PDFStream[],
        res: PDFDict | undefined,
        initialCtm: Mat6,
        depth: number,
        activeForms: Set<PDFStream>,
        initialGraphicsState: {
          fillTilingPattern: boolean
          strokeTilingPattern: boolean
          textRenderMode: number
        } = {
          fillTilingPattern: false,
          strokeTilingPattern: false,
          textRenderMode: 0,
        },
      ) => {
        const stack: GState[] = []
        let state: GState = {
          ctm: initialCtm,
          font: null,
          fillTilingPattern: initialGraphicsState.fillTilingPattern,
          strokeTilingPattern: initialGraphicsState.strokeTilingPattern,
          textRenderMode: initialGraphicsState.textRenderMode,
        }
        const fontMap = res ? lookupDict(res.get(PDFName.of('Font')), context) : undefined
        const xobjMap = res ? lookupDict(res.get(PDFName.of('XObject')), context) : undefined
        const patMap = res ? lookupDict(res.get(PDFName.of('Pattern')), context) : undefined

        const markCurrentFontDrawn = () => {
          const tr = state.textRenderMode
          const textFills = tr === 0 || tr === 2 || tr === 4 || tr === 6
          const textStrokes = tr === 1 || tr === 2 || tr === 5 || tr === 6
          if ((textFills && state.fillTilingPattern) || (textStrokes && state.strokeTilingPattern)) {
            gaps.add('TILING_PATTERN')
          }
          if (!state.font) return
          const entry = registerFont(state.font.refOrDict, state.font.resName, pageNumber, 'used')
          if (entry.status === 'NOT_EMBEDDED') {
            pageUsedUnembedded.add(entry.baseFont)
            pageSelUnembedded.delete(entry.baseFont)
            pageDeclUnembedded.delete(entry.baseFont)
          } else if (entry.status === 'TYPE3') {
            gaps.add('TYPE3_FONT')
          }
        }

        for (const stream of streams) {
          const decoded = decodeStreamBytes(stream, budget)
          if (!decoded) continue
          scanContentStream(decoded, budget, (op, operands) => {
            if (op === 'q') {
              if (stack.length < MAX_Q_DEPTH) {
                stack.push({
                  ctm: state.ctm,
                  font: state.font,
                  fillTilingPattern: state.fillTilingPattern,
                  strokeTilingPattern: state.strokeTilingPattern,
                  textRenderMode: state.textRenderMode,
                })
              }
            } else if (op === 'Q') {
              const prev = stack.pop()
              if (prev) state = prev
            } else if (op === 'cm' && operands.length >= 6) {
              const tail = operands.slice(-6)
              if (tail.every(t => t.type === 'num')) {
                const m: Mat6 = [
                  (tail[0] as { type: 'num'; value: number }).value,
                  (tail[1] as { type: 'num'; value: number }).value,
                  (tail[2] as { type: 'num'; value: number }).value,
                  (tail[3] as { type: 'num'; value: number }).value,
                  (tail[4] as { type: 'num'; value: number }).value,
                  (tail[5] as { type: 'num'; value: number }).value,
                ]
                state.ctm = mulMatrix(m, state.ctm)
              }
            } else if (op === 'Tf' && operands.length >= 2 && fontMap) {
              const nameTok = operands[operands.length - 2]
              if (nameTok.type === 'name') {
                const fontVal = fontMap.get(PDFName.of(nameTok.value))
                if (fontVal !== undefined) {
                  state.font = { refOrDict: fontVal, resName: nameTok.value }
                  const entry = registerFont(fontVal, nameTok.value, pageNumber, 'selected')
                  if (entry.status === 'NOT_EMBEDDED' && !pageUsedUnembedded.has(entry.baseFont)) {
                    pageSelUnembedded.add(entry.baseFont)
                    pageDeclUnembedded.delete(entry.baseFont)
                  }
                } else {
                  state.font = null
                }
              }
            } else if (op === 'Tr' && operands.length >= 1) {
              const last = operands[operands.length - 1]
              if (last.type === 'num' && Number.isInteger(last.value) && last.value >= 0 && last.value <= 7) {
                state.textRenderMode = last.value
              }
            } else if (op === 'Tj' || op === "'" || op === '"') {
              const last = operands[operands.length - 1]
              if (last && last.type === 'str' && last.nonEmpty) {
                markCurrentFontDrawn()
              }
            } else if (op === 'TJ') {
              const last = operands[operands.length - 1]
              if (last && last.type === 'arr' && last.hasNonEmptyStr) {
                markCurrentFontDrawn()
              }
            } else if (op === 'g' || op === 'rg' || op === 'k' || op === 'sc') {
              state.fillTilingPattern = false
            } else if (op === 'G' || op === 'RG' || op === 'K' || op === 'SC') {
              state.strokeTilingPattern = false
            } else if (op === 'cs') {
              // PDF 32000-1 §8.6.8: setting a colour space resets the current colour to initial
              state.fillTilingPattern = false
            } else if (op === 'CS') {
              state.strokeTilingPattern = false
            } else if (op === 'scn') {
              const last = operands[operands.length - 1]
              state.fillTilingPattern = Boolean(last?.type === 'name' && isTilingPatternName(last.value, patMap))
            } else if (op === 'SCN') {
              const last = operands[operands.length - 1]
              state.strokeTilingPattern = Boolean(last?.type === 'name' && isTilingPatternName(last.value, patMap))
            } else if (op === 'f' || op === 'F' || op === 'f*') {
              if (state.fillTilingPattern) gaps.add('TILING_PATTERN')
            } else if (op === 'S' || op === 's') {
              if (state.strokeTilingPattern) gaps.add('TILING_PATTERN')
            } else if (op === 'B' || op === 'B*' || op === 'b' || op === 'b*') {
              if (state.fillTilingPattern || state.strokeTilingPattern) gaps.add('TILING_PATTERN')
            } else if (op === 'Do' && operands.length >= 1 && xobjMap) {
              const nameTok = operands[operands.length - 1]
              if (nameTok.type !== 'name') return
              const rawX = xobjMap.get(PDFName.of(nameTok.value))
              if (rawX === undefined) return
              const xObj = rawX instanceof PDFRef ? context.lookup(rawX) : rawX
              if (!(xObj instanceof PDFStream)) return
              const subtype = lookupName(xObj.dict.get(PDFName.of('Subtype')), context)
              if (subtype === 'Image') {
                recordImagePlacement(nameTok.value, xObj.dict, state.ctm)
              } else if (subtype === 'Form') {
                if (depth >= MAX_FORM_DEPTH || activeForms.has(xObj)) {
                  gaps.add('FORM_DEPTH_EXCEEDED')
                  return
                }
                const formMatrix = parseFormMatrix(xObj.dict, context)
                const formCtm = mulMatrix(formMatrix, state.ctm)
                const formRes = lookupDict(xObj.dict.get(PDFName.of('Resources')), context) ?? res
                registerDeclaredFontsInResources(formRes)
                activeForms.add(xObj)
                traverseStreams([xObj], formRes, formCtm, depth + 1, activeForms, {
                  fillTilingPattern: state.fillTilingPattern,
                  strokeTilingPattern: state.strokeTilingPattern,
                  textRenderMode: state.textRenderMode,
                })
                activeForms.delete(xObj)
              }
            }
          })
        }
      }

      const pageStreams = extractPageStreams(pageNode, context)
      traverseStreams(pageStreams, pageResources, IDENTITY, 0, new Set())

      const rasterRawPpis = placements
        .filter(p => p.kind === 'RASTER' && p.rawMinPpi !== null)
        .map(p => p.rawMinPpi as number)
      const minRasterPpi = rasterRawPpis.length > 0 ? formatDisplayPpi(Math.min(...rasterRawPpis)) : null
      const lowPpiCount = placements.filter(p => p.below300).length
      const gapList = Array.from(gaps).sort()
      if (gapList.length > 0) anyCoverageGap = true

      pageAudits.push({
        pageNumber,
        userUnit,
        unembeddedFontsUsed: Array.from(pageUsedUnembedded),
        unembeddedFontsSelectedOnly: Array.from(pageSelUnembedded),
        unembeddedFontsDeclaredOnly: Array.from(pageDeclUnembedded),
        imagePlacements: placements,
        lowPpiCount,
        minRasterPpi,
        coverageGaps: gapList,
      })
    } catch {
      failedPages.push(pageNumber)
      pageAudits.push({
        pageNumber,
        userUnit: 1,
        unembeddedFontsUsed: [],
        unembeddedFontsSelectedOnly: [],
        unembeddedFontsDeclaredOnly: [],
        imagePlacements: [],
        lowPpiCount: 0,
        minRasterPpi: null,
        coverageGaps: [],
        readError: 'Failed to audit page fonts/images',
      })
    }

    if (pageNumber % batchSize === 0 || pageNumber === targetCount) {
      options.onProgress?.(pageNumber, targetCount)
      if (pageNumber < targetCount) {
        await new Promise<void>(resolve => setTimeout(resolve, 0))
      }
    }
  }

  const fonts = Array.from(fontRegistry.values()).sort((a, b) => {
    const rank = (f: FontAuditEntry) => {
      if (f.status === 'NOT_EMBEDDED' && f.usedPages.length > 0) return 0
      if (f.status === 'NOT_EMBEDDED') return 1
      if (f.status === 'UNKNOWN') return 2
      if (f.status === 'TYPE3') return 3
      if (f.status === 'EMBEDDED_SUBSET') return 4
      return 5
    }
    return rank(a) - rank(b) || a.baseFont.localeCompare(b.baseFont)
  })

  return {
    totalPages,
    inspectedPages: pageAudits.length,
    uncheckedPages: Math.max(0, totalPages - pageAudits.length),
    failedPages,
    partial: partial || anyCoverageGap,
    hasCoverageGaps: anyCoverageGap,
    fonts,
    pages: pageAudits,
    lowPpiPlacements: allLowPpi,
    totalRasterPlacements,
    totalMaskPlacements,
  }
}
