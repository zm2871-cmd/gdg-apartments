import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ProgressiveMarkdown } from './ProgressiveMarkdown'
import { Skeleton } from './ui'
import { MessageSquare, X } from 'lucide-react'
import { formatDate, type AssistantMessage, type Building } from '../domain'
import type { AssistantService } from '../services/contracts'

export function AssistantPanel({ building, service }: { building: Building; service: AssistantService }) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const conversationArea = useRef<HTMLDivElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [revealingId, setRevealingId] = useState<string | null>(null)
  const followLatest = useRef(true)
  const [showJump, setShowJump] = useState(false)
  const [error, setError] = useState('')
  const buildingIds = [building.id]
  const available = service.available && !building.sample
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => { pending.current?.abort() }, [building.id, service])

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
  }, [open])
  useEffect(() => {
    if (!closing) return
    const timeout = window.setTimeout(() => {
      dialog.current?.close()
      setOpen(false)
      setClosing(false)
      launcher.current?.focus()
    }, 220)
    return () => window.clearTimeout(timeout)
  }, [closing])
  const scrollToLatest = useCallback(() => {
    const area = conversationArea.current
    if (dialog.current?.open && area && followLatest.current) area.scrollTop = area.scrollHeight
  }, [])
  const finishReveal = useCallback(() => setRevealingId(null), [])
  useEffect(scrollToLatest, [messages, loading, open, scrollToLatest])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!question.trim() || !available || loading || revealingId !== null || question.trim().length > 2000) return
    const input: AssistantMessage = {
      id: crypto.randomUUID(), role: 'user', text: question.trim(), createdAt: new Date().toISOString(), buildingIds,
    }
    const conversation = [...messages, input]
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    setError('')
    try {
      const reply = await service.send({ messages: conversation, buildingIds }, controller.signal)
      if (controller.signal.aborted) return
      setRevealingId(reply.id)
      setMessages([...conversation, reply])
      setQuestion('')
    } catch (error) {
      if (controller.signal.aborted) return
      setError(error instanceof Error ? error.message : 'The assistant could not respond.')
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setLoading(false)
      }
    }
  }

  return <>
    <button ref={launcher} className="button primary assistant-launcher" aria-haspopup="dialog" aria-controls="report-assistant" aria-expanded={open}
      onClick={() => setOpen(true)}><MessageSquare size={18} /> Report assistant</button>
    <dialog ref={dialog} id="report-assistant" className={'assistant-panel assistant-drawer' + (closing ? ' is-closing' : '')}
      aria-labelledby="assistant-title" onCancel={event => { event.preventDefault(); setClosing(true) }}
      onClick={event => { if (event.target === dialog.current) setClosing(true) }}>
      <div className="assistant-drawer-inner">
      <header className="assistant-drawer-header"><div><h2 id="assistant-title"><MessageSquare size={19} /> Report assistant</h2><p>{building.address}</p></div>
        <button className="assistant-close" aria-label="Close report assistant" onClick={() => setClosing(true)}><X size={21} /></button>
      </header>
    {!available ? <p className="muted">The assistant is unavailable for {building.address}.</p> : <>
      <div ref={conversationArea} className="assistant-conversation" onScroll={event => {
        const area = event.currentTarget
        const atBottom = area.scrollHeight - area.clientHeight - area.scrollTop <= 4
        followLatest.current = atBottom
        setShowJump(!atBottom)
      }} onWheel={event => { if (event.deltaY < 0) { followLatest.current = false; setShowJump(messages.length > 0) } }}>
      <p className="assistant-intro">Questions are independent. No chat memory.</p>
      <p className="assistant-intro">Questions and public records go to Gemini. Avoid personal details. AI may be wrong. Check sources.</p>
      <ul className="assistant-messages" aria-live="polite" aria-busy={loading || revealingId !== null}>{messages.map(message => <li key={message.id}>
        <strong className="assistant-message-label">{message.role === 'user' ? 'You' : message.fallback ? 'Records summary' : 'Assistant'}</strong>
        {message.fallback && <p className="banner">AI unavailable. Showing a records summary.</p>}
        <div className="assistant-message-content">{message.role === 'assistant' ? <ProgressiveMarkdown text={message.text} animate={message.id === revealingId} onProgress={scrollToLatest} onComplete={finishReveal} /> : <p>{message.text}</p>}</div>
        {message.checkedAt && <small>Records checked {formatDate(message.checkedAt)}</small>}
      </li>)}</ul>
      {loading && <div className="assistant-generating" role="status" aria-label="Generating your answer">
        <span className="assistant-message-label">Generating your answer…</span>
        <Skeleton label="Preparing the AI response" variant="rows" count={3} />
      </div>}
      {revealingId !== null && <span className="sr-only" role="status">Revealing your answer…</span>}
      {showJump && <button type="button" className="button secondary small" onClick={() => { followLatest.current = true; setShowJump(false); scrollToLatest() }}>Jump to latest</button>}
      {error && <p role="alert" className="inline-error">{error}</p>}
      </div>
      <form className="assistant-composer" onSubmit={submit}><label htmlFor="assistant-question">Ask about {building.address}</label>
        <textarea required maxLength={2000} id="assistant-question" value={question} onChange={event => setQuestion(event.target.value)} />
        <button type="submit" className="button primary" disabled={loading || revealingId !== null || !question.trim() || question.trim().length > 2000}>Send question</button>
      </form>
    </>}
    </div>
    </dialog>
  </>
}
