import { useCallback, useEffect, useRef, useState } from 'react'
import { liveStateFingerprint, sanitizeLiveState, sanitizeMemberName, sanitizeRoster } from './liveState.js'

const RECONNECT_MS = 2500

export function createRoomCode() {
  const values = new Uint32Array(2)
  globalThis.crypto?.getRandomValues?.(values)
  const raw = `${(values[0] || Date.now()).toString(36)}${(values[1] || Math.floor(Math.random() * 1e9)).toString(36)}`
  return raw.replace(/[^a-z0-9]/g, '').slice(0, 8).padEnd(8, '0')
}

export function liveSocketUrl(room) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(room)}`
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
 * Any member may roll; the newest payload wins and is echoed to the rest.
 *
 * The room also tracks who is in it: every member joins under a name and the
 * server hands them one of the five cards, so a card carries the person sitting
 * behind it instead of a slot number nobody agreed on.
 */
export function useLiveRoom(room, state, onRemoteState, username) {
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
  const probedRef = useRef(false)
  const socketRef = useRef(null)
  const syncedRef = useRef('')
  const stateRef = useRef(state)
  const remoteRef = useRef(onRemoteState)
  const nameRef = useRef(username)
  const incomingSwapRef = useRef(incomingSwap)

  stateRef.current = state
  remoteRef.current = onRemoteState
  nameRef.current = username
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

    const connect = () => {
      if (disposed) return
      setStatus('connecting')

      let socket
      try {
        socket = new WebSocket(liveSocketUrl(room))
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
        probedRef.current = false
        setAdopted(false)
        forgetSwaps()
        setReason(null)
        setStatus('live')
        // A reconnect arrives as a brand new member, so the name has to travel
        // with every handshake and not only with the first one.
        socket.send(JSON.stringify({ type: 'hello', name: sanitizeMemberName(nameRef.current) }))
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
          setSelfId(typeof payload.id === 'string' ? payload.id : null)
          return
        }
        if (payload?.type === 'roster') {
          setRoster(sanitizeRoster(payload.members))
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
        // An empty room has no squad to adopt, so this member's own roll is the
        // one it starts from — which makes it safe to send.
        if (payload?.type === 'empty') {
          setAdopted(true)
          return
        }
        if (payload?.type === 'sync' || payload?.type === 'state') {
          const incoming = sanitizeLiveState(payload.state)
          if (!incoming) return
          syncedRef.current = liveStateFingerprint(incoming)
          remoteRef.current?.(incoming)
          setAdopted(true)
        }
      }

      socket.onclose = () => {
        if (disposed) return
        socketRef.current = null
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
      const socket = socketRef.current
      socketRef.current = null
      syncedRef.current = ''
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
    if (!fingerprint || fingerprint === syncedRef.current) return

    syncedRef.current = fingerprint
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

  const claimSlot = useCallback((slot) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({ type: 'claim', slot }))
  }, [])

  const sendSwap = useCallback((body) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return false
    socket.send(JSON.stringify({ type: 'swap', ...body }))
    return true
  }, [])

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
  }
}
