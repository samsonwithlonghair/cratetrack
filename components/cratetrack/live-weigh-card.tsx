'use client'

import { Cpu, Eye, Package, Radio, Scale } from 'lucide-react'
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

  const activeGross =
    effectiveMode === 'ocr'
      ? hasTelemetryWeight
        ? telemetry.weightKg
        : null
      : simReading

  const computedNet =
    activeGross !== null && activeGross !== undefined
      ? Math.max(0, activeGross - settings.tare)
      : 0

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

  const displayStable =
    effectiveMode === 'ocr'
      ? diagnostics.tone === 'stable' || diagnostics.tone === 'locked'
      : simSettled

  const displayWarning =
    effectiveMode === 'ocr' && diagnostics.tone === 'warning'

  return (
    <section className="weigh-card">
      <div className="card-top">
        <div>
          <div className="eyebrow">
            {effectiveMode === 'ocr' ? 'LIVE K230 OCR' : 'SIMULATOR FALLBACK'}
          </div>
          <h2>Scale reading</h2>
        </div>

        {!isSupervisor ? (
          <div className="mode-toggle" role="group" aria-label="Scale input mode">
            <button
              type="button"
              className={`mode-tab ${effectiveMode === 'ocr' ? 'active' : ''}`}
              onClick={() => onChangeInputMode('ocr')}
            >
              <Cpu size={12} />
              Live OCR
            </button>
            <button
              type="button"
              className={`mode-tab ${
                effectiveMode === 'simulator' ? 'active' : ''
              }`}
              onClick={() => onChangeInputMode('simulator')}
            >
              <Radio size={12} />
              Simulator
            </button>
          </div>
        ) : (
          <span className="live-label">
            <span className="live-pip" />
            LIVE STREAM
          </span>
        )}
      </div>

      <div
        className={`scale-display ${displayStable ? 'is-stable' : ''} ${
          displayWarning ? 'is-warning' : ''
        }`}
      >
        {effectiveMode === 'ocr' && (
          <div className="settle-track" aria-hidden="true">
            <div
              className={`settle-fill ${
                diagnostics.tone === 'warning' ? 'warning' : ''
              }`}
              style={{ width: `${diagnostics.progressPct}%` }}
            />
          </div>
        )}

        <div className="scale-digits">
          {activeGross !== null && activeGross !== undefined
            ? activeGross.toFixed(2)
            : '--.--'}
          <span>kg</span>
        </div>

        <div className="scale-unit">GROSS WEIGHT</div>

        {effectiveMode === 'ocr' ? (
          <div className="detected-code-pill">
            {telemetry.crateCode
              ? `Crate ID: ${telemetry.crateCode}`
              : 'Crate ID: --'}
          </div>
        ) : (
          <div className="detected-code-pill">
            {isSimCodeValid
              ? `Simulated ID: ${normalizedSimCode}`
              : 'Simulated ID: Enter CR-0000'}
          </div>
        )}

        <div className="scale-guides">
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>

        {effectiveMode === 'ocr' ? (
          <div className={`reading-state ${diagnostics.tone}`}>
            <span className="state-dot" />
            {diagnostics.label}
          </div>
        ) : (
          <div
            className={`reading-state ${
              simSettled ? 'stable' : simReading >= 0.5 ? 'settling' : 'idle'
            }`}
          >
            <span className="state-dot" />
            {simSettled
              ? `Settled \u00B7 ${normalizedSimCode} submitted`
              : simReading >= 0.5
              ? 'Simulator reading settling\u2026'
              : activeDelivery
              ? 'Simulator ready \u00B7 waiting for crate'
              : 'Start a delivery to enable simulator'}
          </div>
        )}
      </div>

      <div className="tare-note">
        <span>
          <Scale size={15} />
          Tare deduction
        </span>
        <strong>{settings.tare.toFixed(2)} kg</strong>
        <small>
          Net weight: <b>{computedNet.toFixed(2)} kg</b>
        </small>
      </div>

      {effectiveMode === 'ocr' ? (
        <>
          <div className="ocr-diagnostics">
            <div className="diag-row">
              <span>Raw OCR payload</span>
              <code>
                {telemetry.rawText.trim().length > 0
                  ? telemetry.rawText
                  : 'Waiting for K230 reading\u2026'}
              </code>
            </div>
            <div className="diag-row">
              <span>Last telemetry</span>
              <strong>
                {isIdleEmptyPayload
                  ? 'Awaiting first K230 frame'
                  : formatTelemetryTime(telemetry.updatedAt, serverNow)}
              </strong>
            </div>
            <div className="diag-row">
              <span>Auto-record rule</span>
              <strong>
                {isSupervisor
                  ? 'Disabled (Supervisor monitor)'
                  : activeDelivery
                  ? '2.0s settle \u00B7 >= 0.50 kg \u00B7 unique CR-0000'
                  : 'Waiting for active delivery'}
              </strong>
            </div>
          </div>

          {isSupervisor && (
            <div className="monitor-notice">
              <Eye size={15} />
              <span>
                Monitoring-only view: live readings update every 500ms; only a
                Dock Operator records or voids crates.
              </span>
            </div>
          )}
        </>
      ) : (
        <div className="sim-controls">
          <div className="sim-title">
            <span>SIMULATOR FALLBACK CONTROLS</span>
            <small>Records to cloud via API (source: simulator)</small>
          </div>

          <div className="sim-code-row">
            <input
              type="text"
              className="sim-code-input"
              maxLength={7}
              placeholder="CR-0001"
              aria-label="Simulated Crate ID in format CR-0000"
              value={simCrateCode}
              onChange={(e) =>
                onChangeSimCrateCode(formatCrateCodeInput(e.target.value))
              }
              disabled={!activeDelivery || isSimBusy}
            />
            <button
              type="button"
              className="sim-next-btn"
              onClick={onSelectNextSimCode}
              disabled={!activeDelivery || isSimBusy}
            >
              Next unused ID
            </button>
          </div>

          {activeDelivery && !isSimCodeValid && (
            <div className="sim-warning">
              Enter a Crate ID matching <b>CR-0000</b> (e.g., CR-0001).
            </div>
          )}

          {isSimDuplicate && (
            <div className="sim-warning">
              <b>{normalizedSimCode}</b> is already recorded in this delivery.
              Void it first or use a new Crate ID.
            </div>
          )}

          {isSimWeightInvalid && (
            <div className="sim-warning">
              Optional gross weight must be between 0.50 kg and 500.00 kg.
            </div>
          )}

          <label className="weight-entry">
            <span className="sr-only">
              Optional simulated gross weight in kilograms
            </span>
            <input
              type="number"
              min="0.5"
              max="500"
              step="0.05"
              placeholder="Optional gross weight (e.g. 18.50)"
              value={simWeightInput}
              onChange={(e) => onChangeSimWeightInput(e.target.value)}
              disabled={!activeDelivery || isSimBusy}
            />
            <span>kg</span>
          </label>

          <button
            type="button"
            disabled={!canRunSim}
            className="primary-button place-button"
            onClick={() => onPlaceSimulatedCrate(false)}
          >
            <Package size={17} />
            {isSimBusy ? 'Simulating crate\u2026' : 'Place crate on scale'}
          </button>

          <button
            type="button"
            disabled={!canRunSim}
            className="bad-button"
            onClick={() => onPlaceSimulatedCrate(true)}
          >
            <Package size={16} />
            Place bad crate (out-of-range test)
          </button>

          <p className="sim-hint">
            Runs locally without overwriting live K230 scale telemetry.
          </p>
        </div>
      )}
    </section>
  )
}