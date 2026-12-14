'use client'

import { useState } from 'react'
import { Loader2, PackageCheck, TriangleAlert } from 'lucide-react'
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
    <div className="grid min-h-screen grid-rows-[1fr_auto_1fr] justify-items-center bg-background px-4 py-6">
      <div className="flex items-center gap-3 self-end pb-6">
        <div className="flex size-9 items-center justify-center rounded-lg bg-slate-950 text-emerald-400 shadow-xs">
          <PackageCheck className="size-5" strokeWidth={2} />
        </div>
        <span className="text-2xl font-semibold tracking-tight text-foreground">
          CrateTrack
        </span>
      </div>

      <section
        aria-labelledby="login-title"
        className="w-full max-w-[390px] rounded-xl border border-border bg-card p-7 shadow-xs"
      >
        <div className="mb-5">
          <h1
            id="login-title"
            className="text-lg font-semibold tracking-tight text-foreground"
          >
            Sign in to your account
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter your operator or supervisor credentials.
          </p>
        </div>

        {notice && !error && (
          <div
            role="status"
            className="mb-5 flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-700"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <form className="space-y-4" onSubmit={handleSubmit}>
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
              placeholder="Enter your username"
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
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </div>

          <Button
            type="submit"
            className="mt-2 h-10 w-full font-medium"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Signing in&hellip;
              </>
            ) : (
              'Sign in'
            )}
          </Button>
        </form>
      </section>

      <div aria-hidden="true" />
    </div>
  )
}