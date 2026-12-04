import { useRef, useState } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { browserCallbackPath, rememberDestination, safeDestination } from '../app/authNavigation'
import { oauthProviders } from '../services/auth'
import type { OAuthProvider } from '../services/contracts'
import {AuthDivider, AuthField, AuthHeading, AuthStatus, GoogleButton} from '../components/AuthUI'
import CookieAccessForm from '../components/CookieAccessForm'
import { Skeleton } from '../components/ui'

export default function AccessPage({ signup = false }: { signup?: boolean }) {
  const { auth, cookieAuth, user, loading, error: sessionError } = useAuth()
  const [params] = useSearchParams()
  const location = useLocation()
  const next = safeDestination(params.get('next'))
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState<OAuthProvider | 'email' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(params.has('error') ? location.state?.authError || 'The sign-in request failed or was cancelled. Please try again.' : '')
  const busy = useRef(false)

  async function submit(provider?: OAuthProvider) {
    if ((!auth.available && !cookieAuth) || busy.current) return
    busy.current = true
    setPending(provider ?? 'email')
    setError('')
    setNotice('')
    let leaving = false
    try {
      rememberDestination(sessionStorage, next)
      const redirectTo = window.location.origin + browserCallbackPath
      if (provider) {
        await auth.signInWithOAuth(provider, redirectTo)
        leaving = true
      } else {
        setNotice(await auth.signInWithEmail(email.trim(), redirectTo, signup))
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Sign-in could not be completed. Please try again.')
    } finally {
      if (!leaving) { busy.current = false; setPending(null) }
    }
  }

  const update = params.get('mode') === 'update'
  if (loading && !update) return <div className="auth-page"><section className="auth-card" aria-busy="true">
    <Skeleton label="Checking your account" variant="rows" count={1} />
  </section></div>
  if (user && !params.has('error') && !update) return <Navigate to={next} replace />
  if (cookieAuth) return <div className="auth-page">
    <section className="auth-card">
      <CookieAccessForm key={update ? 'update' : String(signup)} initialMode={update ? 'update' : signup ? 'register' : 'login'}
        destination={next} failed={params.has('error')} />
    </section>
  </div>
  return <div className="auth-page"><section className="auth-card">
    <AuthHeading title={signup ? 'Create your account' : 'Welcome back'}
      description={signup ? 'Save properties and sync your preferences across devices.' : 'Log in to return to your saved properties and preferences.'} />
    <div className="auth-options" role="group" aria-label="Sign-in options">
      {oauthProviders.map(provider => provider.id === 'google'
        ? <GoogleButton key={provider.id} pending={pending === provider.id} disabled={!!pending || !auth.available} onClick={() => void submit(provider.id)} />
        : <button key={provider.id} type="button" className="button secondary" disabled={!!pending || !auth.available}
          onClick={() => void submit(provider.id)}>{pending === provider.id ? 'Opening ' + provider.label + '…' : 'Continue with ' + provider.label}</button>)}
    </div>
    <AuthDivider />
    <form className="auth-form" onSubmit={event => {event.preventDefault(); void submit()}}>
      <AuthField label="Email address" placeholder="you@example.com" required type="email" name="email" maxLength={254}
        disabled={!!pending || !auth.available} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} />
      <button type="submit" className="button primary" disabled={!!pending || !auth.available}>
        {pending === 'email' ? 'Sending…' : signup ? 'Send signup link' : 'Send sign-in link'}
      </button>
    </form>
    <AuthStatus error={error || sessionError || auth.configurationError} message={notice} />
    <div className="auth-links">
      <p>{signup ? 'Already have an account?' : 'Don’t have an account?'}{' '}
        <Link className="auth-link" to={(signup ? '/login?' : '/signup?') + new URLSearchParams({next})}>{signup ? 'Log in' : 'Sign up'}</Link>
      </p>
      <Link className="auth-link" to={next}>Continue as guest</Link>
    </div>
  </section></div>
}
