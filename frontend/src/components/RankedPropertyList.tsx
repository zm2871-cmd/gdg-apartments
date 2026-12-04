import { useLayoutEffect, useRef } from 'react'
import type { RatedCandidate } from '../services/discovery-model'
import { DiscoveryPropertyResult } from './DiscoveryPropertyCard'

export function RankedPropertyList({ rows, synthetic }: { rows: RatedCandidate[]; synthetic?: boolean }) {
  const list = useRef<HTMLOListElement>(null)
  const previous = useRef(new Map<string, number>())
  const animations = useRef<Animation[]>([])

  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    const next = new Map<string, number>()
    const origin = root.getBoundingClientRect().top
    const canAnimate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const animation of animations.current) animation.cancel()
    animations.current = []
    for (const item of root.querySelectorAll<HTMLElement>('[data-ranked-property]')) {
      const id = item.dataset.rankedProperty!
      const position = item.getBoundingClientRect().top - origin
      next.set(id, position)
      const from = previous.current.get(id)
      if (canAnimate && from !== undefined && from !== position) {
        const offset = Math.max(-32, Math.min(32, from - position))
        animations.current.push(item.animate([
          { transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' },
        ], { duration: 200, easing: 'cubic-bezier(.4, 0, .2, 1)' }))
      }
    }
    previous.current = next
    return () => { for (const animation of animations.current) animation.cancel() }
  }, [rows])

  return <ol className="discovery-result-list" ref={list}>{rows.map((row, index) => <li key={row.candidate.id} data-ranked-property={row.candidate.id}>
    <DiscoveryPropertyResult row={row} rank={index + 1} synthetic={synthetic} />
  </li>)}</ol>
}
