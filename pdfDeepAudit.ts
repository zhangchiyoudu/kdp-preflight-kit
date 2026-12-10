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
  usedPages: number[]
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
  | 'STREAM_BUDGET_EXCEEDED'
  | 'FORM_DEPTH_EXCEEDED'
  | 'UNSUPPORTED_STREAM_FILTER'

export type PageDeepAudit = {
  pageNumber: number
  userUnit: number
  unembeddedFontsUsed: string[]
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
): Omit<FontAuditEntry, 'usedPages' | 'declaredOnlyPages'> {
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
  // Standard 14 or simple/Type0 font without FontFile/FontFile2/FontFile3 stream -> not embedded
  if (subtype === 'Type1' || subtype === 'TrueType' || subtype === 'MMType1' || subtype === 'Type0') {
    return { id, baseFont, subtype, status: 'NOT_EMBEDDED', streamKey: null }
  }
  return { id, baseFont, subtype, status: 'UNKNOWN', streamKey: null }
}

type StreamToken =
  | { type: 'num'; value: number }
  | { type: 'name'; value: string }
  | { type: 'op'; value: string }
  | { type: 'other' }

function isWs(c: number): boolean {
  return c === 0x00 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20
}

function isDelim(c: number): boolean {
  return c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25
}

/**
 * Lightweight, allocation-conscious PDF content-stream scanner that extracts
 * only the operators needed for graphics state (q/Q/cm), font usage (Tf),
 * XObject invocation (Do), and coverage-gap detection (BI / Pattern).
 */
function scanContentStream(
  bytes: Uint8Array,
  budget: { opsRemaining: number; gaps: Set<CoverageGap> },
  onOp: (op: string, operands: StreamToken[]) => void,
) {
  const len = bytes.length
  let i = 0
  let operands: StreamToken[] = []

  const readToken = (): StreamToken | null => {
    while (i < len) {
      const c = bytes[i]
      if (isWs(c)) { i++; continue }
      if (c === 0x25) { // '%' comment
        while (i < len && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++
        continue
      }
      break
    }
    if (i >= len) return null
    const c = bytes[i]

    // Literal string (...)
    if (c === 0x28) {
      let depth = 1
      i++
      while (i < len && depth > 0) {
        const ch = bytes[i++]
        if (ch === 0x5c) { i++; continue } // escape
        if (ch === 0x28) depth++
        else if (ch === 0x29) depth--
      }
      return { type: 'other' }
    }

    // Dict <<...>> or hex string <...>
    if (c === 0x3c) {
      if (i + 1 < len && bytes[i + 1] === 0x3c) {
        let depth = 1
        i += 2
        while (i < len && depth > 0) {
          if (bytes[i] === 0x3c && i + 1 < len && bytes[i + 1] === 0x3c) { depth++; i += 2 }
          else if (bytes[i] === 0x3e && i + 1 < len && bytes[i + 1] === 0x3e) { depth--; i += 2 }
          else if (bytes[i] === 0x28) {
            let sd = 1; i++
            while (i < len && sd > 0) {
              const ch = bytes[i++]
              if (ch === 0x5c) { i++; continue }
              if (ch === 0x28) sd++
              else if (ch === 0x29) sd--
            }
          } else i++
        }
        return { type: 'other' }
      }
      i++
      while (i < len && bytes[i] !== 0x3e) i++
      if (i < len) i++
      return { type: 'other' }
    }

    // Array [...]
    if (c === 0x5b) {
      let depth = 1
      i++
      while (i < len && depth > 0) {
        const ch = bytes[i]
        if (ch === 0x5b) { depth++; i++ }
        else if (ch === 0x5d) { depth--; i++ }
        else if (ch === 0x28) {
          let sd = 1; i++
          while (i < len && sd > 0) {
            const sc = bytes[i++]
            if (sc === 0x5c) { i++; continue }
            if (sc === 0x28) sd++
            else if (sc === 0x29) sd--
          }
        } else i++
      }
      return { type: 'other' }
    }

    // Name /Foo
    if (c === 0x2f) {
      i++
      const start = i
      while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) i++
      let name = ''
      for (let k = start; k < i; k++) name += String.fromCharCode(bytes[k])
      // Decode PDF #XX escapes in names if present
      if (name.includes('#')) {
        name = name.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      }
      return { type: 'name', value: name }
    }

    // Number or keyword/operator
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
      budget.gaps.add('STREAM_BUDGET_EXCEEDED')
      return
    }
    const tok = readToken()
    if (!tok) break
    if (tok.type === 'op') {
      budget.opsRemaining--
      if (tok.value === 'BI') {
        budget.gaps.add('INLINE_IMAGE')
        // Advance past inline image data until EI preceded by whitespace and followed by whitespace/EOF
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
      budget.gaps.add('STREAM_BUDGET_EXCEEDED')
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
    used: boolean,
  ): FontAuditEntry => {
    const meta = inspectFontDict(fontRefOrDict, fallbackName, context)
    let entry = fontRegistry.get(meta.id)
    if (!entry) {
      entry = { ...meta, usedPages: [], declaredOnlyPages: [] }
      fontRegistry.set(meta.id, entry)
    }
    if (used) {
      if (!entry.usedPages.includes(pageNumber)) entry.usedPages.push(pageNumber)
      const idx = entry.declaredOnlyPages.indexOf(pageNumber)
      if (idx >= 0) entry.declaredOnlyPages.splice(idx, 1)
    } else {
      if (!entry.usedPages.includes(pageNumber) && !entry.declaredOnlyPages.includes(pageNumber)) {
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
      const pageDeclUnembedded = new Set<string>()
      const budget = {
        bytesRemaining: MAX_DECODED_BYTES_PER_PAGE,
        opsRemaining: MAX_OPS_PER_PAGE,
        gaps,
      }

      // Check page annotations for /AP appearance streams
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
            const entry = registerFont(v, k.decodeText(), pageNumber, false)
            if (entry.status === 'NOT_EMBEDDED' && !pageUsedUnembedded.has(entry.baseFont)) {
              pageDeclUnembedded.add(entry.baseFont)
            }
          }
        }
        const patternDict = lookupDict(res.get(PDFName.of('Pattern')), context)
        if (patternDict) {
          for (const [, pv] of patternDict.entries()) {
            const pObj = pv instanceof PDFRef ? context.lookup(pv) : pv
            const pDict = pObj instanceof PDFStream ? pObj.dict : (pObj instanceof PDFDict ? pObj : undefined)
            if (pDict && lookupNumber(pDict.get(PDFName.of('PatternType')), context) === 1) {
              gaps.add('TILING_PATTERN')
              break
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
        let ppiX: number | null = null
        let ppiY: number | null = null
        let minPpi: number | null = null
        let printedWidthIn: number | null = null
        let printedHeightIn: number | null = null
        let sheared = false

        if (!singular) {
          printedWidthIn = Number(((wPts * userUnit) / 72).toFixed(4))
          printedHeightIn = Number(((hPts * userUnit) / 72).toFixed(4))
          ppiX = Number(((72 * wPx) / (userUnit * wPts)).toFixed(1))
          ppiY = Number(((72 * hPx) / (userUnit * hPts)).toFixed(1))
          minPpi = Number(Math.min(ppiX, ppiY).toFixed(1))
          const cosTheta = Math.abs(a * c + b * d) / (wPts * hPts)
          sheared = cosTheta > 0.05
        }

        const below300 = kind === 'RASTER' && minPpi !== null && minPpi < 300
        const entry: ImagePlacementEntry = {
          pageNumber,
          resourceName: resName,
          kind,
          pixelWidth: Math.round(wPx),
          pixelHeight: Math.round(hPx),
          printedWidthIn,
          printedHeightIn,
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

        // Record SMask separately without mixing into normal color-image low-PPI alerts
        if (!kindOverride && smaskRef !== undefined) {
          const smObj = smaskRef instanceof PDFRef ? context.lookup(smaskRef) : smaskRef
          if (smObj instanceof PDFStream) {
            recordImagePlacement(`${resName}/SMask`, smObj.dict, ctm, 'SOFT_MASK')
          }
        }
      }

      const traverseStreams = (
        streams: PDFStream[],
        res: PDFDict | undefined,
        initialCtm: Mat6,
        depth: number,
        activeForms: Set<PDFStream>,
      ) => {
        const stack: Mat6[] = []
        let ctm: Mat6 = initialCtm
        const fontMap = res ? lookupDict(res.get(PDFName.of('Font')), context) : undefined
        const xobjMap = res ? lookupDict(res.get(PDFName.of('XObject')), context) : undefined

        for (const stream of streams) {
          const decoded = decodeStreamBytes(stream, budget)
          if (!decoded) continue
          scanContentStream(decoded, budget, (op, operands) => {
            if (op === 'q') {
              if (stack.length < MAX_Q_DEPTH) stack.push(ctm)
            } else if (op === 'Q') {
              const prev = stack.pop()
              if (prev) ctm = prev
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
                ctm = mulMatrix(m, ctm)
              }
            } else if (op === 'Tf' && operands.length >= 2 && fontMap) {
              const nameTok = operands[operands.length - 2]
              if (nameTok.type === 'name') {
                const fontVal = fontMap.get(PDFName.of(nameTok.value))
                if (fontVal !== undefined) {
                  const entry = registerFont(fontVal, nameTok.value, pageNumber, true)
                  if (entry.status === 'NOT_EMBEDDED') {
                    pageUsedUnembedded.add(entry.baseFont)
                    pageDeclUnembedded.delete(entry.baseFont)
                  } else if (entry.status === 'TYPE3') {
                    gaps.add('TYPE3_FONT')
                  }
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
              if (subtype === 'Image') {
                recordImagePlacement(nameTok.value, xObj.dict, ctm)
              } else if (subtype === 'Form') {
                if (depth >= MAX_FORM_DEPTH || activeForms.has(xObj)) {
                  gaps.add('FORM_DEPTH_EXCEEDED')
                  return
                }
                const formMatrix = parseFormMatrix(xObj.dict, context)
                const formCtm = mulMatrix(formMatrix, ctm)
                const formRes = lookupDict(xObj.dict.get(PDFName.of('Resources')), context) ?? res
                registerDeclaredFontsInResources(formRes)
                activeForms.add(xObj)
                traverseStreams([xObj], formRes, formCtm, depth + 1, activeForms)
                activeForms.delete(xObj)
              }
            }
          })
        }
      }

      const pageStreams = extractPageStreams(pageNode, context)
      traverseStreams(pageStreams, pageResources, IDENTITY, 0, new Set())

      const rasterPpis = placements
        .filter(p => p.kind === 'RASTER' && p.minPpi !== null)
        .map(p => p.minPpi as number)
      const minRasterPpi = rasterPpis.length > 0 ? Math.min(...rasterPpis) : null
      const lowPpiCount = placements.filter(p => p.below300).length
      const gapList = Array.from(gaps).sort()
      if (gapList.length > 0) anyCoverageGap = true

      pageAudits.push({
        pageNumber,
        userUnit,
        unembeddedFontsUsed: Array.from(pageUsedUnembedded),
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
    const rank = (s: FontEmbedStatus) => (s === 'NOT_EMBEDDED' ? 0 : s === 'UNKNOWN' ? 1 : s === 'TYPE3' ? 2 : s === 'EMBEDDED_SUBSET' ? 3 : 4)
    return rank(a.status) - rank(b.status) || a.baseFont.localeCompare(b.baseFont)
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
