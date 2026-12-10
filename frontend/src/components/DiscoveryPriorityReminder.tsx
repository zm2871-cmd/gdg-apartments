import { Link } from 'react-router-dom'
import { useDiscoveryPreferences } from '../app/discoveryPreferences'
import { discoveryPriorityLabels } from '../services/discovery-model'

export function DiscoveryPriorityReminder() {
  const { preferences } = useDiscoveryPreferences()
  const labels = discoveryPriorityLabels(preferences)
  return <p className="discovery-priority-reminder">
    <strong>Rating priorities:</strong> {labels.join(', ')}. <Link to="/discover#preferences">Edit priorities</Link>
  </p>
}
