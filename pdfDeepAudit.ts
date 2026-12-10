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
  | 'STRUCTURE_BUDGET_EXCEEDED'
  | 'MALFORMED_STRUCTURE'

export type XfaKind = 'none' | 'stream' | 'array'

export type AnnotationBreakdown = {
  total: number
  bySubtype: Record<string, number>
  linkedWidgetCount: number
}

export type PageStructureAudit = {
  annotations: AnnotationBreakdown
  ocgUsed: boolean
  ocgAnnotUsed: boolean
  transparencyDeclared: boolean
  transparencyGroupInvoked: boolean
  transparencyUsed: boolean
}

export type PdfStructureSummary = {
  encryption: 'none' | 'encrypted'
  permissions: 'not_applicable' | 'unknown'
  acroFormPresent: boolean
  acroFormEmpty: boolean
  acroFormFieldCount: number
  xfa: XfaKind
  outlinesPresent: boolean
  outlineCount: number
  ocgDeclaredCount: number
  ocgUsedPages: number[]
  ocgAnnotPages: number[]
  annotationTotal: number
  annotationBySubtype: Record<string, number>
  annotationPages: number[]
  linkedWidgetCount: number
  transparencyDeclaredPages: number[]
  transparencyGroupInvokedPages: number[]
  transparencyUsedPages: number[]
  partial: boolean
  budgetExceeded: boolean
  malformed: boolean
}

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
  structure: PageStructureAudit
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
  structure: PdfStructureSummary
}

type Mat6 = [number, number, number, number, number, number]
const IDENTITY: Mat6 = [1, 0, 0, 1, 0, 0]

const MAX_DECODED_BYTES_PER_PAGE = 2 * 1024 * 1024 // 2 MiB decoded content stream budget per page
const MAX_OPS_PER_PAGE = 50000
const MAX_FORM_DEPTH = 8
const MAX_Q_DEPTH = 64
const MAX_STRUCT_NODES = 10000
const MAX_STRUCT_DEPTH = 32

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
  fillAlphaLt1: boolean
  strokeAlphaLt1: boolean
  nonNormalBlend: boolean
  hasGsSMask: boolean
}

function isTransparencyGroup(dict: PDFDict | undefined, context: PDFDocument['context']): boolean {
  if (!dict) return false
  const grp = lookupDict(dict.get(PDFName.of('Group')), context)
  if (!grp) return false
  return lookupName(grp.get(PDFName.of('S')), context) === 'Transparency'
}

function hasValidSoftMaskEntry(dict: PDFDict | undefined, context: PDFDocument['context']): boolean {
  if (!dict) return false
  const raw = dict.get(PDFName.of('SMask'))
  if (raw === undefined) return false
  const resolved = raw instanceof PDFRef ? context.lookup(raw) : raw
  if (!resolved) return false
  if (resolved instanceof PDFName && resolved.decodeText() === 'None') return false
  return resolved instanceof PDFDict || resolved instanceof PDFStream
}

function hasValidOcEntry(dict: PDFDict | undefined, context: PDFDocument['context']): boolean {
  if (!dict) return false
  const raw = dict.get(PDFName.of('OC'))
  if (raw === undefined) return false
  return lookupDict(raw, context) !== undefined
}

function isNonNormalBlendMode(raw: unknown, context: PDFDocument['context']): boolean {
  if (raw === undefined) return false
  const resolved = raw instanceof PDFRef ? context.lookup(raw) : raw
  if (resolved instanceof PDFName) {
    const nm = resolved.decodeText()
    return nm !== 'Normal' && nm !== 'Compatible'
  }
  if (resolved instanceof PDFArray) {
    for (let k = 0; k < resolved.size(); k++) {
      const nm = lookupName(resolved.get(k), context)
      if (nm && nm !== 'Normal' && nm !== 'Compatible') return true
    }
  }
  return false
}

function inspectExtGStateFlags(gsDict: PDFDict, context: PDFDocument['context']): {
  caSet: boolean
  caLt1: boolean
  CASet: boolean
  CALt1: boolean
  bmSet: boolean
  bmNonNormal: boolean
  smaskSet: boolean
  smaskValid: boolean
} {
  const caRaw = gsDict.get(PDFName.of('ca'))
  const caVal = caRaw !== undefined ? lookupNumber(caRaw, context) : null
  const CARaw = gsDict.get(PDFName.of('CA'))
  const CAVal = CARaw !== undefined ? lookupNumber(CARaw, context) : null
  const bmRaw = gsDict.get(PDFName.of('BM'))
  const smaskRaw = gsDict.get(PDFName.of('SMask'))
  return {
    caSet: caVal !== null,
    caLt1: caVal !== null && caVal < 1,
    CASet: CAVal !== null,
    CALt1: CAVal !== null && CAVal < 1,
    bmSet: bmRaw !== undefined,
    bmNonNormal: bmRaw !== undefined && isNonNormalBlendMode(bmRaw, context),
    smaskSet: smaskRaw !== undefined,
    smaskValid: smaskRaw !== undefined && hasValidSoftMaskEntry(gsDict, context),
  }
}

function inspectCatalogStructure(doc: PDFDocument): {
  acroFormPresent: boolean
  acroFormEmpty: boolean
  acroFormFieldCount: number
  xfa: XfaKind
  linkedWidgetDicts: Set<PDFDict>
  outlinesPresent: boolean
  outlineCount: number
  ocgDeclaredCount: number
  budgetExceeded: boolean
  malformed: boolean
} {
  const context = doc.context
  const catalog = doc.catalog
  const linkedWidgetDicts = new Set<PDFDict>()
  let budgetExceeded = false
  let malformed = false

  // 1. AcroForm & XFA
  let acroFormPresent = false
  let acroFormEmpty = false
  let acroFormFieldCount = 0
  let xfa: XfaKind = 'none'
  try {
    const rawAcro = catalog.get(PDFName.of('AcroForm'))
    if (rawAcro !== undefined) {
      const acroDict = lookupDict(rawAcro, context)
      if (!acroDict) {
        malformed = true
      } else {
        acroFormPresent = true
        const rawXfa = acroDict.get(PDFName.of('XFA'))
        if (rawXfa !== undefined) {
          const resolvedXfa = rawXfa instanceof PDFRef ? context.lookup(rawXfa) : rawXfa
          if (resolvedXfa instanceof PDFStream) {
            xfa = 'stream'
          } else if (resolvedXfa instanceof PDFArray && resolvedXfa.size() > 0) {
            xfa = 'array'
          }
        }
        const rawFields = acroDict.get(PDFName.of('Fields'))
        const fieldsArr = rawFields !== undefined ? lookupArray(rawFields, context) : undefined
        if (rawFields !== undefined && !fieldsArr) {
          malformed = true
        } else if (fieldsArr && fieldsArr.size() > 0) {
          const visitedFields = new Set<PDFDict>()
          let nodes = 0
          const walkField = (node: PDFDict, depth: number) => {
            if (visitedFields.has(node)) return
            if (nodes >= MAX_STRUCT_NODES || depth > MAX_STRUCT_DEPTH) {
              budgetExceeded = true
              return
            }
            visitedFields.add(node)
            nodes++

            const kidsArr = lookupArray(node.get(PDFName.of('Kids')), context)
            const childDicts: PDFDict[] = []
            if (kidsArr) {
              for (let k = 0; k < kidsArr.size(); k++) {
                const cd = lookupDict(kidsArr.get(k), context)
                if (cd) childDicts.push(cd)
              }
            }
            const fieldKids = childDicts.filter(cd => {
              const sub = lookupName(cd.get(PDFName.of('Subtype')), context)
              const hasFieldKeys =
                cd.get(PDFName.of('T')) !== undefined ||
                cd.get(PDFName.of('FT')) !== undefined ||
                cd.get(PDFName.of('Kids')) !== undefined
              return sub !== 'Widget' || hasFieldKeys
            })
            if (fieldKids.length > 0) {
              for (const fk of fieldKids) walkField(fk, depth + 1)
            } else {
              // Terminal field (may be merged with a Widget or own pure Widget kids)
              acroFormFieldCount++
              if (lookupName(node.get(PDFName.of('Subtype')), context) === 'Widget') {
                linkedWidgetDicts.add(node)
              }
              for (const cd of childDicts) {
                if (lookupName(cd.get(PDFName.of('Subtype')), context) === 'Widget') {
                  linkedWidgetDicts.add(cd)
                }
              }
            }
          }
          for (let k = 0; k < fieldsArr.size(); k++) {
            const fd = lookupDict(fieldsArr.get(k), context)
            if (fd) walkField(fd, 0)
          }
        }
        if (acroFormFieldCount === 0 && xfa === 'none') {
          acroFormEmpty = true
        }
      }
    }
  } catch {
    malformed = true
  }

  // 2. Outlines (Bookmarks) — traverse First/Next with dedup (ignores negative /Count)
  let outlinesPresent = false
  let outlineCount = 0
  try {
    const rawOutlines = catalog.get(PDFName.of('Outlines'))
    if (rawOutlines !== undefined) {
      const outlinesDict = lookupDict(rawOutlines, context)
      if (!outlinesDict) {
        malformed = true
      } else {
        outlinesPresent = true
        const firstRaw = outlinesDict.get(PDFName.of('First'))
        const firstDict = firstRaw !== undefined ? lookupDict(firstRaw, context) : undefined
        if (firstDict) {
          const visitedOutlines = new Set<PDFDict>()
          const stack: { node: PDFDict; depth: number }[] = [{ node: firstDict, depth: 0 }]
          while (stack.length > 0) {
            if (visitedOutlines.size >= MAX_STRUCT_NODES) {
              budgetExceeded = true
              break
            }
            const cur = stack.pop()!
            if (visitedOutlines.has(cur.node)) continue
            if (cur.depth > MAX_STRUCT_DEPTH) {
              budgetExceeded = true
              continue
            }
            visitedOutlines.add(cur.node)
            outlineCount++
            const nextDict = lookupDict(cur.node.get(PDFName.of('Next')), context)
            if (nextDict && !visitedOutlines.has(nextDict)) {
              stack.push({ node: nextDict, depth: cur.depth })
            }
            const childDict = lookupDict(cur.node.get(PDFName.of('First')), context)
            if (childDict && !visitedOutlines.has(childDict)) {
              stack.push({ node: childDict, depth: cur.depth + 1 })
            }
          }
        }
      }
    }
  } catch {
    malformed = true
  }

  // 3. Optional Content Groups (Layers)
  let ocgDeclaredCount = 0
  try {
    const rawOcProps = catalog.get(PDFName.of('OCProperties'))
    if (rawOcProps !== undefined) {
      const ocProps = lookupDict(rawOcProps, context)
      if (!ocProps) {
        malformed = true
      } else {
        const ocgsArr = lookupArray(ocProps.get(PDFName.of('OCGs')), context)
        if (ocgsArr) {
          const uniqueOcgs = new Set<PDFDict>()
          for (let k = 0; k < ocgsArr.size(); k++) {
            if (uniqueOcgs.size >= MAX_STRUCT_NODES) {
              budgetExceeded = true
              break
            }
            const od = lookupDict(ocgsArr.get(k), context)
            if (od) uniqueOcgs.add(od)
          }
          ocgDeclaredCount = uniqueOcgs.size
        }
      }
    }
  } catch {
    malformed = true
  }

  return {
    acroFormPresent,
    acroFormEmpty,
    acroFormFieldCount,
    xfa,
    linkedWidgetDicts,
    outlinesPresent,
    outlineCount,
    ocgDeclaredCount,
    budgetExceeded,
    malformed,
  }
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

  const catalogStruct = inspectCatalogStructure(doc)
  const docAnnotBySubtype: Record<string, number> = {}
  const docAnnotPages: number[] = []
  let docAnnotTotal = 0
  let docLinkedWidgets = 0
  const docOcgUsedPages: number[] = []
  const docOcgAnnotPages: number[] = []
  const docTransparencyDeclaredPages: number[] = []
  const docTransparencyGroupInvokedPages: number[] = []
  const docTransparencyUsedPages: number[] = []

  const fontRegistry = new Map<string, FontAuditEntry>()
  const pageAudits: PageDeepAudit[] = []
  const failedPages: number[] = []
  const allLowPpi: ImagePlacementEntry[] = []
  let totalRasterPlacements = 0
  let totalMaskPlacements = 0
  let partial = false
  let anyCoverageGap = catalogStruct.budgetExceeded || catalogStruct.malformed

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

      const pageAnnotBySubtype: Record<string, number> = {}
      let pageAnnotTotal = 0
      let pageLinkedWidgets = 0
      let pageOcgAnnotUsed = false
      const annots = lookupArray(pageNode.get(PDFName.of('Annots')), context)
      if (annots && annots.size() > 0) {
        const seenAnnots = new Set<PDFDict>()
        for (let a = 0; a < annots.size(); a++) {
          const ad = lookupDict(annots.get(a), context)
          if (!ad || seenAnnots.has(ad)) continue
          seenAnnots.add(ad)
          if (ad.get(PDFName.of('AP')) !== undefined) {
            gaps.add('ANNOTATION_AP')
          }
          if (hasValidOcEntry(ad, context)) {
            pageOcgAnnotUsed = true
          }
          const sub = lookupName(ad.get(PDFName.of('Subtype')), context) ?? 'Other'
          pageAnnotBySubtype[sub] = (pageAnnotBySubtype[sub] ?? 0) + 1
          pageAnnotTotal++
          if (sub === 'Widget' && catalogStruct.linkedWidgetDicts.has(ad)) {
            pageLinkedWidgets++
          }
        }
      }

      const pageHasTransparencyGroup = isTransparencyGroup(pageNode, context)
      let pageTransparencyDeclared = pageHasTransparencyGroup
      let pageTransparencyGroupInvoked = false
      let pageTransparencyUsed = false
      let pagePaintCount = 0
      let pageOcgUsed = false

      const scanResourcesForDeclaredTransparency = (res: PDFDict | undefined) => {
        if (!res || pageTransparencyDeclared) return
        const gsMap = lookupDict(res.get(PDFName.of('ExtGState')), context)
        if (gsMap) {
          for (const [, v] of gsMap.entries()) {
            const gd = lookupDict(v, context)
            if (!gd) continue
            const fl = inspectExtGStateFlags(gd, context)
            if (fl.caLt1 || fl.CALt1 || fl.bmNonNormal || fl.smaskValid) {
              pageTransparencyDeclared = true
              return
            }
          }
        }
        const xoMap = lookupDict(res.get(PDFName.of('XObject')), context)
        if (xoMap) {
          for (const [, v] of xoMap.entries()) {
            const obj = v instanceof PDFRef ? context.lookup(v) : v
            if (!(obj instanceof PDFStream)) continue
            const st = lookupName(obj.dict.get(PDFName.of('Subtype')), context)
            if (st === 'Form' && isTransparencyGroup(obj.dict, context)) {
              pageTransparencyDeclared = true
              return
            }
            if (st === 'Image' && hasValidSoftMaskEntry(obj.dict, context)) {
              pageTransparencyDeclared = true
              return
            }
          }
        }
      }

      scanResourcesForDeclaredTransparency(pageResources)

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
        const gsDictMap = lookupDict(res.get(PDFName.of('ExtGState')), context)
        if (gsDictMap) {
          for (const [k, v] of gsDictMap.entries()) {
            const gd = lookupDict(v, context)
            const fArr = gd ? lookupArray(gd.get(PDFName.of('Font')), context) : undefined
            if (fArr && fArr.size() >= 1) {
              const entry = registerFont(fArr.get(0), `ExtGState:${k.decodeText()}`, pageNumber, 'declared')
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
          font: ActiveFontState
          fillTilingPattern: boolean
          strokeTilingPattern: boolean
          textRenderMode: number
          fillAlphaLt1: boolean
          strokeAlphaLt1: boolean
          nonNormalBlend: boolean
          hasGsSMask: boolean
        } = {
          font: null,
          fillTilingPattern: false,
          strokeTilingPattern: false,
          textRenderMode: 0,
          fillAlphaLt1: false,
          strokeAlphaLt1: false,
          nonNormalBlend: false,
          hasGsSMask: false,
        },
      ) => {
        const stack: GState[] = []
        let state: GState = {
          ctm: initialCtm,
          font: initialGraphicsState.font,
          fillTilingPattern: initialGraphicsState.fillTilingPattern,
          strokeTilingPattern: initialGraphicsState.strokeTilingPattern,
          textRenderMode: initialGraphicsState.textRenderMode,
          fillAlphaLt1: initialGraphicsState.fillAlphaLt1,
          strokeAlphaLt1: initialGraphicsState.strokeAlphaLt1,
          nonNormalBlend: initialGraphicsState.nonNormalBlend,
          hasGsSMask: initialGraphicsState.hasGsSMask,
        }
        const fontMap = res ? lookupDict(res.get(PDFName.of('Font')), context) : undefined
        const xobjMap = res ? lookupDict(res.get(PDFName.of('XObject')), context) : undefined
        const patMap = res ? lookupDict(res.get(PDFName.of('Pattern')), context) : undefined
        const shadingMap = res ? lookupDict(res.get(PDFName.of('Shading')), context) : undefined
        const extGsMap = res ? lookupDict(res.get(PDFName.of('ExtGState')), context) : undefined
        const propsMap = res ? lookupDict(res.get(PDFName.of('Properties')), context) : undefined

        const markCurrentFontDrawn = () => {
          const tr = state.textRenderMode
          const textFills = tr === 0 || tr === 2 || tr === 4 || tr === 6
          const textStrokes = tr === 1 || tr === 2 || tr === 5 || tr === 6
          if (textFills || textStrokes) {
            pagePaintCount++
            if (
              (textFills && state.fillAlphaLt1) ||
              (textStrokes && state.strokeAlphaLt1) ||
              state.nonNormalBlend ||
              state.hasGsSMask
            ) {
              pageTransparencyUsed = true
            }
          }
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
                  fillAlphaLt1: state.fillAlphaLt1,
                  strokeAlphaLt1: state.strokeAlphaLt1,
                  nonNormalBlend: state.nonNormalBlend,
                  hasGsSMask: state.hasGsSMask,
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
            } else if (op === 'gs' && operands.length >= 1 && extGsMap) {
              const nameTok = operands[operands.length - 1]
              if (nameTok.type === 'name') {
                const gsDict = lookupDict(extGsMap.get(PDFName.of(nameTok.value)), context)
                if (gsDict) {
                  const fl = inspectExtGStateFlags(gsDict, context)
                  if (fl.caSet) state.fillAlphaLt1 = fl.caLt1
                  if (fl.CASet) state.strokeAlphaLt1 = fl.CALt1
                  if (fl.bmSet) state.nonNormalBlend = fl.bmNonNormal
                  if (fl.smaskSet) state.hasGsSMask = fl.smaskValid
                  if (fl.caLt1 || fl.CALt1 || fl.bmNonNormal || fl.smaskValid) {
                    pageTransparencyDeclared = true
                  }
                  // PDF 32000-1 Table 58: ExtGState /Font is [fontRef size]
                  const gsFontArr = lookupArray(gsDict.get(PDFName.of('Font')), context)
                  if (gsFontArr && gsFontArr.size() >= 1) {
                    const fontVal = gsFontArr.get(0)
                    const fallbackName = `ExtGState:${nameTok.value}`
                    state.font = { refOrDict: fontVal, resName: fallbackName }
                    const entry = registerFont(fontVal, fallbackName, pageNumber, 'selected')
                    if (entry.status === 'NOT_EMBEDDED' && !pageUsedUnembedded.has(entry.baseFont)) {
                      pageSelUnembedded.add(entry.baseFont)
                      pageDeclUnembedded.delete(entry.baseFont)
                    }
                  }
                }
              }
            } else if (op === 'BDC' && operands.length >= 2) {
              const tagTok = operands[operands.length - 2]
              const propTok = operands[operands.length - 1]
              if (tagTok.type === 'name' && tagTok.value === 'OC') {
                if (propTok.type === 'name' && propsMap) {
                  const propDict = lookupDict(propsMap.get(PDFName.of(propTok.value)), context)
                  const pType = propDict ? lookupName(propDict.get(PDFName.of('Type')), context) : null
                  if (pType === 'OCG' || pType === 'OCMD') {
                    pageOcgUsed = true
                  }
                } else {
                  pageOcgUsed = true
                }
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
              pagePaintCount++
              if (state.fillTilingPattern) gaps.add('TILING_PATTERN')
              if (state.fillAlphaLt1 || state.nonNormalBlend || state.hasGsSMask) pageTransparencyUsed = true
            } else if (op === 'S' || op === 's') {
              pagePaintCount++
              if (state.strokeTilingPattern) gaps.add('TILING_PATTERN')
              if (state.strokeAlphaLt1 || state.nonNormalBlend || state.hasGsSMask) pageTransparencyUsed = true
            } else if (op === 'B' || op === 'B*' || op === 'b' || op === 'b*') {
              pagePaintCount++
              if (state.fillTilingPattern || state.strokeTilingPattern) gaps.add('TILING_PATTERN')
              if (state.fillAlphaLt1 || state.strokeAlphaLt1 || state.nonNormalBlend || state.hasGsSMask) {
                pageTransparencyUsed = true
              }
            } else if (op === 'sh' && operands.length >= 1 && shadingMap) {
              const nameTok = operands[operands.length - 1]
              if (nameTok.type === 'name' && shadingMap.get(PDFName.of(nameTok.value)) !== undefined) {
                pagePaintCount++
                if (state.fillAlphaLt1 || state.nonNormalBlend || state.hasGsSMask) {
                  pageTransparencyUsed = true
                }
              }
            } else if (op === 'Do' && operands.length >= 1 && xobjMap) {
              const nameTok = operands[operands.length - 1]
              if (nameTok.type !== 'name') return
              const rawX = xobjMap.get(PDFName.of(nameTok.value))
              if (rawX === undefined) return
              const xObj = rawX instanceof PDFRef ? context.lookup(rawX) : rawX
              if (!(xObj instanceof PDFStream)) return
              const subtype = lookupName(xObj.dict.get(PDFName.of('Subtype')), context)
              if (hasValidOcEntry(xObj.dict, context)) {
                pageOcgUsed = true
              }
              if (subtype === 'Image') {
                pagePaintCount++
                if (hasValidSoftMaskEntry(xObj.dict, context)) {
                  pageTransparencyDeclared = true
                  pageTransparencyUsed = true
                } else if (state.fillAlphaLt1 || state.nonNormalBlend || state.hasGsSMask) {
                  pageTransparencyUsed = true
                }
                recordImagePlacement(nameTok.value, xObj.dict, state.ctm)
              } else if (subtype === 'Form') {
                if (depth >= MAX_FORM_DEPTH || activeForms.has(xObj)) {
                  gaps.add('FORM_DEPTH_EXCEEDED')
                  return
                }
                const formIsTranspGroup = isTransparencyGroup(xObj.dict, context)
                if (formIsTranspGroup) {
                  pageTransparencyDeclared = true
                  pageTransparencyGroupInvoked = true
                }
                const paintBeforeForm = pagePaintCount
                const formMatrix = parseFormMatrix(xObj.dict, context)
                const formCtm = mulMatrix(formMatrix, state.ctm)
                const formRes = lookupDict(xObj.dict.get(PDFName.of('Resources')), context) ?? res
                registerDeclaredFontsInResources(formRes)
                scanResourcesForDeclaredTransparency(formRes)
                activeForms.add(xObj)
                traverseStreams([xObj], formRes, formCtm, depth + 1, activeForms, {
                  font: state.font,
                  fillTilingPattern: state.fillTilingPattern,
                  strokeTilingPattern: state.strokeTilingPattern,
                  textRenderMode: state.textRenderMode,
                  fillAlphaLt1: state.fillAlphaLt1,
                  strokeAlphaLt1: state.strokeAlphaLt1,
                  nonNormalBlend: state.nonNormalBlend,
                  hasGsSMask: state.hasGsSMask,
                })
                activeForms.delete(xObj)
                if (formIsTranspGroup && pagePaintCount > paintBeforeForm) {
                  pageTransparencyUsed = true
                }
              }
            }
          })
        }
      }

      const pageStreams = extractPageStreams(pageNode, context)
      traverseStreams(pageStreams, pageResources, IDENTITY, 0, new Set())

      if (pageHasTransparencyGroup && pagePaintCount > 0) {
        pageTransparencyUsed = true
      }

      if (pageAnnotTotal > 0) {
        docAnnotTotal += pageAnnotTotal
        docLinkedWidgets += pageLinkedWidgets
        docAnnotPages.push(pageNumber)
        for (const [k, v] of Object.entries(pageAnnotBySubtype)) {
          docAnnotBySubtype[k] = (docAnnotBySubtype[k] ?? 0) + v
        }
      }
      if (pageOcgUsed) docOcgUsedPages.push(pageNumber)
      if (pageOcgAnnotUsed) docOcgAnnotPages.push(pageNumber)
      if (pageTransparencyDeclared) docTransparencyDeclaredPages.push(pageNumber)
      if (pageTransparencyGroupInvoked) docTransparencyGroupInvokedPages.push(pageNumber)
      if (pageTransparencyUsed) docTransparencyUsedPages.push(pageNumber)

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
        structure: {
          annotations: {
            total: pageAnnotTotal,
            bySubtype: pageAnnotBySubtype,
            linkedWidgetCount: pageLinkedWidgets,
          },
          ocgUsed: pageOcgUsed,
          ocgAnnotUsed: pageOcgAnnotUsed,
          transparencyDeclared: pageTransparencyDeclared,
          transparencyGroupInvoked: pageTransparencyGroupInvoked,
          transparencyUsed: pageTransparencyUsed,
        },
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
        structure: {
          annotations: { total: 0, bySubtype: {}, linkedWidgetCount: 0 },
          ocgUsed: false,
          ocgAnnotUsed: false,
          transparencyDeclared: false,
          transparencyGroupInvoked: false,
          transparencyUsed: false,
        },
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

  const structurePartial =
    partial ||
    catalogStruct.budgetExceeded ||
    catalogStruct.malformed ||
    failedPages.length > 0 ||
    pageAudits.length < totalPages

  const structure: PdfStructureSummary = {
    encryption: 'none',
    permissions: 'not_applicable',
    acroFormPresent: catalogStruct.acroFormPresent,
    acroFormEmpty: catalogStruct.acroFormEmpty,
    acroFormFieldCount: catalogStruct.acroFormFieldCount,
    xfa: catalogStruct.xfa,
    outlinesPresent: catalogStruct.outlinesPresent,
    outlineCount: catalogStruct.outlineCount,
    ocgDeclaredCount: catalogStruct.ocgDeclaredCount,
    ocgUsedPages: docOcgUsedPages,
    ocgAnnotPages: docOcgAnnotPages,
    annotationTotal: docAnnotTotal,
    annotationBySubtype: docAnnotBySubtype,
    annotationPages: docAnnotPages,
    linkedWidgetCount: docLinkedWidgets,
    transparencyDeclaredPages: docTransparencyDeclaredPages,
    transparencyGroupInvokedPages: docTransparencyGroupInvokedPages,
    transparencyUsedPages: docTransparencyUsedPages,
    partial: structurePartial,
    budgetExceeded: catalogStruct.budgetExceeded,
    malformed: catalogStruct.malformed,
  }

  return {
    totalPages,
    inspectedPages: pageAudits.length,
    uncheckedPages: Math.max(0, totalPages - pageAudits.length),
    failedPages,
    partial: partial || anyCoverageGap || catalogStruct.budgetExceeded || catalogStruct.malformed,
    hasCoverageGaps: anyCoverageGap,
    fonts,
    pages: pageAudits,
    lowPpiPlacements: allLowPpi,
    totalRasterPlacements,
    totalMaskPlacements,
    structure,
  }
}
