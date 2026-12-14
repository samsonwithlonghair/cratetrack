'use client'

import { useEffect, useMemo } from 'react'
import { TriangleAlert, Truck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Delivery } from '@/lib/types'
import { cn } from '@/lib/utils'

type CloseDeliveryModalProps = {
  open: boolean
  delivery: Delivery | null
  submitting: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}

export function CloseDeliveryModal({
  open,
  delivery,
  submitting,
  error,
  onCancel,
  onConfirm,
}: CloseDeliveryModalProps) {
  useEffect(() => {
    if (!open || !delivery) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, delivery, submitting, onCancel])

  const metrics = useMemo(() => {
    if (!delivery) {
      return {
        validCount: 0,
        totalNetKg: 0,
        flaggedCount: 0,
        voidedCount: 0,
      }
    }

    const validCrates = delivery.crates.filter((c) => c.status !== 'void')
    const totalNetKg = validCrates.reduce((sum, c) => sum + c.net, 0)
    const flaggedCount = validCrates.filter(
      (c) => c.status === 'underweight' || c.status === 'overweight'
    ).length
    const voidedCount = delivery.crates.length - validCrates.length

    return {
      validCount: validCrates.length,
      totalNetKg,
      flaggedCount,
      voidedCount,
    }
  }, [delivery])

  if (!open || !delivery) return null

  const isUnderExpected = metrics.validCount < delivery.expected

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onCancel()
        }
      }}
    >
      <section
        className="w-full max-w-[460px] rounded-xl border border-border bg-card p-6 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-delivery-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="close-delivery-title"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              Close delivery{' '}
              <span className="font-mono">{delivery.id}</span>?
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {delivery.supplier}
              </span>
              <span>&middot;</span>
              <span className="inline-flex items-center gap-1 font-mono">
                <Truck className="size-3.5" />
                {delivery.plate}
              </span>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Close confirmation modal"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-lg border border-border bg-muted/40 p-3.5">
          <div>
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Active crates
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
              {metrics.validCount}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                / {delivery.expected}
              </span>
            </div>
          </div>

          <div>
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Total net
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
              {metrics.totalNetKg.toFixed(2)} kg
            </div>
          </div>

          <div>
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Flagged
            </div>
            <div
              className={cn(
                'mt-0.5 font-mono text-sm font-semibold tabular-nums',
                metrics.flaggedCount > 0 ? 'text-amber-700' : 'text-foreground'
              )}
            >
              {metrics.flaggedCount}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Voided
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
              {metrics.voidedCount}
            </div>
          </div>
        </div>

        {isUnderExpected && (
          <div className="mt-3.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
            Recorded crate count (
            <span className="font-mono font-semibold tabular-nums">
              {metrics.validCount}
            </span>
            ) is below the expected count (
            <span className="font-mono font-semibold tabular-nums">
              {delivery.expected}
            </span>
            ).
          </div>
        )}

        <p className="mt-3.5 text-xs leading-relaxed text-muted-foreground">
          Closing this delivery locks it permanently against further crate
          weighing or voiding.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3.5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={submitting}
            onClick={onConfirm}
          >
            {submitting ? 'Closing\u2026' : 'Close delivery'}
          </Button>
        </div>
      </section>
    </div>
  )
}