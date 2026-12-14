'use client'

import { useEffect, useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Crate } from '@/lib/types'

type VoidModalProps = {
  crate: Crate | null
  submitting: boolean
  error: string
  onCancel: () => void
  onConfirm: (crateId: string, reason: string) => void
}

export function VoidModal({
  crate,
  submitting,
  error,
  onCancel,
  onConfirm,
}: VoidModalProps) {
  const [reason, setReason] = useState('')

  useEffect(() => {
    setReason('')
  }, [crate?.id])

  useEffect(() => {
    if (!crate) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [crate, submitting, onCancel])

  if (!crate) return null

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!reason.trim() || submitting) return
    onConfirm(crate.id, reason.trim())
  }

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
        className="w-full max-w-[440px] rounded-xl border border-border bg-card p-6 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="void-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="void-title"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              Void crate{' '}
              <span className="font-mono">{crate.crateCode}</span>?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Net weight{' '}
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {crate.net.toFixed(2)} kg
              </span>{' '}
              (Gross{' '}
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {crate.gross.toFixed(2)} kg
              </span>
              ) remains in the immutable cloud audit log and is excluded from
              delivery totals.
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Close void modal"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
          <strong>Re-weigh reminder:</strong> Clear this crate off the scale
          until the reading returns to{' '}
          <span className="font-mono font-semibold tabular-nums">0.00 kg</span>{' '}
          before placing it back to re-weigh{' '}
          <span className="font-mono font-semibold">{crate.crateCode}</span>.
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="void-reason"
              className="block text-xs font-medium text-foreground"
            >
              Reason for voiding
            </label>
            <textarea
              id="void-reason"
              autoFocus
              required
              maxLength={500}
              disabled={submitting}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Crate label mismatch or lifted before settling"
              className="min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={!reason.trim() || submitting}
            >
              {submitting ? 'Voiding\u2026' : 'Void crate'}
            </Button>
          </div>
        </form>
      </section>
    </div>
  )
}