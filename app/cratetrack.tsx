'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { Activity, ArrowDownToLine, ArrowRight, BarChart3, Check, ChevronDown, CircleHelp, Clock3, Download, LayoutDashboard, Package, PackageCheck, Plus, Scale, Settings2, ShieldCheck, Truck, X } from 'lucide-react'
import { dataService, Delivery, Crate, Settings } from '@/lib/cratetrack-service'
import { fetchRecentOcrReadings, type OcrReading } from '@/lib/ocr-readings'

type Section = 'operator' | 'reports' | 'settings'
const money = (n: number) => n.toFixed(1)
const dateLabel = (value: string) => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
const crateFromOcrReading = (item: OcrReading, settings: Settings): Crate => {
  const gross = Number(item.weight.toFixed(1))
  const net = Number((gross - settings.tare).toFixed(1))
  const status: Crate['status'] = net < settings.minNet ? 'underweight' : net > settings.maxNet ? 'overweight' : 'ok'
  return { id: `${item.crate_code}-${item.id.slice(0, 8)}`, crateCode: item.crate_code, gross, net, status, createdAt: item.created_at }
}

export default function CrateTrack() {
  const [section, setSection] = useState<Section>('operator')
  const [deliveries, setDeliveries] = useState<Delivery[]>([])
  const [settings, setSettings] = useState<Settings>({ tare: 1.5, minNet: 15, maxNet: 25 })
  const [activeId, setActiveId] = useState<string | null>(null)
  const [reading, setReading] = useState(0)
  const [stable, setStable] = useState(false)
  const [supplier, setSupplier] = useState('')
  const [plate, setPlate] = useState('')
  const [expected, setExpected] = useState('30')
  const [selected, setSelected] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [now, setNow] = useState<Date | null>(null)
  const [voidTarget, setVoidTarget] = useState<string | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const processedOcrIds = useRef(new Set<string>())
  const ocrInitialized = useRef(false)
  const { data: ocrReadings, error: ocrError, isLoading: ocrLoading, mutate: refreshOcrReadings } = useSWR('cratetrack-ocr-readings', fetchRecentOcrReadings, {
    refreshInterval: 3000,
    revalidateOnFocus: true,
    dedupingInterval: 2000,
    errorRetryCount: 2,
  })
  const active = deliveries.find((item) => item.id === activeId) ?? null
  const crates = active?.crates ?? []
  const displayedCrates = useMemo(() => active ? crates : [...(ocrReadings ?? [])].reverse().map((item) => crateFromOcrReading(item, settings)), [active, crates, ocrReadings, settings])
  const latestOcrReading = ocrReadings?.[0]
  const latestReadingIsFresh = Boolean(latestOcrReading && now && now.getTime() - Date.parse(latestOcrReading.created_at) < 45_000)

  useEffect(() => { setDeliveries(dataService.getDeliveries()); setSettings(dataService.getSettings()) }, [])
  useEffect(() => { const update = () => setNow(new Date()); update(); const interval = window.setInterval(update, 10_000); return () => window.clearInterval(interval) }, [])
  useEffect(() => {
    if (!ocrReadings) return
    setReading(Number(latestOcrReading?.weight ?? 0))
    setStable(Boolean(latestOcrReading))
    if (!ocrInitialized.current) {
      ocrReadings.forEach((item) => processedOcrIds.current.add(item.id))
      ocrInitialized.current = true
      return
    }

    const unseen = [...ocrReadings].reverse().filter((item) => !processedOcrIds.current.has(item.id))
    unseen.forEach((item) => processedOcrIds.current.add(item.id))
    const activeDelivery = deliveries.find((item) => item.id === activeId && !item.closedAt)
    if (!activeDelivery || unseen.length === 0) return

    const startedAt = Date.parse(activeDelivery.startedAt)
    const newCrates = unseen
      .filter((item) => Date.parse(item.created_at) >= startedAt)
      .map((item) => crateFromOcrReading(item, settings))
    if (newCrates.length === 0) return

    setDeliveries((current) => {
      const next = current.map((delivery) => delivery.id === activeId ? { ...delivery, crates: [...delivery.crates, ...newCrates] } : delivery)
      dataService.saveDeliveries(next)
      return next
    })
    const latest = newCrates[newCrates.length - 1]
    setToast(`${latest.crateCode} · ${latest.gross.toFixed(1)} kg recorded`)
  }, [activeId, deliveries, latestOcrReading, ocrReadings, settings])
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(''), 2800); return () => window.clearTimeout(timer) }, [toast])

  const persist = useCallback((next: Delivery[]) => { setDeliveries(next); dataService.saveDeliveries(next) }, [])
  const startDelivery = (event: React.FormEvent) => { event.preventDefault(); if (!supplier.trim() || !plate.trim()) return; const id = `DLV-${Math.floor(1000 + Math.random() * 9000)}`; const delivery: Delivery = { id, supplier: supplier.trim(), plate: plate.trim().toUpperCase(), expected: Number(expected) || 1, startedAt: new Date().toISOString(), crates: [] }; persist([delivery, ...deliveries]); setActiveId(id); setSupplier(''); setPlate('') }
  const closeDelivery = () => { if (!active) return; persist(deliveries.map((item) => item.id === active.id ? { ...item, closedAt: new Date().toISOString() } : item)); setActiveId(null); setToast('Delivery closed and saved') }
  const voidCrate = () => { if (!active || !voidTarget || !voidReason.trim()) return; persist(deliveries.map((item) => item.id === active.id ? { ...item, crates: item.crates.map((crate) => crate.id === voidTarget ? { ...crate, status: 'void', voidReason: voidReason.trim() } : crate) } : item)); setVoidTarget(null); setVoidReason(''); setToast('Crate voided with reason') }
  const saveSettings = (next: Settings) => { setSettings(next); dataService.saveSettings(next); setToast('Settings saved') }
  const exportCsv = (delivery: Delivery) => { const lines = [['Delivery', delivery.id], ['Supplier', delivery.supplier], ['Truck plate', delivery.plate], [], ['Crate ID', 'Gross kg', 'Net kg', 'Status', 'Recorded at', 'Void reason'], ...delivery.crates.map((crate) => [crate.id, crate.gross, crate.net, crate.status, crate.createdAt, crate.voidReason ?? ''])].map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\n'); const blob = new Blob([lines], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${delivery.id}.csv`; link.click(); URL.revokeObjectURL(url) }

  const completed = deliveries.filter((item) => item.closedAt)
  const reportDelivery = deliveries.find((item) => item.id === selected) ?? completed[0]
  const validCrates = reportDelivery?.crates.filter((crate) => crate.status !== 'void') ?? []
  const summary = useMemo(() => { const gross = validCrates.reduce((sum, item) => sum + item.gross, 0); const net = validCrates.reduce((sum, item) => sum + item.net, 0); return { gross, net, average: validCrates.length ? net / validCrates.length : 0, min: validCrates.length ? Math.min(...validCrates.map((item) => item.net)) : 0, max: validCrates.length ? Math.max(...validCrates.map((item) => item.net)) : 0, flagged: validCrates.filter((item) => item.status !== 'ok').length } }, [validCrates])
  const todayLabel = now ? new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' }).format(now) : '—'
  const localTimeLabel = now ? new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(now) : '—'

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#operator" onClick={(event) => { event.preventDefault(); setSection('operator') }}><span className="brand-mark"><PackageCheck size={20} strokeWidth={1.8} /></span><span>crate<span className="brand-light">track</span><small>PRODUCE OPERATIONS</small></span></a>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="nav-list" aria-label="Main navigation">
        <button className={`nav-item ${section === 'operator' ? 'active' : ''}`} onClick={() => setSection('operator')}><LayoutDashboard size={18} />Operator<span className="nav-dot" /></button>
        <button className={`nav-item ${section === 'reports' ? 'active' : ''}`} onClick={() => setSection('reports')}><BarChart3 size={18} />Reports</button>
        <button className={`nav-item ${section === 'settings' ? 'active' : ''}`} onClick={() => setSection('settings')}><Settings2 size={18} />Settings</button>
      </nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={17} /></div><strong>Need a hand?</strong><p>Get help with weighing and deliveries.</p><button onClick={() => setToast('Support guide is coming soon')}>View help guide <ArrowRight size={14} /></button></div><div className="user-mini"><div className="avatar">JM</div><div><strong>Jordan Miller</strong><small>Delivery operator</small></div><ChevronDown size={16} className="user-chevron" /></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb"><span>Operations</span><span className="slash">/</span><strong>{section === 'operator' ? 'Operator' : section === 'reports' ? 'Reports' : 'Settings'}</strong></div><div className="top-right"><span className="today"><Clock3 size={15} />{todayLabel}</span><span className="scale-chip"><span className={`status-dot ${ocrError ? 'error' : ''}`} />CANMV <b>{ocrError ? 'Sync error' : latestReadingIsFresh ? 'Reading received' : ocrLoading ? 'Connecting' : 'Waiting for scan'}</b></span><div className="avatar small-avatar">JM</div></div></header>
      <div className="content-area">
        {section === 'operator' && <>
          <div className="page-heading"><div><div className="eyebrow">DELIVERY WORKSPACE</div><h1>Good morning, Jordan</h1><p>Let&apos;s get today&apos;s deliveries weighed and recorded.</p></div><div className="heading-date"><span className="date-icon"><Clock3 size={16} /></span><div><small>LOCAL TIME</small><strong>{localTimeLabel}</strong></div></div></div>
          {!active ? <section className="start-card"><div className="start-intro"><div className="start-icon"><Truck size={22} /></div><div><h2>Start a delivery</h2><p>Enter the delivery details to begin weighing crates.</p></div><div className="step-pill"><span>01</span> NEW DELIVERY</div></div><form onSubmit={startDelivery} className="delivery-form"><label>Supplier name<input required placeholder="e.g. Sunrise Tropical Co." value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label><label>Truck plate<input required placeholder="e.g. KCA 482D" value={plate} onChange={(e) => setPlate(e.target.value)} /></label><label>Expected crates<div className="input-suffix"><input required min="1" type="number" value={expected} onChange={(e) => setExpected(e.target.value)} /><span>crates</span></div></label><button className="primary-button start-button" type="submit"><Plus size={17} />Start delivery</button></form></section> : <section className="active-banner"><div className="live-icon"><Activity size={20} /></div><div className="active-details"><span>ACTIVE DELIVERY <i className="live-pip" /></span><strong>{active.supplier}</strong><small><Truck size={13} />{active.plate}<span className="detail-sep">·</span>{active.id}</small></div><div className="active-progress"><strong>{crates.filter((item) => item.status !== 'void').length}<small> / {active.expected}</small></strong><span>CRATES WEIGHED</span></div><button className="close-delivery" onClick={closeDelivery}>Close delivery <ArrowRight size={15} /></button></section>}
          <div className="operator-grid">
            <section className="weigh-card"><div className="card-top"><div><div className="eyebrow">LIVE WEIGHING</div><h2>Scale reading</h2></div><span className="live-label"><span className="live-pip" />LIVE</span></div><div className={`scale-display ${stable ? 'is-stable' : ''}`}><div className="scale-digits">{reading.toFixed(2)}<span>kg</span></div><div className="scale-unit">GROSS WEIGHT</div><div className="scale-guides"><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /></div><div className={`reading-state ${stable ? 'stable' : reading > .5 ? 'settling' : ''}`}><span className="state-dot" />{ocrError ? 'Cannot reach OCR feed' : latestOcrReading ? 'Latest OCR capture' : ocrLoading ? 'Connecting to Supabase…' : 'Waiting for a CanMV scan'}</div></div><div className="tare-note"><span><Scale size={15} />Tare deduction</span><strong>{settings.tare.toFixed(1)} kg</strong><small>Net weight: <b>{Math.max(0, reading - settings.tare).toFixed(1)} kg</b></small></div><div className="sim-controls"><div className="sim-title"><span>CANMV OCR FEED</span><small>Supabase · refreshes every 3 seconds</small></div><div className="ocr-device" role="status" aria-live="polite"><span className={`ocr-device-indicator ${ocrError ? 'error' : latestReadingIsFresh ? 'connected' : ''}`} /><div className="ocr-device-copy"><strong>{ocrError ? 'Supabase feed unavailable' : latestReadingIsFresh ? 'CanMV reading received' : latestOcrReading ? 'Last scan recorded' : ocrLoading ? 'Connecting to ocr_readings…' : 'Waiting for CanMV scan'}</strong><p>{ocrError ? 'The operator screen remains available, but the OCR feed could not be fetched.' : latestOcrReading ? `${latestOcrReading.crate_code} · ${latestOcrReading.weight.toFixed(1)} kg · ${dateLabel(latestOcrReading.created_at)}` : 'New crate codes and weights will appear here automatically.'}</p></div><button className="ocr-refresh" onClick={() => { void refreshOcrReadings() }} disabled={ocrLoading}>Refresh</button></div><p className="sim-hint">Start a delivery to attach new CanMV scans to its crate list.</p></div></section>
            <section className="recent-card"><div className="recent-header"><div><div className="eyebrow">{active ? 'THIS DELIVERY' : 'LATEST OCR READINGS'}</div><h2>{active ? 'Recent crates' : 'Recent OCR readings'} <span className="count-badge">{active ? crates.length : (ocrReadings?.length ?? 0)}</span></h2></div><span className="net-tag">NET WEIGHT</span></div>{displayedCrates.length === 0 ? <div className="empty-crates"><div className="empty-package"><Package size={23} /></div><strong>{active ? 'No crates weighed yet' : ocrLoading ? 'Connecting to OCR readings' : ocrError ? 'OCR readings unavailable' : 'No OCR readings yet'}</strong><p>{active ? 'New CanMV scans will appear here.' : ocrError ? 'Check the Supabase connection and read policy.' : 'New CanMV scans will appear here.'}</p></div> : <div className="crate-list">{[...displayedCrates].reverse().slice(0, 7).map((crate) => <div className={`crate-row ${crate.status === 'void' ? 'void-row' : ''}`} key={crate.id}><div className="crate-id"><span className="crate-num">{String(crate.id.split('-').at(-1)).padStart(2, '0')}</span><div><strong>{crate.crateCode ?? crate.id}</strong><small>Gross {money(crate.gross)} kg</small></div></div><strong className="crate-net">{money(crate.net)} <small>kg</small></strong><span className={`status-badge ${crate.status}`}>{crate.status === 'ok' ? 'In range' : crate.status === 'void' ? 'Voided' : crate.status}</span>{active && crate.status !== 'void' && <button className="void-button" title={`Void ${crate.id}`} aria-label={`Void ${crate.id}`} onClick={() => setVoidTarget(crate.id)}><X size={15} /></button>}</div>)}</div>}<div className="recent-footer"><span><ShieldCheck size={15} />CanMV readings synced from Supabase</span>{displayedCrates.length > 7 && <small>Showing latest 7</small>}</div></section>
          </div>
          <div className="threshold-note"><span className="threshold-icon"><ShieldCheck size={17} /></span><div><strong>Weight thresholds</strong><p>Net weight range <b>{settings.minNet}–{settings.maxNet} kg</b> · tare deduction <b>{settings.tare} kg</b></p></div><button onClick={() => setSection('settings')}>Adjust settings <ArrowRight size={14} /></button></div>
        </>}
        {section === 'reports' && <><div className="page-heading"><div><div className="eyebrow">DELIVERY INSIGHTS</div><h1>Reports &amp; history</h1><p>Review past deliveries and export crate records.</p></div>{reportDelivery && <button className="primary-button export-top" onClick={() => exportCsv(reportDelivery)}><Download size={16} />Export CSV</button>}</div><div className="report-stats"><div className="stat-card"><span>COMPLETED DELIVERIES</span><strong>{completed.length.toString().padStart(2, '0')}</strong><small><span className="stat-green">↑</span> All time</small><div className="stat-icon green"><Truck size={18} /></div></div><div className="stat-card"><span>CRATES RECEIVED</span><strong>{completed.reduce((sum, d) => sum + d.crates.filter((c) => c.status !== 'void').length, 0)}</strong><small>Across all deliveries</small><div className="stat-icon amber"><Package size={18} /></div></div><div className="stat-card"><span>FLAGGED CRATES</span><strong>{completed.reduce((sum, d) => sum + d.crates.filter((c) => c.status === 'underweight' || c.status === 'overweight').length, 0).toString().padStart(2, '0')}</strong><small>Outside weight range</small><div className="stat-icon red"><Activity size={18} /></div></div></div><div className="reports-grid"><section className="history-card"><div className="section-title"><div><h2>Delivery history</h2><p>Your recent completed deliveries</p></div><span className="history-count">{completed.length} deliveries</span></div><div className="delivery-table"><div className="table-head"><span>DELIVERY</span><span>SUPPLIER</span><span>CRATES</span><span>DATE</span><span /></div>{completed.map((delivery) => <button key={delivery.id} className={`table-row ${reportDelivery?.id === delivery.id ? 'selected' : ''}`} onClick={() => setSelected(delivery.id)}><span className="table-id"><span className="table-truck"><Truck size={16} /></span><span><strong>{delivery.id}</strong><small>{delivery.plate}</small></span></span><span className="supplier-cell">{delivery.supplier}</span><span className="crate-count">{delivery.crates.filter((c) => c.status !== 'void').length} <small>/ {delivery.expected}</small></span><span className="date-cell">{dateLabel(delivery.startedAt)}</span><ArrowRight size={15} className="row-arrow" /></button>)}</div></section><section className="weight-card"><div className="section-title"><div><h2>Crate weights</h2><p>{reportDelivery?.id ?? 'Select a delivery'}</p></div><span className="chart-legend"><i />Net kg</span></div>{validCrates.length ? <div className="bar-chart" role="img" aria-label={`Bar chart of ${validCrates.length} crate net weights in kilograms`}>{validCrates.slice(0, 28).map((crate, index) => <div className="bar-wrap" key={crate.id} title={`${crate.id}: ${crate.net} kg`}><div className={`bar ${crate.status !== 'ok' ? 'bar-flagged' : ''}`} style={{ height: `${Math.max(8, ((crate.net - 12) / 15) * 100)}%` }} /><span>{index + 1}</span></div>)}</div> : <div className="chart-empty">No weight data for this delivery.</div>}<div className="chart-axis"><span>CRATE NUMBER</span><span>Net weight (kg)</span></div><div className="summary-grid"><div><span>TOTAL NET</span><strong>{money(summary.net)} <small>kg</small></strong></div><div><span>AVERAGE</span><strong>{money(summary.average)} <small>kg</small></strong></div><div><span>MIN / MAX</span><strong>{money(summary.min)}–{money(summary.max)} <small>kg</small></strong></div><div><span>FLAGGED</span><strong className={summary.flagged ? 'flagged-text' : ''}>{summary.flagged.toString().padStart(2, '0')}</strong></div></div></section></div></>}
        {section === 'settings' && <SettingsPanel settings={settings} onSave={saveSettings} />}
      </div>
      <footer className="app-footer"><span>© 2025 CrateTrack Operations</span><span>Supabase OCR feed · delivery details stay in this browser</span></footer>
    </main>
    {toast && <div className="toast"><Check size={16} />{toast}</div>}
    {voidTarget && <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setVoidTarget(null) }}><section className="void-modal" role="dialog" aria-modal="true" aria-labelledby="void-title"><div className="modal-icon"><X size={20} /></div><h2 id="void-title">Void this crate?</h2><p>This crate will remain in the delivery record but be excluded from totals.</p><label>Reason for voiding<textarea autoFocus value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="e.g. Crate was damaged during handling" /></label><div className="modal-actions"><button onClick={() => setVoidTarget(null)} className="secondary-button">Cancel</button><button disabled={!voidReason.trim()} onClick={voidCrate} className="danger-button">Void crate</button></div></section></div>}
  </div>
}

function SettingsPanel({ settings, onSave }: { settings: Settings; onSave: (value: Settings) => void }) {
  const [draft, setDraft] = useState(settings)
  useEffect(() => setDraft(settings), [settings])
  return <><div className="page-heading"><div><div className="eyebrow">PREFERENCES</div><h1>Settings</h1><p>Configure tare deduction and crate weight thresholds.</p></div></div><section className="settings-card"><div className="settings-intro"><div className="start-icon"><Settings2 size={21} /></div><div><h2>Weighing configuration</h2><p>These values are applied to each crate as it is recorded.</p></div></div><div className="settings-fields"><label>Tare weight<input type="number" min="0" step="0.1" value={draft.tare} onChange={(e) => setDraft({ ...draft, tare: Number(e.target.value) })} /><small>Empty crate weight, deducted from gross weight.</small></label><div className="threshold-fields"><label>Underweight below<input type="number" min="0" step="0.5" value={draft.minNet} onChange={(e) => setDraft({ ...draft, minNet: Number(e.target.value) })} /><small>Net weight minimum</small></label><label>Overweight above<input type="number" min="0" step="0.5" value={draft.maxNet} onChange={(e) => setDraft({ ...draft, maxNet: Number(e.target.value) })} /><small>Net weight maximum</small></label></div></div><div className="settings-footer"><span><ShieldCheck size={15} />Saved in this browser</span><button className="primary-button" disabled={draft.minNet >= draft.maxNet || draft.tare < 0} onClick={() => onSave(draft)}><Check size={16} />Save settings</button></div></section><section className="adapter-card"><div className="adapter-symbol"><Scale size={19} /></div><div><div className="eyebrow">SCALE INPUT ADAPTER</div><h2>CanMV hardware feed</h2><p>The CanMV device writes scanned crate codes and weights to the Supabase <code>ocr_readings</code> table. CrateTrack polls for new readings every three seconds.</p><code>ocr_readings · crate_code · weight · created_at</code></div><span className="adapter-active"><i />ACTIVE</span></section><div className="data-notice"><ShieldCheck size={18} /><p><strong>Live OCR source: Supabase.</strong><br />CanMV readings are loaded from Supabase. Delivery details and settings remain local to this browser.</p></div></>
}
