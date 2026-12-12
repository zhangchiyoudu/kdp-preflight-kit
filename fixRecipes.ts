export type FixRecipeId =
  | 'bleed-size'
  | 'crop-marks-box'
  | 'embed-fonts'
  | 'low-ppi'
  | 'transparency-structure'

export type FixRecipe = {
  id: FixRecipeId
  title: string
  summary: string
  steps: { app: string; text: string }[]
  guideLabel: string
  guideHref: string
}

export function matchFixRecipes(ids: FixRecipeId[], baseUrl: string): FixRecipe[] {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const catalog: Record<FixRecipeId, FixRecipe> = {
    'bleed-size': {
      id: 'bleed-size',
      title: 'Fix page size & 3-side bleed mismatch',
      summary: 'KDP interior pages with bleed add +0.125″ to width (outside edge only) and +0.25″ to height (top + bottom), exported as single pages.',
      steps: [
        { app: 'Canva', text: 'Create the design in 300 DPI pixels (e.g. 2588 × 2625 px for 8.5″×8.5″ with bleed) and export PDF Print as single pages with "Crop marks and bleed" unchecked.' },
        { app: 'InDesign / Affinity', text: 'Set document bleed to 0.125″ Top/Bottom/Outside and 0″ Inside; export single pages (not spreads) with Use Document Bleed Settings on.' },
        { app: 'Word', text: 'Set Custom Page Size to the exact bleed dimensions for every page in the file (including blank and copyright pages).' },
      ],
      guideLabel: 'Read Bleed vs No Bleed guide',
      guideHref: `${base}guides/bleed-vs-no-bleed/`,
    },
    'crop-marks-box': {
      id: 'crop-marks-box',
      title: 'Remove printer marks & hidden MediaBox margin',
      summary: 'KDP forbids crop/trim marks and can reject files whose MediaBox is larger than the visible CropBox.',
      steps: [
        { app: 'Canva', text: 'If your canvas already includes bleed, uncheck "Crop marks and bleed" during PDF Print export to avoid adding marks and double bleed.' },
        { app: 'InDesign / Affinity', text: 'In Export PDF → Marks & Bleeds, uncheck Crop Marks, Bleed Marks, Registration Marks, Color Bars, and Page Info.' },
        { app: 'Acrobat / Source', text: 'Re-export a clean PDF at the exact target dimensions instead of cropping a finished PDF (cropping only shrinks CropBox, leaving MediaBox oversized).' },
      ],
      guideLabel: 'Read Crop Marks & Page Boxes guide',
      guideHref: `${base}guides/kdp-pdf-crop-marks/`,
    },
    'embed-fonts': {
      id: 'embed-fonts',
      title: 'Embed drawn fonts (Embedded or Embedded Subset)',
      summary: 'Every font drawn in the PDF must carry its font data. Check File → Properties → Fonts in Acrobat Reader after exporting.',
      steps: [
        { app: 'Word', text: 'Turn on File → Options → Save → "Embed fonts in the file", export a fresh PDF, and verify every font shows Embedded or Embedded Subset in Acrobat.' },
        { app: 'InDesign / Affinity', text: 'Export as PDF/X-1a (or enable Embed All Fonts). Check hidden spaces, headers, footers, or styles that still reference an unembedded font.' },
        { app: 'Canva', text: 'Use PDF Print export; if a custom uploaded font refuses to embed due to license flags, switch to a standard embeddable font.' },
      ],
      guideLabel: 'Read KDP Font Embedding guide',
      guideHref: `${base}guides/kdp-embed-fonts/`,
    },
    'low-ppi': {
      id: 'low-ppi',
      title: 'Fix embedded images under 300 effective PPI',
      summary: 'Effective PPI = image pixels ÷ printed inches. Re-exporting a small image at "300 DPI" does not add missing detail.',
      steps: [
        { app: 'Canva', text: 'Replace the flagged image with a higher-pixel source (e.g. ≥2588 × 2625 px for full-bleed 8.5″×8.5″) or shrink its placed size on the page.' },
        { app: 'InDesign / Affinity', text: 'Check Links panel → Effective PPI; relink a higher-resolution original or reduce placement scale, and turn off aggressive PDF downsampling.' },
        { app: 'Word', text: 'Enable File → Options → Advanced → "Do not compress images in file" before inserting high-resolution originals and exporting PDF.' },
      ],
      guideLabel: 'Read KDP 300 DPI Resolution guide',
      guideHref: `${base}guides/kdp-300-dpi/`,
    },
    'transparency-structure': {
      id: 'transparency-structure',
      title: 'Flatten transparency & remove bookmarks / annotations (G202145060)',
      summary: 'KDP asks to flatten transparency effects and merge layers in the source file, omit bookmarks/comments/forms, and upload an unlocked PDF.',
      steps: [
        { app: 'InDesign / Affinity', text: 'Export using PDF/X-1a (flattens transparency without rasterizing all crisp vector text), and uncheck Include Bookmarks / Interactive Elements.' },
        { app: 'Word', text: 'In Save As PDF → Options, uncheck "Create bookmarks using Headings" and remove all review comments before exporting.' },
        { app: 'Canva', text: 'Tick "Flatten PDF" only if needed for stubborn shadows/opacity, and inspect small body text closely in KDP Print Previewer afterward.' },
      ],
      guideLabel: 'Read Flatten Transparency & Structure guide',
      guideHref: `${base}guides/kdp-flatten-pdf-transparency/`,
    },
  }

  const seen = new Set<FixRecipeId>()
  const out: FixRecipe[] = []
  for (const id of ids) {
    if (!seen.has(id) && catalog[id]) {
      seen.add(id)
      out.push(catalog[id])
    }
  }
  return out
}
