import { Link } from 'react-router-dom'
import { rateDiscovery } from '../../../shared/discovery'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { recentDiscoveryEvidence } from '../app/useDiscovery'
import { discoveryPriorityLabels } from '../services/discovery-model'

export function DiscoveryPriorityReminder({ context }: { context: 'comparison' | 'report' }) {
  const { preferences } = useDiscoveryPreferences()
  const labels = discoveryPriorityLabels(preferences)
  return <div className="discovery-priority-reminder">
    <p><strong>Your discovery priorities:</strong> {labels.join(', ')}. <Link to="/discover#preferences">Edit priorities</Link></p>
    <p>{context === 'comparison' ? 'The comparison below uses its separate building-record weights.' : 'The grades in this report reflect building records and available coverage.'}</p>
  </div>
}

export function RecentDiscoveryRating({ reportId, mock }: { reportId: string; mock: boolean }) {
  const { preferences } = useDiscoveryPreferences()
  const evidence = recentDiscoveryEvidence(reportId, mock)
  const rating = evidence && rateDiscovery(evidence, preferences)
  if (!rating || rating.score === null) return null
  return <p className="discovery-priority-reminder">
    <strong>{mock ? 'Sample discovery rating' : 'Personalized discovery rating'} {Math.round(rating.score)}/100</strong>
    <span>{Math.round(rating.confidence * 100)}% confidence · {Math.round(rating.coverage * 100)}% evidence coverage</span>
  </p>
}
