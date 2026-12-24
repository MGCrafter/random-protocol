// Runs the server as its own process: these requests used to end that process,
// and one that dies inside the test runner would take the runner with it.
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'

const ENTRY = fileURLToPath(new URL('./index.mjs', import.meta.url))
const ROOM_STATE = { seeds: ['a1', 'b2', 'c3', 'd4', 'e5'], mode: 'swift', count: 2, names: [], nsfw: false }
const CLIENT_LIMIT = 6
const SITEMAP = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset></urlset>\n'

let child
let port
let open
let staticRoot

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer()
  probe.once('error', reject)
  probe.listen(0, () => {
    const { port: free } = probe.address()
    probe.close(() => resolve(free))
  })
})

const until = async (check, what) => {
  for (let waited = 0; waited < 3000; waited += 20) {
    const value = check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`timed out waiting for ${what}`)
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 120))

beforeEach(async () => {
  open = []
  port = await freePort()
  staticRoot = mkdtempSync(joinPath(tmpdir(), 'random-protocol-'))
  writeFileSync(joinPath(staticRoot, 'large.png'), Buffer.alloc(16 * 1024 * 1024))
  writeFileSync(joinPath(staticRoot, 'sitemap.xml'), SITEMAP)
  child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, PORT: String(port), MAX_CLIENTS_PER_IP: String(CLIENT_LIMIT), STATIC_ROOT: staticRoot },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  await new Promise((resolve) => child.stdout.once('data', resolve))
})

afterEach(() => {
  for (const socket of open) socket.terminate()
  child.kill('SIGKILL')
  rmSync(staticRoot, { recursive: true, force: true })
})

const alive = async () => (await fetch(`http://127.0.0.1:${port}/healthz`)).status === 200

/** Sends bytes fetch() would refuse to build and returns the status line. */
const raw = (text) => new Promise((resolve) => {
  const socket = connect(port, '127.0.0.1', () => socket.write(text))
  let answer = ''
  socket.on('data', (chunk) => { answer += chunk; socket.end() })
  socket.on('error', () => {})
  socket.on('close', () => resolve(answer.split('\r\n')[0]))
})

async function join(query, headers = {}) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?${query}`, { headers })
  open.push(socket)
  const inbox = []
  const member = { socket, inbox, closed: false }
  socket.on('message', (data) => inbox.push(JSON.parse(data.toString())))
  socket.on('close', () => { member.closed = true })
  await new Promise((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  socket.on('error', () => {})
  member.welcome = await until(() => inbox.find((message) => message.type === 'welcome'), 'welcome')
  member.send = (payload) => socket.send(JSON.stringify(payload))
  member.all = (type) => inbox.filter((message) => message.type === type)
  return member
}

describe('requests that used to end the process', () => {
  it('answers an unparsable request target instead of dying on it', async () => {
    expect(await raw('GET // HTTP/1.1\r\nHost: x\r\n\r\n')).toContain('400')
    expect(await raw('GET //?a=1 HTTP/1.1\r\nHost: x\r\n\r\n')).toContain('400')
    expect(await alive()).toBe(true)
  })

  it('drops a WebSocket upgrade with an unparsable target', async () => {
    await raw('GET // HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
    expect(await alive()).toBe(true)
  })

  it('drops only the sender of an oversized message', async () => {
    const ana = await join('room=crash001')
    const ben = await join('room=crash001')
    ben.socket.send('x'.repeat(9000))

    await until(() => ben.closed, 'the oversized sender to be dropped')
    expect(await alive()).toBe(true)
    expect(ana.closed).toBe(false)
  })
})

describe('the sitemap as a crawler asks for it', () => {
  // The query is how a sitemap is handed to Search Console again once Google
  // has given up on the plain address, so it must not lead anywhere else.
  it.each(['/sitemap.xml', '/sitemap.xml?v=2'])('serves %s as XML', async (path) => {
    const url = `http://127.0.0.1:${port}${path}`
    const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }
    const response = await fetch(url, { headers, redirect: 'error' })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/xml; charset=utf-8')
    expect(response.headers.get('x-robots-tag')).toBeNull()
    expect(await response.text()).toBe(SITEMAP)
    expect((await fetch(url, { method: 'HEAD', headers })).status).toBe(200)
  })
})

describe('messages that used to end the process', () => {
  // Valid JSON, but converting such an object to a number throws.
  const hostile = { toString: 1 }

  it.each([
    ['a claim', { type: 'claim', slot: hostile }],
    ['a squad size', { type: 'state', state: { ...ROOM_STATE, count: hostile } }],
  ])('survives an object where %s expects a number', async (_what, payload) => {
    const ana = await join('room=hostile1')
    ana.send(payload)
    await settle()
    expect(await alive()).toBe(true)
    expect(ana.closed).toBe(false)
  })

  it('drops a member who never reads instead of buffering for them without end', async () => {
    const ana = await join('room=backlog1')
    const silent = await join('room=backlog1')
    silent.socket.pause()
    for (let index = 0; index < 60000; index += 1) {
      ana.send({ type: 'state', state: { ...ROOM_STATE, names: Array(5).fill('x'.repeat(24)) } })
      if (index % 500 === 0) await new Promise((resolve) => setImmediate(resolve))
    }
    await until(() => ana.all('roster').at(-1).members.length === 1, 'the silent member to be dropped')
  }, 20000)
})

describe('downloads that are not finished', () => {
  it.skipIf(process.platform !== 'linux')('closes the file again', async () => {
    const openFiles = () => readdirSync(`/proc/${child.pid}/fd`).length
    await alive()
    const before = openFiles()
    for (let index = 0; index < 20; index += 1) {
      await new Promise((resolve) => {
        const socket = connect(port, '127.0.0.1', () => socket.write('GET /large.png HTTP/1.1\r\nHost: x\r\n\r\n'))
        socket.once('data', () => { socket.resetAndDestroy(); resolve() })
        socket.on('error', () => {})
      })
    }
    await settle()
    expect(openFiles() - before).toBeLessThan(5)
  })
})

describe('connection limit per address', () => {
  // The proxy appends the address it saw, so only the last entry is its word.
  const from = (address, forged = '') => ({ 'X-Forwarded-For': `${forged}${address}` })
  const refused = (query, headers) => expect(join(query, headers)).rejects.toThrow('429')

  it('refuses one address more sockets than its share and leaves others alone', async () => {
    const mine = []
    for (let index = 0; index < CLIENT_LIMIT; index += 1) mine.push(await join(`room=limit00${index}`, from('10.0.0.1')))

    await refused('room=limit100', from('10.0.0.1'))
    await refused('room=limit100', from('10.0.0.1', '203.0.113.9, '))
    await join('room=limit100', from('10.0.0.2'))

    mine[0].socket.close()
    await until(() => mine[0].closed, 'the first socket to close')
    await settle()
    await join('room=limit101', from('10.0.0.1'))
  })
})

describe('a refused upgrade', () => {
  it('does not stay open for a client that keeps its side open', async () => {
    for (let index = 0; index < CLIENT_LIMIT; index += 1) await join(`room=stays00${index}`)
    const closed = await new Promise((resolve) => {
      const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true }, () => {
        socket.write('GET /ws?room=stays100 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
          + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
      })
      const giveUp = setTimeout(() => { socket.destroy(); resolve(false) }, 1500)
      // Only a socket the server really let go of answers a write with a reset.
      const poke = setInterval(() => { if (socket.readableEnded) socket.write('still here') }, 50)
      socket.resume()
      socket.on('error', () => {})
      socket.on('close', () => { clearTimeout(giveUp); clearInterval(poke); resolve(true) })
    })
    expect(closed).toBe(true)
  })

  it('does not hit a member who comes back for their own seat', async () => {
    const members = []
    for (let index = 0; index < CLIENT_LIMIT; index += 1) members.push(await join('room=atlimit1'))
    const again = await join(`room=atlimit1&resume=${members[3].welcome.token}`)
    expect(again.welcome.slot).toBe(3)
    await expect(join(`room=atlimit1&resume=${'0'.repeat(32)}`)).rejects.toThrow('429')
  })

  it('survives a client that resets the connection it was refused on', async () => {
    for (let index = 0; index < CLIENT_LIMIT; index += 1) await join(`room=reset00${index}`)
    const upgrade = 'GET /ws?room=reset100 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'
    for (let index = 0; index < 30; index += 1) {
      await new Promise((resolve) => {
        const socket = connect(port, '127.0.0.1', () => {
          socket.write(upgrade)
          setTimeout(() => { socket.resetAndDestroy(); resolve() }, index % 4)
        })
        socket.on('error', resolve)
      })
    }
    await settle()
    expect(await alive()).toBe(true)
  })
})

describe('telling the sender where its roll landed', () => {
  // Without an answer the sender cannot know whether somebody else's roll came
  // before or after its own, and two people rolling at once end up swapped.
  it('acknowledges a state to its sender in the same order the room sees it', async () => {
    const ana = await join('room=order001')
    const ben = await join('room=order001')
    ana.send({ type: 'state', state: ROOM_STATE })
    ben.send({ type: 'state', state: { ...ROOM_STATE, mode: 'unrated' } })

    const mine = await until(() => ana.all('ack')[0], 'ack for Ana')
    const theirs = await until(() => ben.all('ack')[0], 'ack for Ben')
    expect([mine.revision, theirs.revision].sort()).toEqual([1, 2])
    expect(ana.all('state')[0].revision).toBe(theirs.revision)
    expect(ben.all('state')[0].revision).toBe(mine.revision)
  })

  it('answers a state it refuses, so the sender does not wait forever', async () => {
    const ana = await join('room=order002')
    ana.send({ type: 'state', state: { mode: 'nope' } })
    expect(await until(() => ana.all('ack')[0], 'ack')).toMatchObject({ revision: 0 })
  })
})

describe('coming back after a dropped connection', () => {
  it('hands the seat over from the connection the server still believes in', async () => {
    const ana = await join('room=resume01')
    const ben = await join('room=resume01')
    ben.send({ type: 'hello', name: 'Ben' })
    await settle()
    const again = await join(`room=resume01&resume=${ben.welcome.token}`)
    await until(() => ben.closed, 'the stale connection to be dropped')
    await settle()

    expect(again.welcome.slot).toBe(1)
    expect(again.welcome.token).toBe(ben.welcome.token)
    expect(ana.all('roster').at(-1).members).toEqual([
      { id: ana.welcome.id, name: '', slot: 0 },
      { id: again.welcome.id, name: 'Ben', slot: 1 },
    ])
    // Nobody may ever see three people: that is what grew the squad for good.
    expect(Math.max(...ana.all('roster').map((entry) => entry.members.length))).toBe(2)
  })

  it('gets a seat back even when the room is full of cards', async () => {
    const five = []
    for (let index = 0; index < 5; index += 1) five.push(await join('room=resume02'))
    const again = await join(`room=resume02&resume=${five[4].welcome.token}`)
    expect(again.welcome.slot).toBe(4)
  })

  it('returns to the card it held when that card is free, and to any free one otherwise', async () => {
    const first = await join('room=resume03&slot=2')
    expect(first.welcome.slot).toBe(2)
    expect((await join('room=resume03&slot=2')).welcome.slot).toBe(0)
    expect((await join('room=resume03&slot=99')).welcome.slot).toBe(1)
  })

  // After a restart everybody comes back to an empty room at once. Somebody who
  // was only watching must not take the card of a player who is still on the way.
  it('leaves somebody who was watching without a card', async () => {
    const watcher = await join('room=resume05&slot=none')
    const player = await join('room=resume05&slot=0')
    expect(watcher.welcome.slot).toBeNull()
    expect(player.welcome.slot).toBe(0)
  })

  it('ignores a token nobody in the room holds and never shows one to others', async () => {
    const ana = await join('room=resume04')
    const cem = await join(`room=resume04&resume=${'0'.repeat(32)}`)
    await settle()
    expect(ana.closed).toBe(false)
    expect(cem.welcome.slot).toBe(1)
    expect(JSON.stringify(cem.all('roster'))).not.toContain(ana.welcome.token)
  })
})
