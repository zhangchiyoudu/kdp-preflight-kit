#!/usr/bin/env node
/**
 * Generates public/sample-kdp-preflight.pdf (~3.6 KB), a deterministic 4-page
 * demonstration PDF for The Proof Desk (8.5" x 8.5" Paperback With Bleed preset):
 *   Page 1: Clean baseline (621 x 630 pt = 8.625" x 8.75", matching boxes)
 *   Page 2: Layer 1 (+0.25" wider) + Layer 2 (MediaBox larger than CropBox)
 *   Page 3: Layer 3 unembedded drawn Helvetica font + 288x288 image at 144x144 pt (144 PPI)
 *   Page 4: Layer 3 painted alpha transparency (ca 0.4) + 1 Outline bookmark + 1 Text annotation
 *
 * Contains zero private/identifying strings; uses FlateDecode for the 288x288 image so
 * the entire 4-page PDF stays under ~4 KB.
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OUT_PATH = path.resolve(__dirname, '../public/sample-kdp-preflight.pdf')

// Build a clean 288x288 grayscale gradient image compressed with FlateDecode (tiny bytes!)
const imgW = 288
const imgH = 288
const rawPixels = Buffer.alloc(imgW * imgH)
for (let y = 0; y < imgH; y++) {
  for (let x = 0; x < imgW; x++) {
    const border = x < 8 || y < 8 || x >= imgW - 8 || y >= imgH - 8
    const checker = ((x >> 4) + (y >> 4)) % 2 === 0
    rawPixels[y * imgW + x] = border ? 45 : checker ? 210 : 175
  }
}
const compressedImg = zlib.deflateSync(rawPixels, { level: 9 })

// Page content streams (ASCII only, zero private strings)
const streamP1 = Buffer.from(
  '0.95 0.98 0.96 rg 36 36 549 558 re f\n' +
  '0.10 0.36 0.27 RG 2 w 54 54 513 522 re S\n',
  'ascii'
)

const streamP2 = Buffer.from(
  '0.99 0.95 0.95 rg 9 9 639 630 re f\n' +
  '0.72 0.11 0.11 RG 2 w 27 27 603 594 re S\n',
  'ascii'
)

const streamP3 = Buffer.from(
  '0.98 0.97 0.94 rg 0 0 621 630 re f\n' +
  'q 144 0 0 144 238.5 290 cm /Im1 Do Q\n' +
  'BT /F1 20 Tf 0.15 0.17 0.20 rg 90 210 Td (Sample page with unembedded font and 144 PPI image) Tj ET\n',
  'ascii'
)

const streamP4 = Buffer.from(
  '0.98 0.97 0.94 rg 0 0 621 630 re f\n' +
  '0.12 0.35 0.27 rg 120 220 240 240 re f\n' +
  'q /GS1 gs 0.85 0.46 0.02 rg 240 160 240 240 re f Q\n',
  'ascii'
)

// Assemble PDF objects with exact byte offsets
const objects = []
function addObj(body) {
  objects.push(body)
  return objects.length
}

// Reserve IDs cleanly:
// 1: Catalog
// 2: Pages
// 3: Page 1, 4: Stream P1
// 5: Page 2, 6: Stream P2
// 7: Page 3, 8: Stream P3, 9: Font Helvetica (unembedded), 10: Image Im1 (288x288)
// 11: Page 4, 12: Stream P4, 13: ExtGState GS1 (ca 0.4), 14: Text Annotation on P4
// 15: Outlines root, 16: Outline item pointing to P4

addObj(Buffer.from('<< /Type /Catalog /Pages 2 0 R /Outlines 15 0 R >>', 'ascii')) // 1
addObj(Buffer.from('<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R 11 0 R] /Count 4 >>', 'ascii')) // 2

// Page 1: Exact 8.625" x 8.75" (621 x 630 pt)
addObj(Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 621 630] /CropBox [0 0 621 630] /Contents 4 0 R /Resources << >> >>', 'ascii')) // 3
addObj(Buffer.concat([Buffer.from(`<< /Length ${streamP1.length} >>\nstream\n`, 'ascii'), streamP1, Buffer.from('endstream', 'ascii')])) // 4

// Page 2: MediaBox [0 0 657 648], CropBox [9 9 648 639] => visible 639x630 pt (+0.25" wide) + hidden MediaBox margin
addObj(Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 657 648] /CropBox [9 9 648 639] /Contents 6 0 R /Resources << >> >>', 'ascii')) // 5
addObj(Buffer.concat([Buffer.from(`<< /Length ${streamP2.length} >>\nstream\n`, 'ascii'), streamP2, Buffer.from('endstream', 'ascii')])) // 6

// Page 3: Unembedded Helvetica drawn text + 288x288 image placed at 144x144 pt (144 PPI)
addObj(Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 621 630] /CropBox [0 0 621 630] /Contents 8 0 R /Resources << /Font << /F1 9 0 R >> /XObject << /Im1 10 0 R >> >> >>', 'ascii')) // 7
addObj(Buffer.concat([Buffer.from(`<< /Length ${streamP3.length} >>\nstream\n`, 'ascii'), streamP3, Buffer.from('endstream', 'ascii')])) // 8
addObj(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', 'ascii')) // 9
addObj(Buffer.concat([
  Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressedImg.length} >>\nstream\n`, 'ascii'),
  compressedImg,
  Buffer.from('\nendstream', 'ascii'),
])) // 10

// Page 4: Painted alpha transparency (ca 0.4) + Text Annotation + Outline bookmark
addObj(Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 621 630] /CropBox [0 0 621 630] /Contents 12 0 R /Resources << /ExtGState << /GS1 13 0 R >> >> /Annots [14 0 R] >>', 'ascii')) // 11
addObj(Buffer.concat([Buffer.from(`<< /Length ${streamP4.length} >>\nstream\n`, 'ascii'), streamP4, Buffer.from('endstream', 'ascii')])) // 12
addObj(Buffer.from('<< /Type /ExtGState /ca 0.4 /CA 0.4 >>', 'ascii')) // 13
addObj(Buffer.from('<< /Type /Annot /Subtype /Text /Rect [490 540 520 570] /Contents (Demo review note) >>', 'ascii')) // 14

// Outlines (1 bookmark pointing to Page 4)
addObj(Buffer.from('<< /Type /Outlines /First 16 0 R /Last 16 0 R /Count 1 >>', 'ascii')) // 15
addObj(Buffer.from('<< /Title (Demo Bookmark) /Parent 15 0 R /Dest [11 0 R /Fit] >>', 'ascii')) // 16

const chunks = []
let offset = 0
function pushChunk(buf) {
  chunks.push(buf)
  offset += buf.length
}

pushChunk(Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1'))
const offsets = [0]
for (let i = 0; i < objects.length; i++) {
  offsets.push(offset)
  pushChunk(Buffer.from(`${i + 1} 0 obj\n`, 'ascii'))
  pushChunk(objects[i])
  pushChunk(Buffer.from('\nendobj\n', 'ascii'))
}

const xrefOffset = offset
pushChunk(Buffer.from(`xref\n0 ${objects.length + 1}\n`, 'ascii'))
pushChunk(Buffer.from('0000000000 65535 f \n', 'ascii'))
for (let i = 1; i <= objects.length; i++) {
  pushChunk(Buffer.from(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`, 'ascii'))
}
pushChunk(Buffer.from(
  `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  'ascii'
))

const pdfBytes = Buffer.concat(chunks)
fs.writeFileSync(OUT_PATH, pdfBytes)
console.log(`Generated ${OUT_PATH} (${pdfBytes.length} bytes)`)
