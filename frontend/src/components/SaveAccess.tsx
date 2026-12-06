import {AuthDivider, AuthStatus, GoogleButton} from './AuthUI'
import {useEffect, useRef, useState} from 'react'
import {Link, useLocation} from 'react-router-dom'
import {useAuth} from '../app/AuthContext'
import {browserCallbackPath, rememberDestination, safeDestination} from '../app/authNavigation'
import {forgetSave, rememberSave, type SaveTarget} from '../app/saveIntent'
import {accountRequestErrorMessage} from '../services/auth'

export default function SaveAccess({target, close}: {target: SaveTarget; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const {auth, cookieAuth} = useAuth()
  const location = useLocation()
  const destination = safeDestination(location.pathname + location.search + location.hash)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { dialog.current?.showModal() }, [])
  function persist() {
    if (!rememberSave(target, destination)) setNotice('Browser storage is unavailable. You may need to select Save again after sign-in.')
  }
  async function google() {
    setBusy(true)
    try {
      if (cookieAuth) {
        const result = await cookieAuth.authOperation({action: 'oauth', destination})
        if (result.redirect) { persist(); window.location.assign(result.redirect) }
      } else {
        persist()
        rememberDestination(sessionStorage, destination)
        await auth.signInWithOAuth('google', window.location.origin + browserCallbackPath)
      }
    } catch (error) {
      setNotice(accountRequestErrorMessage(error))
    } finally { setBusy(false) }
  }
  function dismiss() { forgetSave(); close() }

  return <dialog className="auth-card auth-dialog" ref={dialog} aria-labelledby="save-access-title"
    onCancel={event => {event.preventDefault(); dismiss()}}>
    <h2 id="save-access-title">Save to your account</h2>
    <p>Use a verified account to keep this {target.kind === 'building' ? 'property' : 'comparison'}.</p>
    <div className="auth-options">
      {(cookieAuth || auth.available) && <>
        <GoogleButton pending={busy} disabled={busy} onClick={() => void google()} />
        <AuthDivider />
      </>}
      <Link className="button primary" to={'/signup?' + new URLSearchParams({next: destination})} onClick={persist}>Create account</Link>
      <Link className="button secondary" to={'/login?' + new URLSearchParams({next: destination})} onClick={persist}>Log in</Link>
    </div>
    <AuthStatus error={notice} />
    <div className="auth-links"><button type="button" className="auth-link" onClick={dismiss}>Continue as guest</button></div>
  </dialog>
}
