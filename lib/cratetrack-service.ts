import type {
  AuthUser,
  Crate,
  Delivery,
  LiveStateResponse,
  ScaleTelemetry,
  Settings,
  UserRole,
} from './types'

export const CRATE_CODE_REGEX = /^CR-\d{4}$/

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function apiRequest<T>(
  input: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(input, {
    ...init,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
  })

  let payload: unknown = null
  const text = await response.text()
  if (text.length > 0) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof (payload as Record<string, unknown>).error === 'string'
        ? ((payload as Record<string, unknown>).error as string)
        : `Request failed with status ${response.status}`
    throw new ApiError(message, response.status)
  }

  return payload as T
}

export const apiClient = {
  async me(): Promise<AuthUser | null> {
    const data = await apiRequest<{ user: AuthUser | null }>('/api/auth/me')
    return data.user
  },

  async login(username: string, password: string): Promise<AuthUser> {
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    })
    return data.user
  },

  async logout(): Promise<void> {
    await apiRequest<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    })
  },

  async getLive(): Promise<LiveStateResponse> {
    return apiRequest<LiveStateResponse>('/api/live')
  },

  async getDeliveries(): Promise<Delivery[]> {
    const data = await apiRequest<{ deliveries: Delivery[] }>('/api/deliveries')
    return data.deliveries
  },

  async startDelivery(payload: {
    supplier: string
    plate: string
    expected: number
  }): Promise<Delivery> {
    const data = await apiRequest<{ delivery: Delivery }>('/api/deliveries', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return data.delivery
  },

  async closeDelivery(deliveryId: string): Promise<Delivery> {
    const data = await apiRequest<{ delivery: Delivery }>(
      `/api/deliveries/${encodeURIComponent(deliveryId)}/close`,
      {
        method: 'POST',
      }
    )
    return data.delivery
  },

  async recordCrate(
    payload:
      | { deliveryId: string; crateCode: string; source: 'ocr' }
      | {
          deliveryId: string
          crateCode: string
          source: 'simulator'
          gross: number
        }
  ): Promise<Crate> {
    const data = await apiRequest<{ crate: Crate }>('/api/crates', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return data.crate
  },

  async voidCrate(crateId: string, voidReason: string): Promise<Crate> {
    const data = await apiRequest<{ crate: Crate }>(
      `/api/crates/${encodeURIComponent(crateId)}/void`,
      {
        method: 'POST',
        body: JSON.stringify({ voidReason }),
      }
    )
    return data.crate
  },

  async updateSettings(payload: {
    tare: number
    minNet: number
    maxNet: number
  }): Promise<Settings> {
    const data = await apiRequest<{ settings: Settings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
    return data.settings
  },
}

export function formatCrateCodeInput(value: string): string {
  return value.toUpperCase().replace(/\s+/g, '')
}

export function suggestNextCrateCode(crates: Crate[]): string {
  const activeNums = new Set<number>()
  for (let i = 0; i < crates.length; i++) {
    const crate = crates[i]
    if (crate.status === 'void') continue
    const match = /^CR-(\d{4})$/.exec(crate.crateCode)
    if (match) {
      activeNums.add(Number(match[1]))
    }
  }

  for (let n = 1; n <= 9999; n++) {
    if (!activeNums.has(n)) {
      return `CR-${String(n).padStart(4, '0')}`
    }
  }
  return 'CR-0001'
}

export type TelemetryDiagnostics = {
  tone: 'idle' | 'settling' | 'stable' | 'warning' | 'locked'
  label: string
  progressPct: number
  alreadyRecorded: boolean
  preDeliveryStale: boolean
  postVoidLocked: boolean
  canAutoRecord: boolean
}

export function evaluateTelemetryDiagnostics(params: {
  telemetry: ScaleTelemetry
  activeDelivery: Delivery | null
  role: UserRole
  isRecording?: boolean
}): TelemetryDiagnostics {
  const { telemetry, activeDelivery, role, isRecording = false } = params
  const weight = telemetry.weightKg
  const hasWeight =
    weight !== null && weight !== undefined && Number.isFinite(weight)
  const hasMeasurableWeight = hasWeight && weight >= 0.5
  const crateCode = telemetry.crateCode
  const hasValidCode =
    crateCode !== null && CRATE_CODE_REGEX.test(crateCode)

  let alreadyRecorded = false
  let postVoidLocked = false
  let preDeliveryStale = false

  if (activeDelivery) {
    const startedMs = Date.parse(activeDelivery.startedAt)
    const stableSinceMs = Date.parse(telemetry.stableSince)

    if (!Number.isFinite(stableSinceMs) || !Number.isFinite(startedMs)) {
      preDeliveryStale = true
    } else if (stableSinceMs < startedMs) {
      preDeliveryStale = true
    }

    if (hasValidCode && crateCode) {
      let latestVoidMs: number | null = null
      for (let i = 0; i < activeDelivery.crates.length; i++) {
        const crate = activeDelivery.crates[i]
        if (crate.crateCode !== crateCode) continue
        if (crate.status !== 'void') {
          alreadyRecorded = true
        } else if (crate.voidedAt) {
          const voidedMs = Date.parse(crate.voidedAt)
          if (
            Number.isFinite(voidedMs) &&
            (latestVoidMs === null || voidedMs > latestVoidMs)
          ) {
            latestVoidMs = voidedMs
          }
        }
      }

      if (
        !alreadyRecorded &&
        latestVoidMs !== null &&
        (!Number.isFinite(stableSinceMs) || stableSinceMs <= latestVoidMs)
      ) {
        postVoidLocked = true
      }
    }
  }

  if (!hasWeight && !hasValidCode) {
    return {
      tone: 'idle',
      label: 'Waiting for crate',
      progressPct: 0,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (hasWeight && !hasMeasurableWeight) {
    return {
      tone: 'idle',
      label: hasValidCode
        ? `${crateCode} detected \u2014 place crate on scale`
        : 'Waiting for crate',
      progressPct: 0,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (hasMeasurableWeight && !hasValidCode) {
    return {
      tone: 'warning',
      label: 'Weight detected \u2014 waiting for Crate ID',
      progressPct: 0,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (hasValidCode && !hasMeasurableWeight) {
    return {
      tone: 'warning',
      label: 'Crate ID detected \u2014 waiting for weight',
      progressPct: 0,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (!activeDelivery) {
    const pct = Math.min(100, Math.round((telemetry.stableMs / 2000) * 100))
    return {
      tone: 'idle',
      label:
        telemetry.stableMs >= 2000
          ? `${crateCode} stable \u00B7 start a delivery to record`
          : `Settling (${(telemetry.stableMs / 1000).toFixed(1)}s) \u00B7 no active delivery`,
      progressPct: pct,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (alreadyRecorded) {
    return {
      tone: 'locked',
      label: `${crateCode} already recorded`,
      progressPct: 100,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (postVoidLocked) {
    return {
      tone: 'warning',
      label: `${crateCode} voided \u2014 clear scale to 0.00 kg and re-place`,
      progressPct: 0,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (preDeliveryStale) {
    return {
      tone: 'warning',
      label: 'Pre-delivery reading \u2014 clear scale to 0.00 kg and re-place',
      progressPct: 0,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  const progressPct = Math.min(
    100,
    Math.round((telemetry.stableMs / 2000) * 100)
  )

  if (telemetry.stableMs < 2000) {
    return {
      tone: 'settling',
      label: `Settling (2s) \u00B7 ${(telemetry.stableMs / 1000).toFixed(1)}s / 2.0s`,
      progressPct,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  if (role === 'supervisor') {
    return {
      tone: 'stable',
      label: `Stable reading (${(telemetry.stableMs / 1000).toFixed(1)}s) \u00B7 Monitoring only`,
      progressPct: 100,
      alreadyRecorded,
      preDeliveryStale,
      postVoidLocked,
      canAutoRecord: false,
    }
  }

  return {
    tone: 'stable',
    label: isRecording
      ? `Recording ${crateCode}\u2026`
      : `Stable \u00B7 ${crateCode} auto-record ready`,
    progressPct: 100,
    alreadyRecorded,
    preDeliveryStale,
    postVoidLocked,
    canAutoRecord: true,
  }
}

export type SimulatorReading = {
  weightKg: number
  crateCode: string | null
  settled: boolean
}

export class SimulatorScaleAdapter {
  private listeners = new Set<(reading: SimulatorReading) => void>()
  private timeouts = new Set<number>()

  subscribe(listener: (reading: SimulatorReading) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  cancel(): void {
    if (typeof window !== 'undefined') {
      this.timeouts.forEach((id) => window.clearTimeout(id))
    }
    this.timeouts.clear()
  }

  destroy(): void {
    this.cancel()
    this.listeners.clear()
  }

  private emit(reading: SimulatorReading): void {
    const roundedWeight = Number(reading.weightKg.toFixed(2))
    this.listeners.forEach((listener) =>
      listener({
        ...reading,
        weightKg: roundedWeight,
      })
    )
  }

  placeCrate(params: {
    crateCode: string
    weight?: number
    bad?: boolean
    settings: Pick<Settings, 'tare' | 'minNet' | 'maxNet'>
  }): void {
    if (typeof window === 'undefined') return
    this.cancel()

    const { crateCode, weight, bad = false, settings } = params
    let target: number

    if (typeof weight === 'number' && Number.isFinite(weight)) {
      target = Math.min(500, Math.max(0.5, weight))
    } else if (bad) {
      const canGoUnder = settings.tare + settings.minNet - 1.2 >= 0.6
      if (canGoUnder && Math.random() > 0.45) {
        const underTarget =
          settings.tare +
          Math.max(0.5, settings.minNet - 1.2 - Math.random() * 1.4)
        target = Math.max(0.6, underTarget)
      } else {
        target = Math.min(
          495,
          settings.tare + settings.maxNet + 1.4 + Math.random() * 2.1
        )
      }
    } else {
      const midNet = (settings.minNet + settings.maxNet) / 2
      const halfSpread = Math.max(
        0.2,
        (settings.maxNet - settings.minNet) * 0.35
      )
      target = Math.min(
        495,
        Math.max(
          0.6,
          settings.tare + midNet + (Math.random() * 2 - 1) * halfSpread
        )
      )
    }

    target = Number(target.toFixed(2))

    const sequence: SimulatorReading[] = [
      { weightKg: 0, crateCode, settled: false },
      { weightKg: target * 0.34, crateCode, settled: false },
      { weightKg: target * 0.72, crateCode, settled: false },
      { weightKg: target * 0.94, crateCode, settled: false },
      { weightKg: Math.max(0.5, target - 0.11), crateCode, settled: false },
      { weightKg: target + 0.06, crateCode, settled: false },
      { weightKg: Math.max(0.5, target - 0.02), crateCode, settled: false },
      { weightKg: target, crateCode, settled: true },
    ]

    sequence.forEach((step, index) => {
      const timerId = window.setTimeout(() => {
        this.timeouts.delete(timerId)
        this.emit(step)
      }, index * 240)
      this.timeouts.add(timerId)
    })

    const resetTimerId = window.setTimeout(() => {
      this.timeouts.delete(resetTimerId)
      this.emit({ weightKg: 0, crateCode: null, settled: false })
    }, sequence.length * 240 + 1100)
    this.timeouts.add(resetTimerId)
  }
}