// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAnalytics, track, useLivePresence } from './analytics.js'

const Probe = ({ room, active, kind }) => {
  useLivePresence(room, active, kind)
  return null
}

let events

beforeEach(() => {
  events = []
  vi.useFakeTimers()
  window.plausible = (name) => events.push(name)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete window.plausible
})

describe('live presence tracking', () => {
  it('says nothing until the room is actually connected', () => {
    const view = render(<Probe room="abcd1234" active={false} kind="host" />)
    expect(events).toEqual([])

    view.rerender(<Probe room="abcd1234" active kind="host" />)
    expect(events).toEqual(['Live: Host'])
  })

  it('tells a guest apart from the host', () => {
    render(<Probe room="abcd1234" active kind="join" />)
    expect(events).toEqual(['Live: Join'])
  })

  // Plausible only counts a visitor as present for five minutes after their
  // last event, so a quiet session has to keep saying it is there.
  it('keeps beating while the session lasts', () => {
    render(<Probe room="abcd1234" active kind="host" />)
    vi.advanceTimersByTime(13 * 60 * 1000)
    expect(events).toEqual(['Live: Host', 'Live: Heartbeat', 'Live: Heartbeat', 'Live: Heartbeat'])
  })

  it('stops beating once the room closes', () => {
    const view = render(<Probe room="abcd1234" active kind="host" />)
    view.rerender(<Probe room={null} active={false} kind="host" />)
    vi.advanceTimersByTime(30 * 60 * 1000)
    expect(events).toEqual(['Live: Host'])
  })

  // A dropped socket coming back is the same session, and counting it as a
  // second start would turn one flaky connection into a spike of new sessions.
  it('does not report a reconnect as a new session', () => {
    const view = render(<Probe room="abcd1234" active kind="host" />)
    view.rerender(<Probe room="abcd1234" active={false} kind="host" />)
    view.rerender(<Probe room="abcd1234" active kind="host" />)
    expect(events).toEqual(['Live: Host', 'Live: Heartbeat'])
  })

  it('survives a visitor whose ad blocker ate the snippet', () => {
    delete window.plausible
    expect(() => render(<Probe room="abcd1234" active kind="host" />)).not.toThrow()
  })
})

describe('analytics reporting in the console', () => {
  let logged

  beforeEach(() => {
    logged = []
    vi.spyOn(console, 'info').mockImplementation((line) => logged.push(['info', line]))
    vi.spyOn(console, 'warn').mockImplementation((line) => logged.push(['warn', line]))
  })

  afterEach(() => vi.restoreAllMocks())

  // The real script.js replaces the inline stub with its own sender, and the
  // stub is the one carrying the queue — so a leftover .q means script.js
  // never ran, which is what an ad blocker looks like from in here.
  const asLive = () => { window.plausible = () => {} }
  const asBlocked = () => { window.plausible = () => {}; window.plausible.q = [] }
  const asAbsent = () => { delete window.plausible }

  it('names the event it just sent', () => {
    asLive()
    track('Live: Host')
    expect(logged).toEqual([['info', '[analytics] Live: Host']])
  })

  it('warns instead when the event is going nowhere', () => {
    asBlocked()
    track('Live: Host')
    expect(logged).toEqual([['warn', '[analytics] Live: Host — not sent (queued)']])
  })

  it('says on when the page is being counted', () => {
    asLive()
    announceAnalytics()
    expect(logged).toEqual([['info', '[analytics] on — Plausible is counting this page']])
  })

  it('says blocked when the snippet is there but the script never loaded', () => {
    asBlocked()
    announceAnalytics()
    expect(logged[0][0]).toBe('warn')
    expect(logged[0][1]).toContain('blocked')
  })

  it('says off for a build that ships no snippet', () => {
    asAbsent()
    announceAnalytics()
    expect(logged).toEqual([['info', '[analytics] off — no snippet in this build']])
  })
})
