// Serves the built app and the live-room WebSocket from a single Node process.
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { WebSocketServer } from 'ws'
import {
  MAX_SLOTS, sanitizeLiveState, sanitizeMemberName, sanitizeMissing, sanitizeSlot, sanitizeStrikes,
} from '../src/liveState.js'

const PORT = Number.parseInt(process.env.PORT ?? '8787', 10)
const ROOT = process.env.STATIC_ROOT
  ? resolve(process.env.STATIC_ROOT)
  : resolve(fileURLToPath(new URL('../dist', import.meta.url)))

const MAX_ROOMS = 5000
const MAX_CLIENTS_PER_ROOM = 25
// One open socket is enough to hold a room, so without a share per address a
// single visitor could occupy every room there is. Generous on purpose: a LAN
// party or a dorm sits behind one address too.
const MAX_CLIENTS_PER_IP = Number.parseInt(process.env.MAX_CLIENTS_PER_IP, 10) || 50
const MAX_MESSAGE_BYTES = 8 * 1024
// What may queue up for a member whose connection takes nothing any more. A
// whole squad is a few hundred bytes, so this is far past merely being slow.
const MAX_BACKLOG_BYTES = 1024 * 1024
const HEARTBEAT_MS = 30000
// A swap request nobody answered is not a request any more. Long enough that
// somebody can finish a round before deciding, short enough that a forgotten
// one does not fire hours later.
const SWAP_TIMEOUT_MS = 120000

// Plausible lives on its own host, and every adblock list knows that host by
// name. Proxying the two endpoints through this origin keeps the requests
// first party, which is the difference between counting a Valorant audience
// and counting the half of it that runs no blocker.
// .trim() because CapRover's env editor keeps trailing whitespace, which fetch
// then refuses to parse as a URL.
const PLAUSIBLE_URL = (process.env.PLAUSIBLE_URL ?? '').trim().replace(/\/+$/, '')
// Matches script.js and its variants (script.tagged-events.js, .outbound-links.js, ...).
const PLAUSIBLE_SCRIPT = /^\/js\/script(?:\.[a-z-]+)*\.js$/
const PLAUSIBLE_TIMEOUT_MS = 10000

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
}

async function resolveFile(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const relative = normalize(decoded).replace(/^(\.\.[/\\])+/, '')
  const candidate = join(ROOT, relative)
  if (!candidate.startsWith(ROOT)) return null
  try {
    const stats = await stat(candidate)
    if (stats.isFile()) return candidate
    if (stats.isDirectory()) return resolveFile(join(relative, 'index.html'))
  } catch {
    return null
  }
  return null
}

const CANONICAL_REDIRECTS = new Map([
  ['/index.html', '/'],
  ['/de', '/de/'],
  ['/de/index.html', '/de/'],
])

/**
 * Build output under /assets/ carries a content hash, so it can be cached hard.
 * The files copied verbatim out of public/ (og.png, favicon.svg) keep their
 * names across deploys and get a day — long enough that a social scrape does
 * not refetch 84 kB every time, short enough to replace within a day.
 * HTML, robots.txt and sitemap.xml must stay revalidated.
 */
function cacheFor(pathname) {
  if (pathname.startsWith('/assets/')) return 'public, max-age=604800'
  if (/\.(png|jpg|webp|svg|ico|woff2)$/i.test(pathname)) return 'public, max-age=86400'
  return 'no-cache'
}

function sendFile(response, filePath, cacheControl) {
  response.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
    'Cache-Control': cacheControl,
  })
  // Unlike pipe(), this closes the file when the visitor leaves halfway, and
  // takes in a failing read that would otherwise end the process.
  pipeline(createReadStream(filePath), response, () => {})
}

function clientIp(request) {
  // CapRover's nginx sits in front, so the socket address is always the proxy.
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim()
  return request.socket.remoteAddress ?? ''
}

/**
 * The address a limit may be charged to. Proxies append to X-Forwarded-For, so
 * everything before the last entry is whatever the client chose to send.
 */
function limitedIp(request) {
  const forwarded = request.headers['x-forwarded-for']
  return (typeof forwarded === 'string' && forwarded.split(',').at(-1).trim())
    || (request.socket.remoteAddress ?? '')
}

/** null for a request target like `//`, which the URL parser throws on. */
function parseTarget(request) {
  try {
    return new URL(request.url, 'http://localhost')
  } catch {
    return null
  }
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        request.destroy()
        reject(new Error('body too large'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })
}

async function proxyToPlausible(request, response, pathname) {
  if (!PLAUSIBLE_URL) {
    // Silent success would hide a missing env var behind a green dashboard
    // that simply stays empty forever.
    console.warn('PLAUSIBLE_URL is not set - analytics request dropped')
    response.writeHead(503, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' })
    response.end('analytics not configured\n')
    return
  }

  const isEvent = pathname === '/api/event'
  const headers = { 'User-Agent': request.headers['user-agent'] ?? '' }
  let body

  if (isEvent) {
    // Without this every visitor arrives as the container's own address:
    // one country, one visitor, forever.
    headers['X-Forwarded-For'] = clientIp(request)
    headers['Content-Type'] = request.headers['content-type'] ?? 'application/json'
    try {
      body = await readBody(request, MAX_MESSAGE_BYTES)
    } catch {
      response.writeHead(413, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' })
      response.end('payload too large\n')
      return
    }
  }

  try {
    const upstream = await fetch(`${PLAUSIBLE_URL}${pathname}`, {
      method: isEvent ? 'POST' : 'GET',
      headers,
      body,
      signal: AbortSignal.timeout(PLAUSIBLE_TIMEOUT_MS),
    })
    const payload = Buffer.from(await upstream.arrayBuffer())
    response.writeHead(upstream.status, {
      ...SECURITY_HEADERS,
      'Content-Type': upstream.headers.get('content-type') ?? 'text/plain',
      'Cache-Control': isEvent ? 'no-store' : 'public, max-age=3600',
    })
    response.end(payload)
  } catch (error) {
    // Analytics must never take the page down with it.
    console.warn(`plausible proxy failed for ${pathname}: ${error.message}`)
    response.writeHead(502, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' })
    response.end('analytics upstream unavailable\n')
  }
}

const httpServer = createServer(async (request, response) => {
  const target = parseTarget(request)
  if (!target) {
    response.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' })
    response.end('bad request\n')
    return
  }
  const { pathname, search } = target

  if (pathname === '/healthz') {
    response.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' })
    response.end('ok\n')
    return
  }

  // A plain GET on /ws means the request lost its Upgrade header on the way
  // here — almost always a reverse proxy that does not forward WebSockets.
  // Answering with the SPA shell would hide that behind a useless 200, so say
  // it plainly instead. The client probes this to explain the failure.
  if (pathname === '/ws') {
    response.writeHead(426, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain',
      'X-Websocket-Endpoint': 'live',
      Upgrade: 'websocket',
      Connection: 'Upgrade',
    })
    response.end('This endpoint only speaks WebSocket. The Upgrade header never arrived — check that your reverse proxy forwards WebSocket connections.\n')
    return
  }

  if (PLAUSIBLE_SCRIPT.test(pathname) || pathname === '/api/event') {
    await proxyToPlausible(request, response, pathname)
    return
  }

  // One canonical spelling per page. These all render the same bytes, so
  // answering 200 on each would hand a crawler three URLs for two pages.
  const redirect = CANONICAL_REDIRECTS.get(pathname)
  if (redirect) {
    response.writeHead(301, { ...SECURITY_HEADERS, Location: `${redirect}${search}` })
    response.end()
    return
  }

  const filePath = await resolveFile(pathname)
  if (filePath) {
    sendFile(response, filePath, cacheFor(pathname))
    return
  }

  // Every route this app has is a prerendered file on disk, so there is no
  // shell to fall back to: anything that did not resolve above does not exist.
  // The SPA fallback that used to live here answered 200 with the English shell
  // for any extensionless typo, which Search Console reports as a soft 404 and
  // which makes an unbounded set of junk URLs look indexable.
  response.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' })
  response.end('not found\n')
})

/**
 * roomId -> { state, revision, sockets:Set, members:Map<socket, member>,
 *             swaps:Map<requesterId, { to, at }>, strikes:number[], ended,
 *             touched, holders:string[], kept:Map<name, strikes> }
 * member -> { id, token, name, slot, missing, greeted }
 *
 * Swaps live here rather than on the clients because the server owns who sits
 * where. Two people accepting at the same moment must not both win.
 */
const rooms = new Map()
/** address -> open sockets */
const clientsPerIp = new Map()
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })

/**
 * Everything the server says goes through here. ws buffers without a limit for
 * a socket that never reads, so one that fell this far behind is let go of.
 */
function send(socket, payload) {
  if (socket.readyState !== socket.OPEN) return
  if (socket.bufferedAmount > MAX_BACKLOG_BYTES) socket.terminate()
  else socket.send(typeof payload === 'string' ? payload : JSON.stringify(payload))
}

function broadcast(room, payload, except) {
  const message = JSON.stringify(payload)
  for (const socket of room.sockets) {
    if (socket !== except) send(socket, message)
  }
}

function memberById(room, id) {
  if (typeof id !== 'string' || !id) return null
  for (const [socket, member] of room.members) {
    if (member.id === id) return { socket, member }
  }
  return null
}

/** Everything this member was part of, in either direction. */
function dropSwaps(room, id) {
  for (const [requester, request] of room.swaps) {
    if (requester !== id && request.to !== id) continue
    room.swaps.delete(requester)
    // Both browsers must clear their pending UI, including the member who
    // changed seats. A request names two cards; moving either invalidates it.
    for (const [recipient, from] of [[requester, request.to], [request.to, requester]]) {
      const other = memberById(room, recipient)
      if (other) send(other.socket, { type: 'swap', action: 'cancelled', from })
    }
  }
}

/** The live request between these two, if it has not gone stale. */
function pendingSwap(room, requesterId, targetId) {
  const request = room.swaps.get(requesterId)
  if (!request || request.to !== targetId) return null
  if (Date.now() - request.at > SWAP_TIMEOUT_MS) {
    dropSwaps(room, requesterId)
    return null
  }
  return request
}

function rosterOf(room) {
  return [...room.members.values()].map(({ id, name, slot, missing }) => ({ id, name, slot, ...(missing && { missing }) }))
}

function announceRoster(room) {
  broadcast(room, { type: 'roster', members: rosterOf(room), clients: room.sockets.size })
}

/** `fresh` tells a member who lived through a restart that this room forgot. */
const matchOf = (room, fresh = false) => ({ type: 'match', strikes: room.strikes, ended: room.ended, ...(fresh && { fresh }) })

/** Strikes belong to the person, so they change cards together with them. */
function tradeStrikes(room, a, b) {
  if (a === null || b === null) return
  for (const list of [room.holders, room.strikes]) [list[a], list[b]] = [list[b], list[a]]
  if (room.strikes[a] !== room.strikes[b]) broadcast(room, matchOf(room))
}

/**
 * Sorts out whose strikes lie on the card somebody just got. A person is known
 * by name here and not by token: a phone that dropped the tab in the background
 * comes back with an empty memory, but with the same name filled in. Strikes on
 * a card nobody ever sat behind stay, they were meant for whoever plays it.
 */
function greet(room, member) {
  const { slot } = member
  const name = member.name.toLowerCase()
  if (slot === null || !name) return
  const before = String(room.strikes)
  if (room.holders[slot] && room.holders[slot] !== name) {
    if (room.strikes[slot]) room.kept.set(room.holders[slot], room.strikes[slot])
    room.strikes[slot] = 0
  }
  const seated = new Set([...room.members.values()].map((other) => other.slot))
  const old = room.holders.findIndex((holder, card) => holder === name && !seated.has(card))
  const owed = (room.kept.get(name) ?? 0) + (old >= 0 ? room.strikes[old] : 0)
  room.kept.delete(name)
  if (old >= 0) {
    room.strikes[old] = 0
    room.holders[old] = ''
  }
  room.strikes[slot] = Math.min(99, room.strikes[slot] + owed)
  room.holders[slot] = name
  if (String(room.strikes) !== before) broadcast(room, matchOf(room))
}

/**
 * Whoever arrives next takes the lowest card nobody holds, so joining a room is
 * the whole act of claiming a card. Past the fifth member there is nothing left
 * to hand out and the socket watches without a card of its own. Somebody coming
 * back names the card they held and gets that one while it is still free.
 */
function freeSlot(room, preferred = null) {
  const taken = new Set([...room.members.values()].map((member) => member.slot))
  if (preferred !== null && !taken.has(preferred)) return preferred
  for (let slot = 0; slot < MAX_SLOTS; slot += 1) {
    if (!taken.has(slot)) return slot
  }
  return null
}

function findSeat(room, token) {
  if (!room || !token) return null
  for (const [socket, member] of room.members) {
    if (member.token === token) return { socket, member }
  }
  return null
}

/**
 * A connection that died without a goodbye stays in the room until the
 * heartbeat gives up on it. Its owner is back long before that, and would find
 * their own ghost sitting on their card. The token proves the seat is theirs,
 * so the old connection leaves here instead — before anybody is told, because
 * a roster with both of them in it makes every client grow the squad.
 */
function releaseSeat(room, token) {
  const seat = findSeat(room, token)
  if (!seat) return null
  dropSwaps(room, seat.member.id)
  room.members.delete(seat.socket)
  room.sockets.delete(seat.socket)
  seat.socket.terminate()
  return seat.member
}

/**
 * Trading cards is trading seats: the squad on screen never changes, only who
 * sits behind which card. That keeps a swap free of the roll entirely — no
 * seeds move, no reroll, and everybody else sees nothing but two names trade
 * places.
 *
 * Both halves need a card to trade. Somebody watching without one has nothing
 * to offer, and letting them "swap" would silently evict a player.
 */
function handleSwap(room, socket, member, payload) {
  const reply = (body) => send(socket, { type: 'swap', ...body })

  if (payload.action === 'request') {
    const target = memberById(room, payload.to)
    if (!target || target.member.id === member.id) return
    if (member.slot === null || target.member.slot === null) {
      reply({ action: 'refused', reason: 'no-card' })
      return
    }
    // One offer at a time: asking somebody else withdraws the previous ask.
    dropSwaps(room, member.id)
    dropSwaps(room, target.member.id)
    room.swaps.set(member.id, { to: target.member.id, at: Date.now() })
    send(target.socket, {
      type: 'swap', action: 'incoming', from: member.id, name: member.name, slot: member.slot,
    })
    return
  }

  if (payload.action === 'cancel') {
    dropSwaps(room, member.id)
    return
  }

  if (payload.action === 'decline') {
    if (!pendingSwap(room, payload.from, member.id)) return
    room.swaps.delete(payload.from)
    const requester = memberById(room, payload.from)
    if (requester) send(requester.socket, { type: 'swap', action: 'declined', by: member.id, name: member.name })
    return
  }

  if (payload.action !== 'accept') return
  if (!pendingSwap(room, payload.from, member.id)) return

  const requester = memberById(room, payload.from)
  room.swaps.delete(payload.from)
  // The requester may have dropped their card, or left, between asking and now.
  if (!requester || requester.member.slot === null || member.slot === null) {
    reply({ action: 'refused', reason: 'gone' })
    return
  }

  dropSwaps(room, member.id)
  dropSwaps(room, requester.member.id)

  const mine = member.slot
  member.slot = requester.member.slot
  requester.member.slot = mine

  send(requester.socket, {
    type: 'swap', action: 'done', with: member.id, name: member.name, slot: requester.member.slot,
  })
  reply({ action: 'done', with: requester.member.id, name: requester.member.name, slot: member.slot })
  tradeStrikes(room, member.slot, requester.member.slot)
  announceRoster(room)
}

function handleStrike(room, payload) {
  const slot = sanitizeSlot(payload.slot)
  if (slot === null || Math.abs(payload.by) !== 1 || typeof payload.by !== 'number') return
  const strikes = sanitizeStrikes(room.strikes.map((count, index) => (index === slot ? Math.min(99, Math.max(0, count + payload.by)) : count)))
  if (strikes[slot] === room.strikes[slot]) return
  room.strikes = strikes
  room.touched = true
  broadcast(room, matchOf(room))
}

function handleMatch(room, payload) {
  if (payload.action === 'end') room.ended = true
  else if (payload.action === 'new') {
    Object.assign(room, { strikes: sanitizeStrikes(), ended: false })
    room.kept.clear()
  } else if (payload.action === 'restore') {
    // Everybody who lived through a restart offers the match they remember.
    // The first one fills the gap; after that the room knows better.
    if (room.touched) return
    Object.assign(room, { strikes: sanitizeStrikes(payload.strikes), ended: payload.ended === true })
  } else return
  room.touched = true
  broadcast(room, matchOf(room))
}

httpServer.on('upgrade', (request, socket, head) => {
  // Node hands the bare socket over with nobody listening for its errors, and
  // a client that hangs up on a refusal raises one.
  socket.on('error', () => socket.destroy())
  const target = parseTarget(request)
  const roomId = target?.searchParams.get('room') ?? ''

  if (target?.pathname !== '/ws' || !/^[a-z0-9]{4,12}$/.test(roomId)) {
    socket.destroy()
    return
  }
  if (!rooms.has(roomId) && rooms.size >= MAX_ROOMS) {
    socket.destroy()
    return
  }
  // Taking over the own seat replaces a connection, it does not add one.
  const returning = findSeat(rooms.get(roomId), target.searchParams.get('resume'))
  if (!returning && (clientsPerIp.get(limitedIp(request)) ?? 0) >= MAX_CLIENTS_PER_IP) {
    // end() alone waits for the client to close its half, which it may never do.
    socket.once('finish', () => socket.destroy())
    socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    return
  }
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request, roomId, target.searchParams))
})

wss.on('connection', (socket, request, roomId, query) => {
  // ws reports an oversized or malformed frame as an 'error' event, and an
  // 'error' nobody listens for ends the process — every room with it.
  socket.on('error', () => socket.terminate())

  const ip = limitedIp(request)
  clientsPerIp.set(ip, (clientsPerIp.get(ip) ?? 0) + 1)
  socket.on('close', () => {
    const left = clientsPerIp.get(ip) - 1
    if (left > 0) clientsPerIp.set(ip, left)
    else clientsPerIp.delete(ip)
  })

  const room = rooms.get(roomId)
    ?? {
      state: null, revision: 0, sockets: new Set(), members: new Map(), swaps: new Map(),
      strikes: sanitizeStrikes(), ended: false, touched: false, holders: Array(MAX_SLOTS).fill(''), kept: new Map(),
    }
  rooms.set(roomId, room)

  const previous = releaseSeat(room, query.get('resume'))
  // 'none' is somebody who was watching. Counted as a newcomer they would get
  // the card of a player who is still on the way back.
  const wanted = query.get('slot')
  if (room.sockets.size >= MAX_CLIENTS_PER_ROOM) {
    socket.close(1013, 'room full')
    return
  }

  room.sockets.add(socket)
  const member = {
    id: randomBytes(8).toString('hex'),
    // Kept across reconnects: were it renewed, a welcome that never arrived
    // would leave its owner holding a token for nothing.
    token: previous?.token ?? randomBytes(16).toString('hex'),
    name: previous?.name ?? '',
    missing: previous?.missing ?? '',
    greeted: Boolean(previous),
    slot: previous ? previous.slot : wanted === 'none' ? null : freeSlot(room, sanitizeSlot(wanted)),
  }
  room.members.set(socket, member)
  socket.isAlive = true
  socket.on('pong', () => { socket.isAlive = true })

  // The client cannot tell which card is its own without knowing which member
  // in the roster it is, and only the server can answer that.
  send(socket, { type: 'welcome', id: member.id, slot: member.slot, token: member.token })
  send(socket, room.state
    ? { type: 'sync', state: room.state, revision: room.revision, clients: room.sockets.size }
    : { type: 'empty', clients: room.sockets.size })
  send(socket, matchOf(room, !room.touched))
  announceRoster(room)

  const receive = (raw) => {
    let payload
    try {
      payload = JSON.parse(raw.toString())
    } catch {
      return
    }

    if (payload?.type === 'hello' || payload?.type === 'rename') {
      const name = sanitizeMemberName(payload.name)
      const missing = payload.type === 'hello' ? sanitizeMissing(payload.missing) : member.missing
      const known = member.greeted
      if (payload.type === 'hello') member.greeted = true
      if (name === member.name && missing === member.missing) return
      Object.assign(member, { name, missing })
      if (!known && payload.type === 'hello') greet(room, member)
      else if (member.slot !== null) room.holders[member.slot] = name.toLowerCase()
      announceRoster(room)
      return
    }

    if (payload?.type === 'agents') {
      const missing = sanitizeMissing(payload.missing)
      if (missing === member.missing) return
      member.missing = missing
      announceRoster(room)
      return
    }

    if (payload?.type === 'claim') {
      const wanted = sanitizeSlot(payload.slot)
      // An out-of-range slot is a broken client, not a request to give up the
      // card this member already holds, so only an explicit null releases one.
      if (wanted === null && payload.slot !== null) return
      // A card somebody else holds is not up for grabs.
      if (wanted !== null && [...room.members].some(([other, entry]) => other !== socket && entry.slot === wanted)) return
      if (member.slot === wanted) return
      dropSwaps(room, member.id)
      tradeStrikes(room, member.slot, wanted)
      member.slot = wanted
      announceRoster(room)
      return
    }

    if (payload?.type === 'swap') {
      handleSwap(room, socket, member, payload)
      return
    }

    if (payload?.type === 'strike') {
      handleStrike(room, payload)
      return
    }

    if (payload?.type === 'match') {
      handleMatch(room, payload)
      return
    }

    if (payload?.type !== 'state') return

    // The sender is told too: only the order in which the room took things in
    // says whose roll replaced whose, and that order is known here alone.
    // A page still open from before a rule existed does not mention it. Reading
    // that as "off" would switch it off for the whole room.
    const { level, balanced, limit, used, roll } = room.state ?? {}
    const state = sanitizeLiveState({ level, balanced, limit, used, roll, ...payload.state })
    if (state) {
      room.state = state
      room.revision += 1
      broadcast(room, { type: 'state', state, revision: room.revision }, socket)
    }
    send(socket, { type: 'ack', revision: room.revision })
  }

  // What arrives here was written by strangers. Should one of them find a value
  // nobody thought of, it costs them their connection and not everybody theirs.
  socket.on('message', (raw) => {
    try {
      receive(raw)
    } catch (error) {
      console.error(`message handler failed: ${error.message}`)
      socket.terminate()
    }
  })

  socket.on('close', () => {
    // Already gone if its owner came back and took the seat with them.
    if (!room.members.has(socket)) return
    dropSwaps(room, member.id)
    room.sockets.delete(socket)
    room.members.delete(socket)
    if (room.sockets.size === 0) rooms.delete(roomId)
    else announceRoster(room)
  })
})

const heartbeat = setInterval(() => {
  for (const room of rooms.values()) {
    for (const [requester, request] of room.swaps) {
      if (Date.now() - request.at > SWAP_TIMEOUT_MS) dropSwaps(room, requester)
    }
  }
  for (const socket of wss.clients) {
    if (!socket.isAlive) {
      socket.terminate()
      continue
    }
    socket.isAlive = false
    socket.ping()
  }
}, HEARTBEAT_MS)
heartbeat.unref()

httpServer.listen(PORT, () => {
  console.log(`Random Protocol listening on :${PORT} (static root ${ROOT})`)
})

// The container runs this as PID 1, where the kernel installs no default signal
// handlers. Without these the process ignores SIGTERM and every redeploy waits
// out Docker's ten second timeout before the container is killed outright.
let shuttingDown = false
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`${signal} received, shutting down`)

    clearInterval(heartbeat)
    for (const socket of wss.clients) socket.close(1001, 'server shutting down')
    wss.close()
    httpServer.close(() => process.exit(0))

    // A hung keep-alive connection must not hold the deploy hostage.
    setTimeout(() => process.exit(0), 3000).unref()
  })
}
