'use client'

import { useEffect, useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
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

  if (!crate) return null

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!reason.trim() || submitting) return
    onConfirm(crate.id, reason.trim())
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onCancel()
        }
      }}
    >
      <section
        className="void-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="void-title"
      >
        <div className="modal-icon">
          <X size={20} />
        </div>
        <h2 id="void-title">Void crate {crate.crateCode}?</h2>
        <p>
          Net weight <b>{crate.net.toFixed(2)} kg</b> (Gross{' '}
          <b>{crate.gross.toFixed(2)} kg</b>) will stay in the immutable cloud
          audit log but be excluded from delivery totals.
        </p>

        <div className="void-clear-tip">
          <strong>Re-weigh reminder:</strong> Clear this crate off the scale
          until the reading returns to <b>0.00 kg</b> before placing it back to
          re-weigh <b>{crate.crateCode}</b>.
        </div>

        {error && (
          <div className="error-banner" role="alert">
            <TriangleAlert size={15} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label>
            Reason for voiding
            <textarea
              autoFocus
              required
              maxLength={500}
              disabled={submitting}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Crate label mismatch or lifted before settling"
            />
          </label>
          <div className="modal-actions">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="secondary-button"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!reason.trim() || submitting}
              className="danger-button"
            >
              {submitting ? 'Voiding\u2026' : 'Void crate'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}