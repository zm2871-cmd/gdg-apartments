import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { DEFAULT_PREFERENCES, type DiscoveryPreferences } from '../../../shared/discovery'
import { discoveryPreferencesSchema, sameDiscoveryPreferences, type DiscoveryProfile } from '../../../shared/discovery-profile'
import { discoveryProfile } from '../services/discovery'
import { useAuth } from './AuthContext'
import { useWorkspace } from './workspace'

const guestKey = 'hearthstone:v1:discovery-priorities'
const dismissedKey = guestKey + ':dismissed'

function storedGuest() {
  try {
    const candidate = discoveryPreferencesSchema.safeParse(JSON.parse(localStorage.getItem(guestKey) ?? 'null'))
    return { preferences: candidate.data ?? null, dismissed: localStorage.getItem(dismissedKey) === 'yes', supported: true }
  } catch {
    return { preferences: null, dismissed: false, supported: false }
  }
}

type AccountPreferences = {
  owner: string
  profile: DiscoveryProfile
  draft: DiscoveryPreferences
  edit: number
  synced: number
  conflict?: DiscoveryProfile
  transfer?: DiscoveryPreferences
}
type PreferencesState = {
  preferences: DiscoveryPreferences
  setPreferences: (next: DiscoveryPreferences) => void
  storageSupported: boolean
  sync: string
  ready: boolean
  notice: ReactNode
  needsAttention: boolean
}
const Context = createContext<PreferencesState | null>(null)

export function DiscoveryPreferencesProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(storedGuest)
  const [guest, setGuest] = useState(initial.preferences)
  const [dismissed, setDismissed] = useState(initial.dismissed)
  const [storageSupported, setStorageSupported] = useState(initial.supported)
  const [profile, setProfile] = useState<AccountPreferences>()
  const [sync, setSync] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [loadingIssue, setLoadingIssue] = useState('')
  const { discovery } = useWorkspace()
  const { user, loading } = useAuth()
  const owner = discovery && user?.id || null
  const current = owner && profile?.owner === owner ? profile : undefined
  const { pathname, search, hash } = useLocation()
  const lastGuest = useRef(guest)
  lastGuest.current = guest
  const latest = useRef(current)
  latest.current = current
  const writeRequest = useRef<AbortController | null>(null)
  useEffect(() => () => writeRequest.current?.abort(), [owner])

  useEffect(() => {
    if (!owner || !discovery || loading) return
    const controller = new AbortController()
    discoveryProfile(discovery, owner, controller.signal).then(({ profile }) => {
      if (controller.signal.aborted) return
      const stored = lastGuest.current
      setProfile({
        owner, profile, draft: profile.preferences ?? DEFAULT_PREFERENCES, edit: 0, synced: 0,
        ...(stored && !sameDiscoveryPreferences(stored, profile.preferences) && { transfer: stored }),
      })
      setLoadingIssue('')
      setSync('')
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadingIssue(error instanceof Error ? error.message : 'Could not load your discovery priorities.')
    })
    return () => controller.abort()
  }, [attempt, discovery, loading, owner])

  const needsSave = !!current && current.edit !== current.synced && !current.conflict && !current.transfer
  const pendingEdit = current?.edit
  const [retryWrite, setRetryWrite] = useState(0)
  useEffect(() => {
    if (!needsSave || !discovery || !owner) return
    async function flush() {
      const snapshot = latest.current
      if (!snapshot || snapshot.owner !== owner || !discovery || snapshot.edit === snapshot.synced ||
          snapshot.conflict || snapshot.transfer) return
      if (writeRequest.current) {
        timer = window.setTimeout(() => void flush(), 120)
        return
      }
      const controller = new AbortController()
      writeRequest.current = controller
      setSync('Saving priorities…')
      try {
        const { profile: remote, conflict } = await discoveryProfile(discovery, snapshot.owner, controller.signal, {
          preferences: snapshot.draft, revision: snapshot.profile.revision,
        })
        if (controller.signal.aborted) return
        setProfile(previous => previous?.owner === snapshot.owner ? {
          ...previous,
          ...(conflict ? { conflict: remote } : { profile: remote, synced: snapshot.edit }),
        } : previous)
        setSync(conflict ? '' : 'Priorities saved to your account.')
      } catch (error) {
        if (!controller.signal.aborted) setSync(error instanceof Error ? error.message : 'Your changes could not sync.')
      } finally {
        if (writeRequest.current === controller) writeRequest.current = null
      }
    }
    let timer = window.setTimeout(() => void flush(), 450)
    return () => window.clearTimeout(timer)
  }, [discovery, needsSave, owner, pendingEdit, retryWrite])

  function setPreferences(preferences: DiscoveryPreferences) {
    const parsed = discoveryPreferencesSchema.safeParse(preferences)
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Check your priorities.')
    if (owner) {
      setProfile(previous => previous?.owner === owner && !previous.transfer && !previous.conflict ? {
        ...previous, draft: parsed.data, edit: previous.edit + 1,
      } : previous)
      return
    }
    setGuest(parsed.data)
    try { localStorage.setItem(guestKey, JSON.stringify(parsed.data)); setStorageSupported(true) }
    catch { setStorageSupported(false) }
  }

  function applyGuest() {
    setProfile(previous => previous?.owner === owner && previous.transfer ? {
      ...previous, draft: previous.transfer, edit: previous.edit + 1, transfer: undefined,
    } : previous)
  }

  function keepAccount() {
    setProfile(previous => previous?.owner === owner ? { ...previous, transfer: undefined } : previous)
  }

  function resolveConflict(useDraft: boolean) {
    setProfile(previous => {
      if (previous?.owner !== owner || !previous.conflict) return previous
      const profile = previous.conflict
      return {
        ...previous, profile, conflict: undefined, draft: useDraft ? previous.draft : profile.preferences ?? DEFAULT_PREFERENCES,
        edit: useDraft ? previous.edit + 1 : previous.edit, synced: useDraft ? previous.synced : previous.edit,
      }
    })
  }

  function dismiss() {
    setDismissed(true)
    try { localStorage.setItem(dismissedKey, 'yes') } catch { /* stays dismissed in memory */ }
  }

  const returnTo = encodeURIComponent(pathname + search + hash)
  const discoveryPage = ['/discover', '/map'].includes(pathname)
  const showGuestNotice = !owner && !user && !loading && guest && !dismissed && discoveryPage
  const retryLoad = !!(owner && !current && loadingIssue && discoveryPage)
  const retrySave = !!(current && needsSave && sync && sync !== 'Saving priorities…' && !sync.startsWith('Priorities saved') && discoveryPage)
  const notice = <>
    {current?.transfer && <aside className="container discovery-preference-notice" aria-label="Transfer discovery priorities">
      <div className="panel"><p>Use the discovery priorities you chose as a guest?</p><div className="action-row">
        <button className="button primary" type="button" onClick={applyGuest}>Use guest priorities</button>
        <button className="button secondary" type="button" onClick={keepAccount}>Keep account priorities</button>
      </div></div>
    </aside>}
    {current?.conflict && <aside className="container discovery-preference-notice" aria-label="Resolve discovery priorities">
      <div className="panel"><p>Discovery priorities changed on another device. Choose which version to keep.</p><div className="action-row">
        <button className="button primary" type="button" onClick={() => resolveConflict(true)}>Keep my edits</button>
        <button className="button secondary" type="button" onClick={() => resolveConflict(false)}>Use account version</button>
      </div></div>
    </aside>}
    {retryLoad && <div className="container discovery-preference-notice">
      <div className="panel"><p role="alert">{loadingIssue}</p>
        <button className="button secondary" type="button" onClick={() => setAttempt(value => value + 1)}>Retry loading priorities</button></div>
    </div>}
    {retrySave &&
      <div className="container discovery-preference-notice"><button className="button secondary" type="button" onClick={() => setRetryWrite(value => value + 1)}>Retry saving priorities</button></div>}
    {showGuestNotice && <aside className="container discovery-preference-notice discovery-guest-notice" aria-label="Keep your priorities">
      <div className="panel"><p>{storageSupported ? 'Your priorities are saved on this device. Create an account to sync them across devices.' : 'Your priorities are available in this tab. Create an account to sync them across devices.'}</p>
        <div className="action-row">
          <Link className="text-link" to={'/signup?next=' + returnTo}>Create account</Link>
          <Link className="text-link" to={'/login?next=' + returnTo}>Log in</Link>
          <button className="text-link" type="button" onClick={dismiss}>Continue as guest</button>
        </div></div>
    </aside>}
  </>
  return <Context.Provider value={{
    preferences: owner ? current?.draft ?? DEFAULT_PREFERENCES : guest ?? DEFAULT_PREFERENCES,
    setPreferences, storageSupported, sync: current ? sync : '', ready: !owner || !!(current && !current.transfer && !current.conflict),
    notice, needsAttention: Boolean(current?.transfer || current?.conflict || retryLoad || retrySave),
  }}>{children}</Context.Provider>
}

export function useDiscoveryPreferences() {
  const value = useContext(Context)
  if (!value) throw new Error('DiscoveryPreferencesProvider is required.')
  return value
}
