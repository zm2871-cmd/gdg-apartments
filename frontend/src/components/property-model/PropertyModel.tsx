import { useEffect, useMemo, useRef } from 'react'
import type { Footprint } from '../../../../shared/featured-types'
import { createPropertyModel, drawPropertyModel } from './projection'

export default function PropertyModel({ footprint, animate, turn, onInteract, onUnavailable }: {
  footprint: Footprint | null; animate: boolean; turn: number; onInteract: () => void; onUnavailable: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const angle = useRef(-.54)
  const drag = useRef<{ x: number; pointer: number } | null>(null)
  const redraw = useRef<() => void>(() => {})
  const model = useMemo(() => createPropertyModel(footprint), [footprint])
  const automatic = useRef(animate)
  const previousTurn = useRef(turn)

  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx) { onUnavailable(); return }
    let frame = 0
    let last = 0
    let width = 0
    let height = 0
    function paint() { drawPropertyModel(ctx!, width, height, model, angle.current) }
    function tick(time: number) {
      frame = 0
      if (!automatic.current || drag.current) { last = 0; return }
      if (!last) last = time
      if (time - last >= 32) {
        angle.current = (angle.current + Math.min(75, time - last) * .00019) % (2 * Math.PI)
        last = time
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    redraw.current = () => {
      paint()
      if (automatic.current && !frame && !drag.current) frame = requestAnimationFrame(tick)
      if (!automatic.current && frame) { cancelAnimationFrame(frame); frame = 0; last = 0 }
    }
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
      width = next.width
      height = next.height
      if (!width || !height) return
      element.width = Math.round(width * pixelRatio)
      element.height = Math.round(height * pixelRatio)
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      redraw.current()
    })
    observer.observe(element)
    return () => { observer.disconnect(); cancelAnimationFrame(frame); redraw.current = () => {} }
  }, [model, onUnavailable])

  useEffect(() => {
    automatic.current = animate
    redraw.current()
  }, [animate])

  useEffect(() => {
    angle.current += (turn - previousTurn.current) * Math.PI / 9
    previousTurn.current = turn
    redraw.current()
  }, [turn])

  return <canvas ref={canvas} aria-hidden="true" className="model-canvas" onPointerDown={event => {
    if (!event.isPrimary || event.button !== 0) return
    drag.current = { x: event.clientX, pointer: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
    onInteract()
  }} onPointerMove={event => {
    const pointer = drag.current
    if (!pointer || pointer.pointer !== event.pointerId) return
    angle.current += (event.clientX - pointer.x) * .013
    pointer.x = event.clientX
    redraw.current()
  }} onLostPointerCapture={() => { drag.current = null; redraw.current() }}>
    Building model unavailable.
  </canvas>
}
