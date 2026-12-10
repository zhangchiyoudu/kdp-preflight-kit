import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef } from 'pdf-lib'

export type BoxSource = 'explicit' | 'inherited' | 'default' | 'invalid'

export type RawRect = [number, number, number, number]

export type DisplayRectIn = {
  x: number
  y: number
  w: number
  h: number
}

export type ParsedBox = {
  source: BoxSource
  raw: RawRect | null
  widthIn: number
  heightIn: number
  /** Coordinates in display orientation (inches from MediaBox top-left, after Rotate & UserUnit applied once). */
  displayIn: DisplayRectIn | null
}

export type PageBoxFlag =
  | 'DISJOINT_CROPBOX'
  | 'CROP_OUTSIDE_MEDIA'
  | 'TRIM_OUTSIDE_MEDIA'
  | 'BLEED_OUTSIDE_MEDIA'
  | 'HIDDEN_MEDIABOX_AREA'
  | 'INVALID_BOX'
  | 'READ_ERROR'

export type PageBoxInspection = {
  pageNumber: number
  rotate: 0 | 90 | 180 | 270
  rotateSource: 'explicit' | 'inherited' | 'default'
  userUnit: number
  userUnitSource: 'explicit' | 'default' | 'invalid'
  mediaBox: ParsedBox
  cropBox: ParsedBox
  trimBox: ParsedBox
  bleedBox: ParsedBox
  flags: PageBoxFlag[]
  severity: 'ok' | 'advisory' | 'error'
  summary: string
  readError?: string
}

export type DeepBoxReport = {
  totalPages: number
  inspectedPages: number
  uncheckedPages: number
  failedPages: number[]
  partial: boolean
  pages: PageBoxInspection[]
}

const EPS_UNITS = 0.5 // 0.5 user units tolerance for out-of-bounds / hidden-area comparisons

function lookupInherited(
  node: PDFDict,
  keyName: string,
  context: PDFDocument['context'],
): { raw: unknown; inherited: boolean } | null {
  const key = PDFName.of(keyName)
  const parentKey = PDFName.of('Parent')
  const visited = new Set<PDFDict>()
  let current: PDFDict | undefined = node
  let inherited = false

  while (current && !visited.has(current)) {
    visited.add(current)
    const val = current.get(key)
    if (val !== undefined) {
      return { raw: val, inherited }
    }
    const parentVal: unknown = current.get(parentKey)
    if (!parentVal) break
    const parentDict: PDFDict | undefined = parentVal instanceof PDFRef
      ? context.lookupMaybe(parentVal, PDFDict)
      : (parentVal instanceof PDFDict ? parentVal : undefined)
    current = parentDict
    inherited = true
  }
  return null
}

function parseRect(raw: unknown, context: PDFDocument['context']): { rect: RawRect | null; invalid: boolean } {
  const resolved = raw instanceof PDFRef ? context.lookup(raw) : raw
  if (!(resolved instanceof PDFArray) || resolved.size() !== 4) {
    return { rect: null, invalid: true }
  }
  const nums: number[] = []
  for (let i = 0; i < 4; i++) {
    const item = resolved.get(i)
    const deref = item instanceof PDFRef ? context.lookup(item) : item
    if (!(deref instanceof PDFNumber)) return { rect: null, invalid: true }
    const val = deref.asNumber()
    if (!Number.isFinite(val)) return { rect: null, invalid: true }
    nums.push(val)
  }
  const x0 = Math.min(nums[0], nums[2])
  const y0 = Math.min(nums[1], nums[3])
  const x1 = Math.max(nums[0], nums[2])
  const y1 = Math.max(nums[1], nums[3])
  if (x1 <= x0 || y1 <= y0) {
    return { rect: [nums[0], nums[1], nums[2], nums[3]], invalid: true }
  }
  return { rect: [x0, y0, x1, y1], invalid: false }
}

function parseRotate(
  node: PDFDict,
  context: PDFDocument['context'],
): { rotate: 0 | 90 | 180 | 270; source: 'explicit' | 'inherited' | 'default' } {
  const found = lookupInherited(node, 'Rotate', context)
  if (!found) return { rotate: 0, source: 'default' }
  const deref = found.raw instanceof PDFRef ? context.lookup(found.raw) : found.raw
  if (!(deref instanceof PDFNumber)) return { rotate: 0, source: 'default' }
  const deg = ((Math.round(deref.asNumber()) % 360) + 360) % 360
  const normalized: 0 | 90 | 180 | 270 = deg === 90 ? 90 : deg === 180 ? 180 : deg === 270 ? 270 : 0
  return { rotate: normalized, source: found.inherited ? 'inherited' : 'explicit' }
}

function parseUserUnit(
  node: PDFDict,
  context: PDFDocument['context'],
): { userUnit: number; source: 'explicit' | 'default' | 'invalid' } {
  // Per PDF 32000-1 Table 30, UserUnit is a page-level entry (not inheritable).
  const raw = node.get(PDFName.of('UserUnit'))
  if (raw === undefined) return { userUnit: 1, source: 'default' }
  const deref = raw instanceof PDFRef ? context.lookup(raw) : raw
  if (!(deref instanceof PDFNumber)) return { userUnit: 1, source: 'invalid' }
  const v = deref.asNumber()
  if (!Number.isFinite(v) || v <= 0) return { userUnit: 1, source: 'invalid' }
  return { userUnit: v, source: 'explicit' }
}

function rectToDisplayIn(
  rect: RawRect,
  media: RawRect,
  rotate: 0 | 90 | 180 | 270,
  userUnit: number,
): DisplayRectIn {
  const scale = userUnit / 72
  const mediaW = media[2] - media[0]
  const mediaH = media[3] - media[1]
  // Distances from the 4 edges of MediaBox in unrotated PDF coordinates (+x right, +y up)
  const l = rect[0] - media[0]
  const r = media[2] - rect[2]
  const b = rect[1] - media[1]
  const t = media[3] - rect[3]

  let dl = l
  let dr = r
  let dt = t
  let db = b
  let dispMediaW = mediaW
  let dispMediaH = mediaH

  if (rotate === 90) {
    // 90 deg clockwise: PDF left->top, bottom->left, right->bottom, top->right
    dt = l
    dl = b
    db = r
    dr = t
    dispMediaW = mediaH
    dispMediaH = mediaW
  } else if (rotate === 180) {
    dl = r
    dr = l
    dt = b
    db = t
  } else if (rotate === 270) {
    dt = r
    dl = t
    db = l
    dr = b
    dispMediaW = mediaH
    dispMediaH = mediaW
  }

  return {
    x: Number((dl * scale).toFixed(4)),
    y: Number((dt * scale).toFixed(4)),
    w: Number(((dispMediaW - dl - dr) * scale).toFixed(4)),
    h: Number(((dispMediaH - dt - db) * scale).toFixed(4)),
  }
}

function toParsedBox(
  rect: RawRect | null,
  source: BoxSource,
  media: RawRect | null,
  rotate: 0 | 90 | 180 | 270,
  userUnit: number,
): ParsedBox {
  if (!rect || source === 'invalid') {
    return { source: 'invalid', raw: rect, widthIn: 0, heightIn: 0, displayIn: null }
  }
  const scale = userUnit / 72
  const rawWIn = (rect[2] - rect[0]) * scale
  const rawHIn = (rect[3] - rect[1]) * scale
  const swapped = rotate === 90 || rotate === 270
  const widthIn = Number((swapped ? rawHIn : rawWIn).toFixed(4))
  const heightIn = Number((swapped ? rawWIn : rawHIn).toFixed(4))
  const displayIn = media ? rectToDisplayIn(rect, media, rotate, userUnit) : null
  return { source, raw: rect, widthIn, heightIn, displayIn }
}

function extendsOutside(inner: RawRect, outer: RawRect): boolean {
  return (
    inner[0] < outer[0] - EPS_UNITS ||
    inner[1] < outer[1] - EPS_UNITS ||
    inner[2] > outer[2] + EPS_UNITS ||
    inner[3] > outer[3] + EPS_UNITS
  )
}

function intersectRects(a: RawRect, b: RawRect): RawRect | null {
  const x0 = Math.max(a[0], b[0])
  const y0 = Math.max(a[1], b[1])
  const x1 = Math.min(a[2], b[2])
  const y1 = Math.min(a[3], b[3])
  if (x1 <= x0 || y1 <= y0) return null
  return [x0, y0, x1, y1]
}

export function inspectSinglePageNode(
  pageNumber: number,
  node: PDFDict,
  context: PDFDocument['context'],
): PageBoxInspection {
  const flags: PageBoxFlag[] = []
  const { rotate, source: rotateSource } = parseRotate(node, context)
  const { userUnit, source: userUnitSource } = parseUserUnit(node, context)
  if (userUnitSource === 'invalid') flags.push('INVALID_BOX')

  // 1. MediaBox (required, inheritable)
  const mediaFound = lookupInherited(node, 'MediaBox', context)
  let mediaRect: RawRect | null = null
  let mediaSource: BoxSource = 'invalid'
  if (mediaFound) {
    const parsed = parseRect(mediaFound.raw, context)
    if (!parsed.invalid && parsed.rect) {
      mediaRect = parsed.rect
      mediaSource = mediaFound.inherited ? 'inherited' : 'explicit'
    } else {
      flags.push('INVALID_BOX')
    }
  } else {
    flags.push('INVALID_BOX')
  }

  // 2. CropBox (inheritable, defaults to MediaBox)
  const cropFound = lookupInherited(node, 'CropBox', context)
  let cropRect: RawRect | null = null
  let cropSource: BoxSource = 'default'
  let effectiveCrop: RawRect | null = mediaRect
  if (cropFound) {
    const parsed = parseRect(cropFound.raw, context)
    if (!parsed.invalid && parsed.rect) {
      cropRect = parsed.rect
      cropSource = cropFound.inherited ? 'inherited' : 'explicit'
      if (mediaRect) {
        const inter = intersectRects(mediaRect, cropRect)
        if (!inter) {
          flags.push('DISJOINT_CROPBOX')
          effectiveCrop = mediaRect
        } else {
          if (extendsOutside(cropRect, mediaRect)) {
            flags.push('CROP_OUTSIDE_MEDIA')
          }
          effectiveCrop = inter
          const hiddenW = (mediaRect[2] - mediaRect[0]) - (inter[2] - inter[0])
          const hiddenH = (mediaRect[3] - mediaRect[1]) - (inter[3] - inter[1])
          if (hiddenW > EPS_UNITS || hiddenH > EPS_UNITS) {
            flags.push('HIDDEN_MEDIABOX_AREA')
          }
        }
      }
    } else {
      cropSource = 'invalid'
      flags.push('INVALID_BOX')
    }
  } else if (mediaRect) {
    cropRect = mediaRect
    cropSource = 'default'
    effectiveCrop = mediaRect
  } else {
    cropSource = 'invalid'
  }

  // 3. TrimBox (page-level only, defaults to effective CropBox)
  const trimRaw = node.get(PDFName.of('TrimBox'))
  let trimRect: RawRect | null = effectiveCrop
  let trimSource: BoxSource = effectiveCrop ? 'default' : 'invalid'
  if (trimRaw !== undefined) {
    const parsed = parseRect(trimRaw, context)
    if (!parsed.invalid && parsed.rect) {
      trimRect = parsed.rect
      trimSource = 'explicit'
      if (mediaRect && extendsOutside(trimRect, mediaRect)) {
        flags.push('TRIM_OUTSIDE_MEDIA')
      }
    } else {
      trimRect = null
      trimSource = 'invalid'
      flags.push('INVALID_BOX')
    }
  }

  // 4. BleedBox (page-level only, defaults to effective CropBox)
  const bleedRaw = node.get(PDFName.of('BleedBox'))
  let bleedRect: RawRect | null = effectiveCrop
  let bleedSource: BoxSource = effectiveCrop ? 'default' : 'invalid'
  if (bleedRaw !== undefined) {
    const parsed = parseRect(bleedRaw, context)
    if (!parsed.invalid && parsed.rect) {
      bleedRect = parsed.rect
      bleedSource = 'explicit'
      if (mediaRect && extendsOutside(bleedRect, mediaRect)) {
        flags.push('BLEED_OUTSIDE_MEDIA')
      }
    } else {
      bleedRect = null
      bleedSource = 'invalid'
      flags.push('INVALID_BOX')
    }
  }

  const mediaBox = toParsedBox(mediaRect, mediaSource, mediaRect, rotate, userUnit)
  const cropBox = toParsedBox(cropRect, cropSource, mediaRect, rotate, userUnit)
  const trimBox = toParsedBox(trimRect, trimSource, mediaRect, rotate, userUnit)
  const bleedBox = toParsedBox(bleedRect, bleedSource, mediaRect, rotate, userUnit)

  const hasError = flags.some(f =>
    f === 'DISJOINT_CROPBOX' ||
    f === 'CROP_OUTSIDE_MEDIA' ||
    f === 'TRIM_OUTSIDE_MEDIA' ||
    f === 'BLEED_OUTSIDE_MEDIA' ||
    f === 'INVALID_BOX' ||
    f === 'READ_ERROR',
  )
  const hasAdvisory = flags.includes('HIDDEN_MEDIABOX_AREA')
  const severity: 'ok' | 'advisory' | 'error' = hasError ? 'error' : hasAdvisory ? 'advisory' : 'ok'

  const summaryParts: string[] = []
  if (flags.includes('DISJOINT_CROPBOX')) {
    summaryParts.push('CropBox does not intersect MediaBox (viewers fall back to MediaBox; inspect raw coordinates)')
  }
  if (flags.includes('CROP_OUTSIDE_MEDIA')) {
    summaryParts.push('CropBox extends outside MediaBox')
  }
  if (flags.includes('TRIM_OUTSIDE_MEDIA')) {
    summaryParts.push('TrimBox extends outside MediaBox')
  }
  if (flags.includes('BLEED_OUTSIDE_MEDIA')) {
    summaryParts.push('BleedBox extends outside MediaBox')
  }
  if (flags.includes('INVALID_BOX')) {
    summaryParts.push('Malformed PDF page-box dictionary entry')
  }
  if (flags.includes('HIDDEN_MEDIABOX_AREA')) {
    summaryParts.push(
      `MediaBox (${mediaBox.widthIn}×${mediaBox.heightIn}") is larger than visible CropBox (${cropBox.widthIn}×${cropBox.heightIn}") — check whether bleed artwork already exists in the hidden outer area (turn off printer/crop marks for KDP)`,
    )
  }
  if (summaryParts.length === 0) {
    summaryParts.push(
      bleedSource === 'explicit' || trimSource === 'explicit'
        ? 'Valid print page boxes (MediaBox/CropBox aligned)'
        : 'MediaBox & CropBox aligned (TrimBox/BleedBox default to CropBox)',
    )
  }

  return {
    pageNumber,
    rotate,
    rotateSource,
    userUnit,
    userUnitSource,
    mediaBox,
    cropBox,
    trimBox,
    bleedBox,
    flags,
    severity,
    summary: summaryParts.join('; '),
  }
}

export async function inspectPdfBoxesFromBytes(
  bytes: Uint8Array,
  options: {
    maxPages?: number
    isCancelled?: () => boolean
    onProgress?: (done: number, total: number) => void
  } = {},
): Promise<DeepBoxReport> {
  const maxPages = options.maxPages ?? 828
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: false,
    updateMetadata: false,
  })
  const pdfPages = doc.getPages()
  const totalPages = pdfPages.length
  const targetCount = Math.min(totalPages, maxPages)
  const pages: PageBoxInspection[] = []
  const failedPages: number[] = []
  let partial = false

  options.onProgress?.(0, targetCount)

  const batchSize = 25
  for (let i = 0; i < targetCount; i++) {
    if (options.isCancelled?.()) {
      partial = true
      break
    }
    const pageNumber = i + 1
    try {
      const inspected = inspectSinglePageNode(pageNumber, pdfPages[i].node, doc.context)
      pages.push(inspected)
    } catch {
      failedPages.push(pageNumber)
      pages.push({
        pageNumber,
        rotate: 0,
        rotateSource: 'default',
        userUnit: 1,
        userUnitSource: 'default',
        mediaBox: { source: 'invalid', raw: null, widthIn: 0, heightIn: 0, displayIn: null },
        cropBox: { source: 'invalid', raw: null, widthIn: 0, heightIn: 0, displayIn: null },
        trimBox: { source: 'invalid', raw: null, widthIn: 0, heightIn: 0, displayIn: null },
        bleedBox: { source: 'invalid', raw: null, widthIn: 0, heightIn: 0, displayIn: null },
        flags: ['READ_ERROR'],
        severity: 'error',
        summary: 'Failed to read PDF page dictionary',
        readError: 'Failed to read PDF page dictionary',
      })
    }
    if (pageNumber % batchSize === 0 || pageNumber === targetCount) {
      options.onProgress?.(pageNumber, targetCount)
      if (pageNumber < targetCount) {
        await new Promise<void>(resolve => setTimeout(resolve, 0))
      }
    }
  }

  return {
    totalPages,
    inspectedPages: pages.length,
    uncheckedPages: Math.max(0, totalPages - pages.length),
    failedPages,
    partial,
    pages,
  }
}
