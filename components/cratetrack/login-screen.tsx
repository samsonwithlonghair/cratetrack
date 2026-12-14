'use client'

import { useState } from 'react'
import { Lock, PackageCheck, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError, apiClient } from '@/lib/cratetrack-service'
import type { AuthUser } from '@/lib/types'

type LoginScreenProps = {
  notice?: string | null
  onAuthenticated: (user: AuthUser) => void
}

export function LoginScreen({ notice, onAuthenticated }: LoginScreenProps) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!username.trim() || !password) {
      setError('Enter both username and password.')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      const user = await apiClient.login(username.trim(), password)
      setPassword('')
      onAuthenticated(user)
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
      } else {
        setError('Unable to reach authentication server. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <section
        className="w-full max-w-[400px] rounded-xl border border-border bg-card p-7 shadow-sm"
        aria-labelledby="login-title"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0b1120] text-[#34d399]">
            <PackageCheck size={20} strokeWidth={1.9} />
          </div>
          <div>
            <div className="text-lg font-semibold tracking-tight text-foreground">
              CrateTrack
            </div>
            <div className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Weighing Operations
            </div>
          </div>
        </div>

        <h1
          id="login-title"
          className="text-xl font-semibold tracking-tight text-foreground"
        >
          Sign in to CrateTrack
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          Enter your operator or supervisor credentials to continue.
        </p>

        {notice && !error && (
          <div
            className="mt-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800"
            role="status"
          >
            <TriangleAlert size={15} className="mt-0.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div
            className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-700"
            role="alert"
          >
            <TriangleAlert size={15} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-1.5">
            <label
              htmlFor="login-username"
              className="block text-xs font-medium text-foreground"
            >
              Username
            </label>
            <Input
              id="login-username"
              type="text"
              autoComplete="username"
              autoFocus
              required
              placeholder="Enter username"
              className="bg-card"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-foreground"
            >
              Password
            </label>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="Enter password"
              className="bg-card"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={submitting}
          >
            <Lock size={15} />
            {submitting ? 'Signing in\u2026' : 'Sign in'}
          </Button>
        </form>

        <div className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-[11px] text-muted-foreground">
          <ShieldCheck size={14} className="shrink-0 text-primary" />
          <span>Role-enforced session &middot; CrateTrack Cloud</span>
        </div>
      </section>
    </div>
  )
}