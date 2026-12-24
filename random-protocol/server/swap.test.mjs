// Drives the real server over real WebSockets: the swap is decided here, not
// in the browser, so this is the only place the rules can actually be checked.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'

const PORT = 8899
const ROOM_STATE = { seeds: ['a1', 'b2', 'c3', 'd4', 'e5'], mode: 'swift', count: 3, names: [], nsfw: false }

let server

beforeAll(async () => {
  process.env.PORT = String(PORT)
  server = await import('./index.mjs')
  await new Promise((resolve) => setTimeout(resolve, 200))
})

afterAll(() => server?.default?.close?.())

/** One member in a room, with every message it received kept for inspection. */
async function join(room, name) {
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}`)
  const inbox = []
  socket.on('message', (raw) => inbox.push(JSON.parse(raw.toString())))
  await new Promise((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  socket.send(JSON.stringify({ type: 'hello', name }))
  const member = {
    socket,
    inbox,
    name,
    send: (payload) => socket.send(JSON.stringify(payload)),
    /** The most recent message of a kind, or undefined. */
    last: (type, action) => [...inbox].reverse().find(
      (message) => message.type === type && (!action || message.action === action),
    ),
    slot: () => member.last('roster')?.members.find((entry) => entry.name === name)?.slot,
  }
  await settle()
  member.id = inbox.find((message) => message.type === 'welcome')?.id
  return member
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 120))

describe('trading cards in a live room', () => {
  it('moves the two members and leaves the squad alone', async () => {
    const ana = await join('swap0001', 'Ana')
    ana.send({ type: 'state', state: ROOM_STATE })
    const ben = await join('swap0001', 'Ben')
    await settle()

    expect(ana.slot()).toBe(0)
    expect(ben.slot()).toBe(1)

    ben.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()
    expect(ana.last('swap', 'incoming')).toMatchObject({ from: ben.id, name: 'Ben', slot: 1 })

    const squadTraffic = () => [...ana.inbox, ...ben.inbox]
      .filter((message) => message.type === 'state' || message.type === 'sync').length
    const before = squadTraffic()

    ana.send({ type: 'swap', action: 'accept', from: ben.id })
    await settle()

    expect(ana.slot()).toBe(1)
    expect(ben.slot()).toBe(0)
    // Both are told, by name and by seat, what they now hold.
    expect(ana.last('swap', 'done')).toMatchObject({ with: ben.id, name: 'Ben', slot: 1 })
    expect(ben.last('swap', 'done')).toMatchObject({ with: ana.id, name: 'Ana', slot: 0 })
    // And the roll itself never moved: a swap sends no squad state at all.
    expect(squadTraffic()).toBe(before)

    ana.socket.close()
    ben.socket.close()
  })

  it('tells the asker when the answer is no, and moves nobody', async () => {
    const ana = await join('swap0002', 'Ana')
    const ben = await join('swap0002', 'Ben')
    await settle()

    ben.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()
    ana.send({ type: 'swap', action: 'decline', from: ben.id })
    await settle()

    expect(ben.last('swap', 'declined')).toMatchObject({ by: ana.id, name: 'Ana' })
    expect(ana.slot()).toBe(0)
    expect(ben.slot()).toBe(1)

    ana.socket.close()
    ben.socket.close()
  })

  // Without a pending request on record, "accept" is just a message asking the
  // server to move somebody — which is exactly what nobody may do unasked.
  it('refuses an accept that answers no request', async () => {
    const ana = await join('swap0003', 'Ana')
    const ben = await join('swap0003', 'Ben')
    await settle()

    ana.send({ type: 'swap', action: 'accept', from: ben.id })
    await settle()

    expect(ana.slot()).toBe(0)
    expect(ben.slot()).toBe(1)

    ana.socket.close()
    ben.socket.close()
  })

  it('withdraws the offer when the asker leaves', async () => {
    const ana = await join('swap0004', 'Ana')
    const ben = await join('swap0004', 'Ben')
    await settle()

    ben.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()
    ben.socket.close()
    await settle()

    expect(ana.last('swap', 'cancelled')).toBeTruthy()
    // And the dead request cannot be accepted after the fact.
    ana.send({ type: 'swap', action: 'accept', from: ben.id })
    await settle()
    expect(ana.slot()).toBe(0)

    ana.socket.close()
  })

  // A sixth person in a five-card room is watching, not playing. Trading with
  // them would take a card off the table and hand back nothing.
  it('refuses a trade with somebody who holds no card', async () => {
    const room = 'swap0005'
    const seated = []
    for (const name of ['A', 'B', 'C', 'D', 'E']) seated.push(await join(room, name))
    const watcher = await join(room, 'Zoe')
    await settle()

    expect(watcher.slot()).toBeNull()

    watcher.send({ type: 'swap', action: 'request', to: seated[0].id })
    await settle()

    expect(watcher.last('swap', 'refused')).toMatchObject({ reason: 'no-card' })
    expect(seated[0].last('swap', 'incoming')).toBeUndefined()
    expect(seated[0].slot()).toBe(0)

    for (const member of [...seated, watcher]) member.socket.close()
  })

  it('drops the first ask when the same member asks somebody else', async () => {
    const room = 'swap0006'
    const ana = await join(room, 'Ana')
    const ben = await join(room, 'Ben')
    const cem = await join(room, 'Cem')
    await settle()

    cem.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()
    cem.send({ type: 'swap', action: 'request', to: ben.id })
    await settle()

    expect(ana.last('swap', 'cancelled')).toBeTruthy()
    expect(ben.last('swap', 'incoming')).toBeTruthy()

    // The withdrawn one is dead even if the first person still answers it.
    ana.send({ type: 'swap', action: 'accept', from: cem.id })
    await settle()
    expect(ana.slot()).toBe(0)
    expect(cem.slot()).toBe(2)

    for (const member of [ana, ben, cem]) member.socket.close()
  })

  it('withdraws both sides of an offer when either member claims a different card', async () => {
    const ana = await join('swap0007', 'Ana')
    const ben = await join('swap0007', 'Ben')
    ben.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()

    ben.send({ type: 'claim', slot: 2 })
    await settle()
    expect(ana.last('swap', 'cancelled')).toMatchObject({ from: ben.id })
    expect(ben.last('swap', 'cancelled')).toMatchObject({ from: ana.id })

    ana.send({ type: 'swap', action: 'accept', from: ben.id })
    await settle()
    expect(ana.slot()).toBe(0)
    expect(ben.slot()).toBe(2)
    ana.socket.close()
    ben.socket.close()
  })

  it('withdraws the previous offer when a second person asks for the same card', async () => {
    const ana = await join('swap0008', 'Ana')
    const ben = await join('swap0008', 'Ben')
    const cem = await join('swap0008', 'Cem')
    ben.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()
    cem.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()

    expect(ben.last('swap', 'cancelled')).toMatchObject({ from: ana.id })
    expect(ana.last('swap', 'incoming')).toMatchObject({ from: cem.id })
    // A reply from the dismissed dialog must not trade the card behind the new one.
    ana.send({ type: 'swap', action: 'accept', from: ben.id })
    await settle()
    expect(ana.slot()).toBe(0)
    expect(ben.slot()).toBe(1)
    for (const member of [ana, ben, cem]) member.socket.close()
  })

  it('clears both pending indicators when an expired offer is answered', async () => {
    const ana = await join('swap0009', 'Ana')
    const ben = await join('swap0009', 'Ben')
    ben.send({ type: 'swap', action: 'request', to: ana.id })
    await settle()
    const now = Date.now()
    const time = vi.spyOn(Date, 'now').mockReturnValue(now + 121000)
    try {
      ana.send({ type: 'swap', action: 'accept', from: ben.id })
      await settle()
      expect(ana.last('swap', 'cancelled')).toMatchObject({ from: ben.id })
      expect(ben.last('swap', 'cancelled')).toMatchObject({ from: ana.id })
      expect(ana.slot()).toBe(0)
      expect(ben.slot()).toBe(1)
    } finally {
      time.mockRestore()
      ana.socket.close()
      ben.socket.close()
    }
  })
})

describe('serving website URLs', () => {
  it('rejects malformed percent encoding without taking down the server', async () => {
    const broken = await fetch(`http://127.0.0.1:${PORT}/%ZZ`)
    expect(broken.status).toBe(404)
    const health = await fetch(`http://127.0.0.1:${PORT}/healthz`)
    expect(health.status).toBe(200)
    expect(await health.text()).toBe('ok\n')
  })
})
