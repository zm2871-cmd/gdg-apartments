import { z } from 'zod'
import {
  categories, type Building, type BuildingReport, type CategoryWeights, type Coverage, type Grade, type GradeCategory,
  type Issue, type RatingPreferences, type ScoringOptions, type Source, type ShortlistAdviceInput,
} from '../domain'
import { ServiceError, type AuthAdapter, type HousingDataProvider, type SavedAdapter, type AssistantService } from './contracts'
import { validatePreferences, weightsSchema } from './preferences'
import { MockHousingDataProvider } from './mock'
import { shortlistRequest } from './shortlist'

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
  url: z.string(), lat: latitude.optional(), lng: longitude.optional(),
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

export class ApiClient {
  private readonly base: string
  constructor(base: string, private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {
    this.base = base.trim().replace(/\/+$/, '')
    if (!/^\/(?!\/)/.test(this.base) && !/^https?:\/\/[^/]+/.test(this.base)) {
      throw new ServiceError('Set VITE_API_BASE_URL to an HTTP URL or a path such as /api.')
    }
  }

  async request<T>(path: string, schema: z.ZodType<T>, options: RequestInit = {}) {
    let response: Response
    try {
      response = await this.fetcher(this.base + path, {
        ...options, credentials: 'include',
        headers: { Accept: 'application/json', ...(options.body && { 'Content-Type': 'application/json' }) },
      })
    } catch (error) {
      if (options.signal?.aborted) throw error
      throw new ServiceError('Service unreachable. Check your connection.')
    }
    const payload: unknown = await response.json().catch(() => null)
    if (options.signal?.aborted) options.signal.throwIfAborted()
    if (!response.ok) {
      const parsed = z.object({ error: z.object({ message: z.string() }) }).safeParse(payload)
      throw new ServiceError(parsed.success ? parsed.data.error.message : 'Request failed. Try again.', response.status)
    }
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
    scope: row.scope, description: row.description,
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
    summary: null, grades, overall: null, issues, coverage, confidence: matchLabels[value.identity.confidence],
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
    const {ids, rankedIds, weights, situation} = shortlistRequest(input, this.scoring)
    const advice = await this.client.request('/ai/shortlist', shortlistAdviceSchema, {
      method: 'POST', signal, body: JSON.stringify({ids, weights, situation}),
    })
    if (advice.status !== input.comparison.details?.status ||
      advice.rankedIds.length !== rankedIds.length || advice.rankedIds.some((id, index) => id !== rankedIds[index]) ||
      advice.buildings.length !== rankedIds.length || advice.buildings.some((building, index) => building.id !== rankedIds[index])) {
      throw new ServiceError('The shortlist changed. Refresh the comparison and try again.')
    }
    if (advice.mode === 'ai') {
      const points = {great: 2, ok: 1, poor: 0}
      const scores = input.comparison.weighted
      if (advice.buildings.some((building, index) => index > 0 &&
        (advice.status !== 'ranked' || scores.find(row => row.id === building.id)?.value === scores.find(row => row.id === advice.buildings[index - 1].id)?.value
          ? building.fit !== advice.buildings[index - 1].fit
          : points[building.fit] > points[advice.buildings[index - 1].fit]))) {
        throw new ServiceError('The answer conflicts with the shortlist ranking.')
      }
    }
    return advice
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
  constructor(private readonly client: ApiClient) {}

  async searchBuildings(query: string, signal?: AbortSignal) {
    const { candidates } = await this.client.request('/address/autocomplete?' + new URLSearchParams({ q: query }), z.object({
      candidates: z.array(identity),
    }), { signal })
    return [...new Map(candidates.map(candidate => [candidate.id, candidate])).values()].map(candidate => ({
      ...mapBuilding(candidate), address: candidate.address,
    }))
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

export class ApiAuthAdapter implements AuthAdapter {
  readonly available = true
  constructor(private readonly client: ApiClient) {}
  async getSession(signal?: AbortSignal) {
    try {
      const account = await this.client.request('/account', z.object({ email: z.email(), preferences: z.unknown().optional() }), { signal })
      const saved = weightsSchema.safeParse(account.preferences)
      return { email: account.email, preferences: saved.success && Object.values(saved.data).some(Boolean) ? saved.data : null }
    } catch (error) {
      if (error instanceof ServiceError && error.status === 401) return null
      throw error
    }
  }
  async savePreferences(weights: CategoryWeights) {
    const parsed = weightsSchema.safeParse(weights)
    if (!parsed.success || !Object.values(parsed.data).some(Boolean)) {
      throw new ServiceError('Set at least one priority above zero.', 400)
    }
    await this.client.request('/account', z.object({ saved: z.literal(true) }), {
      method: 'PATCH', body: JSON.stringify(parsed.data),
    })
  }
  async signIn(email: string) {
    const result = await this.client.request('/auth', z.object({ message: z.string() }), {
      method: 'POST', body: JSON.stringify({ email }),
    })
    return result.message
  }
  async signOut() {
    await this.client.request('/auth', z.object({ signedOut: z.literal(true) }), { method: 'DELETE' })
  }
}

export class ApiSavedAdapter implements SavedAdapter {
  constructor(private readonly client: ApiClient) {}
  async list(signal?: AbortSignal) {
    const result = await this.client.request('/saved', z.object({
      buildings: z.array(z.object({ building_id: id })),
    }), { signal })
    return [...new Set(result.buildings.map(row => row.building_id))]
  }
  async set(id: string, saved: boolean) {
    await this.client.request<{ saved: true } | { deleted: true }>('/saved', saved ? z.object({ saved: z.literal(true) }) : z.object({ deleted: z.literal(true) }), {
      method: saved ? 'POST' : 'DELETE',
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
