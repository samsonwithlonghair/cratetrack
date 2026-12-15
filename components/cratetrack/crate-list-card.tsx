'use client'

import { useState } from 'react'
import { Package, ShieldCheck, X } from 'lucide-react'
import type { Crate } from '@/lib/types'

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
  const [showAll, setShowAll] = useState(false)

  const sortedCrates = [...crates].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  )
  const visibleCrates = showAll ? sortedCrates : sortedCrates.slice(0, 7)
  const validCount = crates.filter((c) => c.status !== 'void').length

  return (
    <section className="recent-card">
      <div className="recent-header">
        <div>
          <div className="eyebrow">THIS DELIVERY</div>
          <h2>
            Recent crates{' '}
            <span className="count-badge">{validCount}</span>
          </h2>
        </div>
        <span className="net-tag">NET WEIGHT</span>
      </div>

      {sortedCrates.length === 0 ? (
        <div className="empty-crates">
          <div className="empty-package">
            <Package size={23} />
          </div>
          <strong>
            {hasActiveDelivery ? 'No crates weighed yet' : 'No active delivery'}
          </strong>
          <p>
            {hasActiveDelivery
              ? readOnly
                ? 'Incoming crates recorded by the Operator will stream here live.'
                : 'Place a labeled crate (CR-0000) on the scale or use Simulator mode.'
              : readOnly
              ? 'Waiting for a Dock Operator to start a delivery.'
              : 'Start a delivery above to begin capturing crate weights.'}
          </p>
        </div>
      ) : (
        <div className="crate-list">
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

            return (
              <div
                className={`crate-row ${
                  crate.status === 'void' ? 'void-row' : ''
                } ${!showVoidBtn && readOnly ? 'read-only-row' : ''}`}
                key={crate.id}
              >
                <div className="crate-id">
                  <span className="crate-num">
                    {crate.crateCode.replace('CR-', '')}
                  </span>
                  <div className="crate-id-body">
                    <div className="crate-id-head">
                      <strong>{crate.crateCode}</strong>
                      <span
                        className={`source-pill ${
                          crate.source === 'ocr' ? 'ocr' : 'sim'
                        }`}
                      >
                        {crate.source === 'ocr' ? 'OCR' : 'SIM'}
                      </span>
                    </div>
                    <small>
                      Gross {crate.gross.toFixed(2)} kg &middot; {crate.recordedBy} &middot;{' '}
                      {formatCrateTimestamp(crate.createdAt)}
                    </small>
                    {crate.status === 'void' && crate.voidReason && (
                      <small className="crate-void-note">
                        Voided by {crate.voidedBy ?? 'operator'}:{' '}
                        {crate.voidReason}
                      </small>
                    )}
                  </div>
                </div>

                <strong className="crate-net">
                  {crate.net.toFixed(2)} <small>kg</small>
                </strong>

                <span className={`status-badge ${crate.status}`}>
                  {statusText}
                </span>

                {!readOnly &&
                  (showVoidBtn ? (
                    <button
                      type="button"
                      className="void-button"
                      title={`Void ${crate.crateCode}`}
                      aria-label={`Void ${crate.crateCode}`}
                      onClick={() => onRequestVoid(crate)}
                    >
                      <X size={15} />
                    </button>
                  ) : (
                    <span />
                  ))}
              </div>
            )
          })}
        </div>
      )}

      <div className="recent-footer">
        <span>
          <ShieldCheck size={15} />
          Synced to Supabase cloud audit log
        </span>
        {sortedCrates.length > 7 && (
          <button
            type="button"
            className="list-toggle"
            onClick={() => setShowAll((prev) => !prev)}
          >
            {showAll ? 'Show latest 7' : `Show all (${sortedCrates.length})`}
          </button>
        )}
      </div>
    </section>
  )
}