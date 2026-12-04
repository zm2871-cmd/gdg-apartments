import { useCallback, useEffect, useRef, useState } from 'react'
import { discoverySamples, inBounds } from '../services/discovery-model'
import type { ApiClient } from '../services/api'
import {
  streamDiscovery, type DiscoveryArea, type DiscoveryCandidate, type DiscoveryProgress, type DiscoveryQuery,
} from '../services/discovery'

type Results = {
  candidates: Record<string, DiscoveryCandidate>
  areas: Record<string, DiscoveryArea>
  progress?: DiscoveryProgress
  phase: 'idle' | 'running' | 'done' | 'cancelled' | 'error'
  errors: string[]
  queryKey?: string
  synthetic?: boolean
}
const EMPTY_RESULTS: Results = { candidates: {}, areas: {}, phase: 'idle', errors: [] }
const CACHE_LIMIT = 8
const CACHE_MS = 5 * 60_000
const resultKey = 'hearthstone:v1:last-discovery:'
const memoryResults = new Map<string, { results: Results; at: number }>()

function initialResults(key: string, mock: boolean): Results {
  try {
    const raw = sessionStorage.getItem(key)
    const saved = raw && raw.length < 500_000 ? JSON.parse(raw) : memoryResults.get(key)
    const results = saved?.results
    if (!results || (results.synthetic && !mock) || saved.at < Date.now() - CACHE_MS || !results.candidates || !results.areas ||
        !Array.isArray(results.errors) || !Object.values(results.candidates).every((item: unknown) => {
          if (!item || typeof item !== 'object') return false
          const row = item as DiscoveryCandidate
          return typeof row.id === 'string' && typeof row.address === 'string' &&
            typeof row.evidence?.categories === 'object' && Array.isArray(row.evidence.warnings)
        })) return EMPTY_RESULTS
    return { ...results, phase: results.phase === 'running' ? 'cancelled' : results.phase }
  } catch { return EMPTY_RESULTS }
}

export function recentDiscoveryEvidence(reportId: string, mock: boolean) {
  const result = initialResults(resultKey + (mock ? 'mock' : 'api'), mock)
  return Object.values(result.candidates).find(candidate =>
    candidate.reportId === reportId || candidate.id === reportId)?.evidence
}

export function useDiscovery(client: ApiClient | null) {
  const key = resultKey + (client ? 'api' : 'mock')
  const [results, setResults] = useState<Results>(() => initialResults(key, !client))
  const cache = useRef(new Map<string, { results: Results; at: number }>())
  const active = useRef<AbortController | undefined>(undefined)

  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (results.phase === 'idle') return
    function persist() {
      const snapshot = { results, at: Date.now() }
      memoryResults.set(key, snapshot)
      try { sessionStorage.setItem(key, JSON.stringify(snapshot)) } catch { /* optional storage */ }
    }
    if (results.phase !== 'running') { persist(); return }
    const timer = window.setTimeout(persist, 400)
    return () => window.clearTimeout(timer)
  }, [key, results])

  const search = useCallback(async (query: DiscoveryQuery, cursor?: string) => {
    active.current?.abort()
    const controller = new AbortController()
    const queryKey = JSON.stringify([query.scope, query.mode])
    const cacheKey = JSON.stringify([queryKey, query.preferences])
    const cached = cache.current.get(cacheKey)
    if (!cursor && cached && Date.now() - cached.at < CACHE_MS) {
      active.current = undefined
      setResults(cached.results)
      return
    }
    active.current = controller
    const requestId = crypto.randomUUID()
    if (!client) {
      if (controller.signal.aborted) return
      const candidates = discoverySamples.filter(candidate =>
        (!query.scope.borough || query.scope.borough === candidate.borough) &&
        (!query.scope.boroughs || query.scope.boroughs.includes(candidate.borough)) &&
        (!query.scope.neighborhood || query.scope.neighborhood === candidate.neighborhood) &&
        (!query.scope.bounds || inBounds(candidate, query.scope.bounds)) &&
        (!query.scope.address || candidate.address.toLowerCase().includes(query.scope.address.toLowerCase())),
      )
      setResults({
        ...EMPTY_RESULTS, queryKey, phase: 'done', synthetic: true,
        candidates: Object.fromEntries(candidates.map(candidate => [candidate.id, candidate])),
        progress: { visited: candidates.length, requests: 0, eligible: candidates.length, exact: false, reason: 'End of fictional examples' },
      })
      active.current = undefined
      return
    }
    const fresh: Results = { ...EMPTY_RESULTS, queryKey, phase: 'running' }
    // Prior candidates remain in React state during a resumed search.
    setResults(previous => cursor ? { ...previous, phase: 'running', errors: [] } : fresh)
    const collected = { ...fresh, candidates: {}, areas: {} }
    try {
      await streamDiscovery(client, query, requestId, controller.signal, event => {
        if (active.current !== controller || controller.signal.aborted) return
        switch (event.type) {
          case 'candidate': {
            const candidate = { [event.candidate.id]: event.candidate }
            Object.assign(collected.candidates, candidate)
            setResults(previous => ({ ...previous, candidates: { ...previous.candidates, ...candidate } }))
            break
          }
          case 'area': {
            const area = { [event.area.id]: event.area }
            Object.assign(collected.areas, area)
            setResults(previous => event.area.status === 'investigating' && previous.areas[event.area.id]?.status === 'evaluated'
              ? previous : ({ ...previous, areas: { ...previous.areas, ...area } }))
            break
          }
          case 'progress':
          case 'done':
            collected.progress = event
            if (event.type === 'done') collected.phase = 'done'
            setResults(previous => ({ ...previous, progress: event, phase: event.type === 'done' ? 'done' : previous.phase }))
            break
          case 'error':
          case 'source_error':
            if (collected.errors.length < 5 && !collected.errors.includes(event.message)) {
              collected.errors = [...collected.errors, event.message]
              const errors = collected.errors
              setResults(previous => ({ ...previous, errors }))
            }
            break
        }
      }, cursor)
      if (active.current === controller && !cursor && collected.phase === 'done' && !collected.errors.length) {
        if (cache.current.size >= CACHE_LIMIT) cache.current.delete(cache.current.keys().next().value!)
        cache.current.set(cacheKey, { results: collected, at: Date.now() })
      }
    } catch (error) {
      if (active.current === controller && !controller.signal.aborted) {
        const message = error instanceof Error ? error.message : 'Discovery stopped unexpectedly.'
        setResults(previous => ({ ...previous, phase: 'error', errors: [...previous.errors, message] }))
      }
    } finally {
      if (active.current === controller) active.current = undefined
    }
  }, [client])

  const cancel = useCallback(() => {
    if (!active.current) return
    active.current.abort()
    active.current = undefined
    setResults(previous => ({ ...previous, phase: previous.phase === 'running' ? 'cancelled' : previous.phase }))
  }, [])

  return { results, search, cancel }
}
