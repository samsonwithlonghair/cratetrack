'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  Download,
  Package,
  RefreshCw,
  TriangleAlert,
  Truck,
} from 'lucide-react'
import { ApiError, apiClient } from '@/lib/cratetrack-service'
import type { Crate, Delivery, Settings } from '@/lib/types'

type ReportsViewProps = {
  settings: Settings
  onUnauthorized: () => void
}

function formatDateLabel(value: string): string {
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return '\u2014'
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms))
}

function escapeCsvCell(value: string | number | null | undefined): string {
  return `"${String(value ?? '').replace(/"/g, '""')}"`
}

function exportDeliveryCsv(delivery: Delivery) {
  const orderedCrates = [...delivery.crates].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  )

  const rows: (string | number)[][] = [
    ['Delivery ID', delivery.id],
    ['Supplier', delivery.supplier],
    ['Truck Plate', delivery.plate],
    ['Started At', delivery.startedAt],
    ['Started By', delivery.startedBy],
    ['Closed At', delivery.closedAt ?? 'Active'],
    ['Closed By', delivery.closedBy ?? ''],
    [],
    [
      'crate_code',
      'gross',
      'net',
      'status',
      'source',
      'recorded_by',
      'created_at',
      'void_reason',
      'voided_by',
    ],
    ...orderedCrates.map((crate) => [
      crate.crateCode,
      crate.gross.toFixed(2),
      crate.net.toFixed(2),
      crate.status,
      crate.source,
      crate.recordedBy,
      crate.createdAt,
      crate.voidReason ?? '',
      crate.voidedBy ?? '',
    ]),
  ]

  const csvContent = rows
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n')

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${delivery.id}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function ReportsView({ settings, onUnauthorized }: ReportsViewProps) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const inFlightRef = useRef(false)

  const loadDeliveries = useCallback(
    async (silent = false) => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      if (!silent) {
        setRefreshing(true)
      }

      try {
        const list = await apiClient.getDeliveries()
        setDeliveries(list)
        setError('')
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized()
          return
        }
        setError(
          err instanceof ApiError
            ? err.message
            : 'Failed to load deliveries from server.'
        )
      } finally {
        inFlightRef.current = false
        setLoading(false)
        setRefreshing(false)
      }
    },
    [onUnauthorized]
  )

  useEffect(() => {
    void loadDeliveries(false)

    const onFocus = () => {
      void loadDeliveries(true)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadDeliveries(true)
      }
    }

    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    const intervalId = window.setInterval(() => {
      void loadDeliveries(true)
    }, 5000)

    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.clearInterval(intervalId)
    }
  }, [loadDeliveries])

  const completedDeliveries = useMemo(
    () => deliveries.filter((d) => d.closedAt !== null),
    [deliveries]
  )
  const activeCount = deliveries.length - completedDeliveries.length

  const reportDelivery = useMemo(() => {
    if (selectedId) {
      const found = deliveries.find((d) => d.id === selectedId)
      if (found) return found
    }
    return deliveries[0] ?? null
  }, [deliveries, selectedId])

  const orderedDeliveryCrates = useMemo(() => {
    if (!reportDelivery) return []
    return [...reportDelivery.crates].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
    )
  }, [reportDelivery])

  const validCrates: Crate[] = useMemo(
    () => orderedDeliveryCrates.filter((c) => c.status !== 'void'),
    [orderedDeliveryCrates]
  )

  const allValidCratesCount = useMemo(
    () =>
      deliveries.reduce(
        (sum, d) => sum + d.crates.filter((c) => c.status !== 'void').length,
        0
      ),
    [deliveries]
  )

  const allFlaggedCount = useMemo(
    () =>
      deliveries.reduce(
        (sum, d) =>
          sum +
          d.crates.filter(
            (c) => c.status === 'underweight' || c.status === 'overweight'
          ).length,
        0
      ),
    [deliveries]
  )

  const summary = useMemo(() => {
    const gross = validCrates.reduce((sum, item) => sum + item.gross, 0)
    const net = validCrates.reduce((sum, item) => sum + item.net, 0)
    const min = validCrates.length
      ? Math.min(...validCrates.map((item) => item.net))
      : 0
    const max = validCrates.length
      ? Math.max(...validCrates.map((item) => item.net))
      : 0
    const flagged = validCrates.filter((item) => item.status !== 'ok').length
    const voided = orderedDeliveryCrates.length - validCrates.length

    return {
      gross,
      net,
      average: validCrates.length ? net / validCrates.length : 0,
      min,
      max,
      flagged,
      voided,
    }
  }, [validCrates, orderedDeliveryCrates])

  const chartScale = useMemo(() => {
    if (validCrates.length === 0) {
      return { baseline: 0, ceiling: settings.maxNet || 25 }
    }
    const minNet = Math.min(...validCrates.map((c) => c.net))
    const maxNet = Math.max(...validCrates.map((c) => c.net))
    if (minNet === maxNet) {
      return {
        baseline: Math.max(0, minNet * 0.5),
        ceiling: maxNet * 1.25 || 1,
      }
    }
    const spread = maxNet - minNet
    const baseline = Math.max(0, minNet - spread * 0.2)
    return {
      baseline,
      ceiling: maxNet,
    }
  }, [validCrates, settings.maxNet])

  const getBarHeightPct = (netWeight: number): number => {
    const range = chartScale.ceiling - chartScale.baseline
    if (range <= 0) return 65
    const pct = ((netWeight - chartScale.baseline) / range) * 86 + 14
    return Math.max(12, Math.min(100, Math.round(pct)))
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">DELIVERY INSIGHTS</div>
          <h1>Reports &amp; history</h1>
          <p>
            Review centralized cloud deliveries, inspect crate variance, and
            export audit CSVs.
          </p>
        </div>

        <div className="reports-actions">
          <button
            type="button"
            className="refresh-button"
            disabled={refreshing}
            onClick={() => void loadDeliveries(false)}
          >
            <RefreshCw size={14} />
            {refreshing ? 'Refreshing\u2026' : 'Refresh'}
          </button>
          {reportDelivery && (
            <button
              type="button"
              className="primary-button export-top"
              onClick={() => exportDeliveryCsv(reportDelivery)}
            >
              <Download size={16} />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <TriangleAlert size={15} />
          <span>{error}</span>
        </div>
      )}

      <div className="report-stats">
        <div className="stat-card">
          <span>COMPLETED DELIVERIES</span>
          <strong>{completedDeliveries.length.toString().padStart(2, '0')}</strong>
          <small>
            {activeCount > 0 ? (
              <>
                <span className="stat-green">{activeCount} active</span> now
              </>
            ) : (
              'All deliveries closed'
            )}
          </small>
          <div className="stat-icon green">
            <Truck size={18} />
          </div>
        </div>

        <div className="stat-card">
          <span>CRATES RECEIVED</span>
          <strong>{allValidCratesCount}</strong>
          <small>Across {deliveries.length} deliveries (non-void)</small>
          <div className="stat-icon amber">
            <Package size={18} />
          </div>
        </div>

        <div className="stat-card">
          <span>FLAGGED CRATES</span>
          <strong>{allFlaggedCount.toString().padStart(2, '0')}</strong>
          <small>
            Outside {settings.minNet}&ndash;{settings.maxNet} kg net range
          </small>
          <div className="stat-icon red">
            <Activity size={18} />
          </div>
        </div>
      </div>

      <div className="reports-grid">
        <section className="history-card">
          <div className="section-title">
            <div>
              <h2>Delivery history</h2>
              <p>Active and closed deliveries synced from Supabase</p>
            </div>
            <span className="history-count">
              {deliveries.length} deliveries
            </span>
          </div>

          {loading ? (
            <div className="chart-empty">Loading deliveries&hellip;</div>
          ) : deliveries.length === 0 ? (
            <div className="chart-empty">
              No deliveries recorded yet. Start a delivery in Operator view.
            </div>
          ) : (
            <div className="delivery-table">
              <div className="table-head">
                <span>DELIVERY</span>
                <span>SUPPLIER</span>
                <span>CRATES</span>
                <span>STARTED</span>
                <span />
              </div>

              {deliveries.map((delivery) => {
                const count = delivery.crates.filter(
                  (c) => c.status !== 'void'
                ).length
                const isClosed = delivery.closedAt !== null

                return (
                  <button
                    type="button"
                    key={delivery.id}
                    className={`table-row ${
                      reportDelivery?.id === delivery.id ? 'selected' : ''
                    }`}
                    onClick={() => setSelectedId(delivery.id)}
                  >
                    <span className="table-id">
                      <span className="table-truck">
                        <Truck size={16} />
                      </span>
                      <span>
                        <strong>
                          {delivery.id}
                          <span
                            className={`delivery-badge ${
                              isClosed ? 'closed' : 'active'
                            }`}
                          >
                            {isClosed ? 'Closed' : 'Active'}
                          </span>
                        </strong>
                        <small>{delivery.plate}</small>
                      </span>
                    </span>
                    <span className="supplier-cell">{delivery.supplier}</span>
                    <span className="crate-count">
                      {count} <small>/ {delivery.expected}</small>
                    </span>
                    <span className="date-cell">
                      {formatDateLabel(delivery.startedAt)}
                    </span>
                    <ArrowRight size={15} className="row-arrow" />
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <section className="weight-card">
          <div className="section-title">
            <div>
              <h2>Crate weights</h2>
              <p>
                {reportDelivery
                  ? `${reportDelivery.id} \u00B7 ${reportDelivery.supplier} (by ${reportDelivery.startedBy})`
                  : 'Select a delivery'}
              </p>
            </div>
            <span className="chart-legend">
              <i />
              Net kg
            </span>
          </div>

          {validCrates.length > 0 ? (
            <div
              className="bar-chart"
              role="img"
              aria-label={`Bar chart of ${validCrates.length} crate net weights in kilograms`}
            >
              {validCrates.map((crate, index) => (
                <div
                  className="bar-wrap"
                  key={crate.id}
                  title={`${crate.crateCode}: ${crate.net.toFixed(2)} kg (${crate.status}, ${crate.source})`}
                >
                  <div
                    className={`bar ${
                      crate.status !== 'ok' ? 'bar-flagged' : ''
                    }`}
                    style={{ height: `${getBarHeightPct(crate.net)}%` }}
                  />
                  <span>{index + 1}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="chart-empty">
              No non-void crate weights recorded for this delivery yet.
            </div>
          )}

          <div className="chart-axis">
            <span>CRATE SEQUENCE (1&ndash;{validCrates.length || 0})</span>
            <span>
              Scale: {chartScale.baseline.toFixed(1)}&ndash;
              {chartScale.ceiling.toFixed(1)} kg
            </span>
          </div>

          <div className="summary-grid">
            <div>
              <span>TOTAL NET</span>
              <strong>
                {summary.net.toFixed(2)} <small>kg</small>
              </strong>
            </div>
            <div>
              <span>AVERAGE NET</span>
              <strong>
                {summary.average.toFixed(2)} <small>kg</small>
              </strong>
            </div>
            <div>
              <span>MIN / MAX</span>
              <strong>
                {summary.min.toFixed(1)}&ndash;{summary.max.toFixed(1)}{' '}
                <small>kg</small>
              </strong>
            </div>
            <div>
              <span>FLAGGED / VOID</span>
              <strong className={summary.flagged ? 'flagged-text' : ''}>
                {summary.flagged.toString().padStart(2, '0')} /{' '}
                {summary.voided.toString().padStart(2, '0')}
              </strong>
            </div>
          </div>

          {orderedDeliveryCrates.length > 0 && (
            <div className="delivery-crate-preview">
              <h3>Audit log ({orderedDeliveryCrates.length} entries)</h3>
              <div className="preview-list">
                {orderedDeliveryCrates.map((crate) => (
                  <div
                    key={crate.id}
                    className={`preview-item ${
                      crate.status === 'void' ? 'void' : ''
                    }`}
                  >
                    <div className="preview-left">
                      <strong>{crate.crateCode}</strong>
                      <span
                        className={`source-pill ${
                          crate.source === 'ocr' ? 'ocr' : 'sim'
                        }`}
                      >
                        {crate.source === 'ocr' ? 'OCR' : 'SIM'}
                      </span>
                      <small>{crate.recordedBy}</small>
                    </div>
                    <div className="preview-right">
                      <span>{crate.net.toFixed(2)} kg</span>
                      <span className={`status-badge ${crate.status}`}>
                        {crate.status === 'ok' ? 'In range' : crate.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  )
}