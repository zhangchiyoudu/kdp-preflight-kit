export const trims = [
  { id: 'square', width: 8.5, height: 8.5, label: '8.5″ × 8.5″ · Square' },
  { id: 'portrait', width: 8, height: 10, label: '8″ × 10″ · Portrait' },
  { id: 'landscape', width: 8.25, height: 6, label: '8.25″ × 6″ · Landscape' },
  { id: 'workbook', width: 7, height: 10, label: '7″ × 10″ · Workbook' },
  { id: 'trade', width: 6, height: 9, label: '6″ × 9″ · Trade' },
  { id: 'large', width: 8.5, height: 11, label: '8.5″ × 11″ · Activity' },
] as const

export const paperStocks = [
  { id: 'premium-color', label: 'Premium color (picture books)', thickness: 0.002347 },
  { id: 'standard-color', label: 'Standard color', thickness: 0.002252 },
  { id: 'white', label: 'Black & white · White paper', thickness: 0.002252 },
  { id: 'cream', label: 'Black & white · Cream paper', thickness: 0.0025 },
] as const

export type Trim = (typeof trims)[number]
export type PaperStock = (typeof paperStocks)[number]
export type PageView = 'right' | 'left' | 'spread' | 'cover'

export function gutterForPages(pages: number) {
  if (pages <= 150) return 0.375
  if (pages <= 300) return 0.5
  if (pages <= 500) return 0.625
  if (pages <= 700) return 0.75
  return 0.875
}

export function pageGeometry(
  trim: Trim,
  withBleed: boolean,
  view: PageView,
  pages: number,
  paper: PaperStock = paperStocks[0],
) {
  if (view === 'cover') {
    const bleed = 0.125
    const spineWidth = Number((pages * paper.thickness).toFixed(4))
    const width = Number((trim.width * 2 + spineWidth + 2 * bleed).toFixed(4))
    const height = Number((trim.height + 2 * bleed).toFixed(4))
    return {
      width,
      height,
      pageWidth: trim.width + bleed,
      trimWidth: trim.width,
      trimHeight: trim.height,
      bleed,
      view,
      gutter: gutterForPages(pages),
      outerSafe: bleed + 0.125,
      spineWidth,
      spineTextAllowed: pages >= 79,
      paper,
      targetWidth: Math.ceil(width * 300),
      targetHeight: Math.ceil(height * 300),
    }
  }
  const bleed = withBleed ? 0.125 : 0
  const pageWidth = trim.width + bleed
  const width = pageWidth * (view === 'spread' ? 2 : 1)
  const height = trim.height + 2 * bleed
  return {
    width,
    height,
    pageWidth,
    trimWidth: trim.width,
    trimHeight: trim.height,
    bleed,
    view,
    gutter: gutterForPages(pages),
    outerSafe: bleed + 0.25,
    spineWidth: 0,
    spineTextAllowed: false,
    paper,
    targetWidth: Math.ceil(width * 300),
    targetHeight: Math.ceil(height * 300),
  }
}

export type Geometry = ReturnType<typeof pageGeometry>

export function diagnose(width: number, height: number, geometry: Geometry) {
  // Fill the sheet without stretching. The constraining axis sets print density.
  const dpi = Math.min(width / geometry.width, height / geometry.height)
  const ratioError = (width / height) / (geometry.width / geometry.height) - 1
  return { dpi, enoughPixels: dpi >= 300, ratioError, matchesShape: Math.abs(ratioError) <= 0.01 }
}
