import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({ title, children, onClose, sheet = false }: {
  title: string; children: ReactNode; onClose: () => void; sheet?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const previousFocus = useRef<Element | null>(null)
  const heading = useId()
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) {
      previousFocus.current = document.activeElement
      element.showModal()
    }
    return () => {
      const previous = previousFocus.current
      if (!element.isConnected && previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [])

  return <dialog ref={dialog} className={'panel dialog' + (sheet ? ' dialog-sheet' : '')} aria-labelledby={heading} onClose={onClose}>
    <header className="dialog-heading"><h2 id={heading}>{title}</h2>
      <button className="button ghost icon" type="button" aria-label="Close dialog" onClick={() => dialog.current?.close()}>
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    {children}
  </dialog>
}
