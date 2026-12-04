import type { ScoringOptions, ShortlistAdviceInput } from '../domain'
import { ServiceError } from './contracts'
import { validatePreferences } from './preferences'

export function shortlistRequest(input: ShortlistAdviceInput, scoring: ScoringOptions) {
  const { comparison, preferences } = input
  const ids = comparison.reports.map(report => report.building.id)
  if (ids.length < 2 || ids.length > 3 || new Set(ids).size !== ids.length) {
    throw new ServiceError('Choose two or three distinct buildings.', 400)
  }
  const samples = comparison.reports.every(report => report.building.sample)
  if (!samples && comparison.reports.some(report => report.building.sample)) {
    throw new ServiceError('Sample and live buildings cannot be explained together.', 400)
  }
  if (!samples && ids.some(id => !/^nyc-[a-f0-9]{24}$/.test(id))) throw new ServiceError('Choose live building reports.', 400)
  if (preferences) {
    const error = validatePreferences(preferences, scoring)
    if (error) throw new ServiceError(error, 400)
  }
  const situation = input.situation?.trim() || undefined
  if (situation && situation.length > 300) throw new ServiceError('Keep the situation to 300 characters.', 400)
  const rows = [...comparison.weighted]
  if (rows.length !== ids.length || new Set(rows.map(row => row.id)).size !== ids.length || rows.some(row => !ids.includes(row.id))) {
    throw new ServiceError('The comparison does not match the selected buildings.', 400)
  }
  if (!samples && (comparison.method !== 'relative_shortlist' || !comparison.details)) {
    throw new ServiceError('Load the current shortlist ranking first.', 400)
  }
  // Live points are lower-is-better; sample scores are higher-is-better.
  if (samples) rows.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
  else if (comparison.details?.status === 'ranked') rows.sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity))
  return { ids, rankedIds: rows.map(row => row.id), situation, weights: preferences?.mode === 'semi' ? preferences.weights : undefined }
}
