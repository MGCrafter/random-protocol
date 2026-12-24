import { useEffect, useRef } from 'react'
import { useModalFocus } from './useModalFocus.js'

/**
 * The frame shared by the larger dialogs. Focus rests on the dialog itself: some
 * of them open on somebody else's click, and a focused button would take the
 * next space or Enter as an answer.
 */
export default function Dialog({ id, eyebrow, title, className = '', onClose, children }) {
  const dialogRef = useRef(null)
  useModalFocus(dialogRef)
  useEffect(() => dialogRef.current?.focus(), [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="name-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div ref={dialogRef} className={`name-dialog ${className}`} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id}>
        <span className="eyebrow">{eyebrow}</span>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>
  )
}
