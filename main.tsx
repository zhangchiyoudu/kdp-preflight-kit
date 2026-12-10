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

function Arrow({ down = false }: { down?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" style={{ transform: down ? 'rotate(90deg)' : undefined }} fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 12h16m-6-6 6 6-6 6"/></svg>
}

function Header() {
  return <header className="masthead"><div className="page-shell masthead-inner">
    <a className="wordmark" href="#top" aria-label="The Proof Desk home"><img src={mark} width="34" height="34" alt="" /> The Proof Desk</a>
    <nav className="flex items-center" aria-label="Main navigation">
      <a href="#print-notes">Print notes</a>
      <a href="#size-chart">Size chart</a>
      <a href="#founder">Founder pass</a>
      <a className="nav-workbench" href="#workbench">Workbench <Arrow down /></a>
    </nav>
  </div></header>
}

function Hero() {
  return <section className="hero page-shell" aria-labelledby="hero-heading">
    <div className="hero-copy">
      <p className="product-name"><span className="printer-mark" aria-hidden="true">✳</span> KDP Preflight &amp; Cover Spine Kit</p>
      <h1 id="hero-heading">Stop getting<br /><em>“Insufficient Bleed”</em><br />emails from KDP.</h1>
      <p className="hero-deck">Drop 1–60 picture-book pages or a full-wrap paperback cover to inspect the exact 0.125″ cut-off zone, spine width, ISBN barcode box, and real 300 DPI pixel fix — before Amazon rejects your book again.</p>
      <a className="primary-action inline-flex items-center gap-3" href="#workbench">Check your page free <Arrow /></a>
      <p className="privacy-line"><svg aria-hidden="true" width="18" height="21" viewBox="0 0 20 22" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 2 17 5v6c0 4-3 7-7 9-4-2-7-5-7-9V5z"/><path d="m6.5 11 2.2 2.2 4.5-5"/></svg><span><strong>100% Client-Side Browser Processing</strong> — Your unpublished book illustrations never leave your device.</span></p>
    </div>
    <figure className="hero-figure"><img src={proofSheet} alt="A moonlit hare on a picture-book proof sheet with crop marks." fetchPriority="high" /><figcaption><span>Sample proof <i>/</i> The Moonlit Hare</span><span className="ink-chips" aria-hidden="true"><i/><i/><i/><i/></span></figcaption></figure>
  </section>
}

function PrintNotes({ onPickPreset }: { onPickPreset: (trimId: Trim['id'], view: PageView) => void }) {
  return <section id="print-notes" className="notes page-shell" aria-labelledby="notes-heading">
    <div className="notes-heading"><h2 id="notes-heading">Why KDP rejects picture books</h2><a href="https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6" rel="noreferrer" target="_blank">KDP print specifications ↗</a></div>
    <div className="notes-grid">
      <article><span className="line-key cut-key" aria-hidden="true"/><h3>Escape vague bleed rejection loops.</h3><p>An 8.5″ × 8.5″ full-bleed book isn’t 8.5″ × 8.5″ — KDP requires 8.625″ × 8.75″ (2588 × 2625 px). Extend backgrounds 0.125″ past top, bottom, and outside trim edges.</p></article>
      <article><span className="line-key safe-key" aria-hidden="true"/><h3>Catch blurry Canva exports &amp; cut-off gutters.</h3><p>A “300 DPI” export tag won’t save undersized pixels, and faces near the spine vanish in the fold. Check real pixel dimensions and keep text inside the dashed safe zone.</p></article>
      <article><span className="line-key gutter-key" aria-hidden="true"/><h3>Interior pages + full-wrap cover spine.</h3><p>Novel formatters skip full-bleed spreads and cover spine math, while InDesign is overkill. Verify 6 official KDP trim sizes, spine width, and the 2″ × 1.2″ ISBN barcode zone in seconds.</p></article>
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
    <footer className="colophon page-shell"><span>The Proof Desk</span><span>An independent tool for paperback creators.</span><a href="#top">Back to top ↑</a></footer>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
