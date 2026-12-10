import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Workbench from './Workbench'
import type { WorkbenchPreset } from './Workbench'
import Founder from './Founder'
import { pageGeometry, paperStocks, trims } from './geometry'
import type { PageView, Trim } from './geometry'
import proofSheet from './hero-proof.svg'
import mark from './mark.svg'
import './site.css'

const rejectionErrors = [
  {
    error: '“Add 0.125" (3.2 mm) to your book’s page width and 0.25" (6.4 mm) to the page height.”',
    cause: 'You selected “Bleed (PDF only)” in KDP, but one or more pages in your PDF are still exact trim size (e.g., 8.5" × 8.5" instead of 8.625" × 8.75"). Even a single mismatched page inside a 32-page PDF triggers this email.',
    fix: 'Drop your entire PDF into the workbench above to pinpoint the exact flagged page numbers, or download the free 300 DPI PNG template and resize your Canva/Photoshop canvas to the exact target size.',
    actionLabel: 'Audit PDF bleed pages',
    trimId: 'square' as Trim['id'],
    view: 'right' as PageView,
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
  {
    error: '“Expected cover size does not match uploaded PDF” / “Text outside spine”',
    cause: 'Paperback spine width depends on both exact page count AND paper stock (Premium Color is 0.002347"/page vs 0.002252"/page for White B&W). KDP also forbids spine text under 79 pages and reserves a 2.0" × 1.2" ISBN barcode box on the back cover.',
    fix: 'Switch the workbench to Full-wrap cover + spine, pick your exact paper stock and page count, and download the exact 300 DPI cover guide template.',
    actionLabel: 'Open cover + spine calculator',
    trimId: 'square' as Trim['id'],
    view: 'cover' as PageView,
  },
] as const

function Arrow({ down = false }: { down?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" style={{ transform: down ? 'rotate(90deg)' : undefined }} fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 12h16m-6-6 6 6-6 6"/></svg>
}

function Header() {
  return <header className="masthead"><div className="page-shell masthead-inner">
    <a className="wordmark" href="#top" aria-label="The Proof Desk home"><img src={mark} width="34" height="34" alt="" /> The Proof Desk</a>
    <nav className="flex items-center" aria-label="Main navigation">
      <a href="#size-chart">Size chart</a>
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
      <p className="hero-deck">Drop a multi-page KDP PDF manuscript, up to 60 book pages, or a full-wrap cover to pinpoint exact mismatched pages, 0.125″ bleed cut-offs, spine widths, and 300 DPI fixes — plus download free 300 DPI Canva/Procreate templates.</p>
      <a className="primary-action inline-flex items-center gap-3" href="#workbench">Audit your PDF or page free <Arrow /></a>
      <p className="privacy-line"><svg aria-hidden="true" width="18" height="21" viewBox="0 0 20 22" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 2 17 5v6c0 4-3 7-7 9-4-2-7-5-7-9V5z"/><path d="m6.5 11 2.2 2.2 4.5-5"/></svg><span><strong>100% Client-Side Browser Processing</strong> — Your unpublished PDFs and book illustrations never leave your device.</span></p>
    </div>
    <figure className="hero-figure"><img src={proofSheet} alt="A moonlit hare on a picture-book proof sheet with crop marks." fetchPriority="high" /><figcaption><span>Sample proof <i>/</i> The Moonlit Hare</span><span className="ink-chips" aria-hidden="true"><i/><i/><i/><i/></span></figcaption></figure>
  </section>
}

function PrintNotes({ onPickPreset }: { onPickPreset: (trimId: Trim['id'], view: PageView) => void }) {
  return <section id="print-notes" className="notes page-shell" aria-labelledby="notes-heading">
    <div className="notes-heading"><h2 id="notes-heading">Why KDP rejects picture books</h2><a href="https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6" rel="noreferrer" target="_blank">KDP print specifications ↗</a></div>
    <div className="notes-grid">
      <article><span className="line-key cut-key" aria-hidden="true"/><h3>Catch mixed PDF page sizes in seconds.</h3><p>An 8.5″ × 8.5″ full-bleed book isn’t 8.5″ × 8.5″ — KDP requires 8.625″ × 8.75″ (2588 × 2625 px). Drop your entire PDF to spot the exact page numbers missing 0.125″ bleed.</p></article>
      <article><span className="line-key safe-key" aria-hidden="true"/><h3>Spot blurry Canva exports &amp; gutter traps.</h3><p>A “300 DPI” export tag won’t save undersized pixels, and faces near the spine vanish in the fold. Auto-alternating odd/even gutter overlays show exactly where the binding swallows art.</p></article>
      <article><span className="line-key gutter-key" aria-hidden="true"/><h3>Free 300 DPI interior &amp; cover templates.</h3><p>Calculate exact paperback spine width across all 4 KDP paper stocks (24–828 pages), verify the 2″ × 1.2″ ISBN barcode box, and download a true 300 DPI guide PNG for Canva or Procreate.</p></article>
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
    <div id="rejection-decoder" className="decoder" aria-labelledby="decoder-title">
      <div className="decoder-head">
        <h3 id="decoder-title">Amazon KDP rejection email decoder</h3>
        <p>Stuck in KDP’s automated rejection loop? Match the exact email wording below to see the real cause and fix.</p>
      </div>
      <div className="decoder-list">
        {rejectionErrors.map((item, idx) => (
          <details key={idx} className="decoder-item" open={idx === 0}>
            <summary>{item.error}</summary>
            <div className="decoder-body">
              <p><strong>Why KDP sent it:</strong> {item.cause}</p>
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
  function pickPreset(trimId: Trim['id'], view: PageView) {
    setPreset({ trimId, view, token: Date.now() })
    document.getElementById('workbench')?.scrollIntoView({ behavior: 'smooth' })
  }
  return <div id="top"><a className="skip-link" href="#workbench">Skip to workbench</a><Header/>
    <main><Hero/><Workbench preset={preset}/><PrintNotes onPickPreset={pickPreset}/><Founder/></main>
    <footer className="colophon page-shell"><span>The Proof Desk</span><span>An independent, 100% browser-side preflight tool for KDP paperback creators.</span><a href="#top">Back to top ↑</a></footer>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
