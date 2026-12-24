// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.jsx'

const createMemoryStorage = () => {
  const store = new Map()
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  }
}

// jsdom has no WebSocket, and the room only counts as a session once the socket
// is open — so the test owns the moment that happens.
const sockets = []
class FakeSocket {
  static OPEN = 1
  constructor(url) {
    this.url = url
    this.readyState = FakeSocket.OPEN
    this.sent = []
    sockets.push(this)
  }
  send(payload) { this.sent.push(payload) }
  close() { this.onclose?.() }
}

let events

beforeEach(() => {
  events = []
  sockets.length = 0
  Object.defineProperty(window, 'localStorage', {
    configurable: true, writable: true, value: createMemoryStorage(),
  })
  window.localStorage.setItem('random-protocol:tour', '1')
  window.WebSocket = FakeSocket
  window.plausible = (name) => events.push(name)
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
  delete window.WebSocket
  delete window.plausible
})

const openSocket = () => act(() => { sockets.at(-1).onopen() })

const enterName = (name) => {
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/dein name|your name/i), { target: { value: name } })
  fireEvent.click(within(dialog).getByRole('button', { name: /team einladen|invite squad|beitreten|join/i }))
}

describe('live sessions in analytics', () => {
  it('reports a session only once the socket is really open', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /team einladen|invite squad/i }))
    enterName('Jessy')

    // The room exists and is dialling, but nobody is playing yet.
    expect(events).toEqual([])

    openSocket()
    expect(events).toEqual(['Live: Host'])
  })

  it('reports somebody who followed a room link as a guest', () => {
    window.location.hash = '#s=a1-b2-c3-d4-e5&m=swift&p=5&l=en&r=abcd1234'
    render(<App />)
    enterName('Robin')
    openSocket()

    expect(events).toEqual(['Live: Join'])
    expect(sockets.at(-1).url).toContain('room=abcd1234')
  })

  // A live session keeps announcing itself, because Plausible forgets a visitor
  // five minutes after their last event — and it has to stop the moment the
  // session does, or a closed room would haunt the realtime count forever.
  it('beats while the session runs and stops when it ends', () => {
    vi.useFakeTimers()
    try {
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: /team einladen|invite squad/i }))
      enterName('Jessy')
      openSocket()
      events.length = 0

      act(() => vi.advanceTimersByTime(9 * 60 * 1000))
      expect(events).toEqual(['Live: Heartbeat', 'Live: Heartbeat'])

      fireEvent.click(screen.getByRole('button', { name: /fertig|done/i }))
      fireEvent.click(screen.getByRole('button', { name: /live/i }))
      events.length = 0

      act(() => vi.advanceTimersByTime(30 * 60 * 1000))
      expect(events).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})
