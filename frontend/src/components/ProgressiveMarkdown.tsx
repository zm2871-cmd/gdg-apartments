import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'

// Trim the parsed Markdown tree, never the Markdown source. This keeps emphasis,
// headings, and lists structurally identical during reveal and after completion.
type RevealNode = { type: string; value?: string; children?: RevealNode[] }
function revealTree(tree: RevealNode, limit: number) {
  let remaining = limit
  function visit(node: RevealNode): boolean {
    if (node.type === 'text' && node.value) {
      const characters = Array.from(node.value)
      if (remaining <= 0) return false
      if (characters.length > remaining) {
        node.value = characters.slice(0, remaining).join('')
        remaining = 0
      } else remaining -= characters.length
      return true
    }
    if (node.children) {
      node.children = node.children.filter(visit)
      return node.children.length > 0
    }
    return remaining > 0
  }
  visit(tree)
}

export function ProgressiveMarkdown({ text, animate, onProgress, onComplete }: {
  text: string; animate: boolean; onProgress: () => void; onComplete: () => void
}) {
  const [visible, setVisible] = useState(animate ? 0 : Infinity)
  useEffect(() => {
    if (!animate) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
      setVisible(Infinity)
      onComplete()
      return
    }
    let frame = 0
    let lastUpdate = 0
    const start = performance.now()
    const duration = Math.min(1400, Math.max(350, text.length * .7))
    function finish() {
      cancelAnimationFrame(frame)
      setVisible(Infinity)
      onComplete()
    }
    function tick(now: number) {
      const fraction = Math.min(1, (now - start) / duration)
      if (fraction === 1) { finish(); return }
      if (now - lastUpdate >= 32) {
        setVisible(Math.ceil(Array.from(text).length * fraction))
        lastUpdate = now
      }
      frame = requestAnimationFrame(tick)
    }
    function onVisibility() { if (document.hidden) finish() }
    frame = requestAnimationFrame(tick)
    document.addEventListener('visibilitychange', onVisibility)
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', onVisibility) }
  }, [animate, text, onComplete])
  useLayoutEffect(onProgress, [visible, onProgress])
  const plugins = useMemo(() => [() => (tree: RevealNode) => {
    if (animate && Number.isFinite(visible)) revealTree(tree, visible)
  }], [animate, visible])

  return <ReactMarkdown skipHtml disallowedElements={['a', 'img']} unwrapDisallowed rehypePlugins={plugins}>{text}</ReactMarkdown>
}
