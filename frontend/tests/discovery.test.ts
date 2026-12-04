import { describe, expect, test } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { discoveryProfileSchema, discoveryProfileUpdateSchema, discoveryPreferencesSchema, sameDiscoveryPreferences } from '../../shared/discovery-profile'
import { discoverySamples, sampleViewport, viewportAround, visibleCandidates } from '../src/services/discovery-model'
import { DiscoveryPropertyCard } from '../src/components/DiscoveryPropertyCard'
import { streamDiscovery, type DiscoveryEvent } from '../src/services/discovery'
import type { ApiClient } from '../src/services/api'

describe('discovery preference contracts', () => {
  test('accepts mode, transit measures and a budget in an explicit profile revision', () => {
    const preferences = {
      mode: 'advanced', weights: { transportation: 5 },
      subweights: { stationAccess: 4 }, dealbreakers: { maxMonthlyRent: 1800, avoidCriticalHazards: true },
    }
    expect(discoveryProfileUpdateSchema.parse({ preferences, revision: '1c6768e4-5684-46dc-9c75-f1630dfde774' }).preferences).toEqual(preferences)
    expect(discoveryProfileSchema.parse({ preferences: null, revision: null })).toEqual({ preferences: null, revision: null })
  })

  test('rejects obsolete modes, unexpected measures and missing positive weights', () => {
    expect(discoveryPreferencesSchema.safeParse({ mode: 'legacy' }).success).toBe(false)
    expect(discoveryPreferencesSchema.safeParse({ mode: 'advanced', subweights: { unknown: 1 } }).success).toBe(false)
    expect(discoveryPreferencesSchema.safeParse({ mode: 'advanced', subweights: { nearbyNoise: 0 } }).success).toBe(false)
    expect(discoveryPreferencesSchema.safeParse({ mode: 'personal', weights: { transportation: 6 } }).success).toBe(false)
  })

  test('compares normalized active preferences before asking to transfer', () => {
    expect(sameDiscoveryPreferences({ mode: 'default' }, { mode: 'default', dealbreakers: { avoidCriticalHazards: false } })).toBe(true)
    expect(sameDiscoveryPreferences({ mode: 'default' }, { mode: 'default', dealbreakers: { maxMonthlyRent: 2000 } })).toBe(false)
  })
})

describe('local discovery filtering', () => {
  test('applies changed weights and filters to the same candidates', () => {
    const moveWeights = { maintenance: 0, health: 0, safety: 0, noise: 0, transportation: 0, convenience: 0, affordability: 0 }
    const maintenance = visibleCandidates(discoverySamples, { mode: 'personal', weights: { ...moveWeights, maintenance: 5 } }, 0, 0)
    const noise = visibleCandidates(discoverySamples, { mode: 'personal', weights: { ...moveWeights, noise: 5 } }, 0, 0)
    expect(maintenance[0].candidate.id).not.toBe(noise[0].candidate.id)
    expect(visibleCandidates(discoverySamples, { mode: 'default' }, 0, 1)).toEqual([])
  })

  test('retains rental availability as unknown when a budget is selected', () => {
    const uncertain = visibleCandidates(discoverySamples, { mode: 'default', dealbreakers: { maxMonthlyRent: 2000 } }, 0, 0)
    expect(uncertain.every(row => row.eligibility === 'unknown' && row.candidate.availability === 'unknown')).toBe(true)
  })

  test('renders an unverified recommendation without claiming an available rental', () => {
    const [row] = visibleCandidates(discoverySamples, { mode: 'default', dealbreakers: { maxMonthlyRent: 2000 } }, 0, 0)
    const markup = renderToStaticMarkup(createElement(DiscoveryPropertyCard, { row, rank: 1 }))
    expect(markup).toContain('Rental availability and price unverified')
    expect(markup).toContain('cannot be verified with available evidence')
    expect(markup).not.toContain('Verified rental listing')
  })

  test('bounds a map request to the selected sample location', () => {
    const center = discoverySamples[0]
    const view = sampleViewport(viewportAround(center.lng, center.lat))
    expect(view.candidates.map(row => row.id)).toEqual([center.id])
  })
})

test('streams a candidate before search completion', async () => {
  const requestId = '81610954-9543-41b9-9a12-00ed2be56968'
  const events: DiscoveryEvent[] = []
  let received!: () => void
  const first = new Promise<void>(resolve => { received = resolve })
  const client = { fetchResponse: async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      const encode = new TextEncoder()
      controller.enqueue(encode.encode(JSON.stringify({ requestId, type: 'candidate', candidate: discoverySamples[0] }) + '\n'))
      setTimeout(() => {
        controller.enqueue(encode.encode(JSON.stringify({ requestId, type: 'done', visited: 1, requests: 0, eligible: 1, exact: false }) + '\n'))
        controller.close()
      }, 20)
    },
  })) } as unknown as ApiClient
  const complete = streamDiscovery(client, { scope: {}, mode: 'quick', preferences: { mode: 'default' }, minRating: 0, minConfidence: 0 },
    requestId, new AbortController().signal, event => { events.push(event); if (event.type === 'candidate') received() })
  await first
  expect(events.map(event => event.type)).toEqual(['candidate'])
  await complete
  expect(events.map(event => event.type)).toEqual(['candidate', 'done'])
})
