import type { Geometry, PageView, Trim } from './geometry'

const fmtIn = (n: number) => Number(n.toFixed(3)).toString()

/**
 * Generates an exact 300 DPI PNG guide template (e.g. 2588×2625 px for 8.5"×8.5" w/ bleed,
 * or full-wrap cover with exact spine width & ISBN barcode box) ready to import into
 * Canva, Procreate, Photoshop, or Affinity as an alignment overlay.
 */
export function render300DpiTemplateCanvas(
  trim: Trim,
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
  const { width, height, bleed: bleedIn, outerSafe, pageWidth, gutter, trimWidth, spineWidth } = geometry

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

  if (view === 'cover') {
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

    // Back & front safe margins (0.125" inset inside trim)
    const inset = 0.125
    const panels = [
      { x: bleedIn + inset, w: trimWidth - 2 * inset, title: 'BACK COVER' },
      { x: spineX + spineWidth + inset, w: trimWidth - 2 * inset, title: 'FRONT COVER' },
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
      ctx.font = '700 0.28px Georgia, serif'
      ctx.fillText(panel.title, panel.x + panel.w / 2, height * 0.44)
      ctx.font = '500 0.16px "SFMono-Regular", Consolas, monospace'
      ctx.fillText(`Trim: ${trim.width}" × ${trim.height}"`, panel.x + panel.w / 2, height * 0.44 + 0.34)
      ctx.fillText('Keep live text inside dashed amber box', panel.x + panel.w / 2, height * 0.44 + 0.58)
    }

    // ISBN barcode box (2.0" × 1.2" on lower right of back cover)
    const bcW = 2.0
    const bcH = 1.2
    const bcX = spineX - 0.25 - bcW
    const bcY = height - bleedIn - 0.25 - bcH
    if (bcX > bleedIn + 0.1 && bcY > bleedIn + 0.1) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(bcX, bcY, bcW, bcH)
      ctx.strokeStyle = '#193c32'
      ctx.lineWidth = 3 / dpi
      ctx.strokeRect(bcX, bcY, bcW, bcH)
      ctx.fillStyle = '#193c32'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 0.2px "SFMono-Regular", Consolas, monospace'
      ctx.fillText('ISBN BARCODE ZONE', bcX + bcW / 2, bcY + bcH / 2 - 0.15)
      ctx.font = '500 0.14px "Helvetica Neue", Arial, sans-serif'
      ctx.fillStyle = '#526159'
      ctx.fillText('2.0" × 1.2" · Keep clear', bcX + bcW / 2, bcY + bcH / 2 + 0.15)
    }

    // Footer metadata line on front cover bottom safe area
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(25, 60, 50, 0.58)'
    ctx.font = '600 0.13px "SFMono-Regular", Consolas, monospace'
    ctx.fillText(
      `KDP Cover Template · ${pages}p ${geometry.paper.label.split(' ')[0]} · Spine ${fmtIn(spineWidth)}" · ${geometry.targetWidth}×${geometry.targetHeight} px @ 300 DPI · The Proof Desk`,
      width / 2,
      height - bleedIn - 0.22,
    )
  } else {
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
        view === 'spread' ? (left ? 'LEFT PAGE (VERSO)' : 'RIGHT PAGE (RECTO)') : `${side.toUpperCase()} PAGE TEMPLATE`,
        cx,
        cy - 0.35,
      )
      ctx.font = '600 0.16px "SFMono-Regular", Consolas, monospace'
      ctx.fillText(`Trim ${trim.width}" × ${trim.height}" · ${bleed ? 'With 0.125" Bleed' : 'No Bleed'}`, cx, cy)
      ctx.fillText(`Canvas: ${fmtIn(width)}" × ${fmtIn(height)}" (${geometry.targetWidth} × ${geometry.targetHeight} px @ 300 DPI)`, cx, cy + 0.26)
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
