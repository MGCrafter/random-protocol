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
  close() { this.onclose?.() }
}

const ROOM_STATE = { seeds: ['r1', 'r2', 'r3', 'r4', 'r5'], mode: 'swift', count: 3, names: [], nsfw: false }

const socket = () => sockets.at(-1)
const deliver = (payload) => act(() => { socket().onmessage({ data: JSON.stringify(payload) }) })
const lastPush = () => [...socket().sent].reverse().find((message) => message.type === 'state')

const cards = () => [...document.querySelectorAll('.player-card')]
const agents = () => cards().map((card) => card.querySelector('h2').textContent)
const lockButton = (index) => within(cards()[index]).getByRole('button', { name: /lock|sperren|entsperren/i })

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

const enterRoom = () => {
  window.location.hash = '#s=r1-r2-r3-r4-r5&m=swift&p=3&l=en&r=abcd1234'
  render(<App />)
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/your name/i), { target: { value: 'Ana' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /join squad/i }))
  act(() => { socket().onopen() })
  deliver({ type: 'welcome', id: 'me', slot: 0 })
  deliver({ type: 'sync', state: ROOM_STATE, revision: 1, clients: 2 })
}

describe('locks in a live room', () => {
  // A lock is a promise to the room: "this card stays". Kept to one browser it
  // is no promise at all, because the next person to roll never hears about it.
  it('tells the room when a card is locked', () => {
    enterRoom()
    fireEvent.click(lockButton(1))

    expect(lastPush().state.locks).toEqual([false, true, false, false, false])
  })

  it('shows a lock somebody else set', () => {
    enterRoom()
    deliver({
      type: 'state',
      state: { ...ROOM_STATE, locks: [false, false, true, false, false] },
      revision: 2,
    })

    expect(lockButton(2).textContent).toMatch(/locked/i)
    expect(lockButton(0).textContent).not.toMatch(/locked/i)
  })

  // The bug: a lock that never travelled meant the next roll wiped the card
  // its owner had just promised themselves.
  it('leaves a card somebody else locked alone when rolling', () => {
    enterRoom()
    deliver({
      type: 'state',
      state: { ...ROOM_STATE, locks: [false, false, true, false, false] },
      revision: 2,
    })
    const before = agents()

    fireEvent.click(screen.getByRole('button', { name: /roll squad/i }))

    const after = agents()
    expect(after[2]).toBe(before[2])
    expect(after[0]).not.toBe(before[0])
  })

  it('refuses to reroll that card on its own too', () => {
    enterRoom()
    deliver({
      type: 'state',
      state: { ...ROOM_STATE, locks: [false, false, true, false, false] },
      revision: 2,
    })

    const reroll = within(cards()[2]).getByRole('button', { name: /reroll/i })
    expect(reroll.hasAttribute('disabled')).toBe(true)
  })

  it('preserves locked cards even when their agents collide with a single reroll', () => {
    enterRoom()
    deliver({
      type: 'state', revision: 2,
      state: {
        ...ROOM_STATE, count: 5,
        seeds: ['1ulz55', '1d2ccq', 'tr8ftk', 'dp7r1r', '1u4jnz'],
        locks: [true, true, false, true, true],
      },
    })
    const before = cards().map((card) => card.textContent)
    fireEvent.click(within(cards()[2]).getByRole('button', { name: /reroll/i }))

    for (const index of [0, 1, 3, 4]) expect(cards()[index].textContent).toBe(before[index])
    expect(cards()[2].textContent).not.toBe(before[2])
  })
})
