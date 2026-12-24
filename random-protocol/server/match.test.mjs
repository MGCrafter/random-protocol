// The strike count is kept by the server: everybody taps on everybody's card,
// often at the same moment, and a count each browser kept for itself would lose
// one of two taps.
import { beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'

const PORT = 8898
const settle = () => new Promise((resolve) => setTimeout(resolve, 100))

beforeAll(async () => {
  process.env.PORT = String(PORT)
  await import('./index.mjs')
  await settle()
})

async function join(room, hello = {}, query = '') {
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}${query}`)
  const inbox = []
  socket.on('message', (raw) => inbox.push(JSON.parse(raw.toString())))
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
  const member = {
    socket,
    inbox,
    send: (payload) => socket.send(JSON.stringify(payload)),
    last: (type) => inbox.findLast((message) => message.type === type),
  }
  member.send({ type: 'hello', name: 'X', ...hello })
  await settle()
  return member
}

describe('counting broken rules', () => {
  it('adds up taps from several people at once and shows everybody the same count', async () => {
    const ana = await join('match001')
    const ben = await join('match001')
    for (let tap = 0; tap < 3; tap += 1) {
      ana.send({ type: 'strike', slot: 1, by: 1 })
      ben.send({ type: 'strike', slot: 1, by: 1 })
    }
    ben.send({ type: 'strike', slot: 0, by: 1 })
    ana.send({ type: 'strike', slot: 1, by: -1 })
    await settle()
    expect(ana.last('match')).toEqual({ type: 'match', strikes: [1, 5, 0, 0, 0], ended: false })
    expect(ben.last('match')).toEqual(ana.last('match'))
    // A card nobody in the room holds still belongs to somebody in the squad.
    ana.send({ type: 'strike', slot: 4, by: 1 })
    await settle()
    expect(ben.last('match').strikes).toEqual([1, 5, 0, 0, 1])
    // Whoever joins later has to see what already happened.
    expect((await join('match001')).last('match').strikes).toEqual([1, 5, 0, 0, 1])
  })

  it('never counts below zero and ignores anything but a single step', async () => {
    const ana = await join('match002')
    for (const payload of [{ slot: 0, by: -1 }, { slot: 0, by: 50 }, { slot: 7, by: 1 }, { slot: { toString: 1 }, by: 1 }, { slot: 1 }, {}]) {
      ana.send({ type: 'strike', ...payload })
    }
    ana.send({ type: 'strike', slot: 2, by: 1 })
    await settle()
    expect(ana.last('match').strikes).toEqual([0, 0, 1, 0, 0])
  })

  it('moves the count with the person who changes cards', async () => {
    const ana = await join('match003')
    const ben = await join('match003')
    ana.send({ type: 'strike', slot: 0, by: 1 })
    ana.send({ type: 'strike', slot: 0, by: 1 })
    ana.send({ type: 'claim', slot: 3 })
    await settle()
    expect(ben.last('match').strikes).toEqual([0, 0, 0, 2, 0])

    ben.send({ type: 'swap', action: 'request', to: ana.last('welcome').id })
    await settle()
    ana.send({ type: 'swap', action: 'accept', from: ben.last('welcome').id })
    await settle()
    expect(ben.last('match').strikes).toEqual([0, 2, 0, 0, 0])
  })

  it('shows the result to everybody at once and starts over for the next match', async () => {
    const ana = await join('match004')
    const ben = await join('match004')
    ana.send({ type: 'strike', slot: 1, by: 1 })
    ben.send({ type: 'match', action: 'end' })
    await settle()
    expect(ana.last('match')).toEqual({ type: 'match', strikes: [0, 1, 0, 0, 0], ended: true })
    ana.send({ type: 'match', action: 'new' })
    await settle()
    expect(ben.last('match')).toEqual({ type: 'match', strikes: [0, 0, 0, 0, 0], ended: false })
  })

  it('stops at the highest count instead of starting over', async () => {
    const ana = await join('match006')
    for (let tap = 0; tap < 105; tap += 1) ana.send({ type: 'strike', slot: 0, by: 1 })
    await settle()
    expect(ana.last('match').strikes[0]).toBe(99)
  })

  // Somebody who was away while the next match began still shows the last one,
  // and would clear the running count with the button in its report.
  it('tells everybody who connects where the match stands, also when it is at zero', async () => {
    const ana = await join('match007')
    ana.send({ type: 'state', state: { seeds: ['a', 'b', 'c', 'd', 'e'], mode: 'swift', count: 2, names: [] } })
    ana.send({ type: 'strike', slot: 1, by: 1 })
    ana.send({ type: 'match', action: 'end' })
    ana.send({ type: 'match', action: 'new' })
    await settle()
    expect((await join('match007')).last('match')).toEqual({ type: 'match', strikes: [0, 0, 0, 0, 0], ended: false })
  })

  it('leaves the count with the person who earned it when seats change hands', async () => {
    await join('match008', { name: 'Host' })
    const ana = await join('match008', { name: 'Ana' })
    for (let tap = 0; tap < 3; tap += 1) ana.send({ type: 'strike', slot: 1, by: 1 })
    await settle()
    ana.socket.close()
    await settle()
    const cem = await join('match008', { name: 'Cem' })
    expect(cem.last('match').strikes).toEqual([0, 0, 0, 0, 0])
    // A phone that dropped the tab comes back as a stranger with the same name.
    const again = await join('match008', { name: 'ana' })
    expect(again.last('match').strikes).toEqual([0, 0, 3, 0, 0])
  })

  it('finds the count of somebody who reloads into another free card', async () => {
    const host = await join('match009', { name: 'Host' })
    const ana = await join('match009', { name: 'Ana' })
    ana.send({ type: 'claim', slot: 3 })
    ana.send({ type: 'strike', slot: 3, by: 1 })
    await settle()
    ana.socket.close()
    await settle()
    await join('match009', { name: 'Ana' })
    expect(host.last('match').strikes).toEqual([0, 1, 0, 0, 0])
  })

  it('keeps a count that belongs to a card nobody sat behind yet', async () => {
    const host = await join('match010', { name: 'Host' })
    host.send({ type: 'strike', slot: 1, by: 1 })
    await settle()
    await join('match010', { name: 'Ana' })
    expect(host.last('match').strikes).toEqual([0, 1, 0, 0, 0])
  })

  it('takes a count back after a restart, but only into a room without one', async () => {
    const ana = await join('match005')
    expect(ana.last('match')).toEqual({ type: 'match', strikes: [0, 0, 0, 0, 0], ended: false, fresh: true })
    ana.send({ type: 'match', action: 'restore', strikes: [0, 4, 0, 0, 1], ended: true })
    await settle()
    expect(ana.last('match')).toEqual({ type: 'match', strikes: [0, 4, 0, 0, 1], ended: true })
    ana.send({ type: 'match', action: 'restore', strikes: [9, 9, 9, 9, 9] })
    ana.send({ type: 'match', action: 'restore', strikes: 'nope' })
    ana.send({ type: 'strike', slot: 0, by: 1 })
    await settle()
    expect(ana.last('match').strikes).toEqual([1, 4, 0, 0, 1])
  })
})

describe('a page from before the house rules existed', () => {
  it('does not switch them off for everybody by saying nothing about them', async () => {
    const state = { seeds: ['a', 'b', 'c', 'd', 'e'], mode: 'swift', count: 2, names: [], nsfw: false, locks: [] }
    const rules = { level: 4, balanced: true, limit: 1, used: [1, 0, 0, 0, 0], roll: 'abc' }
    const ana = await join('oldpage1')
    const old = await join('oldpage1')
    ana.send({ type: 'state', state: { ...state, ...rules } })
    await settle()
    old.send({ type: 'state', state: { ...state, locks: [true] } })
    await settle()
    expect(ana.last('state').state).toMatchObject({ ...rules, locks: [true, false, false, false, false] })
  })
})

describe('what a member has not unlocked', () => {
  it('is known to the room, follows changes and survives nonsense', async () => {
    const ana = await join('agents01', { missing: 'abc' })
    const ben = await join('agents01')
    const seen = () => ben.last('roster').members.map((member) => member.missing)
    expect(seen()).toEqual(['abc', undefined])
    ana.send({ type: 'agents', missing: 'zz9' })
    await settle()
    expect(seen()).toEqual(['zz9', undefined])
    ana.send({ type: 'agents', missing: { toString: 1 } })
    await settle()
    expect(seen()).toEqual([undefined, undefined])
  })
})
