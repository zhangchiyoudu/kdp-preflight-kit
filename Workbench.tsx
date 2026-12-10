import { useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { diagnose, pageGeometry, paperStocks, trims } from './geometry'
import type { Geometry, PageView, PaperStock, Trim } from './geometry'
import sampleUrl from './sample.svg'
import './workbench.css'

export type WorkbenchPreset = { trimId: Trim['id']; view: PageView; token: number }
type Guides = { trim: boolean; safe: boolean; gutter: boolean }
type Artwork = { image: HTMLImageElement; name: string; sample: boolean }
type BatchPage = { id: string; name: string; image: HTMLImageElement; url: string }
const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
const maxBatchPages = 60
const numberPair = (w: number, h: number) => `${w} × ${h}`
const fmtIn = (n: number) => Number(n.toFixed(3)).toString()

function loadImageFile(file: File, index: number): Promise<BatchPage | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => resolve({ id: `${index}-${file.name}-${file.size}`, name: file.name, image, url })
    image.onerror = () => { URL.revokeObjectURL(url); resolve(null) }
    image.src = url
  })
}

function drawSheetInches(
  ctx: CanvasRenderingContext2D,
  artwork: Artwork | null,
  geometry: Geometry,
  guides: Guides,
  pixelRatio: number,
  scale: number,
) {
  const { width, height, bleed, outerSafe, pageWidth, gutter, view } = geometry
  ctx.fillStyle = '#fffcf0'
  ctx.fillRect(0, 0, width, height)
  if (artwork) {
    const image = artwork.image
    const fill = Math.max(width / image.naturalWidth, height / image.naturalHeight)
    const w = image.naturalWidth * fill
    const h = image.naturalHeight * fill
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
  }
  if (view === 'cover') {
    const { trimWidth, spineWidth } = geometry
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
    }
    if (guides.safe) {
      const inset = 0.125
      const coverPanels = [
        { x: bleed + inset, w: trimWidth - 2 * inset },
        { x: spineX + spineWidth + inset, w: trimWidth - 2 * inset },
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
      }
      // KDP reserved ISBN barcode area: 2.0" × 1.2" on lower-right of back cover (0.25" from bottom trim and spine)
      const bcW = 2.0
      const bcH = 1.2
      const bcX = spineX - 0.25 - bcW
      const bcY = height - bleed - 0.25 - bcH
      if (bcX > bleed + 0.1 && bcY > bleed + 0.1) {
        ctx.fillStyle = 'rgba(255,253,246,.88)'
        ctx.fillRect(bcX, bcY, bcW, bcH)
        ctx.strokeStyle = '#193c32'
        ctx.lineWidth = 1.3 * pixelRatio / scale
        ctx.strokeRect(bcX, bcY, bcW, bcH)
        ctx.fillStyle = '#193c32'
        ctx.font = '600 0.2px "SFMono-Regular", Consolas, monospace'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('ISBN BARCODE', bcX + bcW / 2, bcY + bcH / 2 - 0.14)
        ctx.font = '500 0.15px "Helvetica Neue", Arial, sans-serif'
        ctx.fillStyle = '#526159'
        ctx.fillText('2.0" × 1.2" KDP zone', bcX + bcW / 2, bcY + bcH / 2 + 0.16)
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

function paintSheet(canvas: HTMLCanvasElement, artwork: Artwork | null, geometry: Geometry, guides: Guides) {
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
  drawSheetInches(ctx, artwork, geometry, guides, density, scale)
}

function renderProofReportCanvas(
  artwork: Artwork,
  trim: Trim,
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

  const diagnosis = diagnose(artwork.image.naturalWidth, artwork.image.naturalHeight, geometry)
  const passed = diagnosis.enoughPixels && diagnosis.matchesShape

  // Editorial paper canvas background
  ctx.fillStyle = '#faf8f1'
  ctx.fillRect(0, 0, reportW, reportH)

  // Header band
  ctx.fillStyle = '#193c32'
  ctx.fillRect(0, 0, reportW, headerH)
  ctx.fillStyle = '#faf8f1'
  ctx.font = '600 22px Georgia, serif'
  ctx.fillText('The Proof Desk  ·  KDP Preflight Verification Report', pad, 51)

  const badgeText = passed ? 'PASS · PRINT-READY 300 DPI' : 'ACTION NEEDED · SEE DIAGNOSTICS'
  ctx.font = '700 16px "SFMono-Regular", Consolas, monospace'
  const badgeW = Math.ceil(ctx.measureText(badgeText).width) + 34
  const badgeX = reportW - pad - badgeW
  ctx.fillStyle = passed ? '#2a6b4b' : '#b3342d'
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

  const viewLabel = view === 'cover'
    ? 'Full-Wrap Cover + Spine'
    : view === 'spread' ? '2-Page Spread' : view === 'left' ? 'Single (Left)' : 'Single (Right)'
  const trimSummary = view === 'cover'
    ? `Cover ${trim.width}" × ${trim.height}"  ·  ${pages}p ${geometry.paper.label.split(' ')[0]}  ·  Spine ${fmtIn(geometry.spineWidth)}"`
    : `Trim ${trim.width}" × ${trim.height}"  ·  ${bleed ? 'With Bleed' : 'No Bleed'}  ·  ${viewLabel}  ·  ${pages}p (${geometry.gutter}" gutter)`
  const fileLabel = `Artwork: ${artwork.name.length > 48 ? artwork.name.slice(0, 45) + '…' : artwork.name}`

  ctx.fillStyle = '#193c32'
  ctx.font = '700 20px Georgia, serif'
  ctx.fillText(trimSummary, pad, fy + 44)
  ctx.fillStyle = '#4e5f55'
  ctx.font = '500 16px "Helvetica Neue", Arial, sans-serif'
  ctx.fillText(fileLabel, pad, fy + 76)

  // Right-aligned metrics
  const targetStr = `Target 300 DPI: ${geometry.targetWidth} × ${geometry.targetHeight} px (${fmtIn(geometry.width)}" × ${fmtIn(geometry.height)}")`
  const sourceStr = `Measured: ${artwork.image.naturalWidth} × ${artwork.image.naturalHeight} px · ${Math.floor(diagnosis.dpi)} DPI · ${diagnosis.matchesShape ? 'Aspect ratio fits' : 'Aspect ratio mismatch'}`
  ctx.textAlign = 'right'
  ctx.fillStyle = '#193c32'
  ctx.font = '600 16px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(targetStr, reportW - pad, fy + 44)
  ctx.fillStyle = passed ? '#25533b' : '#963c2b'
  ctx.font = '700 16px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(sourceStr, reportW - pad, fy + 76)
  ctx.textAlign = 'left'

  // Legend row
  const ly = fy + 118
  const legendItems = view === 'cover'
    ? [
        { color: 'rgba(207,51,37,.78)', label: 'Red: 0.125" outer cover bleed' },
        { color: '#ab680a', label: 'Amber dashed: Cover safe margin + 2"×1.2" ISBN zone' },
        { color: 'rgba(24,62,57,.5)', label: `Spine: ${fmtIn(geometry.spineWidth)}" (${geometry.spineTextAllowed ? 'spine text OK' : '<79p no spine text'})` },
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
    lx += Math.ceil(ctx.measureText(item.label).width) + 56
  }

  ctx.textAlign = 'right'
  ctx.fillStyle = '#6c796e'
  ctx.font = '500 14px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(`Generated client-side · ${new Date().toISOString().slice(0, 10)}`, reportW - pad, ly)
  ctx.textAlign = 'left'

  return canvas
}

export default function Workbench({ preset }: { preset?: WorkbenchPreset | null }) {
  const [trim, setTrim] = useState<Trim>(trims[0])
  const [bleed, setBleed] = useState(true)
  const [view, setView] = useState<PageView>('right')
  const [paper, setPaper] = useState<PaperStock>(paperStocks[0])
  const [pageText, setPageText] = useState('32')
  const [pages, setPages] = useState(32)
  const [guides, setGuides] = useState<Guides>({ trim: true, safe: true, gutter: true })
  const [zoom, setZoom] = useState(1)
  const [batch, setBatch] = useState<BatchPage[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [sampleArt, setSampleArt] = useState<Artwork | null>(null)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [pending, setPending] = useState(false)
  const [exportStatus, setExportStatus] = useState('')
  const batchRef = useRef<BatchPage[]>([])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const geometry = pageGeometry(trim, bleed, view, pages, paper)
  const target = numberPair(geometry.targetWidth, geometry.targetHeight)
  const activeBatchPage = batch[activeIndex] ?? null
  const artwork: Artwork | null = activeBatchPage
    ? { image: activeBatchPage.image, name: activeBatchPage.name, sample: false }
    : sampleArt
  const diagnosis = artwork ? diagnose(artwork.image.naturalWidth, artwork.image.naturalHeight, geometry) : null
  const batchDiagnostics = batch.map((page, idx) => {
    const result = diagnose(page.image.naturalWidth, page.image.naturalHeight, geometry)
    return { page, idx, result, pass: result.enoughPixels && result.matchesShape }
  })
  const flaggedCount = batchDiagnostics.filter(item => !item.pass).length
  const visibleBatch = flaggedOnly && flaggedCount > 0 ? batchDiagnostics.filter(item => !item.pass) : batchDiagnostics

  useEffect(() => {
    if (!preset) return
    const nextTrim = trims.find(t => t.id === preset.trimId)
    if (nextTrim) setTrim(nextTrim)
    setView(preset.view)
    setBleed(true)
    setExportStatus('')
  }, [preset])

  useEffect(() => {
    let current = true
    const image = new Image()
    setPending(true)
    image.onload = () => {
      if (!current) return
      setSampleArt({ image, name: 'Sample illustration', sample: true })
      setPending(false)
    }
    image.onerror = () => {
      if (!current) return
      setError('Sample preview could not be loaded.')
      setPending(false)
    }
    image.src = sampleUrl
    return () => { current = false }
  }, [])

  useEffect(() => {
    batchRef.current = batch
  }, [batch])

  useEffect(() => {
    return () => { batchRef.current.forEach(item => URL.revokeObjectURL(item.url)) }
  }, [])

  useEffect(() => {
    if (flaggedCount === 0 && flaggedOnly) setFlaggedOnly(false)
  }, [flaggedCount, flaggedOnly])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const currentGeometry = pageGeometry(trim, bleed, view, pages, paper)
    const redraw = () => paintSheet(canvas, artwork, currentGeometry, guides)
    redraw()
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [artwork, trim, bleed, view, pages, paper, guides, zoom])

  async function chooseImages(list?: FileList | File[]) {
    const raw = list ? Array.from(list) : []
    if (raw.length === 0) return
    const supported = raw
      .filter(f => imageTypes.includes(f.type))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    if (supported.length === 0) {
      setError('Choose PNG, JPEG, or WebP images.')
      return
    }
    const capped = supported.slice(0, maxBatchPages)
    setPending(true)
    setError('')
    setExportStatus('')
    const loaded = (await Promise.all(capped.map((f, i) => loadImageFile(f, i)))).filter((p): p is BatchPage => p !== null)
    setPending(false)
    if (loaded.length === 0) {
      setError('These images could not be opened. Try another PNG, JPEG, or WebP file.')
      return
    }
    batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
    setBatch(loaded)
    const firstFlagged = loaded.findIndex(item => {
      const check = diagnose(item.image.naturalWidth, item.image.naturalHeight, geometry)
      return !check.enoughPixels || !check.matchesShape
    })
    setActiveIndex(firstFlagged >= 0 ? firstFlagged : 0)
    setFlaggedOnly(false)
    setZoom(1)
    if (supported.length > maxBatchPages) {
      setError(`Loaded first ${maxBatchPages} of ${supported.length} images to keep browser memory fast.`)
    } else if (supported.length < raw.length) {
      setError(`Skipped ${raw.length - supported.length} unsupported file(s). Only PNG, JPEG, and WebP are checked.`)
    }
  }
  function dropImage(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    void chooseImages(event.dataTransfer.files)
  }
  function loadSample() {
    batchRef.current.forEach(item => URL.revokeObjectURL(item.url))
    setBatch([])
    setActiveIndex(0)
    setFlaggedOnly(false)
    setZoom(1)
    setTrim(trims[0])
    setBleed(true)
    setView('right')
    setGuides({ trim: true, safe: true, gutter: true })
    setError('')
    setExportStatus('')
    stageRef.current?.scrollTo(0, 0)
  }
  function downloadProofPng() {
    if (!artwork) return
    const reportCanvas = renderProofReportCanvas(artwork, trim, bleed, view, pages, geometry, guides)
    if (!reportCanvas) {
      setError('Could not render proof PNG in this browser.')
      return
    }
    const filename = `kdp-preflight-${trim.width}x${trim.height}-${bleed ? 'bleed' : 'nobleed'}-${view}.png`
    const triggerDownload = (href: string, revoke?: () => void) => {
      const link = document.createElement('a')
      link.href = href
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      if (revoke) window.setTimeout(revoke, 1500)
      setExportStatus(`Saved ${filename}`)
    }
    if (reportCanvas.toBlob) {
      reportCanvas.toBlob(blob => {
        if (!blob || blob.size === 0) {
          triggerDownload(reportCanvas.toDataURL('image/png'))
          return
        }
        const url = URL.createObjectURL(blob)
        triggerDownload(url, () => URL.revokeObjectURL(url))
      }, 'image/png')
    } else {
      triggerDownload(reportCanvas.toDataURL('image/png'))
    }
  }
  async function copyAuditSummary() {
    if (batchDiagnostics.length === 0) return
    const header = `KDP Preflight Audit — ${trim.width}" × ${trim.height}" (${view === 'cover' ? `Cover · Spine ${fmtIn(geometry.spineWidth)}"` : bleed ? 'With Bleed' : 'No Bleed'}) · Target ${target} px @ 300 DPI`
    const lines = batchDiagnostics.map(({ page, idx, result, pass }) => {
      const dims = `${page.image.naturalWidth}×${page.image.naturalHeight} px`
      const status = pass
        ? `PASS (${Math.floor(result.dpi)} DPI)`
        : `FLAGGED (${!result.enoughPixels ? `${Math.floor(result.dpi)} DPI` : 'Aspect ratio mismatch'})`
      return `P${idx + 1} · ${page.name} — ${dims} — ${status}`
    })
    const summary = `${header}\nChecked: ${batch.length} · Pass: ${batch.length - flaggedCount} · Flagged: ${flaggedCount}\n\n${lines.join('\n')}`
    try {
      await navigator.clipboard.writeText(summary)
      setExportStatus(`Copied ${batch.length}-page audit summary to clipboard`)
    } catch {
      setError('Clipboard unavailable in this browser. Select individual flagged pages to inspect.')
    }
  }
  const guideOptions = view === 'cover'
    ? [
        { key: 'trim', name: 'Outer bleed', hint: '0.125″ wrap bleed (required)' },
        { key: 'safe', name: 'Safe & barcode', hint: '0.125″ trim inset + 2″×1.2″ ISBN' },
        { key: 'gutter', name: 'Spine fold', hint: `${fmtIn(geometry.spineWidth)}″ spine (${geometry.spineTextAllowed ? 'text OK' : '<79p no text'})` },
      ] as const
    : [
        { key: 'trim', name: 'Trim & bleed', hint: bleed ? '0.125″ outside trim' : 'No bleed selected' },
        { key: 'safe', name: 'Safe margin', hint: '0.25″ inside trim' },
        { key: 'gutter', name: 'Spine / gutter', hint: `${geometry.gutter}″ inside margin` },
      ] as const

  return <section className="wb" id="workbench" aria-labelledby="workbench-title">
    <div className="wb-heading">
      <div><h2 id="workbench-title">Preflight workbench</h2><p>Check interior pages, 2-page spreads, or full-wrap paperback covers against KDP print rules.</p></div>
      <a href="https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6" target="_blank" rel="noreferrer">KDP size guide ↗</a>
    </div>
    <div className="wb-shell">
      <div className="wb-controls">
        <h3>Book setup</h3>
        <label className="wb-field">Trim size
          <select value={trim.id} onChange={e => setTrim(trims.find(t => t.id === e.target.value) ?? trims[0])}>
            {trims.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label className="wb-field">Page view
          <select value={view} onChange={e => setView(e.target.value as PageView)}>
            <option value="right">Single page · right</option>
            <option value="left">Single page · left</option>
            <option value="spread">2-page spread</option>
            <option value="cover">Full-wrap cover + spine</option>
          </select>
        </label>
        {view === 'cover' ? (
          <label className="wb-field">Paper stock (spine width)
            <select value={paper.id} onChange={e => setPaper(paperStocks.find(p => p.id === e.target.value) ?? paperStocks[0])}>
              {paperStocks.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <small>{paper.thickness}″/page · Spine {fmtIn(geometry.spineWidth)}″ ({(geometry.spineWidth * 25.4).toFixed(1)} mm)</small>
          </label>
        ) : (
          <fieldset><legend>Bleed</legend><div className="wb-toggle">
            <button type="button" aria-pressed={bleed} onClick={() => setBleed(true)}>With bleed</button>
            <button type="button" aria-pressed={!bleed} onClick={() => setBleed(false)}>No bleed</button>
          </div></fieldset>
        )}
        <label className="wb-field">Total pages
          <input type="number" min={24} max={828} step={1} value={pageText} onChange={e => {
            setPageText(e.target.value)
            const value = e.target.valueAsNumber
            if (Number.isInteger(value) && value >= 24 && value <= 828) setPages(value)
          }} onBlur={() => {
            const value = pageText ? Math.min(828, Math.max(24, Math.round(Number(pageText)))) : pages
            setPages(value)
            setPageText(String(value))
          }} />
          <small>{view === 'cover' ? `24–828 pages · ${geometry.spineTextAllowed ? 'Spine text allowed (≥79p)' : 'No spine text under 79p'}` : `24–828 pages · ${geometry.gutter}″ gutter`}</small>
        </label>
        <fieldset className="wb-guides"><legend>Proofing layers</legend>
          {guideOptions.map(option => <label key={option.key} className={'wb-guide wb-' + option.key}>
            <input type="checkbox" checked={guides[option.key]} disabled={option.key === 'trim' && view !== 'cover' && !bleed}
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
          tabIndex={0} ref={stageRef} aria-label="Artwork preview. Drop an image here or use Choose image below."
          onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
          onDrop={dropImage}>
          <div className="wb-sheet-frame" style={{width: `${zoom * 100}%`}}>
            <canvas ref={canvasRef} role="img" aria-label={`Print preview for ${view === 'cover' ? 'a full-wrap cover with spine' : view === 'spread' ? 'a spread' : 'the ' + view + ' page'} with selected trim, safe and gutter overlays`}
              style={{ width: '100%', maxWidth: `${(geometry.width / geometry.height) * 372 * zoom}px`, aspectRatio: `${geometry.width} / ${geometry.height}` }} />
          </div>
          {dragging && <div className="wb-drop-caption">Drop to inspect this image</div>}
        </div>
        <div className="wb-filebar">
          <input ref={fileInput} type="file" multiple accept="image/png,image/jpeg,image/webp" hidden onChange={e => { void chooseImages(e.target.files ?? undefined); e.target.value = '' }} />
          <button type="button" className="wb-choose" onClick={() => fileInput.current?.click()}>
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 13V2m-4 4 4-4 4 4M3 12v5h14v-5"/></svg>Choose page(s)
          </button>
          <span>or drop 1–60 PNG/JPEG/WebP pages above</span>
          <button type="button" className="wb-sample" onClick={loadSample}>Load sample</button>
          <button type="button" className="wb-export" disabled={!artwork} onClick={downloadProofPng}>
            <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M10 3v10m-4-4 4 4 4-4M3 16h14"/></svg>Download Proof PNG
          </button>
        </div>
        {batch.length > 1 && <div className="wb-batch" aria-label="Batch page preflight summary">
          <div className="wb-batch-head">
            <strong>Batch check · {batch.length} pages · {batch.length - flaggedCount} pass · <span className={flaggedCount > 0 ? 'wb-batch-warn' : 'wb-batch-ok'}>{flaggedCount} flagged</span></strong>
            <div className="wb-batch-actions">
              {flaggedCount > 0 && <button type="button" className="wb-batch-filter" onClick={() => setFlaggedOnly(v => !v)}>{flaggedOnly ? `Show all (${batch.length})` : `Show flagged only (${flaggedCount})`}</button>}
              <button type="button" className="wb-batch-filter" onClick={() => { void copyAuditSummary() }}>Copy audit summary</button>
            </div>
          </div>
          <div className="wb-batch-list" role="list">
            {visibleBatch.map(({ page, idx, result, pass }) => <button key={page.id} type="button" role="listitem"
              aria-current={idx === activeIndex ? 'page' : undefined}
              className={'wb-page-chip ' + (pass ? 'wb-chip-pass' : 'wb-chip-fail') + (idx === activeIndex ? ' wb-chip-active' : '')}
              onClick={() => { setActiveIndex(idx); setExportStatus('') }}
              title={`${page.name} · ${page.image.naturalWidth}×${page.image.naturalHeight} px · ${Math.floor(result.dpi)} DPI`}>
              <span>P{idx + 1}</span>
              <small>{pass ? '✓ 300+' : !result.enoughPixels ? `! ${Math.floor(result.dpi)} DPI` : '! Ratio'}</small>
            </button>)}
          </div>
        </div>}
        {exportStatus && <p role="status" className="wb-exported">✓ {exportStatus}</p>}
        {error && <p role="alert" className="wb-error">{error}</p>}
        <div className="wb-details">
          <div className="wb-spec">
            <span>Target at 300 DPI</span>
            <strong>{target} px</strong>
            <small>{fmtIn(geometry.width)} × {fmtIn(geometry.height)} inches {view === 'cover' ? `· full-wrap cover (${fmtIn(geometry.spineWidth)}″ spine)` : view === 'spread' ? '· full spread' : '· single page'}</small>
          </div>
          <div className="wb-checks" aria-live="polite">
            {diagnosis && artwork && <>
              <div className="wb-status-line">
                <span className={diagnosis.enoughPixels ? 'wb-pass' : 'wb-fail'}>{diagnosis.enoughPixels ? '✓' : '!'} {Math.floor(diagnosis.dpi)} DPI</span>
                <span className={diagnosis.matchesShape ? 'wb-pass' : 'wb-fail'}>{diagnosis.matchesShape ? '✓ Aspect ratio fits' : '! Aspect ratio mismatch'}</span>
              </div>
              <small>Source: {numberPair(artwork.image.naturalWidth, artwork.image.naturalHeight)} px</small>
            </>}
          </div>
        </div>
        {diagnosis && (!diagnosis.enoughPixels || !diagnosis.matchesShape) &&
          <p className="wb-notice">{!diagnosis.enoughPixels && `Use a higher-resolution original. `}{!diagnosis.matchesShape && `The preview crops the image to fill the sheet. Reframe your artwork. `}Aim for {target} px at 300 DPI.</p>}
        {artwork?.sample && trim.id === 'square' && view === 'right' && bleed && <p className="wb-caption">Sample proof · Inspect the ear and the caption along the trim line.</p>}
        {view === 'spread' && <p className="wb-caption">Use the spread to inspect the binding. Prepare separate interior pages for KDP.</p>}
        {view === 'cover' && <p className="wb-caption">Back cover is on the left, front cover on the right. Keep text and artwork clear of the 2.0″ × 1.2″ ISBN barcode box and {fmtIn(geometry.spineWidth)}″ spine fold.</p>}
      </div>
    </div>
  </section>
}
