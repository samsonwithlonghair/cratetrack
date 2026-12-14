'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Cpu, Eye, Package, Radio } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  CRATE_CODE_REGEX,
  evaluateTelemetryDiagnostics,
  formatCrateCodeInput,
} from '@/lib/cratetrack-service'
import type {
  Delivery,
  ScaleTelemetry,
  Settings,
  UserRole,
} from '@/lib/types'
import { cn } from '@/lib/utils'

type InputMode = 'ocr' | 'simulator'

type LiveWeighCardProps = {
  role: UserRole
  inputMode: InputMode
  onChangeInputMode: (mode: InputMode) => void
  telemetry: ScaleTelemetry
  serverNow: string
  activeDelivery: Delivery | null
  settings: Settings
  isRecordingOcr: boolean
  simReading: number
  simSettled: boolean
  simCrateCode: string
  onChangeSimCrateCode: (value: string) => void
  onSelectNextSimCode: () => void
  simWeightInput: string
  onChangeSimWeightInput: (value: string) => void
  isSimBusy: boolean
  onPlaceSimulatedCrate: (bad: boolean) => void
}

function formatTelemetryTime(updatedAt: string, serverNow: string): string {
  const updatedMs = Date.parse(updatedAt)
  const serverMs = Date.parse(serverNow)
  if (!Number.isFinite(updatedMs)) {
    return '\u2014'
  }

  const timeStr = new Intl.DateTimeFormat('en', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(updatedMs))

  if (!Number.isFinite(serverMs)) {
    return timeStr
  }

  const diffSec = Math.max(0, Math.round((serverMs - updatedMs) / 1000))
  if (diffSec < 60) {
    return `${timeStr} (${diffSec}s ago)`
  }
  const diffMin = Math.floor(diffSec / 60)
  return `${timeStr} (${diffMin}m ago)`
}

export function LiveWeighCard({
  role,
  inputMode,
  onChangeInputMode,
  telemetry,
  serverNow,
  activeDelivery,
  settings,
  isRecordingOcr,
  simReading,
  simSettled,
  simCrateCode,
  onChangeSimCrateCode,
  onSelectNextSimCode,
  simWeightInput,
  onChangeSimWeightInput,
  isSimBusy,
  onPlaceSimulatedCrate,
}: LiveWeighCardProps) {
  const [telemetryOpen, setTelemetryOpen] = useState(false)
  const disclosureRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!telemetryOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTelemetryOpen(false)
      }
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target
      if (
        disclosureRef.current &&
        target instanceof Node &&
        !disclosureRef.current.contains(target)
      ) {
        setTelemetryOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handlePointerDown)
    }
  }, [telemetryOpen])

  const isSupervisor = role === 'supervisor'
  const effectiveMode: InputMode = isSupervisor ? 'ocr' : inputMode

  const hasTelemetryWeight =
    telemetry.weightKg !== null &&
    telemetry.weightKg !== undefined &&
    Number.isFinite(telemetry.weightKg)

  const diagnostics = evaluateTelemetryDiagnostics({
    telemetry,
    activeDelivery,
    role,
    isRecording: isRecordingOcr,
  })

  const activeGross: number | null =
    effectiveMode === 'ocr'
      ? hasTelemetryWeight
        ? telemetry.weightKg
        : null
      : Number.isFinite(simReading)
      ? simReading
      : null

  const computedNet =
    activeGross !== null && activeGross !== undefined
      ? Math.max(0, Number((activeGross - settings.tare).toFixed(2)))
      : 0

  const isNetOutOfRange =
    activeGross !== null &&
    activeGross !== undefined &&
    activeGross >= 0.5 &&
    (computedNet < settings.minNet || computedNet > settings.maxNet)

  const normalizedSimCode = formatCrateCodeInput(simCrateCode)
  const isSimCodeValid = CRATE_CODE_REGEX.test(normalizedSimCode)
  const isSimDuplicate =
    activeDelivery !== null &&
    isSimCodeValid &&
    activeDelivery.crates.some(
      (crate) =>
        crate.crateCode === normalizedSimCode && crate.status !== 'void'
    )

  const simParsedWeight =
    simWeightInput.trim().length > 0 ? Number(simWeightInput) : null
  const isSimWeightInvalid =
    simParsedWeight !== null &&
    (!Number.isFinite(simParsedWeight) ||
      simParsedWeight < 0.5 ||
      simParsedWeight > 500)

  const canRunSim =
    effectiveMode === 'simulator' &&
    activeDelivery !== null &&
    isSimCodeValid &&
    !isSimDuplicate &&
    !isSimWeightInvalid &&
    !isSimBusy

  const isIdleEmptyPayload =
    telemetry.rawText.trim() === '' &&
    telemetry.crateCode === null &&
    !hasTelemetryWeight

  const simStatusLabel = simSettled
    ? `Settled \u00B7 ${normalizedSimCode} submitted`
    : simReading >= 0.5
    ? 'Simulator reading settling\u2026'
    : activeDelivery
    ? 'Simulator ready \u00B7 waiting for crate'
    : 'Start a delivery to enable simulator'

  const simProgressPct = simSettled ? 100 : simReading >= 0.5 ? 65 : 0

  const progressPct =
    effectiveMode === 'ocr' ? diagnostics.progressPct : simProgressPct

  const statusLabel =
    effectiveMode === 'ocr' ? diagnostics.label : simStatusLabel

  const visualTone: 'idle' | 'settling' | 'stable' | 'warning' | 'locked' =
    effectiveMode === 'ocr'
      ? diagnostics.tone
      : simSettled
      ? 'stable'
      : simReading >= 0.5
      ? 'settling'
      : 'idle'

  const toneStyles: Record<
    typeof visualTone,
    { panel: string; bar: string; dot: string; statusText: string }
  > = {
    idle: {
      panel: 'border-border bg-muted/40',
      bar: 'bg-slate-400',
      dot: 'bg-slate-400',
      statusText: 'text-muted-foreground',
    },
    settling: {
      panel: 'border-amber-200/80 bg-amber-50/30',
      bar: 'bg-amber-500',
      dot: 'bg-amber-500',
      statusText: 'text-amber-700',
    },
    stable: {
      panel: 'border-emerald-200 bg-emerald-50/40',
      bar: 'bg-emerald-600',
      dot: 'bg-emerald-600',
      statusText: 'text-emerald-700',
    },
    warning: {
      panel: 'border-amber-200 bg-amber-50/40',
      bar: 'bg-amber-500',
      dot: 'bg-amber-600',
      statusText: 'text-amber-800',
    },
    locked: {
      panel: 'border-border bg-muted/50',
      bar: 'bg-slate-500',
      dot: 'bg-slate-500',
      statusText: 'text-slate-700',
    },
  }

  const activeToneStyle = toneStyles[visualTone]

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {effectiveMode === 'ocr' ? 'LIVE K230 OCR' : 'SIMULATOR FALLBACK'}
          </div>
          <h2 className="mt-0.5 text-base font-semibold tracking-tight text-foreground">
            Scale reading
          </h2>
        </div>

        {!isSupervisor ? (
          <div
            className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5"
            role="group"
            aria-label="Scale input mode"
          >
            <button
              type="button"
              aria-pressed={effectiveMode === 'ocr'}
              onClick={() => onChangeInputMode('ocr')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                effectiveMode === 'ocr'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Cpu className="size-3.5" />
              <span>Live OCR</span>
            </button>
            <button
              type="button"
              aria-pressed={effectiveMode === 'simulator'}
              onClick={() => onChangeInputMode('simulator')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                effectiveMode === 'simulator'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Radio className="size-3.5" />
              <span>Simulator</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-medium text-emerald-700">
            <span className="size-1.5 rounded-full bg-emerald-600" />
            <span>LIVE &middot; 500ms</span>
          </div>
        )}
      </div>

      <div
        className={cn(
          'mt-4 overflow-hidden rounded-lg border transition-colors',
          activeToneStyle.panel
        )}
      >
        <div className="h-[3px] w-full bg-border/70" aria-hidden="true">
          <div
            className={cn(
              'h-full transition-all duration-200',
              activeToneStyle.bar
            )}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="px-4 py-5 text-center sm:px-6 sm:py-6">
          <div className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Gross weight
          </div>

          <div className="mt-1.5 flex items-baseline justify-center gap-1.5 font-mono text-4xl font-semibold tracking-tight text-foreground tabular-nums sm:text-5xl">
            <span>
              {activeGross !== null && activeGross !== undefined
                ? activeGross.toFixed(2)
                : '--.--'}
            </span>
            <span className="text-lg font-medium text-muted-foreground">
              kg
            </span>
          </div>

          <div
            className={cn(
              'mt-3 inline-flex items-center justify-center gap-2 text-xs font-medium',
              activeToneStyle.statusText
            )}
          >
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                activeToneStyle.dot
              )}
            />
            <span>{statusLabel}</span>
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-border border-t border-border bg-card/85">
          <div className="px-3 py-2.5">
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Crate ID
            </div>
            <div className="mt-0.5 truncate font-mono text-xs font-semibold text-foreground tabular-nums">
              {effectiveMode === 'ocr'
                ? telemetry.crateCode ?? '--'
                : isSimCodeValid
                ? normalizedSimCode
                : 'Enter CR-0000'}
            </div>
          </div>

          <div className="px-3 py-2.5">
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Tare
            </div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
              {settings.tare.toFixed(2)} kg
            </div>
          </div>

          <div className="px-3 py-2.5">
            <div className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Net
            </div>
            <div
              className={cn(
                'mt-0.5 font-mono text-xs font-semibold tabular-nums',
                isNetOutOfRange ? 'text-amber-700' : 'text-foreground'
              )}
            >
              {computedNet.toFixed(2)} kg
            </div>
          </div>
        </div>
      </div>

      {effectiveMode === 'ocr' ? (
        <>
          {isSupervisor && (
            <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800">
              <Eye className="mt-0.5 size-3.5 shrink-0 text-blue-600" />
              <span>
                Monitoring-only view: live readings update every 500ms; only a
                Dock Operator records or voids crates.
              </span>
            </div>
          )}

          <div
            ref={disclosureRef}
            className="relative mt-3.5 rounded-lg border border-border bg-muted/30"
          >
            <button
              type="button"
              aria-expanded={telemetryOpen}
              aria-controls="ocr-telemetry-disclosure"
              onClick={() => setTelemetryOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-muted/60"
            >
              <span className="flex items-center gap-2 font-medium text-foreground">
                <ChevronRight
                  className={cn(
                    'size-3.5 text-muted-foreground transition-transform duration-150',
                    telemetryOpen && 'rotate-90'
                  )}
                />
                <span>Raw OCR &amp; telemetry</span>
              </span>
              <span className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                {isIdleEmptyPayload
                  ? 'Awaiting frame'
                  : formatTelemetryTime(telemetry.updatedAt, serverNow)}
              </span>
            </button>

            {telemetryOpen && (
              <div
                id="ocr-telemetry-disclosure"
                className="space-y-2 rounded-b-lg border-t border-border bg-card px-3.5 py-3 text-xs lg:absolute lg:inset-x-0 lg:top-full lg:z-20 lg:mt-1.5 lg:rounded-lg lg:border lg:shadow-lg"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                    Raw payload
                  </span>
                  <code className="max-w-full rounded bg-muted px-1.5 py-0.5 text-right font-mono text-[11px] break-all text-foreground">
                    {telemetry.rawText.trim().length > 0
                      ? telemetry.rawText
                      : 'Waiting for K230 reading\u2026'}
                  </code>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Last telemetry
                  </span>
                  <span className="font-mono text-[11px] text-foreground tabular-nums">
                    {isIdleEmptyPayload
                      ? 'Awaiting first K230 frame'
                      : formatTelemetryTime(telemetry.updatedAt, serverNow)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Stability duration
                  </span>
                  <span className="font-mono text-[11px] text-foreground tabular-nums">
                    {(telemetry.stableMs / 1000).toFixed(1)}s
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="mt-4 space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Simulator fallback controls
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              source: simulator
            </span>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              type="text"
              maxLength={7}
              placeholder="CR-0001"
              aria-label="Simulated Crate ID in format CR-0000"
              className="font-mono uppercase"
              value={simCrateCode}
              onChange={(e) =>
                onChangeSimCrateCode(formatCrateCodeInput(e.target.value))
              }
              disabled={!activeDelivery || isSimBusy}
            />
            <Button
              type="button"
              variant="outline"
              onClick={onSelectNextSimCode}
              disabled={!activeDelivery || isSimBusy}
            >
              Next unused ID
            </Button>
          </div>

          {activeDelivery && !isSimCodeValid && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Enter a Crate ID matching <span className="font-mono font-semibold">CR-0000</span>{' '}
              (e.g., CR-0001).
            </div>
          )}

          {isSimDuplicate && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="font-mono font-semibold">{normalizedSimCode}</span>{' '}
              is already recorded in this delivery. Void it first or use a new
              Crate ID.
            </div>
          )}

          {isSimWeightInvalid && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Optional gross weight must be between 0.50 kg and 500.00 kg.
            </div>
          )}

          <div className="relative">
            <label htmlFor="sim-gross-weight" className="sr-only">
              Optional simulated gross weight in kilograms
            </label>
            <Input
              id="sim-gross-weight"
              type="number"
              min="0.5"
              max="500"
              step="0.05"
              placeholder="Optional gross weight (e.g. 18.50)"
              className="pr-10 font-mono tabular-nums"
              value={simWeightInput}
              onChange={(e) => onChangeSimWeightInput(e.target.value)}
              disabled={!activeDelivery || isSimBusy}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs text-muted-foreground">
              kg
            </span>
          </div>

          <div className="space-y-2 pt-0.5">
            <Button
              type="button"
              disabled={!canRunSim}
              className="w-full"
              onClick={() => onPlaceSimulatedCrate(false)}
            >
              <Package className="size-4" />
              {isSimBusy ? 'Simulating crate\u2026' : 'Place crate on scale'}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={!canRunSim}
              className="w-full border-red-200 text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
              onClick={() => onPlaceSimulatedCrate(true)}
            >
              <Package className="size-4" />
              Place bad crate (out-of-range test)
            </Button>
          </div>

          <p className="text-center text-[11px] text-muted-foreground">
            Runs locally without overwriting live K230 scale telemetry.
          </p>
        </div>
      )}
    </section>
  )
}