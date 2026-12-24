// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_ORDER, STARTERS, encodeMissing } from './agentPool.js'
import App from './App.jsx'

const onlyStarters = encodeMissing(AGENT_ORDER)
const sockets = []
class FakeSocket {
  static OPEN = 1
  constructor(url) { this.url = url; this.readyState = 1; this.sent = []; sockets.push(this) }
  send(payload) { this.sent.push(JSON.parse(payload)) }
  close() { this.readyState = 3; this.onclose?.() }
}
const socket = () => sockets.at(-1)
const deliver = (payload) => act(() => { socket().onmessage({ data: JSON.stringify(payload) }) })
const sent = (type) => socket().sent.filter((message) => message.type === type)

const button = (name) => screen.getByRole('button', { name })
const cards = () => [...document.querySelectorAll('.player-card')]
const agents = () => cards().map((card) => card.querySelector('h2').textContent)
const hash = () => new URLSearchParams(window.location.hash.slice(1))
const SEEDS = ['r1', 'r2', 'r3', 'r4', 'r5']

let store
beforeEach(() => {
  sockets.length = 0
  store = new Map([['random-protocol:tour', '1']])
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) },
  })
  window.WebSocket = FakeSocket
})
afterEach(() => {
  cleanup()
  window.location.hash = ''
  delete window.WebSocket
  delete Element.prototype.animate
})

const ROSTER = [{ id: 'me', name: 'Ana', slot: 0 }, { id: 'ben', name: 'Ben', slot: 1, missing: onlyStarters }]
const STATE = { seeds: SEEDS, mode: 'swift', count: 3, names: ['', '', 'Cem', '', ''], nsfw: false }
const enterRoom = () => {
  window.location.hash = `#s=${SEEDS.join('-')}&m=swift&p=3&l=en&r=abcd1234`
  render(<App />)
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ana' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Join squad' }))
  act(() => { socket().onopen() })
  deliver({ type: 'welcome', id: 'me', slot: 0, token: 'ab' })
  deliver({ type: 'sync', state: STATE, revision: 1, clients: 2 })
  deliver({ type: 'roster', members: ROSTER, clients: 2 })
}

describe('rolling what you own', () => {
  it('rerolls a card that is out of reach once the selection is closed, and remembers it', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(button(/my agents/i))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Jett' }).disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Starters only' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(STARTERS).toContain(agents()[0])
    expect(button(/my agents/i).textContent).toContain('5/30')

    for (let roll = 0; roll < 5; roll += 1) {
      fireEvent.click(button('Roll squad'))
      expect(STARTERS).toContain(agents()[0])
    }
    cleanup()
    render(<App initialLocale="en" />)
    expect(button(/my agents/i).textContent).toContain('5/30')
  })

  it('tells the room what is missing and rolls for others what they own', () => {
    store.set('random-protocol:agents', JSON.stringify([encodeMissing(['Hush']), '', '', '', '']))
    enterRoom()
    expect(sent('hello')[0].missing).toBe(encodeMissing(['Hush']))
    for (let roll = 0; roll < 8; roll += 1) {
      fireEvent.click(button('Roll squad'))
      expect(STARTERS).toContain(agents()[1])
      expect(agents()[0]).not.toBe('Hush')
    }
  })

  it('marks an agent its player does not own and lets that card roll for free', () => {
    window.location.hash = `#s=${SEEDS.join('-')}&m=swift&p=5&l=en&w=1&u=99999`
    render(<App />)
    const first = agents()[0]
    expect(button('Reroll · Player 1').disabled).toBe(true)
    cleanup()
    store.set('random-protocol:agents', JSON.stringify([encodeMissing([first]), '', '', '', '']))
    window.location.hash = `#s=${SEEDS.join('-')}&m=swift&p=5&l=en&w=1&u=99999`
    render(<App />)
    if (STARTERS.includes(first)) return
    expect(within(cards()[0]).getByText('Not unlocked')).toBeTruthy()
    fireEvent.click(button('Reroll · Player 1'))
    expect(agents()[0]).not.toBe(first)
    expect(within(cards()[0]).queryByText('Not unlocked')).toBeNull()
  })
})

describe('a portrait that does not load', () => {
  it('leaves the page alive for the next roll', () => {
    render(<App initialLocale="en" />)
    for (const image of document.querySelectorAll('.agent-art')) fireEvent.error(image)
    fireEvent.click(button('Roll squad'))
    expect(cards()).toHaveLength(5)
  })
})

describe('house rules', () => {
  it('also hold after switching the mode or adding players', () => {
    store.set('random-protocol:agents', JSON.stringify(Array(5).fill(onlyStarters)))
    window.location.hash = `#s=${SEEDS.join('-')}&m=swift&p=2&l=en`
    render(<App />)
    fireEvent.click(button('Roll squad'))
    for (const name of ['Unrated', '5 player Squad', 'Swiftplay']) {
      fireEvent.click(button(name))
      expect(agents().every((agent) => STARTERS.includes(agent))).toBe(true)
    }
    expect(agents()).toHaveLength(5)
  })

  it('keeps difficulty and balance in the link', () => {
    render(<App initialLocale="en" />)
    const before = agents()
    fireEvent.click(button('Radiant'))
    expect(hash().get('d')).toBe('4')
    // Only the dare changes; nobody loses the agent they were looking at.
    expect(agents()).toEqual(before)
    fireEvent.click(button('Balanced squad'))
    expect(hash().get('b')).toBe('1')
    fireEvent.click(button('Roll squad'))
    expect(new Set(cards().map((card) => card.querySelector('.role-name').textContent)).size).toBe(4)
  })

  it('stops a card after its rerolls are spent and refills with the next squad roll', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Rerolls' })).getByRole('button', { name: '1' }))
    fireEvent.click(button('Reroll · Player 2'))
    const spent = button('Reroll · Player 2')
    expect(spent.disabled).toBe(true)
    expect(button('Reroll · Player 1').disabled).toBe(false)
    expect(hash().get('u')).toBe('01000')
    fireEvent.click(button('Roll squad'))
    expect(button('Reroll · Player 2').disabled).toBe(false)
    expect(hash().get('u')).toBeNull()
  })
})

describe('revealing a squad', () => {
  let animated
  beforeEach(() => {
    animated = []
    Element.prototype.animate = function record() { animated.push(this); return { finish() {} } }
  })
  const veils = () => animated.filter((node) => node.classList.contains('card-veil')).length

  it('covers every card on a squad roll and none on a single one', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(button('Reroll · Player 2'))
    expect(veils()).toBe(0)
    fireEvent.click(button('Roll squad'))
    expect(veils()).toBe(5)
  })

  it('also reveals a roll somebody else made, but not the squad found on joining', () => {
    enterRoom()
    deliver({ type: 'state', state: { ...STATE, nsfw: true }, revision: 2 })
    expect(veils()).toBe(0)
    deliver({ type: 'state', state: { ...STATE, seeds: ['o1', 'o2', 'o3', 'o4', 'o5'], roll: 'abc123' }, revision: 3 })
    expect(veils()).toBe(3)
  })

  it('lets a card be used as soon as it is open, while others are still covered', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(button('Roll squad'))
    cards().forEach((card, index) => {
      card.querySelector('.card-veil').getAnimations = () => (index === 0 ? [] : [{ finish() {} }])
    })
    fireEvent.click(button('Lock Player 1'))
    expect(button('Unlock Player 1')).toBeTruthy()
  })

  it('takes the first click as a skip and not as a press on what is underneath', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(button('Roll squad'))
    fireEvent.click(button('Lock Player 1'))
    expect(button('Lock Player 1').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button('Lock Player 1'))
    expect(button('Unlock Player 1').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('counting broken rules', () => {
  it('sends a tap for any card, shows the count of the room and takes one back', () => {
    enterRoom()
    fireEvent.click(within(cards()[2]).getByRole('button', { name: 'Rule broken · Cem' }))
    expect(sent('strike')).toEqual([{ type: 'strike', slot: 2, by: 1 }])
    expect(within(cards()[2]).queryByRole('button', { name: /take one back/i })).toBeNull()
    deliver({ type: 'match', strikes: [0, 0, 2, 0, 0], ended: false })
    expect(cards()[2].querySelector('.strike-count').textContent).toBe('2')
    fireEvent.click(within(cards()[2]).getByRole('button', { name: /take one back/i }))
    expect(sent('strike').at(-1)).toEqual({ type: 'strike', slot: 2, by: -1 })
  })

  it('offers no counter without a room', () => {
    render(<App initialLocale="en" />)
    expect(screen.queryByRole('button', { name: /rule broken/i })).toBeNull()
  })

  it('opens the report for everybody when the match ends and starts the next one from it', () => {
    enterRoom()
    deliver({ type: 'match', strikes: [0, 3, 1, 0, 0], ended: false })
    fireEvent.click(button('End match'))
    expect(sent('match')).toEqual([{ type: 'match', action: 'end' }])
    deliver({ type: 'match', strikes: [0, 3, 1, 0, 0], ended: true })

    const dialog = screen.getByRole('dialog')
    const rows = within(dialog).getAllByRole('listitem').map((row) => row.textContent)
    expect(rows[0]).toMatch(/Ben.*Biggest rule breaker.*3/)
    expect(rows[1]).toMatch(/Cem.*1/)
    expect(rows[2]).toMatch(/Ana.*Iron will.*0/)
    expect(document.activeElement).toBe(dialog)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button('Show result'))
    const before = agents()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'New match' }))
    expect(sent('match').at(-1)).toEqual({ type: 'match', action: 'new' })
    expect(agents()).not.toEqual(before)
  })

  it('hands the count back to a server that forgot it', () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 502 }))
    try {
      enterRoom()
      deliver({ type: 'match', strikes: [1, 0, 0, 0, 0], ended: false })
      act(() => { socket().close() })
      act(() => { vi.advanceTimersByTime(3000) })
      act(() => { socket().onopen() })
      deliver({ type: 'welcome', id: 'me', slot: 0, token: 'cd' })
      deliver({ type: 'empty', clients: 1 })
      deliver({ type: 'match', strikes: [0, 0, 0, 0, 0], ended: false, fresh: true })
      expect(sent('match')).toEqual([{ type: 'match', action: 'restore', strikes: [1, 0, 0, 0, 0], ended: false }])
      expect(cards()[0].querySelector('.strike-count').textContent).toBe('1')
      // A server that does remember is right, also about a match that is over.
      deliver({ type: 'match', strikes: [0, 0, 0, 0, 0], ended: false })
      expect(cards()[0].querySelector('.strike-count').textContent).toBe('0')
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})

describe('the own card on a phone', () => {
  it('folds the others in a room and unfolds one on demand', () => {
    enterRoom()
    const folded = () => cards().map((card) => card.classList.contains('card-folded'))
    expect(folded()).toEqual([false, true, true])
    expect(cards()[0].classList.contains('card-self')).toBe(true)
    fireEvent.click(within(cards()[1]).getByRole('button', { name: /show card/i }))
    expect(folded()).toEqual([false, false, true])
  })

  it('opens the card somebody gets in a trade, even if they had folded it before', () => {
    enterRoom()
    fireEvent.click(within(cards()[1]).getByRole('button', { name: /show card/i }))
    fireEvent.click(within(cards()[1]).getByRole('button', { name: /hide card/i }))
    deliver({ type: 'roster', members: [{ ...ROSTER[0], slot: 1 }, { ...ROSTER[1], slot: 0 }], clients: 2 })
    expect(cards().map((card) => card.classList.contains('card-folded'))).toEqual([true, false, true])
  })

  it('leaves every card open without a room', () => {
    render(<App initialLocale="en" />)
    expect(document.querySelector('.card-folded')).toBeNull()
  })
})
