import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { categories, type RatingPreferences } from '../domain'
import type { AccountProfile, SavedComparison } from '../services/contracts'
import { createServices } from '../services/runtime'
import { browserStorage, createWorkspaceStorage } from '../services/storage'
import { defaultPreferences, validatePreferences } from '../services/preferences'
import { useAuth } from './AuthContext'
import { useLocation } from 'react-router-dom'
import { currentSave, forgetSave } from './saveIntent'
import SecurityChallenge from '../components/SecurityChallenge'

type Services = ReturnType<typeof createServices>
type SavedState = { owner: string; ids: string[]; comparisons: SavedComparison[]; loading: boolean; error: string }
type Workspace = Services & {
  savedIds: string[]
  savedComparisons: SavedComparison[]
  savedLoading: boolean
  savedError: string
  retrySaved: () => void
  saveBuilding: (id: string, saved: boolean) => Promise<void>
  compareIds: string[]
  setCompareIds: (ids: string[]) => void
  preferences: RatingPreferences
  profile: AccountProfile | null
  profileLoading: boolean
  profileError: string
  retryProfile: () => void
  savePreferences: (value: RatingPreferences) => Promise<void>
}

const WorkspaceContext = createContext<Workspace | null>(null)

export function WorkspaceProvider({ services, children }: { services: Services; children: ReactNode }) {
  const { user, loading, cookieAuth, cookieProfile } = useAuth()
  const userId = user?.id
  const location = useLocation()
  const [saveNotice, setSaveNotice] = useState('')
  const replaying = useRef<string | null>(null)
  const owner = userId ?? 'anonymous'
  const ownerRef = useRef(owner)
  ownerRef.current = owner
  const [storage] = useState(() => createWorkspaceStorage(browserStorage(), services.housing.mode))
  const [compareIds, updateComparison] = useState(storage.getComparison)
  const [localPreferences, updatePreferences] = useState(() => {
    const stored = storage.getPreferences()
    const options = services.housing.scoring
    return stored && (stored.mode !== 'advanced' || options.supportsAdvanced) && !validatePreferences(stored, options)
      ? stored : defaultPreferences(options)
  })
  const [saved, setSaved] = useState<SavedState>({ owner, ids: [], comparisons: [], loading: true, error: '' })
  const [savedAttempt, setSavedAttempt] = useState(0)
  const pendingSaves = useRef(new Set<string>())
  const requiresAccount = services.housing.mode === 'api'
  const [profileState, setProfileState] = useState<{
    owner: string; profile: AccountProfile | null; error: string
  }>()
  const [profileAttempt, setProfileAttempt] = useState(0)
  const account = services.account
  const profileLoading = !!(account && userId && profileState?.owner !== owner && !cookieAuth)
  const profile = profileState?.owner === owner ? profileState.profile : cookieProfile
  const profileError = profileState?.owner === owner ? profileState.error : ''
  const defaults = useMemo(() => defaultPreferences(services.housing.scoring), [services.housing.scoring])
  const preferences = useMemo(() => {
    if (!account || !userId) return localPreferences
    const weights = profile?.preferences
    if (!weights) return defaults
    const isDefault = categories.every(category => weights[category] === defaults.weights[category])
    return { ...defaults, mode: isDefault ? 'default' as const : 'semi' as const, weights }
  }, [account, userId, localPreferences, defaults, profile?.preferences])

  useEffect(() => {
    if (!account || !userId || loading || cookieAuth) return
    const controller = new AbortController()
    account.getProfile(controller.signal, userId).then(profile => {
      if (!controller.signal.aborted) setProfileState({ owner, profile, error: '' })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setProfileState({
        owner, profile: null, error: error instanceof Error ? error.message : 'Could not load your priorities.',
      })
    })
    return () => controller.abort()
  }, [account, cookieAuth, loading, owner, profileAttempt, userId])

  function retryProfile() {
    setProfileState(undefined)
    setProfileAttempt(attempt => attempt + 1)
  }

  useEffect(() => {
    if (loading) return
    if (requiresAccount && !userId) {
      setSaved({ owner, ids: [], comparisons: [], loading: false, error: '' })
      return
    }
    const controller = new AbortController()
    setSaved({ owner, ids: [], comparisons: [], loading: true, error: '' })
    const research = services.cloudSaved ? services.cloudSaved.listResearch(controller.signal, userId)
      : services.saved.list(controller.signal, userId).then(ids => ({ ids, comparisons: [] }))
    research.then(result => {
      if (!controller.signal.aborted) setSaved({ owner, ...result, loading: false, error: '' })
    }).catch(error => {
      if (!controller.signal.aborted) setSaved({ owner, ids: [], comparisons: [], loading: false, error: error.message })
    })
    return () => controller.abort()
  }, [services, owner, userId, loading, requiresAccount, savedAttempt])

  async function saveBuilding(id: string, value: boolean) {
    if (loading || (requiresAccount && !userId)) throw new Error('Sign in before saving this building.')
    const pendingKey = owner + ':' + id
    if (pendingSaves.current.has(pendingKey)) return
    pendingSaves.current.add(pendingKey)
    try {
      await services.saved.set(id, value, userId)
      if (ownerRef.current !== owner) return
      setSaved(current => current.owner !== owner ? current : {
        ...current, ids: value ? [...new Set([...current.ids, id])] : current.ids.filter(item => item !== id),
      })
    } finally {
      pendingSaves.current.delete(pendingKey)
    }
  }

  useEffect(() => {
    if (loading || !userId || !services.cloudSaved) return
    const pending = currentSave(location.pathname + location.search + location.hash)
    if (!pending || replaying.current === pending.operation) return
    replaying.current = pending.operation
    const adapter = services.cloudSaved
    const action = pending.target.kind === 'building'
      ? adapter.set(pending.target.id, true, userId)
      : adapter.saveComparison(pending.target.ids, userId, pending.operation)
    action.then(() => {
      forgetSave()
      if (ownerRef.current === owner) {
        setSaveNotice(pending.target.kind === 'building' ? 'Property saved.' : 'Comparison saved.')
        setSavedAttempt(attempt => attempt + 1)
      }
    }).catch(() => {
      if (ownerRef.current === owner) setSaveNotice('This item could not be saved yet. Try saving it again.')
    }).finally(() => {replaying.current = null})
  }, [loading, userId, owner, location.pathname, location.search, location.hash, services.cloudSaved])

  const currentSaved = saved.owner === owner && !loading ? saved : { ids: [], comparisons: [], loading: true, error: '' }
  return <WorkspaceContext.Provider value={{
    ...services, savedIds: currentSaved.ids, savedComparisons: currentSaved.comparisons, savedLoading: currentSaved.loading, savedError: currentSaved.error, saveBuilding,
    retrySaved: () => setSavedAttempt(attempt => attempt + 1),
    compareIds,
    setCompareIds: ids => {
      const selected = [...new Set(ids)]
      if (selected.length > 3) throw new Error('Remove a building before adding another. You can compare up to three.')
      storage.setComparison(selected)
      updateComparison(selected)
    },
    preferences,
    profile, profileLoading, profileError, retryProfile,
    savePreferences: async value => {
      const validation = validatePreferences(value, services.housing.scoring)
      if (validation) throw new Error(validation)
      if (account && user) {
        const weights = value.mode === 'default' ? defaults.weights : value.weights
        await account.savePreferences(weights, user.id)
        if (ownerRef.current === owner) {
          setProfileState({ owner, profile: { email: user.email ?? null, preferences: weights }, error: '' })
        }
      } else {
        storage.setPreferences(value)
        updatePreferences(value)
      }
    },
  }}>{children}<SecurityChallenge />{saveNotice && <div className="container" role="status">{saveNotice}{' '}
    <button className="text-link" type="button" onClick={() => setSaveNotice('')}>Dismiss</button></div>}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('WorkspaceProvider is required.')
  return value
}
