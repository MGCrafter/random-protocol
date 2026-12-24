// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

const sockets = []
class FakeSocket {
  static OPEN = 1
  constructor(url) {
    this.url = url
    this.readyState = FakeSocket.OPEN
    this.sent = []
    sockets.push(this)
  }
  send(payload) { this.sent.push(JSON.parse(payload)) }
  close() { this.closed = true; this.onclose?.() }
}

// The squad three people have been playing with, and which a fourth must not
// disturb by walking in.
const ROOM_SEEDS = ['r1', 'r2', 'r3', 'r4', 'r5']
const ROOM_STATE = { seeds: ROOM_SEEDS, mode: 'swift', count: 3, names: ['Ana', 'Ben', 'Cem', '', ''], nsfw: false }

const socket = () => sockets.at(-1)
const deliver = (payload) => act(() => { socket().onmessage({ data: JSON.stringify(payload) }) })
const open = () => act(() => { socket().onopen() })
const sentTypes = () => socket().sent.map((message) => message.type)
const pushes = () => socket().sent.filter((message) => message.type === 'state')

beforeEach(() => {
  sockets.length = 0
  Object.defineProperty(window, 'localStorage', {
    configurable: true, writable: true, value: createMemoryStorage(),
  })
  window.localStorage.setItem('random-protocol:tour', '1')
  window.WebSocket = FakeSocket
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
  delete window.WebSocket
})

const joinAs = (name) => {
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/dein name|your name/i), { target: { value: name } })
  fireEvent.click(within(dialog).getByRole('button', { name: /team einladen|invite squad|beitreten|join/i }))
}

const hostRoom = (name) => {
  fireEvent.click(screen.getByRole('button', { name: /team einladen|invite squad/i }))
  joinAs(name)
}

describe('joining a room that is already playing', () => {
  const enterRoomLink = () => {
    // A different squad than the room's, which is exactly what used to leak out.
    window.location.hash = '#s=x1-x2-x3-x4-x5&m=swift&p=5&l=en&r=abcd1234'
    render(<App />)
    joinAs('Robin')
  }

  it('says nothing about its own squad until the room has spoken', () => {
    enterRoomLink()
    open()

    // A name and a claim are this member's own business; the squad is not.
    expect(pushes()).toEqual([])
    expect(sentTypes()).not.toContain('state')
  })

  it('adopts the room squad instead of overwriting it', () => {
    enterRoomLink()
    open()
    deliver({ type: 'welcome', id: 'me', slot: 3 })
    deliver({ type: 'sync', state: ROOM_STATE, revision: 7, clients: 4 })

    // Taking the room's squad is not news to the room.
    expect(pushes()).toEqual([])
  })

  it('grows the squad for the fourth player without rerolling the first three', () => {
    enterRoomLink()
    open()
    deliver({ type: 'welcome', id: 'me', slot: 3 })
    deliver({ type: 'sync', state: ROOM_STATE, revision: 7, clients: 4 })
    deliver({
      type: 'roster',
      clients: 4,
      members: [
        { id: 'a', name: 'Ana', slot: 0 },
        { id: 'b', name: 'Ben', slot: 1 },
        { id: 'c', name: 'Cem', slot: 2 },
        { id: 'me', name: 'Robin', slot: 3 },
      ],
    })

    // One update leaves, and it says "we are four now" — not "here is a new squad".
    expect(pushes()).toHaveLength(1)
    expect(pushes()[0].state.count).toBe(4)
    expect(pushes()[0].state.seeds).toEqual(ROOM_SEEDS)
  })

  it('leaves the current room before applying a different room link', () => {
    enterRoomLink()
    open()
    deliver({ type: 'welcome', id: 'me', slot: 0 })
    deliver({ type: 'sync', state: ROOM_STATE, revision: 7, clients: 4 })
    const previous = socket()
    const sentBefore = previous.sent.length

    act(() => {
      window.location.hash = '#s=a1-b2-c3-d4-e5&m=unrated&p=1&l=en&r=next1234'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })

    expect(previous.closed).toBe(true)
    expect(previous.sent).toHaveLength(sentBefore)
    expect(sockets).toHaveLength(1)
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Join squad' })).toBeTruthy()
    expect(window.location.hash).toContain('#s=a1-b2-c3-d4-e5&m=unrated&p=1')
    expect(window.location.hash).toContain('&r=next1234')

    joinAs('Robin')
    expect(sockets).toHaveLength(2)
    expect(socket().url).toContain('room=next1234')
    expect(previous.sent).toHaveLength(sentBefore)
  })
})

describe('opening a fresh room', () => {
  // The mirror image: an empty room has nothing to adopt, so the host's squad
  // has to travel or everybody who joins later finds a blank session.
  it('hands the host squad to the empty room', () => {
    render(<App />)
    hostRoom('Jessy')
    open()
    deliver({ type: 'welcome', id: 'me', slot: 0 })
    deliver({ type: 'empty', clients: 1 })

    expect(pushes()).toHaveLength(1)
    expect(pushes()[0].state.seeds).toHaveLength(5)
  })
})
