// Serves the built app and the live-room WebSocket from a single Node process.
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { MAX_SLOTS, sanitizeLiveState, sanitizeMemberName, sanitizeSlot } from '../src/liveState.js'

const PORT = Number.parseInt(process.env.PORT ?? '8787', 10)
const ROOT = process.env.STATIC_ROOT
  ? resolve(process.env.STATIC_ROOT)
  : resolve(fileURLToPath(new URL('../dist', import.meta.url)))

const MAX_ROOMS = 5000
const MAX_CLIENTS_PER_ROOM = 25
const MAX_MESSAGE_BYTES = 8 * 1024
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
  createReadStream(filePath).pipe(response)
}

function clientIp(request) {
  // CapRover's nginx sits in front, so the socket address is always the proxy.
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim()
  return request.socket.remoteAddress ?? ''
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
  const { pathname } = new URL(request.url, 'http://localhost')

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
    const { search } = new URL(request.url, 'http://localhost')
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
 *             swaps:Map<requesterId, { to, at }> }
 *
 * Swaps live here rather than on the clients because the server owns who sits
 * where. Two people accepting at the same moment must not both win.
 */
const rooms = new Map()
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })

function broadcast(room, payload, except) {
  const message = JSON.stringify(payload)
  for (const socket of room.sockets) {
    if (socket !== except && socket.readyState === socket.OPEN) socket.send(message)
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
      if (other?.socket.readyState === other?.socket.OPEN) {
        other.socket.send(JSON.stringify({ type: 'swap', action: 'cancelled', from }))
      }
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
  return [...room.members.values()].map(({ id, name, slot }) => ({ id, name, slot }))
}

function announceRoster(room) {
  broadcast(room, { type: 'roster', members: rosterOf(room), clients: room.sockets.size })
}

/**
 * Whoever arrives next takes the lowest card nobody holds, so joining a room is
 * the whole act of claiming a card. Past the fifth member there is nothing left
 * to hand out and the socket watches without a card of its own.
 */
function freeSlot(room, except) {
  const taken = new Set()
  for (const [socket, member] of room.members) {
    if (socket !== except && member.slot !== null) taken.add(member.slot)
  }
  for (let slot = 0; slot < MAX_SLOTS; slot += 1) {
    if (!taken.has(slot)) return slot
  }
  return null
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
  const reply = (body) => socket.send(JSON.stringify({ type: 'swap', ...body }))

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
    target.socket.send(JSON.stringify({
      type: 'swap', action: 'incoming', from: member.id, name: member.name, slot: member.slot,
    }))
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
    requester?.socket.send(JSON.stringify({
      type: 'swap', action: 'declined', by: member.id, name: member.name,
    }))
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

  requester.socket.send(JSON.stringify({
    type: 'swap', action: 'done', with: member.id, name: member.name, slot: requester.member.slot,
  }))
  reply({ action: 'done', with: requester.member.id, name: requester.member.name, slot: member.slot })
  announceRoster(room)
}

httpServer.on('upgrade', (request, socket, head) => {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost')
  const roomId = searchParams.get('room') ?? ''

  if (pathname !== '/ws' || !/^[a-z0-9]{4,12}$/.test(roomId)) {
    socket.destroy()
    return
  }
  if (!rooms.has(roomId) && rooms.size >= MAX_ROOMS) {
    socket.destroy()
    return
  }
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request, roomId))
})

wss.on('connection', (socket, _request, roomId) => {
  const room = rooms.get(roomId)
    ?? { state: null, revision: 0, sockets: new Set(), members: new Map(), swaps: new Map() }
  rooms.set(roomId, room)

  if (room.sockets.size >= MAX_CLIENTS_PER_ROOM) {
    socket.close(1013, 'room full')
    return
  }

  room.sockets.add(socket)
  const member = { id: randomBytes(8).toString('hex'), name: '', slot: freeSlot(room) }
  room.members.set(socket, member)
  socket.isAlive = true
  socket.on('pong', () => { socket.isAlive = true })

  // The client cannot tell which card is its own without knowing which member
  // in the roster it is, and only the server can answer that.
  socket.send(JSON.stringify({ type: 'welcome', id: member.id, slot: member.slot }))
  socket.send(JSON.stringify(
    room.state
      ? { type: 'sync', state: room.state, revision: room.revision, clients: room.sockets.size }
      : { type: 'empty', clients: room.sockets.size },
  ))
  announceRoster(room)

  socket.on('message', (raw) => {
    let payload
    try {
      payload = JSON.parse(raw.toString())
    } catch {
      return
    }

    if (payload?.type === 'hello' || payload?.type === 'rename') {
      const name = sanitizeMemberName(payload.name)
      if (name === member.name) return
      member.name = name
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
      member.slot = wanted
      announceRoster(room)
      return
    }

    if (payload?.type === 'swap') {
      handleSwap(room, socket, member, payload)
      return
    }

    if (payload?.type !== 'state') return

    const state = sanitizeLiveState(payload.state)
    if (!state) return

    room.state = state
    room.revision += 1
    broadcast(room, { type: 'state', state, revision: room.revision }, socket)
  })

  socket.on('close', () => {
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
