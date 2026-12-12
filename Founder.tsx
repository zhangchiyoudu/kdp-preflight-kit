import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import './founder.css'

const featureSpecs = {
  calibration: {
    label: 'PDF Page-Box Calibration (24–828p Interior + 1p Full-Wrap Cover)',
    dialogTitle: 'PDF Page-Box Calibration Waitlist',
    submitLabel: 'Notify me when page-box calibration is ready',
    scopeNote: 'Covers 24–828 page KDP interior PDFs and matching single-page full-wrap covers (back + spine + front on one sheet) when existing bleed artwork is already present — does not invent missing edge artwork.',
  },
  pdf: {
    label: 'Batch Export Print-Ready KDP PDF (24–828 Pages)',
    dialogTitle: 'Batch PDF Export Waitlist',
    submitLabel: 'Notify me when batch PDF export is ready',
    scopeNote: 'Covers assembling print-ready 24–828 page KDP interior PDFs with exact trim and 3-side bleed boxes.',
  },
  storyboard: {
    label: 'Generate Consistent-Character Storyboard Grid',
    dialogTitle: 'Storyboard Grid Waitlist',
    submitLabel: 'Notify me when storyboard grid is ready',
    scopeNote: 'Covers multi-page picture-book layout and character-reference planning.',
  },
} as const
export type FounderFeature = keyof typeof featureSpecs
export type WaitlistRequest = { feature: FounderFeature; token: number }
type Counts = { opens: number; submissions: number }
type Entry = { email: string; plan: string; feature: FounderFeature; source?: string; challenge?: string }

const PINTEREST_DOMAINS = [
  'pinterest.com', 'pinterest.co.uk', 'pinterest.ca', 'pinterest.com.au',
  'pinterest.de', 'pinterest.fr', 'pinterest.es', 'pinterest.it',
  'pinterest.jp', 'pinterest.nz', 'pinterest.ie', 'pinterest.at',
  'pinterest.ch', 'pinterest.se', 'pinterest.dk', 'pinterest.pt',
  'pinterest.cl', 'pinterest.com.mx', 'pinterest.ph', 'pinterest.co.kr',
  'pin.it',
] as const

const SEARCH_DOMAINS = [
  'bing.com', 'duckduckgo.com', 'search.brave.com', 'ecosia.org',
  'google.com', 'google.co.uk', 'google.ca', 'google.com.au',
  'google.de', 'google.fr', 'google.es', 'google.it', 'google.nl',
  'google.co.jp', 'google.pl', 'google.se', 'google.ie', 'google.co.in',
  'google.com.br', 'google.com.mx', 'google.co.nz', 'google.ch',
  'google.at', 'google.be', 'google.dk', 'google.no', 'google.fi',
  'google.pt', 'google.com.sg', 'google.com.hk', 'google.com.tw',
  'google.co.kr', 'google.co.za',
] as const

const DIRECTORY_DOMAINS = [
  'alternativeto.net',
  'launchfree.io',
  'selfpublishingdirectory.com',
  'author.directory',
  'tinylaunch.com',
  'smollaunch.com',
] as const

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain)
}

function matchesAnyDomain(host: string, domains: readonly string[]): boolean {
  return domains.some((d) => matchesDomain(host, d))
}

function referrerSourceLabel(): string {
  try {
    const ref = (document.referrer ?? '').trim()
    if (!ref) return 'direct'
    const host = new URL(ref).hostname.toLowerCase().replace(/\.$/, '')
    if (!host || /^[\d.:[\]]+$/.test(host)) return 'other'
    if (host === 'news.ycombinator.com') return 'hackernews'
    if (matchesDomain(host, 'producthunt.com')) return 'producthunt'
    if (matchesDomain(host, 'indiehackers.com')) return 'indiehackers'
    if (matchesAnyDomain(host, PINTEREST_DOMAINS)) return 'pinterest'
    if (matchesDomain(host, 'reddit.com')) return 'reddit'
    if (matchesDomain(host, 'github.com')) return 'github'
    if (matchesDomain(host, 'kdpcommunity.com')) return 'kdpcommunity'
    if (matchesDomain(host, 'kboards.com')) return 'kboards'
    if (matchesDomain(host, 'quora.com')) return 'quora'
    if (matchesAnyDomain(host, SEARCH_DOMAINS)) return 'search'
    if (matchesAnyDomain(host, DIRECTORY_DOMAINS)) return 'directory'
    if (host === 'zhangchiyoudu.github.io') return 'self'
    return 'other'
  } catch {
    return 'other'
  }
}

function httpsUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? '')
    if (url.protocol === 'https:' && !url.username && !url.password) return url
  } catch { /* Unconfigured links stay inactive. */ }
  return undefined
}

const endpointSetting = (import.meta.env.VITE_WAITLIST_ENDPOINT ?? '').trim()
const web3formsKey = (import.meta.env.VITE_WEB3FORMS_KEY ?? '').trim()
const endpoint = web3formsKey ? new URL('https://api.web3forms.com/submit') : httpsUrl(endpointSetting)
const tallyFormId = !web3formsKey && endpoint?.hostname === 'tally.so'
  ? /^\/(?:r|embed)\/([\w-]+)\/?$/.exec(endpoint.pathname)?.[1]
  : undefined
const localMode = endpointSetting === '' && web3formsKey === ''
const gig = httpsUrl(import.meta.env.VITE_FIVERR_GIG_URL)
const countsKey = 'kdp-preflight:founder:' + (localMode ? 'preview' : 'live')

function countsFromStorage(): Counts | null {
  try {
    const data = JSON.parse(localStorage.getItem(countsKey) ?? 'null')
    if (data && [data.opens, data.submissions].every(n => Number.isSafeInteger(n) && n >= 0)) return data
  } catch { /* Private windows can restrict local storage. */ }
  return null
}

function Lock() {
  return <svg aria-hidden="true" width="19" height="21" viewBox="0 0 20 22" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3.5" y="9.5" width="13" height="10" rx="1.5"/><path d="M6.5 9.5V6a3.5 3.5 0 0 1 7 0v3.5M10 13v3"/></svg>
}

function PassDialog({ feature, close, onSubmit }: { feature: FounderFeature; close: () => void; onSubmit: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const successHeading = useRef<HTMLHeadingElement>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState<Entry | null>(null)
  const [tallyUrl, setTallyUrl] = useState('')
  const [copyState, setCopyState] = useState<'ready' | 'copied' | 'manual'>('ready')
  const [plan, setPlan] = useState('book-pass-19-earlybird')
  const submitted = useRef(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => { request.current?.abort() }
  }, [])

  const finish = useCallback(() => {
    if (submitted.current) return
    submitted.current = true
    onSubmit()
    setSent(true)
  }, [onSubmit])

  useEffect(() => {
    if (!tallyUrl) return
    function onMessage(event: MessageEvent) {
      if (event.origin !== 'https://tally.so' || event.source !== frame.current?.contentWindow) return
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        if (data?.event === 'Tally.FormSubmitted' && data.payload?.formId === tallyFormId) finish()
      } catch { /* Ignore unrelated messages from the embedded form. */ }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [tallyUrl, finish])

  useEffect(() => { if (sent) successHeading.current?.focus() }, [sent])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || submitted.current) return
    const fields = new FormData(event.currentTarget)
    const challenge = String(fields.get('challenge') || '')
    const payload: Entry = {
      email: String(fields.get('email')).trim(),
      plan: String(fields.get('plan') || plan),
      feature,
      source: referrerSourceLabel(),
      ...(challenge ? { challenge } : {}),
    }
    setError('')
    setEntry(payload)
    if (localMode) { finish(); return }
    if (!endpoint || (endpoint.hostname === 'tally.so' && !tallyFormId)) {
      setError('The signup link is unavailable. Please try again later.')
      return
    }
    if (tallyFormId) {
      const url = new URL('/embed/' + tallyFormId, endpoint)
      url.search = new URLSearchParams({ ...payload, hideTitle: '1' }).toString()
      setTallyUrl(url.href)
      return
    }
    setBusy(true)
    const controller = new AbortController()
    request.current = controller
    const timeout = window.setTimeout(() => controller.abort(), 20000)
    try {
      const body = web3formsKey
        ? {
            access_key: web3formsKey,
            subject: 'New KDP Preflight Waitlist Signup',
            from_name: 'The Proof Desk',
            ...payload,
          }
        : payload
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'omit', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error()
      if (response.status !== 204) {
        const result = await response.json()
        if (result.error || result.ok === false || result.success === false || result.success === 'false' || result.errors?.length) throw new Error()
      }
      finish()
    } catch {
      setError('We couldn’t confirm your signup. Your answers are still here if you want to try again.')
    } finally {
      window.clearTimeout(timeout)
      request.current = null
      setBusy(false)
    }
  }

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2))
      setCopyState('copied')
    } catch { setCopyState('manual') }
  }

  const spec = featureSpecs[feature]
  const submitLabel = spec.submitLabel

  return <dialog ref={dialog} className="founder-dialog" aria-labelledby="pass-title"
    onClose={close} onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
    <div className="pass-sheet">
      <button type="button" className="pass-close" onClick={() => dialog.current?.close()} aria-label="Close waitlist">×</button>
      <h2 id="pass-title">{spec.dialogTitle}</h2>
      {sent ? <div className="pass-result">
        <h3 tabIndex={-1} ref={successHeading}>{localMode ? 'Local test complete.' : 'You’re on the free waitlist.'}</h3>
        <p>{localMode ? 'Your test ran in this browser. No email was sent or added to a live waitlist.' : 'We’ll email you once this Pro tool is ready. No payment was taken.'}</p>
        {localMode && <button type="button" className="pass-primary" onClick={copyJson}>{copyState === 'copied' ? 'Copied ✓' : 'Copy submission JSON'}</button>}
        {copyState === 'manual' && <label className="pass-field">Select and copy your submission<textarea readOnly rows={7} onFocus={e => e.target.select()} value={JSON.stringify(entry, null, 2)} /></label>}
      </div> : tallyUrl ? <div className="pass-result">
        <p>Review your details and submit the Tally form below to finish joining.</p>
        <iframe ref={frame} title="Finish your Founder Pass signup on Tally" src={tallyUrl} referrerPolicy="no-referrer" />
      </div> : <>
        <p className="pass-intro">Selected tool: <strong>{spec.label}</strong>. {spec.scopeNote} Planned price: <strong>$19 per book</strong>. No payment today.</p>
        <form onSubmit={submit}>
          <label className="pass-field">Email address<input name="email" autoComplete="email" type="email" required placeholder="you@example.com"/></label>
          <fieldset><legend>Preferred pricing when it launches (optional switch)</legend>
            <label className="pass-option">
              <input type="radio" name="plan" value="book-pass-19-earlybird" checked={plan === 'book-pass-19-earlybird'} onChange={e => setPlan(e.target.value)} />
              <span><strong>$19 one-time per book (Early-Bird · Reg. $29)</strong>No subscription — default choice</span>
            </label>
            <label className="pass-option">
              <input type="radio" name="plan" value="unlimited-15-monthly" checked={plan === 'unlimited-15-monthly'} onChange={e => setPlan(e.target.value)} />
              <span><strong>$15 per month</strong>Unlimited KDP books Pro plan</span>
            </label>
          </fieldset>
          <label className="pass-field">Biggest challenge (optional)
            <select name="challenge" defaultValue=""><option value="">Choose a challenge</option><option value="bleed-margins">Bleed and margins</option><option value="300-dpi">Upscaling to 300 DPI</option><option value="character-consistency">Character consistency</option></select>
          </label>
          <p className="pass-note">{localMode ? 'Local preview. Your answers stay in this browser.' : tallyFormId ? 'Continue to share these answers with Tally. Joining is free.' : 'Planned price: $19 per book. No payment today — joining is free. We send your email, form answers, and a referral label to process signups and measure which channels work.'}</p>
          {error && <p className="pass-error" role="alert">{error}</p>}
          <button className="pass-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : localMode ? 'Test signup locally' : tallyFormId ? 'Continue to Tally' : submitLabel} <span aria-hidden="true">→</span></button>
        </form>
      </>}
    </div>
  </dialog>
}

export default function Founder({ externalRequest }: { externalRequest?: WaitlistRequest | null }) {
  const [feature, setFeature] = useState<FounderFeature | null>(null)
  const [counts, setCounts] = useState<Counts>(() => countsFromStorage() ?? { opens: 0, submissions: 0 })
  const currentCounts = useRef(counts)
  const opener = useRef<HTMLElement | null>(null)
  const count = useCallback((key: keyof Counts) => {
    const latest = countsFromStorage() ?? currentCounts.current
    const next = { ...latest, [key]: latest[key] + 1 }
    currentCounts.current = next
    setCounts(next)
    try { localStorage.setItem(countsKey, JSON.stringify(next)) } catch { /* Counts remain available in this tab. */ }
  }, [])
  const submitted = useCallback(() => count('submissions'), [count])

  useEffect(() => {
    if (!externalRequest) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    count('opens')
    setFeature(externalRequest.feature)
  }, [externalRequest, count])

  return <section id="founder" className="founder-area" aria-labelledby="founder-title">
    <div className="founder-edition">
      <div className="founder-copy">
        <p className="founder-kicker">Upcoming software · Free waitlist</p>
        <h2 id="founder-title">From one page<br/>to a whole book.</h2>
        <p>Planned Pro tools ($19 per book early-bird · no payment today). Pick a tool to get notified when it launches.</p>
      </div>
      <div className="founder-choices">
        {(Object.keys(featureSpecs) as FounderFeature[]).map(id => <button key={id} type="button" aria-haspopup="dialog" onClick={event => {
          opener.current = event.currentTarget
          count('opens')
          setFeature(id)
        }}><Lock/><span>{featureSpecs[id].label}</span><span aria-hidden="true" className="founder-arrow">↗</span></button>)}
        {localMode && <p className="founder-counts">Local preview · {counts.opens} tool {counts.opens === 1 ? 'click' : 'clicks'} · {counts.submissions} test {counts.submissions === 1 ? 'signup' : 'signups'}</p>}
      </div>
    </div>
    <aside className="founder-gig" aria-labelledby="gig-title">
      <svg aria-hidden="true" viewBox="0 0 66 68" width="58" height="60" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m16 13-9 39 37 9 9-40z" fill="#f4d9ae"/><path d="m18 8-3 42 37 3 4-42z" fill="#f8efda"/><path d="m22 42 8-13 4 4 6-11 7 21z" fill="#93a488"/><circle cx="28" cy="19" r="3.3"/><path d="m44 41 13-25 4 2-13 25-5 5z" fill="#bd603f"/><path d="m20 49 26 2"/></svg>
      <div>
        <h3 id="gig-title">Need custom 300 DPI children’s book illustrations?</h3>
        <p>Separate Fiverr illustration service (not software): starts with a character anchor sheet + 1 KDP bleed-sized sample story page (PNG/JPG, 2 revisions) — $19 Basic Trial.</p>
      </div>
      {gig
        ? <a href={gig.href} target="_blank" rel="noreferrer">Order a character sheet + one sample page — $19 ↗</a>
        : <span className="gig-pending">Fiverr service · Opening soon (not accepting orders yet)</span>}
    </aside>
    {feature && <PassDialog feature={feature} onSubmit={submitted} close={() => {
      setFeature(null)
      opener.current?.focus()
    }}/>}
  </section>
}
