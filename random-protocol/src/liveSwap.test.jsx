// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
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
const ROSTER = [
  { id: 'me', name: 'Ana', slot: 0 },
  { id: 'ben', name: 'Ben', slot: 1 },
  { id: 'cem', name: 'Cem', slot: 2 },
]

const socket = () => sockets.at(-1)
const deliver = (payload) => act(() => { socket().onmessage({ data: JSON.stringify(payload) }) })
const swaps = () => socket().sent.filter((message) => message.type === 'swap')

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

/** Ana, holding card 1 in a room where Ben and Cem hold cards 2 and 3. */
const enterRoom = (roster = ROSTER, strict = false) => {
  window.location.hash = '#s=r1-r2-r3-r4-r5&m=swift&p=3&l=en&r=abcd1234'
  render(strict ? <StrictMode><App /></StrictMode> : <App />)
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/your name/i), { target: { value: 'Ana' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /join squad/i }))
  act(() => { socket().onopen() })
  deliver({ type: 'welcome', id: 'me', slot: 0 })
  deliver({ type: 'sync', state: ROOM_STATE, revision: 1, clients: roster.length })
  deliver({ type: 'roster', members: roster, clients: roster.length })
}

const cards = () => [...document.querySelectorAll('.player-card')]
const swapButtonOn = (index) => within(cards()[index]).queryByRole('button', { name: /^swap$|^asked/i })

describe('asking for a card', () => {
  it('offers a trade on other people cards, never on your own', () => {
    enterRoom()

    expect(swapButtonOn(0)).toBeNull()
    expect(swapButtonOn(1)).toBeTruthy()
    expect(swapButtonOn(2)).toBeTruthy()
  })

  it('offers nothing while you hold no card of your own', () => {
    // Ana is watching: the roster knows her, but no card is hers.
    enterRoom([{ id: 'me', name: 'Ana', slot: null }, ...ROSTER.slice(1)])

    expect(swapButtonOn(1)).toBeNull()
  })

  it('asks the person holding that card, by id', () => {
    enterRoom()
    fireEvent.click(swapButtonOn(1))

    expect(swaps()).toEqual([{ type: 'swap', action: 'request', to: 'ben' }])
    // The button now says the ask is out, so it is not sent twice by accident.
    expect(swapButtonOn(1).textContent).toMatch(/asked/i)
  })

  it('withdraws the ask when the same button is clicked again', () => {
    enterRoom()
    fireEvent.click(swapButtonOn(1))
    fireEvent.click(swapButtonOn(1))

    expect(swaps().map((message) => message.action)).toEqual(['request', 'cancel'])
    expect(swapButtonOn(1).textContent).toMatch(/^swap$/i)
  })

  it('says so when the other side keeps their card', () => {
    enterRoom()
    fireEvent.click(swapButtonOn(1))
    deliver({ type: 'swap', action: 'declined', by: 'ben', name: 'Ben' })

    expect(screen.getByRole('status').textContent).toMatch(/Ben kept their card/i)
    expect(swapButtonOn(1).textContent).toMatch(/^swap$/i)
  })

  it('clears an outgoing offer when its target leaves or changes cards', () => {
    enterRoom()
    fireEvent.click(swapButtonOn(1))
    deliver({ type: 'swap', action: 'cancelled', from: 'ben' })

    expect(swapButtonOn(1).textContent).toMatch(/^swap$/i)
  })
})

describe('being asked for a card', () => {
  const incoming = () => deliver({ type: 'swap', action: 'incoming', from: 'ben', name: 'Ben', slot: 1 })

  it('names both cards so the trade can be judged', () => {
    enterRoom()
    incoming()

    const dialog = screen.getByRole('dialog')
    const agents = cards().map((card) => card.querySelector('h2').textContent)
    // Card 2 is what Ben offers, card 1 is what it costs.
    expect(dialog.textContent).toContain(agents[1])
    expect(dialog.textContent).toContain(agents[0])
  })

  it('accepts by naming who asked', () => {
    enterRoom()
    incoming()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /trade cards/i }))

    expect(swaps()).toEqual([{ type: 'swap', action: 'accept', from: 'ben' }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sends an acceptance once under React StrictMode', () => {
    enterRoom(ROSTER, true)
    incoming()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /trade cards/i }))

    expect(swaps()).toEqual([{ type: 'swap', action: 'accept', from: 'ben' }])
  })

  it('declines without moving anybody', () => {
    enterRoom()
    incoming()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /keep mine/i }))

    expect(swaps()).toEqual([{ type: 'swap', action: 'decline', from: 'ben' }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('takes the question away when the asker withdraws it', () => {
    enterRoom()
    incoming()
    deliver({ type: 'swap', action: 'cancelled', from: 'ben' })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(swaps()).toEqual([])
  })

  it('shows only the swap dialog when an invitation is still open', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(screen.getByRole('button', { name: 'Invite squad' }))
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ana' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Invite squad' }))
    act(() => { socket().onopen() })
    deliver({ type: 'welcome', id: 'me', slot: 0 })
    deliver({ type: 'sync', state: ROOM_STATE, revision: 1, clients: ROSTER.length })
    deliver({ type: 'roster', members: ROSTER, clients: ROSTER.length })
    incoming()

    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /keep mine/i }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByLabelText('Session link')).toBeTruthy()
  })
})
