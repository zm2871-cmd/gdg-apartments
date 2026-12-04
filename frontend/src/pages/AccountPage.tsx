import { useEffect, useState, type FormEvent } from 'react'
import { UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { useWorkspace } from '../app/workspace'
import { AccountSignOut, accountName } from '../components/AccountMenu'
import { ErrorPanel, Skeleton } from '../components/ui'
import { categories, categoryLabels, type CategoryWeights } from '../domain'
import { defaultPreferences } from '../services/preferences'

export default function AccountPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { account, housing, profile, profileLoading, profileError, retryProfile, savePreferences } = useWorkspace()
  const accountWeights = profile?.preferences
  const firstVisit = !!account && !profileLoading && !profileError && !accountWeights
  const [weights, setWeights] = useState<CategoryWeights>(() => accountWeights ?? defaultPreferences(housing.scoring).weights)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setWeights(accountWeights ?? defaultPreferences(housing.scoring).weights)
  }, [accountWeights, housing.scoring, user?.id])

  async function savePriorities(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!Object.values(weights).some(Boolean)) {
      setError('Choose at least one priority above zero.')
      return
    }
    setPending(true)
    try {
      await savePreferences({ mode: 'semi', weights, subcategories: {} })
      if (firstVisit) navigate('/saved')
      else setNotice('Your priorities were saved to your account.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save your priorities.')
    } finally {
      setPending(false)
    }
  }

  return <div className="container page narrow-page">
    <div className="page-heading"><p className="eyebrow"><UserRound size={15} /> Account settings</p>
      <h1>{firstVisit ? 'Set your priorities' : 'Your account'}</h1>
      {firstVisit && <p>Tell us which building issues matter most to you. You can change your choices later.</p>}
    </div>
    <section className="panel account-panel">
      <h2>{accountName(user)}</h2>
      <p>{user?.email ?? 'You’re signed in with your linked account.'}</p>
      {profileLoading && <Skeleton variant="rows" label="Loading your priorities" count={1} />}
      {profileError && <ErrorPanel message={profileError} retry={retryProfile} />}
      {account && !profileLoading && !profileError && <div className="account-priorities">
        <h2>{firstVisit ? 'What matters most to you?' : 'Your building priorities'}</h2>
        <p>Set each priority from 0 to 5 to control how much it counts in your shortlist comparison.</p>
        <form className="priority-form" onSubmit={savePriorities}>
          <fieldset className="priority-list"><legend className="sr-only">Building priorities</legend>
            {categories.map(category => <div className="priority-row" key={category}>
              <label htmlFor={'priority-' + category}>{categoryLabels[category]}</label>
              <input id={'priority-' + category} type="range" min={0} max={5} step={1}
                value={weights[category]} disabled={pending} aria-valuetext={weights[category] + ' out of 5'}
                onChange={event => setWeights(current => ({ ...current, [category]: event.target.valueAsNumber }))} />
              <output htmlFor={'priority-' + category}>{weights[category]} / 5</output>
            </div>)}
          </fieldset>
          <button className="button primary" type="submit" disabled={pending} aria-busy={pending}>{pending ? 'Saving…' : firstVisit ? 'Save and continue' : 'Save priorities'}</button>
        </form>
      </div>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="inline-error">{error}</p>}
      <AccountSignOut />
    </section>
  </div>
}
