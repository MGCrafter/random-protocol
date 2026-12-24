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
  close() { this.readyState = 3; this.onclose?.() }
}

const ROOM_STATE = {
  seeds: ['r1', 'r2', 'r3', 'r4', 'r5'], mode: 'swift', count: 2, names: ['', '', '', '', ''], nsfw: false,
  locks: [false, false, false, false, false],
}
const OTHER_STATE = { ...ROOM_STATE, seeds: ['o1', 'o2', 'o3', 'o4', 'o5'] }
const LATER_STATE = { ...ROOM_STATE, seeds: ['l1', 'l2', 'l3', 'l4', 'l5'] }
const TOKEN = 'ab'.repeat(16)

const socket = () => sockets.at(-1)
const deliver = (payload) => act(() => { socket().onmessage({ data: JSON.stringify(payload) }) })
const receive = (payload) => socket().onmessage({ data: JSON.stringify(payload) })
const pushes = () => socket().sent.filter((message) => message.type === 'state')
const seeds = () => new URLSearchParams(window.location.hash.slice(1)).get('s').split('-')
const roll = () => fireEvent.click(screen.getByRole('button', { name: /roll squad/i }))

const connect = (state = ROOM_STATE, slot = 1) => {
  act(() => { socket().onopen() })
  deliver({ type: 'welcome', id: 'me', slot, token: TOKEN })
  deliver({ type: 'sync', state, revision: 1, clients: 2 })
  deliver({ type: 'roster', clients: 2, members: [{ id: 'ben', name: 'Ben', slot: 0 }, { id: 'me', name: 'Ana', slot }] })
}

const enterRoom = () => {
  window.location.hash = '#s=r1-r2-r3-r4-r5&m=swift&p=2&l=en&r=abcd1234'
  render(<App />)
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/your name/i), { target: { value: 'Ana' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /join squad/i }))
  connect()
}

const dropConnection = () => act(() => { socket().close() })
const waitForRetry = () => act(() => { vi.advanceTimersByTime(3000) })

beforeEach(() => {
  vi.useFakeTimers()
  sockets.length = 0
  Object.defineProperty(window, 'localStorage', {
    configurable: true, writable: true, value: createMemoryStorage(),
  })
  window.localStorage.setItem('random-protocol:tour', '1')
  window.WebSocket = FakeSocket
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 502 }))
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
  delete window.WebSocket
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('two people rolling at the same moment', () => {
  // The room keeps the last roll it received. Whatever arrives here before the
  // answer to our own roll was therefore already replaced by it.
  it('keeps the own roll over one the room received earlier', () => {
    enterRoom()
    roll()
    const mine = seeds()
    deliver({ type: 'state', state: OTHER_STATE, revision: 2 })
    deliver({ type: 'ack', revision: 3 })

    expect(seeds()).toEqual(mine)
    expect(pushes()).toHaveLength(1)
  })

  it('takes over a roll the room received after the own one', () => {
    enterRoom()
    roll()
    deliver({ type: 'ack', revision: 2 })
    deliver({ type: 'state', state: OTHER_STATE, revision: 3 })

    expect(seeds()).toEqual(OTHER_STATE.seeds)
  })

  it('waits for every own roll that is still on its way', () => {
    enterRoom()
    roll()
    roll()
    const mine = seeds()
    deliver({ type: 'ack', revision: 2 })
    deliver({ type: 'state', state: OTHER_STATE, revision: 3 })
    expect(seeds()).toEqual(mine)
    deliver({ type: 'ack', revision: 4 })
    deliver({ type: 'state', state: LATER_STATE, revision: 5 })
    expect(seeds()).toEqual(LATER_STATE.seeds)
  })
})

describe('a squad that is only passing through', () => {
  // Messages can arrive faster than React settles. The first of two is on the
  // screen when the second one lands, and it must not be sent back as news: the
  // room would take the older squad in after whatever its author did next.
  it('is not echoed back to the room', () => {
    enterRoom()
    let second = { type: 'state', state: LATER_STATE, revision: 3 }
    Element.prototype.animate = () => {
      // Runs between painting the first squad and the effects that follow it.
      const next = second
      second = null
      if (next) receive(next)
      return { cancel() {}, finish() {} }
    }
    try {
      deliver({ type: 'state', state: OTHER_STATE, revision: 2 })
    } finally {
      delete Element.prototype.animate
    }
    expect(second).toBeNull()
    expect(seeds()).toEqual(LATER_STATE.seeds)
    expect(pushes()).toEqual([])

    // The very same squad is news once somebody here really goes back to it.
    fireEvent.click(screen.getByRole('button', { name: 'Lock Player 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Player 1' }))
    expect(pushes()).toHaveLength(2)
  })
})

describe('a server that came back empty', () => {
  const restart = (between = () => {}) => {
    enterRoom()
    dropConnection()
    between()
    waitForRetry()
    act(() => { socket().onopen() })
    deliver({ type: 'welcome', id: 'me', slot: 1, token: TOKEN })
    deliver({ type: 'empty', clients: 1 })
  }

  it('gets an offline roll at once', () => {
    restart(roll)
    expect(pushes()).toHaveLength(1)
  })

  it('leaves the first word to whoever has something new', () => {
    restart()
    expect(pushes()).toEqual([])
    deliver({ type: 'state', state: OTHER_STATE, revision: 1 })
    act(() => { vi.advanceTimersByTime(5000) })
    expect(seeds()).toEqual(OTHER_STATE.seeds)
    expect(pushes()).toEqual([])
  })

  it('still gets the old squad when nobody has anything new', () => {
    restart()
    act(() => { vi.advanceTimersByTime(5000) })
    expect(pushes()).toHaveLength(1)
    expect(pushes()[0].state.seeds).toEqual(ROOM_STATE.seeds)
  })
})

describe('rolling without a connection', () => {
  it('hands the offline roll to a room that has not moved on', () => {
    enterRoom()
    dropConnection()
    roll()
    const mine = seeds()
    waitForRetry()
    connect()

    expect(seeds()).toEqual(mine)
    expect(pushes()).toHaveLength(1)
    expect(pushes()[0].state.seeds).toEqual(mine)
  })

  it('hands over a roll whose answer the dropped connection swallowed', () => {
    enterRoom()
    roll()
    const mine = seeds()
    dropConnection()
    waitForRetry()
    connect()

    expect(seeds()).toEqual(mine)
    expect(pushes()).toHaveLength(1)
  })

  it('recognises its own earlier roll in the room although the answer got lost', () => {
    enterRoom()
    roll()
    const stored = pushes()[0].state
    dropConnection()
    roll()
    const mine = seeds()
    waitForRetry()
    connect(stored)

    expect(seeds()).toEqual(mine)
    expect(pushes().at(-1).state.seeds).toEqual(mine)
  })

  it('follows the room when the others rolled in the meantime', () => {
    enterRoom()
    dropConnection()
    roll()
    waitForRetry()
    connect(OTHER_STATE)

    expect(seeds()).toEqual(OTHER_STATE.seeds)
    expect(pushes()).toEqual([])
  })

  it('still adopts the room when nothing was rolled offline', () => {
    enterRoom()
    dropConnection()
    waitForRetry()
    connect(OTHER_STATE)
    expect(seeds()).toEqual(OTHER_STATE.seeds)
  })
})

describe('coming back to the own card', () => {
  const query = () => new URL(socket().url).searchParams

  it('asks for the seat it held, with the proof the server handed out', () => {
    enterRoom()
    expect(query().get('resume')).toBeNull()
    expect(query().get('slot')).toBeNull()
    dropConnection()
    waitForRetry()

    expect(query().get('room')).toBe('abcd1234')
    expect(query().get('resume')).toBe(TOKEN)
    expect(query().get('slot')).toBe('1')
  })

  it('asks for the card it moved to, not the one it was dealt', () => {
    enterRoom()
    deliver({ type: 'roster', clients: 2, members: [{ id: 'ben', name: 'Ben', slot: 1 }, { id: 'me', name: 'Ana', slot: 0 }] })
    dropConnection()
    waitForRetry()
    expect(query().get('slot')).toBe('0')
  })

  it('says so when it held no card, instead of asking for a free one', () => {
    enterRoom()
    deliver({ type: 'roster', clients: 2, members: [{ id: 'ben', name: 'Ben', slot: 0 }, { id: 'me', name: 'Ana', slot: null }] })
    dropConnection()
    waitForRetry()
    expect(query().get('slot')).toBe('none')
  })

  it('does not carry a seat into a different room', () => {
    enterRoom()
    act(() => {
      window.location.hash = '#s=a1-b2-c3-d4-e5&m=swift&p=1&l=en&r=next1234'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /join squad/i }))
    expect(query().get('room')).toBe('next1234')
    expect(query().get('resume')).toBeNull()
    expect(query().get('slot')).toBeNull()
  })
})

describe('a swap request that interrupts', () => {
  // The dialog opens on somebody else's click. Whatever key is on its way down
  // at that moment was meant for the page and must not trade a card away.
  it('does not put the focus on accepting', () => {
    enterRoom()
    const input = screen.getByLabelText('Name for player 2')
    input.focus()
    deliver({ type: 'swap', action: 'incoming', from: 'ben', name: 'Ben', slot: 0 })

    const dialog = screen.getByRole('dialog')
    expect(document.activeElement).toBe(dialog)
    // From there the browser would step back out of the dialog, down to the footer.
    expect(fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: /trade cards/i }))
    fireEvent.click(within(dialog).getByRole('button', { name: /keep mine/i }))
    expect(document.activeElement).toBe(input)
  })
})
