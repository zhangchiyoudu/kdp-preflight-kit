/**
 * ebookCoverCalc.ts
 * 100% browser-only Amazon KDP Kindle eBook Cover spec auditor & binary header inspector.
 * Grounded verbatim in Amazon KDP Help G200645690 ("What criteria does my eBook's cover image need to meet?").
 */

export type CoverFormat = 'jpeg' | 'tiff' | 'png' | 'webp' | 'gif' | 'pdf' | 'other'
export type CoverColorProfile = 'rgb' | 'cmyk' | 'grayscale' | 'unknown'
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info'

export interface CoverCheckItem {
  id: string
  label: string
  status: CheckStatus
  summary: string
  detail: string
}

export interface EbookCoverInput {
  widthPx: number
  heightPx: number
  format: CoverFormat
  /** File size in bytes when read from a local file, or null if using manual MB entry */
  fileSizeBytes: number | null
  /** Manual MB string (decimal, e.g. "2.4" or "49.999999") used when fileSizeBytes is null */
  manualSizeMb: string
  colorProfile: CoverColorProfile
  /** Optional 0..1 fraction of full-res outer 4px perimeter pixels with luminance > 235 */
  lightBorderFraction?: number | null
  /** Optional mismatch warning when file extension disagrees with magic bytes */
  extensionMismatch?: string | null
}

export interface EbookCoverResult {
  valid: boolean
  error?: string
  overall: 'pass' | 'warn' | 'fail'
  widthPx: number
  heightPx: number
  ratioDisplay: string
  isExactIdealRatio: boolean
  meetsMinRatio: boolean
  recommendedHeightForWidth: number
  recommendedWidthForHeight: number
  checks: CoverCheckItem[]
  summaryText: string
}

export interface ParsedBinaryCover {
  detectedFormat: CoverFormat
  widthPx: number | null
  heightPx: number | null
  colorProfile: CoverColorProfile
  fileSizeBytes: number
  extensionMismatch: string | null
  canBrowserPreview: boolean
}

export const KDP_EBOOK_COVER_SPECS = {
  idealWidthPx: 1600,
  idealHeightPx: 2560,
  hdMinHeightPx: 2500,
  minWidthPx: 625,
  minHeightPx: 1000,
  maxDimensionPx: 10000,
  maxBytesDecimal: 50_000_000,
  maxBytesBinary: 50 * 1024 * 1024, // 52,428,800
  idealRatioNum: 16n,
  idealRatioDen: 10n,
} as const

/** Exact ceiling of (8 * width) / 5 using BigInt so recommended height ALWAYS satisfies height/width >= 1.6 */
export function recommendedMinHeightFor16Ratio(widthPx: number): number {
  const w = BigInt(widthPx)
  return Number((w * 8n + 4n) / 5n)
}

/** Exact floor of (5 * height) / 8 using BigInt so recommended width satisfies height/width >= 1.6 */
export function recommendedMaxWidthFor16Ratio(heightPx: number): number {
  const h = BigInt(heightPx)
  return Number((h * 5n) / 8n)
}

/**
 * Parse a strict positive decimal string into exact integer and fractional parts
 * (no floating-point loss, no premature rounding; rejects scientific notation & negatives).
 */
export function parsePositiveDecimalExact(raw: string): { intPart: bigint; fracDigits: string; canonical: string } | null {
  const s = raw.trim()
  if (!s || !/^\d+(?:\.\d+)?$/.test(s)) return null
  const [intStr, fracStr = ''] = s.split('.')
  if (fracStr.length > 18) return null
  const intPart = BigInt(intStr)
  const hasNonZeroFrac = /[1-9]/.test(fracStr)
  if (intPart === 0n && !hasNonZeroFrac) return null
  return { intPart, fracDigits: fracStr, canonical: s }
}

/**
 * Format exact decimal MB string from bytes without EVER rounding <50,000,000 up to "50.00".
 * Uses 2 decimals normally, expanding to up to 6 decimals near the 50 MB boundary.
 */
export function bytesToExactMbInput(bytes: number): string {
  const b = BigInt(bytes)
  const intPart = b / 1_000_000n
  const frac6 = (b % 1_000_000n).toString().padStart(6, '0')
  const trimmed = frac6.replace(/0+$/, '')
  if (!trimmed) return `${intPart}.00`
  if (bytes >= 49_995_000 && bytes < 50_000_000) {
    return `${intPart}.${trimmed}`
  }
  const rounded2 = (b + 5_000n) / 10_000n
  const rInt = rounded2 / 100n
  const rFrac = (rounded2 % 100n).toString().padStart(2, '0')
  return `${rInt}.${rFrac}`
}

/**
 * Format BigInt ratio height/width.
 * Normally uses 3 decimal places, but when height/width < 1.6:1 and 3-decimal rounding
 * would falsely print "1.600:1" (e.g. 1602x2563 = 1.599875...), expands precision (4..6 decimals)
 * so the displayed ratio is strictly < 1.6.
 */
export function formatRatio(heightPx: number, widthPx: number): string {
  const h = BigInt(heightPx)
  const w = BigInt(widthPx)
  const below16 = h * 10n < w * 16n

  const formatRounded = (decimals: number): string => {
    const pow = 10n ** BigInt(decimals)
    const scaled = (h * pow * 10n) / w
    const rounded = (scaled + 5n) / 10n
    const intPart = rounded / pow
    const fracPart = (rounded % pow).toString().padStart(decimals, '0')
    return `${intPart}.${fracPart}`
  }

  const formatTruncated = (decimals: number): string => {
    const pow = 10n ** BigInt(decimals)
    const trunc = (h * pow) / w
    const intPart = trunc / pow
    const fracPart = (trunc % pow).toString().padStart(decimals, '0')
    return `${intPart}.${fracPart}`
  }

  const base3 = formatRounded(3)
  if (!below16 || base3 !== '1.600') {
    return `${base3}:1`
  }
  // Critical below-1.6 boundary: expand decimals until visibly < 1.6
  for (const d of [4, 5, 6]) {
    const s = formatRounded(d)
    if (s !== `1.6${'0'.repeat(d - 1)}`) return `${s}:1`
  }
  return `${formatTruncated(6)}:1`
}

export function formatBytesExact(bytes: number): string {
  const mbStr = bytesToExactMbInput(bytes)
  const mibBin = bytes / (1024 * 1024)
  const mibStr = bytes >= 52_423_557 && bytes < 52_428_800 ? mibBin.toFixed(6) : mibBin.toFixed(2)
  return `${mbStr} MB (${mibStr} MiB)`
}

export function evaluateEbookCover(input: EbookCoverInput): EbookCoverResult {
  const w = Math.trunc(input.widthPx)
  const h = Math.trunc(input.heightPx)

  if (!Number.isFinite(input.widthPx) || !Number.isFinite(input.heightPx) || w <= 0 || h <= 0 || w !== input.widthPx || h !== input.heightPx) {
    return {
      valid: false,
      error: 'Enter positive whole-number pixel dimensions (width and height).',
      overall: 'fail',
      widthPx: 0,
      heightPx: 0,
      ratioDisplay: '—',
      isExactIdealRatio: false,
      meetsMinRatio: false,
      recommendedHeightForWidth: KDP_EBOOK_COVER_SPECS.idealHeightPx,
      recommendedWidthForHeight: KDP_EBOOK_COVER_SPECS.idealWidthPx,
      checks: [],
      summaryText: '',
    }
  }

  const recHeight = recommendedMinHeightFor16Ratio(w)
  const recWidth = recommendedMaxWidthFor16Ratio(h)

  let parsedManualMb: { intPart: bigint; fracDigits: string; canonical: string } | null = null
  if (input.fileSizeBytes === null) {
    parsedManualMb = parsePositiveDecimalExact(input.manualSizeMb)
    if (parsedManualMb === null) {
      return {
        valid: false,
        error: 'Enter a positive file size in MB (e.g., 2.4). Scientific notation or negative values are not allowed.',
        overall: 'fail',
        widthPx: w,
        heightPx: h,
        ratioDisplay: formatRatio(h, w),
        isExactIdealRatio: false,
        meetsMinRatio: false,
        recommendedHeightForWidth: recHeight,
        recommendedWidthForHeight: recWidth,
        checks: [],
        summaryText: '',
      }
    }
  }

  const checks: CoverCheckItem[] = []

  // 1. Format check (G200645690: TIFF or JPEG only)
  const formatNameMap: Record<CoverFormat, string> = {
    jpeg: 'JPEG (.jpg / .jpeg)',
    tiff: 'TIFF (.tif / .tiff)',
    png: 'PNG (.png)',
    webp: 'WebP (.webp)',
    gif: 'GIF (.gif)',
    pdf: 'PDF (.pdf)',
    other: 'Unsupported file format',
  }
  if (input.format === 'jpeg' || input.format === 'tiff') {
    checks.push({
      id: 'format',
      label: 'File Format',
      status: input.extensionMismatch ? 'warn' : 'pass',
      summary: formatNameMap[input.format] + (input.extensionMismatch ? ' (extension mismatch)' : ''),
      detail: input.extensionMismatch
        ? `${input.extensionMismatch} KDP accepts JPEG (.jpg/.jpeg) and TIFF (.tif/.tiff) per G200645690 — rename the file extension to match its actual format before uploading.`
        : 'Accepted by KDP Help (G200645690): JPEG (.jpg/.jpeg) or TIFF (.tif/.tiff) with minimal compression.',
    })
  } else {
    checks.push({
      id: 'format',
      label: 'File Format',
      status: 'fail',
      summary: `${formatNameMap[input.format]} — not accepted for KDP eBook covers`,
      detail: 'Per KDP Help (G200645690), Kindle eBook covers must be JPEG (.jpg/.jpeg) or TIFF (.tif/.tiff). Export as high-quality RGB JPEG (minimal compression) instead of PNG/WebP/PDF.',
    })
  }

  // 2. Pixel dimensions check (min 1000x625, max 10000x10000, HD ideal 2560x1600 / >=2500 height)
  const belowMin = h < KDP_EBOOK_COVER_SPECS.minHeightPx || w < KDP_EBOOK_COVER_SPECS.minWidthPx
  const aboveMax = h > KDP_EBOOK_COVER_SPECS.maxDimensionPx || w > KDP_EBOOK_COVER_SPECS.maxDimensionPx
  const belowHdHeight = !belowMin && !aboveMax && h < KDP_EBOOK_COVER_SPECS.hdMinHeightPx
  if (belowMin) {
    checks.push({
      id: 'dimensions',
      label: 'Pixel Dimensions',
      status: 'fail',
      summary: `${w.toLocaleString()} × ${h.toLocaleString()} px (below 625 × 1,000 px minimum)`,
      detail: 'KDP requires at least 1,000 px in height and 625 px in width (G200645690). Ideal size is 1,600 × 2,560 px (width × height).',
    })
  } else if (aboveMax) {
    checks.push({
      id: 'dimensions',
      label: 'Pixel Dimensions',
      status: 'fail',
      summary: `${w.toLocaleString()} × ${h.toLocaleString()} px (exceeds 10,000 px maximum)`,
      detail: 'Per G200645690, a Kindle eBook cover must not exceed 10,000 px in height or 10,000 px in width. Resize down to 1,600 × 2,560 px (or another 1.6:1 size within limits).',
    })
  } else if (belowHdHeight) {
    checks.push({
      id: 'dimensions',
      label: 'Pixel Dimensions',
      status: 'warn',
      summary: `${w.toLocaleString()} × ${h.toLocaleString()} px (passes minimum, below 2,500 px HD target)`,
      detail: 'Meets the 625 × 1,000 px minimum and 10,000 px cap, but G200645690 recommends at least 2,500 px in height (ideal: 1,600 × 2,560 px) for sharp display on HD devices.',
    })
  } else {
    const exactIdeal = w === KDP_EBOOK_COVER_SPECS.idealWidthPx && h === KDP_EBOOK_COVER_SPECS.idealHeightPx
    checks.push({
      id: 'dimensions',
      label: 'Pixel Dimensions',
      status: 'pass',
      summary: `${w.toLocaleString()} × ${h.toLocaleString()} px (${exactIdeal ? 'Exact KDP Ideal' : 'HD Ready ≥2,500 px tall'})`,
      detail: exactIdeal
        ? 'Matches KDP’s exact ideal eBook cover dimensions (2,560 px height × 1,600 px width) per G200645690.'
        : 'Meets KDP’s minimum (625 × 1,000 px), maximum (≤10,000 px), and HD quality target (≥2,500 px height).',
    })
  }

  // 3. Aspect ratio check (exact BigInt: height/width >= 1.6:1, i.e. 10*h >= 16*w)
  const hBig = BigInt(h)
  const wBig = BigInt(w)
  const isExactIdealRatio = hBig * 10n === wBig * 16n
  const meetsMinRatio = hBig * 10n >= wBig * 16n
  const ratioDisplay = formatRatio(h, w)
  const isVeryTall = hBig * 10n > wBig * 20n // > 2.0:1

  if (!meetsMinRatio) {
    checks.push({
      id: 'ratio',
      label: 'Height : Width Aspect Ratio',
      status: 'warn',
      summary: `${ratioDisplay} (wider than KDP’s ideal 1.6:1)`,
      detail: `G200645690 recommends an ideal height/width ratio of at least 1.6:1 (1,600 px tall per 1,000 px wide). At ${w.toLocaleString()} px wide, the minimum height to reach ≥1.6:1 is ${recHeight.toLocaleString()} px (ceil(8 × width / 5)), or resize to 1,600 × 2,560 px.`,
    })
  } else if (isVeryTall) {
    checks.push({
      id: 'ratio',
      label: 'Height : Width Aspect Ratio',
      status: 'warn',
      summary: `${ratioDisplay} (unusually tall > 2.0:1)`,
      detail: 'Although ≥1.6:1, ratios above 2.0:1 appear unusually narrow in Amazon search thumbnails. Standard KDP ideal is 1.600:1 (1,600 × 2,560 px).',
    })
  } else {
    checks.push({
      id: 'ratio',
      label: 'Height : Width Aspect Ratio',
      status: 'pass',
      summary: `${ratioDisplay} (${isExactIdealRatio ? 'Exact 1.6:1 ideal' : 'Meets ≥1.6:1 ideal'})`,
      detail: 'Meets KDP’s ideal height-to-width ratio of at least 1.6:1 (G200645690).',
    })
  }

  // 4. File Size check (< 50 MB)
  if (input.fileSizeBytes !== null) {
    const b = input.fileSizeBytes
    if (b >= KDP_EBOOK_COVER_SPECS.maxBytesBinary) {
      checks.push({
        id: 'filesize',
        label: 'File Size (< 50 MB)',
        status: 'fail',
        summary: `${formatBytesExact(b)} — exceeds KDP 50 MB limit`,
        detail: 'Per G200645690, eBook cover files must be less than 50 MB. Export as a high-quality RGB JPEG (or LZW-compressed RGB TIFF) under 50 MB.',
      })
    } else if (b >= KDP_EBOOK_COVER_SPECS.maxBytesDecimal) {
      checks.push({
        id: 'filesize',
        label: 'File Size (< 50 MB)',
        status: 'warn',
        summary: `${formatBytesExact(b)} — borderline (between 50M decimal bytes and 50 MiB)`,
        detail: 'G200645690 states "less than 50MB" without specifying decimal MB (50,000,000 bytes) vs binary MiB (52,428,800 bytes). Trim slightly below 50,000,000 bytes to stay safely under either definition.',
      })
    } else {
      checks.push({
        id: 'filesize',
        label: 'File Size (< 50 MB)',
        status: 'pass',
        summary: `${formatBytesExact(b)} — under 50 MB limit`,
        detail: 'Passes KDP’s strict < 50 MB limit (G200645690). Use minimal JPEG compression because Amazon applies additional display compression.',
      })
    }
  } else if (parsedManualMb !== null) {
    // Exact strict comparison: < 50 MB means intPart < 50n
    if (parsedManualMb.intPart >= 50n) {
      checks.push({
        id: 'filesize',
        label: 'File Size (< 50 MB)',
        status: 'fail',
        summary: `${parsedManualMb.canonical} MB — must be strictly less than 50 MB`,
        detail: 'Per G200645690, your cover image must be less than 50 MB. Reduce file size below 50 MB using high-quality RGB JPEG export.',
      })
    } else {
      checks.push({
        id: 'filesize',
        label: 'File Size (< 50 MB)',
        status: 'pass',
        summary: `${parsedManualMb.canonical} MB — under 50 MB limit`,
        detail: 'Passes KDP’s < 50 MB limit (G200645690). Avoid heavy JPEG compression so details stay crisp on Kindle devices.',
      })
    }
  }

  // 5. Color Profile check (RGB without color separation)
  if (input.colorProfile === 'rgb') {
    checks.push({
      id: 'color',
      label: 'Color Profile (RGB)',
      status: 'pass',
      summary: 'RGB (no color separation)',
      detail: 'Matches G200645690: Kindle eBook covers must use the RGB color profile without pre-press color separation.',
    })
  } else if (input.colorProfile === 'cmyk') {
    checks.push({
      id: 'color',
      label: 'Color Profile (RGB)',
      status: 'fail',
      summary: 'CMYK / 4-channel separated color detected',
      detail: 'Per G200645690, eBook covers require RGB without color separation. Convert from CMYK to sRGB in Photoshop, Affinity, or Canva before uploading to KDP.',
    })
  } else if (input.colorProfile === 'grayscale') {
    checks.push({
      id: 'color',
      label: 'Color Profile (RGB)',
      status: 'warn',
      summary: '1-channel Grayscale detected (RGB specified)',
      detail: 'G200645690 specifies the RGB color profile. Even for monochrome art, saving as an sRGB JPEG avoids color-profile surprises in KDP’s ingestion pipeline.',
    })
  } else {
    checks.push({
      id: 'color',
      label: 'Color Profile (RGB)',
      status: 'info',
      summary: 'Color space not confirmed in header — verify RGB in your editor',
      detail: 'G200645690 requires RGB without pre-press color separation. Confirm your export profile is sRGB before uploading.',
    })
  }

  // 6. Optional full-resolution 4 px light-border heuristic tip (G200645690 Borders section)
  if (typeof input.lightBorderFraction === 'number' && input.lightBorderFraction >= 0.8) {
    checks.push({
      id: 'border',
      label: 'Light Cover Edge Visibility',
      status: 'info',
      summary: `${Math.round(input.lightBorderFraction * 100)}% of full-res outer 4 px edge is white / very light (tool threshold ≥80%)`,
      detail: 'Per G200645690 (Borders): cover art with white or very light backgrounds can seem to disappear against Amazon’s white page. Consider adding a narrow 3–4 px medium gray border.',
    })
  }

  const hasFail = checks.some(c => c.status === 'fail')
  const hasWarn = checks.some(c => c.status === 'warn')
  const overall: 'pass' | 'warn' | 'fail' = hasFail ? 'fail' : hasWarn ? 'warn' : 'pass'

  const statusTag = overall === 'pass' ? 'PASS (KDP Ready)' : overall === 'warn' ? 'PASS WITH WARNINGS' : 'NEEDS FIX BEFORE UPLOAD'
  const ratioNote = meetsMinRatio
    ? `Ideal >= 1.6:1; 1,600 x 2,560 px`
    : `Below 1.6:1; min height at ${w} px wide is ${recHeight} px`
  const lines = [
    `KDP Kindle eBook Cover Audit (The Proof Desk · G200645690): ${statusTag}`,
    `Dimensions: ${w} x ${h} px | Ratio: ${ratioDisplay} (${ratioNote})`,
    ...checks.map(c => `- [${c.status.toUpperCase()}] ${c.label}: ${c.summary}`),
    'Note: Independent browser-only preflight check (not affiliated with Amazon/KDP); verify final display in KDP Previewer.',
  ]

  return {
    valid: true,
    overall,
    widthPx: w,
    heightPx: h,
    ratioDisplay,
    isExactIdealRatio,
    meetsMinRatio,
    recommendedHeightForWidth: recHeight,
    recommendedWidthForHeight: recWidth,
    checks,
    summaryText: lines.join('\n'),
  }
}

/**
 * Pure binary header inspector for local cover files (0 uploads).
 * Reads real magic bytes, JPEG SOF dimensions & channel count (RGB vs CMYK),
 * TIFF IFD0 dimensions & PhotometricInterpretation, and PNG IHDR dimensions.
 */
export function parseLocalCoverBinary(buffer: ArrayBuffer, fileName: string): ParsedBinaryCover {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const ext = (fileName.split('.').pop() || '').toLowerCase()

  let detectedFormat: CoverFormat = 'other'
  let widthPx: number | null = null
  let heightPx: number | null = null
  let colorProfile: CoverColorProfile = 'unknown'
  let canBrowserPreview = false

  // JPEG: FF D8 FF
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detectedFormat = 'jpeg'
    canBrowserPreview = true
    let offset = 2
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) { offset++; continue }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++
      if (offset >= bytes.length) break
      const marker = bytes[offset++]
      if (marker === 0xd9 || marker === 0xda) break
      if (marker >= 0xd0 && marker <= 0xd8) continue
      if (offset + 2 > bytes.length) break
      const segLen = view.getUint16(offset, false)
      if (segLen < 2 || offset + segLen > bytes.length) break
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      if (isSof && segLen >= 8) {
        heightPx = view.getUint16(offset + 3, false)
        widthPx = view.getUint16(offset + 5, false)
        const components = bytes[offset + 7]
        if (components === 3) colorProfile = 'rgb'
        else if (components === 4) colorProfile = 'cmyk'
        else if (components === 1) colorProfile = 'grayscale'
        break
      }
      offset += segLen
    }
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  else if (
    bytes.length >= 26 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    detectedFormat = 'png'
    canBrowserPreview = true
    widthPx = view.getUint32(16, false)
    heightPx = view.getUint32(20, false)
    const colorType = bytes[25]
    if (colorType === 2 || colorType === 6 || colorType === 3) colorProfile = 'rgb'
    else if (colorType === 0 || colorType === 4) colorProfile = 'grayscale'
  }
  // TIFF: II 42 00 (little-endian) or MM 00 42 (big-endian)
  else if (
    bytes.length >= 8 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  ) {
    detectedFormat = 'tiff'
    canBrowserPreview = false
    const le = bytes[0] === 0x49
    const ifdOffset = view.getUint32(4, le)
    if (ifdOffset + 2 <= bytes.length) {
      const entryCount = view.getUint16(ifdOffset, le)
      for (let i = 0; i < entryCount; i++) {
        const entryPos = ifdOffset + 2 + i * 12
        if (entryPos + 12 > bytes.length) break
        const tag = view.getUint16(entryPos, le)
        const fieldType = view.getUint16(entryPos + 2, le)
        const readVal = () => (fieldType === 3 ? view.getUint16(entryPos + 8, le) : view.getUint32(entryPos + 8, le))
        if (tag === 256) widthPx = readVal()
        else if (tag === 257) heightPx = readVal()
        else if (tag === 262) {
          const photo = readVal()
          if (photo === 2) colorProfile = 'rgb'
          else if (photo === 5) colorProfile = 'cmyk'
          else if (photo === 0 || photo === 1) colorProfile = 'grayscale'
        }
      }
    }
  }
  // WebP: RIFF....WEBP
  else if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    detectedFormat = 'webp'
    canBrowserPreview = true
    colorProfile = 'rgb'
  }
  // GIF: GIF87a / GIF89a
  else if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    detectedFormat = 'gif'
    canBrowserPreview = true
    widthPx = view.getUint16(6, true)
    heightPx = view.getUint16(8, true)
    colorProfile = 'rgb'
  }
  // PDF: %PDF-
  else if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    detectedFormat = 'pdf'
    canBrowserPreview = false
  }

  let extensionMismatch: string | null = null
  if (detectedFormat === 'jpeg' && ext && ext !== 'jpg' && ext !== 'jpeg') {
    extensionMismatch = `File extension is .${ext}, but binary header is JPEG.`
  } else if (detectedFormat === 'tiff' && ext && ext !== 'tif' && ext !== 'tiff') {
    extensionMismatch = `File extension is .${ext}, but binary header is TIFF.`
  } else if (detectedFormat === 'png' && (ext === 'jpg' || ext === 'jpeg' || ext === 'tif' || ext === 'tiff')) {
    extensionMismatch = `File is named .${ext}, but its real binary header is PNG (not accepted by KDP eBook cover uploader).`
  }

  return {
    detectedFormat,
    widthPx,
    heightPx,
    colorProfile,
    fileSizeBytes: bytes.length,
    extensionMismatch,
    canBrowserPreview,
  }
}
