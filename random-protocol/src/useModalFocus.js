import { useEffect } from 'react'

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'

/** Keep an overlay's keyboard controls in reach and return to its opener. */
export function useModalFocus(dialogRef) {
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const opener = document.activeElement
    const controls = () => [...dialog.querySelectorAll(FOCUSABLE)].filter((node) =>
      node.tabIndex >= 0 && !node.disabled && !node.closest('[hidden], [inert], [aria-hidden="true"]'),
    )

    const onKeyDown = (event) => {
      if (event.key !== 'Tab') return
      const items = controls()
      const first = items[0]
      const last = items.at(-1)
      if (!first) {
        event.preventDefault()
        dialog.focus()
      } else if (!dialog.contains(document.activeElement)
        // An overlay may rest the focus on itself, one step before its first control.
        || (event.shiftKey && [first, dialog].includes(document.activeElement))) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    // Also cover focus moved by browser shortcuts or another component.
    const onFocus = (event) => {
      if (!dialog.contains(event.target)) (controls()[0] ?? dialog).focus()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocus)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocus)
      if (opener?.isConnected && !dialog.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [dialogRef])
}
