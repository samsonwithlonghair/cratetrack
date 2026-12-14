'use client'

import { useMemo, useState } from 'react'
import { Package, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { Crate } from '@/lib/types'
import { cn } from '@/lib/utils'

type FilterTab = 'all' | 'flagged' | 'voided'

type CrateListCardProps = {
  crates: Crate[]
  readOnly: boolean
  hasActiveDelivery: boolean
  onRequestVoid: (crate: Crate) => void
}

function formatCrateTimestamp(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return '\u2014'
  return new Intl.DateTimeFormat('en', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms))
}

export function CrateListCard({
  crates,
  readOnly,
  hasActiveDelivery,
  onRequestVoid,
}: CrateListCardProps) {
  const [filter, setFilter] = useState<FilterTab>('all')
  const [showAll, setShowAll] = useState(false)

  const sortedCrates = useMemo(
    () =>
      [...crates].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      ),
    [crates]
  )

  const validCount = useMemo(
    () => sortedCrates.filter((c) => c.status !== 'void').length,
    [sortedCrates]
  )

  const flaggedCount = useMemo(
    () =>
      sortedCrates.filter(
        (c) => c.status === 'underweight' || c.status === 'overweight'
      ).length,
    [sortedCrates]
  )

  const voidedCount = useMemo(
    () => sortedCrates.filter((c) => c.status === 'void').length,
    [sortedCrates]
  )

  const filteredCrates = useMemo(() => {
    if (filter === 'flagged') {
      return sortedCrates.filter(
        (c) => c.status === 'underweight' || c.status === 'overweight'
      )
    }
    if (filter === 'voided') {
      return sortedCrates.filter((c) => c.status === 'void')
    }
    return sortedCrates
  }, [sortedCrates, filter])

  const visibleCrates = showAll ? filteredCrates : filteredCrates.slice(0, 7)

  const filterTabs: { id: FilterTab; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: sortedCrates.length },
    { id: 'flagged', label: 'Flagged', count: flaggedCount },
    { id: 'voided', label: 'Voided', count: voidedCount },
  ]

  return (
    <section className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            THIS DELIVERY
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Crate ledger
            </h2>
            <span className="inline-flex items-center rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs font-medium text-foreground tabular-nums">
              {validCount}
            </span>
          </div>
        </div>

        <div
          className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5"
          role="tablist"
          aria-label="Filter crate ledger"
        >
          {filterTabs.map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setFilter(tab.id)
                  setShowAll(false)
                }}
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

      {sortedCrates.length === 0 ? (
        <div className="mt-4 flex min-h-60 flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
          <div className="mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground">
            <Package className="size-5" />
          </div>
          <div className="text-sm font-medium text-foreground">
            {hasActiveDelivery ? 'No crates weighed yet' : 'No active delivery'}
          </div>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            {hasActiveDelivery
              ? readOnly
                ? 'Incoming crates recorded by the Operator will stream here live.'
                : 'Place a labeled crate (CR-0000) on the scale or use Simulator mode.'
              : readOnly
              ? 'Waiting for a Dock Operator to start a delivery.'
              : 'Start a delivery above to begin capturing crate weights.'}
          </p>
        </div>
      ) : filteredCrates.length === 0 ? (
        <div className="mt-4 flex min-h-52 flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
          <div className="text-sm font-medium text-foreground">
            {filter === 'flagged' ? 'No flagged crates' : 'No voided crates'}
          </div>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            {filter === 'flagged'
              ? 'All active crates in this delivery are within the target net weight range.'
              : 'No crates have been voided in this delivery.'}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => {
              setFilter('all')
              setShowAll(false)
            }}
          >
            Show all
          </Button>
        </div>
      ) : (
        <div className="mt-4 divide-y divide-border">
          {visibleCrates.map((crate) => {
            const showVoidBtn = !readOnly && crate.status !== 'void'
            const statusText =
              crate.status === 'ok'
                ? 'In range'
                : crate.status === 'void'
                ? 'Voided'
                : crate.status === 'underweight'
                ? 'Underweight'
                : 'Overweight'

            const statusVariant =
              crate.status === 'ok'
                ? 'success'
                : crate.status === 'void'
                ? 'secondary'
                : 'warning'

            return (
              <div
                key={crate.id}
                className={cn(
                  'flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3',
                  crate.status === 'void' && 'opacity-70'
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {crate.crateCode}
                    </span>
                    <Badge
                      variant={crate.source === 'ocr' ? 'outline' : 'warning'}
                      className="px-1.5 py-0 font-mono text-[10px]"
                    >
                      {crate.source === 'ocr' ? 'OCR' : 'SIM'}
                    </Badge>
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      Gross {crate.gross.toFixed(2)} kg
                    </span>
                    <span>&middot;</span>
                    <span>{crate.recordedBy}</span>
                    <span>&middot;</span>
                    <span className="font-mono tabular-nums">
                      {formatCrateTimestamp(crate.createdAt)}
                    </span>
                  </div>

                  {crate.status === 'void' && crate.voidReason && (
                    <p className="mt-1 text-xs text-red-700">
                      Voided by {crate.voidedBy ?? 'operator'}:{' '}
                      {crate.voidReason}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2.5 sm:justify-end">
                  <span
                    className={cn(
                      'font-mono text-sm font-semibold tabular-nums sm:w-22 sm:text-right',
                      crate.status === 'void'
                        ? 'text-muted-foreground line-through'
                        : 'text-foreground'
                    )}
                  >
                    {crate.net.toFixed(2)}{' '}
                    <span className="text-[11px] font-normal text-muted-foreground">
                      kg
                    </span>
                  </span>

                  <div className="flex sm:w-24 sm:justify-end">
                    <Badge variant={statusVariant}>{statusText}</Badge>
                  </div>

                  {!readOnly && (
                    <div className="flex w-7 shrink-0 justify-end">
                      {showVoidBtn ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          title={`Void ${crate.crateCode}`}
                          aria-label={`Void ${crate.crateCode}`}
                          onClick={() => onRequestVoid(crate)}
                          className="text-muted-foreground hover:bg-red-50 hover:text-red-700"
                        >
                          <X className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {filteredCrates.length > 7 && (
        <div className="mt-3 flex justify-end border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setShowAll((prev) => !prev)}
          >
            {showAll ? 'Show latest 7' : `Show all (${filteredCrates.length})`}
          </Button>
        </div>
      )}
    </section>
  )
}