'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
  CircleHelp,
  Clock3,
  Eye,
  LayoutDashboard,
  LogOut,
  PackageCheck,
  Plus,
  Settings2,
  ShieldCheck,
  TriangleAlert,
  Truck,
} from 'lucide-react'
import { CrateListCard } from '@/components/cratetrack/crate-list-card'
import { LiveWeighCard } from '@/components/cratetrack/live-weigh-card'
import { LoginScreen } from '@/components/cratetrack/login-screen'
import { ReportsView } from '@/components/cratetrack/reports-view'
import { SettingsView } from '@/components/cratetrack/settings-view'
import { VoidModal } from '@/components/cratetrack/void-modal'
import {
  ApiError,
  apiClient,
  evaluateTelemetryDiagnostics,
  SimulatorScaleAdapter,
  suggestNextCrateCode,
} from '@/lib/cratetrack-service'
import type {
  AuthUser,
  Crate,
  LiveStateResponse,
  Settings,
} from '@/lib/types'

type Section = 'operator' | 'reports' | 'settings'
type InputMode = 'ocr' | 'simulator'

const DEFAULT_SETTINGS: Settings = {
  tare: 2.0,
  minNet: 15.0,
  maxNet: 25.0,
  updatedAt: '',
  updatedBy: 'system',
}

function getInitials(user: AuthUser): string {
  const parts = user.displayName.trim().split(/\s+/)
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
  }
  return user.username.slice(0, 2).toUpperCase()
}

function getGreeting(now: Date | null): string {
  if (!now) return 'Welcome'
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function CrateTrack() {
  const [authChecked, setAuthChecked] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authNotice, setAuthNotice] = useState<string | null>(null)

  const [section, setSection] = useState<Section>('operator')
  const [inputMode, setInputMode] = useState<InputMode>('ocr')
  const [liveState, setLiveState] = useState<LiveStateResponse | null>(null)
  const [liveError, setLiveError] = useState('')

  const [supplier, setSupplier] = useState('')
  const [plate, setPlate] = useState('')
  const [expected, setExpected] = useState('30')
  const [startingDelivery, setStartingDelivery] = useState(false)
  const [closingDelivery, setClosingDelivery] = useState(false)

  const [isRecordingOcr, setIsRecordingOcr] = useState(false)

  const [simCrateCode, setSimCrateCode] = useState('CR-0001')
  const [simWeightInput, setSimWeightInput] = useState('')
  const [simReading, setSimReading] = useState(0)
  const [simSettled, setSimSettled] = useState(false)
  const [isSimBusy, setIsSimBusy] = useState(false)

  const [voidTarget, setVoidTarget] = useState<Crate | null>(null)
  const [voidError, setVoidError] = useState('')
  const [voidSubmitting, setVoidSubmitting] = useState(false)

  const [toast, setToast] = useState('')
  const [now, setNow] = useState<Date | null>(null)

  const pollInFlightRef = useRef(false)
  const autoRecordInFlightRef = useRef(false)
  const attemptedOcrTriggerRef = useRef<string | null>(null)
  const simulatorRef = useRef<SimulatorScaleAdapter | null>(null)
  const activeDeliveryIdRef = useRef<string | null>(null)
  const activeCratesRef = useRef<Crate[]>([])
  const simSubmitTargetRef = useRef<{
    deliveryId: string
    crateCode: string
    submitted: boolean
  } | null>(null)

  const handleUnauthorized = useCallback((message?: string) => {
    simulatorRef.current?.cancel()
    pollInFlightRef.current = false
    autoRecordInFlightRef.current = false
    attemptedOcrTriggerRef.current = null
    setUser(null)
    setLiveState(null)
    setVoidTarget(null)
    setSection('operator')
    setInputMode('ocr')
    setIsSimBusy(false)
    setSimReading(0)
    setSimSettled(false)
    setAuthNotice(message ?? 'Your session has expired. Please sign in again.')
  }, [])

  useEffect(() => {
    let active = true
    apiClient
      .me()
      .then((sessionUser) => {
        if (!active) return
        setUser(sessionUser)
        setAuthChecked(true)
      })
      .catch(() => {
        if (!active) return
        setUser(null)
        setAuthChecked(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const update = () => setNow(new Date())
    update()
    const interval = window.setInterval(update, 30_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const refreshLive = useCallback(async () => {
    if (pollInFlightRef.current) return
    pollInFlightRef.current = true
    try {
      const next = await apiClient.getLive()
      setLiveState(next)
      setLiveError('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized()
        return
      }
      setLiveError(
        err instanceof ApiError
          ? err.message
          : 'Unable to sync live dock state.'
      )
    } finally {
      pollInFlightRef.current = false
    }
  }, [handleUnauthorized])

  useEffect(() => {
    if (!user) return
    void refreshLive()
    const intervalId = window.setInterval(() => {
      void refreshLive()
    }, 500)
    return () => window.clearInterval(intervalId)
  }, [user, refreshLive])

  useEffect(() => {
    activeDeliveryIdRef.current = liveState?.activeDelivery?.id ?? null
    activeCratesRef.current = liveState?.activeDelivery?.crates ?? []
  }, [liveState?.activeDelivery?.id, liveState?.activeDelivery?.crates])

  useEffect(() => {
    const adapter = new SimulatorScaleAdapter()
    simulatorRef.current = adapter

    const unsubscribe = adapter.subscribe((reading) => {
      setSimReading(reading.weightKg)
      setSimSettled(reading.settled)

      const pending = simSubmitTargetRef.current
      if (
        reading.settled &&
        pending &&
        !pending.submitted &&
        reading.crateCode === pending.crateCode &&
        activeDeliveryIdRef.current === pending.deliveryId
      ) {
        pending.submitted = true

        apiClient
          .recordCrate({
            deliveryId: pending.deliveryId,
            crateCode: pending.crateCode,
            source: 'simulator',
            gross: reading.weightKg,
          })
          .then((crate) => {
            setToast(
              `${crate.crateCode} \u00B7 ${crate.gross.toFixed(2)} kg recorded (SIM)`
            )
            const nextCrates = activeCratesRef.current.some(
              (c) => c.id === crate.id
            )
              ? activeCratesRef.current
              : [...activeCratesRef.current, crate]
            setSimCrateCode(suggestNextCrateCode(nextCrates))
            setLiveState((prev) => {
              if (
                !prev ||
                !prev.activeDelivery ||
                prev.activeDelivery.id !== crate.deliveryId
              ) {
                return prev
              }
              const exists = prev.activeDelivery.crates.some(
                (c) => c.id === crate.id
              )
              return exists
                ? prev
                : {
                    ...prev,
                    activeDelivery: {
                      ...prev.activeDelivery,
                      crates: [...prev.activeDelivery.crates, crate],
                    },
                  }
            })
            void refreshLive()
          })
          .catch((err) => {
            if (err instanceof ApiError && err.status === 401) {
              handleUnauthorized()
              return
            }
            if (err instanceof ApiError && err.status === 409) {
              void refreshLive()
              return
            }
            setToast(
              err instanceof ApiError
                ? err.message
                : 'Failed to record simulated crate.'
            )
          })
          .finally(() => {
            setIsSimBusy(false)
          })
      }

      if (
        !reading.settled &&
        reading.weightKg === 0 &&
        reading.crateCode === null
      ) {
        setIsSimBusy(false)
        simSubmitTargetRef.current = null
      }
    })

    return () => {
      unsubscribe()
      adapter.destroy()
      simulatorRef.current = null
    }
  }, [handleUnauthorized, refreshLive])

  useEffect(() => {
    if (
      inputMode !== 'simulator' ||
      user?.role !== 'operator' ||
      !liveState?.activeDelivery
    ) {
      simulatorRef.current?.cancel()
      simSubmitTargetRef.current = null
      setIsSimBusy(false)
      setSimReading(0)
      setSimSettled(false)
    }
  }, [inputMode, user?.role, liveState?.activeDelivery?.id])

  const activeDelivery = liveState?.activeDelivery ?? null
  const settings = liveState?.settings ?? DEFAULT_SETTINGS
  const telemetry = liveState?.telemetry ?? {
    rawText: '',
    crateCode: null,
    weightKg: null,
    stableSince: '',
    updatedAt: '',
    stableMs: 0,
  }

  useEffect(() => {
    const currentKey =
      activeDelivery && telemetry.crateCode
        ? `${activeDelivery.id}|${telemetry.crateCode}|${telemetry.stableSince}`
        : null
    if (attemptedOcrTriggerRef.current !== currentKey) {
      attemptedOcrTriggerRef.current = null
    }
  }, [activeDelivery?.id, telemetry.crateCode, telemetry.stableSince])

  useEffect(() => {
    if (!user || user.role !== 'operator' || inputMode !== 'ocr') {
      return
    }
    if (!activeDelivery || !telemetry.crateCode) {
      return
    }

    const diagnostics = evaluateTelemetryDiagnostics({
      telemetry,
      activeDelivery,
      role: user.role,
      isRecording: autoRecordInFlightRef.current,
    })

    if (!diagnostics.canAutoRecord) {
      return
    }

    const triggerKey = `${activeDelivery.id}|${telemetry.crateCode}|${telemetry.stableSince}`
    if (
      autoRecordInFlightRef.current ||
      attemptedOcrTriggerRef.current === triggerKey
    ) {
      return
    }

    autoRecordInFlightRef.current = true
    attemptedOcrTriggerRef.current = triggerKey
    setIsRecordingOcr(true)

    apiClient
      .recordCrate({
        deliveryId: activeDelivery.id,
        crateCode: telemetry.crateCode,
        source: 'ocr',
      })
      .then((crate) => {
        setToast(
          `${crate.crateCode} \u00B7 ${crate.gross.toFixed(2)} kg auto-recorded`
        )
        setLiveState((prev) => {
          if (
            !prev ||
            !prev.activeDelivery ||
            prev.activeDelivery.id !== crate.deliveryId
          ) {
            return prev
          }
          const exists = prev.activeDelivery.crates.some(
            (c) => c.id === crate.id
          )
          return exists
            ? prev
            : {
                ...prev,
                activeDelivery: {
                  ...prev.activeDelivery,
                  crates: [...prev.activeDelivery.crates, crate],
                },
              }
        })
        void refreshLive()
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized()
          return
        }
        if (err instanceof ApiError && err.status === 409) {
          void refreshLive()
          return
        }
        attemptedOcrTriggerRef.current = null
        setToast(
          err instanceof ApiError
            ? err.message
            : 'Auto-record failed; will retry.'
        )
      })
      .finally(() => {
        autoRecordInFlightRef.current = false
        setIsRecordingOcr(false)
      })
  }, [
    user,
    inputMode,
    activeDelivery,
    telemetry,
    handleUnauthorized,
    refreshLive,
  ])

  const handleAuthenticated = (nextUser: AuthUser) => {
    setAuthNotice(null)
    setUser(nextUser)
    setSection('operator')
    setInputMode('ocr')
  }

  const handleLogout = async () => {
    simulatorRef.current?.cancel()
    try {
      await apiClient.logout()
    } catch {
      // Clear client state even if logout fails
    }
    setUser(null)
    setLiveState(null)
    setSection('operator')
    setInputMode('ocr')
    setVoidTarget(null)
    setAuthNotice(null)
  }

  const handleStartDelivery = async (event: React.FormEvent) => {
    event.preventDefault()
    if (
      !user ||
      user.role !== 'operator' ||
      !supplier.trim() ||
      !plate.trim() ||
      startingDelivery
    ) {
      return
    }

    const expectedCount = Math.max(1, Math.floor(Number(expected) || 1))
    setStartingDelivery(true)

    try {
      const delivery = await apiClient.startDelivery({
        supplier: supplier.trim(),
        plate: plate.trim().toUpperCase(),
        expected: expectedCount,
      })
      setSupplier('')
      setPlate('')
      setExpected('30')
      setSimCrateCode('CR-0001')
      setLiveState((prev) =>
        prev ? { ...prev, activeDelivery: delivery } : prev
      )
      setToast(`Delivery ${delivery.id} started`)
      void refreshLive()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized()
        return
      }
      setToast(
        err instanceof ApiError ? err.message : 'Failed to start delivery.'
      )
    } finally {
      setStartingDelivery(false)
    }
  }

  const handleCloseDelivery = async () => {
    if (!user || user.role !== 'operator' || !activeDelivery || closingDelivery) {
      return
    }

    setClosingDelivery(true)
    try {
      const closed = await apiClient.closeDelivery(activeDelivery.id)
      setLiveState((prev) => (prev ? { ...prev, activeDelivery: null } : prev))
      setVoidTarget(null)
      setToast(`Delivery ${closed.id} closed`)
      void refreshLive()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized()
        return
      }
      setToast(
        err instanceof ApiError ? err.message : 'Failed to close delivery.'
      )
    } finally {
      setClosingDelivery(false)
    }
  }

  const handlePlaceSimulatedCrate = (bad: boolean) => {
    if (
      !user ||
      user.role !== 'operator' ||
      !activeDelivery ||
      !simulatorRef.current ||
      isSimBusy
    ) {
      return
    }

    const code = simCrateCode.trim().toUpperCase()
    const parsedWeight =
      !bad && simWeightInput.trim().length > 0 ? Number(simWeightInput) : undefined

    simSubmitTargetRef.current = {
      deliveryId: activeDelivery.id,
      crateCode: code,
      submitted: false,
    }
    setIsSimBusy(true)
    if (!bad) {
      setSimWeightInput('')
    }

    simulatorRef.current.placeCrate({
      crateCode: code,
      weight: parsedWeight,
      bad,
      settings,
    })
  }

  const handleConfirmVoid = async (crateId: string, reason: string) => {
    if (!user || user.role !== 'operator' || voidSubmitting) return
    setVoidSubmitting(true)
    setVoidError('')

    try {
      const voided = await apiClient.voidCrate(crateId, reason)
      setVoidTarget(null)
      setToast(`${voided.crateCode} voided`)
      setLiveState((prev) => {
        if (!prev || !prev.activeDelivery) return prev
        return {
          ...prev,
          activeDelivery: {
            ...prev.activeDelivery,
            crates: prev.activeDelivery.crates.map((c) =>
              c.id === voided.id ? voided : c
            ),
          },
        }
      })
      void refreshLive()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized()
        return
      }
      setVoidError(
        err instanceof ApiError ? err.message : 'Failed to void crate.'
      )
    } finally {
      setVoidSubmitting(false)
    }
  }

  const handleChangeInputMode = (nextMode: InputMode) => {
    setInputMode(nextMode)
    if (nextMode === 'simulator' && activeDelivery) {
      setSimCrateCode(suggestNextCrateCode(activeDelivery.crates))
    }
  }

  const activeCrates = activeDelivery?.crates ?? []
  const validActiveCratesCount = useMemo(
    () => activeCrates.filter((c) => c.status !== 'void').length,
    [activeCrates]
  )

  const todayLabel = now
    ? new Intl.DateTimeFormat('en', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(now)
    : '\u2014'
  const localTimeLabel = now
    ? new Intl.DateTimeFormat('en', {
        hour: 'numeric',
        minute: '2-digit',
      }).format(now)
    : '\u2014'

  if (!authChecked) {
    return (
      <div className="loading-screen">
        <div className="loading-card">
          <div className="login-brand-mark">
            <PackageCheck size={20} />
          </div>
          <div>
            <strong>CrateTrack</strong>
            <small>Verifying session&hellip;</small>
          </div>
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <LoginScreen
        notice={authNotice}
        onAuthenticated={handleAuthenticated}
      />
    )
  }

  const isSupervisor = user.role === 'supervisor'
  const isOperator = user.role === 'operator'
  const primaryTabLabel = isSupervisor ? 'Live Monitor' : 'Operator'
  const currentBreadcrumb =
    section === 'operator'
      ? primaryTabLabel
      : section === 'reports'
      ? 'Reports'
      : 'Settings'

  const initials = getInitials(user)

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#workspace"
          onClick={(event) => {
            event.preventDefault()
            setSection('operator')
          }}
        >
          <span className="brand-mark">
            <PackageCheck size={20} strokeWidth={1.8} />
          </span>
          <span>
            crate<span className="brand-light">track</span>
            <small>WEIGHING OPERATIONS</small>
          </span>
        </a>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="nav-list" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-item ${section === 'operator' ? 'active' : ''}`}
            onClick={() => setSection('operator')}
          >
            {isSupervisor ? <Eye size={18} /> : <LayoutDashboard size={18} />}
            {primaryTabLabel}
            {section === 'operator' && <span className="nav-dot" />}
          </button>

          <button
            type="button"
            className={`nav-item ${section === 'reports' ? 'active' : ''}`}
            onClick={() => setSection('reports')}
          >
            <BarChart3 size={18} />
            Reports
            {section === 'reports' && <span className="nav-dot" />}
          </button>

          {isSupervisor && (
            <button
              type="button"
              className={`nav-item ${section === 'settings' ? 'active' : ''}`}
              onClick={() => setSection('settings')}
            >
              <Settings2 size={18} />
              Settings
              {section === 'settings' && <span className="nav-dot" />}
            </button>
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">
              <CircleHelp size={17} />
            </div>
            <strong>Weighing checklist</strong>
            <p>
              Keep Crate ID (CR-0000) and scale LCD unobstructed for 2.0s settle
              auto-record.
            </p>
            <button
              type="button"
              onClick={() =>
                setToast(
                  isOperator
                    ? 'Voided crates require clearing scale to 0.00 kg before re-weighing.'
                    : 'Supervisors monitor live dock activity, audit Reports, and manage Settings.'
                )
              }
            >
              Quick tip <ArrowRight size={14} />
            </button>
          </div>

          <div className="user-mini">
            <div className="avatar">{initials}</div>
            <div>
              <strong>{user.displayName}</strong>
              <small>
                @{user.username} &middot; {user.role}
              </small>
            </div>
          </div>

          <button
            type="button"
            className="logout-sidebar-btn"
            onClick={() => void handleLogout()}
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            <span>Operations</span>
            <span className="slash">/</span>
            <strong>{currentBreadcrumb}</strong>
          </div>

          <div className="top-right">
            <span className="today">
              <Clock3 size={15} />
              {todayLabel}
            </span>

            <span className="scale-chip">
              <span className="status-dot" />
              SCALE INPUT{' '}
              <b>
                {isOperator && inputMode === 'simulator'
                  ? 'Simulator fallback'
                  : 'K230 OCR Cloud'}
              </b>
            </span>

            <span className={`role-pill ${user.role}`}>{user.role}</span>

            <button
              type="button"
              className="topbar-logout"
              onClick={() => void handleLogout()}
              title="Sign out"
            >
              <LogOut size={13} />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <div className="content-area">
          {liveError && section === 'operator' && (
            <div className="error-banner" role="alert">
              <TriangleAlert size={15} />
              <span>{liveError}</span>
            </div>
          )}

          {section === 'operator' && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    {isSupervisor ? 'SUPERVISOR LIVE MONITOR' : 'DELIVERY WORKSPACE'}
                  </div>
                  <h1>
                    {isSupervisor
                      ? 'Live dock monitor'
                      : `${getGreeting(now)}, ${user.displayName}`}
                  </h1>
                  <p>
                    {isSupervisor
                      ? 'Read-only real-time dock feed synced from the weighing station and cloud database.'
                      : 'Start a delivery and let K230 OCR capture Crate ID + scale weights automatically.'}
                  </p>
                </div>

                <div className="heading-date">
                  <span className="date-icon">
                    <Clock3 size={16} />
                  </span>
                  <div>
                    <small>LOCAL TIME</small>
                    <strong>{localTimeLabel}</strong>
                  </div>
                </div>
              </div>

              {!activeDelivery ? (
                isOperator ? (
                  <section className="start-card">
                    <div className="start-intro">
                      <div className="start-icon">
                        <Truck size={22} />
                      </div>
                      <div>
                        <h2>Start a delivery</h2>
                        <p>
                          Enter supplier and truck details to begin automated
                          weighing.
                        </p>
                      </div>
                      <div className="step-pill">
                        <span>01</span> NEW DELIVERY
                      </div>
                    </div>

                    <form onSubmit={handleStartDelivery} className="delivery-form">
                      <label>
                        Supplier name
                        <input
                          required
                          placeholder="e.g. Metro Logistics Corp."
                          value={supplier}
                          onChange={(e) => setSupplier(e.target.value)}
                          disabled={startingDelivery}
                        />
                      </label>
                      <label>
                        Truck plate
                        <input
                          required
                          placeholder="e.g. KCA 482D"
                          value={plate}
                          onChange={(e) => setPlate(e.target.value)}
                          disabled={startingDelivery}
                        />
                      </label>
                      <label>
                        Expected crates
                        <div className="input-suffix">
                          <input
                            required
                            min="1"
                            max="10000"
                            type="number"
                            value={expected}
                            onChange={(e) => setExpected(e.target.value)}
                            disabled={startingDelivery}
                          />
                          <span>crates</span>
                        </div>
                      </label>
                      <button
                        className="primary-button start-button"
                        type="submit"
                        disabled={startingDelivery}
                      >
                        <Plus size={17} />
                        {startingDelivery ? 'Starting\u2026' : 'Start delivery'}
                      </button>
                    </form>
                  </section>
                ) : (
                  <section className="empty-monitor-card">
                    <div className="start-icon">
                      <Eye size={20} />
                    </div>
                    <div>
                      <strong>No active delivery at the dock</strong>
                      <p>
                        Monitoring mode is read-only. Waiting for a Dock
                        Operator to start a new delivery.
                      </p>
                    </div>
                  </section>
                )
              ) : (
                <section className="active-banner">
                  <div className="live-icon">
                    <Activity size={20} />
                  </div>
                  <div className="active-details">
                    <span>
                      ACTIVE DELIVERY <i className="live-pip" />
                    </span>
                    <strong>{activeDelivery.supplier}</strong>
                    <small>
                      <Truck size={13} />
                      {activeDelivery.plate}
                      <span className="detail-sep">&middot;</span>
                      {activeDelivery.id}
                      <span className="detail-sep">&middot;</span>
                      Started by {activeDelivery.startedBy}
                    </small>
                  </div>
                  <div className="active-progress">
                    <strong>
                      {validActiveCratesCount}
                      <small> / {activeDelivery.expected}</small>
                    </strong>
                    <span>CRATES WEIGHED</span>
                  </div>
                  {isOperator && (
                    <button
                      type="button"
                      className="close-delivery"
                      disabled={closingDelivery}
                      onClick={() => void handleCloseDelivery()}
                    >
                      {closingDelivery ? 'Closing\u2026' : 'Close delivery'}
                      <ArrowRight size={15} />
                    </button>
                  )}
                </section>
              )}

              <div className="operator-grid">
                <LiveWeighCard
                  role={user.role}
                  inputMode={inputMode}
                  onChangeInputMode={handleChangeInputMode}
                  telemetry={telemetry}
                  serverNow={liveState?.serverNow ?? ''}
                  activeDelivery={activeDelivery}
                  settings={settings}
                  isRecordingOcr={isRecordingOcr}
                  simReading={simReading}
                  simSettled={simSettled}
                  simCrateCode={simCrateCode}
                  onChangeSimCrateCode={setSimCrateCode}
                  onSelectNextSimCode={() =>
                    setSimCrateCode(suggestNextCrateCode(activeCrates))
                  }
                  simWeightInput={simWeightInput}
                  onChangeSimWeightInput={setSimWeightInput}
                  isSimBusy={isSimBusy}
                  onPlaceSimulatedCrate={handlePlaceSimulatedCrate}
                />

                <CrateListCard
                  crates={activeCrates}
                  readOnly={isSupervisor}
                  hasActiveDelivery={activeDelivery !== null}
                  onRequestVoid={(crate) => {
                    setVoidError('')
                    setVoidTarget(crate)
                  }}
                />
              </div>

              <div className="threshold-note">
                <span className="threshold-icon">
                  <ShieldCheck size={17} />
                </span>
                <div>
                  <strong>Weight thresholds</strong>
                  <p>
                    Net weight range{' '}
                    <b>
                      {settings.minNet}&ndash;{settings.maxNet} kg
                    </b>{' '}
                    &middot; tare deduction <b>{settings.tare} kg</b>
                  </p>
                </div>
                {isSupervisor ? (
                  <button
                    type="button"
                    onClick={() => setSection('settings')}
                  >
                    Adjust settings <ArrowRight size={14} />
                  </button>
                ) : (
                  <span className="threshold-role-note">
                    Managed by Shift Supervisor
                  </span>
                )}
              </div>
            </>
          )}

          {section === 'reports' && (
            <ReportsView
              settings={settings}
              onUnauthorized={() => handleUnauthorized()}
            />
          )}

          {section === 'settings' && isSupervisor && (
            <SettingsView
              settings={settings}
              onSaved={(updated) => {
                setLiveState((prev) =>
                  prev ? { ...prev, settings: updated } : prev
                )
                setToast('Cloud weighing settings saved')
              }}
              onUnauthorized={() => handleUnauthorized()}
            />
          )}
        </div>

        <footer className="app-footer">
          <span>&copy; 2026 CrateTrack Operations</span>
          <span>Cloud synced &middot; Supabase audit log</span>
        </footer>
      </main>

      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}
        </div>
      )}

      {isOperator && (
        <VoidModal
          crate={voidTarget}
          submitting={voidSubmitting}
          error={voidError}
          onCancel={() => {
            if (!voidSubmitting) {
              setVoidTarget(null)
              setVoidError('')
            }
          }}
          onConfirm={(crateId, reason) => void handleConfirmVoid(crateId, reason)}
        />
      )}
    </div>
  )
}