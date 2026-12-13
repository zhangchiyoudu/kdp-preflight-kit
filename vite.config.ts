import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

const fromRoot = (rel: string) => decodeURIComponent(new URL(rel, import.meta.url).pathname)

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
const rawBase = env?.VITE_BASE || '/kdp-preflight-kit/'
const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

export default defineConfig({
  base: normalizedBase,
  plugins: [tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        main: fromRoot('./index.html'),
        canvaBleed: fromRoot('./guides/canva-kdp-bleed/index.html'),
        squareBleed: fromRoot('./guides/8-5x8-5-bleed-size/index.html'),
        spineWidth: fromRoot('./guides/paperback-spine-width/index.html'),
        bleedVsNoBleed: fromRoot('./guides/bleed-vs-no-bleed/index.html'),
        hardcoverCoverSize: fromRoot('./guides/hardcover-cover-size/index.html'),
        kdp300Dpi: fromRoot('./guides/kdp-300-dpi/index.html'),
        kdpPdfCropMarks: fromRoot('./guides/kdp-pdf-crop-marks/index.html'),
        kdpEmbedFonts: fromRoot('./guides/kdp-embed-fonts/index.html'),
        kdpFlattenTransparency: fromRoot('./guides/kdp-flatten-pdf-transparency/index.html'),
        kdpGutterMargins: fromRoot('./guides/kdp-gutter-margins/index.html'),
        kdpSpineTextMinimumPages: fromRoot('./guides/kdp-spine-text-minimum-pages/index.html'),
        kdpPageCountRequirements: fromRoot('./guides/kdp-page-count-requirements/index.html'),
        kdpBarcodePlacement: fromRoot('./guides/kdp-barcode-placement/index.html'),
        kdpRgbVsCmyk: fromRoot('./guides/kdp-rgb-vs-cmyk/index.html'),
        kdpLowContentBooks: fromRoot('./guides/kdp-low-content-books/index.html'),
        kdpPaperbackVsHardcover: fromRoot('./guides/kdp-paperback-vs-hardcover/index.html'),
        kdp6x9TrimSize: fromRoot('./guides/kdp-6x9-trim-size/index.html'),
        kdpPrintPreviewerErrors: fromRoot('./guides/kdp-print-previewer-errors/index.html'),
        kdpTrimSizesChart: fromRoot('./guides/kdp-trim-sizes-chart/index.html'),
        kdpColoringBookFormatting: fromRoot('./guides/kdp-coloring-book-formatting/index.html'),
        kdpEbookRoyalty2026: fromRoot('./guides/kdp-ebook-royalty-70-vs-35-2026/index.html'),
        kdp7KeywordsHtml: fromRoot('./guides/kdp-7-keywords-title-description-html/index.html'),
        kdpWordCountToPageCount: fromRoot('./guides/kdp-word-count-to-page-count/index.html'),
        kdpSelectKenpRoyalties: fromRoot('./guides/kdp-select-kenp-royalties-3000-page-cap/index.html'),
        kdpSeriesBoxSetFormatting: fromRoot('./guides/kdp-series-box-set-formatting/index.html'),
        kdpAdsBreakEvenAcos: fromRoot('./guides/kdp-amazon-ads-break-even-acos/index.html'),
        kdpExpandedDistribution: fromRoot('./guides/kdp-expanded-distribution-royalty/index.html'),
        kdpIsbnFreeVsOwn: fromRoot('./guides/kdp-isbn-free-vs-own-barcode/index.html'),
        kdpProofAndAuthorCopies: fromRoot('./guides/kdp-proof-and-author-copies/index.html'),
        kdpAPlusContent: fromRoot('./guides/kdp-a-plus-content-image-sizes/index.html'),
        kdpEbookCoverSize: fromRoot('./guides/kdp-ebook-cover-size/index.html'),
        kdpPreOrderRules: fromRoot('./guides/kdp-pre-order-rules-and-timelines/index.html'),
        kdpCategories3Slots: fromRoot('./guides/kdp-categories-3-slots-guide/index.html'),
        checklist: fromRoot('./checklist/index.html'),
        calculator: fromRoot('./calculator/index.html'),
        spineCalculator: fromRoot('./spine-calculator/index.html'),
        marginCalculator: fromRoot('./margin-calculator/index.html'),
        dpiCalculator: fromRoot('./dpi-calculator/index.html'),
        rejectionDecoder: fromRoot('./rejection-decoder/index.html'),
        trimSizeFinder: fromRoot('./trim-size-finder/index.html'),
        barcodeCalculator: fromRoot('./barcode-calculator/index.html'),
        bleedCalculator: fromRoot('./bleed-calculator/index.html'),
        ebookRoyaltyCalculator: fromRoot('./ebook-royalty-calculator/index.html'),
        keywordCounter: fromRoot('./keyword-counter/index.html'),
        wordCountPageCalculator: fromRoot('./word-count-page-calculator/index.html'),
        kenpRoyaltyCalculator: fromRoot('./kenp-royalty-calculator/index.html'),
        adsAcosCalculator: fromRoot('./ads-acos-calculator/index.html'),
        ebookCoverChecker: fromRoot('./ebook-cover-checker/index.html'),
        tools: fromRoot('./tools/index.html'),
      },
    },
  },
})
