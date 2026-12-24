/**
 * Plausible custom events.
 *
 * The page fires exactly one pageview, at load, and nothing after it: the live
 * room lives in the URL hash and is swapped in with history.replaceState, which
 * Plausible ignores by design. So a squad that opens a room and plays for half
 * an hour is invisible in the dashboard past the first second.
 *
 * Two things fix that. A start event says a session actually happened, and a
 * heartbeat keeps the people in it inside Plausible's realtime window, which
 * only counts visitors seen in the last five minutes.
 */
import { useEffect, useRef } from 'react'

export const LIVE_HOST = 'Live: Host'
export const LIVE_JOIN = 'Live: Join'
export const LIVE_HEARTBEAT = 'Live: Heartbeat'

// Under the five minutes Plausible treats as "currently on the site", with room
// for one dropped request before a player blinks out of the count.
const HEARTBEAT_MS = 4 * 60 * 1000

const TAG = '[analytics]'

/**
 * There are three states worth telling apart, and only one of them means the
 * dashboard will fill up:
 *
 *   missing — no snippet in the page at all, which is every dev build
 *   queued  — the inline stub is there but script.js never ran, so an ad
 *             blocker ate it and every event is piling up in an array
 *   live    — script.js replaced the stub with the real sender
 */
function analyticsState() {
  const sender = window.plausible
  if (typeof sender !== 'function') return 'missing'
  return sender.q ? 'queued' : 'live'
}

/**
 * Custom events never touch the pageview count, so a heartbeat inflates nothing
 * but the event total. The optional call is what keeps this quiet in dev, in
 * tests and behind an ad blocker: no snippet, no window.plausible, no throw.
 */
export function track(event) {
  if (typeof window === 'undefined') return
  const state = analyticsState()
  if (state === 'live') console.info(`${TAG} ${event}`)
  else console.warn(`${TAG} ${event} — not sent (${state})`)
  window.plausible?.(event)
}

/**
 * Says in the console whether this page is actually being counted, so the
 * question can be answered by opening DevTools instead of by waiting on a
 * dashboard that may simply never move.
 *
 * The check waits for load because the snippet is deferred: asked any earlier,
 * a perfectly healthy page still looks blocked.
 */
export function announceAnalytics() {
  if (typeof window === 'undefined') return

  const report = () => {
    const state = analyticsState()
    if (state === 'live') console.info(`${TAG} on — Plausible is counting this page`)
    else if (state === 'queued') {
      console.warn(`${TAG} blocked — the snippet is in the page but script.js never loaded. Events are queued and go nowhere.`)
    } else console.info(`${TAG} off — no snippet in this build`)
  }

  if (document.readyState === 'complete') report()
  else window.addEventListener('load', report, { once: true })
}

/**
 * Announces one live session and then keeps it visible for as long as it lasts.
 *
 * Presence follows the WebSocket, not tab visibility: somebody alt-tabbed into
 * a match still has the room open on their second monitor and is very much
 * playing, while a tab nobody is at loses its connection sooner or later and
 * stops beating on its own.
 */
export function useLivePresence(room, active, kind) {
  const announced = useRef(null)

  useEffect(() => {
    if (!room || !active) return

    // A reconnect is the same session coming back, not a new one being started.
    if (announced.current === room) track(LIVE_HEARTBEAT)
    else {
      announced.current = room
      track(kind === 'join' ? LIVE_JOIN : LIVE_HOST)
    }

    const timer = setInterval(() => track(LIVE_HEARTBEAT), HEARTBEAT_MS)
    return () => clearInterval(timer)
  }, [room, active, kind])
}
