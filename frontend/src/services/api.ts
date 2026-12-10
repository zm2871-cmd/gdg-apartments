import { z } from 'zod'
import {
  categories, type Building, type BuildingReport, type CategoryWeights, type Coverage, type Grade, type GradeCategory,
  type Issue, type Landlord, type RatingPreferences, type ScoringOptions, type Source, type ShortlistAdviceInput, type StreetViewpoint,
} from '../domain'
import { ServiceError, type AccountProfile, type HousingDataProvider, type SavedAdapter, type SavedComparison, type AssistantService } from './contracts'
import { validatePreferences, weightsSchema } from './preferences'
import { cleanRecordText } from '../lib/record-text'
import { MockHousingDataProvider } from './mock'
import { shortlistRequest } from './shortlist'
import { discoveryEvidenceSchema } from '../../../src/lib/discovery/model'
import { DISCOVERY_CATEGORIES, compareBuildingRatings, rateDiscovery } from '../../../shared/discovery'

const category = z.enum(categories)
const id = z.string().min(1).max(150)
const date = z.string().refine(value => Number.isFinite(Date.parse(value)))
const letter = z.enum(['A', 'B', 'C', 'D', 'E', 'F'])
const latitude = z.number().min(-90).max(90)
const longitude = z.number().min(-180).max(180)
const identity = z.object({
  id, address: z.string().min(1), borough: z.string().min(1), lat: latitude, lng: longitude,
  confidence: z.enum(['building', 'tax_lot', 'unverified', 'ambiguous']),
  lotUnits: z.number().nonnegative().optional(), demo: z.boolean().optional(),
})
const evidence = z.object({
  id, source: z.string(), category,
  kind: z.enum(['violation', 'inspection', 'filing', 'complaint']),
  scope: z.enum(['building', 'tax_lot', 'nearby']), date, status: z.string(), description: z.string(),
  url: z.string(), lat: latitude.optional(), lng: longitude.optional(), positive: z.boolean().optional(),
})
const sourceCoverage = z.object({
  source: z.string(), status: z.enum(['ok', 'error', 'unmatched', 'truncated', 'stale']),
  checkedAt: date, count: z.number().int().nonnegative(), message: z.string().optional(),
})
const interiorPhotoSchema = z.object({
  buildingId: id, address: z.string().trim().min(1), unit: z.string().trim().min(1).max(50),
  imageUrl: z.url().refine(value => new URL(value).protocol === 'https:'),
  listingUrl: z.url().refine(value => new URL(value).protocol === 'https:'),
  caption: z.string().trim().min(1), attribution: z.string().trim().min(1), license: z.string().trim().min(1),
  kind: z.literal('interior'), authorized: z.literal(true), verifiedMatch: z.literal(true),
})
const reportSchema = z.object({
  // Malformed/unverified photo metadata must not prevent the public report loading.
  interiorPhotos: z.array(z.unknown()).optional(),
  identity, records: z.array(evidence), coverage: z.array(sourceCoverage), checkedAt: date, demo: z.boolean(),
  discoveryEvidence: z.unknown().optional().transform(value => discoveryEvidenceSchema.safeParse(value).data),
  overallRating: z.object({
    score: z.number().min(0).max(100),
    confidence: z.number().min(0).max(1),
    categories: z.array(z.object({category: z.enum(DISCOVERY_CATEGORIES), score: z.number().min(0).max(100)})),
  }).nullish(),
  scores: z.array(z.object({
    category, grade: letter.nullable(), count: z.number().int().nonnegative(), explanation: z.string(),
  })),
})
const comparisonSchema = z.object({
  reports: z.array(reportSchema), common: z.array(category), missing: z.array(category),
  ranked: z.array(z.object({ id, value: z.number().nullable(), grade: letter.nullable().optional() })),
  method: z.enum(['relative_shortlist', 'synthetic_percentile']).optional(),
  details: z.object({
    status: z.enum(['ranked', 'tied', 'insufficient_evidence']),
    reason: z.string(),
    categories: z.array(z.object({
      category, comparable: z.boolean(), reason: z.string().nullable(), sources: z.array(z.string()),
      measure: z.enum(['per_100_units', 'nearby_200m']).nullable(), close: z.boolean().optional(),
      values: z.array(z.object({
        id, burden: z.number().nullable(), evidenceIds: z.array(id),
        share: z.number().min(0).max(1).nullable().optional(), grade: letter.nullable().optional(),
      })),
    })),
    priorities: z.object({
      usedWeight: z.number(), totalWeight: z.number(), share: z.number().min(0).max(1), excluded: z.array(category),
    }).optional(),
  }).nullable().optional(),
})

type ApiRequestOptions = RequestInit & { optionalAuth?: boolean; requiresAuth?: boolean; authenticatedUserId?: string }

export function apiResponseError(response: Response, payload: unknown, fallback: string) {
  const parsed = z.object({ error: z.object({ message: z.string(), code: z.string().optional(), action: z.string().optional() }) }).safeParse(payload)
  const error = parsed.data?.error
  return new ServiceError(error?.message ?? fallback, response.status, error?.action,
    response.headers.get('Retry-After') ?? undefined, error?.code)
}

export class ApiClient {
  private readonly base: string
  constructor(
    base: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
    private readonly getAccessToken?: (expectedUserId?: string) => Promise<string | null>,
  ) {
    this.base = base.trim().replace(/\/+$/, '')
    if (!/^\/(?!\/)/.test(this.base) && !/^https?:\/\/[^/]+/.test(this.base)) {
      throw new ServiceError('Set VITE_API_BASE_URL to an HTTP URL or a path such as /api.')
    }
  }

  async fetchResponse(path: string, options: ApiRequestOptions = {}) {
    const { optionalAuth, requiresAuth, authenticatedUserId, ...request } = options
    request.signal?.throwIfAborted()
    const headers = new Headers(request.headers)
    if ((requiresAuth || optionalAuth) && authenticatedUserId) headers.set('X-Hearthstone-Account', authenticatedUserId)
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    if (request.body) headers.set('Content-Type', 'application/json')
    if ((requiresAuth || optionalAuth) && this.getAccessToken) {
      const token = await this.getAccessToken(authenticatedUserId)
      if (!token && (requiresAuth || authenticatedUserId)) throw new ServiceError('Sign in to access your account.', 401)
      if (token) headers.set('Authorization', 'Bearer ' + token)
    }
    request.signal?.throwIfAborted()
    try {
      return await this.fetcher(this.base + path, {
        ...request, credentials: headers.has('Authorization') ? 'omit' : 'include', headers,
      })
    } catch (error) {
      if (options.signal?.aborted) throw error
      throw new ServiceError('The service is unreachable. Check your connection and try again.')
    }
  }

  async request<T>(path: string, schema: z.ZodType<T>, options: ApiRequestOptions = {}) {
    const response = await this.fetchResponse(path, options)
    const payload: unknown = await response.json().catch(() => null)
    if (options.signal?.aborted) options.signal.throwIfAborted()
    if (!response.ok) throw apiResponseError(response, payload, 'The service could not complete this request.')
    const parsed = schema.safeParse(payload)
    if (!parsed.success) throw new ServiceError('Unexpected response. Try again.')
    return parsed.data
  }
}

function safeSourceUrl(value?: string) {
  return value && /^https?:\/\//i.test(value) ? value : undefined
}

function mapBuilding(value: z.infer<typeof identity>, sample = value.demo ?? false): Building {
  const [address] = value.address.split(',')
  return {
    id: value.id, address, borough: value.borough, zip: value.address.match(/\b(1\d{4})\s*$/)?.[1],
    units: value.lotUnits, unitScope: 'tax lot', match: value.confidence, sample,
    position: sample ? undefined : { lat: value.lat, lng: value.lng },
  }
}

const matchLabels = {
  building: 'Building-level match', tax_lot: 'Tax-lot match', unverified: 'Address match unverified', ambiguous: 'Multiple buildings on lot',
}
const kindLabels = { violation: 'Housing violation', inspection: 'Inspection', filing: 'Owner filing', complaint: '311 complaint' }
const sourceNames: Record<GradeCategory, RegExp> = {
  maintenance: /violation|311 requests/i, heat: /violation|311 requests/i, pests: /rodent|violation|311 requests/i,
  bedbugs: /bedbug/i, noise: /311 nearby noise/i,
}

function mapReport(value: z.infer<typeof reportSchema>): BuildingReport {
  const sources = new Map<string, Source>()
  const coverage: Coverage[] = value.coverage.map(row => {
    const source = { id: row.source, label: row.source, updatedAt: row.checkedAt,
      url: safeSourceUrl(value.records.find(record => record.source === row.source)?.url) }
    sources.set(row.source, source)
    return { source, status: row.status, count: row.count, message: row.message }
  })
  const issues: Issue[] = value.records.map<Issue>(row => ({
    id: row.id, category: row.category, title: kindLabels[row.kind], date: row.date,
    scope: row.scope, description: cleanRecordText(row.description), problem: row.positive,
    status: /^(close|closed|resolved)$/i.test(row.status) ? 'resolved' : /^open$/i.test(row.status) ? 'open' : 'unknown',
    source: sources.get(row.source) ?? { id: row.source, label: row.source, url: safeSourceUrl(row.url) },
    position: row.lat === undefined || row.lng === undefined || value.demo ? undefined : { lat: row.lat, lng: row.lng },
  })).sort((first, second) => Date.parse(second.date) - Date.parse(first.date))
  const grades: Grade[] = categories.map(category => {
    const score = value.scores.find(score => score.category === category)
    const used = new Set(issues.filter(issue => issue.category === category).map(issue => issue.source.id))
    const relevant = coverage.filter(row => used.has(row.source.id) || sourceNames[category].test(row.source.label))
    const complete = relevant.length > 0 && relevant.every(row => row.status === 'ok')
    const usable = relevant.some(row => ['ok', 'truncated', 'stale'].includes(row.status))
    return {
      category, letter: score?.grade ?? null,
      description: score?.explanation ?? 'No grade available.',
      count: usable || (score?.count ?? 0) > 0 ? score?.count : undefined,
      coverage: complete ? 'available' : usable ? 'limited' : 'unavailable',
      sources: [...new Map([...relevant.map(row => row.source), ...issues.filter(issue => issue.category === category).map(issue => issue.source)]
        .map(source => [source.id, source])).values()],
      updatedAt: value.checkedAt,
      subcategories: [],
      limitations: relevant.filter(row => row.status !== 'ok').map(row =>
        row.source.label + ' · ' + row.status + (row.message ? '. ' + row.message : '')).join(' ') || undefined,
    }
  })
  return {
    interiorPhotos: value.demo ? [] : (value.interiorPhotos ?? []).flatMap(photo => {
      const parsed = interiorPhotoSchema.safeParse(photo)
      if (!parsed.success || parsed.data.buildingId !== value.identity.id ||
        parsed.data.address.toUpperCase().replace(/\s+/g, ' ').trim() !== value.identity.address.toUpperCase().replace(/\s+/g, ' ').trim()) return []
      return [parsed.data]
    }),
    building: mapBuilding(value.identity, value.demo), checkedAt: value.checkedAt,
    summary: null, grades, overall: null, overallRating: value.demo ? null : value.overallRating, discoveryEvidence: value.discoveryEvidence, issues, coverage,
    confidence: matchLabels[value.identity.confidence],
    nearby: issues.flatMap(issue => issue.scope === 'nearby' && issue.position ?
      [{ ...issue, point: { kind: 'geographic' as const, ...issue.position } }] : []),
    changes: null, questions: null,
  }
}

const shortlistBuildingSchema = z.object({
  id, fit: z.enum(['great', 'ok', 'poor']), reasons: z.array(z.string().trim().min(1).max(200)).min(1).max(3),
}).strict()
const shortlistFields = {
  status: z.enum(['ranked', 'tied', 'insufficient_evidence']), rankedIds: z.array(id).min(2).max(3),
  buildings: z.array(shortlistBuildingSchema).min(2).max(3),
  watchOuts: z.array(z.string().trim().min(1)).max(3), dataGaps: z.array(z.string().trim().min(1)).max(3), checkedAt: date,
}
const shortlistAdviceSchema = z.discriminatedUnion('mode', [
  z.object({...shortlistFields, mode: z.literal('ai'), summary: z.string().trim().min(20).max(600)}).strict(),
  z.object({...shortlistFields, mode: z.literal('fallback'), summary: z.string().trim().min(1),
    buildings: z.array(shortlistBuildingSchema.extend({fit: z.null()})).min(2).max(3),
  }).strict(),
])

export class ApiHousingDataProvider implements HousingDataProvider {
  async explainShortlist(input: ShortlistAdviceInput, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (input.comparison.reports.every(report => report.building.sample)) {
      return new MockHousingDataProvider().explainShortlist(input, signal)
    }
    const {ids, rankedIds: legacyIds, weights, situation} = shortlistRequest(input, this.scoring)
    const ratingPriorities = input.ratingPriorities
    const current = ratingPriorities && compareBuildingRatings(input.comparison.reports.map(report => ({
      id: report.building.id, address: report.building.address,
      rating: rateDiscovery(report.discoveryEvidence ?? { categories: {}, warnings: [] }, ratingPriorities),
    })))
    const rankedIds = current ? current.ordered.map(row => row.id) : legacyIds
    const advice = await this.client.request('/ai/shortlist', shortlistAdviceSchema, {
      optionalAuth: true, authenticatedUserId: input.accountId,
      method: 'POST', signal, body: JSON.stringify({ids, weights, situation, ratingPriorities}),
    })
    if (advice.status !== (current ? current.status : input.comparison.details?.status) ||
      advice.rankedIds.length !== rankedIds.length || advice.rankedIds.some((id, index) => id !== rankedIds[index]) ||
      advice.buildings.length !== rankedIds.length || advice.buildings.some((building, index) => building.id !== rankedIds[index])) {
      throw new ServiceError('The shortlist changed. Refresh the comparison and try again.')
    }
    if (advice.mode === 'ai') {
      const points = {great: 2, ok: 1, poor: 0}
      const scores = current ? current.ordered.map(row => ({ id: row.id, value: row.rating.score })) : input.comparison.weighted
      if (advice.buildings.some((building, index) => index > 0 &&
        (advice.status !== 'ranked' || scores.find(row => row.id === building.id)?.value === scores.find(row => row.id === advice.buildings[index - 1].id)?.value
          ? building.fit !== advice.buildings[index - 1].fit
          : points[building.fit] > points[advice.buildings[index - 1].fit]))) {
        throw new ServiceError('The answer conflicts with the shortlist ranking.')
      }
    }
    return advice
  }

  async getLandlord(buildingId: string, signal?: AbortSignal): Promise<Landlord> {
    const contact = z.object({ name: z.string().min(1).max(200), kind: z.enum(['company', 'person']) })
    const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    return this.client.request(`/buildings/${encodeURIComponent(buildingId)}/landlord`, z.object({
      registered: z.boolean(), owner: contact.optional(), agent: contact.optional(),
      lastRegistered: day.optional(), registrationEnds: day.optional(), registrationExpired: z.boolean().optional(),
      portfolio: z.object({
        company: z.string().min(1).max(200), role: z.enum(['agent', 'owner']), buildings: z.number().int().nonnegative(), capped: z.boolean(),
        thisBuildingOpen: z.number().int().nonnegative(), othersOpen: z.number().int().nonnegative(),
        others: z.array(z.object({ address: z.string().max(200), borough: z.string().max(40), openViolations: z.number().int().nonnegative() })).max(10),
      }).nullable().optional(),
      checkedAt: date, sources: z.array(z.string()).max(5),
    }), { signal })
  }

  async getStreetViewpoint(buildingId: string, signal?: AbortSignal): Promise<StreetViewpoint> {
    return this.client.request(`/buildings/${encodeURIComponent(buildingId)}/street-view`, z.object({
      lat: z.number().min(40.4).max(41), lng: z.number().min(-74.3).max(-73.6), heading: z.number().min(0).max(360).optional(),
    }), { signal })
  }

  async getBuildingSummary(buildingId: string, signal?: AbortSignal) {
    return this.client.request('/ai/summary', z.object({summary: z.string().min(1), fallback: z.boolean(), checkedAt: date}), {
      method: 'POST', body: JSON.stringify({buildingId}), signal,
    })
  }

  readonly mode = 'api' as const
  readonly scoring: ScoringOptions = {
    defaults: { maintenance: 3, heat: 3, pests: 3, bedbugs: 3, noise: 3 },
    subcategories: {},
    supportsAdvanced: false,
  }
  private readonly addressCache = new Map<string, { buildings: Building[]; expires: number }>()
  constructor(private readonly client: ApiClient) {}

  async searchBuildings(query: string, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const key = query.trim().toLowerCase()
    const cached = this.addressCache.get(key)
    if (cached && cached.expires > Date.now()) return cached.buildings
    const { candidates } = await this.client.request('/address/autocomplete?' + new URLSearchParams({ q: query }), z.object({
      candidates: z.array(identity),
    }), { signal })
    const buildings = [...new Map(candidates.map(candidate => [candidate.id, candidate])).values()].map(candidate => ({
      ...mapBuilding(candidate), address: candidate.address,
    }))
    const oldest = this.addressCache.keys().next().value
    if (this.addressCache.size >= 12 && oldest !== undefined) this.addressCache.delete(oldest)
    this.addressCache.set(key, { buildings, expires: Date.now() + 30_000 })
    return buildings
  }

  async resolveBuilding(candidate: Building, signal?: AbortSignal) {
    const result = await this.client.request('/address/resolve?' + new URLSearchParams({ q: candidate.address }), identity, { signal })
    return mapBuilding(result)
  }

  async getBuildingReport(buildingId: string, signal?: AbortSignal) {
    return mapReport(await this.client.request('/buildings/' + encodeURIComponent(buildingId), reportSchema, { signal }))
  }

  async compareBuildings(ids: string[], preferences?: RatingPreferences, signal?: AbortSignal) {
    if (ids.length < 2 || ids.length > 3 || new Set(ids).size !== ids.length) {
      throw new ServiceError('Choose two or three distinct buildings.', 400)
    }
    if (preferences?.mode === 'advanced') throw new ServiceError('Only category weights are supported.', 400)
    const validation = preferences && validatePreferences(preferences, this.scoring)
    if (validation) throw new ServiceError(validation, 400)
    const result = await this.client.request('/compare', comparisonSchema, {
      method: 'POST', signal, body: JSON.stringify({
        ids, weights: preferences?.mode === 'semi' ? preferences.weights : undefined,
      }),
    })
    const reports = new Map(result.reports.map(report => [report.identity.id, mapReport(report)]))
    if (ids.some(id => !reports.has(id))) throw new ServiceError('The comparison omitted a selected building.')
    return {
      reports: ids.map(id => reports.get(id)!), weighted: result.ranked,
      sharedCategories: result.common, missingCategories: result.missing,
      scoreLabel: result.method === 'relative_shortlist'
        ? 'Relative rank points (lower = fewer recorded issues)' : 'Weighted burden percentile (lower = less recorded burden)',
      ...(result.method && { method: result.method, details: result.details }),
    }
  }
}

export class ApiAccountAdapter {
  constructor(private readonly client: ApiClient) {}
  async getProfile(signal?: AbortSignal, userId?: string): Promise<AccountProfile | null> {
    try {
      const account = await this.client.request('/account', z.object({
        id: z.string().optional(), email: z.email().nullish(), preferences: z.unknown().optional(),
      }), { signal, requiresAuth: true, authenticatedUserId: userId })
      const weights = weightsSchema.safeParse(account.preferences)
      return { ...(account.id ? {id:account.id} : {}), email: account.email ?? null, preferences: weights.success && Object.values(weights.data).some(Boolean) ? weights.data : null }
    } catch (error) {
      if (!userId && error instanceof ServiceError && error.status === 401) return null
      throw error
    }
  }
  async savePreferences(weights: CategoryWeights, userId?: string) {
    const parsed = weightsSchema.safeParse(weights)
    if (!parsed.success || !Object.values(parsed.data).some(Boolean)) {
      throw new ServiceError('Set at least one priority above zero.', 400)
    }
    await this.client.request('/account', z.object({ saved: z.literal(true) }), {
      method: 'PATCH', body: JSON.stringify(parsed.data), requiresAuth: true, authenticatedUserId: userId,
    })
  }
  async authOperation(input: unknown) {
    return this.client.request('/auth', z.object({
      destination: z.string().optional(), message: z.string().optional(), redirect: z.url().optional(),
    }), {method: 'POST', body: JSON.stringify(input)})
  }
  async signOut() {
    await this.client.request('/auth', z.object({ signedOut: z.literal(true) }), { method: 'DELETE' })
  }
}

export class ApiSavedAdapter implements SavedAdapter {
  constructor(private readonly client: ApiClient) {}
  async list(signal?: AbortSignal, userId?: string) {
    return (await this.listResearch(signal, userId)).ids
  }

  async listResearch(signal?: AbortSignal, userId?: string) {
    const result = await this.client.request('/saved', z.object({
      buildings: z.array(z.object({ building_id: id })),
      comparisons: z.array(z.object({ id, name: z.string(), building_ids: z.array(id) })).default([]),
    }), { signal, requiresAuth: true, authenticatedUserId: userId })
    const comparisons: SavedComparison[] = result.comparisons.map(row => ({
      id: row.id, name: row.name, buildingIds: row.building_ids,
    }))
    return { ids: [...new Set(result.buildings.map(row => row.building_id))], comparisons }
  }

  async saveComparison(ids: string[], userId: string, operation: string = crypto.randomUUID()) {
    await this.client.request('/saved', z.object({ saved: z.literal(true) }), {
      method: 'POST', requiresAuth: true, authenticatedUserId: userId,
      body: JSON.stringify({ kind: 'comparison', ids, operation }),
    })
  }

  async removeComparison(id: string, userId: string) {
    await this.client.request('/saved', z.object({ deleted: z.literal(true) }), {
      method: 'DELETE', requiresAuth: true, authenticatedUserId: userId,
      body: JSON.stringify({ kind: 'comparison', id }),
    })
  }

  async set(id: string, saved: boolean, userId?: string) {
    await this.client.request<{ saved: true } | { deleted: true }>('/saved', saved ? z.object({ saved: z.literal(true) }) : z.object({ deleted: z.literal(true) }), {
      method: saved ? 'POST' : 'DELETE', requiresAuth: true, authenticatedUserId: userId,
      body: JSON.stringify(saved ? { kind: 'building', ids: [id] } : { kind: 'building', id }),
    })
  }
}

const adviceSchema = z.object({
  answer: z.string().trim().min(1), fallback: z.boolean(), buildingId: id, checkedAt: date,
})

export class ApiAssistantAdapter implements AssistantService {
  readonly available = true
  constructor(private readonly client: ApiClient) {}

  async send(input: Parameters<AssistantService['send']>[0], signal?: AbortSignal) {
    signal?.throwIfAborted()
    const question = input.messages.at(-1)
    const buildingId = input.buildingIds[0]
    if (input.buildingIds.length !== 1 || !buildingId || buildingId.trim() !== buildingId || buildingId.length < 3 || buildingId.length > 150 || buildingId.startsWith('demo-')) {
      throw new ServiceError('Choose one live building report.', 400)
    }
    if (question?.role !== 'user' || !question.text.trim() || question.text.trim().length > 2000) {
      throw new ServiceError('Enter a question of 1–2,000 characters.', 400)
    }
    const result = await this.client.request('/ai/advice', adviceSchema, {
      method: 'POST', signal, body: JSON.stringify({ buildingId, question: question.text.trim() }),
    })
    if (result.buildingId !== buildingId) throw new ServiceError('The service returned advice for a different building.')
    return {
      id: crypto.randomUUID(), role: 'assistant' as const, text: result.answer,
      createdAt: new Date().toISOString(), buildingIds: [result.buildingId],
      fallback: result.fallback, checkedAt: result.checkedAt,
    }
  }
}
