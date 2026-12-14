'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Download,
  Package,
  RefreshCw,
  Search,
  TriangleAlert,
  Truck,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError, apiClient } from '@/lib/cratetrack-service'
import type { Crate, CrateStatus, Delivery, Settings } from '@/lib/types'
import { cn } from '@/lib/utils'

type ReportsViewProps = {
  settings: Settings
  onUnauthorized: () => void
}

type DeliveryStatusFilter = 'all' | 'active' | 'closed'
type AuditFilter = 'all' | 'flagged' | 'voided'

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

function formatAuditTimestamp(value: string): string {
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return '\u2014'
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms))
}

function getCrateStatusMeta(status: CrateStatus): {
  label: string
  variant: 'success' | 'warning' | 'secondary'
} {
  if (status === 'ok') {
    return { label: 'In range', variant: 'success' }
  }
  if (status === 'underweight') {
    return { label: 'Underweight', variant: 'warning' }
  }
  if (status === 'overweight') {
    return { label: 'Overweight', variant: 'warning' }
  }
  return { label: 'Voided', variant: 'secondary' }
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
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<DeliveryStatusFilter>('all')
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all')
  const [inspectedCrateId, setInspectedCrateId] = useState<string | null>(null)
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

  const filteredDeliveries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return deliveries.filter((delivery) => {
      if (statusFilter === 'active' && delivery.closedAt !== null) {
        return false
      }
      if (statusFilter === 'closed' && delivery.closedAt === null) {
        return false
      }
      if (query.length > 0) {
        const matchesId = delivery.id.toLowerCase().includes(query)
        const matchesSupplier = delivery.supplier.toLowerCase().includes(query)
        const matchesPlate = delivery.plate.toLowerCase().includes(query)
        if (!matchesId && !matchesSupplier && !matchesPlate) {
          return false
        }
      }
      return true
    })
  }, [deliveries, searchQuery, statusFilter])

  const reportDelivery = useMemo(() => {
    if (selectedId) {
      const inFiltered = filteredDeliveries.find((d) => d.id === selectedId)
      if (inFiltered) return inFiltered
    }
    if (filteredDeliveries.length > 0) {
      return filteredDeliveries[0]
    }
    if (selectedId) {
      const inAll = deliveries.find((d) => d.id === selectedId)
      if (inAll) return inAll
    }
    return deliveries[0] ?? null
  }, [deliveries, filteredDeliveries, selectedId])

  useEffect(() => {
    setInspectedCrateId(null)
  }, [reportDelivery?.id])

  const chartTare = reportDelivery ? reportDelivery.tare : settings.tare
  const chartMinNet = reportDelivery ? reportDelivery.minNet : settings.minNet
  const chartMaxNet = reportDelivery ? reportDelivery.maxNet : settings.maxNet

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
      net,
      average: validCrates.length ? net / validCrates.length : 0,
      min,
      max,
      flagged,
      voided,
    }
  }, [validCrates, orderedDeliveryCrates])

  const chartScale = useMemo(() => {
    const minThreshold = chartMinNet
    const maxThreshold = chartMaxNet
    const netValues = validCrates.map((c) => c.net)
    const dataMin =
      netValues.length > 0 ? Math.min(...netValues, minThreshold) : minThreshold
    const dataMax =
      netValues.length > 0 ? Math.max(...netValues, maxThreshold) : maxThreshold
    const span = Math.max(1, dataMax - dataMin)
    const padding = Math.max(0.8, span * 0.14)
    const baseline = Math.max(0, Number((dataMin - padding).toFixed(1)))
    const ceiling = Number((dataMax + padding).toFixed(1))

    return {
      baseline,
      ceiling: ceiling <= baseline ? baseline + 1 : ceiling,
    }
  }, [validCrates, chartMinNet, chartMaxNet])

  const getYPercent = useCallback(
    (kg: number): number => {
      const range = chartScale.ceiling - chartScale.baseline
      if (range <= 0) return 0
      const pct = ((kg - chartScale.baseline) / range) * 100
      return Math.max(0, Math.min(100, pct))
    },
    [chartScale]
  )

  const inspectedEntry = useMemo(() => {
    if (!inspectedCrateId) return null
    const index = validCrates.findIndex((c) => c.id === inspectedCrateId)
    if (index === -1) return null
    return { crate: validCrates[index], seq: index + 1 }
  }, [validCrates, inspectedCrateId])

  const auditFlaggedCount = useMemo(
    () =>
      orderedDeliveryCrates.filter(
        (c) => c.status === 'underweight' || c.status === 'overweight'
      ).length,
    [orderedDeliveryCrates]
  )

  const auditVoidedCount = useMemo(
    () => orderedDeliveryCrates.filter((c) => c.status === 'void').length,
    [orderedDeliveryCrates]
  )

  const indexedAuditCrates = useMemo(() => {
    const indexed = orderedDeliveryCrates.map((crate, idx) => ({
      crate,
      seq: idx + 1,
    }))
    if (auditFilter === 'flagged') {
      return indexed.filter(
        ({ crate }) =>
          crate.status === 'underweight' || crate.status === 'overweight'
      )
    }
    if (auditFilter === 'voided') {
      return indexed.filter(({ crate }) => crate.status === 'void')
    }
    return indexed
  }, [orderedDeliveryCrates, auditFilter])

  const hasActiveHistoryFilter =
    searchQuery.trim().length > 0 || statusFilter !== 'all'

  const minThresholdPct = getYPercent(chartMinNet)
  const maxThresholdPct = getYPercent(chartMaxNet)
  const bandBottomPct = Math.min(minThresholdPct, maxThresholdPct)
  const bandHeightPct = Math.max(0, maxThresholdPct - minThresholdPct)
  const tightThresholds = maxThresholdPct - minThresholdPct < 14
  const tickStep = validCrates.length > 60 ? 10 : 5

  const statusTabs: { id: DeliveryStatusFilter; label: string; count: number }[] =
    [
      { id: 'all', label: 'All', count: deliveries.length },
      { id: 'active', label: 'Active', count: activeCount },
      { id: 'closed', label: 'Closed', count: completedDeliveries.length },
    ]

  const auditTabs: { id: AuditFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: orderedDeliveryCrates.length },
    { id: 'flagged', label: 'Flagged', count: auditFlaggedCount },
    { id: 'voided', label: 'Voided', count: auditVoidedCount },
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Reports &amp; history
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void loadDeliveries(false)}
          >
            <RefreshCw
              className={cn('size-3.5', refreshing && 'animate-spin')}
            />
            <span>{refreshing ? 'Refreshing\u2026' : 'Refresh'}</span>
          </Button>

          {reportDelivery && (
            <Button
              type="button"
              size="sm"
              onClick={() => exportDeliveryCsv(reportDelivery)}
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
          role="alert"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Completed deliveries
            </span>
            <Truck className="size-4 text-muted-foreground" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {completedDeliveries.length.toString().padStart(2, '0')}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Crates received
            </span>
            <Package className="size-4 text-muted-foreground" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {allValidCratesCount}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Flagged crates
            </span>
            <Activity className="size-4 text-muted-foreground" />
          </div>
          <div
            className={cn(
              'mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums',
              allFlaggedCount > 0 ? 'text-amber-700' : 'text-foreground'
            )}
          >
            {allFlaggedCount.toString().padStart(2, '0')}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)]">
        <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Delivery history
            </h2>
            <Badge variant="secondary" className="font-mono">
              {hasActiveHistoryFilter
                ? `${filteredDeliveries.length} / ${deliveries.length}`
                : `${deliveries.length} ${
                    deliveries.length === 1 ? 'delivery' : 'deliveries'
                  }`}
            </Badge>
          </div>

          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search DLV ID, supplier, or plate\u2026"
                aria-label="Search deliveries by ID, supplier, or plate"
                className="h-8 pr-8 pl-8 text-xs"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear delivery search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div
              className="inline-flex shrink-0 items-center rounded-lg border border-border bg-muted p-0.5"
              role="tablist"
              aria-label="Filter deliveries by status"
            >
              {statusTabs.map((tab) => {
                const active = statusFilter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      ({tab.count})
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {loading ? (
            <div className="mt-4 flex min-h-60 flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
              Loading deliveries&hellip;
            </div>
          ) : deliveries.length === 0 ? (
            <div className="mt-4 flex min-h-60 flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
              <div className="text-sm font-medium text-foreground">
                No deliveries recorded yet
              </div>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Start a delivery in Operator view to capture crate weights.
              </p>
            </div>
          ) : filteredDeliveries.length === 0 ? (
            <div className="mt-4 flex min-h-60 flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
              <div className="text-sm font-medium text-foreground">
                No matching deliveries
              </div>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                No deliveries match your current search or status filter.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setSearchQuery('')
                  setStatusFilter('all')
                }}
              >
                Clear filters
              </Button>
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-lg border border-border">
              <div className="hidden grid-cols-[minmax(135px,1.15fr)_minmax(110px,1.1fr)_78px_108px] gap-2 border-b border-border bg-muted/40 px-3 py-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase sm:grid">
                <span>Delivery</span>
                <span>Supplier</span>
                <span className="text-right">Crates</span>
                <span className="text-right">Started</span>
              </div>

              <div className="max-h-[420px] divide-y divide-border overflow-y-auto">
                {filteredDeliveries.map((delivery) => {
                  const validCount = delivery.crates.filter(
                    (c) => c.status !== 'void'
                  ).length
                  const isClosed = delivery.closedAt !== null
                  const isSelected = reportDelivery?.id === delivery.id

                  return (
                    <button
                      type="button"
                      key={delivery.id}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedId(delivery.id)}
                      className={cn(
                        'grid w-full grid-cols-1 gap-1.5 border-l-2 px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset sm:grid-cols-[minmax(135px,1.15fr)_minmax(110px,1.1fr)_78px_108px] sm:items-center sm:gap-2',
                        isSelected
                          ? 'border-l-primary bg-emerald-50/40'
                          : 'border-l-transparent bg-card hover:bg-muted/40'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                            {delivery.id}
                          </span>
                          <Badge
                            variant={isClosed ? 'secondary' : 'success'}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {isClosed ? 'Closed' : 'Active'}
                          </Badge>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          {delivery.plate}
                        </div>
                      </div>

                      <div className="truncate text-xs font-medium text-foreground">
                        {delivery.supplier}
                      </div>

                      <div className="flex items-center justify-between text-xs sm:block sm:text-right">
                        <span className="font-mono font-semibold text-foreground tabular-nums">
                          {validCount}{' '}
                          <span className="font-normal text-muted-foreground">
                            / {delivery.expected}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums sm:hidden">
                          {formatDateLabel(delivery.startedAt)}
                        </span>
                      </div>

                      <div className="hidden text-right font-mono text-[11px] text-muted-foreground tabular-nums sm:block">
                        {formatDateLabel(delivery.startedAt)}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Crate weights
                </h2>
                {reportDelivery && (
                  <Badge
                    variant={
                      reportDelivery.closedAt !== null ? 'secondary' : 'success'
                    }
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {reportDelivery.closedAt !== null ? 'Closed' : 'Active'}
                  </Badge>
                )}
              </div>
              {reportDelivery ? (
                <>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="font-mono font-medium text-foreground">
                      {reportDelivery.id}
                    </span>
                    <span>&middot;</span>
                    <span className="font-medium text-foreground">
                      {reportDelivery.supplier}
                    </span>
                    <span>&middot;</span>
                    <span className="font-mono">{reportDelivery.plate}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    Tare {chartTare.toFixed(2)} kg &middot; Target{' '}
                    {chartMinNet.toFixed(1)}&ndash;{chartMaxNet.toFixed(1)} kg
                  </div>
                </>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  Select a delivery to inspect crate weight distribution
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-xs bg-primary" />
                In range
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-xs bg-amber-600" />
                Flagged
              </span>
            </div>
          </div>

          <div
            className="mt-4 flex min-h-[38px] flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3 py-1.5 text-xs"
            aria-live="polite"
          >
            {inspectedEntry ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-foreground tabular-nums">
                    #{inspectedEntry.seq}
                  </span>
                  <span className="font-mono font-semibold text-foreground">
                    {inspectedEntry.crate.crateCode}
                  </span>
                  <Badge
                    variant={
                      getCrateStatusMeta(inspectedEntry.crate.status).variant
                    }
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {getCrateStatusMeta(inspectedEntry.crate.status).label}
                  </Badge>
                  <Badge
                    variant={
                      inspectedEntry.crate.source === 'ocr'
                        ? 'outline'
                        : 'warning'
                    }
                    className="px-1.5 py-0 font-mono text-[10px]"
                  >
                    {inspectedEntry.crate.source === 'ocr' ? 'OCR' : 'SIM'}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                  <span>
                    Net{' '}
                    <strong className="font-mono text-foreground tabular-nums">
                      {inspectedEntry.crate.net.toFixed(2)} kg
                    </strong>
                  </span>
                  <span>
                    Gross{' '}
                    <strong className="font-mono text-foreground tabular-nums">
                      {inspectedEntry.crate.gross.toFixed(2)} kg
                    </strong>
                  </span>
                  <span>by {inspectedEntry.crate.recordedBy}</span>
                </div>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">
                  {validCrates.length > 0
                    ? 'Hover, focus, or tap any bar to inspect crate details'
                    : 'Awaiting non-void crate weights'}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Target {chartMinNet.toFixed(1)}&ndash;
                  {chartMaxNet.toFixed(1)} kg net
                </span>
              </>
            )}
          </div>

          {validCrates.length > 0 ? (
            <div className="mt-3 rounded-lg border border-border bg-card p-3">
              <div className="flex items-start">
                <div
                  className="relative h-44 w-16 shrink-0 border-r border-border pr-2 select-none"
                  aria-hidden="true"
                >
                  <span
                    className={cn(
                      'absolute right-2 font-mono text-[10px] leading-none font-medium whitespace-nowrap text-muted-foreground tabular-nums',
                      tightThresholds ? 'translate-y-0 pb-0.5' : 'translate-y-1/2'
                    )}
                    style={{
                      bottom: `${
                        tightThresholds
                          ? Math.min(86, maxThresholdPct)
                          : Math.min(93, Math.max(7, maxThresholdPct))
                      }%`,
                    }}
                  >
                    Max {chartMaxNet.toFixed(1)}
                  </span>
                  <span
                    className={cn(
                      'absolute right-2 font-mono text-[10px] leading-none font-medium whitespace-nowrap text-muted-foreground tabular-nums',
                      tightThresholds
                        ? 'translate-y-full pt-0.5'
                        : 'translate-y-1/2'
                    )}
                    style={{
                      bottom: `${
                        tightThresholds
                          ? Math.max(14, minThresholdPct)
                          : Math.min(93, Math.max(7, minThresholdPct))
                      }%`,
                    }}
                  >
                    Min {chartMinNet.toFixed(1)}
                  </span>
                </div>

                <div className="relative min-w-0 flex-1">
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-44 border-b border-border"
                    aria-hidden="true"
                  >
                    <div
                      className="absolute inset-x-0 bg-emerald-500/[0.06]"
                      style={{
                        bottom: `${bandBottomPct}%`,
                        height: `${bandHeightPct}%`,
                      }}
                    />
                    <div
                      className="absolute inset-x-0 border-t border-dashed border-amber-600/65"
                      style={{ bottom: `${maxThresholdPct}%` }}
                    />
                    <div
                      className="absolute inset-x-0 border-t border-dashed border-amber-600/65"
                      style={{ bottom: `${minThresholdPct}%` }}
                    />
                  </div>

                  <div
                    className="relative z-10 overflow-x-auto px-2 pb-1"
                    role="region"
                    aria-label={`Bar chart of ${validCrates.length} crate net weights in kilograms`}
                    onMouseLeave={() => setInspectedCrateId(null)}
                  >
                    <div className="flex min-w-full items-end gap-1">
                      {validCrates.map((crate, index) => {
                        const seq = index + 1
                        const barPct =
                          crate.net > 0 ? Math.max(2, getYPercent(crate.net)) : 0
                        const isFlagged = crate.status !== 'ok'
                        const isInspected = inspectedEntry?.crate.id === crate.id
                        const total = validCrates.length
                        const showTickLabel =
                          total <= 24
                            ? true
                            : seq === 1 ||
                              seq === total ||
                              (seq % tickStep === 0 && total - seq >= 2)

                        return (
                          <div
                            key={crate.id}
                            className="flex min-w-[14px] max-w-[28px] flex-1 flex-col items-center"
                          >
                            <div className="relative flex h-44 w-full items-end justify-center">
                              <button
                                type="button"
                                onMouseEnter={() =>
                                  setInspectedCrateId(crate.id)
                                }
                                onFocus={() => setInspectedCrateId(crate.id)}
                                onBlur={() =>
                                  setInspectedCrateId((prev) =>
                                    prev === crate.id ? null : prev
                                  )
                                }
                                onClick={() => setInspectedCrateId(crate.id)}
                                aria-label={`Crate #${seq} ${crate.crateCode}, net ${crate.net.toFixed(2)} kg, gross ${crate.gross.toFixed(2)} kg, ${crate.status}, ${crate.source}, recorded by ${crate.recordedBy}`}
                                className="group relative flex h-full w-full items-end justify-center rounded-t-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span
                                  className={cn(
                                    'w-full max-w-[16px] rounded-t-[3px] transition-colors',
                                    isFlagged
                                      ? isInspected
                                        ? 'bg-amber-700'
                                        : 'bg-amber-600 group-hover:bg-amber-700'
                                      : isInspected
                                      ? 'bg-emerald-800'
                                      : 'bg-primary group-hover:bg-emerald-800',
                                    isInspected &&
                                      'ring-2 ring-slate-900/20 ring-offset-1'
                                  )}
                                  style={{ height: `${barPct}%` }}
                                />
                              </button>
                            </div>

                            <div className="mt-1.5 flex h-4 w-full items-center justify-center overflow-visible">
                              {showTickLabel ? (
                                <span className="font-mono text-[10px] leading-none whitespace-nowrap text-muted-foreground tabular-nums">
                                  {seq}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex h-48 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 text-center text-xs text-muted-foreground">
              No non-void crate weights recorded for this delivery yet.
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
            <span>CRATE SEQUENCE (1&ndash;{validCrates.length})</span>
            <span>
              Scale: {chartScale.baseline.toFixed(1)}&ndash;
              {chartScale.ceiling.toFixed(1)} kg
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
            <div>
              <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                Total net
              </div>
              <div className="mt-1 font-mono text-base font-semibold text-foreground tabular-nums">
                {summary.net.toFixed(2)}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  kg
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                Average net
              </div>
              <div className="mt-1 font-mono text-base font-semibold text-foreground tabular-nums">
                {summary.average.toFixed(2)}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  kg
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                Min / Max
              </div>
              <div className="mt-1 font-mono text-base font-semibold text-foreground tabular-nums">
                {summary.min.toFixed(1)}&ndash;{summary.max.toFixed(1)}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  kg
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                Flagged / Void
              </div>
              <div
                className={cn(
                  'mt-1 font-mono text-base font-semibold tabular-nums',
                  summary.flagged > 0 ? 'text-amber-700' : 'text-foreground'
                )}
              >
                {summary.flagged.toString().padStart(2, '0')} /{' '}
                {summary.voided.toString().padStart(2, '0')}
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Crate audit log
              </h2>
              <Badge variant="secondary" className="font-mono">
                {orderedDeliveryCrates.length}{' '}
                {orderedDeliveryCrates.length === 1 ? 'entry' : 'entries'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {reportDelivery
                ? `${reportDelivery.id} \u00B7 ${reportDelivery.supplier} (${reportDelivery.plate})`
                : 'Select a delivery to inspect full crate audit entries'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5"
              role="tablist"
              aria-label="Filter crate audit log"
            >
              {auditTabs.map((tab) => {
                const active = auditFilter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setAuditFilter(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      ({tab.count})
                    </span>
                  </button>
                )
              })}
            </div>

            {reportDelivery && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => exportDeliveryCsv(reportDelivery)}
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </Button>
            )}
          </div>
        </div>

        {!reportDelivery || orderedDeliveryCrates.length === 0 ? (
          <div className="mt-4 flex min-h-36 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 text-center text-xs text-muted-foreground">
            {reportDelivery
              ? `No crate entries recorded for ${reportDelivery.id} yet.`
              : 'No delivery selected.'}
          </div>
        ) : indexedAuditCrates.length === 0 ? (
          <div className="mt-4 flex min-h-36 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-center">
            <div className="text-sm font-medium text-foreground">
              {auditFilter === 'flagged'
                ? 'No flagged crates in this delivery'
                : 'No voided crates in this delivery'}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => setAuditFilter('all')}
            >
              Show all
            </Button>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Crate ID</th>
                  <th className="px-3 py-2.5 text-right">Gross</th>
                  <th className="px-3 py-2.5 text-right">Net</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5">Recorded by</th>
                  <th className="px-3 py-2.5">Timestamp</th>
                  <th className="px-3 py-2.5">Audit notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {indexedAuditCrates.map(({ crate, seq }) => {
                  const statusMeta = getCrateStatusMeta(crate.status)
                  const isVoid = crate.status === 'void'

                  return (
                    <tr
                      key={crate.id}
                      className={cn(
                        'transition-colors hover:bg-muted/30',
                        isVoid && 'bg-muted/15 opacity-80'
                      )}
                    >
                      <td className="px-3 py-2.5 font-mono text-muted-foreground tabular-nums">
                        {seq}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-foreground">
                        {crate.crateCode}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-muted-foreground tabular-nums">
                        {crate.gross.toFixed(2)} kg
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2.5 text-right font-mono font-semibold tabular-nums',
                          isVoid
                            ? 'text-muted-foreground line-through'
                            : 'text-foreground'
                        )}
                      >
                        {crate.net.toFixed(2)} kg
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            crate.source === 'ocr' ? 'outline' : 'warning'
                          }
                          className="font-mono text-[10px]"
                        >
                          {crate.source === 'ocr' ? 'OCR' : 'SIM'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-foreground">
                        {crate.recordedBy}
                      </td>
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatAuditTimestamp(crate.createdAt)}
                      </td>
                      <td className="px-3 py-2.5">
                        {isVoid ? (
                          <span className="text-red-700">
                            Voided by {crate.voidedBy ?? 'operator'}:{' '}
                            {crate.voidReason ?? 'No reason provided'}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">&mdash;</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}