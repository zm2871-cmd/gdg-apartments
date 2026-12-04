import {useEffect, useRef, useState} from 'react'

type TurnstileAPI = {
  render(element: HTMLElement, options: object): string
  remove(id: string): void
}
function clientWindow() { return window as Window & {turnstile?: TurnstileAPI} }
export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
let pending: Promise<TurnstileAPI> | null = null

function loadTurnstile() {
  const turnstileWindow = clientWindow()
  if (turnstileWindow.turnstile) return Promise.resolve(turnstileWindow.turnstile)
  if (pending) return pending
  pending = new Promise<TurnstileAPI>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => {
      const turnstileWindow = clientWindow()
  if (turnstileWindow.turnstile) resolve(turnstileWindow.turnstile)
      else reject(new Error('The security check did not initialize.'))
    }
    script.onerror = () => reject(new Error('The security check could not load.'))
    document.head.append(script)
  }).catch(error => { pending = null; throw error })
  return pending
}

export default function Turnstile({action, onToken}: {action: string; onToken: (token: string | null) => void}) {
  const element = useRef<HTMLDivElement>(null)
  const callback = useRef(onToken)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => { callback.current = onToken }, [onToken])
  useEffect(() => {
    if (!turnstileSiteKey) return
    let unmounted = false
    let cleanup: (() => void) | undefined
    loadTurnstile().then(api => {
      if (unmounted || !element.current) return
      const widget = api.render(element.current, {
        sitekey: turnstileSiteKey, action, size: element.current.clientWidth < 300 ? 'compact' : 'flexible', appearance: 'interaction-only',
        callback: (token: string) => { setError(''); callback.current(token) },
        'error-callback': () => { setError('Security check failed. Try again.'); callback.current(null) },
        'expired-callback': () => { setError('Security check expired. Try again.'); callback.current(null) },
      })
      cleanup = () => api.remove(widget)
    }).catch(() => { if (!unmounted) setError('Security verification could not load. Try again.') })
    return () => { unmounted = true; cleanup?.(); callback.current(null) }
  }, [action, attempt])
  if (!turnstileSiteKey) return <p className="auth-feedback" role="status">Security verification is temporarily unavailable.</p>
  return <div className="auth-challenge"><div ref={element} aria-label="Security verification" />
    {error && <><p className="auth-feedback is-error" role="status">{error}</p><button className="button secondary small" type="button" onClick={() => {
      setError(''); setAttempt(value => value + 1)
    }}>Retry security check</button></>}
  </div>
}
