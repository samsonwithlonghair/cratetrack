'use client'

import { useEffect, useState } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
    <div className="max-w-3xl space-y-5">
      <h1 className="text-xl font-semibold tracking-tight text-foreground">
        Settings
      </h1>

      <section className="rounded-xl border border-border bg-card p-6 shadow-xs">
        <form onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <div
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
              role="alert"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-tare"
                className="block text-xs font-medium text-foreground"
              >
                Tare weight (kg)
              </label>
              <div className="relative">
                <Input
                  id="settings-tare"
                  type="number"
                  min="0"
                  max="9999.99"
                  step="0.05"
                  disabled={saving}
                  value={tareText}
                  onChange={(e) => setTareText(e.target.value)}
                  className="pr-10 font-mono tabular-nums"
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs text-muted-foreground">
                  kg
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Empty crate weight automatically deducted from gross reading.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-min-net"
                  className="block text-xs font-medium text-foreground"
                >
                  Underweight below (kg)
                </label>
                <div className="relative">
                  <Input
                    id="settings-min-net"
                    type="number"
                    min="0"
                    max="500"
                    step="0.1"
                    disabled={saving}
                    value={minNetText}
                    onChange={(e) => setMinNetText(e.target.value)}
                    className="pr-10 font-mono tabular-nums"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs text-muted-foreground">
                    kg
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Minimum compliant net weight
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="settings-max-net"
                  className="block text-xs font-medium text-foreground"
                >
                  Overweight above (kg)
                </label>
                <div className="relative">
                  <Input
                    id="settings-max-net"
                    type="number"
                    min="0"
                    max="500"
                    step="0.1"
                    disabled={saving}
                    value={maxNetText}
                    onChange={(e) => setMaxNetText(e.target.value)}
                    className="pr-10 font-mono tabular-nums"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs text-muted-foreground">
                    kg
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Maximum compliant net weight
                </p>
              </div>
            </div>

            {validationError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <span>{validationError}</span>
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-muted/35 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Compliant net band
                  </span>
                  <Badge variant="success">Valid band</Badge>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>
                    Net:{' '}
                    <strong className="font-mono text-foreground tabular-nums">
                      {parsedMin.toFixed(2)}&ndash;{parsedMax.toFixed(2)} kg
                    </strong>
                  </span>
                  <span>
                    Tare:{' '}
                    <strong className="font-mono text-foreground tabular-nums">
                      {parsedTare.toFixed(2)} kg
                    </strong>
                  </span>
                  <span>
                    Expected gross:{' '}
                    <strong className="font-mono text-foreground tabular-nums">
                      {(parsedTare + parsedMin).toFixed(2)}&ndash;
                      {(parsedTare + parsedMax).toFixed(2)} kg
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                Last updated by{' '}
                <span className="font-medium text-foreground">
                  {settings.updatedBy}
                </span>{' '}
                &middot;{' '}
                <span className="font-mono tabular-nums">
                  {formatUpdatedAt(settings.updatedAt)}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                Applies to new deliveries only; active and closed deliveries
                retain their original thresholds.
              </p>
            </div>

            <Button
              type="submit"
              disabled={Boolean(validationError) || saving}
            >
              <Check className="size-4" />
              <span>{saving ? 'Saving\u2026' : 'Save settings'}</span>
            </Button>
          </div>
        </form>
      </section>
    </div>
  )
}