export const trims = [
  { id: 'square', width: 8.5, height: 8.5 },
  { id: 'portrait', width: 8, height: 10 },
  { id: 'trade', width: 6, height: 9 },
  { id: 'large', width: 8.5, height: 11 },
] as const

export type Trim = (typeof trims)[number]
export type PageView = 'right' | 'left' | 'spread'

export function gutterForPages(pages: number) {
  if (pages <= 150) return 0.375
  if (pages <= 300) return 0.5
  if (pages <= 500) return 0.625
  if (pages <= 700) return 0.75
  return 0.875
}

export function pageGeometry(trim: Trim, withBleed: boolean, view: PageView, pages: number) {
  const bleed = withBleed ? 0.125 : 0
  const pageWidth = trim.width + bleed
  const width = pageWidth * (view === 'spread' ? 2 : 1)
  const height = trim.height + 2 * bleed
  return {
    width, height, pageWidth, bleed, view,
    gutter: gutterForPages(pages),
    outerSafe: bleed + 0.25,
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
