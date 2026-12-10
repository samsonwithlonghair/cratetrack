'use client'

import { useEffect, useState } from 'react'
import {
  Check,
  Cpu,
  Settings2,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { ApiError, apiClient } from '@/lib/cratetrack-service'
import type { Settings } from '@/lib/types'

type SettingsViewProps = {
  settings: Settings
  onSaved: (next: Settings) => void
  onUnauthorized: () => void
}

function formatUpdatedAt(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return '\u2014'
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms))
}

export function SettingsView({
  settings,
  onSaved,
  onUnauthorized,
}: SettingsViewProps) {
  const [tareText, setTareText] = useState(String(settings.tare))
  const [minNetText, setMinNetText] = useState(String(settings.minNet))
  const [maxNetText, setMaxNetText] = useState(String(settings.maxNet))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setTareText(String(settings.tare))
    setMinNetText(String(settings.minNet))
    setMaxNetText(String(settings.maxNet))
  }, [settings.tare, settings.minNet, settings.maxNet])

  const parsedTare = Number(tareText)
  const parsedMin = Number(minNetText)
  const parsedMax = Number(maxNetText)

  const validationError = (() => {
    if (
      tareText.trim() === '' ||
      minNetText.trim() === '' ||
      maxNetText.trim() === '' ||
      !Number.isFinite(parsedTare) ||
      !Number.isFinite(parsedMin) ||
      !Number.isFinite(parsedMax)
    ) {
      return 'All numeric fields are required.'
    }
    if (parsedTare < 0 || parsedTare > 9999.99) {
      return 'Tare weight must be between 0 and 9999.99 kg.'
    }
    if (parsedMin < 0 || parsedMax > 500 || parsedMin >= parsedMax) {
      return 'Thresholds must satisfy 0 <= minNet < maxNet <= 500.'
    }
    return ''
  })()

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (validationError || saving) return

    setSaving(true)
    setError('')

    try {
      const updated = await apiClient.updateSettings({
        tare: Number(parsedTare.toFixed(2)),
        minNet: Number(parsedMin.toFixed(2)),
        maxNet: Number(parsedMax.toFixed(2)),
      })
      onSaved(updated)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to save weighing settings.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">SUPERVISOR CONFIGURATION</div>
          <h1>Settings</h1>
          <p>
            Configure centralized tare deduction and net-weight compliance
            thresholds.
          </p>
        </div>
      </div>

      <section className="settings-card">
        <form onSubmit={handleSubmit}>
          <div className="settings-intro">
            <div className="start-icon">
              <Settings2 size={21} />
            </div>
            <div>
              <h2>Weighing configuration</h2>
              <p>
                Applied server-side whenever a crate is recorded via K230 OCR
                or Simulator.
              </p>
            </div>
          </div>

          {error && (
            <div className="error-banner" role="alert" style={{ marginTop: 16 }}>
              <TriangleAlert size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="settings-fields">
            <label>
              Tare weight (kg)
              <input
                type="number"
                min="0"
                max="9999.99"
                step="0.05"
                disabled={saving}
                value={tareText}
                onChange={(e) => setTareText(e.target.value)}
              />
              <small>
                Empty crate weight automatically deducted from gross reading.
              </small>
            </label>

            <div className="threshold-fields">
              <label>
                Underweight below (kg)
                <input
                  type="number"
                  min="0"
                  max="500"
                  step="0.1"
                  disabled={saving}
                  value={minNetText}
                  onChange={(e) => setMinNetText(e.target.value)}
                />
                <small>Minimum compliant net weight</small>
              </label>

              <label>
                Overweight above (kg)
                <input
                  type="number"
                  min="0"
                  max="500"
                  step="0.1"
                  disabled={saving}
                  value={maxNetText}
                  onChange={(e) => setMaxNetText(e.target.value)}
                />
                <small>Maximum compliant net weight</small>
              </label>
            </div>

            {validationError && (
              <div className="sim-warning">{validationError}</div>
            )}
          </div>

          <div className="settings-footer">
            <span>
              <ShieldCheck size={15} />
              Saved to Supabase cloud &middot; Last updated by{' '}
              <b>{settings.updatedBy}</b> ({formatUpdatedAt(settings.updatedAt)}
              )
            </span>
            <button
              type="submit"
              className="primary-button"
              disabled={Boolean(validationError) || saving}
            >
              <Check size={16} />
              {saving ? 'Saving\u2026' : 'Save settings'}
            </button>
          </div>
        </form>
      </section>

      <section className="adapter-card">
        <div className="adapter-symbol">
          <Cpu size={19} />
        </div>
        <div>
          <div className="eyebrow">HARDWARE INGEST PIPELINE</div>
          <h2>K230 AI OCR &rarr; Mosquitto &rarr; Node-RED &rarr; Cloud</h2>
          <p>
            The CanMV K230 camera reads both the Crate ID label (CR-0000) and
            the scale LCD in a single frame, publishing to local Mosquitto MQTT
            where Node-RED forwards readings over HTTPS to CrateTrack.
          </p>
          <code>
            POST /api/scale/ingest &middot; x-ingest-secret &middot; 2.0s server-clock
            settle
          </code>
        </div>
        <span className="adapter-active">
          <i />
          CLOUD SYNCED
        </span>
      </section>

      <div className="data-notice">
        <ShieldCheck size={18} />
        <p>
          <strong>Centralized cloud audit log.</strong>
          <br />
          Deliveries, crate weights, threshold changes, and void reasons are
          persisted in Supabase PostgreSQL with Separation of Duties enforced on
          every API endpoint.
        </p>
      </div>
    </>
  )
}