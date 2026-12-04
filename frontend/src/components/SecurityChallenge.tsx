import {useCallback, useEffect, useRef, useState} from 'react'
import {subscribeChallenges} from '../services/securityChallenge'
import Turnstile, {turnstileSiteKey} from './Turnstile'

type Challenge = Parameters<Parameters<typeof subscribeChallenges>[0]>[0]

export default function SecurityChallenge() {
  const dialog = useRef<HTMLDialogElement>(null)
  const current = useRef<Challenge | null>(null)
  const [challenge, setChallenge] = useState<Challenge | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const close = useCallback(() => {setChallenge(null); setToken(null); current.current = null}, [])
  useEffect(() => subscribeChallenges(next => {
    if (!turnstileSiteKey) {
      next.reject(new Error('Security verification is unavailable. Please try again later.'))
      return
    }
    if (current.current) {
      next.reject(new Error('Finish the current security check and try again.'))
      return
    }
    current.current = next
    setChallenge(next)
  }), [])
  useEffect(() => {
    if (!challenge) return
    if (challenge.signal?.aborted) {close(); return}
    dialog.current?.showModal()
    challenge.signal?.addEventListener('abort', close, {once:true})
    return () => challenge.signal?.removeEventListener('abort', close)
  }, [challenge, close])

  if (!challenge) return null
  function cancel() { current.current?.reject(new Error('Security check canceled. You can try again.')); close() }
  return <dialog onCancel={event => {event.preventDefault(); cancel()}} ref={dialog} className="auth-card auth-dialog" aria-labelledby="security-check-title">
    <h2 id="security-check-title">Complete the security check</h2>
    <Turnstile action={challenge.action} onToken={setToken} />
    <div className="auth-options">
      <button className="button primary" type="button" disabled={!token} onClick={() => {
        if (token) {current.current?.resolve(token); close()}
      }}>Continue</button>
      <button className="button secondary" type="button" onClick={cancel}>Cancel</button>
    </div>
  </dialog>
}
