/**
 * Motion helpers for Random Protocol.
 *
 * Every animation in here answers one of three questions: what just changed,
 * did my click land, or is something still loading. Anything else is decoration
 * and does not belong in this file.
 *
 * Only `transform` and `opacity` are animated so nothing ever triggers layout.
 * The reduced-motion path is a real second path, not a switch-off: movement is
 * replaced by a short opacity change, because "which card changed" still needs
 * an answer for someone who cannot take the travel.
 */

const EASE_OUT = 'cubic-bezier(.22,.8,.3,1)'

/** Cards in a squad roll follow each other instead of firing at once. */
export const CARD_STAGGER_MS = 55
/** Rows inside one card follow each other, top to bottom. */
const ROW_STAGGER_MS = 45
/** A full reroll changes 9 regions; without a cap the last one would be late. */
const MAX_STAGGER_STEPS = 4
/** Must stay in sync with the .card-exit transition in App.css. */
export const CARD_EXIT_MS = 170

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

// jsdom and older browsers have no Web Animations API, and the CSS
// reduced-motion kill switch cannot reach scripted animations, so both are
// handled here rather than at every call site.
function play(element, keyframes, options) {
  if (!element || typeof element.animate !== 'function') return null
  return element.animate(keyframes, { fill: 'none', easing: EASE_OUT, ...options })
}

/**
 * Lifts the parts of a card that carry new information. Opacity starts at .35,
 * never at 0 — the text stays readable for the whole animation.
 */
export function playRegionChange(nodes, { delay = 0, reduced = false } = {}) {
  nodes.forEach((node, position) => {
    play(
      node,
      reduced
        ? [{ opacity: 0.4 }, { opacity: 1 }]
        : [{ opacity: 0.35, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 190, delay: delay + Math.min(position, MAX_STAGGER_STEPS) * ROW_STAGGER_MS },
    )
  })
}

/** One light pass across a card that was rolled as a whole. */
export function playSweep(element, { delay = 0, reduced = false } = {}) {
  play(
    element,
    reduced
      ? [{ opacity: 0 }, { opacity: 0.2, offset: 0.4 }, { opacity: 0 }]
      : [
        { opacity: 0, transform: 'translateX(-80%) skewX(-12deg)' },
        { opacity: 0.5, offset: 0.35 },
        { opacity: 0, transform: 'translateX(190%) skewX(-12deg)' },
      ],
    { duration: 420, delay, easing: 'cubic-bezier(.3,.7,.4,1)' },
  )
}

/** How long the last card of a revealed squad takes to be fully open. */
export const REVEAL = { lead: 0.2, step: 0.24, open: 0.42 }

/**
 * A squad roll is the one moment worth a little theatre: the covers are shut at
 * once and open one after another. `backwards` keeps a cover shut while it waits.
 */
export function playReveal(element, position) {
  play(
    element,
    [
      { visibility: 'visible', opacity: 1, transform: 'translateX(0) skewX(0)' },
      { visibility: 'visible', opacity: 1, transform: 'translateX(118%) skewX(-12deg)' },
    ],
    {
      duration: REVEAL.open * 1000,
      delay: (REVEAL.lead + position * REVEAL.step) * 1000,
      fill: 'backwards',
      easing: 'cubic-bezier(.7,0,.3,1)',
    },
  )
}

/** A card that joins an already visible squad, never on first paint. */
export function playCardEntry(element, reduced = false) {
  play(
    element,
    reduced
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(10px) scale(.99)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
    { duration: 240 },
  )
}

/** Connection state changed without the user doing anything: draw the eye once. */
export function playStatusPulse(element, reduced = false) {
  play(
    element,
    reduced
      ? [{ opacity: 0.5 }, { opacity: 1 }]
      : [{ transform: 'scale(1)' }, { transform: 'scale(1.045)', offset: 0.4 }, { transform: 'scale(1)' }],
    { duration: 260 },
  )
}

/** Covers image decode latency so artwork arrives instead of popping. */
export function playImageReveal(element) {
  play(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
}
