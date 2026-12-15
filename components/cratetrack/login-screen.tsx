'use client'

import { useState } from 'react'
import { Lock, PackageCheck, ShieldCheck, TriangleAlert } from 'lucide-react'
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
    <div className="login-shell">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <div className="login-brand-mark">
            <PackageCheck size={22} strokeWidth={1.9} />
          </div>
          <div>
            <strong>
              crate<span className="brand-light">track</span>
            </strong>
            <small>CLOUD WEIGHING OPERATIONS</small>
          </div>
        </div>

        <h1 id="login-title">Sign in to workspace</h1>
        <p className="login-subtitle">
          Authenticate with your Dock Operator or Shift Supervisor account.
        </p>

        {notice && !error && (
          <div className="login-error" role="status">
            <TriangleAlert size={15} />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="login-error" role="alert">
            <TriangleAlert size={15} />
            <span>{error}</span>
          </div>
        )}

        <form className="login-form" onSubmit={handleSubmit}>
          <label>
            Username
            <input
              type="text"
              autoComplete="username"
              autoFocus
              required
              placeholder="Enter username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
            />
          </label>

          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              required
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </label>

          <button
            type="submit"
            className="primary-button login-submit"
            disabled={submitting}
          >
            <Lock size={15} />
            {submitting ? 'Signing in\u2026' : 'Sign in'}
          </button>
        </form>

        <div className="login-footer">
          <ShieldCheck size={15} />
          <span>Role-enforced session &middot; CrateTrack Cloud</span>
        </div>
      </section>
    </div>
  )
}