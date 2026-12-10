import type { DiscoveryCategory, DiscoveryEvidence, DiscoveryPreferences } from '../../shared/discovery'

export const categories = ['maintenance', 'heat', 'pests', 'bedbugs', 'noise'] as const
export type GradeCategory = typeof categories[number]
export const categoryLabels: Record<GradeCategory, string> = {
  maintenance: 'Repairs',
  heat: 'Heat & hot water',
  pests: 'Rats & pests',
  bedbugs: 'Bedbugs',
  noise: 'Nearby noise',
}

export type Letter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F'
export type IssueStatus = 'open' | 'resolved' | 'unknown'
export type Coordinates = { lng: number; lat: number }
export type Source = { id: string; label: string; url?: string; updatedAt?: string }
export type Coverage = {
  source: Source
  status: 'ok' | 'error' | 'unmatched' | 'truncated' | 'stale'
  count: number
  message?: string
}
export type Building = {
  id: string
  address: string
  borough: string
  zip?: string
  units?: number
  unitScope?: 'building' | 'tax lot'
  built?: number
  position?: Coordinates
  match?: 'building' | 'tax_lot' | 'unverified' | 'ambiguous'
  sample: boolean
}
export type GradeSubcategory = { id: string; label: string; letter: Letter | null; count?: number }
export type Grade = {
  category: GradeCategory
  letter: Letter | null
  description: string
  count?: number
  countLabel?: string
  period?: string
  updatedAt?: string
  coverage: 'available' | 'limited' | 'unavailable'
  sources: Source[]
  limitations?: string
  subcategories: GradeSubcategory[]
}
export type Issue = {
  id: string
  category: GradeCategory
  title: string
  date: string
  status: IssueStatus
  source: Source
  description: string
  scope: 'building' | 'tax_lot' | 'nearby'
  position?: Coordinates
  /** False when the record found no problem, e.g. a passed inspection. Missing means it did. */
  problem?: boolean
}
/** Who runs a building, from its HPD registration. */
/** Where Street View should stand: on the building's own street, facing the building. */
export type StreetViewpoint = { lat: number; lng: number; heading?: number }
export type LandlordContact = { name: string; kind: 'company' | 'person' }
export type Landlord = {
  registered: boolean
  owner?: LandlordContact
  agent?: LandlordContact
  lastRegistered?: string
  registrationEnds?: string
  registrationExpired?: boolean
  /** null: the other-buildings lookup failed. Missing: there is no company to look up. */
  portfolio?: {
    company: string; role: 'agent' | 'owner'; buildings: number; capped: boolean
    thisBuildingOpen: number; othersOpen: number
    others: { address: string; borough: string; openViolations: number }[]
  } | null
  checkedAt: string
  sources: string[]
}
export type NearbyMarker = {
  id: string
  category: GradeCategory
  title: string
  description: string
  date: string
  source: Source
  point: ({ kind: 'illustration'; x: number; y: number } | ({ kind: 'geographic' } & Coordinates))
}
export type HistoricalChange = { id: string; title: string; description: string; period: string }
export type InteriorPhoto = {
  buildingId: string; address: string; unit: string; imageUrl: string; listingUrl: string
  caption: string; attribution: string; license: string; kind: 'interior'; authorized: true; verifiedMatch: true
}
export type BuildingReport = {
  interiorPhotos?: InteriorPhoto[]
  building: Building
  checkedAt: string
  summary: string | null
  grades: Grade[]
  overall: Letter | null
  discoveryEvidence?: DiscoveryEvidence
  overallRating?: {
    score: number
    confidence: number
    categories: { category: DiscoveryCategory; score: number }[]
  } | null
  issues: Issue[]
  coverage: Coverage[]
  confidence: string
  nearby: NearbyMarker[]
  changes: HistoricalChange[] | null
  questions: string[] | null
  proximity?: string
}
export type CategoryWeights = Record<GradeCategory, number>
export type RatingPreferences = {
  mode: 'default' | 'semi' | 'advanced'
  weights: CategoryWeights
  subcategories: Record<string, number>
}
export type ScoringOptions = {
  defaults?: CategoryWeights
  subcategories: Partial<Record<GradeCategory, { id: string; label: string; weight: number }[]>>
  supportsAdvanced: boolean
}
export type BuildingComparison = {
  reports: BuildingReport[]
  weighted: { id: string; value: number | null; grade?: Letter | null }[]
  sharedCategories: GradeCategory[]
  missingCategories: GradeCategory[]
  scoreLabel: string
  method?: 'relative_shortlist' | 'synthetic_percentile'
  details?: {
    status: 'ranked' | 'tied' | 'insufficient_evidence'
    reason: string
    categories: {
      category: GradeCategory
      comparable: boolean
      reason: string | null
      sources: string[]
      measure: 'per_100_units' | 'nearby_200m' | null
      close?: boolean
      values: { id: string; burden: number | null; evidenceIds: string[]; share?: number | null; grade?: Letter | null }[]
    }[]
    priorities?: { usedWeight: number; totalWeight: number; share: number; excluded: GradeCategory[] }
  } | null
}
export type AssistantMessage = {
  id: string
  fallback?: boolean
  checkedAt?: string
  role: 'user' | 'assistant'
  text: string
  createdAt: string
  buildingIds: string[]
}

export function locality(building: Building) {
  return [building.borough, 'NY' + (building.zip ? ' ' + building.zip : '')].join(', ')
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value))
}


export type ShortlistAdvice = {
  mode: 'ai' | 'fallback' | 'example'
  status: 'ranked' | 'tied' | 'insufficient_evidence'
  rankedIds: string[]
  summary: string
  buildings: { id: string; fit: 'great' | 'ok' | 'poor' | null; reasons: string[] }[]
  watchOuts: string[]
  dataGaps: string[]
  checkedAt: string
}
export type ShortlistAdviceInput = {
  /** Client-only identity binding; never part of the shortlist JSON body. */
  accountId?: string
  comparison: BuildingComparison
  preferences?: RatingPreferences
  situation?: string
  ratingPriorities?: DiscoveryPreferences
}
