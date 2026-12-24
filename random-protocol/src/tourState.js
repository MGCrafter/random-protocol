/**
 * Whether this browser has already been walked through the page.
 *
 * It lives next to the tour the way liveState lives next to the live room: the
 * decision is a single stored flag, and keeping it out of the component file
 * means the component file exports nothing but a component.
 */

const STORAGE_KEY = 'random-protocol:tour'
// Bump when the steps change enough that people who already saw the tour
// should be shown the new one.
const TOUR_VERSION = '1'

export function hasSeenTour() {
  if (typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(STORAGE_KEY) === TOUR_VERSION
  } catch {
    // A browser that refuses storage would replay the tour on every visit,
    // which is worse than never showing it at all.
    return true
  }
}

export function markTourSeen() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, TOUR_VERSION)
  } catch {
    // Private windows forget the tour; being shown it twice is not worth handling.
  }
}
