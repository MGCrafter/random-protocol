import { useCallback, useEffect, useRef, useState } from 'react'
import {
  liveStateFingerprint, sanitizeLiveState, sanitizeMemberName, sanitizeMissing, sanitizeRoster, sanitizeStrikes,
} from './liveState.js'

const RECONNECT_MS = 2500
const NO_MATCH = { strikes: sanitizeStrikes(), ended: false }
// How long a member with nothing new lets the others speak first in a room that
// lost its squad. Everybody reconnects in step, so this only has to outlast the
// spread between them.
const YIELD_MS = 1500

export function createRoomCode() {
  const values = new Uint32Array(2)
  globalThis.crypto?.getRandomValues?.(values)
  const raw = `${(values[0] || Date.now()).toString(36)}${(values[1] || Math.floor(Math.random() * 1e9)).toString(36)}`
  return raw.replace(/[^a-z0-9]/g, '').slice(0, 8).padEnd(8, '0')
}

/** `seat` is what a member held before the connection dropped, if anything. */
export function liveSocketUrl(room, seat = null) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const query = new URLSearchParams({ room })
  if (seat?.token) query.set('resume', seat.token)
  if (seat) query.set('slot', String(seat.slot ?? 'none'))
  return `${protocol}//${window.location.host}/ws?${query}`
}

/**
 * Tells apart "the room server is down" from "a reverse proxy swallowed the
 * Upgrade header". The endpoint answers 426 to a plain GET, so a 426 means the
 * app is alive and healthy and only the WebSocket handshake is being dropped —
 * the single most common way a self-hosted deploy breaks live sessions.
 */
async function diagnoseFailure() {
  try {
    const response = await fetch('/ws', { method: 'GET', cache: 'no-store' })
    return response.status === 426 ? 'proxy' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}

/**
 * Mirrors one squad state across everybody holding the same room link.
 * Any member may roll; the newest payload wins and is echoed to the rest. Its
 * sender gets an acknowledgement instead, which is what puts two rolls made at
 * the same moment into one order everybody agrees on.
 *
 * The room also tracks who is in it: every member joins under a name and the
 * server hands them one of the five cards, so a card carries the person sitting
 * behind it instead of a slot number nobody agreed on.
 */
export function useLiveRoom(room, state, onRemoteState, username, missing = '') {
  const [status, setStatus] = useState('off')
  const [peers, setPeers] = useState(0)
  const [reason, setReason] = useState(null)
  const [roster, setRoster] = useState([])
  const [selfId, setSelfId] = useState(null)
  // Whether the room has told us what it is already holding. Until it has, this
  // member has nothing to contribute: pushing the squad it happened to roll on
  // its own would hand everybody already in the room a fresh set of agents.
  const [adopted, setAdopted] = useState(false)
  // A card trade in flight, in whichever direction. Only one of each can exist:
  // asking a second person withdraws the first ask, and an answer clears it.
  const [incomingSwap, setIncomingSwap] = useState(null)
  const [outgoingSwap, setOutgoingSwap] = useState(null)
  // The last thing that happened to a trade, for a line of feedback that a
  // roster change alone cannot give: "they said no" looks like nothing at all.
  const [swapNotice, setSwapNotice] = useState(null)
  // Broken rules, counted by the server.
  const [match, setMatch] = useState(NO_MATCH)
  const probedRef = useRef(false)
  const socketRef = useRef(null)
  const syncedRef = useRef('')
  // Squads sent but not acknowledged yet, oldest first, and the last one the
  // room is known to have held. The latter outlives a dropped connection: it
  // tells a roll made offline from a squad that merely went stale.
  const pendingRef = useRef([])
  const confirmedRef = useRef('')
  // Squads whose answer a dropped connection swallowed. Finding one of them in
  // the room means it did arrive, and that nobody else has been there since.
  const unansweredRef = useRef([])
  // Squads received but not settled on the screen yet. See the sending effect.
  const arrivedRef = useRef(new Set())
  const selfIdRef = useRef(null)
  const seatRef = useRef(null)
  const stateRef = useRef(state)
  const remoteRef = useRef(onRemoteState)
  const nameRef = useRef(username)
  const missingRef = useRef(missing)
  const matchRef = useRef(match)
  const incomingSwapRef = useRef(incomingSwap)

  stateRef.current = state
  remoteRef.current = onRemoteState
  nameRef.current = username
  missingRef.current = missing
  matchRef.current = match
  incomingSwapRef.current = incomingSwap

  const forgetSwaps = useCallback(() => {
    setIncomingSwap(null)
    setOutgoingSwap(null)
  }, [])

  useEffect(() => {
    if (!room) {
      setStatus('off')
      setPeers(0)
      setReason(null)
      setRoster([])
      setSelfId(null)
      setAdopted(false)
      forgetSwaps()
      setSwapNotice(null)
      return undefined
    }

    probedRef.current = false
    const probeOnce = () => {
      if (probedRef.current) return
      probedRef.current = true
      diagnoseFailure().then((result) => {
        if (!disposed) setReason(result)
      })
    }

    let disposed = false
    let retryTimer = null
    let yieldTimer = null

    const connect = () => {
      if (disposed) return
      setStatus('connecting')

      let socket
      try {
        socket = new WebSocket(liveSocketUrl(room, seatRef.current))
      } catch {
        setStatus('offline')
        probeOnce()
        retryTimer = window.setTimeout(connect, RECONNECT_MS)
        return
      }
      socketRef.current = socket

      socket.onopen = () => {
        if (disposed) return
        syncedRef.current = ''
        unansweredRef.current.push(...pendingRef.current)
        pendingRef.current = []
        arrivedRef.current.clear()
        probedRef.current = false
        setAdopted(false)
        forgetSwaps()
        setReason(null)
        setStatus('live')
        // A reconnect arrives as a brand new member, so the name has to travel
        // with every handshake and not only with the first one.
        socket.send(JSON.stringify({
          type: 'hello', name: sanitizeMemberName(nameRef.current), missing: sanitizeMissing(missingRef.current),
        }))
      }

      socket.onmessage = (event) => {
        let payload
        try {
          payload = JSON.parse(event.data)
        } catch {
          return
        }
        if (typeof payload?.clients === 'number') setPeers(payload.clients)

        if (payload?.type === 'welcome') {
          selfIdRef.current = typeof payload.id === 'string' ? payload.id : null
          seatRef.current = { token: payload.token, slot: payload.slot }
          setSelfId(selfIdRef.current)
          return
        }
        if (payload?.type === 'roster') {
          const members = sanitizeRoster(payload.members)
          const self = members.find((member) => member.id === selfIdRef.current)
          if (self) seatRef.current = { ...seatRef.current, slot: self.slot }
          setRoster(members)
          return
        }
        if (payload?.type === 'ack') {
          confirmedRef.current = pendingRef.current.shift() ?? confirmedRef.current
          return
        }
        if (payload?.type === 'swap') {
          if (payload.action === 'incoming') {
            setIncomingSwap({ from: payload.from, name: payload.name, slot: payload.slot })
          } else if (payload.action === 'cancelled') {
            setIncomingSwap((current) => (current?.from === payload.from ? null : current))
            setOutgoingSwap((current) => (current?.to === payload.from ? null : current))
          } else if (payload.action === 'declined') {
            setOutgoingSwap(null)
            setSwapNotice({ kind: 'declined', name: payload.name })
          } else if (payload.action === 'done') {
            forgetSwaps()
            setSwapNotice({ kind: 'done', name: payload.name })
          } else if (payload.action === 'refused') {
            forgetSwaps()
            setSwapNotice({ kind: 'refused' })
          }
          return
        }
        if (payload?.type === 'presence') return
        if (payload?.type === 'match') {
          // A server that has just started asks for the match instead of ending it.
          const { strikes, ended } = matchRef.current
          if (payload.fresh === true && (ended || strikes.some(Boolean))) {
            socket.send(JSON.stringify({ type: 'match', action: 'restore', strikes, ended }))
            return
          }
          setMatch({ strikes: sanitizeStrikes(payload.strikes), ended: payload.ended === true })
          return
        }
        // An empty room has no squad to adopt, so this member's own roll is the
        // one it starts from — which makes it safe to send.
        // After a server restart that holds for everybody at once, so whoever
        // rolled in the meantime goes first and the rest only fill the silence.
        if (payload?.type === 'empty') {
          const unchanged = liveStateFingerprint(stateRef.current) === confirmedRef.current
          if (unchanged) yieldTimer = window.setTimeout(() => setAdopted(true), YIELD_MS)
          else setAdopted(true)
          return
        }
        if (payload?.type === 'sync' || payload?.type === 'state') {
          const incoming = sanitizeLiveState(payload.state)
          if (!incoming) return
          // The room took this one in before the squad still on its way there,
          // and keeps whichever came last — so it is already out of date.
          if (pendingRef.current.length) return
          const held = liveStateFingerprint(incoming)
          // Nobody touched the room since this member lost it, so what was
          // rolled in the meantime is the newest squad and goes out next.
          const keepOwn = payload.type === 'sync'
            && (held === confirmedRef.current || unansweredRef.current.includes(held))
          window.clearTimeout(yieldTimer)
          syncedRef.current = held
          confirmedRef.current = held
          unansweredRef.current = []
          arrivedRef.current.add(held)
          if (!keepOwn) remoteRef.current?.(incoming, payload.type)
          setAdopted(true)
        }
      }

      socket.onclose = () => {
        if (disposed) return
        socketRef.current = null
        window.clearTimeout(yieldTimer)
        setStatus('offline')
        setPeers(0)
        setRoster([])
        setSelfId(null)
        setAdopted(false)
        forgetSwaps()
        probeOnce()
        retryTimer = window.setTimeout(connect, RECONNECT_MS)
      }

      socket.onerror = () => socket.close()
    }

    connect()

    return () => {
      disposed = true
      window.clearTimeout(retryTimer)
      window.clearTimeout(yieldTimer)
      const socket = socketRef.current
      socketRef.current = null
      syncedRef.current = ''
      pendingRef.current = []
      unansweredRef.current = []
      arrivedRef.current = new Set()
      confirmedRef.current = ''
      selfIdRef.current = null
      seatRef.current = null
      if (socket) {
        socket.onclose = null
        socket.close()
      }
      setPeers(0)
      setStatus('off')
      setReason(null)
      setRoster([])
      setSelfId(null)
      setAdopted(false)
      forgetSwaps()
      setSwapNotice(null)
      setMatch(NO_MATCH)
    }
  }, [room, forgetSwaps])

  const fingerprint = liveStateFingerprint(state)
  useEffect(() => {
    const socket = socketRef.current
    if (!room || status !== 'live' || !socket || socket.readyState !== WebSocket.OPEN) return
    // The gap between "connected" and "told what the room holds" is where a
    // newcomer used to reroll everybody: the socket opens, this effect fires on
    // the local squad, and the server hands that squad to the people already
    // playing. Nothing leaves here until the room has had its say.
    if (!adopted) return
    if (!fingerprint) return
    // Two squads can arrive before React is done with the first. That first one
    // still passes through here, and is no news to the room it came from.
    const settled = fingerprint === syncedRef.current
    if (!settled && arrivedRef.current.has(fingerprint)) return
    arrivedRef.current.clear()
    if (settled) return

    syncedRef.current = fingerprint
    pendingRef.current.push(fingerprint)
    socket.send(JSON.stringify({ type: 'state', state: sanitizeLiveState(stateRef.current) }))
  }, [room, status, adopted, fingerprint])

  // Renaming yourself is a roster change, not a squad change: it must not travel
  // through the shared roll state, or two members typing at once would fight
  // over the same payload.
  useEffect(() => {
    const socket = socketRef.current
    if (status !== 'live' || !socket || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({ type: 'rename', name: sanitizeMemberName(username) }))
  }, [status, username])

  // What a member has unlocked belongs to them and moves with them, so it goes
  // to the roster and not into the squad everybody shares.
  useEffect(() => {
    const socket = socketRef.current
    if (status !== 'live' || !socket || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({ type: 'agents', missing: sanitizeMissing(missing) }))
  }, [status, missing])

  const sendNow = useCallback((payload) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return false
    socket.send(JSON.stringify(payload))
    return true
  }, [])

  const claimSlot = useCallback((slot) => sendNow({ type: 'claim', slot }), [sendNow])
  const strike = useCallback((slot, by) => sendNow({ type: 'strike', slot, by }), [sendNow])
  const endMatch = useCallback(() => sendNow({ type: 'match', action: 'end' }), [sendNow])
  const newMatch = useCallback(() => sendNow({ type: 'match', action: 'new' }), [sendNow])
  const sendSwap = useCallback((body) => sendNow({ type: 'swap', ...body }), [sendNow])

  const requestSwap = useCallback((id, name) => {
    if (!sendSwap({ action: 'request', to: id })) return
    setSwapNotice(null)
    setOutgoingSwap({ to: id, name })
  }, [sendSwap])

  const cancelSwap = useCallback(() => {
    sendSwap({ action: 'cancel' })
    setOutgoingSwap(null)
  }, [sendSwap])

  // The answer is sent before the roster arrives, so the dialog closes on the
  // click instead of waiting out a round trip.
  const answerSwap = useCallback((accept) => {
    const current = incomingSwapRef.current
    incomingSwapRef.current = null
    setIncomingSwap(null)
    if (current) sendSwap({ action: accept ? 'accept' : 'decline', from: current.from })
  }, [sendSwap])

  const clearSwapNotice = useCallback(() => setSwapNotice(null), [])

  return {
    status, peers, reason, roster, selfId, claimSlot,
    incomingSwap, outgoingSwap, swapNotice,
    requestSwap, cancelSwap, answerSwap, clearSwapNotice,
    match, strike, endMatch, newMatch,
  }
}
