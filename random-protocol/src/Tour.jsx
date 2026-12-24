import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from './animation.js'
import { useModalFocus } from './useModalFocus.js'

/**
 * The first-visit walkthrough.
 *
 * The toolbar is seven controls wide before anybody has clicked anything, so a
 * newcomer has to guess what half of them do. This points at them one at a
 * time and says it out loud, once — after that the "?" button in the toolbar is
 * the only way back in.
 *
 * Steps live in i18n.js (they are copy, and they are translated); this file
 * owns the part that has to know about the DOM: which element a step points at.
 */

// A step may point at more than one control; the spotlight then covers the box
// around all of them, which is how "mode and squad size" stays a single step.
const TOUR_TARGETS = {
  setup: ['[data-tour="mode"]', '[data-tour="squad"]'],
  rules: ['[data-tour="rules"]'],
  roll: ['[data-tour="roll"]'],
  card: ['[data-tour="card"]'],
  cardActions: ['[data-tour="card-actions"]'],
  nsfw: ['[data-tour="nsfw"]'],
  live: ['[data-tour="live"]'],
  copy: ['[data-tour="copy"]'],
}

/** Breathing room between the highlighted control and the darkened page. */
const SPOTLIGHT_PADDING = 8
/** Distance between the spotlight and the bubble explaining it. */
const TIP_GAP = 14
/** The bubble never touches the viewport edge. */
const TIP_MARGIN = 16

function measureTargets(selectors) {
  if (typeof document === 'undefined') return null
  const rects = selectors
    .map((selector) => document.querySelector(selector))
    .filter(Boolean)
    .map((node) => node.getBoundingClientRect())
    // A control hidden at this breakpoint measures zero and must not drag the
    // spotlight into the corner.
    .filter((rect) => rect.width > 0 && rect.height > 0)
  if (!rects.length) return null

  const top = Math.min(...rects.map((rect) => rect.top))
  const left = Math.min(...rects.map((rect) => rect.left))
  const right = Math.max(...rects.map((rect) => rect.right))
  const bottom = Math.max(...rects.map((rect) => rect.bottom))
  return {
    top: top - SPOTLIGHT_PADDING,
    left: left - SPOTLIGHT_PADDING,
    width: right - left + SPOTLIGHT_PADDING * 2,
    height: bottom - top + SPOTLIGHT_PADDING * 2,
  }
}

// Below the target if it fits, above if it does not, and centred when there is
// nothing to point at — a step whose control this breakpoint hides still reads.
function placeTip(rect, size) {
  // Mobile browsers can report a layout viewport larger than the visible area
  // when content overflows, the browser chrome changes, or the user zooms in.
  const viewport = window.visualViewport
  const viewportLeft = viewport?.offsetLeft ?? 0
  const viewportTop = viewport?.offsetTop ?? 0
  const viewportWidth = viewport?.width ?? window.innerWidth
  const viewportHeight = viewport?.height ?? window.innerHeight
  const minTop = viewportTop + TIP_MARGIN
  const maxTop = Math.max(minTop, viewportTop + viewportHeight - size.height - TIP_MARGIN)
  const minLeft = viewportLeft + TIP_MARGIN
  const maxLeft = Math.max(minLeft, viewportLeft + viewportWidth - size.width - TIP_MARGIN)
  if (!rect) {
    return {
      top: Math.max(minTop, viewportTop + (viewportHeight - size.height) / 2),
      left: Math.max(minLeft, viewportLeft + (viewportWidth - size.width) / 2),
    }
  }

  let top = rect.top + rect.height + TIP_GAP
  if (top > maxTop) {
    const above = rect.top - TIP_GAP - size.height
    top = above >= minTop ? above : maxTop
  }

  const centred = rect.left + rect.width / 2 - size.width / 2
  const left = Math.min(Math.max(minLeft, centred), maxLeft)
  return { top: Math.min(Math.max(minTop, top), maxTop), left }
}

export default function Tour({ steps, t, locale, onLocaleChange, onClose }) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState(null)
  const [position, setPosition] = useState(null)
  const tipRef = useRef(null)
  const nextRef = useRef(null)
  useModalFocus(tipRef)

  const step = steps[index]
  const isLast = index === steps.length - 1
  const selectors = TOUR_TARGETS[step.id] ?? []

  const goNext = useCallback(() => {
    if (index >= steps.length - 1) onClose()
    else setIndex((current) => current + 1)
  }, [index, onClose, steps.length])

  const goBack = useCallback(() => setIndex((current) => Math.max(0, current - 1)), [])

  const sync = useCallback(() => {
    const measured = measureTargets(selectors)
    setRect((current) => {
      if (!current && !measured) return current
      if (current && measured
        && current.top === measured.top && current.left === measured.left
        && current.width === measured.width && current.height === measured.height) return current
      return measured
    })
    const tip = tipRef.current
    if (tip) {
      const next = placeTip(measured, tip.getBoundingClientRect())
      setPosition((current) => (current && current.top === next.top && current.left === next.left ? current : next))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id])

  // The control this step talks about has to be on screen before it is worth
  // pointing at, and the button people press next deserves the focus.
  useEffect(() => {
    const node = selectors.map((selector) => document.querySelector(selector)).find(Boolean)
    node?.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    nextRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id])

  useLayoutEffect(sync, [sync, locale])

  // A sticky toolbar moves under the page, the card grid reflows on resize, and
  // a smooth scroll is a stream of small moves — all of them shift the target.
  useEffect(() => {
    const onViewportChange = () => sync()
    const viewport = window.visualViewport
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onViewportChange)
    if (tipRef.current) observer?.observe(tipRef.current)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    viewport?.addEventListener('resize', onViewportChange)
    viewport?.addEventListener('scroll', onViewportChange)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
      viewport?.removeEventListener('resize', onViewportChange)
      viewport?.removeEventListener('scroll', onViewportChange)
    }
  }, [sync])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowRight') {
        goNext()
      } else if (event.key === 'ArrowLeft') {
        goBack()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goBack, goNext, onClose])

  return (
    <div className="tour-layer">
      {/* Everything behind the tour stays visible and out of reach: a click
          meant for a highlighted button would otherwise fire blind. */}
      <div className="tour-blocker" />
      {rect
        ? (
          <div
            className="tour-spotlight"
            style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
            aria-hidden="true"
          />
        )
        : <div className="tour-veil" aria-hidden="true" />}

      <div
        className={`tour-tip ${position ? '' : 'tour-tip-pending'}`}
        ref={tipRef}
        style={position ? { top: position.top, left: position.left } : undefined}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="tour-step-title"
      >
        <div className="tour-head">
          <span className="tour-progress">{index + 1}/{steps.length}</span>
          {/* The toolbar is behind the overlay, so the language switch has to
              come along — otherwise the tour is stuck in whichever language the
              page was opened in. */}
          <div className="tour-lang" aria-label={t.language}>
            {['de', 'en'].map((language) => (
              <button
                type="button"
                className={locale === language ? 'active' : ''}
                aria-pressed={locale === language}
                onClick={() => onLocaleChange(language)}
                key={language}
              >
                {language.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <h2 id="tour-step-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={onClose}>{t.tourSkip}</button>
          {index > 0 ? (
            <button type="button" className="copy-button" onClick={goBack}>{t.tourBack}</button>
          ) : null}
          <button type="button" className="primary-button" ref={nextRef} onClick={goNext}>
            {isLast ? t.tourDone : t.tourNext}
          </button>
        </div>
      </div>
    </div>
  )
}
