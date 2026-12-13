import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Workbench from './Workbench'
import type { WorkbenchPreset } from './Workbench'
import Founder from './Founder'
import type { FounderFeature, WaitlistRequest } from './Founder'
import { pageGeometry, paperStocks, trims } from './geometry'
import type { PageView, Trim } from './geometry'
import proofSheet from './hero-proof.svg'
import mark from './mark.svg'
import './site.css'

const rejectionErrors = [
  {
    error: '“Add 0.125" (3.2 mm) to your book’s page width and 0.25" (6.4 mm) to the page height” — is bleed on 3 sides or 4?',
    cause: 'Interior bleed only goes on the 3 outer edges (top, bottom, and outside) — NOT the inside spine/gutter edge. That adds +0.125" to width and +0.25" to height (e.g., 8.5"×8.5" becomes 8.625"×8.75"). Canva rounds 3-decimal inch inputs, which silently triggers mismatches.',
    fix: 'Enter exact 300 DPI pixels in Canva (2588 × 2625 px for 8.5"×8.5" with bleed) or download our free 300 DPI PNG template above. Then drop your exported PDF into the workbench to check every single page.',
    actionLabel: 'Audit PDF bleed pages',
    trimId: 'square' as Trim['id'],
    view: 'right' as PageView,
  },
  {
    error: '“KDP’s bleed email only lists 5 example pages — how do I know which other pages fail?”',
    cause: 'Amazon KDP’s automated rejection emails only cite a handful of sample page numbers, even if 15 or 40 other pages in your PDF also have wrong dimensions or missing bleed.',
    fix: 'Drop your entire interior PDF (up to 828 pages) into the workbench above. It checks the visible page box of every page locally in milliseconds and lists the exact page numbers and inch deltas.',
    actionLabel: 'Scan entire PDF locally',
    trimId: 'square' as Trim['id'],
    view: 'right' as PageView,
  },
  {
    error: '“Can text cross the spine on a KDP paperback cover?” (Rejected even when Print Previewer passed)',
    cause: 'KDP manual review enforces an undocumented panel rule: whole words cannot cross between back cover, spine, and front cover panels — even if the automated Print Previewer showed no warnings.',
    fix: 'Switch to Full-wrap cover + spine above and keep every word strictly inside either the front cover, back cover, or spine safe box — never straddling the dashed spine fold lines.',
    actionLabel: 'Inspect cover & spine folds',
    trimId: 'trade' as Trim['id'],
    view: 'cover' as PageView,
  },
  {
    error: '“My proof copy passed, why was live publish rejected for Spine Text Margin (0.0625")?”',
    cause: 'Proof copies and Print Previewer can pass tight spine typography that live review later flags. KDP requires at least 80 printed pages (79 manuscript pages round up to 80) AND at least 0.0625" (1.6 mm) clear margin on BOTH sides of spine text.',
    fix: 'Use our Cover + Spine calculator above with your exact paper stock and page count. It computes the rounded printed page spine width and overlays the 0.0625" spine-text margin guides automatically.',
    actionLabel: 'Check spine width & 0.0625" margin',
    trimId: 'trade' as Trim['id'],
    view: 'cover' as PageView,
  },
  {
    error: '“My 6×9 cover file is the exact size, why did KDP zoom it in so only one corner shows?”',
    cause: 'This usually happens when an image or Canva PDF exports with wrong physical DPI metadata, or when a single front-cover file is uploaded instead of a full-wrap spread (back + spine + front + 0.125" outer bleed on all 4 edges).',
    fix: 'Calculate your exact full-wrap width for your exact paper stock (White, Cream, Standard Color, or Premium Color) and download our 300 DPI PNG template with embedded pHYs metadata.',
    actionLabel: 'Open 6×9 cover template',
    trimId: 'trade' as Trim['id'],
    view: 'cover' as PageView,
  },
  {
    error: '“Insufficient bleed” / “Artwork extends past the safe margin”',
    cause: 'Either a background stops short of the outer 0.125" trim zone (leaving a sliver of white when Amazon cuts the book), or a speech bubble, page number, or character ear sits inside the 0.25" inner safe margin.',
    fix: 'Turn on both the red Trim & Bleed layer and the amber Safe Margin layer above. Extend backgrounds all the way to the outer edge, and pull all text and faces inside the dashed amber box.',
    actionLabel: 'Inspect safe margins',
    trimId: 'square' as Trim['id'],
    view: 'right' as PageView,
  },
  {
    error: '“Image resolution is below 300 DPI” (even when Canva says 300 DPI)',
    cause: 'Canva and PowerPoint can stamp a “300 DPI” header onto a PDF even when the embedded illustration has fewer real pixels (e.g., a 1024×1024 AI image stretched across an 8.5"×8.5" page is only ~117 DPI).',
    fix: 'Drop your raw PNG/JPEG page art above before building your PDF. Aim for at least 2588 × 2625 px for 8.5"×8.5" with bleed, or 2438 × 3075 px for 8"×10".',
    actionLabel: 'Check real 300 DPI pixels',
    trimId: 'portrait' as Trim['id'],
    view: 'right' as PageView,
  },
] as const

const guideLinks = [
  {
    tag: 'Canva Workflow',
    title: 'Canva KDP Template Size & Bleed Guide',
    desc: 'Exact 300 DPI Canva pixel sizes for 3-sided KDP interior bleed, splitting 2-page spreads, and PDF Print export settings.',
    href: `${import.meta.env.BASE_URL}guides/canva-kdp-bleed/`,
  },
  {
    tag: 'Square Picture Books',
    title: 'KDP 8.5″ × 8.5″ Bleed & Pixel Reference',
    desc: 'No-bleed vs. 8.625″ × 8.75″ (2588 × 2625 px) full-bleed math, official page limits, and 32p full-wrap cover calculations.',
    href: `${import.meta.env.BASE_URL}guides/8-5x8-5-bleed-size/`,
  },
  {
    tag: 'Cover & Spine Math',
    title: 'Paperback Spine Width & 0.0625″ Text Margin',
    desc: 'All 4 KDP US paper multipliers, 79 → 80 printed page rounding example, spine text safe zones, and LTR/RTL barcode placement.',
    href: `${import.meta.env.BASE_URL}guides/paperback-spine-width/`,
  },
  {
    tag: 'Bleed & Margins',
    title: 'KDP Bleed vs No Bleed & Gutter by Page Count',
    desc: 'Side-by-side Bleed vs No Bleed dimensions, 0.25″ vs 0.375″ margins, 24–828p gutter chart, coloring book rules, and 3 common upload mismatches.',
    href: `${import.meta.env.BASE_URL}guides/bleed-vs-no-bleed/`,
  },
  {
    tag: 'Hardcover (Case Laminate)',
    title: 'KDP Hardcover Cover Size: 15 mm Wrap, 10 mm Hinge & 5 Trims',
    desc: 'All 5 KDP US Case Laminate trim sizes, resolving the 0.51″ vs 15 mm wrap and 75 vs 76 page discrepancies, odd-page spine table, and preview calculator.',
    href: `${import.meta.env.BASE_URL}guides/hardcover-cover-size/`,
  },
  {
    tag: '300 DPI Resolution',
    title: 'KDP 300 DPI Image Resolution & Pixel Size Chart',
    desc: 'Effective DPI at printed size, 300 DPI pixel chart by trim & cover, why "300 DPI" exports still print blurry, and official 300–600 DPI / 650 MB rules.',
    href: `${import.meta.env.BASE_URL}guides/kdp-300-dpi/`,
  },
  {
    tag: 'Crop Marks & Page Boxes',
    title: 'KDP Crop Marks & PDF Page Boxes (MediaBox / CropBox)',
    desc: 'Why KDP forbids printer marks, how Canva/InDesign marks checkboxes double-add bleed, and how hidden MediaBox/TrimBox mismatches cause wrong-size rejections.',
    href: `${import.meta.env.BASE_URL}guides/kdp-pdf-crop-marks/`,
  },
  {
    tag: 'Embed Fonts',
    title: 'KDP Fonts Not Embedded: Embedded vs Embedded Subset & Hidden Fonts',
    desc: 'What Embedded vs Embedded Subset means across official KDP help pages, Word/Canva/InDesign/LibreOffice export traps, and where hidden unembedded fonts hide.',
    href: `${import.meta.env.BASE_URL}guides/kdp-embed-fonts/`,
  },
  {
    tag: 'Flatten Transparency',
    title: 'KDP Flatten Transparency: Layers, Bookmarks, Annotations & Locked PDFs',
    desc: 'The 3 meanings of "flatten" (transparency vs. layers vs. rasterizing text), KDP G202145060 file rules, and local PDF structure inspection.',
    href: `${import.meta.env.BASE_URL}guides/kdp-flatten-pdf-transparency/`,
  },
  {
    tag: 'Gutter Margins',
    title: 'KDP Gutter Margins by Page Count (0.375″ to 0.875″ Chart)',
    desc: 'Official inside binding margins across 24–828 pages, Word Mirror Margins, InDesign Facing Pages, Canva ruler guides, and hidden-character traps.',
    href: `${import.meta.env.BASE_URL}guides/kdp-gutter-margins/`,
  },
  {
    tag: 'Spine Text (79p)',
    title: 'KDP Spine Text: 79-Page Minimum & 0.0625″ Safe Placement',
    desc: 'Why thin paperbacks under 79 pages fail with spine text (80p in Cover Creator), odd-to-even rounding, and paper spine width multipliers.',
    href: `${import.meta.env.BASE_URL}guides/kdp-spine-text-minimum-pages/`,
  },
  {
    tag: 'Page Counts',
    title: 'KDP Page Count Requirements: Min & Max by Trim + Blank Page Rules',
    desc: 'Official KDP US trim × ink × paper page limits (24–828p paperback, 75–550p hardcover table / 76–550p calculator) plus 4/10 consecutive blank page limits.',
    href: `${import.meta.env.BASE_URL}guides/kdp-page-count-requirements/`,
  },
  {
    tag: 'Barcode Area',
    title: 'KDP Barcode Size & Placement: Paperback, RTL & Hardcover Rules',
    desc: 'Official 2″ × 1.2″ suggested barcode specs (min 1.4″ × 0.8″), ≥0.25″ clearance, 100% black on white, RTL lower-left, and hardcover 0.76″ bottom margin.',
    href: `${import.meta.env.BASE_URL}guides/kdp-barcode-placement/`,
  },
  {
    tag: 'RGB vs CMYK',
    title: 'KDP RGB vs CMYK: Print Cover Color & Standard vs Premium Color',
    desc: 'CMYK cover guidelines, why KDP strips ICC profiles & bans Pantone spot colors, ebook RGB covers, and Standard (72p min) vs Premium color paper & US cost.',
    href: `${import.meta.env.BASE_URL}guides/kdp-rgb-vs-cmyk/`,
  },
  {
    tag: 'Low-Content',
    title: 'KDP Low-Content Books: ISBN, Category Box, Barcode & Line Rules',
    desc: 'Journals, planners & notebooks: optional ISBN (no free KDP ISBN), mandatory Low-content box, 2″ × 1.2″ lower-right barcode, 0.75 pt line weight & 10% gray.',
    href: `${import.meta.env.BASE_URL}guides/kdp-low-content-books/`,
  },
  {
    tag: 'Paperback vs Hardcover',
    title: 'KDP Paperback vs Hardcover: Trims, Pages, Print Cost & Cover Specs',
    desc: 'Case Laminate vs paperback side-by-side: 5 hardcover trims vs 16 paperback trims, 75/76–550p vs 24–828p, $4.60 vs $9.25 US print cost examples, and 15 mm wrap.',
    href: `${import.meta.env.BASE_URL}guides/kdp-paperback-vs-hardcover/`,
  },
  {
    tag: '6×9 Trim Size',
    title: 'KDP 6×9 Trim Size: Bleed (6.125″×9.25″), Margins & Cover Formula',
    desc: 'Most common US trim size: no-bleed vs full-bleed inch dimensions, outside and inside gutter brackets (0.375″–0.875″), page limits by paper, and 200p/300p covers.',
    href: `${import.meta.env.BASE_URL}guides/kdp-6x9-trim-size/`,
  },
  {
    tag: 'Previewer Errors',
    title: 'KDP Print Previewer Errors vs Warnings: Red Lines & 14-Issue Triage',
    desc: 'Automated Previewer vs. manual review, why invisible trailing spaces trigger margin flags, red dashed safe lines, and links to every fix guide.',
    href: `${import.meta.env.BASE_URL}guides/kdp-print-previewer-errors/`,
  },
  {
    tag: 'Trim Sizes Chart',
    title: 'KDP Trim Sizes Chart: 16 Paperback + 5 Hardcover Sizes & Expanded Dist.',
    desc: 'Complete Amazon.com trim size chart with bleed page sizes, Regular vs. Large trim cost rules (>6.12″ W or >9″ H), custom bounds, and Expanded Distribution.',
    href: `${import.meta.env.BASE_URL}guides/kdp-trim-sizes-chart/`,
  },
  {
    tag: 'Coloring Books',
    title: 'KDP Coloring Book Formatting: Blank Backs, Low-Content Box & 590p Limit',
    desc: 'Official rules for 8.5×11 & 8.5×8.5 coloring books: Not Generally Low-Content, Expanded Distribution exclusion, alternating blank backs vs 4/10 rule, 300 DPI & 0.75 pt lines.',
    href: `${import.meta.env.BASE_URL}guides/kdp-coloring-book-formatting/`,
  },
  {
    tag: 'eBook 70% vs 35%',
    title: 'KDP eBook Royalty 70% vs 35% (July 2026 $2.99–$12.99 Band & 9 Stores)',
    desc: 'July 7, 2026 expanded 70% bands across 9 Kindle marketplaces, VAT & per-MB delivery fees, Japan 10 MB waiver, KDP Select gate, and MB crossover estimates.',
    href: `${import.meta.env.BASE_URL}guides/kdp-ebook-royalty-70-vs-35-2026/`,
  },
  {
    tag: 'Keywords & HTML',
    title: 'KDP 7 Backend Keywords, Title Limit (<200 Chars) & Description HTML Guide',
    desc: 'Title+Subtitle 199-char cap, 7×50 keyword box deduplication, prohibited terms (G201298500), and the official 12-tag KDP Book Description HTML allowlist.',
    href: `${import.meta.env.BASE_URL}guides/kdp-7-keywords-title-description-html/`,
  },
  {
    tag: 'Word Count Chart',
    title: 'KDP Word Count to Page Count Chart: 5×8, 5.5×8.5 & 6×9, Gutters & Spine',
    desc: '20k–200k word-to-page reference across 5×8, 5.5×8.5 & 6×9 trims, 79-page spine text threshold, 5 official inside gutter tiers, and 550-page hardcover limits.',
    href: `${import.meta.env.BASE_URL}guides/kdp-word-count-to-page-count/`,
  },
  {
    tag: 'KENP & Kindle+',
    title: 'Amazon KDP Select & Kindle+ KENP Royalties: Global Fund & 3,000-Page Cap',
    desc: 'Monthly Global Fund rate formula, official 3,000-KENP cap per customer (G5HHMLVVEW48MQYW), Start Reading Location, first-time-read rules, and borrow-vs-sale tables.',
    href: `${import.meta.env.BASE_URL}guides/kdp-select-kenp-royalties-3000-page-cap/`,
  },
  {
    tag: 'Box Set & Omnibus',
    title: 'Amazon KDP Box Set & Omnibus Formatting: 828p Print Cap, Spine & $12.99 Cliff',
    desc: 'Paper-specific max pages (828p White / 776p Cream / 812p Groundwood / 600p Std Color / 550p HC), 0.875″ gutter, max spines, 3,000-KENP cap, and the $12.99 cliff.',
    href: `${import.meta.env.BASE_URL}guides/kdp-series-box-set-formatting/`,
  },
  {
    tag: 'Amazon Ads ACOS',
    title: 'Amazon KDP Ads Break-Even ACOS & Max CPC Chart (eBook vs Paperback vs Hardcover)',
    desc: 'Exact break-even ACOS (65.7% eBook vs 29.3% paperback vs 23.0% hardcover), sub-cent max CPC ($0.328 / $0.439), and series read-through modeling rules.',
    href: `${import.meta.env.BASE_URL}guides/kdp-amazon-ads-break-even-acos/`,
  },
  {
    tag: 'Expanded Dist.',
    title: 'Amazon KDP Expanded Distribution: 40% Royalty Formula, Eligible Trims & Exclusions',
    desc: 'Official 40% formula (2.5× print cost floor), full trim×paper eligibility chart, US/UK paperback scope, 90-day payout cycle, and 8-week update lag.',
    href: `${import.meta.env.BASE_URL}guides/kdp-expanded-distribution-royalty/`,
  },
  {
    tag: 'ISBN & Barcodes',
    title: 'Free KDP ISBN vs Buying Your Own ISBN: Imprint, Wide Distribution & Barcode Rules',
    desc: 'Free KDP ISBN vs purchased ISBN, 100-char case-sensitive Bowker imprint matching, separate ISBN per format, low-content rules, and barcode specs.',
    href: `${import.meta.env.BASE_URL}guides/kdp-isbn-free-vs-own-barcode/`,
  },
  {
    tag: 'Proof & Author Copies',
    title: 'Amazon KDP Proof Copies vs Author Copies: Cost, Limits, Shipping & Rules',
    desc: 'Draft vs Live status, 5 vs 999 order limits, Not for Resale watermark, 4h email / 24h cart window, print-cost pricing, no Prime shipping & regional rules.',
    href: `${import.meta.env.BASE_URL}guides/kdp-proof-and-author-copies/`,
  },
  {
    tag: 'A+ Content Specs',
    title: 'Amazon KDP A+ Content Image Sizes, Module Specs & Rejection Rules',
    desc: '17 modules (max 5/page), official min & 2× pixel targets (970×300 / 1940×600), RGB under 2 MB, 8-business-day SLA, and top rejection triggers.',
    href: `${import.meta.env.BASE_URL}guides/kdp-a-plus-content-image-sizes/`,
  },
  {
    tag: 'eBook Cover Size',
    title: 'Amazon KDP Kindle eBook Cover Size: 1600×2560 px, 1.6:1 Ratio & 50 MB Rules',
    desc: 'Official G200645690 specs: 2,560×1,600 ideal, 625×1,000 min, 10,000 max, JPEG/TIFF vs PNG trap, RGB without separation, <50 MB, and 3–4 px border tip.',
    href: `${import.meta.env.BASE_URL}guides/kdp-ebook-cover-size/`,
  },
  {
    tag: 'eBook Pre-Orders',
    title: 'Amazon KDP eBook Pre-Order Rules & Timelines (Sept 2026 18-Month Update)',
    desc: 'Sept 2, 2026 18-month window, 72-hour vs 5-day first-time deadlines, 10 active cap, 1-time cancellation courtesy vs 6-month ban, and KDP Select timing.',
    href: `${import.meta.env.BASE_URL}guides/kdp-pre-order-rules-and-timelines/`,
  },
  {
    tag: 'KDP Categories',
    title: 'Amazon KDP Categories Guide: 3-Slot Limit, Reading Age & 72-Hour Updates',
    desc: 'Choose up to 3 browse categories (G200652170), 72h display time, Children’s (0–12) vs Teen (13–17 / DE 12–15) reading age brackets, and retired 18+ option.',
    href: `${import.meta.env.BASE_URL}guides/kdp-categories-3-slots-guide/`,
  },
  {
    tag: '15-Point Checklist',
    title: 'KDP Pre-Publish 15-Point Final Checklist (Printable 1-Page Sheet)',
    desc: 'Interactive and 1-page printable A4/Letter paperback preflight checklist covering bleed, gutters, 300 DPI, 5 paper spine multipliers, barcode, and Previewer.',
    href: `${import.meta.env.BASE_URL}checklist/`,
  },
  {
    tag: 'Royalty Calculator',
    title: 'KDP Print Cost & Royalty Calculator (8 Marketplaces)',
    desc: 'Official KDP printing cost, 50% vs 60% royalty tiers, Expanded Distribution 40%, Regular vs Large trim pricing, and minimum list price across US/UK/EU/CA/AU/PL/SE/JP.',
    href: `${import.meta.env.BASE_URL}calculator/`,
  },
  {
    tag: 'Spine Calculator',
    title: 'KDP Spine Width & Full-Wrap Cover Size Calculator (5 Paper Stocks)',
    desc: 'Instant paperback spine width, full-wrap PDF dimensions, mm & 300 DPI canvas pixels for all 5 KDP paper factors and 16 US trims + custom sizes, with live blueprint.',
    href: `${import.meta.env.BASE_URL}spine-calculator/`,
  },
  {
    tag: 'Margin Calculator',
    title: 'KDP Margin, Gutter & Bleed Calculator (24–828p Live Safe Area)',
    desc: 'Minimum inside gutter (0.375″–0.875″), outside margins, bleed PDF dimensions, 300 DPI interior pixels & live facing-spread diagram for paperback and hardcover.',
    href: `${import.meta.env.BASE_URL}margin-calculator/`,
  },
  {
    tag: '300 DPI Checker',
    title: 'KDP 300 DPI Image Resolution & Pixel Size Calculator (Local)',
    desc: 'Check real effective print DPI from pixels or a local PNG/JPG (never uploaded), compare 200/300/600 DPI bands, and copy exact 300 DPI canvas pixels.',
    href: `${import.meta.env.BASE_URL}dpi-calculator/`,
  },
  {
    tag: 'Rejection Decoder',
    title: 'KDP Rejection Email & Print Previewer Error Decoder (100% Local)',
    desc: 'Paste any KDP rejection email or Print Previewer error locally to extract flagged pages, expected dimensions, 10-category error causes, and Canva/Word/InDesign fix steps.',
    href: `${import.meta.env.BASE_URL}rejection-decoder/`,
  },
  {
    tag: 'Trim Size Finder',
    title: 'KDP Trim Size, Bleed & Page-Limit Finder (16 PB + 5 HC)',
    desc: 'Filter all 17 standard US paperback & Case Laminate hardcover trims by Regular vs Large print-cost tier, Expanded Distribution eligibility, paper stock, and page count.',
    href: `${import.meta.env.BASE_URL}trim-size-finder/`,
  },
  {
    tag: 'Barcode Zone',
    title: 'KDP Barcode Size & Back-Cover Safe Zone Calculator (LTR, RTL & HC)',
    desc: 'Check exact 2×1.2 in barcode dimensions (600×360 px at 300 DPI), paperback 0.25 in vs hardcover 0.76 in bottom + 10 mm hinge clearances, RTL mirroring & live SVG blueprint.',
    href: `${import.meta.env.BASE_URL}barcode-calculator/`,
  },
  {
    tag: 'Bleed & Canva',
    title: 'KDP Bleed Size & Canva 300 DPI Pixel Calculator (3-Side Bleed)',
    desc: 'Get exact 3-side interior bleed PDF sizes (+0.125 in W / +0.25 in H, 0 in spine), 1-click Canva 300 DPI pixels, 2-page spread sizes & gutter tiers for 16 PB, 5 HC, or custom trims.',
    href: `${import.meta.env.BASE_URL}bleed-calculator/`,
  },
  {
    tag: 'eBook Royalty',
    title: 'KDP eBook Royalty & Delivery Cost Calculator (35% vs 70% · 2026 Band)',
    desc: 'Compare 35% vs 70% eBook payouts across 9 marketplaces (July 7, 2026 Amazon.com $2.99–$12.99 + 8 local bands), find the MB crossover & read local EPUB/KPF size with 0 uploads.',
    href: `${import.meta.env.BASE_URL}ebook-royalty-calculator/`,
  },
  {
    tag: 'Keywords & HTML',
    title: 'KDP 7-Keyword Counter, Title Limit & Description HTML Checker',
    desc: 'Check Title + Subtitle (<200 chars), all 7 keyword slots (50 chars each) for Unicode duplicate words & prohibited claims, and 4,000-char 12-tag KDP HTML descriptions locally.',
    href: `${import.meta.env.BASE_URL}keyword-counter/`,
  },
  {
    tag: 'Word Count → Pages',
    title: 'KDP Word Count to Page Count, Reading Time & Spine Calculator',
    desc: 'Convert manuscript word count (or a local .txt/.md draft with 0 uploads) into estimated KDP print pages across 16 paperback & 5 hardcover trims, gutter tier, and spine width.',
    href: `${import.meta.env.BASE_URL}word-count-page-calculator/`,
  },
  {
    tag: 'KDP Select KENP',
    title: 'KDP Select KENP & Kindle+ Page-Read Royalty Calculator',
    desc: 'Model monthly KDP Select Global Fund payouts across illustrative per-page rates, check KDP’s official 3,000-KENP customer cap, and compare full borrows vs direct US eBook sales.',
    href: `${import.meta.env.BASE_URL}kenp-royalty-calculator/`,
  },
  {
    tag: 'Amazon Ads ACOS',
    title: 'KDP Amazon Ads ACOS, Break-Even CPC & Royalty Profit Calculator',
    desc: 'Find your true break-even ACOS, ROAS, max CPC bid, and net profit per ad sale across US Kindle eBooks (July 2026 $2.99–$12.99 band), paperbacks, hardcovers, or custom royalties.',
    href: `${import.meta.env.BASE_URL}ads-acos-calculator/`,
  },
  {
    tag: 'eBook Cover Check',
    title: 'KDP Kindle eBook Cover Size, 1.6:1 Ratio & 50 MB Local Checker',
    desc: 'Inspect local JPG/TIFF binary headers (0 uploads) against KDP Help G200645690: 1,600×2,560 ideal, 625×1,000 min, 10,000 max, RGB vs CMYK, <50 MB, and light-edge thumbnail preview.',
    href: `${import.meta.env.BASE_URL}ebook-cover-checker/`,
  },
  {
    tag: 'All Free Tools',
    title: 'Free Amazon KDP Formatting Tools & Calculators Hub (16 Tools + 33 Guides)',
    desc: 'One-page directory of all 16 browser-only KDP tools (PDF Workbench, Rejection Decoder, Word Count to Page Calculator, Trim Size Finder, Bleed & Canva Pixel, Margin, 300 DPI, Spine, Barcode, Print, eBook, KENP & Amazon Ads ACOS Calculators, Kindle eBook Cover Checker, 7-Keyword & HTML Checker, Checklist) with stage filters and searchable 33-guide index.',
    href: `${import.meta.env.BASE_URL}tools/`,
  },
] as const

function safeHttpsUrl(value: string | undefined) {
  try {
    const url = new URL((value ?? '').trim())
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href
  } catch { /* Inactive when unset or malformed. */ }
  return ''
}

const fiverrCReviewUrl = safeHttpsUrl(import.meta.env.VITE_FIVERR_C_GIG_URL)
const ctaPhase = Number.parseInt((import.meta.env.VITE_CTA_PHASE ?? '0').trim(), 10) || 0

function Arrow({ down = false }: { down?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" style={{ transform: down ? 'rotate(90deg)' : undefined }} fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 12h16m-6-6 6 6-6 6"/></svg>
}

function Header() {
  return <header className="masthead"><div className="page-shell masthead-inner">
    <a className="wordmark" href="#top" aria-label="The Proof Desk home"><img src={mark} width="34" height="34" alt="" /> The Proof Desk</a>
    <nav className="flex items-center" aria-label="Main navigation">
      <a className="nav-tools" href={`${import.meta.env.BASE_URL}tools/`}>Free tools</a>
      <a href="#size-chart">Size chart</a>
      <a href="#guides">Guides</a>
      <a href="#rejection-decoder">KDP errors</a>
      <a href="#founder">Founder pass</a>
      <a className="nav-workbench" href="#workbench">Workbench <Arrow down /></a>
    </nav>
  </div></header>
}

function Hero() {
  return <section className="hero page-shell" aria-labelledby="hero-heading">
    <div className="hero-copy">
      <p className="product-name"><span className="printer-mark" aria-hidden="true">✳</span> KDP PDF Preflight &amp; Cover Template Kit</p>
      <h1 id="hero-heading">Stop getting<br /><em>“Insufficient Bleed”</em><br />emails from KDP.</h1>
      <p className="hero-deck">Drop a multi-page KDP PDF manuscript (up to 828 pages), interior images, or a full-wrap cover to pinpoint exact page-size deltas, 0.125″ bleed cut-offs, rounded spine widths, and 300 DPI fixes — plus download free 300 DPI Canva/Procreate templates.</p>
      <a className="primary-action inline-flex items-center gap-3" href="#workbench">Audit your PDF or page free <Arrow /></a>
      <p className="privacy-line"><svg aria-hidden="true" width="18" height="21" viewBox="0 0 20 22" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 2 17 5v6c0 4-3 7-7 9-4-2-7-5-7-9V5z"/><path d="m6.5 11 2.2 2.2 4.5-5"/></svg><span><strong>100% Client-Side Browser Processing</strong> — Your unpublished PDFs and book illustrations never leave your device.</span></p>
    </div>
    <figure className="hero-figure"><img src={proofSheet} width={640} height={450} alt="A moonlit hare on a picture-book proof sheet with crop marks." fetchPriority="high" /><figcaption><span>Sample proof <i>/</i> The Moonlit Hare</span><span className="ink-chips" aria-hidden="true"><i/><i/><i/><i/></span></figcaption></figure>
  </section>
}

function PrintNotes({ onPickPreset }: { onPickPreset: (trimId: Trim['id'], view: PageView) => void }) {
  return <section id="print-notes" className="notes page-shell" aria-labelledby="notes-heading">
    <div className="notes-heading"><h2 id="notes-heading">Why KDP rejects picture books</h2><a href="https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6" rel="noreferrer" target="_blank">KDP print specifications ↗</a></div>
    <div className="notes-grid">
      <article><span className="line-key cut-key" aria-hidden="true"/><h3>Catch mixed PDF page sizes in seconds.</h3><p>An 8.5″ × 8.5″ full-bleed book isn’t 8.5″ × 8.5″ — KDP adds 0.125″ to the 3 outer sides (8.625″ × 8.75″ / 2588 × 2625 px). Drop your entire PDF to inspect every page’s CropBox dimensions locally.</p></article>
      <article><span className="line-key safe-key" aria-hidden="true"/><h3>Spot blurry Canva exports &amp; gutter traps.</h3><p>A “300 DPI” export tag won’t save undersized pixels, and faces near the spine vanish in the fold. Auto-alternating odd/even gutter overlays show exactly where the binding swallows art.</p></article>
      <article><span className="line-key gutter-key" aria-hidden="true"/><h3>True 300 DPI cover &amp; spine templates.</h3><p>Validates KDP’s per-trim &amp; per-paper page limits, rounds odd manuscripts to even printed pages for spine width, marks the 0.0625″ spine text margin &amp; LTR ISBN box, and embeds 300 DPI pHYs metadata.</p></article>
    </div>
    <div id="size-chart" className="size-chart" aria-labelledby="size-chart-title">
      <div className="size-chart-head">
        <div>
          <h3 id="size-chart-title">KDP 300 DPI quick-reference cheat sheet</h3>
          <p>Exact single-page with-bleed dimensions and 32-page Premium Color full-wrap cover sizes.</p>
        </div>
      </div>
      <div className="size-table-wrap">
        <table className="size-table">
          <thead>
            <tr>
              <th>Trim size</th>
              <th>Interior w/ Bleed (in)</th>
              <th>300 DPI Pixels</th>
              <th>32p Cover Wrap (px)</th>
              <th>Try in workbench</th>
            </tr>
          </thead>
          <tbody>
            {trims.map(t => {
              const page = pageGeometry(t, true, 'right', 32)
              const cover = pageGeometry(t, true, 'cover', 32, paperStocks[0])
              return <tr key={t.id}>
                <td><strong>{t.width}″ × {t.height}″</strong></td>
                <td>{page.width}″ × {page.height}″</td>
                <td><code>{page.targetWidth} × {page.targetHeight}</code></td>
                <td><code>{cover.targetWidth} × {cover.targetHeight}</code></td>
                <td className="size-actions">
                  <button type="button" onClick={() => onPickPreset(t.id, 'right')}>Page</button>
                  <button type="button" onClick={() => onPickPreset(t.id, 'cover')}>Cover</button>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
    </div>
    <div id="guides" className="guides-section" aria-labelledby="guides-title">
      <div className="guides-head">
        <h3 id="guides-title">KDP formatting &amp; size guides</h3>
        <p>Step-by-step print references with worked inch/pixel examples and one-click workbench presets.</p>
      </div>
      <div className="guides-grid">
        {guideLinks.map(g => (
          <a key={g.href} className="guide-card" href={g.href}>
            <span className="guide-tag">{g.tag}</span>
            <h4>{g.title}</h4>
            <p>{g.desc}</p>
            <span className="guide-cta">Read guide →</span>
          </a>
        ))}
      </div>
    </div>
    <div id="rejection-reference" className="decoder" aria-labelledby="decoder-title">
      <div className="decoder-head">
        <h3 id="decoder-title">Amazon KDP rejection email decoder</h3>
        <p>Stuck in KDP’s automated or live-review rejection loop? Match the exact issue below to see the real cause and fix.</p>
      </div>
      <div className="decoder-list">
        {rejectionErrors.map((item, idx) => (
          <details key={idx} className="decoder-item" open={idx === 0}>
            <summary>{item.error}</summary>
            <div className="decoder-body">
              <p><strong>Why it happens:</strong> {item.cause}</p>
              <p><strong>How to fix it:</strong> {item.fix}</p>
              <button type="button" className="decoder-jump" onClick={() => onPickPreset(item.trimId, item.view)}>
                {item.actionLabel} ↑
              </button>
            </div>
          </details>
        ))}
      </div>
    </div>
  </section>
}

function App() {
  const [preset, setPreset] = useState<WorkbenchPreset | null>(null)
  const [waitlistReq, setWaitlistReq] = useState<WaitlistRequest | null>(null)

  useEffect(() => {
    const hash = window.location.hash
    if (!hash || hash.length <= 1) return
    const targetId = decodeURIComponent(hash.slice(1))
    let innerRaf = 0
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'auto', block: 'start' })
      })
    })
    return () => {
      window.cancelAnimationFrame(outerRaf)
      window.cancelAnimationFrame(innerRaf)
    }
  }, [])

  function pickPreset(trimId: Trim['id'], view: PageView) {
    setPreset({ trimId, view, token: Date.now() })
    document.getElementById('workbench')?.scrollIntoView({ behavior: 'smooth' })
  }

  function requestWaitlist(feature: FounderFeature) {
    setWaitlistReq({ feature, token: Date.now() })
  }

  return <div id="top"><a className="skip-link" href="#workbench">Skip to workbench</a><Header/>
    <main><Hero/><Workbench preset={preset} onRequestWaitlist={requestWaitlist}/><PrintNotes onPickPreset={pickPreset}/><Founder externalRequest={waitlistReq}/></main>
    <footer className="colophon page-shell">
      <span>The Proof Desk</span>
      <span>An independent, 100% browser-side preflight tool for KDP paperback &amp; hardcover creators.</span>
      <nav className="colophon-guides" aria-label="Guide links">
        {guideLinks.map(g => <a key={g.href} href={g.href}>{g.tag}</a>)}
      </nav>
      {fiverrCReviewUrl && ctaPhase >= 1 && (
        <span className="colophon-review-note">
          Built by one indie maker. The checker is free and needs no account; I also offer optional human PDF reviews on Fiverr.{' '}
          <a href={fiverrCReviewUrl} target="_blank" rel="nofollow noopener noreferrer">Human review on Fiverr ↗</a>
        </span>
      )}
      <a href="#top">Back to top ↑</a>
    </footer>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
