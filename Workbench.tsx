import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import {
  buildSetupSearch,
  diagnose,
  diagnosePdfPage,
  hardcoverPaperStocks,
  hardcoverTrims,
  pageGeometry,
  pageRangeFor,
  paperStocks,
  parseSetupFromSearch,
  trims,
  validatePageCount,
} from './geometry'
import type {
  AnyTrim,
  BindingType,
  Geometry,
  HardcoverPaperStock,
  HardcoverTrim,
  PageView,
  PaperStock,
  PdfDiagnosis,
  ReadingDirection,
  Trim,
} from './geometry'
import { isPdfEngineReady, loadPdfBook, PdfEngineLoadError } from './pdfPreflight'
import type { LoadedPdfBook } from './pdfPreflight'
import { BoxInspectorLoadError, inspectPdfFontsAndImages, inspectPdfPrintBoxes } from './pdfBoxes'
import type { DeepBoxReport, DeepFontImageReport, PageBoxInspection, PageDeepAudit } from './pdfBoxes'
import { buildPdfPreflightCsv, buildPdfPreflightTxt, canvasToDpiPngBlob, render300DpiTemplateCanvas } from './exporters'
import type { FounderFeature } from './Founder'
import type { FixRecipe, FixRecipeId } from './fixRecipes'
import type { DecodedPreset, RejectionDecodeResult } from './rejectionDecoder'
import type { FlaggedPageSnapshot, HtmlReportSnapshot, LayerRunState } from './htmlReportExporter'
import sampleUrl from './sample.svg'
import './workbench.css'

export type WorkbenchPreset = { trimId: AnyTrim['id']; view: PageView; binding?: BindingType; token: number }
type Guides = { trim: boolean; safe: boolean; gutter: boolean }
type Artwork = {
  source: HTMLImageElement | HTMLCanvasElement
  naturalWidth: number
  naturalHeight: number
  name: string
  sample: boolean
  pdfSizeIn?: { widthIn: number; heightIn: number; boxRead: string }
}
type BatchPage = { id: string; name: string; image: HTMLImageElement; url: string }
const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
const maxImageBatch = 60
const maxPdfPages = 828
const numberPair = (w: number, h: number) => `${w} × ${h}`
const fmtIn = (n: number) => Number(n.toFixed(3)).toString()
const fmtMm = (n: number) => (Math.round((n + 1e-9) * 100) / 100).toFixed(2)
const fmtDelta = (n: number) => {
  if (Math.abs(n) < 0.00005) return '±0″'
  // Keep 4 decimals across Exact (0.005") and Near (0.020") thresholds so e.g. +0.0201" never rounds to +0.02".
  const decimals = Math.abs(n) < 0.05 ? 4 : 3
  const rounded = Number(n.toFixed(decimals))
  if (rounded === 0) return '±0″'
  return `${rounded > 0 ? '+' : ''}${rounded}″`
}

function isPdfFile(file: File) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
}

function loadImageFile(file: File, index: number): Promise<BatchPage | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => resolve({ id: `${index}-${file.name}-${file.size}`, name: file.name, image, url })
    image.onerror = () => { URL.revokeObjectURL(url); resolve(null) }
    image.src = url
  })
}

function triggerBlobDownload(blob: Blob, filename: string, onSaved: (name: string) => void) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  onSaved(filename)
}

function triggerCanvasDownload(canvas: HTMLCanvasElement, filename: string, onSaved: (name: string) => void) {
  const trigger = (href: string, revoke?: () => void) => {
    const link = document.createElement('a')
    link.href = href
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    if (revoke) window.setTimeout(revoke, 1500)
    onSaved(filename)
  }
  if (canvas.toBlob) {
    canvas.toBlob(blob => {
      if (!blob || blob.size === 0) {
        trigger(canvas.toDataURL('image/png'))
        return
      }
      const url = URL.createObjectURL(blob)
      trigger(url, () => URL.revokeObjectURL(url))
    }, 'image/png')
  } else {
    trigger(canvas.toDataURL('image/png'))
  }
}

function drawSheetInches(
  ctx: CanvasRenderingContext2D,
  artwork: Artwork | null,
  geometry: Geometry,
  guides: Guides,
  pixelRatio: number,
  scale: number,
  boxOverlay?: PageBoxInspection | null,
) {
  const { width, height, bleed, outerSafe, pageWidth, gutter, view } = geometry
  ctx.fillStyle = '#fffcf0'
  ctx.fillRect(0, 0, width, height)
  if (artwork) {
    if (artwork.pdfSizeIn) {
      // Draw PDF page at true 1:1 physical inches centered on target KDP sheet so bleed gaps are immediately visible.
      const { widthIn, heightIn } = artwork.pdfSizeIn
      const cropDrawX = (width - widthIn) / 2
      const cropDrawY = (height - heightIn) / 2
      ctx.drawImage(artwork.source, cropDrawX, cropDrawY, widthIn, heightIn)

      // Optional v2.6 deep print-box overlay in the exact same display coordinate system (anchored to visible CropBox)
      if (boxOverlay && boxOverlay.mediaBox.displayIn && boxOverlay.cropBox.displayIn) {
        const refX = boxOverlay.flags.includes('DISJOINT_CROPBOX') ? 0 : boxOverlay.cropBox.displayIn.x
        const refY = boxOverlay.flags.includes('DISJOINT_CROPBOX') ? 0 : boxOverlay.cropBox.displayIn.y
        const ox = cropDrawX - refX
        const oy = cropDrawY - refY
        const drawOverlayRect = (rect: { x: number; y: number; w: number; h: number } | null, stroke: string, dash: number[]) => {
          if (!rect || rect.w <= 0 || rect.h <= 0) return
          ctx.save()
          ctx.strokeStyle = stroke
          ctx.lineWidth = 1.6 * pixelRatio / scale
          ctx.setLineDash(dash)
          ctx.strokeRect(ox + rect.x, oy + rect.y, rect.w, rect.h)
          ctx.restore()
        }
        drawOverlayRect(boxOverlay.mediaBox.displayIn, '#475569', [0.06, 0.05])
        drawOverlayRect(boxOverlay.cropBox.displayIn, '#193c32', [])
        if (boxOverlay.bleedBox.source === 'explicit') {
          drawOverlayRect(boxOverlay.bleedBox.displayIn, '#b3342d', [0.1, 0.06])
        }
        if (boxOverlay.trimBox.source === 'explicit') {
          drawOverlayRect(boxOverlay.trimBox.displayIn, '#b45309', [0.05, 0.05])
        }
      }
    } else {
      const fill = Math.max(width / artwork.naturalWidth, height / artwork.naturalHeight)
      const w = artwork.naturalWidth * fill
      const h = artwork.naturalHeight * fill
      ctx.drawImage(artwork.source, (width - w) / 2, (height - h) / 2, w, h)
    }
  }
  if (geometry.hardcover) {
    const hc = geometry.hardcover
    const wrap = hc.wrapIn
    const boardW = hc.frontBoardWidthIn
    const boardH = hc.frontBoardHeightIn
    const hinge = hc.hingeIn
    const safeInset = hc.safeInsetIn
    const { spineWidth, spineTextAllowed, spineTextSafeMargin } = geometry
    const spineX = wrap + boardW

    if (guides.trim) {
      // 15 mm (0.591") Case Laminate wrap fold-over zone
      ctx.fillStyle = 'rgba(207,51,37,.52)'
      ctx.fillRect(0, 0, width, wrap)
      ctx.fillRect(0, height - wrap, width, wrap)
      ctx.fillRect(0, wrap, wrap, height - 2 * wrap)
      ctx.fillRect(width - wrap, wrap, wrap, height - 2 * wrap)
      ctx.strokeStyle = '#b3342d'
      ctx.lineWidth = 1.4 * pixelRatio / scale
      ctx.strokeRect(wrap, wrap, width - 2 * wrap, height - 2 * wrap)
    }
    if (guides.gutter) {
      // 10 mm spine hinges (inside boards) + spine channel
      ctx.fillStyle = 'rgba(49,89,74,.2)'
      ctx.fillRect(spineX - hinge, wrap, hinge, boardH)
      ctx.fillRect(spineX + spineWidth, wrap, hinge, boardH)

      ctx.fillStyle = 'rgba(24,62,57,.3)'
      ctx.fillRect(spineX, 0, spineWidth, height)
      ctx.strokeStyle = '#193c32'
      ctx.lineWidth = 1.2 * pixelRatio / scale
      ctx.setLineDash([0.1, 0.08])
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
        ctx.lineWidth = 1.1 * pixelRatio / scale
        ctx.setLineDash([0.07, 0.06])
        ctx.strokeRect(
          spineX + spineTextSafeMargin,
          wrap + safeInset,
          spineWidth - spineTextSafeMargin * 2,
          boardH - 2 * safeInset,
        )
        ctx.setLineDash([])
      }
    }
    if (guides.safe) {
      const coverPanels = [
        { x: wrap + safeInset, w: boardW - safeInset - hinge },
        { x: spineX + spineWidth + hinge, w: boardW - safeInset - hinge },
      ]
      for (const panel of coverPanels) {
        const safeY = wrap + safeInset
        const safeH = boardH - 2 * safeInset
        ctx.strokeStyle = 'rgba(255,253,237,.9)'
        ctx.lineWidth = 2.4 * pixelRatio / scale
        ctx.strokeRect(panel.x, safeY, panel.w, safeH)
        ctx.strokeStyle = '#ab680a'
        ctx.lineWidth = 1.6 * pixelRatio / scale
        ctx.setLineDash([0.095, 0.07])
        ctx.strokeRect(panel.x, safeY, panel.w, safeH)
        ctx.setLineDash([])
      }
      // Hardcover LTR ISBN barcode: 2.0" × 1.2", >=0.76" from bottom of cover & >=0.25" from spine hinge
      const bcW = 2.0
      const bcH = 1.2
      const bcX = spineX - hinge - 0.25 - bcW
      const bcY = height - 0.76 - bcH
      if (bcX > wrap + 0.1 && bcY > wrap + 0.1) {
        ctx.fillStyle = 'rgba(255,253,246,.88)'
        ctx.fillRect(bcX, bcY, bcW, bcH)
        ctx.strokeStyle = '#193c32'
        ctx.lineWidth = 1.3 * pixelRatio / scale
        ctx.strokeRect(bcX, bcY, bcW, bcH)
        ctx.fillStyle = '#193c32'
        ctx.font = '600 0.19px "SFMono-Regular", Consolas, monospace'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('ISBN BARCODE (LTR)', bcX + bcW / 2, bcY + bcH / 2 - 0.16)
        ctx.font = '500 0.13px "Helvetica Neue", Arial, sans-serif'
        ctx.fillStyle = '#526159'
        ctx.fillText('2.0" × 1.2" · ≥0.76" bottom', bcX + bcW / 2, bcY + bcH / 2 + 0.15)
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
      }
    }
    return
  }
  if (view === 'cover') {
    const { trimWidth, spineWidth, spineTextAllowed, spineTextSafeMargin } = geometry
    const spineX = bleed + trimWidth
    if (guides.trim && bleed) {
      ctx.fillStyle = 'rgba(207,51,37,.56)'
      ctx.fillRect(0, 0, width, bleed)
      ctx.fillRect(0, height - bleed, width, bleed)
      ctx.fillRect(0, bleed, bleed, height - 2 * bleed)
      ctx.fillRect(width - bleed, bleed, bleed, height - 2 * bleed)
      ctx.strokeStyle = '#b3342d'
      ctx.lineWidth = 1.4 * pixelRatio / scale
      ctx.strokeRect(bleed, bleed, width - 2 * bleed, height - 2 * bleed)
    }
    if (guides.gutter) {
      const bandWidth = Math.max(spineWidth, 0.04)
      const bandX = spineX + (spineWidth - bandWidth) / 2
      ctx.fillStyle = 'rgba(24,62,57,.28)'
      ctx.fillRect(bandX, 0, bandWidth, height)
      ctx.strokeStyle = '#193c32'
      ctx.lineWidth = 1.2 * pixelRatio / scale
      ctx.setLineDash([0.1, 0.08])
      ctx.beginPath()
      ctx.moveTo(spineX, 0)
      ctx.lineTo(spineX, height)
      ctx.moveTo(spineX + spineWidth, 0)
      ctx.lineTo(spineX + spineWidth, height)
      ctx.stroke()
      ctx.setLineDash([])

      if (spineTextAllowed && spineWidth > spineTextSafeMargin * 2 + 0.02) {
        ctx.strokeStyle = '#ab680a'
        ctx.lineWidth = 1.1 * pixelRatio / scale
        ctx.setLineDash([0.07, 0.06])
        ctx.strokeRect(
          spineX + spineTextSafeMargin,
          bleed + 0.125,
          spineWidth - spineTextSafeMargin * 2,
          height - 2 * (bleed + 0.125),
        )
        ctx.setLineDash([])
      }
    }
    if (guides.safe) {
      const isRtl = geometry.direction === 'rtl'
      const dirLabel = isRtl ? 'RTL' : 'LTR'
      const inset = 0.125
      const coverPanels = [
        { x: bleed + inset, w: trimWidth - 2 * inset, label: isRtl ? 'FRONT COVER (RTL)' : 'BACK COVER' },
        { x: spineX + spineWidth + inset, w: trimWidth - 2 * inset, label: isRtl ? 'BACK COVER (RTL)' : 'FRONT COVER' },
      ]
      for (const panel of coverPanels) {
        const safeY = bleed + inset
        const safeH = height - 2 * (bleed + inset)
        ctx.strokeStyle = 'rgba(255,253,237,.9)'
        ctx.lineWidth = 2.4 * pixelRatio / scale
        ctx.strokeRect(panel.x, safeY, panel.w, safeH)
        ctx.strokeStyle = '#ab680a'
        ctx.lineWidth = 1.6 * pixelRatio / scale
        ctx.setLineDash([0.095, 0.07])
        ctx.strokeRect(panel.x, safeY, panel.w, safeH)
        ctx.setLineDash([])

        // Subtle panel tag so LTR vs RTL panel order is immediately clear
        ctx.fillStyle = 'rgba(255,253,246,.82)'
        const tagW = Math.min(panel.w - 0.2, 2.2)
        const tagH = 0.3
        const tagX = panel.x + (panel.w - tagW) / 2
        const tagY = safeY + 0.14
        if (tagW > 0.9) {
          ctx.fillRect(tagX, tagY, tagW, tagH)
          ctx.fillStyle = '#193c32'
          ctx.font = '600 0.14px "SFMono-Regular", Consolas, monospace'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(panel.label, panel.x + panel.w / 2, tagY + tagH / 2)
          ctx.textAlign = 'left'
          ctx.textBaseline = 'alphabetic'
        }
      }
      // KDP reserved ISBN barcode area: 2.0" × 1.2"
      // LTR: lower-right of left-hand back cover (0.25" from spine).
      // RTL: mirrored x' = W - x - bcW -> lower-left of right-hand back cover (0.25" from spine).
      const bcW = 2.0
      const bcH = 1.2
      const bcX = isRtl ? spineX + spineWidth + 0.25 : spineX - 0.25 - bcW
      const bcY = height - bleed - 0.25 - bcH
      if (bcX > bleed + 0.1 && bcX + bcW < width - bleed - 0.1 && bcY > bleed + 0.1) {
        ctx.fillStyle = 'rgba(255,253,246,.88)'
        ctx.fillRect(bcX, bcY, bcW, bcH)
        ctx.strokeStyle = '#193c32'
        ctx.lineWidth = 1.3 * pixelRatio / scale
        ctx.strokeRect(bcX, bcY, bcW, bcH)
        ctx.fillStyle = '#193c32'
        ctx.font = '600 0.19px "SFMono-Regular", Consolas, monospace'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(`ISBN BARCODE (${dirLabel})`, bcX + bcW / 2, bcY + bcH / 2 - 0.16)
        ctx.font = '500 0.135px "Helvetica Neue", Arial, sans-serif'
        ctx.fillStyle = '#526159'
        ctx.fillText('2.0" × 1.2" (min 1.4"×0.8")', bcX + bcW / 2, bcY + bcH / 2 + 0.15)
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
      }
    }
    return
  }
  const sides = view === 'spread' ? ['left', 'right'] : [view]
  sides.forEach((side, i) => {
    const x = i * pageWidth
    const left = side === 'left'
    const outerX = left ? x : x + pageWidth - bleed
    const gutterX = left ? x + pageWidth - gutter : x
    const safeX = left ? x + outerSafe : x + gutter
    if (guides.trim && bleed) {
      ctx.fillStyle = 'rgba(207,51,37,.56)'
      ctx.fillRect(x, 0, pageWidth, bleed)
      ctx.fillRect(x, height - bleed, pageWidth, bleed)
      ctx.fillRect(outerX, bleed, bleed, height - 2 * bleed)
      ctx.strokeStyle = '#b3342d'
      ctx.lineWidth = 1.4 * pixelRatio / scale
      ctx.beginPath()
      ctx.moveTo(left ? x + pageWidth : x, bleed)
      const trimX = left ? outerX + bleed : outerX
      ctx.lineTo(trimX, bleed)
      ctx.lineTo(trimX, height - bleed)
      ctx.lineTo(left ? x + pageWidth : x, height - bleed)
      ctx.stroke()
    }
    if (guides.gutter) {
      ctx.fillStyle = 'rgba(24,62,57,.26)'
      ctx.fillRect(gutterX, 0, gutter, height)
      ctx.strokeStyle = 'rgba(29,62,55,.45)'
      ctx.lineWidth = pixelRatio / scale
      ctx.save()
      ctx.beginPath()
      ctx.rect(gutterX, 0, gutter, height)
      ctx.clip()
      for (let y = -gutter; y < height + gutter; y += 0.15) {
        ctx.beginPath()
        ctx.moveTo(gutterX, y)
        ctx.lineTo(gutterX + gutter, y - gutter)
        ctx.stroke()
      }
      ctx.restore()
    }
    if (guides.safe) {
      const safeWidth = pageWidth - outerSafe - gutter
      const safeHeight = height - 2 * outerSafe
      ctx.strokeStyle = 'rgba(255,253,237,.9)'
      ctx.lineWidth = 2.5 * pixelRatio / scale
      ctx.strokeRect(safeX, outerSafe, safeWidth, safeHeight)
      ctx.strokeStyle = '#ab680a'
      ctx.lineWidth = 1.6 * pixelRatio / scale
      ctx.setLineDash([0.095, 0.07])
      ctx.strokeRect(safeX, outerSafe, safeWidth, safeHeight)
      ctx.setLineDash([])
    }
  })
  if (view === 'spread') {
    ctx.strokeStyle = '#193c32'
    ctx.lineWidth = pixelRatio / scale
    ctx.beginPath()
    ctx.moveTo(pageWidth, 0)
    ctx.lineTo(pageWidth, height)
    ctx.stroke()
  }
}

function paintSheet(
  canvas: HTMLCanvasElement,
  artwork: Artwork | null,
  geometry: Geometry,
  guides: Guides,
  boxOverlay?: PageBoxInspection | null,
) {
  const { width, height } = geometry
  const cssWidth = canvas.clientWidth
  if (!cssWidth) return
  const density = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(cssWidth * density)
  canvas.height = Math.round(canvas.width * height / width)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  // All drawing coordinates below are physical inches.
  const scale = canvas.width / width
  ctx.scale(scale, scale)
  drawSheetInches(ctx, artwork, geometry, guides, density, scale, boxOverlay)
}

function renderProofReportCanvas(
  artwork: Artwork,
  trim: AnyTrim,
  bleed: boolean,
  view: PageView,
  pages: number,
  geometry: Geometry,
  guides: Guides,
) {
  const reportW = 1600
  const pad = 56
  const headerH = 84
  const footerH = 164
  const maxSheetW = reportW - pad * 2
  const maxSheetH = view === 'spread' || view === 'cover' ? 820 : 1080
  const sheetScale = Math.min(maxSheetW / geometry.width, maxSheetH / geometry.height)
  const sheetW = Math.round(geometry.width * sheetScale)
  const sheetH = Math.round(geometry.height * sheetScale)
  const stagePad = 34
  const stageH = sheetH + stagePad * 2
  const reportH = headerH + stageH + footerH

  const canvas = document.createElement('canvas')
  canvas.width = reportW
  canvas.height = reportH
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const pdfDiag = artwork.pdfSizeIn ? diagnosePdfPage(artwork.pdfSizeIn.widthIn, artwork.pdfSizeIn.heightIn, geometry) : null
  const imgDiag = pdfDiag ? null : diagnose(artwork.naturalWidth, artwork.naturalHeight, geometry)
  const passed = pdfDiag ? pdfDiag.exactMatch : Boolean(imgDiag && imgDiag.enoughPixels && imgDiag.matchesShape)
  const isNear = Boolean(pdfDiag?.nearMatch)

  // Editorial paper canvas background
  ctx.fillStyle = '#faf8f1'
  ctx.fillRect(0, 0, reportW, reportH)

  // Header band
  ctx.fillStyle = '#193c32'
  ctx.fillRect(0, 0, reportW, headerH)
  ctx.fillStyle = '#faf8f1'
  ctx.font = '600 22px Georgia, serif'
  ctx.fillText('The Proof Desk  ·  KDP Page-Dimension Preflight Report', pad, 51)

  const badgeText = passed
    ? (pdfDiag ? 'EXACT PAGE SIZE MATCH' : 'PASS · 300+ DPI & RATIO')
    : isNear
      ? 'NEAR TARGET · CHECK DELTA'
      : 'SIZE DIFFERENCE DETECTED'
  ctx.font = '700 16px "SFMono-Regular", Consolas, monospace'
  const badgeW = Math.ceil(ctx.measureText(badgeText).width) + 34
  const badgeX = reportW - pad - badgeW
  ctx.fillStyle = passed ? '#2a6b4b' : isNear ? '#9b5c0a' : '#b3342d'
  ctx.fillRect(badgeX, 23, badgeW, 38)
  ctx.fillStyle = '#fffdf6'
  ctx.fillText(badgeText, badgeX + 17, 48)

  // Proof stage area
  ctx.fillStyle = '#e7eadf'
  ctx.fillRect(0, headerH, reportW, stageH)
  const sheetX = Math.round((reportW - sheetW) / 2)
  const sheetY = headerH + stagePad

  ctx.save()
  ctx.shadowColor = 'rgba(25, 60, 50, 0.2)'
  ctx.shadowBlur = 18
  ctx.shadowOffsetY = 6
  ctx.fillStyle = '#fffcf0'
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH)
  ctx.restore()

  ctx.save()
  ctx.translate(sheetX, sheetY)
  ctx.beginPath()
  ctx.rect(0, 0, sheetW, sheetH)
  ctx.clip()
  ctx.scale(sheetScale, sheetScale)
  drawSheetInches(ctx, artwork, geometry, guides, 2, sheetScale)
  ctx.restore()

  ctx.strokeStyle = '#7c8b7b'
  ctx.lineWidth = 2
  ctx.strokeRect(sheetX, sheetY, sheetW, sheetH)

  // Footer verification strip
  const fy = headerH + stageH
  ctx.strokeStyle = '#c9c9b8'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, fy)
  ctx.lineTo(reportW, fy)
  ctx.stroke()

  const dirLabel = geometry.direction.toUpperCase()
  const viewLabel = geometry.hardcover
    ? 'Hardcover Case Laminate Preview (LTR)'
    : view === 'cover'
      ? `Full-Wrap Cover + Spine (${dirLabel})`
      : view === 'spread' ? `2-Page Spread (${dirLabel})` : view === 'left' ? `Single Left (${dirLabel})` : `Single Right (${dirLabel})`
  const pageTag = geometry.printedPages !== pages ? `${pages}→${geometry.printedPages}p` : `${pages}p`
  const trimSummary = geometry.hardcover
    ? `Hardcover ${trim.width}" × ${trim.height}"  ·  ${pages}p ${geometry.paper.label.split(' ')[0]}  ·  Spine ${fmtMm(geometry.hardcover.spineMm)} mm (${fmtIn(geometry.spineWidth)}")`
    : view === 'cover'
      ? `Cover (${dirLabel}) ${trim.width}" × ${trim.height}"  ·  ${pageTag} ${geometry.paper.label.split(' ')[0]}  ·  Spine ${fmtIn(geometry.spineWidth)}"`
      : `Trim ${trim.width}" × ${trim.height}"  ·  ${bleed ? 'With Bleed' : 'No Bleed'}  ·  ${viewLabel}  ·  ${pages}p (${geometry.gutter}" gutter)`
  const fileLabel = `Artwork: ${artwork.name.length > 48 ? artwork.name.slice(0, 45) + '…' : artwork.name}`

  ctx.fillStyle = '#193c32'
  ctx.font = '700 20px Georgia, serif'
  ctx.fillText(trimSummary, pad, fy + 44)
  ctx.fillStyle = '#4e5f55'
  ctx.font = '500 16px "Helvetica Neue", Arial, sans-serif'
  ctx.fillText(fileLabel, pad, fy + 76)

  // Right-aligned metrics
  const targetStr = `Target: ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}" (${geometry.targetWidth} × ${geometry.targetHeight} px @ 300 DPI)`
  const sourceStr = pdfDiag
    ? `CropBox: ${fmtIn(pdfDiag.widthIn)}" × ${fmtIn(pdfDiag.heightIn)}" (Δ ${fmtDelta(pdfDiag.widthDelta)} W, ${fmtDelta(pdfDiag.heightDelta)} H)`
    : `Measured: ${artwork.naturalWidth} × ${artwork.naturalHeight} px · ${Math.floor(imgDiag!.dpi)} DPI · ${imgDiag!.matchesShape ? 'Aspect ratio fits' : 'Aspect ratio mismatch'}`
  ctx.textAlign = 'right'
  ctx.fillStyle = '#193c32'
  ctx.font = '600 16px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(targetStr, reportW - pad, fy + 44)
  ctx.fillStyle = passed ? '#25533b' : isNear ? '#8d5308' : '#963c2b'
  ctx.font = '700 16px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(sourceStr, reportW - pad, fy + 76)
  ctx.textAlign = 'left'

  // Legend row
  const ly = fy + 118
  const legendItems = geometry.hardcover
    ? [
        { color: 'rgba(207,51,37,.78)', label: 'Red: 15 mm (0.591") hardcover wrap' },
        { color: '#ab680a', label: 'Amber: 16 mm (0.635") safe + LTR ISBN' },
        { color: 'rgba(24,62,57,.5)', label: `Spine ${fmtMm(geometry.hardcover.spineMm)} mm + 10 mm hinges` },
      ]
    : view === 'cover'
      ? [
          { color: 'rgba(207,51,37,.78)', label: 'Red: 0.125" outer cover bleed' },
          { color: '#ab680a', label: `Amber: Safe margin + ${dirLabel} ISBN 2"×1.2"` },
          { color: 'rgba(24,62,57,.5)', label: `Spine ${fmtIn(geometry.spineWidth)}" (${geometry.spineTextAllowed ? '≥80 printed p · 0.0625" margin' : '<80 printed p no text'})` },
        ]
      : [
          { color: 'rgba(207,51,37,.78)', label: 'Red zone: 0.125" Trim & Bleed cut-off' },
          { color: '#ab680a', label: 'Amber dashed: 0.25" Safe margin inside trim' },
          { color: 'rgba(24,62,57,.5)', label: `Green hatch: ${geometry.gutter}" Spine / gutter` },
        ]
  let lx = pad
  ctx.font = '500 15px "Helvetica Neue", Arial, sans-serif'
  for (const item of legendItems) {
    ctx.fillStyle = item.color
    ctx.fillRect(lx, ly - 12, 16, 14)
    ctx.fillStyle = '#4a5b52'
    ctx.fillText(item.label, lx + 24, ly)
    lx += Math.ceil(ctx.measureText(item.label).width) + 46
  }

  ctx.textAlign = 'right'
  ctx.fillStyle = '#6c796e'
  ctx.font = '500 14px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(`Page-dimension check · ${new Date().toISOString().slice(0, 10)}`, reportW - pad, ly)
  ctx.textAlign = 'left'

  return canvas
}

function pdfFlagLabel(d: PdfDiagnosis) {
  if (d.exactMatch) return '✓ Exact'
  if (d.nearMatch) return `~ Δ${fmtDelta(Math.abs(d.widthDelta) >= Math.abs(d.heightDelta) ? d.widthDelta : d.heightDelta)}`
  if (d.missingBleed) return '! No bleed'
  if (d.looksLikeSpread) return '! Spread'
  if (d.rotated) return '! Rotated'
  return `! ${fmtIn(d.widthIn)}×${fmtIn(d.heightIn)}"`
}

export default function Workbench({
  preset,
  onRequestWaitlist,
}: {
  preset?: WorkbenchPreset | null
  onRequestWaitlist?: (feature: FounderFeature) => void
}) {
  const initialSetup = parseSetupFromSearch(typeof window !== 'undefined' ? window.location.search : '')
  const [binding, setBinding] = useState<BindingType>(initialSetup.binding)
  const [direction, setDirection] = useState<ReadingDirection>(initialSetup.direction)
  const [trim, setTrim] = useState<Trim>(initialSetup.trim ?? trims[0])
  const [hcTrim, setHcTrim] = useState<HardcoverTrim>(initialSetup.hcTrim)
  const [bleed, setBleed] = useState(initialSetup.bleed ?? true)
  const [view, setView] = useState<PageView>(initialSetup.view ?? 'right')
  const [paper, setPaper] = useState<PaperStock>(initialSetup.paper ?? paperStocks[0])
  const [hcPaper, setHcPaper] = useState<HardcoverPaperStock>(initialSetup.hcPaper)
  const [pageText, setPageText] = useState(String(initialSetup.pages ?? 32))
  const [pages, setPages] = useState(initialSetup.pages ?? 32)
  const [guides, setGuides] = useState<Guides>({ trim: true, safe: true, gutter: true })
  const [zoom, setZoom] = useState(1)
  const [batch, setBatch] = useState<BatchPage[]>([])
  const [pdfBook, setPdfBook] = useState<LoadedPdfBook | null>(null)
  const [pdfCanvas, setPdfCanvas] = useState<HTMLCanvasElement | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [sharePreviewOpen, setSharePreviewOpen] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exportMenuDropUp, setExportMenuDropUp] = useState(false)
  const exportMenuRef = useRef<HTMLDivElement>(null)
  const exportTriggerRef = useRef<HTMLButtonElement>(null)
  const exportPopoverRef = useRef<HTMLDivElement>(null)
  const [sampleArt, setSampleArt] = useState<Artwork | null>(null)
  const [error, setError] = useState(initialSetup.pagesAdjusted ? 'Preset link page count was adjusted to match KDP trim/paper limits.' : '')
  const [dragging, setDragging] = useState(false)
  const [pending, setPending] = useState(false)
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number; cancelling?: boolean } | null>(null)
  const [engineReady, setEngineReady] = useState(() => isPdfEngineReady())
  const [engineLoadError, setEngineLoadError] = useState('')
  const [retryPdfFile, setRetryPdfFile] = useState<File | null>(null)
  const [samplePdfActive, setSamplePdfActive] = useState(false)
  const [samplePdfLoading, setSamplePdfLoading] = useState(false)
  const [fixRecipes, setFixRecipes] = useState<FixRecipe[]>([])
  const [decoderOpen, setDecoderOpen] = useState(false)
  const [decoderText, setDecoderText] = useState('')
  const [decoderResult, setDecoderResult] = useState<RejectionDecodeResult | null>(null)
  const [decoderLoading, setDecoderLoading] = useState(false)
  const [decoderStatus, setDecoderStatus] = useState('')
  const decoderVersionRef = useRef(0)
  const [htmlReportReady, setHtmlReportReady] = useState(false)
  const htmlExporterRef = useRef<typeof import('./htmlReportExporter') | null>(null)
  const exportSessionRef = useRef(0)
  const [boxReport, setBoxReport] = useState<DeepBoxReport | null>(null)
  const [boxProgress, setBoxProgress] = useState<{ done: number; total: number; cancelling?: boolean } | null>(null)
  const [boxError, setBoxError] = useState('')
  const [showBoxOverlay, setShowBoxOverlay] = useState(true)
  const [deepReport, setDeepReport] = useState<DeepFontImageReport | null>(null)
  const [deepProgress, setDeepProgress] = useState<{ done: number; total: number; cancelling?: boolean } | null>(null)
  const [deepError, setDeepError] = useState('')
  const [exportStatus, setExportStatus] = useState('')
  const batchRef = useRef<BatchPage[]>([])
  const pdfRef = useRef<LoadedPdfBook | null>(null)
  const scanAbortRef = useRef<AbortController | null>(null)
  const boxAbortRef = useRef<AbortController | null>(null)
  const deepAbortRef = useRef<AbortController | null>(null)
  const sampleSessionRef = useRef(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const sectionRef = useRef<HTMLElement>(null)
  const [sampleReadyToLoad, setSampleReadyToLoad] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.location.hash === '#workbench' || window.location.search.length > 1 || typeof IntersectionObserver === 'undefined'
  })

  useEffect(() => {
    if (!exportMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        exportTriggerRef.current?.focus()
        setExportMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [exportMenuOpen])

  useLayoutEffect(() => {
    if (!exportMenuOpen) {
      setExportMenuDropUp(false)
      return
    }
    const updatePosition = () => {
      const trigger = exportTriggerRef.current
      const pop = exportPopoverRef.current
      if (!trigger || !pop) return
      const tr = trigger.getBoundingClientRect()
      const popHeight = pop.offsetHeight || 180
      const spaceBelow = window.innerHeight - tr.bottom - 8
      const spaceAbove = tr.top - 8
      setExportMenuDropUp(spaceBelow < popHeight && spaceAbove > spaceBelow)
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [exportMenuOpen])

  useEffect(() => {
    if (!pdfBook && batch.length <= 1) setExportMenuOpen(false)
  }, [pdfBook, batch.length])

  const closeExportMenu = (restoreFocus = false) => {
    if (restoreFocus) {
      exportTriggerRef.current?.focus()
    }
    setExportMenuOpen(false)
  }

  const activeTrim: AnyTrim = binding === 'hardcover' ? hcTrim : trim
  const activePaper: PaperStock | HardcoverPaperStock = binding === 'hardcover' ? hcPaper : paper
  // KDP hardcover (Case Laminate) is LTR only; RTL applies only to supported paperbacks (Hebrew, Yiddish, Japanese).
  const effectiveDirection: ReadingDirection = binding === 'hardcover' ? 'ltr' : direction

  // In hardcover mode, this calculator covers full-wrap Case Laminate covers only.
  // In multi-page paperback interior mode (PDF or image batch), alternate recto/verso:
  // LTR: odd pages on right (gutter left); RTL: odd pages on left (gutter right).
  const effectiveView: PageView = binding === 'hardcover'
    ? 'cover'
    : (pdfBook && pdfBook.pages.length > 1 || batch.length > 1) && (view === 'right' || view === 'left')
      ? (effectiveDirection === 'rtl'
          ? ((activeIndex + 1) % 2 === 1 ? 'left' : 'right')
          : ((activeIndex + 1) % 2 === 1 ? 'right' : 'left'))
      : view

  const pageValidation = validatePageCount(pages, activeTrim, activePaper, effectiveView, binding)
  const coverMultiPageWarning = effectiveView === 'cover' && Boolean(pdfBook && pdfBook.totalPages > 1)
  const interiorPageCountDrift = effectiveView !== 'cover' && Boolean(pdfBook && pdfBook.totalPages !== pages)
  const geometry = pageGeometry(activeTrim, bleed, effectiveView, pages, activePaper, binding, effectiveDirection)
  const target = numberPair(geometry.targetWidth, geometry.targetHeight)

  // Live notices recomputed from the current mode so switching trim/paper/view/binding never leaves stale alerts.
  const liveNotices: string[] = []
  if (pdfBook) {
    if (coverMultiPageWarning) {
      liveNotices.push(`KDP full-wrap covers must be a single continuous 1-page spread PDF (this file has ${pdfBook.totalPages} pages). Kept your ${pages}-page interior setting for spine width.`)
    }
    if (pdfBook.partial) {
      liveNotices.push(`Partial scan: cancelled after inspecting P1–P${pdfBook.inspectedPages} of ${pdfBook.totalPages} pages.`)
    } else if (pdfBook.uncheckedPages > 0) {
      liveNotices.push(`Inspected P1–P${pdfBook.inspectedPages} of ${pdfBook.totalPages} pages. Pages ${pdfBook.inspectedPages + 1}–${pdfBook.totalPages} were not inspected.`)
    }
    if (pdfBook.failedPages.length > 0) {
      liveNotices.push(`Failed to read ${pdfBook.failedPages.length} page(s): ${pdfBook.failedPages.slice(0, 12).map(p => `P${p}`).join(', ')}${pdfBook.failedPages.length > 12 ? '…' : ''}.`)
    }
    if (!pageValidation.valid) {
      liveNotices.push(`Binding eligibility: ${pageValidation.reason}`)
    } else if (binding === 'paperback' && effectiveView !== 'cover' && pdfBook.totalPages % 2 !== 0) {
      liveNotices.push(`Your PDF has an odd page count (${pdfBook.totalPages}); KDP rounds paperbacks up to ${pdfBook.totalPages + 1} printed pages.`)
    }
  }
  const combinedAlert = [error, ...liveNotices].filter(Boolean).join(' ')
  const activePdfMeta = pdfBook ? (pdfBook.pages[activeIndex] ?? null) : null
  const activeBoxMeta = pdfBook && boxReport && activePdfMeta
    ? (boxReport.pages.find(p => p.pageNumber === activePdfMeta.pageNumber) ?? null)
    : null
  const activeDeepMeta = pdfBook && deepReport && activePdfMeta
    ? (deepReport.pages.find(p => p.pageNumber === activePdfMeta.pageNumber) ?? null)
    : null
  const activeBatchPage = !pdfBook ? (batch[activeIndex] ?? null) : null
  const artwork: Artwork | null = activePdfMeta && !activePdfMeta.readError && pdfCanvas
    ? {
        source: pdfCanvas,
        naturalWidth: pdfCanvas.width,
        naturalHeight: pdfCanvas.height,
        name: `${pdfBook!.fileName} · Page ${activePdfMeta.pageNumber}/${pdfBook!.totalPages}`,
        sample: false,
        pdfSizeIn: { widthIn: activePdfMeta.widthIn, heightIn: activePdfMeta.heightIn, boxRead: activePdfMeta.boxRead },
      }
    : activeBatchPage
      ? {
          source: activeBatchPage.image,
          naturalWidth: activeBatchPage.image.naturalWidth,
          naturalHeight: activeBatchPage.image.naturalHeight,
          name: activeBatchPage.name,
          sample: false,
        }
      : sampleArt

  const pdfDiagnosis = activePdfMeta && !activePdfMeta.readError
    ? diagnosePdfPage(activePdfMeta.widthIn, activePdfMeta.heightIn, geometry)
    : null
  const imgDiagnosis = !activePdfMeta && artwork ? diagnose(artwork.naturalWidth, artwork.naturalHeight, geometry) : null

  const pdfBatchDiagnostics = pdfBook
    ? pdfBook.pages.map((p, idx) => {
        if (p.readError) {
          return { pageNumber: p.pageNumber, idx, boxRead: p.boxRead, readError: p.readError, result: null as PdfDiagnosis | null, pass: false, near: false }
        }
        const result = diagnosePdfPage(p.widthIn, p.heightIn, geometry)
        return { pageNumber: p.pageNumber, idx, boxRead: p.boxRead, readError: undefined, result, pass: result.exactMatch, near: result.nearMatch }
      })
    : []

  const imgBatchDiagnostics = !pdfBook
    ? batch.map((page, idx) => {
        const result = diagnose(page.image.naturalWidth, page.image.naturalHeight, geometry)
        return { page, idx, result, pass: result.enoughPixels && result.matchesShape }
      })
    : []

  const totalChecked = pdfBook ? pdfBatchDiagnostics.length : imgBatchDiagnostics.length
  const nearCount = pdfBook ? pdfBatchDiagnostics.filter(item => item.near).length : 0
  const failedReadCount = pdfBook ? pdfBatchDiagnostics.filter(item => Boolean(item.readError)).length : 0
  const mismatchCount = pdfBook
    ? pdfBatchDiagnostics.filter(item => !item.pass && !item.near && !item.readError).length
    : imgBatchDiagnostics.filter(item => !item.pass).length
  const flaggedCount = nearCount + mismatchCount + failedReadCount

  // Unified cross-layer issue summary so page-size, print-box, font, and low-PPI issues are NEVER split across hidden sections.
  type ActionableIssue = {
    key: string
    pageNumber: number
    idx: number
    severity: 'error' | 'warn'
    label: string
    chipTag: string
  }
  const boxByPageMap = new Map<number, PageBoxInspection>()
  if (boxReport) {
    for (const bp of boxReport.pages) boxByPageMap.set(bp.pageNumber, bp)
  }
  const deepByPageMap = new Map<number, PageDeepAudit>()
  if (deepReport) {
    for (const dp of deepReport.pages) deepByPageMap.set(dp.pageNumber, dp)
  }

  const actionableIssues: ActionableIssue[] = []
  const pageExtraIssueTag = new Map<number, { severity: 'error' | 'warn'; tag: string }>()
  if (pdfBook) {
    for (const item of pdfBatchDiagnostics) {
      const pNum = item.pageNumber
      if (item.readError) {
        actionableIssues.push({
          key: `read-${pNum}`,
          pageNumber: pNum,
          idx: item.idx,
          severity: 'error',
          label: `Page ${pNum} could not be read (${item.readError}).`,
          chipTag: '! Read err',
        })
      } else if (item.result && !item.pass) {
        const d = item.result
        const desc = d.missingBleed
          ? `Page ${pNum} is missing 0.125″ outer bleed (${fmtIn(d.widthIn)}″ × ${fmtIn(d.heightIn)}″ vs ${fmtIn(geometry.width)}″ × ${fmtIn(geometry.height)}″).`
          : d.looksLikeSpread
            ? `Page ${pNum} looks like a 2-page spread (${fmtIn(d.widthIn)}″ × ${fmtIn(d.heightIn)}″) — KDP expects single pages.`
            : Math.abs(d.widthDelta) >= Math.abs(d.heightDelta)
              ? `Page ${pNum} is ${fmtDelta(d.widthDelta)} ${d.widthDelta > 0 ? 'wider' : 'narrower'} than target (${fmtIn(d.widthIn)}″ × ${fmtIn(d.heightIn)}″).`
              : `Page ${pNum} is ${fmtDelta(d.heightDelta)} ${d.heightDelta > 0 ? 'taller' : 'shorter'} than target (${fmtIn(d.widthIn)}″ × ${fmtIn(d.heightIn)}″).`
        actionableIssues.push({
          key: `size-${pNum}`,
          pageNumber: pNum,
          idx: item.idx,
          severity: d.nearMatch ? 'warn' : 'error',
          label: desc,
          chipTag: pdfFlagLabel(d),
        })
      }
      const bp = boxByPageMap.get(pNum)
      if (bp && bp.severity !== 'ok') {
        const isErr = bp.severity === 'error'
        actionableIssues.push({
          key: `box-${pNum}`,
          pageNumber: pNum,
          idx: item.idx,
          severity: isErr ? 'error' : 'warn',
          label: isErr
            ? `Page ${pNum} has a PDF page-box error (${bp.flags.join(', ')}).`
            : `Page ${pNum} has a larger MediaBox (${bp.mediaBox.widthIn}×${bp.mediaBox.heightIn}″) hidden behind CropBox.`,
          chipTag: isErr ? '! Box err' : '~ Hidden box',
        })
        if (!pageExtraIssueTag.has(pNum) || isErr) {
          pageExtraIssueTag.set(pNum, { severity: isErr ? 'error' : 'warn', tag: isErr ? '! Box err' : '~ Hidden box' })
        }
      }
      const dp = deepByPageMap.get(pNum)
      if (dp) {
        if (dp.lowPpiCount > 0 && dp.minRasterPpi !== null) {
          const worst = dp.imagePlacements.find(img => img.below300)
          const sizeNote = worst && worst.printedWidthIn !== null && worst.printedHeightIn !== null
            ? ` at ${fmtIn(worst.printedWidthIn)}″ × ${fmtIn(worst.printedHeightIn)}″`
            : ''
          actionableIssues.push({
            key: `ppi-${pNum}`,
            pageNumber: pNum,
            idx: item.idx,
            severity: 'error',
            label: `Page ${pNum} has a ${dp.minRasterPpi} PPI image${sizeNote} — use a higher-resolution image or print it smaller.`,
            chipTag: `! ${dp.minRasterPpi} PPI`,
          })
          pageExtraIssueTag.set(pNum, { severity: 'error', tag: `! ${dp.minRasterPpi} PPI` })
        }
        if (dp.unembeddedFontsUsed.length > 0) {
          actionableIssues.push({
            key: `font-${pNum}`,
            pageNumber: pNum,
            idx: item.idx,
            severity: 'error',
            label: `Page ${pNum} draws unembedded font ${dp.unembeddedFontsUsed.join(', ')} — embed fonts before uploading to KDP.`,
            chipTag: '! Font',
          })
          if (!pageExtraIssueTag.has(pNum)) {
            pageExtraIssueTag.set(pNum, { severity: 'error', tag: '! Font' })
          }
        }
        if (dp.structure.transparencyUsed) {
          actionableIssues.push({
            key: `transp-${pNum}`,
            pageNumber: pNum,
            idx: item.idx,
            severity: 'warn',
            label: `Page ${pNum} uses painted transparency — flatten transparency effects in your source file before uploading to KDP.`,
            chipTag: '~ Transparency',
          })
          if (!pageExtraIssueTag.has(pNum)) {
            pageExtraIssueTag.set(pNum, { severity: 'warn', tag: '~ Transparency' })
          }
        } else if (dp.structure.transparencyGroupInvoked) {
          actionableIssues.push({
            key: `transp-grp-${pNum}`,
            pageNumber: pNum,
            idx: item.idx,
            severity: 'warn',
            label: `Page ${pNum} invokes a transparency group — verify flattened output before uploading to KDP.`,
            chipTag: '~ Transp. group',
          })
          if (!pageExtraIssueTag.has(pNum)) {
            pageExtraIssueTag.set(pNum, { severity: 'warn', tag: '~ Transp. group' })
          }
        }
        if (dp.structure.annotations.total > 0) {
          const subtypes = Object.keys(dp.structure.annotations.bySubtype)
          actionableIssues.push({
            key: `annot-${pNum}`,
            pageNumber: pNum,
            idx: item.idx,
            severity: 'warn',
            label: `Page ${pNum} has ${dp.structure.annotations.total} annotation${dp.structure.annotations.total === 1 ? '' : 's'}${subtypes.length > 0 ? ` (${subtypes.join(', ')})` : ''} — KDP G202145060 asks to remove comments/annotations.`,
            chipTag: '~ Annot',
          })
          if (!pageExtraIssueTag.has(pNum)) {
            pageExtraIssueTag.set(pNum, { severity: 'warn', tag: '~ Annot' })
          }
        }
      }
    }
  }

  const matchedRecipeIds: FixRecipeId[] = []
  if (pdfBook) {
    if (mismatchCount > 0 || nearCount > 0) matchedRecipeIds.push('bleed-size')
    if (boxReport && boxReport.pages.some(p => p.severity !== 'ok')) matchedRecipeIds.push('crop-marks-box')
    if (deepReport) {
      if (deepReport.fonts.some(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length > 0)) {
        matchedRecipeIds.push('embed-fonts')
      }
      if (deepReport.lowPpiPlacements.length > 0) {
        matchedRecipeIds.push('low-ppi')
      }
      const ds = deepReport.structure
      if (
        ds.encryption === 'encrypted' ||
        ds.outlineCount > 0 ||
        ds.annotationTotal > 0 ||
        ds.acroFormFieldCount > 0 ||
        ds.xfa !== 'none' ||
        ds.ocgUsedPages.length > 0 ||
        ds.ocgAnnotPages.length > 0 ||
        ds.transparencyUsedPages.length > 0 ||
        ds.transparencyGroupInvokedPages.length > 0
      ) {
        matchedRecipeIds.push('transparency-structure')
      }
    }
  }
  const matchedRecipeKey = matchedRecipeIds.join(',')

  const unifiedFlaggedPages = new Set(actionableIssues.map(a => a.pageNumber))
  const unifiedIssuePageCount = pdfBook ? unifiedFlaggedPages.size : flaggedCount
  const firstActionableIssue = actionableIssues[0] ?? null

  const visiblePdfBatch = flaggedOnly && unifiedIssuePageCount > 0
    ? pdfBatchDiagnostics.filter(i => unifiedFlaggedPages.has(i.pageNumber))
    : pdfBatchDiagnostics
  const visibleImgBatch = flaggedOnly && flaggedCount > 0 ? imgBatchDiagnostics.filter(i => !i.pass) : imgBatchDiagnostics

  useEffect(() => {
    if (!preset) return
    const nextBinding = preset.binding ?? 'paperback'
    setBinding(nextBinding)
    if (nextBinding === 'hardcover') {
      const nextHc = hardcoverTrims.find(t => t.id === preset.trimId) ?? hardcoverTrims[1]
      setHcTrim(nextHc)
      if (!pdfRef.current && (pages < 76 || pages > 550)) {
        setPages(100)
        setPageText('100')
      }
    } else {
      const nextTrim = trims.find(t => t.id === preset.trimId)
      if (nextTrim) setTrim(nextTrim)
      setView(preset.view)
      setBleed(true)
    }
    setError('')
    setExportStatus('')
  }, [preset])

  useEffect(() => {
    if (sampleReadyToLoad) return
    const node = sectionRef.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      setSampleReadyToLoad(true)
      return
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        setSampleReadyToLoad(true)
        observer.disconnect()
      }
    }, { rootMargin: '40px 0px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [sampleReadyToLoad])

  useEffect(() => {
    if (!sampleReadyToLoad) return
    let current = true
    const image = new Image()
    setPending(true)
    image.onload = () => {
      if (!current) return
      setSampleArt({
        source: image,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        name: 'Sample illustration',
        sample: true,
      })
      setPending(false)
    }
    image.onerror = () => {
      if (!current) return
      setError('Sample preview could not be loaded.')
      setPending(false)
    }
    image.src = sampleUrl
    return () => { current = false }
  }, [sampleReadyToLoad])

  useEffect(() => { batchRef.current = batch }, [batch])
  useEffect(() => { pdfRef.current = pdfBook }, [pdfBook])

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort()
      boxAbortRef.current?.abort()
      deepAbortRef.current?.abort()
      batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
      void pdfRef.current?.destroy()
    }
  }, [])

  useEffect(() => {
    if (!pdfBook || !activePdfMeta || activePdfMeta.readError) {
      setPdfCanvas(null)
      return
    }
    let cancelled = false
    setPending(true)
    void pdfBook.renderPage(activePdfMeta.pageNumber).then(rendered => {
      if (cancelled) return
      setPdfCanvas(rendered)
      setPending(false)
    }).catch(() => {
      if (cancelled) return
      setError(`Could not render PDF page ${activePdfMeta.pageNumber}.`)
      setPending(false)
    })
    return () => { cancelled = true }
  }, [pdfBook, activePdfMeta?.pageNumber, activePdfMeta?.readError])

  useEffect(() => {
    if (unifiedIssuePageCount === 0 && flaggedOnly) setFlaggedOnly(false)
  }, [unifiedIssuePageCount, flaggedOnly])

  useEffect(() => {
    if (!pdfBook || htmlExporterRef.current) return
    let cancelled = false
    void import('./htmlReportExporter').then(mod => {
      htmlExporterRef.current = mod
      if (!cancelled) setHtmlReportReady(true)
    }).catch(() => {
      // Offline or transient failure: click handler will retry dynamically
    })
    return () => { cancelled = true }
  }, [pdfBook])

  useEffect(() => {
    if (!matchedRecipeKey) {
      setFixRecipes([])
      return
    }
    let cancelled = false
    const ids = matchedRecipeKey.split(',') as FixRecipeId[]
    void import('./fixRecipes').then(mod => {
      if (!cancelled) setFixRecipes(mod.matchFixRecipes(ids, import.meta.env.BASE_URL))
    }).catch(() => {
      if (!cancelled) setFixRecipes([])
    })
    return () => { cancelled = true }
  }, [matchedRecipeKey])

  useEffect(() => {
    if (!pageValidation.valid && sharePreviewOpen) setSharePreviewOpen(false)
  }, [pageValidation.valid, sharePreviewOpen])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const currentGeometry = pageGeometry(activeTrim, bleed, effectiveView, pages, activePaper, binding, effectiveDirection)
    const overlay = showBoxOverlay ? activeBoxMeta : null
    const redraw = () => paintSheet(canvas, artwork, currentGeometry, guides, overlay)
    redraw()
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [artwork, activeTrim, bleed, effectiveView, pages, activePaper, binding, effectiveDirection, guides, zoom, activeBoxMeta, showBoxOverlay])

  function switchBinding(nextBinding: BindingType) {
    if (nextBinding === binding) return
    setBinding(nextBinding)
    setError('')
    setExportStatus('')
    setSharePreviewOpen(false)
    setExportMenuOpen(false)
    if (nextBinding === 'hardcover' && !pdfBook && (pages < 76 || pages > 550)) {
      setPages(100)
      setPageText('100')
    }
  }

  async function chooseFiles(list?: FileList | File[]) {
    const raw = list ? Array.from(list) : []
    if (raw.length === 0) return

    sampleSessionRef.current += 1
    exportSessionRef.current += 1
    setSamplePdfActive(false)
    setSamplePdfLoading(false)

    const pdfCandidate = raw.find(isPdfFile)
    if (pdfCandidate) {
      scanAbortRef.current?.abort()
      boxAbortRef.current?.abort()
      deepAbortRef.current?.abort()
      const controller = new AbortController()
      scanAbortRef.current = controller
      setPending(true)
      setScanProgress({ done: 0, total: 0 })
      setBoxReport(null)
      setBoxProgress(null)
      setBoxError('')
      setDeepReport(null)
      setDeepProgress(null)
      setDeepError('')
      setEngineLoadError('')
      setRetryPdfFile(null)
      setError('')
      setExportStatus('')
      setSharePreviewOpen(false)
      try {
        const loaded = await loadPdfBook(pdfCandidate, {
          maxPages: maxPdfPages,
          signal: controller.signal,
          onProgress: (done, total) => setScanProgress({ done, total }),
        })
        setEngineReady(isPdfEngineReady())
        batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
        setBatch([])
        await pdfRef.current?.destroy()
        setPdfBook(loaded)
        setPdfCanvas(null)
        let nextPages = pages
        const isCoverMode = binding === 'hardcover' || view === 'cover'
        if (!isCoverMode) {
          // Always reflect the actual manuscript page count so out-of-range PDFs trigger KDP binding checks instead of keeping a stale setting.
          nextPages = loaded.totalPages
          setPages(nextPages)
          setPageText(String(nextPages))
        }
        const checkView: PageView = isCoverMode ? 'cover' : view
        const checkGeom = pageGeometry(activeTrim, bleed, checkView, nextPages, activePaper, binding, effectiveDirection)
        const firstFlagged = loaded.pages.findIndex(p => Boolean(p.readError) || !diagnosePdfPage(p.widthIn, p.heightIn, checkGeom).exactMatch)
        setActiveIndex(firstFlagged >= 0 ? firstFlagged : 0)
        setFlaggedOnly(false)
        setZoom(1)
        setPending(false)
      } catch (err) {
        setPending(false)
        if (err instanceof PdfEngineLoadError) {
          setEngineReady(false)
          setEngineLoadError(err.message)
          setRetryPdfFile(pdfCandidate)
        } else {
          setError('Could not read this PDF. Make sure it is not password-protected or corrupted.')
        }
      } finally {
        if (scanAbortRef.current === controller) scanAbortRef.current = null
        setScanProgress(null)
      }
      return
    }

    const supported = raw
      .filter(f => imageTypes.includes(f.type))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    if (supported.length === 0) {
      setError('Choose a PDF manuscript or PNG, JPEG, or WebP images.')
      return
    }
    const capped = supported.slice(0, maxImageBatch)
    setPending(true)
    setError('')
    setExportStatus('')
    setSharePreviewOpen(false)
    setExportMenuOpen(false)
    const loaded = (await Promise.all(capped.map((f, i) => loadImageFile(f, i)))).filter((p): p is BatchPage => p !== null)
    setPending(false)
    if (loaded.length === 0) {
      setError('These images could not be opened. Try another PDF, PNG, JPEG, or WebP file.')
      return
    }
    await pdfRef.current?.destroy()
    setPdfBook(null)
    setPdfCanvas(null)
    batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
    setBatch(loaded)
    const firstFlagged = loaded.findIndex(item => {
      const check = diagnose(item.image.naturalWidth, item.image.naturalHeight, geometry)
      return !check.enoughPixels || !check.matchesShape
    })
    setActiveIndex(firstFlagged >= 0 ? firstFlagged : 0)
    setFlaggedOnly(false)
    setZoom(1)
    if (supported.length > maxImageBatch) {
      setError(`Loaded first ${maxImageBatch} of ${supported.length} images to keep browser memory fast (${supported.length - maxImageBatch} not inspected).`)
    } else if (supported.length < raw.length) {
      setError(`Skipped ${raw.length - supported.length} unsupported file(s). Supported: PDF, PNG, JPEG, WebP.`)
    }
  }

  function dropFiles(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    void chooseFiles(event.dataTransfer.files)
  }

  async function trySamplePdf() {
    const session = ++sampleSessionRef.current
    exportSessionRef.current += 1
    scanAbortRef.current?.abort()
    boxAbortRef.current?.abort()
    deepAbortRef.current?.abort()

    const scanCtrl = new AbortController()
    scanAbortRef.current = scanCtrl

    setSamplePdfLoading(true)
    setPending(true)
    setScanProgress({ done: 0, total: 0 })
    setBoxReport(null)
    setBoxProgress(null)
    setBoxError('')
    setDeepReport(null)
    setDeepProgress(null)
    setDeepError('')
    setEngineLoadError('')
    setRetryPdfFile(null)
    setError('')
    setExportStatus('')
    setSharePreviewOpen(false)
    setExportMenuOpen(false)

    // Align preset explicitly to 8.5"x8.5" Paperback LTR Single Page With Bleed (32p valid preview setup)
    const demoTrim = trims[0]
    const demoPaper = paperStocks[0]
    setBinding('paperback')
    setDirection('ltr')
    setTrim(demoTrim)
    setPaper(demoPaper)
    setBleed(true)
    setView('right')
    setPages(32)
    setPageText('32')

    try {
      const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
      const res = await fetch(`${base}sample-kdp-preflight.pdf`, { signal: scanCtrl.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      if (sampleSessionRef.current !== session || scanCtrl.signal.aborted) return
      const sampleFile = new File([blob], 'sample-kdp-preflight.pdf', { type: 'application/pdf' })

      const loaded = await loadPdfBook(sampleFile, {
        maxPages: maxPdfPages,
        signal: scanCtrl.signal,
        onProgress: (done, total) => {
          if (sampleSessionRef.current === session) setScanProgress({ done, total })
        },
      })
      if (sampleSessionRef.current !== session || scanCtrl.signal.aborted) {
        void loaded.destroy()
        return
      }
      setEngineReady(isPdfEngineReady())
      batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
      setBatch([])
      await pdfRef.current?.destroy()
      setPdfBook(loaded)
      setPdfCanvas(null)
      setSamplePdfActive(true)
      const demoGeom = pageGeometry(demoTrim, true, 'right', 32, demoPaper, 'paperback', 'ltr')
      const firstFlagged = loaded.pages.findIndex(p => Boolean(p.readError) || !diagnosePdfPage(p.widthIn, p.heightIn, demoGeom).exactMatch)
      setActiveIndex(firstFlagged >= 0 ? firstFlagged : 0)
      setFlaggedOnly(false)
      setZoom(1)
      setPending(false)
      setSamplePdfLoading(false)
      if (scanAbortRef.current === scanCtrl) scanAbortRef.current = null
      setScanProgress(null)

      // Automatically run Layer 2 (Print boxes) and Layer 3 (Fonts, PPI & Structure) on the exact same File
      const boxCtrl = new AbortController()
      const deepCtrl = new AbortController()
      boxAbortRef.current = boxCtrl
      deepAbortRef.current = deepCtrl
      setBoxProgress({ done: 0, total: loaded.totalPages })
      setDeepProgress({ done: 0, total: loaded.totalPages })

      const boxTask = inspectPdfPrintBoxes(sampleFile, {
        maxPages: maxPdfPages,
        signal: boxCtrl.signal,
        onProgress: (done, total) => {
          if (sampleSessionRef.current === session) setBoxProgress({ done, total })
        },
      }).then(report => {
        if (sampleSessionRef.current === session && !boxCtrl.signal.aborted) {
          setBoxReport(report)
          setShowBoxOverlay(true)
        }
      }).catch(err => {
        if (sampleSessionRef.current === session && !boxCtrl.signal.aborted) {
          setBoxError(err instanceof Error ? err.message : 'Could not inspect sample PDF page boxes.')
        }
      }).finally(() => {
        if (boxAbortRef.current === boxCtrl) boxAbortRef.current = null
        if (sampleSessionRef.current === session) setBoxProgress(null)
      })

      const deepTask = inspectPdfFontsAndImages(sampleFile, {
        maxPages: maxPdfPages,
        signal: deepCtrl.signal,
        onProgress: (done, total) => {
          if (sampleSessionRef.current === session) setDeepProgress({ done, total })
        },
      }).then(report => {
        if (sampleSessionRef.current === session && !deepCtrl.signal.aborted) {
          setDeepReport(report)
        }
      }).catch(err => {
        if (sampleSessionRef.current === session && !deepCtrl.signal.aborted) {
          setDeepError(err instanceof Error ? err.message : 'Could not inspect sample PDF fonts and images.')
        }
      }).finally(() => {
        if (deepAbortRef.current === deepCtrl) deepAbortRef.current = null
        if (sampleSessionRef.current === session) setDeepProgress(null)
      })

      await Promise.all([boxTask, deepTask])
    } catch (err) {
      if (sampleSessionRef.current !== session || scanCtrl.signal.aborted) return
      setPending(false)
      setSamplePdfLoading(false)
      if (err instanceof PdfEngineLoadError) {
        setEngineReady(false)
        setEngineLoadError(err.message)
      } else {
        setError('Could not load the built-in 4-page sample PDF. Drop your own PDF or retry.')
      }
    } finally {
      if (scanAbortRef.current === scanCtrl) scanAbortRef.current = null
      if (sampleSessionRef.current === session) {
        setScanProgress(null)
        setSamplePdfLoading(false)
      }
    }
  }

  function loadSample() {
    sampleSessionRef.current += 1
    exportSessionRef.current += 1
    decoderVersionRef.current += 1
    setSamplePdfActive(false)
    setSamplePdfLoading(false)
    setPending(false)
    scanAbortRef.current?.abort()
    boxAbortRef.current?.abort()
    deepAbortRef.current?.abort()
    setScanProgress(null)
    setBoxProgress(null)
    setBoxReport(null)
    setBoxError('')
    setDeepProgress(null)
    setDeepReport(null)
    setDeepError('')
    setEngineLoadError('')
    setRetryPdfFile(null)
    setDecoderText('')
    setDecoderResult(null)
    setDecoderStatus('')
    batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
    void pdfRef.current?.destroy()
    setPdfBook(null)
    setPdfCanvas(null)
    setBatch([])
    setActiveIndex(0)
    setFlaggedOnly(false)
    setSharePreviewOpen(false)
    setExportMenuOpen(false)
    setZoom(1)
    setBinding('paperback')
    setDirection('ltr')
    setTrim(trims[0])
    setHcTrim(hardcoverTrims[1])
    setPaper(paperStocks[0])
    setHcPaper(hardcoverPaperStocks[0])
    setBleed(true)
    setView('right')
    setPages(32)
    setPageText('32')
    setGuides({ trim: true, safe: true, gutter: true })
    setError('')
    setExportStatus('')
    stageRef.current?.scrollTo(0, 0)
  }

  async function runRejectionDecode(inputText?: string) {
    const raw = inputText ?? decoderText
    const version = ++decoderVersionRef.current
    if (!raw.trim()) {
      setDecoderResult(null)
      setDecoderStatus('')
      return
    }
    setDecoderLoading(true)
    setDecoderStatus('')
    try {
      const mod = await import('./rejectionDecoder')
      if (decoderVersionRef.current !== version) return
      const res = mod.decodeKdpRejectionText(raw, import.meta.env.BASE_URL)
      setDecoderResult(res)
    } finally {
      if (decoderVersionRef.current === version) setDecoderLoading(false)
    }
  }

  async function loadSampleRejectionEmail() {
    const version = ++decoderVersionRef.current
    setDecoderLoading(true)
    setDecoderStatus('')
    try {
      const mod = await import('./rejectionDecoder')
      if (decoderVersionRef.current !== version) return
      setDecoderText(mod.SAMPLE_REJECTION_EMAIL)
      setDecoderResult(mod.decodeKdpRejectionText(mod.SAMPLE_REJECTION_EMAIL, import.meta.env.BASE_URL))
    } finally {
      if (decoderVersionRef.current === version) setDecoderLoading(false)
    }
  }

  function applyDecodedPreset(presetToApply: DecodedPreset) {
    const targetBinding = presetToApply.binding ?? binding
    if (presetToApply.binding) setBinding(presetToApply.binding)
    if (targetBinding === 'hardcover') {
      if (presetToApply.trimId) {
        const hc = hardcoverTrims.find(t => t.id === presetToApply.trimId)
        if (hc) setHcTrim(hc)
      }
      setView('cover')
    } else {
      if (presetToApply.trimId) {
        const pb = trims.find(t => t.id === presetToApply.trimId)
        if (pb) setTrim(pb)
      }
      if (presetToApply.view) setView(presetToApply.view)
      if (typeof presetToApply.bleed === 'boolean') setBleed(presetToApply.bleed)
    }
    if (typeof presetToApply.pages === 'number' && !pdfBook) {
      const clamped = targetBinding === 'hardcover'
        ? Math.min(550, Math.max(76, presetToApply.pages))
        : Math.min(828, Math.max(24, presetToApply.pages))
      setPages(clamped)
      setPageText(String(clamped))
    }
    setDecoderStatus(`Applied preset: ${presetToApply.summary}`)
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function cancelPdfScan() {
    setScanProgress(prev => prev ? { ...prev, cancelling: true } : prev)
    scanAbortRef.current?.abort()
  }

  function cancelBoxScan() {
    setBoxProgress(prev => prev ? { ...prev, cancelling: true } : prev)
    boxAbortRef.current?.abort()
  }

  function cancelDeepScan() {
    setDeepProgress(prev => prev ? { ...prev, cancelling: true } : prev)
    deepAbortRef.current?.abort()
  }

  async function runDeepFontImageAudit() {
    if (!pdfBook) return
    deepAbortRef.current?.abort()
    const controller = new AbortController()
    deepAbortRef.current = controller
    setDeepError('')
    setDeepProgress({ done: 0, total: Math.min(pdfBook.totalPages, maxPdfPages) })
    try {
      const report = await inspectPdfFontsAndImages(pdfBook.sourceFile, {
        maxPages: maxPdfPages,
        signal: controller.signal,
        onProgress: (done, total) => setDeepProgress({ done, total }),
      })
      setDeepReport(report)
    } catch (err) {
      if (err instanceof BoxInspectorLoadError) {
        setDeepError(err.message)
      } else {
        setDeepError(err instanceof Error ? err.message : 'Could not inspect PDF fonts and embedded images.')
      }
    } finally {
      if (deepAbortRef.current === controller) deepAbortRef.current = null
      setDeepProgress(null)
    }
  }

  async function runDeepBoxInspection() {
    if (!pdfBook) return
    boxAbortRef.current?.abort()
    const controller = new AbortController()
    boxAbortRef.current = controller
    setBoxError('')
    setBoxProgress({ done: 0, total: Math.min(pdfBook.totalPages, maxPdfPages) })
    try {
      const report = await inspectPdfPrintBoxes(pdfBook.sourceFile, {
        maxPages: maxPdfPages,
        signal: controller.signal,
        onProgress: (done, total) => setBoxProgress({ done, total }),
      })
      setBoxReport(report)
      setShowBoxOverlay(true)
    } catch (err) {
      if (err instanceof BoxInspectorLoadError) {
        setBoxError(err.message)
      } else {
        setBoxError(err instanceof Error ? err.message : 'Could not inspect raw PDF page-box dictionaries.')
      }
    } finally {
      if (boxAbortRef.current === controller) boxAbortRef.current = null
      setBoxProgress(null)
    }
  }

  function currentBindingEligibilityLabel() {
    if (coverMultiPageWarning && pdfBook) {
      return `Invalid cover file (${pdfBook.totalPages}p; KDP requires 1 continuous spread)`
    }
    if (!pageValidation.valid) {
      return `Out of range (${pages}p; allowed ${pageValidation.min}-${pageValidation.max}p)`
    }
    if (interiorPageCountDrift && pdfBook) {
      return `Valid manual setting (${pages}p within ${pageValidation.min}-${pageValidation.max}p; PDF has ${pdfBook.totalPages}p)`
    }
    return `Valid (${pages}p within ${pageValidation.min}-${pageValidation.max}p)`
  }

  async function downloadHtmlReport() {
    if (!pdfBook) return
    const session = exportSessionRef.current
    const boxByPage = new Map<number, PageBoxInspection>()
    if (boxReport) {
      for (const bp of boxReport.pages) boxByPage.set(bp.pageNumber, bp)
    }
    const deepByPage = new Map<number, PageDeepAudit>()
    if (deepReport) {
      for (const dp of deepReport.pages) deepByPage.set(dp.pageNumber, dp)
    }

    let exactCount = 0
    let nearCount = 0
    let mismatchCount = 0
    let readErrorCount = 0
    let boxWarnPages = 0
    let boxInfoPages = 0
    const flaggedPages: FlaggedPageSnapshot[] = []

    for (const item of pdfBatchDiagnostics) {
      const bp = boxByPage.get(item.pageNumber) ?? null
      const dp = deepByPage.get(item.pageNumber) ?? null

      let sizeStatus: FlaggedPageSnapshot['sizeStatus'] = 'READ_ERROR'
      let sizeCode: FlaggedPageSnapshot['sizeCode'] = 'READ_ERROR'
      if (item.readError || !item.result) {
        readErrorCount += 1
      } else if (item.result.exactMatch) {
        sizeStatus = 'EXACT'
        sizeCode = 'EXACT'
        exactCount += 1
      } else if (item.result.nearMatch) {
        sizeStatus = 'NEAR'
        sizeCode = 'NEAR'
        nearCount += 1
      } else {
        sizeStatus = 'MISMATCH'
        mismatchCount += 1
        sizeCode = item.result.missingBleed
          ? 'MISSING_BLEED'
          : item.result.looksLikeSpread
            ? 'SPREAD'
            : item.result.rotated
              ? 'ROTATED'
              : 'DIMENSION_DIFF'
      }

      const boxSeverity: FlaggedPageSnapshot['boxSeverity'] = !bp
        ? 'NOT_RUN'
        : bp.severity === 'error'
          ? 'WARN'
          : bp.severity === 'advisory'
            ? 'INFO'
            : 'OK'
      if (boxSeverity === 'WARN') boxWarnPages += 1
      else if (boxSeverity === 'INFO') boxInfoPages += 1

      const unembeddedDrawnCount = dp ? dp.unembeddedFontsUsed.length : 0
      const lowPpiCount = dp ? dp.lowPpiCount : 0
      const transparencyUsed = Boolean(dp && (dp.structure.transparencyUsed || dp.structure.transparencyGroupInvoked))
      const transparencyState: FlaggedPageSnapshot['transparencyState'] = !dp
        ? 'NOT_RUN'
        : transparencyUsed
          ? 'USED'
          : dp.structure.transparencyDeclared
            ? 'DECLARED_ONLY'
            : 'NONE'
      const annotationCount = dp ? dp.structure.annotations.total : 0

      const pageFlagged =
        sizeStatus !== 'EXACT' ||
        boxSeverity === 'WARN' ||
        boxSeverity === 'INFO' ||
        unembeddedDrawnCount > 0 ||
        lowPpiCount > 0 ||
        transparencyUsed ||
        annotationCount > 0

      if (pageFlagged) {
        flaggedPages.push({
          pageNumber: item.pageNumber,
          measuredWidthIn: item.result ? item.result.widthIn : null,
          measuredHeightIn: item.result ? item.result.heightIn : null,
          widthDeltaIn: item.result ? item.result.widthDelta : null,
          heightDeltaIn: item.result ? item.result.heightDelta : null,
          sizeStatus,
          sizeCode,
          boxSeverity,
          boxFlags: bp ? [...bp.flags] : [],
          unembeddedDrawnCount,
          lowPpiCount,
          minPpi: dp ? dp.minRasterPpi : null,
          transparencyState,
          annotationCount,
        })
      }
    }

    const l1State: LayerRunState = pdfBook.partial ? 'PARTIAL' : pdfBook.uncheckedPages > 0 ? 'CAPPED' : 'COMPLETE'
    const l2State: LayerRunState = !boxReport
      ? 'NOT_RUN'
      : boxReport.partial
        ? 'PARTIAL'
        : boxReport.uncheckedPages > 0
          ? 'CAPPED'
          : 'COMPLETE'
    const l3State: LayerRunState = !deepReport
      ? 'NOT_RUN'
      : deepReport.partial
        ? 'PARTIAL'
        : deepReport.uncheckedPages > 0
          ? 'CAPPED'
          : 'COMPLETE'

    let minOverallPpi: number | null = null
    if (deepReport) {
      for (const p of deepReport.pages) {
        if (p.minRasterPpi !== null && (minOverallPpi === null || p.minRasterPpi < minOverallPpi)) {
          minOverallPpi = p.minRasterPpi
        }
      }
    }

    const transparencyPageSet = new Set<number>()
    if (deepReport) {
      for (const p of deepReport.structure.transparencyUsedPages) transparencyPageSet.add(p)
      for (const p of deepReport.structure.transparencyGroupInvokedPages) transparencyPageSet.add(p)
    }

    const reportPageRange = pageRangeFor(activeTrim, activePaper, 'cover', binding)
    const reportBindingValid = Number.isInteger(pages) && pages >= reportPageRange.min && pages <= reportPageRange.max

    const snapshot: HtmlReportSnapshot = {
      generatedDate: new Date().toISOString().slice(0, 10),
      sampleExcerpt: samplePdfActive,
      setup: {
        binding: binding === 'hardcover' ? 'Case Laminate Hardcover' : 'Paperback',
        trimLabel: activeTrim.label,
        direction: effectiveDirection === 'rtl' ? 'RTL' : 'LTR',
        viewLabel: effectiveView === 'cover' ? 'Full Wrap Cover' : effectiveView === 'spread' ? '2-Page Spread' : 'Single Page Interior',
        bleedLabel: effectiveView === 'cover' ? 'Cover Wrap' : bleed ? 'With Bleed' : 'No Bleed',
        paperLabel: activePaper.label,
        expectedWidthIn: geometry.width,
        expectedHeightIn: geometry.height,
        targetPxWidth: geometry.targetWidth,
        targetPxHeight: geometry.targetHeight,
        configuredPages: pages,
        bindingValid: reportBindingValid,
        bindingRangeMin: reportPageRange.min,
        bindingRangeMax: reportPageRange.max,
        coverMultiPageWarning,
      },
      layer1: {
        state: l1State,
        inspectedPages: pdfBook.inspectedPages,
        totalPages: pdfBook.totalPages,
        uncheckedPages: pdfBook.uncheckedPages,
        failedPageCount: pdfBook.failedPages.length,
        exactCount,
        nearCount,
        mismatchCount,
        readErrorCount,
      },
      layer2: {
        state: l2State,
        inspectedPages: boxReport ? boxReport.inspectedPages : 0,
        uncheckedPages: boxReport ? boxReport.uncheckedPages : 0,
        warnPageCount: boxWarnPages,
        infoPageCount: boxInfoPages,
      },
      layer3: {
        state: l3State,
        inspectedPages: deepReport ? deepReport.inspectedPages : 0,
        uncheckedPages: deepReport ? deepReport.uncheckedPages : 0,
        hasCoverageGaps: deepReport ? deepReport.hasCoverageGaps : false,
        unembeddedDrawnFonts: deepReport ? deepReport.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length > 0).length : 0,
        unembeddedSelectedOnlyFonts: deepReport ? deepReport.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length === 0 && f.selectedOnlyPages.length > 0).length : 0,
        unembeddedDeclaredOnlyFonts: deepReport ? deepReport.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length === 0 && f.selectedOnlyPages.length === 0 && f.declaredOnlyPages.length > 0).length : 0,
        totalRasterPlacements: deepReport ? deepReport.totalRasterPlacements : 0,
        totalMaskPlacements: deepReport ? deepReport.totalMaskPlacements : 0,
        lowPpiCount: deepReport ? deepReport.lowPpiPlacements.length : 0,
        minRasterPpi: minOverallPpi,
        transparencyPages: transparencyPageSet.size,
        ocgLayerCount: deepReport ? deepReport.structure.ocgDeclaredCount : 0,
        bookmarkCount: deepReport ? deepReport.structure.outlineCount : 0,
        annotationTotal: deepReport ? deepReport.structure.annotationTotal : 0,
        encryptedDetected: deepReport ? deepReport.structure.encryption === 'encrypted' : false,
      },
      flaggedPages,
      matchedRecipeIds: matchedRecipeKey ? (matchedRecipeKey.split(',') as FixRecipeId[]) : [],
    }

    try {
      const mod = htmlExporterRef.current ?? (await import('./htmlReportExporter'))
      htmlExporterRef.current = mod
      setHtmlReportReady(true)
      if (exportSessionRef.current !== session) return
      const html = mod.buildOfflineHtmlReport(snapshot)
      const dirSuffix = effectiveDirection === 'rtl' ? '-rtl' : ''
      const partialSuffix = pdfBook.partial ? '-partial' : ''
      const filename = `kdp-preflight-report-${activeTrim.width}x${activeTrim.height}-${pages}p${dirSuffix}${partialSuffix}.html`
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
      triggerBlobDownload(blob, filename, name =>
        setExportStatus(`Saved standalone offline HTML/Print report (${flaggedPages.length} flagged · zero scripts/filenames): ${name}`),
      )
    } catch {
      if (exportSessionRef.current === session) {
        setError('Could not load the offline HTML report module. Retry while online once, or use CSV/TXT export.')
      }
    }
  }

  function downloadLocalReport(format: 'csv' | 'txt') {
    if (pdfBook) {
      const boxByPage = new Map<number, PageBoxInspection>()
      if (boxReport) {
        for (const bp of boxReport.pages) boxByPage.set(bp.pageNumber, bp)
      }
      const deepByPage = new Map<number, PageDeepAudit>()
      if (deepReport) {
        for (const dp of deepReport.pages) deepByPage.set(dp.pageNumber, dp)
      }
      const rows = pdfBatchDiagnostics.map(item => ({
        pageNumber: item.pageNumber,
        boxRead: item.boxRead,
        readError: item.readError,
        diagnosis: item.result,
        boxes: boxByPage.get(item.pageNumber) ?? null,
        deep: deepByPage.get(item.pageNumber) ?? null,
      }))
      const meta = {
        trim: activeTrim,
        geometry,
        pages,
        bleed,
        bindingEligibility: currentBindingEligibilityLabel(),
        inspectedPages: pdfBook.inspectedPages,
        totalPages: pdfBook.totalPages,
        uncheckedPages: pdfBook.uncheckedPages,
        failedPages: pdfBook.failedPages,
        partial: pdfBook.partial,
        coverMultiPageWarning,
        boxScan: boxReport
          ? {
              inspectedPages: boxReport.inspectedPages,
              uncheckedPages: boxReport.uncheckedPages,
              partial: boxReport.partial,
            }
          : null,
        deepScan: deepReport
          ? {
              inspectedPages: deepReport.inspectedPages,
              uncheckedPages: deepReport.uncheckedPages,
              partial: deepReport.partial,
              hasCoverageGaps: deepReport.hasCoverageGaps,
              fonts: deepReport.fonts,
              totalRasterPlacements: deepReport.totalRasterPlacements,
              totalMaskPlacements: deepReport.totalMaskPlacements,
              lowPpiCount: deepReport.lowPpiPlacements.length,
              structure: deepReport.structure,
            }
          : null,
      }
      const content = format === 'csv' ? buildPdfPreflightCsv(rows, meta) : buildPdfPreflightTxt(rows, meta)
      const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8'
      const dirSuffix = effectiveDirection === 'rtl' ? '-rtl' : ''
      const partialSuffix = pdfBook.partial ? '-partial' : ''
      const filename = `kdp-preflight-report-${activeTrim.width}x${activeTrim.height}-${pages}p${dirSuffix}${partialSuffix}.${format}`
      const blob = new Blob([content], { type: mime })
      triggerBlobDownload(blob, filename, name =>
        setExportStatus(`Saved local ${format.toUpperCase()} report (${rows.length} pages · filename omitted): ${name}`),
      )
      return
    }
    if (imgBatchDiagnostics.length === 0) return
    const eligibility = currentBindingEligibilityLabel()
    if (format === 'csv') {
      const header = 'page_number,measured_box,expected_px,actual_px,effective_dpi,ratio_fit,status,binding_eligibility,inspected_pages,total_pages'
      const lines = [header, ...imgBatchDiagnostics.map(({ idx, page, result, pass }) =>
        `${idx + 1},Raster pixels,${geometry.targetWidth}x${geometry.targetHeight},${page.image.naturalWidth}x${page.image.naturalHeight},${Math.floor(result.dpi)},${result.matchesShape ? 'yes' : 'no'},${pass ? 'PASS' : 'FLAGGED'},"${eligibility.replace(/"/g, '""')}",${batch.length},${batch.length}`,
      )]
      const blob = new Blob([`${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' })
      triggerBlobDownload(blob, `kdp-image-preflight-${activeTrim.width}x${activeTrim.height}-${batch.length}p.csv`, name =>
        setExportStatus(`Saved local CSV report (${batch.length} images · filenames omitted): ${name}`),
      )
    } else {
      const lines = [
        'The Proof Desk — Local KDP Image Preflight Report',
        'Privacy: Generated 100% locally in your browser (filenames omitted).',
        `Setup: ${activeTrim.width} x ${activeTrim.height} in · Target ${target} px @ 300 DPI`,
        `Binding Eligibility: ${eligibility}`,
        `Checked: ${batch.length} | Pass: ${batch.length - flaggedCount} | Flagged: ${flaggedCount}`,
        '',
        'page_number\tactual_px\teffective_dpi\tratio_fit\tstatus',
        ...imgBatchDiagnostics.map(({ idx, page, result, pass }) =>
          `P${idx + 1}\t${page.image.naturalWidth}x${page.image.naturalHeight}\t${Math.floor(result.dpi)}\t${result.matchesShape ? 'yes' : 'no'}\t${pass ? 'PASS' : 'FLAGGED'}`,
        ),
      ]
      const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' })
      triggerBlobDownload(blob, `kdp-image-preflight-${activeTrim.width}x${activeTrim.height}-${batch.length}p.txt`, name =>
        setExportStatus(`Saved local TXT report (${batch.length} images · filenames omitted): ${name}`),
      )
    }
  }

  function clampPagesToValid() {
    setPages(pageValidation.clamped)
    setPageText(String(pageValidation.clamped))
    setError('')
  }

  function downloadProofPng() {
    if (!artwork) return
    if (!pageValidation.valid) {
      setError(`Fix page count before exporting: ${pageValidation.reason}`)
      return
    }
    if (coverMultiPageWarning && pdfBook) {
      setError(`Cover proof export disabled: KDP expects a single 1-page cover spread PDF (loaded file has ${pdfBook.totalPages} pages).`)
      return
    }
    const reportCanvas = renderProofReportCanvas(artwork, activeTrim, bleed, effectiveView, pages, geometry, guides)
    if (!reportCanvas) {
      setError('Could not render proof PNG in this browser.')
      return
    }
    const pageTag = pdfBook && activePdfMeta ? `-p${activePdfMeta.pageNumber}` : ''
    const modePrefix = binding === 'hardcover' ? 'hardcover-preview' : `${bleed ? 'bleed' : 'nobleed'}-${effectiveView}`
    const filename = `kdp-preflight-${activeTrim.width}x${activeTrim.height}-${modePrefix}${pageTag}.png`
    triggerCanvasDownload(reportCanvas, filename, name => setExportStatus(`Saved ${name}`))
  }

  async function downloadTemplatePng() {
    if (!pageValidation.valid) {
      setError(`Fix page count before exporting template: ${pageValidation.reason}`)
      return
    }
    const templateCanvas = render300DpiTemplateCanvas(activeTrim, bleed, effectiveView, pages, geometry)
    if (!templateCanvas) {
      setError('Could not render 300 DPI template PNG in this browser.')
      return
    }
    const dirSuffix = effectiveDirection === 'rtl' ? '-rtl' : ''
    const modeTag = binding === 'hardcover'
      ? `hardcover-ref-${pages}p-${activePaper.id}`
      : effectiveView === 'cover' ? `cover-${pages}p-${activePaper.id}${dirSuffix}` : `${bleed ? 'bleed' : 'nobleed'}-${effectiveView}${dirSuffix}`
    const filename = `kdp-template-300dpi-${activeTrim.width}x${activeTrim.height}-${modeTag}-${geometry.targetWidth}x${geometry.targetHeight}.png`
    const sizeNote = geometry.hardcover
      ? `${fmtMm(geometry.hardcover.fullWidthMm)} × ${fmtMm(geometry.hardcover.fullHeightMm)} mm (${fmtIn(geometry.width)}″ × ${fmtIn(geometry.height)}″) · Reference preview only`
      : `Set canvas to ${fmtIn(geometry.width)}″ × ${fmtIn(geometry.height)}″`
    try {
      const dpiBlob = await canvasToDpiPngBlob(templateCanvas, 300)
      triggerBlobDownload(dpiBlob, filename, name =>
        setExportStatus(`Saved 300 DPI ${binding === 'hardcover' ? 'hardcover preview guide' : 'template'} (pHYs 11811 px/m): ${name} · ${sizeNote}`),
      )
    } catch {
      triggerCanvasDownload(templateCanvas, filename, name =>
        setExportStatus(`Saved 300 DPI ${binding === 'hardcover' ? 'hardcover preview guide' : 'template'}: ${name} · ${sizeNote}`),
      )
    }
  }

  function buildCurrentPresetUrl() {
    const search = buildSetupSearch({ binding, direction: effectiveDirection, trimId: activeTrim.id, view: effectiveView, bleed, pages, paperId: activePaper.id })
    return {
      search,
      url: typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}${search}#workbench`
        : `https://zhangchiyoudu.github.io/kdp-preflight-kit/${search}#workbench`,
    }
  }

  async function copyPresetLink() {
    if (!pageValidation.valid) {
      setError(`Fix page count before copying a reproducible preset link: ${pageValidation.reason}`)
      return
    }
    const { search, url } = buildCurrentPresetUrl()
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${search}`)
      await navigator.clipboard.writeText(url)
      setExportStatus('Copied shareable KDP preset link to clipboard')
    } catch {
      setExportStatus(`Preset URL updated in address bar (${search})`)
    }
  }

  function buildAnonymousShareText() {
    const { url } = buildCurrentPresetUrl()
    const dirNote = effectiveDirection === 'rtl' ? ', RTL' : ''
    const setupLine = geometry.hardcover
      ? `${activeTrim.width}" × ${activeTrim.height}" Hardcover Preview (${pages}p, ${activePaper.label}, spine ${fmtMm(geometry.hardcover.spineMm)} mm)`
      : effectiveView === 'cover'
        ? `${activeTrim.width}" × ${activeTrim.height}" Cover (${pages}p${geometry.printedPages !== pages ? ` → ${geometry.printedPages} printed` : ''}, ${activePaper.label}${dirNote}, spine ${fmtIn(geometry.spineWidth)}")`
        : `${activeTrim.width}" × ${activeTrim.height}" ${bleed ? 'With 0.125" Bleed' : 'No Bleed'} (${pages}p${dirNote})`
    if (pdfBook) {
      const flaggedNums = pdfBatchDiagnostics.filter(d => !d.pass).map(d => `P${d.pageNumber}`)
      const uncheckedNote = pdfBook.uncheckedPages > 0
        ? ` · ${pdfBook.uncheckedPages} unchecked (P${pdfBook.inspectedPages + 1}–P${pdfBook.totalPages})`
        : ''
      const lines = [
        `KDP Page-Dimension Check (anonymous · filename omitted)`,
        `Setup: ${setupLine} → Target ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}"`,
        `Binding eligibility: valid (${pages}p within ${pageValidation.min}–${pageValidation.max}p)`,
        `Pages: ${pdfBook.inspectedPages}/${pdfBook.totalPages} checked · ${totalChecked - flaggedCount} exact · ${nearCount} near · ${mismatchCount} mismatched${uncheckedNote}`,
      ]
      if (coverMultiPageWarning) {
        lines.push(`Cover file warning: loaded PDF has ${pdfBook.totalPages} pages (KDP full-wrap covers must be 1 continuous spread page).`)
      }
      lines.push(
        flaggedNums.length > 0 ? `Pages to review: ${flaggedNums.slice(0, 20).join(', ')}${flaggedNums.length > 20 ? ` (+${flaggedNums.length - 20} more)` : ''}` : `All inspected pages matched target dimensions (CropBox).`,
        `Reproduce preset: ${url}`,
      )
      return lines.join('\n')
    }
    const flaggedNums = imgBatchDiagnostics.filter(d => !d.pass).map(d => `P${d.idx + 1}`)
    return [
      `KDP Image Preflight Check (anonymous · filenames omitted)`,
      `Setup: ${setupLine} → Target ${target} px @ 300 DPI`,
      `Binding eligibility: valid (${pages}p within ${pageValidation.min}–${pageValidation.max}p)`,
      `Pages: ${batch.length} checked · ${batch.length - flaggedCount} pass · ${flaggedCount} flagged`,
      flaggedNums.length > 0 ? `Pages to review: ${flaggedNums.slice(0, 20).join(', ')}${flaggedNums.length > 20 ? ` (+${flaggedNums.length - 20} more)` : ''}` : `All inspected pages passed 300 DPI & aspect ratio checks.`,
      `Reproduce preset: ${url}`,
    ].join('\n')
  }

  async function copyAnonymousResults() {
    if (!pageValidation.valid) {
      setError(`Fix page count before sharing a reproducible preset link: ${pageValidation.reason}`)
      return
    }
    const text = buildAnonymousShareText()
    try {
      await navigator.clipboard.writeText(text)
      setExportStatus('Copied anonymous results + preset link (no filenames included)')
    } catch {
      setError('Clipboard unavailable in this browser. Copy directly from the preview box below.')
    }
  }

  async function copyAuditSummary() {
    if (pdfBook) {
      const uncheckedLine = pdfBook.uncheckedPages > 0
        ? `\nUnchecked: ${pdfBook.uncheckedPages} page(s) (P${pdfBook.inspectedPages + 1}–P${pdfBook.totalPages} not inspected)`
        : ''
      const modeDesc = geometry.hardcover
        ? `Hardcover Preview · Spine ${fmtMm(geometry.hardcover.spineMm)} mm`
        : effectiveView === 'cover' ? `Cover · Spine ${fmtIn(geometry.spineWidth)}"` : bleed ? 'With Bleed' : 'No Bleed'
      const header = `KDP PDF Page-Dimension Audit — ${pdfBook.fileName} (${pdfBook.inspectedPages}/${pdfBook.totalPages} checked · Box: CropBox / visible page box)\nTarget: ${activeTrim.width}" × ${activeTrim.height}" (${modeDesc}) → ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}"`
      const lines = pdfBatchDiagnostics.map(({ pageNumber, result, readError }) => {
        if (readError || !result) return `P${pageNumber} — N/A — READ_ERROR (${readError ?? 'Page failed to read'})`
        const dims = `${fmtIn(result.widthIn)}" × ${fmtIn(result.heightIn)}" (Δ ${fmtDelta(result.widthDelta)} W, ${fmtDelta(result.heightDelta)} H)`
        const status = result.exactMatch
          ? 'EXACT'
          : result.nearMatch
            ? 'NEAR TARGET (minor delta)'
            : result.missingBleed
              ? 'MISMATCH (Missing 0.125" bleed — exact trim size)'
              : result.looksLikeSpread
                ? 'MISMATCH (2-page spread detected — KDP expects single pages)'
                : result.rotated
                  ? 'MISMATCH (Rotated orientation)'
                  : 'MISMATCH (Page size differs from target)'
        return `P${pageNumber} — ${dims} — ${status}`
      })
      const bindingLine = coverMultiPageWarning
        ? `\nCover file warning: loaded PDF has ${pdfBook.totalPages} pages (KDP full-wrap covers must be 1 continuous spread page; spine kept at ${pages}p).`
        : !pageValidation.valid
          ? `\nBinding eligibility: OUT OF RANGE — ${pageValidation.reason}`
          : `\nBinding eligibility: Valid (${pages}p within ${pageValidation.min}–${pageValidation.max}p)`
      const summary = `${header}\nExact: ${totalChecked - flaggedCount} · Near: ${nearCount} · Mismatched: ${mismatchCount}${uncheckedLine}${bindingLine}\nScope: Page dimensions only (verify bleed, fonts & margins in KDP Print Previewer).\n\n${lines.join('\n')}`
      try {
        await navigator.clipboard.writeText(summary)
        setExportStatus(`Copied ${pdfBatchDiagnostics.length}-page detailed PDF audit report to clipboard`)
      } catch {
        setError('Clipboard unavailable in this browser.')
      }
      return
    }
    if (imgBatchDiagnostics.length === 0) return
    const modeDesc = geometry.hardcover
      ? `Hardcover Preview · Spine ${fmtMm(geometry.hardcover.spineMm)} mm`
      : effectiveView === 'cover' ? `Cover · Spine ${fmtIn(geometry.spineWidth)}"` : bleed ? 'With Bleed' : 'No Bleed'
    const header = `KDP Image Preflight Audit — ${activeTrim.width}" × ${activeTrim.height}" (${modeDesc}) · Target ${target} px @ 300 DPI`
    const lines = imgBatchDiagnostics.map(({ page, idx, result, pass }) => {
      const dims = `${page.image.naturalWidth}×${page.image.naturalHeight} px`
      const status = pass
        ? `PASS (${Math.floor(result.dpi)} DPI)`
        : `FLAGGED (${!result.enoughPixels ? `${Math.floor(result.dpi)} DPI` : 'Aspect ratio mismatch'})`
      return `P${idx + 1} · ${page.name} — ${dims} — ${status}`
    })
    const summary = `${header}\nChecked: ${batch.length} · Pass: ${batch.length - flaggedCount} · Flagged: ${flaggedCount}\n\n${lines.join('\n')}`
    try {
      await navigator.clipboard.writeText(summary)
      setExportStatus(`Copied ${batch.length}-page detailed audit report to clipboard`)
    } catch {
      setError('Clipboard unavailable in this browser. Select individual flagged pages to inspect.')
    }
  }

  const guideOptions = geometry.hardcover
    ? [
        { key: 'trim', name: '15 mm wrap', hint: '0.591″ fold-over wrap (official calculator; Help cites 0.51″ / 15 mm)' },
        { key: 'safe', name: 'Safe & ISBN (LTR)', hint: '16 mm (0.635″) board inset · 2″×1.2″ barcode (≥0.76″ bottom, ≥0.25″ hinge)' },
        {
          key: 'gutter',
          name: 'Spine & 10 mm hinge',
          hint: `${fmtMm(geometry.hardcover.spineMm)} mm (${fmtIn(geometry.spineWidth)}″) spine + 10 mm hinges inside boards`,
        },
      ] as const
    : effectiveView === 'cover'
      ? [
          { key: 'trim', name: 'Outer bleed', hint: '0.125″ wrap bleed (required)' },
          {
            key: 'safe',
            name: `Safe & ISBN (${effectiveDirection.toUpperCase()})`,
            hint: effectiveDirection === 'rtl'
              ? '0.125″ inset · 2″×1.2″ barcode on right-hand back cover (lower-left near spine)'
              : '0.125″ inset · 2″×1.2″ barcode zone on back cover (≥0.25″ from spine & trim · confirm box on KDP template)',
          },
          {
            key: 'gutter',
            name: 'Spine fold',
            hint: `${fmtIn(geometry.spineWidth)}″ (${geometry.spineTextAllowed ? 'text OK · 0.0625″ margin both sides' : '<80 printed p · no text'})`,
          },
        ] as const
      : [
          { key: 'trim', name: 'Trim & bleed', hint: bleed ? '0.125″ outside 3 outer edges' : 'No bleed selected' },
          { key: 'safe', name: 'Safe margin', hint: '0.25″ inside trim' },
          { key: 'gutter', name: 'Spine / gutter', hint: `${geometry.gutter}″ inside margin` },
        ] as const

  const hasIssue = pdfDiagnosis ? !pdfDiagnosis.exactMatch : Boolean(imgDiagnosis && (!imgDiagnosis.enoughPixels || !imgDiagnosis.matchesShape))

  return <section ref={sectionRef} className="wb" id="workbench" aria-labelledby="workbench-title">
    <div className="wb-heading">
      <div>
        <h2 id="workbench-title">Preflight workbench</h2>
        <p>Inspect multi-page KDP PDF page dimensions, interior illustrations, 2-page spreads, or full-wrap covers — or download a true 300 DPI template PNG.</p>
      </div>
      <div className="wb-head-links">
        <button
          type="button"
          className="wb-link-btn"
          disabled={!pageValidation.valid}
          title={!pageValidation.valid ? `Fix page count (${pageValidation.min}–${pageValidation.max}p) before sharing link` : 'Copy reproducible KDP preset link'}
          onClick={() => { void copyPresetLink() }}
        >
          Copy preset link
        </button>
        <a href="https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6" target="_blank" rel="noreferrer">KDP size guide ↗</a>
      </div>
    </div>
    <div className="wb-shell">
      <div className="wb-controls">
        <h3>Book setup</h3>
        <fieldset><legend>Binding</legend><div className="wb-toggle">
          <button type="button" aria-pressed={binding === 'paperback'} onClick={() => switchBinding('paperback')}>Paperback</button>
          <button type="button" aria-pressed={binding === 'hardcover'} onClick={() => switchBinding('hardcover')}>Hardcover (Preview)</button>
        </div></fieldset>
        {binding === 'hardcover' ? (
          <label className="wb-field">Hardcover trim size (5 KDP US trims)
            <select value={hcTrim.id} onChange={e => { setHcTrim(hardcoverTrims.find(t => t.id === e.target.value) ?? hardcoverTrims[1]); setError('') }}>
              {hardcoverTrims.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <small>Case Laminate LTR · Front board {fmtMm(geometry.hardcover!.frontBoardWidthMm)} × {fmtMm(geometry.hardcover!.frontBoardHeightMm)} mm</small>
          </label>
        ) : (
          <label className="wb-field">Trim size
            <select value={trim.id} onChange={e => { setTrim(trims.find(t => t.id === e.target.value) ?? trims[0]); setError('') }}>
              {trims.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
        )}
        {binding === 'paperback' && (
          <fieldset>
            <legend>Reading direction</legend>
            <div className="wb-toggle">
              <button type="button" aria-pressed={direction === 'ltr'} onClick={() => { setDirection('ltr'); setError('') }}>LTR</button>
              <button type="button" aria-pressed={direction === 'rtl'} onClick={() => { setDirection('rtl'); setError('') }}>RTL (HE/YI/JA)</button>
            </div>
            {direction === 'rtl' && (
              <small>KDP paperback RTL (Hebrew, Yiddish, Japanese): Front | Spine | Back; odd pages sit left.</small>
            )}
          </fieldset>
        )}
        {binding === 'paperback' && (
          <label className="wb-field">Page view
            <select value={view} onChange={e => { setView(e.target.value as PageView); setError('') }}>
              <option value="right">Single page · right</option>
              <option value="left">Single page · left</option>
              <option value="spread">2-page spread</option>
              <option value="cover">Full-wrap cover + spine ({effectiveDirection.toUpperCase()})</option>
            </select>
            {(pdfBook && pdfBook.pages.length > 1 || batch.length > 1) && (view === 'right' || view === 'left') &&
              <small>Auto-alternating spine ({effectiveDirection.toUpperCase()}): P{activeIndex + 1} ({effectiveView === 'right' ? 'right · gutter left' : 'left · gutter right'})</small>}
          </label>
        )}
        {binding === 'hardcover' ? (
          <label className="wb-field">Paper stock (Standard color N/A)
            <select value={hcPaper.id} onChange={e => { setHcPaper(hardcoverPaperStocks.find(p => p.id === e.target.value) ?? hardcoverPaperStocks[0]); setError('') }}>
              {hardcoverPaperStocks.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <small>
              Spine {fmtMm(geometry.hardcover!.spineMm)} mm ({fmtIn(geometry.spineWidth)}″) · Uses exact entered page count (odd OK, no even rounding)
            </small>
          </label>
        ) : effectiveView === 'cover' ? (
          <label className="wb-field">Paper stock (spine width)
            <select value={paper.id} onChange={e => { setPaper(paperStocks.find(p => p.id === e.target.value) ?? paperStocks[0]); setError('') }}>
              {paperStocks.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <small>
              {paper.thickness}″/page · Spine {fmtIn(geometry.spineWidth)}″ ({(geometry.spineWidth * 25.4).toFixed(1)} mm)
              {geometry.printedPages !== pages ? ` · Manuscript ${pages} → ${geometry.printedPages} printed pages` : ''}
            </small>
          </label>
        ) : (
          <fieldset><legend>Bleed</legend><div className="wb-toggle">
            <button type="button" aria-pressed={bleed} onClick={() => { setBleed(true); setError('') }}>With bleed</button>
            <button type="button" aria-pressed={!bleed} onClick={() => { setBleed(false); setError('') }}>No bleed</button>
          </div></fieldset>
        )}
        <label className="wb-field">Total pages
          <input type="number" min={pageValidation.min} max={pageValidation.max} step={1} value={pageText} onChange={e => {
            setPageText(e.target.value)
            setError('')
            const value = e.target.valueAsNumber
            if (Number.isInteger(value) && value >= 1 && value <= 2000) setPages(value)
          }} onBlur={() => {
            const parsed = Number(pageText)
            const value = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : pages
            setPages(value)
            setPageText(String(value))
          }} />
          <small>
            {binding === 'hardcover'
              ? `Calculator range: 76–550p (Help table lists 75–550) · ${geometry.spineTextAllowed ? 'Spine text OK (≥80p · 0.0625″ margin)' : 'No spine text under 80p'}`
              : effectiveView === 'cover'
                ? `Allowed: ${pageValidation.min}–${pageValidation.max}p · ${geometry.spineTextAllowed ? `Spine text OK (≥80 printed p · 0.0625″ margin each side)` : 'No spine text under 80 printed pages'}`
                : `Allowed: ${pageValidation.min}–${pageValidation.max}p · ${geometry.gutter}″ gutter`}
          </small>
          {!pageValidation.valid && (
            <div className="wb-field-error" role="alert">
              <span>{pageValidation.reason}</span>
              <button type="button" onClick={clampPagesToValid}>Set to {pageValidation.clamped} pages</button>
            </div>
          )}
        </label>
        <fieldset className="wb-guides"><legend>Proofing layers</legend>
          {guideOptions.map(option => <label key={option.key} className={'wb-guide wb-' + option.key}>
            <input type="checkbox" checked={guides[option.key]} disabled={option.key === 'trim' && effectiveView !== 'cover' && !bleed}
              onChange={e => setGuides({ ...guides, [option.key]: e.target.checked })} />
            <span>{option.name}<small>{option.hint}</small></span>
          </label>)}
        </fieldset>
      </div>
      <div className="wb-proof">
        <div className="wb-proofbar">
          <strong>{artwork?.name ?? (pending ? 'Loading artwork…' : 'Page proof')}</strong>
          <div className="wb-zoom" role="group" aria-label="Preview zoom">
            <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.25)}>−</button>
            <output aria-label="Zoom level">{zoom * 100}%</output>
            <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}>+</button>
          </div>
        </div>
        <div className={'wb-stage' + (dragging ? ' wb-dragging' : '')}
          tabIndex={0} ref={stageRef} aria-label="Artwork preview. Drop a PDF manuscript or images here, or use Choose PDF / images below."
          onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
          onDrop={dropFiles}>
          <div className="wb-sheet-frame" style={{width: `${zoom * 100}%`}}>
            <canvas ref={canvasRef} role="img" aria-label={`Print preview for ${effectiveView === 'cover' ? 'a full-wrap cover with spine' : effectiveView === 'spread' ? 'a spread' : 'the ' + effectiveView + ' page'} with selected trim, safe and gutter overlays`}
              style={{ width: '100%', maxWidth: `${(geometry.width / geometry.height) * 372 * zoom}px`, aspectRatio: `${geometry.width} / ${geometry.height}` }} />
          </div>
          {dragging && <div className="wb-drop-caption">Drop your KDP PDF or PNG/JPEG pages to inspect locally</div>}
        </div>
        <div className="wb-filebar">
          <input ref={fileInput} type="file" multiple accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" hidden onChange={e => { void chooseFiles(e.target.files ?? undefined); e.target.value = '' }} />
          <button type="button" className="wb-choose" onClick={() => fileInput.current?.click()}>
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 13V2m-4 4 4-4 4 4M3 12v5h14v-5"/></svg>Choose PDF / images
          </button>
          <button
            type="button"
            className="wb-sample-pdf-btn"
            disabled={samplePdfLoading || pending}
            onClick={() => { void trySamplePdf() }}
            title="Load a 4-page demonstration PDF with planted KDP bleed, box, font, 144 PPI, and transparency traps"
          >
            {samplePdfLoading ? 'Loading sample…' : 'Try sample PDF (4 pages)'}
          </button>
          <span>
            drop a PDF (up to {maxPdfPages}p) or 1–{maxImageBatch} images (100% local)
            {engineReady && <> · <em className="wb-offline-pill">PDF engine ready offline</em></>}
          </span>
          <button type="button" className="wb-sample" onClick={loadSample}>Reset</button>
          <button
            type="button"
            className="wb-template-btn"
            disabled={!pageValidation.valid}
            onClick={() => { void downloadTemplatePng() }}
            title={!pageValidation.valid
              ? pageValidation.reason
              : geometry.hardcover
                ? `Download 300 DPI Hardcover reference preview PNG (${fmtMm(geometry.hardcover.fullWidthMm)} × ${fmtMm(geometry.hardcover.fullHeightMm)} mm · Verify final print file with KDP Cover Calculator)`
                : `Download 300 DPI PNG template (${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}" · pHYs 11811 px/m)`}
          >
            {geometry.hardcover ? 'Preview Guide PNG (Ref)' : '300 DPI Template PNG'}
          </button>
          <button
            type="button"
            className="wb-export"
            disabled={!artwork || !pageValidation.valid || coverMultiPageWarning}
            title={!pageValidation.valid ? pageValidation.reason : coverMultiPageWarning ? 'Cover proof requires a single 1-page cover spread PDF' : 'Download Proof PNG report'}
            onClick={downloadProofPng}
          >
            <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M10 3v10m-4-4 4 4 4-4M3 16h14"/></svg>Proof PNG
          </button>
        </div>
        {engineLoadError && (
          <div className="wb-retry-bar" role="alert">
            <span>{engineLoadError}</span>
            {retryPdfFile && (
              <button
                type="button"
                className="wb-retry-btn"
                onClick={() => { void chooseFiles([retryPdfFile]) }}
              >
                Retry loading PDF engine
              </button>
            )}
          </div>
        )}
        {scanProgress && (
          <div className="wb-scan-bar" role="status" aria-live="polite">
            <span>
              {scanProgress.cancelling
                ? `Cancelling scan — keeping ${scanProgress.done} of ${scanProgress.total} pages scanned so far…`
                : scanProgress.total > 0
                  ? `Scanning PDF page boxes locally: ${scanProgress.done} / ${scanProgress.total} pages…`
                  : 'Opening PDF locally in your browser…'}
            </span>
            <button type="button" className="wb-scan-cancel" disabled={Boolean(scanProgress.cancelling)} onClick={cancelPdfScan}>
              {scanProgress.cancelling ? 'Cancelling…' : 'Cancel scan'}
            </button>
          </div>
        )}
        {boxProgress && (
          <div className="wb-scan-bar" role="status" aria-live="polite">
            <span>
              {boxProgress.cancelling
                ? `Cancelling print-box scan — keeping ${boxProgress.done} of ${boxProgress.total} pages scanned so far…`
                : boxProgress.total > 0
                  ? `Inspecting print boxes (MediaBox / CropBox / TrimBox / BleedBox): ${boxProgress.done} / ${boxProgress.total} pages…`
                  : 'Starting local print-box inspector worker…'}
            </span>
            <button type="button" className="wb-scan-cancel" disabled={Boolean(boxProgress.cancelling)} onClick={cancelBoxScan}>
              {boxProgress.cancelling ? 'Cancelling…' : 'Cancel box scan'}
            </button>
          </div>
        )}
        {boxError && (
          <div className="wb-retry-bar" role="alert">
            <span>{boxError}</span>
            {pdfBook && (
              <button type="button" className="wb-retry-btn" onClick={() => { void runDeepBoxInspection() }}>
                Retry print-box scan
              </button>
            )}
          </div>
        )}
        {deepProgress && (
          <div className="wb-scan-bar" role="status" aria-live="polite">
            <span>
              {deepProgress.cancelling
                ? `Cancelling font/PPI scan — keeping ${deepProgress.done} of ${deepProgress.total} pages scanned so far…`
                : deepProgress.total > 0
                  ? `Inspecting PDF fonts & embedded image PPI: ${deepProgress.done} / ${deepProgress.total} pages…`
                  : 'Starting local font & image PPI worker…'}
            </span>
            <button type="button" className="wb-scan-cancel" disabled={Boolean(deepProgress.cancelling)} onClick={cancelDeepScan}>
              {deepProgress.cancelling ? 'Cancelling…' : 'Cancel font/PPI scan'}
            </button>
          </div>
        )}
        {deepError && (
          <div className="wb-retry-bar" role="alert">
            <span>{deepError}</span>
            {pdfBook && (
              <button type="button" className="wb-retry-btn" onClick={() => { void runDeepFontImageAudit() }}>
                Retry font/PPI scan
              </button>
            )}
          </div>
        )}
        {(pdfBook || batch.length > 1) && (() => {
          const boxErrors = boxReport ? boxReport.pages.filter(p => p.severity === 'error').length : 0
          const boxAdvisories = boxReport ? boxReport.pages.filter(p => p.severity === 'advisory').length : 0
          const boxFailedCount = boxReport ? boxReport.failedPages.length : 0
          const unembeddedDrawnCount = deepReport ? deepReport.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length > 0).length : 0
          const unembeddedUnusedCount = deepReport ? deepReport.fonts.filter(f => f.status === 'NOT_EMBEDDED' && f.usedPages.length === 0).length : 0
          const lowPpiCount = deepReport ? deepReport.lowPpiPlacements.length : 0
          const deepFailedCount = deepReport ? deepReport.failedPages.length : 0

          const sizeIsPartial = Boolean(pdfBook && (pdfBook.partial || pdfBook.uncheckedPages > 0 || pdfBook.inspectedPages < pdfBook.totalPages))
          const boxIsPartial = Boolean(boxReport && (boxReport.partial || boxReport.uncheckedPages > 0 || boxReport.inspectedPages < boxReport.totalPages))
          const boxIssueParts = [
            boxErrors > 0 ? `${boxErrors} error${boxErrors === 1 ? '' : 's'}` : '',
            boxAdvisories > 0 ? `${boxAdvisories} advisory` : '',
            boxFailedCount > 0 ? `${boxFailedCount} failed` : '',
          ].filter(Boolean).join(' · ')
          const deepIncompletePages = Boolean(deepReport && (deepReport.uncheckedPages > 0 || deepReport.inspectedPages < deepReport.totalPages))
          const deepIsPartial = Boolean(deepReport && (deepReport.partial || deepIncompletePages || deepReport.hasCoverageGaps || deepReport.structure.partial))
          const st = deepReport?.structure ?? null
          const structFlagsCount = st
            ? (st.outlineCount > 0 ? 1 : 0) +
              (st.annotationTotal > 0 ? 1 : 0) +
              (st.acroFormFieldCount > 0 || st.xfa !== 'none' ? 1 : 0) +
              (st.ocgDeclaredCount > 0 || st.ocgUsedPages.length > 0 || st.ocgAnnotPages.length > 0 ? 1 : 0) +
              (st.transparencyUsedPages.length > 0 || st.transparencyGroupInvokedPages.length > 0 ? 1 : 0)
            : 0
          const deepIssueParts = [
            lowPpiCount > 0 ? `${lowPpiCount} low PPI` : '',
            unembeddedDrawnCount > 0 ? `${unembeddedDrawnCount} font${unembeddedDrawnCount === 1 ? '' : 's'}` : '',
            structFlagsCount > 0 ? `${structFlagsCount} PDF flag${structFlagsCount === 1 ? '' : 's'}` : '',
            deepFailedCount > 0 ? `${deepFailedCount} failed` : '',
          ].filter(Boolean).join(' · ')

          return <div className="wb-batch" aria-label="Multi-page preflight summary">
          <div className="wb-batch-head">
            <div className="wb-batch-summary">
              <strong>
                {pdfBook
                  ? `PDF check · ${pdfBook.inspectedPages}/${pdfBook.totalPages} pages${pdfBook.partial ? ' (Partial)' : ''}`
                  : `Batch check · ${batch.length} pages`}
                {' · '}{totalChecked - flaggedCount} {pdfBook ? 'exact' : 'pass'}
                {nearCount > 0 && <>{' · '}<span className="wb-batch-near">{nearCount} near</span></>}
                {' · '}<span className={mismatchCount > 0 ? 'wb-batch-warn' : sizeIsPartial ? 'wb-batch-near' : 'wb-batch-ok'}>{mismatchCount} {pdfBook ? 'mismatched' : 'flagged'}</span>
                {pdfBook && pdfBook.failedPages.length > 0 && (
                  <>{' · '}<span className="wb-batch-warn">{pdfBook.failedPages.length} failed to read</span></>
                )}
                {pdfBook && pdfBook.uncheckedPages > 0 && (
                  <>{' · '}<span className="wb-batch-warn">{pdfBook.uncheckedPages} unchecked (P{pdfBook.inspectedPages + 1}–P{pdfBook.totalPages})</span></>
                )}
              </strong>
              {pdfBook && (
                <div className="wb-status-strip" aria-label="Completed check status">
                  <span className={'wb-strip-pill ' + (mismatchCount + failedReadCount > 0 ? 'is-fail' : (flaggedCount > 0 || sizeIsPartial) ? 'is-warn' : 'is-ok')}>
                    Page size: {sizeIsPartial
                      ? `Partial · ${pdfBook.inspectedPages}/${pdfBook.totalPages} pages checked${flaggedCount > 0 ? ` · ${flaggedCount} issue${flaggedCount === 1 ? '' : 's'}` : ''}`
                      : flaggedCount === 0 ? '✓ Exact' : `${flaggedCount} issue${flaggedCount === 1 ? '' : 's'}`}
                  </span>
                  <span className={'wb-strip-pill ' + (!boxReport ? '' : (boxErrors > 0 || boxFailedCount > 0) ? 'is-fail' : (boxAdvisories > 0 || boxIsPartial) ? 'is-warn' : 'is-ok')}>
                    Print boxes: {!boxReport
                      ? 'Not checked'
                      : boxIsPartial
                        ? `Partial · ${boxReport.inspectedPages}/${boxReport.totalPages} pages checked${boxIssueParts ? ` · ${boxIssueParts}` : ''}`
                        : (boxIssueParts || '✓ Pass')}
                  </span>
                  <span className={'wb-strip-pill ' + (!deepReport ? '' : (lowPpiCount > 0 || unembeddedDrawnCount > 0 || deepFailedCount > 0) ? 'is-fail' : (deepIsPartial || structFlagsCount > 0) ? 'is-warn' : 'is-ok')}>
                    Fonts &amp; images: {!deepReport
                      ? 'Not checked'
                      : deepIsPartial
                        ? `${deepIncompletePages ? `Partial · ${deepReport.inspectedPages}/${deepReport.totalPages} pages checked` : 'Partial · coverage gaps'}${deepIssueParts ? ` · ${deepIssueParts}` : ''}`
                        : (deepIssueParts || '✓ Pass')}
                  </span>
                </div>
              )}
              <span className={'wb-eligibility ' + (!pageValidation.valid || coverMultiPageWarning ? 'wb-batch-warn' : 'wb-batch-ok')}>
                {samplePdfActive && pdfBook
                  ? `Demo mode: 4-page sample excerpt (setup kept at ${pages}p for preview; real KDP ${activeTrim.width}″ × ${activeTrim.height}″ paperbacks require ${pageValidation.min}–${pageValidation.max}p)`
                  : coverMultiPageWarning && pdfBook
                    ? `Cover file check: multi-page PDF (${pdfBook.totalPages}p) — KDP requires 1 continuous cover spread (spine kept at ${pages}p)`
                    : !pageValidation.valid
                      ? `Binding eligibility: out of KDP range (${pages}p; allowed ${pageValidation.min}–${pageValidation.max}p for ${activeTrim.width}″ × ${activeTrim.height}″${effectiveView === 'cover' ? ` · ${activePaper.label}` : ''})`
                      : interiorPageCountDrift && pdfBook
                        ? `Binding eligibility: manual ${pages}p valid (loaded PDF has ${pdfBook.totalPages}p)`
                        : `Binding eligibility: ✓ ${pages}p within KDP ${pageValidation.min}–${pageValidation.max}p range`}
              </span>
            </div>
            <div
              className="wb-export-menu"
              ref={exportMenuRef}
              onBlur={e => {
                const next = e.relatedTarget as Node | null
                if (exportMenuOpen && next && !e.currentTarget.contains(next)) {
                  setExportMenuOpen(false)
                }
              }}
            >
              <button
                ref={exportTriggerRef}
                type="button"
                className="wb-export-trigger"
                aria-expanded={exportMenuOpen}
                aria-haspopup="menu"
                aria-controls={exportMenuOpen ? 'wb-export-popover' : undefined}
                onClick={() => setExportMenuOpen(v => !v)}
              >
                <span>Export &amp; share</span>
                <span aria-hidden="true">{exportMenuOpen ? '▴' : '▾'}</span>
              </button>
              {exportMenuOpen && (
                <div
                  id="wb-export-popover"
                  ref={exportPopoverRef}
                  className={'wb-export-popover' + (exportMenuDropUp ? ' is-up' : '')}
                  role="menu"
                  aria-label="Export and share options"
                >
                  <button type="button" role="menuitem" onClick={() => { downloadLocalReport('csv'); closeExportMenu(true) }}>Export CSV (offline)</button>
                  <button type="button" role="menuitem" onClick={() => { downloadLocalReport('txt'); closeExportMenu(true) }}>Export TXT (offline)</button>
                  {pdfBook && (
                    <button type="button" role="menuitem" onClick={() => { void downloadHtmlReport(); closeExportMenu(true) }}>
                      {htmlReportReady ? 'Export HTML / Print Report (offline ready)' : 'Export HTML / Print Report (offline)'}
                    </button>
                  )}
                  <button type="button" role="menuitem" onClick={() => { void copyAuditSummary(); closeExportMenu(true) }}>Copy detailed report</button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!pageValidation.valid}
                    title={!pageValidation.valid ? 'Fix out-of-range page count above before generating a reproducible share link' : 'Preview and copy anonymous check summary + preset link'}
                    onClick={() => { setSharePreviewOpen(v => !v); closeExportMenu(true) }}
                  >
                    {sharePreviewOpen ? 'Hide anonymous share' : 'Share anonymous results'}
                  </button>
                </div>
              )}
            </div>
          </div>
          {pdfBook && actionableIssues.length > 0 && (
            <div className="wb-action-list" aria-label="Actionable issues to review">
              {actionableIssues.slice(0, 6).map(issue => (
                <div key={issue.key} className="wb-action-item">
                  <span>{issue.label}</span>
                  <button type="button" onClick={() => { setActiveIndex(issue.idx); setExportStatus('') }}>
                    Review page {issue.pageNumber}
                  </button>
                </div>
              ))}
              {actionableIssues.length > 6 && (
                <small style={{ color: '#55645c', fontSize: 11.5 }}>
                  + {actionableIssues.length - 6} more issue{actionableIssues.length - 6 === 1 ? '' : 's'} — use “Show issues only” below to step through all flagged pages.
                </small>
              )}
            </div>
          )}
          {pdfBook && fixRecipes.length > 0 && (
            <details className="wb-fix-recipes" open={samplePdfActive} aria-label="Matched fix steps">
              <summary>How to fix what we found ({fixRecipes.length} matched recipe{fixRecipes.length === 1 ? '' : 's'} · Canva / InDesign / Word)</summary>
              <div className="wb-fix-grid">
                {fixRecipes.map(recipe => (
                  <div key={recipe.id} className="wb-fix-card">
                    <strong>{recipe.title}</strong>
                    <p>{recipe.summary}</p>
                    <ul>
                      {recipe.steps.map(step => (
                        <li key={step.app}><b>{step.app}:</b> {step.text}</li>
                      ))}
                    </ul>
                    <a href={recipe.guideHref}>{recipe.guideLabel} →</a>
                  </div>
                ))}
              </div>
            </details>
          )}
          <div className="wb-check-actions">
            {pdfBook && firstActionableIssue && (
              <button
                type="button"
                className="wb-primary-review"
                onClick={() => { setActiveIndex(firstActionableIssue.idx); setExportStatus('') }}
              >
                Review page {firstActionableIssue.pageNumber}
              </button>
            )}
            {pdfBook && (
              <>
                <button
                  type="button"
                  className="wb-batch-filter"
                  disabled={Boolean(boxProgress)}
                  onClick={() => { void runDeepBoxInspection() }}
                  title="Inspect MediaBox, CropBox, TrimBox, BleedBox, Rotate & UserUnit locally in a Web Worker"
                >
                  {boxProgress ? 'Checking print boxes…' : boxReport ? 'Re-check print boxes' : 'Check print boxes'}
                </button>
                <button
                  type="button"
                  className="wb-batch-filter"
                  disabled={Boolean(deepProgress)}
                  onClick={() => { void runDeepFontImageAudit() }}
                  title="Inspect PDF font embedding and per-placement embedded raster image effective PPI locally in a Web Worker"
                >
                  {deepProgress ? 'Checking fonts & images…' : deepReport ? 'Re-check fonts & images' : 'Check fonts & images'}
                </button>
              </>
            )}
            {unifiedIssuePageCount > 0 && (
              <button type="button" className="wb-batch-filter" onClick={() => setFlaggedOnly(v => !v)}>
                {flaggedOnly ? `Show all (${totalChecked})` : `Show issues only (${unifiedIssuePageCount})`}
              </button>
            )}
          </div>
          {sharePreviewOpen && (
            <div className="wb-share-preview">
              <div className="wb-share-head">
                <span>Anonymous summary preview (filename removed · preset link included)</span>
                <button type="button" className="wb-batch-filter" onClick={() => { void copyAnonymousResults() }}>Copy anonymous text</button>
              </div>
              <pre>{buildAnonymousShareText()}</pre>
            </div>
          )}
          <div className="wb-batch-list" role="list">
            {pdfBook
              ? visiblePdfBatch.map(({ pageNumber, idx, result, readError, pass, near }) => {
                  const extra = pageExtraIssueTag.get(pageNumber)
                  const chipClass = !pass
                    ? (near ? 'wb-chip-warn' : 'wb-chip-fail')
                    : extra
                      ? (extra.severity === 'error' ? 'wb-chip-fail' : 'wb-chip-warn')
                      : 'wb-chip-pass'
                  const chipLabel = readError || !result
                    ? '! Read err'
                    : !pass
                      ? pdfFlagLabel(result)
                      : extra ? extra.tag : '✓ Exact'
                  return <button key={pageNumber} type="button" role="listitem"
                    aria-current={idx === activeIndex ? 'page' : undefined}
                    className={'wb-page-chip ' + chipClass + (idx === activeIndex ? ' wb-chip-active' : '')}
                    onClick={() => { setActiveIndex(idx); setExportStatus('') }}
                    title={readError || !result
                      ? `Page ${pageNumber} · ${readError ?? 'Failed to read'}`
                      : `Page ${pageNumber} · ${fmtIn(result.widthIn)}" × ${fmtIn(result.heightIn)}" (Δ ${fmtDelta(result.widthDelta)} W, ${fmtDelta(result.heightDelta)} H)${extra ? ` · ${extra.tag}` : ''}`}>
                    <span>P{pageNumber}</span>
                    <small>{chipLabel}</small>
                  </button>
                })
              : visibleImgBatch.map(({ page, idx, result, pass }) => <button key={page.id} type="button" role="listitem"
                  aria-current={idx === activeIndex ? 'page' : undefined}
                  className={'wb-page-chip ' + (pass ? 'wb-chip-pass' : 'wb-chip-fail') + (idx === activeIndex ? ' wb-chip-active' : '')}
                  onClick={() => { setActiveIndex(idx); setExportStatus('') }}
                  title={`${page.name} · ${page.image.naturalWidth}×${page.image.naturalHeight} px · ${Math.floor(result.dpi)} DPI`}>
                  <span>P{idx + 1}</span>
                  <small>{pass ? '✓ 300+' : !result.enoughPixels ? `! ${Math.floor(result.dpi)} DPI` : '! Ratio'}</small>
                </button>)}
          </div>
          {pdfBook && boxReport && (
            <div className="wb-box-panel" aria-label="PDF print page boxes inspection">
              <div className="wb-box-head">
                <strong>
                  Print Page Boxes ({boxReport.inspectedPages}/{boxReport.totalPages}p{boxReport.partial ? ' · Partial' : ''})
                  {' · '}
                  <span className={boxErrors > 0 ? 'wb-batch-warn' : boxIsPartial ? 'wb-batch-near' : 'wb-batch-ok'}>
                    {boxErrors} box error{boxErrors === 1 ? '' : 's'}
                  </span>
                  {' · '}
                  <span className={boxAdvisories > 0 ? 'wb-batch-near' : boxIsPartial ? 'wb-batch-near' : 'wb-batch-ok'}>
                    {boxAdvisories} hidden MediaBox advisor{boxAdvisories === 1 ? 'y' : 'ies'}
                  </span>
                  {boxReport.uncheckedPages > 0 && (
                    <>{' · '}<span className="wb-batch-warn">{boxReport.uncheckedPages} unchecked</span></>
                  )}
                </strong>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  <input type="checkbox" checked={showBoxOverlay} onChange={e => setShowBoxOverlay(e.target.checked)} />
                  Overlay boxes on preview
                </label>
              </div>
              <details className="wb-tech-details" open={boxErrors > 0 || boxAdvisories > 0}>
                <summary>View print boxes (P{activePdfMeta?.pageNumber ?? 1} coordinates &amp; sources)</summary>
              {activeBoxMeta ? (() => {
                const trimDeltaW = activeBoxMeta.trimBox.source !== 'invalid' ? Number((activeBoxMeta.trimBox.widthIn - activeTrim.width).toFixed(4)) : 0
                const trimDeltaH = activeBoxMeta.trimBox.source !== 'invalid' ? Number((activeBoxMeta.trimBox.heightIn - activeTrim.height).toFixed(4)) : 0
                const bRect = activeBoxMeta.bleedBox.displayIn
                const tRect = activeBoxMeta.trimBox.displayIn
                const isLeftSide = effectiveView === 'left'
                const edgeMargins = bRect && tRect
                  ? {
                      top: Number((tRect.y - bRect.y).toFixed(4)),
                      bottom: Number(((bRect.y + bRect.h) - (tRect.y + tRect.h)).toFixed(4)),
                      outside: Number((isLeftSide ? (tRect.x - bRect.x) : ((bRect.x + bRect.w) - (tRect.x + tRect.w))).toFixed(4)),
                      inside: Number((isLeftSide ? ((bRect.x + bRect.w) - (tRect.x + tRect.w)) : (tRect.x - bRect.x)).toFixed(4)),
                    }
                  : null
                const fmtRaw = (raw: [number, number, number, number] | null) =>
                  raw ? `[${raw.map(n => Number(n.toFixed(2))).join(', ')}]` : 'N/A'
                return <>
                  <div className="wb-box-grid" style={{ marginTop: 8 }}>
                    <div className="wb-box-card">
                      <strong><i className="wb-box-swatch" style={{ background: '#475569' }} />MediaBox ({activeBoxMeta.mediaBox.source})</strong>
                      <code>{activeBoxMeta.mediaBox.source === 'invalid' ? 'INVALID' : `${activeBoxMeta.mediaBox.widthIn.toFixed(4)}″ × ${activeBoxMeta.mediaBox.heightIn.toFixed(4)}″`}</code>
                      <small>Raw {fmtRaw(activeBoxMeta.mediaBox.raw)}</small>
                    </div>
                    <div className="wb-box-card">
                      <strong><i className="wb-box-swatch" style={{ background: '#193c32' }} />CropBox ({activeBoxMeta.cropBox.source})</strong>
                      <code>{activeBoxMeta.cropBox.source === 'invalid' ? 'INVALID' : `${activeBoxMeta.cropBox.widthIn.toFixed(4)}″ × ${activeBoxMeta.cropBox.heightIn.toFixed(4)}″`}</code>
                      <small>Raw {fmtRaw(activeBoxMeta.cropBox.raw)}</small>
                    </div>
                    <div className="wb-box-card">
                      <strong><i className="wb-box-swatch" style={{ background: '#b45309' }} />TrimBox ({activeBoxMeta.trimBox.source})</strong>
                      <code>{activeBoxMeta.trimBox.source === 'invalid' ? 'INVALID' : `${activeBoxMeta.trimBox.widthIn.toFixed(4)}″ × ${activeBoxMeta.trimBox.heightIn.toFixed(4)}″`}</code>
                      <small>vs {activeTrim.width}×{activeTrim.height}″ trim: Δ {fmtDelta(trimDeltaW)} W, {fmtDelta(trimDeltaH)} H</small>
                    </div>
                    <div className="wb-box-card">
                      <strong><i className="wb-box-swatch" style={{ background: '#b3342d' }} />BleedBox ({activeBoxMeta.bleedBox.source})</strong>
                      <code>{activeBoxMeta.bleedBox.source === 'invalid' ? 'INVALID' : `${activeBoxMeta.bleedBox.widthIn.toFixed(4)}″ × ${activeBoxMeta.bleedBox.heightIn.toFixed(4)}″`}</code>
                      <small>
                        {edgeMargins
                          ? `Bleed→Trim: T ${edgeMargins.top.toFixed(4)}″ · B ${edgeMargins.bottom.toFixed(4)}″ · Out ${edgeMargins.outside.toFixed(4)}″ · In ${edgeMargins.inside.toFixed(4)}″`
                          : `Raw ${fmtRaw(activeBoxMeta.bleedBox.raw)}`}
                      </small>
                    </div>
                  </div>
                  <p className={'wb-box-note ' + (activeBoxMeta.severity === 'error' ? 'wb-box-warn' : activeBoxMeta.severity === 'advisory' ? 'wb-box-advisory' : '')} style={{ marginTop: 8 }}>
                    <strong>P{activeBoxMeta.pageNumber}</strong> (Rotate {activeBoxMeta.rotate}° [{activeBoxMeta.rotateSource}] · UserUnit {activeBoxMeta.userUnit} [{activeBoxMeta.userUnitSource}]): {activeBoxMeta.summary}
                  </p>
                  <p className="wb-box-note" style={{ marginTop: 4 }}>
                    Note: Page-box coordinates measure PDF geometry only — they cannot verify whether artwork fills the bleed area or guarantee KDP acceptance. Turn off printer/crop marks in InDesign/Canva and inspect final files in KDP Print Previewer.
                  </p>
                </>
              })() : (
                <p className="wb-box-note">Page P{activePdfMeta?.pageNumber} was not included in the partial print-box scan. Click “Re-check print boxes” to inspect all pages.</p>
              )}
              </details>
            </div>
          )}
          {pdfBook && deepReport && (() => {
            const activeLowImages = activeDeepMeta ? activeDeepMeta.imagePlacements.filter(img => img.below300) : []
            const st = deepReport.structure
            const invokedOnlyTranspPages = st.transparencyGroupInvokedPages.filter(p => !st.transparencyUsedPages.includes(p))
            const declaredOnlyTranspPages = st.transparencyDeclaredPages.filter(
              p => !st.transparencyUsedPages.includes(p) && !st.transparencyGroupInvokedPages.includes(p),
            )
            const annotSubEntries = Object.entries(st.annotationBySubtype).sort(([a], [b]) => a.localeCompare(b))
            const hasDeepAlerts = unembeddedDrawnCount > 0 || lowPpiCount > 0 || structFlagsCount > 0 || Boolean(activeDeepMeta?.coverageGaps.length)
            return (
            <div className="wb-box-panel wb-deep-panel" aria-label="PDF fonts, embedded image PPI and structure inspection">
              <div className="wb-box-head">
                <strong>
                  Fonts, Images &amp; Structure ({deepReport.inspectedPages}/{deepReport.totalPages}p{deepReport.partial ? ' · Partial' : ''})
                  {' · '}
                  <span className={unembeddedDrawnCount > 0 ? 'wb-batch-warn' : deepIsPartial ? 'wb-batch-near' : 'wb-batch-ok'}>
                    {unembeddedDrawnCount} unembedded drawn font{unembeddedDrawnCount === 1 ? '' : 's'}
                  </span>
                  {unembeddedUnusedCount > 0 && (
                    <>{' · '}<span className="wb-batch-near">{unembeddedUnusedCount} unused unembedded</span></>
                  )}
                  {' · '}
                  <span className={lowPpiCount > 0 ? 'wb-batch-warn' : deepIsPartial ? 'wb-batch-near' : 'wb-batch-ok'}>
                    {lowPpiCount} image placement{lowPpiCount === 1 ? '' : 's'} &lt; 300 PPI
                  </span>
                  {' · '}
                  <span className={structFlagsCount > 0 ? 'wb-batch-near' : deepIsPartial ? 'wb-batch-near' : 'wb-batch-ok'}>
                    {structFlagsCount} KDP structure flag{structFlagsCount === 1 ? '' : 's'}
                  </span>
                  {' · '}
                  <span>{deepReport.totalRasterPlacements} raster / {deepReport.totalMaskPlacements} mask</span>
                  {deepReport.uncheckedPages > 0 && (
                    <>{' · '}<span className="wb-batch-warn">{deepReport.uncheckedPages} unchecked</span></>
                  )}
                </strong>
              </div>
              {activeLowImages.length > 0 && (
                <div className="wb-box-grid">
                  {activeLowImages.map((img, idx) => (
                    <div key={`low-${img.resourceName}-${idx}`} className="wb-box-card" style={{ borderColor: '#cf8f7d', background: '#fff9f5' }}>
                      <strong className="wb-batch-warn">
                        Page {img.pageNumber} · {img.minPpi} PPI{img.printedWidthIn !== null && img.printedHeightIn !== null ? ` at ${fmtIn(img.printedWidthIn)}″ × ${fmtIn(img.printedHeightIn)}″` : ''}
                      </strong>
                      <code>{img.ppiX} × {img.ppiY} PPI (&lt; 300) · {img.pixelWidth}×{img.pixelHeight} px</code>
                      <small>Use a higher-resolution image or print it smaller.</small>
                    </div>
                  ))}
                </div>
              )}
              {activeDeepMeta && activeDeepMeta.coverageGaps.length > 0 && (
                <p className="wb-box-note wb-box-advisory">
                  P{activeDeepMeta.pageNumber} coverage gaps (report marked PARTIAL): {activeDeepMeta.coverageGaps.join(', ')}.
                </p>
              )}
              <details className="wb-tech-details" open={hasDeepAlerts}>
                <summary>View font, image &amp; structure details (P{activePdfMeta?.pageNumber ?? 1} · {deepReport.fonts.length} fonts · {structFlagsCount} structure flags)</summary>
              <div className="wb-box-grid" style={{ marginTop: 8 }}>
                <div className="wb-box-card">
                  <strong>Bookmarks &amp; Annotations</strong>
                  <code className={(st.outlineCount > 0 || st.annotationTotal > 0) ? 'wb-batch-near' : ''}>
                    {st.outlineCount} outline{st.outlineCount === 1 ? '' : 's'} · {st.annotationTotal} annotation{st.annotationTotal === 1 ? '' : 's'}
                  </code>
                  <small>
                    {annotSubEntries.length > 0
                      ? `${annotSubEntries.map(([k, v]) => `${k}: ${v}`).join(', ')}${st.linkedWidgetCount > 0 ? ` (${st.linkedWidgetCount} linked to AcroForm)` : ''} · P${st.annotationPages.slice(0, 6).join(', P')}${st.annotationPages.length > 6 ? '…' : ''}`
                      : 'No annotations or comments found (empty arrays ignored).'}
                  </small>
                </div>
                <div className="wb-box-card">
                  <strong>Forms (AcroForm / XFA)</strong>
                  <code className={(st.acroFormFieldCount > 0 || st.xfa !== 'none') ? 'wb-batch-near' : ''}>
                    {st.acroFormFieldCount} field{st.acroFormFieldCount === 1 ? '' : 's'} · XFA: {st.xfa}
                  </code>
                  <small>
                    {st.acroFormPresent && st.acroFormEmpty
                      ? 'Empty AcroForm container (0 fields, no XFA).'
                      : (st.acroFormFieldCount > 0 || st.xfa !== 'none')
                        ? 'KDP requires static print PDFs without interactive form fields.'
                        : 'No interactive form fields or XFA packets found.'}
                  </small>
                </div>
                <div className="wb-box-card">
                  <strong>Layers (OCG) &amp; Transparency</strong>
                  <code className={(st.ocgDeclaredCount > 0 || st.transparencyUsedPages.length > 0 || invokedOnlyTranspPages.length > 0) ? 'wb-batch-near' : ''}>
                    {st.ocgDeclaredCount} OCG declared · {st.transparencyUsedPages.length}p painted transparency{invokedOnlyTranspPages.length > 0 ? ` · ${invokedOnlyTranspPages.length}p invoked group` : ''}
                  </code>
                  <small>
                    {st.ocgUsedPages.length > 0 ? `OCG content: P${st.ocgUsedPages.slice(0, 6).join(', P')}${st.ocgUsedPages.length > 6 ? '…' : ''}. ` : ''}
                    {st.ocgAnnotPages.length > 0 ? `OCG annotations: P${st.ocgAnnotPages.slice(0, 6).join(', P')}${st.ocgAnnotPages.length > 6 ? '…' : ''}. ` : ''}
                    {st.transparencyUsedPages.length > 0
                      ? `Painted transparency: P${st.transparencyUsedPages.slice(0, 6).join(', P')}${st.transparencyUsedPages.length > 6 ? '…' : ''}. `
                      : ''}
                    {invokedOnlyTranspPages.length > 0
                      ? `Invoked transparency group (verify visual effect by rendering): P${invokedOnlyTranspPages.slice(0, 6).join(', P')}${invokedOnlyTranspPages.length > 6 ? '…' : ''}. `
                      : ''}
                    {declaredOnlyTranspPages.length > 0
                      ? `Declared only (not invoked): P${declaredOnlyTranspPages.slice(0, 6).join(', P')}${declaredOnlyTranspPages.length > 6 ? '…' : ''}.`
                      : (st.ocgDeclaredCount === 0 && st.ocgUsedPages.length === 0 && st.ocgAnnotPages.length === 0 && st.transparencyUsedPages.length === 0 && invokedOnlyTranspPages.length === 0 ? 'No OCG layers or active transparency detected.' : 'Flatten layers & transparency in your source app before upload.')}
                  </small>
                </div>
              </div>
              {deepReport.fonts.length > 0 && (
                <div className="wb-deep-list" style={{ marginTop: 8 }}>
                  {deepReport.fonts.map(f => {
                    const isDrawnAlert = f.status === 'NOT_EMBEDDED' && f.usedPages.length > 0
                    return (
                    <div key={f.id} className="wb-box-card">
                      <strong>
                        <span className={isDrawnAlert ? 'wb-batch-warn' : f.status === 'NOT_EMBEDDED' || f.status === 'EMBEDDED_SUBSET' || f.status === 'TYPE3' ? 'wb-batch-near' : 'wb-batch-ok'}>
                          {f.status}
                        </span>
                        {' · '}{f.baseFont}
                      </strong>
                      <small>
                        {f.subtype}{f.streamKey ? ` (${f.streamKey})` : ''}
                        {' · '}
                        {f.usedPages.length > 0 ? `Drawn: P${f.usedPages.slice(0, 6).join(', P')}${f.usedPages.length > 6 ? '…' : ''}` : 'Not drawn'}
                        {f.selectedOnlyPages.length > 0 ? ` · Selected only (no text): P${f.selectedOnlyPages.slice(0, 4).join(', P')}` : ''}
                        {f.declaredOnlyPages.length > 0 ? ` · Declared only: P${f.declaredOnlyPages.slice(0, 4).join(', P')}` : ''}
                      </small>
                    </div>
                    )
                  })}
                </div>
              )}
              {activeDeepMeta ? (
                activeDeepMeta.imagePlacements.length > 0 ? (
                  <div className="wb-box-grid" style={{ marginTop: 8 }}>
                    {activeDeepMeta.imagePlacements.map((img, idx) => (
                      <div key={`${img.resourceName}-${idx}`} className="wb-box-card">
                        <strong>
                          P{img.pageNumber} · /{img.resourceName} ({img.kind})
                        </strong>
                        <code className={img.below300 ? 'wb-batch-warn' : ''}>
                          {img.singular
                            ? 'UNKNOWN (singular matrix)'
                            : `${img.ppiX} × ${img.ppiY} PPI${img.below300 ? ' (< 300)' : ''}`}
                        </code>
                        <small>
                          {img.pixelWidth}×{img.pixelHeight} px
                          {img.printedWidthIn !== null && img.printedHeightIn !== null
                            ? ` @ ${img.printedWidthIn}″ × ${img.printedHeightIn}″`
                            : ''}
                          {img.sheared ? ' · sheared' : ''}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="wb-box-note" style={{ marginTop: 8 }}>P{activeDeepMeta.pageNumber}: No image XObject placements found in page content stream.</p>
                )
              ) : (
                <p className="wb-box-note" style={{ marginTop: 8 }}>Page P{activePdfMeta?.pageNumber} was not included in the partial font/image scan.</p>
              )}
              <p className="wb-box-note" style={{ marginTop: 8 }}>
                Scope: Checks PDF font embedding streams (KDP recommends full embedding and also accepts Embedded Subset; verify licensing &amp; missing glyphs separately), per-placement raster PPI via CTM without decoding image pixels, and KDP G202145060 print-readiness structure flags (bookmarks, annotations, AcroForm/XFA, OCG layers, declared vs. used transparency — counts and types only; comment bodies, URLs, bookmark titles, and field values are omitted). Does not rewrite PDFs or judge visual sharpness.
              </p>
              </details>
            </div>
            )
          })()}
          {flaggedCount > 0 && (
            <div className="wb-batch-upsell">
              <span>
                Page-size mismatch on {flaggedCount} page{flaggedCount === 1 ? '' : 's'} (planned tool: PDF Page-Box Calibration for 24–828 page books when existing bleed artwork is present).
              </span>
              <button
                type="button"
                className="wb-upsell-btn"
                onClick={() => onRequestWaitlist ? onRequestWaitlist('calibration') : document.getElementById('founder')?.scrollIntoView({ behavior: 'smooth' })}
              >
                Join free waitlist for PDF Page-Box Calibration →
              </button>
              <small>Planned feature · $19 per book · No payment today.</small>
            </div>
          )}
        </div>
        })()}
        {exportStatus && <p role="status" className="wb-exported">✓ {exportStatus}</p>}
        {combinedAlert && <p role="alert" className="wb-error">{combinedAlert}</p>}
        <div className="wb-details">
          <div className="wb-spec">
            <span>
              {geometry.hardcover
                ? `Case Laminate Preview · ${fmtMm(geometry.hardcover.fullWidthMm)} × ${fmtMm(geometry.hardcover.fullHeightMm)} mm (${fmtIn(geometry.width)}″ × ${fmtIn(geometry.height)}″)`
                : `Target at 300 DPI · Set editor canvas to ${fmtIn(geometry.width)}″ × ${fmtIn(geometry.height)}″`}
            </span>
            <strong>{geometry.hardcover ? `${fmtMm(geometry.hardcover.fullWidthMm)} × ${fmtMm(geometry.hardcover.fullHeightMm)} mm` : `${target} px`}</strong>
            <small>
              {geometry.hardcover
                ? `${fmtIn(geometry.width)} × ${fmtIn(geometry.height)} in (${target} px @ 300 DPI) · Board ${fmtMm(geometry.hardcover.frontBoardWidthMm)} × ${fmtMm(geometry.hardcover.frontBoardHeightMm)} mm · Spine ${fmtMm(geometry.hardcover.spineMm)} mm · 15 mm wrap / 10 mm hinge`
                : <>
                    {fmtIn(geometry.width)} × {fmtIn(geometry.height)} in{' '}
                    {effectiveView === 'cover'
                      ? `· ${effectiveDirection.toUpperCase()} full-wrap cover (${fmtIn(geometry.spineWidth)}″ spine${geometry.printedPages !== pages ? `, ${pages}→${geometry.printedPages} printed p` : ''})`
                      : effectiveView === 'spread' ? `· full spread (${effectiveDirection.toUpperCase()})` : `· single page (${effectiveDirection.toUpperCase()})`}
                  </>}
            </small>
          </div>
          <div className="wb-checks" aria-live="polite">
            {activePdfMeta?.readError ? <>
              <div className="wb-status-line">
                <span className="wb-fail">! Read error (P{activePdfMeta.pageNumber})</span>
              </div>
              <small>{activePdfMeta.readError}</small>
            </> : pdfDiagnosis && activePdfMeta ? <>
              <div className="wb-status-line">
                {coverMultiPageWarning && pdfBook && (
                  <span className="wb-fail">! Cover must be 1 page (found {pdfBook.totalPages})</span>
                )}
                {!pageValidation.valid && (
                  <span className="wb-fail">! Out of KDP page range ({pages}p)</span>
                )}
                <span className={pdfDiagnosis.exactMatch ? 'wb-pass' : pdfDiagnosis.nearMatch ? 'wb-warn' : 'wb-fail'}>
                  {pdfDiagnosis.exactMatch
                    ? '✓ Exact page size'
                    : pdfDiagnosis.nearMatch
                      ? `~ Near target (Δ ${fmtDelta(pdfDiagnosis.widthDelta)} W, ${fmtDelta(pdfDiagnosis.heightDelta)} H)`
                      : pdfDiagnosis.missingBleed
                        ? '! Missing 0.125″ bleed'
                        : pdfDiagnosis.looksLikeSpread
                          ? '! 2-page spread detected'
                          : pdfDiagnosis.rotated
                            ? '! Orientation rotated'
                            : '! Page size mismatch'}
                </span>
              </div>
              <small>
                P{activePdfMeta.pageNumber}: {fmtIn(pdfDiagnosis.widthIn)}″ × {fmtIn(pdfDiagnosis.heightIn)}″
                {' · '}Δ {fmtDelta(pdfDiagnosis.widthDelta)} W, {fmtDelta(pdfDiagnosis.heightDelta)} H
              </small>
              <small className="wb-scope-note">Box read: {activePdfMeta.boxRead} · Page-dimension check only</small>
            </> : imgDiagnosis && artwork && <>
              <div className="wb-status-line">
                <span className={imgDiagnosis.enoughPixels ? 'wb-pass' : 'wb-fail'}>{imgDiagnosis.enoughPixels ? '✓' : '!'} {Math.floor(imgDiagnosis.dpi)} DPI</span>
                <span className={imgDiagnosis.matchesShape ? 'wb-pass' : 'wb-fail'}>{imgDiagnosis.matchesShape ? '✓ Aspect ratio fits' : '! Aspect ratio mismatch'}</span>
              </div>
              <small>Source: {numberPair(artwork.naturalWidth, artwork.naturalHeight)} px</small>
            </>}
          </div>
        </div>
        {hasIssue && (
          <p className="wb-notice">
            {pdfDiagnosis ? (
              pdfDiagnosis.nearMatch
                ? `This page is slightly off the target dimension (${fmtIn(pdfDiagnosis.widthIn)}" × ${fmtIn(pdfDiagnosis.heightIn)}" vs ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}", Δ ${fmtDelta(pdfDiagnosis.widthDelta)} W / ${fmtDelta(pdfDiagnosis.heightDelta)} H). Re-export at exact ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}" (${target} px @ 300 DPI) and confirm in KDP Print Previewer.`
                : pdfDiagnosis.missingBleed
                  ? `This PDF page matches the exact trim size (${fmtIn(pdfDiagnosis.widthIn)}" × ${fmtIn(pdfDiagnosis.heightIn)}") without the extra 0.125" outer bleed. In Canva or Photoshop, set your canvas to ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}" (${target} px at 300 DPI) and extend artwork into the red bleed zone.`
                  : pdfDiagnosis.looksLikeSpread
                    ? `This PDF page is wide enough to be a 2-page spread (${fmtIn(pdfDiagnosis.widthIn)}" × ${fmtIn(pdfDiagnosis.heightIn)}"). KDP expects separate single pages (${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}") in your uploaded interior PDF.`
                    : `PDF page measures ${fmtIn(pdfDiagnosis.widthIn)}" × ${fmtIn(pdfDiagnosis.heightIn)}" (Δ ${fmtDelta(pdfDiagnosis.widthDelta)} W, ${fmtDelta(pdfDiagnosis.heightDelta)} H vs ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}"). Resize to match target dimensions or check if another trim size is selected.`
            ) : (
              `${!imgDiagnosis?.enoughPixels ? 'Use a higher-resolution original. ' : ''}${!imgDiagnosis?.matchesShape ? 'The preview crops the image to fill the sheet — reframe your artwork. ' : ''}Canva/Photoshop exact custom size: ${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}" (${target} px at 300 DPI).`
            )}
          </p>
        )}
        {artwork?.sample && binding === 'paperback' && trim.id === 'square' && effectiveView === 'right' && bleed && <p className="wb-caption">Sample proof · Inspect the ear and the caption along the trim line — or drop your own KDP PDF/PNG above.</p>}
        {effectiveView === 'spread' && <p className="wb-caption">Use the spread to inspect the binding. Prepare separate single pages for your final KDP interior PDF.</p>}
        {binding === 'paperback' && effectiveView === 'cover' && (
          <p className="wb-caption">
            {effectiveDirection === 'rtl'
              ? 'Right-to-left (RTL) paperback wrap (KDP supports Hebrew, Yiddish & Japanese): front cover on left, back cover on right, ISBN barcode at lower-left of back cover near spine. Keep words off spine folds and leave 0.0625″ clear margin on both sides of spine text.'
              : 'Left-to-right (LTR) wrap: back cover on left, front cover on right (switch to RTL above for Hebrew, Yiddish, or Japanese paperbacks). Keep words off spine folds, leave 0.0625″ margin on both sides of spine text, and keep the 2.0″ × 1.2″ ISBN zone clear.'}
          </p>
        )}
        {binding === 'hardcover' && <p className="wb-caption"><strong>Hardcover Case Laminate Preview (LTR):</strong> Dimensions match KDP US Cover Calculator outputs (15 mm wrap, 10 mm hinge inside boards, 76–550 pages, exact odd page counts; note KDP Help lists 0.51″ / 15 mm and 75–550p). Because KDP’s official downloaded hardcover PDF template can differ by ~0.003″ in page-box rounding, use this view for layout sizing and always verify final print files against <a href="https://kdp.amazon.com/cover-calculator" target="_blank" rel="noreferrer">KDP’s official Cover Calculator ↗</a>.</p>}
      </div>
    </div>
    <div className="wb-decoder" id="rejection-decoder">
      <div className="wb-decoder-bar">
        <div>
          <strong>Got an Amazon KDP rejection email or Print Previewer warning?</strong>
          <span>Paste it to decode common KDP issues, extract page numbers, and auto-set the Workbench preset locally.</span>
        </div>
        <button
          type="button"
          className="wb-decoder-toggle"
          aria-expanded={decoderOpen}
          aria-controls={decoderOpen ? 'wb-decoder-body' : undefined}
          onClick={() => setDecoderOpen(v => !v)}
        >
          {decoderOpen ? 'Hide decoder' : 'Decode rejection email'}
        </button>
      </div>
      {decoderOpen && (
        <div className="wb-decoder-body" id="wb-decoder-body">
          <label className="wb-decoder-label" htmlFor="wb-decoder-input">
            Paste KDP rejection email or Print Previewer message (runs 100% locally · never uploaded or exported)
          </label>
          <textarea
            id="wb-decoder-input"
            className="wb-decoder-textarea"
            rows={4}
            value={decoderText}
            onChange={e => {
              decoderVersionRef.current += 1
              setDecoderText(e.target.value)
              if (decoderResult) setDecoderResult(null)
              if (decoderStatus) setDecoderStatus('')
              if (decoderLoading) setDecoderLoading(false)
            }}
            placeholder={'Example: "Add 0.125\\" (3.2 mm) bleed... expected 8.625 x 8.75, submitted 8.5 x 8.5 on page 2. Unembedded font errors on page 3."'}
          />
          <div className="wb-decoder-actions">
            <button
              type="button"
              className="wb-primary-review"
              disabled={decoderLoading || !decoderText.trim()}
              onClick={() => { void runRejectionDecode() }}
            >
              {decoderLoading ? 'Decoding…' : 'Decode locally'}
            </button>
            <button
              type="button"
              className="wb-batch-filter"
              disabled={decoderLoading}
              onClick={() => { void loadSampleRejectionEmail() }}
            >
              Try sample email
            </button>
            <button
              type="button"
              className="wb-batch-filter"
              disabled={!decoderText && !decoderResult}
              onClick={() => { setDecoderText(''); setDecoderResult(null); setDecoderStatus('') }}
            >
              Clear
            </button>
            {decoderStatus && <span className="wb-decoder-status" role="status">{decoderStatus}</span>}
          </div>
          <p className="wb-decoder-note">
            Keyword-based helper calibrated to KDP Help &amp; Previewer patterns (exact Amazon phrasing changes over time). Final approval always stays with KDP Print Previewer.
          </p>
          {decoderResult && (
            <div className="wb-decoder-results" aria-live="polite">
              <div className="wb-decoder-summary">
                <strong>
                  {decoderResult.unrecognized
                    ? 'No standard KDP rejection phrase matched yet'
                    : `Decoded ${decoderResult.issues.length} KDP issue${decoderResult.issues.length === 1 ? '' : 's'}`}
                </strong>
                {decoderResult.detectedDimensions.length > 0 && (
                  <span className="wb-decoder-meta">Dimensions mentioned: {decoderResult.detectedDimensions.join(', ')}</span>
                )}
                {decoderResult.extractedPages.length > 0 && (
                  <div className="wb-decoder-pages">
                    <span>Pages cited:</span>
                    {decoderResult.extractedPages.map(p => (
                      pdfBook && p <= pdfBook.totalPages ? (
                        <button
                          key={p}
                          type="button"
                          className="wb-batch-filter"
                          onClick={() => { setActiveIndex(p - 1); sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
                        >
                          Jump P{p}
                        </button>
                      ) : (
                        <span key={p} className="wb-decoder-page-pill">P{p}</span>
                      )
                    ))}
                  </div>
                )}
                {decoderResult.suggestedPreset && (
                  <div className="wb-decoder-preset-row">
                    <span>Suggested Workbench update: <b>{decoderResult.suggestedPreset.summary}</b></span>
                    <button
                      type="button"
                      className="wb-sample-pdf-btn"
                      onClick={() => { if (decoderResult.suggestedPreset) applyDecodedPreset(decoderResult.suggestedPreset) }}
                    >
                      Apply detected preset
                    </button>
                  </div>
                )}
                {!decoderResult.suggestedPreset && decoderResult.presetChoices.length > 0 && (
                  <div className="wb-decoder-preset-row">
                    <span>Multiple trim sizes found — pick the intended KDP target:</span>
                    <div className="wb-decoder-actions">
                      {decoderResult.presetChoices.map(choice => (
                        <button
                          key={choice.summary}
                          type="button"
                          className="wb-sample-pdf-btn"
                          onClick={() => applyDecodedPreset(choice)}
                        >
                          Use {choice.summary}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {decoderResult.unrecognized ? (
                <p className="wb-decoder-empty">
                  Try pasting the exact bullet line from KDP Print Previewer (e.g. mentions of bleed, trim size, gutter, spine, fonts, 300 DPI, transparency, or crop marks) — or drop your PDF into the Workbench above to run all 3 local checks directly.
                </p>
              ) : (
                <>
                  <div className="wb-decoder-grid">
                    {decoderResult.issues.map(issue => (
                      <div key={issue.id} className="wb-decoder-card">
                        <div className="wb-decoder-card-head">
                          <strong>{issue.title}</strong>
                          <span className="wb-decoder-basis">{issue.basis}</span>
                        </div>
                        <p><b>Why:</b> {issue.whyItHappens}</p>
                        <p><b>Check here:</b> {issue.whatToCheck}</p>
                        <p><b>Next step:</b> {issue.nextAction}</p>
                        {issue.guideHref && issue.guideLabel && (
                          <a href={issue.guideHref}>{issue.guideLabel} →</a>
                        )}
                      </div>
                    ))}
                  </div>
                  {decoderResult.fixRecipes.length > 0 && (
                    <details className="wb-fix-recipes" open aria-label="Decoder matched fix steps">
                      <summary>Matched app-by-app fix steps ({decoderResult.fixRecipes.length} recipe{decoderResult.fixRecipes.length === 1 ? '' : 's'})</summary>
                      <div className="wb-fix-grid">
                        {decoderResult.fixRecipes.map(recipe => (
                          <div key={recipe.id} className="wb-fix-card">
                            <strong>{recipe.title}</strong>
                            <p>{recipe.summary}</p>
                            <ul>
                              {recipe.steps.map(step => (
                                <li key={step.app}><b>{step.app}:</b> {step.text}</li>
                              ))}
                            </ul>
                            <a href={recipe.guideHref}>{recipe.guideLabel} →</a>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  </section>
}
