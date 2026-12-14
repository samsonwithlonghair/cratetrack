'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="flex items-center gap-3.5 rounded-xl border border-border bg-card px-6 py-5 shadow-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0b1120] text-[#34d399]">
            <PackageCheck size={20} />
          </div>
          <div>
            <div className="text-sm font-semibold text-foreground">
              CrateTrack
            </div>
            <div className="text-xs text-muted-foreground">
              Verifying session&hellip;
            </div>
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
  const isSimulatorActive = isOperator && inputMode === 'simulator'

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Desktop Obsidian Navigation Rail */}
      <aside className="hidden md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-60 md:flex-col md:border-r md:border-slate-800 md:bg-[#0b1120] md:text-slate-200">
        <div className="flex h-14 items-center border-b border-slate-800/80 px-4">
          <a
            href="#workspace"
            onClick={(event) => {
              event.preventDefault()
              setSection('operator')
            }}
            className="flex items-center gap-2.5 text-white no-underline"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 text-[#34d399] ring-1 ring-emerald-400/25">
              <PackageCheck size={17} strokeWidth={1.9} />
            </span>
            <span className="leading-none">
              <span className="block text-sm font-semibold tracking-tight text-white">
                CrateTrack
              </span>
              <span className="mt-0.5 block text-[9px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
                Weighing Ops
              </span>
            </span>
          </a>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-5">
          <div className="mb-2 px-2.5 text-[10px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
            Workspace
          </div>
          <nav className="space-y-1" aria-label="Main navigation">
            <button
              type="button"
              onClick={() => setSection('operator')}
              className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                section === 'operator'
                  ? 'border-slate-700/80 bg-slate-800/90 text-white'
                  : 'border-transparent text-slate-400 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              {isSupervisor ? (
                <Eye size={16} className={section === 'operator' ? 'text-[#34d399]' : ''} />
              ) : (
                <LayoutDashboard
                  size={16}
                  className={section === 'operator' ? 'text-[#34d399]' : ''}
                />
              )}
              <span>{primaryTabLabel}</span>
              {section === 'operator' && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#34d399]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSection('reports')}
              className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                section === 'reports'
                  ? 'border-slate-700/80 bg-slate-800/90 text-white'
                  : 'border-transparent text-slate-400 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <BarChart3
                size={16}
                className={section === 'reports' ? 'text-[#34d399]' : ''}
              />
              <span>Reports</span>
              {section === 'reports' && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#34d399]" />
              )}
            </button>

            {isSupervisor && (
              <button
                type="button"
                onClick={() => setSection('settings')}
                className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                  section === 'settings'
                    ? 'border-slate-700/80 bg-slate-800/90 text-white'
                    : 'border-transparent text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                }`}
              >
                <Settings2
                  size={16}
                  className={section === 'settings' ? 'text-[#34d399]' : ''}
                />
                <span>Settings</span>
                {section === 'settings' && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                )}
              </button>
            )}
          </nav>
        </div>

        <div className="border-t border-slate-800/80 p-3">
          <div className="flex items-center gap-2.5 rounded-md px-1.5 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-800 font-mono text-xs font-semibold text-slate-100">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-slate-100">
                {user.displayName}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="truncate font-mono text-[10px] text-slate-400">
                  @{user.username}
                </span>
                <Badge
                  variant={isSupervisor ? 'info' : 'success'}
                  className="px-1.5 py-0 text-[9px] uppercase"
                >
                  {user.role}
                </Badge>
              </div>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void handleLogout()}
            className="mt-2 w-full justify-start border border-slate-800 bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <LogOut size={14} />
            <span>Sign out</span>
          </Button>
        </div>
      </aside>

      {/* Mobile Header + Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0b1120] text-slate-100 md:hidden">
        <div className="flex h-13 items-center justify-between px-4">
          <a
            href="#workspace"
            onClick={(event) => {
              event.preventDefault()
              setSection('operator')
            }}
            className="flex items-center gap-2 text-white no-underline"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-500/15 text-[#34d399] ring-1 ring-emerald-400/25">
              <PackageCheck size={15} />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              CrateTrack
            </span>
          </a>

          <div className="flex items-center gap-2">
            <Badge
              variant={isSupervisor ? 'info' : 'success'}
              className="text-[10px] uppercase"
            >
              {user.role}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Sign out"
              onClick={() => void handleLogout()}
              className="border border-slate-800 bg-slate-900/70 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <LogOut size={14} />
            </Button>
          </div>
        </div>

        <nav
          className="flex items-center gap-1 border-t border-slate-800/80 px-3 py-2"
          aria-label="Mobile navigation"
        >
          <button
            type="button"
            onClick={() => setSection('operator')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              section === 'operator'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {isSupervisor ? <Eye size={14} /> : <LayoutDashboard size={14} />}
            <span>{primaryTabLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('reports')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              section === 'reports'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <BarChart3 size={14} />
            <span>Reports</span>
          </button>

          {isSupervisor && (
            <button
              type="button"
              onClick={() => setSection('settings')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                section === 'settings'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Settings2 size={14} />
              <span>Settings</span>
            </button>
          )}
        </nav>
      </header>

      {/* Main Content Shell */}
      <main className="flex min-h-screen flex-col md:pl-60">
        <header className="sticky top-0 z-20 hidden h-14 items-center justify-between border-b border-border bg-card/95 px-6 backdrop-blur supports-[backdrop-filter]:bg-card/85 md:flex lg:px-8">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Operations</span>
            <span className="text-slate-300">/</span>
            <strong className="font-semibold text-foreground">
              {currentBreadcrumb}
            </strong>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-muted-foreground">
              <Clock3 size={14} />
              <span>
                {now ? `${todayLabel} \u00B7 ${localTimeLabel}` : '\u2014'}
              </span>
            </span>

            <span className="inline-flex items-center gap-2 rounded-md border border-border bg-secondary/70 px-2.5 py-1 text-xs font-medium text-foreground">
              <span
                className={`h-2 w-2 rounded-full ${
                  isSimulatorActive ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              <span>
                {isSimulatorActive ? 'Simulator Fallback' : 'Live K230 OCR'}
              </span>
            </span>

            <Badge
              variant={isSupervisor ? 'info' : 'success'}
              className="text-[10px] tracking-wider uppercase"
            >
              {user.role}
            </Badge>
          </div>
        </header>

        {/* Mobile Status Bar */}
        <div className="flex items-center justify-between border-b border-border bg-card px-4 py-2 text-xs md:hidden">
          <span className="font-medium text-foreground">{currentBreadcrumb}</span>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-medium text-foreground">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isSimulatorActive ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              <span>
                {isSimulatorActive ? 'Simulator' : 'Live K230 OCR'}
              </span>
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {localTimeLabel}
            </span>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {liveError && section === 'operator' && (
            <div
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
              role="alert"
            >
              <TriangleAlert size={15} className="mt-0.5 shrink-0" />
              <span>{liveError}</span>
            </div>
          )}

          {section === 'operator' && (
            <>
              <div className="mb-6">
                <div className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                  {isSupervisor ? 'Supervisor Live Monitor' : 'Dock Operations'}
                </div>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {isSupervisor ? 'Live Dock Monitor' : 'Dock Operations'}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {isSupervisor
                    ? 'Read-only real-time dock feed synced from the weighing station and cloud database.'
                    : 'Start a delivery session and capture crate weights via K230 OCR or simulator fallback.'}
                </p>
              </div>

              {!activeDelivery ? (
                isOperator ? (
                  <section className="mb-5 rounded-xl border border-border bg-card p-5 shadow-xs">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground">
                        <Truck size={18} />
                      </div>
                      <div>
                        <h2 className="text-sm font-semibold text-foreground">
                          Start a delivery
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          Enter supplier, vehicle plate, and expected crate
                          count to open a weighing session.
                        </p>
                      </div>
                    </div>

                    <form
                      onSubmit={handleStartDelivery}
                      className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1.35fr_1fr_0.85fr_auto] lg:items-end"
                    >
                      <div className="space-y-1.5">
                        <label
                          htmlFor="delivery-supplier"
                          className="block text-xs font-medium text-foreground"
                        >
                          Supplier name
                        </label>
                        <Input
                          id="delivery-supplier"
                          required
                          placeholder="e.g. Metro Logistics Corp."
                          className="bg-card"
                          value={supplier}
                          onChange={(e) => setSupplier(e.target.value)}
                          disabled={startingDelivery}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="delivery-plate"
                          className="block text-xs font-medium text-foreground"
                        >
                          Truck plate
                        </label>
                        <Input
                          id="delivery-plate"
                          required
                          placeholder="e.g. KCA 482D"
                          className="bg-card font-mono uppercase"
                          value={plate}
                          onChange={(e) => setPlate(e.target.value)}
                          disabled={startingDelivery}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="delivery-expected"
                          className="block text-xs font-medium text-foreground"
                        >
                          Expected crates
                        </label>
                        <div className="relative">
                          <Input
                            id="delivery-expected"
                            required
                            min={1}
                            max={10000}
                            type="number"
                            className="bg-card pr-14 font-mono tabular-nums"
                            value={expected}
                            onChange={(e) => setExpected(e.target.value)}
                            disabled={startingDelivery}
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                            crates
                          </span>
                        </div>
                      </div>

                      <Button
                        type="submit"
                        disabled={startingDelivery}
                        className="w-full lg:w-auto"
                      >
                        <Plus size={16} />
                        {startingDelivery ? 'Starting\u2026' : 'Start delivery'}
                      </Button>
                    </form>
                  </section>
                ) : (
                  <section className="mb-5 flex items-center gap-4 rounded-xl border border-dashed border-slate-300 bg-card px-5 py-6">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground">
                      <Eye size={18} />
                    </div>
                    <div>
                      <strong className="block text-sm font-semibold text-foreground">
                        No active delivery at the dock
                      </strong>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Monitoring mode is read-only. Waiting for a Dock
                        Operator to start a new delivery.
                      </p>
                    </div>
                  </section>
                )
              ) : (
                <section className="mb-5 flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3.5 sm:items-center">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
                      <Activity size={19} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.12em] text-emerald-700 uppercase">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                          Active delivery
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] font-semibold"
                        >
                          {activeDelivery.id}
                        </Badge>
                      </div>
                      <div className="mt-1 truncate text-base font-semibold tracking-tight text-foreground">
                        {activeDelivery.supplier}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-mono font-medium text-foreground">
                          <Truck size={13} className="text-muted-foreground" />
                          {activeDelivery.plate}
                        </span>
                        <span>&middot;</span>
                        <span>Started by {activeDelivery.startedBy}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 border-t border-border pt-3 sm:border-t-0 sm:pt-0">
                    <div className="sm:border-l sm:border-border sm:pl-6">
                      <div className="font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                        {validActiveCratesCount}
                        <span className="text-sm font-normal text-muted-foreground">
                          {' '}
                          / {activeDelivery.expected}
                        </span>
                      </div>
                      <div className="text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                        Crates weighed
                      </div>
                    </div>

                    {isOperator && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={closingDelivery}
                        onClick={() => void handleCloseDelivery()}
                        className="ml-auto hover:border-red-300 hover:bg-red-50 hover:text-red-700 sm:ml-2"
                      >
                        {closingDelivery ? 'Closing\u2026' : 'Close delivery'}
                        <ArrowRight size={15} />
                      </Button>
                    )}
                  </div>
                </section>
              )}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)]">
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

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs shadow-xs">
                <div className="flex items-center gap-2.5 text-muted-foreground">
                  <ShieldCheck
                    size={16}
                    className="shrink-0 text-emerald-700"
                  />
                  <span>
                    <strong className="font-semibold text-foreground">
                      Weight thresholds:
                    </strong>{' '}
                    Net range{' '}
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {settings.minNet}&ndash;{settings.maxNet} kg
                    </span>{' '}
                    &middot; Tare deduction{' '}
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {settings.tare} kg
                    </span>
                  </span>
                </div>

                {isSupervisor ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSection('settings')}
                    className="text-primary hover:bg-emerald-50 hover:text-primary"
                  >
                    Adjust settings
                    <ArrowRight size={14} />
                  </Button>
                ) : (
                  <span className="text-xs font-medium text-muted-foreground">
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

        <footer className="mt-auto border-t border-border bg-card/60 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>&copy; 2026 CrateTrack Operations</span>
            <span>Cloud synced &middot; Supabase audit log</span>
          </div>
        </footer>
      </main>

      {toast && (
        <div
          className="fixed right-5 bottom-5 z-50 flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg"
          role="status"
        >
          <Check size={15} className="shrink-0 text-emerald-400" />
          <span>{toast}</span>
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