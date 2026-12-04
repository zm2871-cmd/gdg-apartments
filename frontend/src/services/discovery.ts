import type { ApiClient } from './api'
import type { DiscoveryEvidence, DiscoveryPreferences, areaDiscoveryEvidence } from '../../../shared/discovery'
import { discoveryProfileSchema, type DiscoveryProfile } from '../../../shared/discovery-profile'

export type Bounds = [number, number, number, number]
export type Coordinate = [number, number]
export type Scope = { borough?: string; boroughs?: string[]; neighborhood?: string; bounds?: Bounds; polygon?: Coordinate[]; address?: string }
export type SearchMode = 'quick' | 'comprehensive'
export type DiscoveryQuery = { scope: Scope; mode: SearchMode; preferences: DiscoveryPreferences; minRating: number; minConfidence: number }
export type DiscoveryCandidate = {
  id: string; bbl: string; bin?: string; reportId?: string; address: string; borough: string; neighborhood?: string
  lat: number; lng: number; evidence: DiscoveryEvidence; availability: 'unknown' | 'verified_available'
}
export type DiscoveryArea = {
  id: string; label: string; level: 'borough' | 'neighborhood' | 'coarse' | 'fine'; lat: number; lng: number
  bounds?: Bounds; polygon?: Coordinate[]; stats: Parameters<typeof areaDiscoveryEvidence>[0]; status?: 'investigating' | 'evaluated'
}
export type Neighborhood = { id: string; label: string; borough: string; bounds?: Bounds }
export type DiscoveryProgress = { visited: number; requests: number; eligible: number; exact: boolean; cursor?: string; reason?: string }
export type DiscoveryEvent = { requestId: string } & (
  | { type: 'candidate'; candidate: DiscoveryCandidate }
  | { type: 'area'; area: DiscoveryArea }
  | ({ type: 'progress' | 'done' } & DiscoveryProgress)
  | { type: 'error' | 'source_error'; message: string }
  | { type: 'ranking'; ids?: string[] }
)

async function responseError(response: Response, fallback: string) {
  const body = await response.json().catch(() => null)
  return new Error(body?.error?.message ?? body?.message ?? fallback)
}

export async function streamDiscovery(client: ApiClient, query: DiscoveryQuery, requestId: string, signal: AbortSignal, onEvent: (event: DiscoveryEvent) => void, cursor?: string) {
  const response = await client.fetchResponse('/discovery', {
    method: 'POST', headers: { Accept: 'application/x-ndjson' }, signal,
    body: JSON.stringify({ ...query, requestId, cursor }),
  })
  if (!response.ok) throw await responseError(response, 'Discovery could not start. Try again in a moment.')
  if (!response.body) throw new Error('The discovery response was empty.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  let completed = false
  function dispatch(line: string) {
    if (!line.trim()) return
    const event = JSON.parse(line) as DiscoveryEvent
    if (event.requestId !== requestId || signal.aborted) return
    if (event.type === 'done') completed = true
    onEvent(event)
  }
  try {
    while (true) {
      signal.throwIfAborted()
      const chunk = await reader.read()
      if (chunk.done) break
      pending += decoder.decode(chunk.value, { stream: true })
      let newline = pending.indexOf('\n')
      while (newline !== -1) {
        dispatch(pending.slice(0, newline))
        pending = pending.slice(newline + 1)
        newline = pending.indexOf('\n')
      }
    }
    dispatch(pending + decoder.decode())
    signal.throwIfAborted()
    if (!completed) throw new Error('The discovery connection ended early. Results received so far are still available.')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function getDiscoveryAreas(client: ApiClient, signal: AbortSignal): Promise<Neighborhood[]> {
  const response = await client.fetchResponse('/discovery/areas', { signal })
  if (!response.ok) throw await responseError(response, 'Neighborhood boundaries are temporarily unavailable.')
  return (await response.json()).areas
}

export type MapViewport = { bounds: Bounds; zoom: number }
export type DiscoveryViewport = { areas: DiscoveryArea[]; candidates: DiscoveryCandidate[]; limited: boolean }

export async function getDiscoveryViewport(client: ApiClient, viewport: MapViewport, signal: AbortSignal): Promise<DiscoveryViewport> {
  const query = new URLSearchParams({ bounds: viewport.bounds.join(','), zoom: String(viewport.zoom) })
  const response = await client.fetchResponse('/discovery/viewport?' + query, { signal })
  if (!response.ok) throw await responseError(response, 'Buildings in this area are temporarily unavailable.')
  return await response.json()
}

export async function prepareDiscoveryReport(client: ApiClient, bbl: string, signal: AbortSignal): Promise<string> {
  const response = await client.fetchResponse('/discovery/viewport', {
    method: 'POST', signal, body: JSON.stringify({ bbl }),
  })
  if (!response.ok) throw await responseError(response, 'Could not prepare the building report.')
  const data = await response.json()
  if (typeof data.reportId !== 'string') throw new Error('Could not prepare the building report.')
  return data.reportId
}

export async function discoveryProfile(client: ApiClient, userId: string, signal: AbortSignal, update?: { preferences: DiscoveryPreferences; revision: string | null }): Promise<{ profile: DiscoveryProfile; conflict: boolean }> {
  const response = await client.fetchResponse('/discovery/profile', {
    requiresAuth: true, authenticatedUserId: userId, signal,
    ...(update ? { method: 'PUT', body: JSON.stringify(update) } : {}),
  })
  if (!response.ok && response.status !== 409) throw await responseError(response, 'Could not synchronize your discovery priorities.')
  return { profile: discoveryProfileSchema.parse(await response.json()), conflict: response.status === 409 }
}
