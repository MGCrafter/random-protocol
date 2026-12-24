import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_SEEDS,
  MODE_BUDGETS,
  buildSquad,
  newSeed,
  parseRollHash,
  serializeRollHash,
} from './game.js'
import { AGENTS } from './gameData.generated.js'
import { missingAgents, ownsAgent } from './agentPool.js'
import { rerollPlayerSeed, rerollSquadSeeds, settleSeeds } from './reroll.js'
import { playSound, readSoundSetting, setSound, stopSounds } from './sound.js'
import { createRoomCode, useLiveRoom } from './live.js'
import { announceAnalytics, useLivePresence } from './analytics.js'
import { MAX_NAME_LENGTH, clipName, sanitizeMemberName, sanitizeMissing } from './liveState.js'
import {
  CARD_EXIT_MS,
  CARD_STAGGER_MS,
  REVEAL,
  playCardEntry,
  playImageReveal,
  playRegionChange,
  playReveal,
  playStatusPulse,
  playSweep,
  prefersReducedMotion,
} from './animation.js'
import AgentPicker from './AgentPicker.jsx'
import HouseRules from './HouseRules.jsx'
import MatchReport from './MatchReport.jsx'
import ShareImageDialog from './ShareImageDialog.jsx'
import Tour from './Tour.jsx'
import { hasSeenTour, markTourSeen } from './tourState.js'
import { useModalFocus } from './useModalFocus.js'
import { CATEGORY_DE, RIOT_NOTICE, SHIELD_DE, UI } from './i18n.js'
import { LOCALE_PATHS, pageMeta } from './seo.js'
import './App.css'

// The page is prerendered on the server, where there is no layout to measure.
const useSafeLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

const detectLocale = (fallback) => {
  if (fallback) return fallback
  if (typeof navigator === 'undefined') return 'en'
  return navigator.language?.startsWith('de') ? 'de' : 'en'
}

const formatCredits = (value, locale) => new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US').format(value)

const STORED_NAME_KEY = 'random-protocol:name'

// Nobody wants to retype their name for every session, and the name never
// leaves the browser except as part of a room they joined on purpose.
const readStoredName = () => {
  if (typeof window === 'undefined') return ''
  try {
    return sanitizeMemberName(window.localStorage.getItem(STORED_NAME_KEY) ?? '')
  } catch {
    return ''
  }
}

const storeName = (name) => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORED_NAME_KEY, name)
  } catch {
    // Private windows refuse to store anything; the session works without it.
  }
}

const STORED_AGENTS_KEY = 'random-protocol:agents'
const EVERYTHING = ['', '', '', '', '']

/** One selection per card. The first is this visitor's own, in and out of rooms. */
const readStoredAgents = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORED_AGENTS_KEY) ?? 'null')
    return EVERYTHING.map((_code, index) => sanitizeMissing(stored?.[index]))
  } catch {
    return EVERYTHING
  }
}

const storeAgents = (codes) => {
  try {
    window.localStorage.setItem(STORED_AGENTS_KEY, JSON.stringify(codes))
  } catch {
    // Private windows refuse to store anything; the selection holds until reload.
  }
}

const NO_REROLLS_USED = [0, 0, 0, 0, 0]

const fillTemplate = (template, values) =>
  Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), template)

function ImageWithFallback({ src, alt, className, fallback }) {
  const [failed, setFailed] = useState(false)
  const imageRef = useRef(null)
  if (failed) return <span className={`${className} image-fallback`}>{fallback}</span>
  return (
    <img
      ref={imageRef}
      className={className}
      src={src}
      alt={alt}
      decoding="async"
      onLoad={() => playImageReveal(imageRef.current)}
      onError={() => setFailed(true)}
    />
  )
}

function LockIcon({ locked }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={locked ? 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12v10H6z' : 'M8 10V7a4 4 0 0 1 7.6-1.7M6 10h12v10H6z'} />
    </svg>
  )
}

function RerollIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 7v5h-5M4 17v-5h5M6.1 9A7 7 0 0 1 18 6.8L20 9M4 15l2 2.2A7 7 0 0 0 17.9 15" />
    </svg>
  )
}

function PlayerCard({ player, index, name, locked, exiting, stagger, booted, owner, isSelf, nameEditable, claimable, swappable, swapPending, tourAnchor, unowned, rerollsLeft, reveal, folded, strikes, onStrike, onFold, onClaim, onSwap, onNameChange, onToggleLock, onReroll, locale, t }) {
  const initials = player.agent.name.replace('/', '').slice(0, 2).toUpperCase()
  const slotLabels = { Pistol: t.pistol, 'Eco gun': t.ecoGun, 'Full buy': t.fullBuy }
  const cardRef = useRef(null)
  const sweepRef = useRef(null)
  const veilRef = useRef(null)
  const revealRef = useRef(reveal)
  const regionsRef = useRef(null)
  const localeRef = useRef(locale)
  const spent = rerollsLeft === 0 && !unowned
  const cardTitle = name || `${t.player} ${index + 1}`

  // Reroll, mode switch, 18+ and a teammate's roll all land as silent text
  // swaps. Comparing the rendered regions against the previous paint is what
  // lets the card move only where the information actually changed.
  useSafeLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    const nodes = Array.from(card.querySelectorAll('[data-region]'))
    const current = new Map(nodes.map((node) => [node.dataset.region, node.dataset.sig]))
    const previous = regionsRef.current
    const localeSwitched = localeRef.current !== locale
    regionsRef.current = current
    localeRef.current = locale
    const revealed = revealRef.current !== reveal
    revealRef.current = reveal
    // First paint, a pure translation and a card on its way out carry no news.
    if (!previous || localeSwitched || exiting) return
    if (revealed && !prefersReducedMotion()) {
      playReveal(veilRef.current, index)
      return
    }

    const changed = nodes.filter((node) => previous.get(node.dataset.region) !== node.dataset.sig)
    if (!changed.length) return
    const reduced = prefersReducedMotion()
    playRegionChange(changed, { delay: stagger, reduced })
    // A whole new loadout gets the sweep; a single swapped dare does not.
    if (changed.length >= 3) playSweep(sweepRef.current, { delay: stagger, reduced })
  })

  useSafeLayoutEffect(() => {
    if (booted) playCardEntry(cardRef.current, prefersReducedMotion())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <article
      ref={cardRef}
      className={`player-card ${locked ? 'card-locked' : ''} ${exiting ? 'card-exit' : ''} ${isSelf ? 'card-self' : ''} ${folded ? 'card-folded' : ''}`}
      style={{ '--role-color': player.roleColor }}
      aria-hidden={exiting ? 'true' : undefined}
      data-tour={tourAnchor ? 'card' : undefined}
    >
      <div className="card-glow" />
      <img className="agent-art" src={player.agent.portrait} alt="" aria-hidden="true" decoding="async" fetchPriority="low" key={player.agent.portrait} onError={(event) => { event.currentTarget.style.visibility = 'hidden' }} />
      <div className="card-sweep" ref={sweepRef} aria-hidden="true" />
      <div className="card-veil" ref={veilRef} aria-hidden="true">
        <span>{String(index + 1).padStart(2, '0')}</span>
      </div>
      <header className="player-header">
        <div className="portrait-frame">
          <ImageWithFallback
            src={player.agent.image}
            alt={`${player.agent.name} portrait`}
            className="agent-portrait"
            fallback={initials}
            key={player.agent.image}
          />
          <span className="role-notch" />
        </div>
        <div className="agent-identity" data-region="agent" data-sig={player.agent.name}>
          <div className={`player-name-edit ${nameEditable ? '' : 'name-taken'}`}>
            <input
              className="player-name-input"
              value={name}
              placeholder={`${t.player} ${index + 1}`}
              aria-label={locale === 'de' ? `Name für Spieler ${index + 1}` : `Name for player ${index + 1}`}
              title={nameEditable
                ? (locale === 'de' ? 'Klicken, um den Spielernamen zu ändern' : 'Click to change the player name')
                : fillTemplate(t.liveNameTaken, { name: owner?.name || `${t.player} ${index + 1}` })}
              maxLength={MAX_NAME_LENGTH}
              spellCheck="false"
              readOnly={!nameEditable}
              onChange={(event) => onNameChange(event.target.value)}
            />
            {nameEditable ? <span aria-hidden="true">✎</span> : null}
          </div>
          <h2>{player.agent.name}</h2>
          <div className="identity-line">
            <span className="role-name">{locale === 'de' ? player.agent.roleDe : player.agent.role}</span>
            {isSelf ? <span className="seat-tag seat-you">{t.liveYou}</span> : null}
            {unowned ? <span className="seat-tag seat-missing" title={t.agentMissingTitle}>{t.agentMissing}</span> : null}
            {claimable ? (
              <button type="button" className="seat-tag seat-claim" title={t.liveClaimTitle} onClick={onClaim}>
                {t.liveClaim}
              </button>
            ) : null}
            {swappable ? (
              <button
                type="button"
                className={`seat-tag seat-swap ${swapPending ? 'seat-swap-pending' : ''}`}
                title={fillTemplate(swapPending ? t.liveSwapCancelTitle : t.liveSwapTitle, { name: owner?.name ?? '' })}
                onClick={onSwap}
              >
                {swapPending ? t.liveSwapPending : t.liveSwap}
              </button>
            ) : null}
          </div>
        </div>
        <div className="card-actions" data-tour={tourAnchor ? 'card-actions' : undefined}>
          <button
            className={`micro-button ${locked ? 'locked' : ''}`}
            type="button"
            aria-pressed={locked}
            aria-label={`${locked ? t.unlock : t.lock} ${t.player} ${index + 1}`}
            onClick={onToggleLock}
          >
            <LockIcon locked={locked} />
            {locked ? t.locked : t.lock}
          </button>
          <button
            className="micro-button reroll-button"
            type="button"
            aria-label={`${t.reroll} · ${t.player} ${index + 1}`}
            title={locked ? t.unlockBeforeReroll : spent ? t.rerollSpent : t.reroll}
            disabled={locked || spent}
            onClick={onReroll}
          >
            <RerollIcon />
            {t.reroll}
            {rerollsLeft !== null ? <span className="reroll-left">{rerollsLeft}</span> : null}
          </button>
          <button className="micro-button fold-button" type="button" aria-expanded={!folded} aria-label={`${folded ? t.cardShow : t.cardHide} · ${cardTitle}`} onClick={onFold}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={folded ? 'M5 9l7 7 7-7' : 'M5 15l7-7 7 7'} /></svg>
          </button>
        </div>
      </header>

      <div className="weapon-grid">
        {player.weapons.map((weapon) => (
          <div
            className="weapon-cell"
            key={weapon.slot}
            style={{ '--slot-tint': weapon.tint }}
            data-region={`weapon-${weapon.slot}`}
            data-sig={`${weapon.name}-${weapon.price}`}
          >
            <div className="slot-label"><span />{slotLabels[weapon.slot]}</div>
            <div className="weapon-art-wrap">
              <ImageWithFallback
                src={weapon.image}
                alt={`${weapon.name} weapon`}
                className="weapon-art"
                fallback={weapon.name.slice(0, 2).toUpperCase()}
                key={weapon.image}
              />
            </div>
            <div className="weapon-copy">
              <h3>{weapon.name}</h3>
              <div className="weapon-meta">
                <span>{locale === 'de' ? CATEGORY_DE[weapon.category] : weapon.category}</span>
                <strong>{formatCredits(weapon.price, locale)} <small>CR</small></strong>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="challenge-panel">
        <div className="challenge-row shield-row" data-region="shield" data-sig={player.shield.name}>
          <span className="tag shield-tag">{t.shield}</span>
          <strong>{locale === 'de' ? SHIELD_DE[player.shield.name] : player.shield.name}</strong>
          <span className="challenge-note">
            {player.shield.price
              ? `${formatCredits(player.shield.price, locale)} Cr · ${t.onlyShield}`
              : t.unshielded}
          </span>
        </div>
        <div className="challenge-row" data-region="banned" data-sig={player.banned}>
          <span className="tag banned-tag">{t.banned}</span>
          <span>{player.banned}</span>
        </div>
        <div className="challenge-row dare-row" data-region="dare" data-sig={player.dare}>
          <span className={`tag dare-tag ${player.nsfwDare ? 'nsfw-dare-tag' : ''}`}>
            {player.nsfwDare ? `${t.dare} 18+` : t.dare}
          </span>
          <span>{player.dare}</span>
        </div>
        <div className="challenge-row punishment-row" data-region="punishment" data-sig={player.punishment}>
          <span className="tag punishment-tag">{t.punishment}</span>
          <span>{player.punishment}</span>
        </div>
        {onStrike ? (
          <div className="strike-row">
            <button type="button" className="micro-button strike-button" aria-label={`${t.strikeAdd} · ${cardTitle}`} onClick={() => onStrike(1)}>
              {t.strikeAdd}
            </button>
            <span className={`strike-count ${strikes ? 'strike-some' : ''}`} title={fillTemplate(strikes === 1 ? t.strikeOne : t.strikeMany, { n: strikes })}>{strikes}</span>
            {strikes ? (
              <button type="button" className="micro-button strike-undo" aria-label={`${t.strikeUndo} · ${cardTitle}`} title={t.strikeUndo} onClick={() => onStrike(-1)}>−</button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  )
}

/**
 * Going live is the moment the session stops being a link and starts being
 * people, so it asks for a name before it connects: the name is what turns one
 * of the five cards into yours for everybody else in the room.
 */
function LiveNameDialog({ kind, initialName, t, onConfirm, onCancel }) {
  const [value, setValue] = useState(initialName)
  const inputRef = useRef(null)
  const dialogRef = useRef(null)
  useModalFocus(dialogRef)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  const ready = Boolean(sanitizeMemberName(value))

  return (
    <div
      className="name-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <form
        ref={dialogRef}
        className="name-dialog"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="live-name-title"
        onSubmit={(event) => {
          event.preventDefault()
          if (ready) onConfirm(value)
        }}
      >
        <span className="eyebrow">{kind === 'join' ? t.liveJoin : t.liveStart}</span>
        <h2 id="live-name-title">{kind === 'join' ? t.liveNameTitleJoin : t.liveNameTitleHost}</h2>
        <p className="name-lead">{kind === 'join' ? t.liveNameLeadJoin : t.liveNameLeadHost}</p>

        <label className="name-label" htmlFor="live-name-input">{t.liveNameLabel}</label>
        <input
          id="live-name-input"
          ref={inputRef}
          className="name-input"
          value={value}
          placeholder={t.liveNamePlaceholder}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="nickname"
          spellCheck="false"
          onChange={(event) => setValue(event.target.value)}
        />
        <p className="name-hint">{t.liveNameHint}</p>

        <div className="name-actions">
          <button type="button" className="copy-button" onClick={onCancel}>{t.liveNameCancel}</button>
          <button type="submit" className="primary-button" disabled={!ready}>
            {kind === 'join' ? t.liveNameConfirmJoin : t.liveNameConfirmHost}
          </button>
        </div>
      </form>
    </div>
  )
}

/**
 * Somebody wants your card. Both sides are spelled out with the agent on them,
 * because "swap with Ben?" is not a question anybody can answer — which card
 * you are giving up and which one you are getting is the whole decision.
 */
function LiveSwapDialog({ request, mineSlot, mineAgent, theirAgent, t, onAccept, onDecline }) {
  const dialogRef = useRef(null)
  useModalFocus(dialogRef)

  // This opens on somebody else's click, usually in the middle of something. A
  // focused button would take the next space or Enter as an answer, so the
  // focus rests on the dialog until a choice is made on purpose.
  useEffect(() => dialogRef.current?.focus(), [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onDecline()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDecline])

  const values = {
    name: request.name,
    theirs: request.slot + 1,
    agent: theirAgent ?? '',
    mine: mineSlot + 1,
    mineAgent: mineAgent ?? '',
  }

  return (
    <div className="name-backdrop" role="presentation">
      <div ref={dialogRef} className="name-dialog" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="live-swap-title">
        <span className="eyebrow">{t.liveSwapEyebrow}</span>
        <h2 id="live-swap-title">{fillTemplate(t.liveSwapIncomingTitle, values)}</h2>
        <p className="name-lead">{fillTemplate(t.liveSwapIncomingLead, values)}</p>
        <p className="name-hint">{t.liveSwapHint}</p>

        <div className="name-actions">
          <button type="button" className="copy-button" onClick={onDecline}>{t.liveSwapDecline}</button>
          <button type="button" className="primary-button" onClick={onAccept}>
            {t.liveSwapAccept}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Starting a session is only half of it: until the link leaves this browser,
 * the room has one person in it. So the moment the session opens, the link is
 * put in front of the host with a button that copies it.
 */
function LiveInviteDialog({ link, status, copied, copyFailed, t, onCopy, onClose }) {
  const linkRef = useRef(null)
  const dialogRef = useRef(null)
  useModalFocus(dialogRef)

  // Selected on open so Ctrl+C works without touching anything, but scrolled
  // back to the front: the start of a link is the part worth reading.
  const revealLink = (input) => {
    if (!input) return
    input.select()
    input.scrollLeft = 0
  }

  useEffect(() => {
    linkRef.current?.focus()
    revealLink(linkRef.current)
  }, [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="name-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div ref={dialogRef} className="name-dialog invite-dialog" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="live-invite-title">
        <span className={`eyebrow invite-status invite-${status}`}>
          <span className="live-dot" aria-hidden="true" />
          {status === 'live' ? t.liveOn : status === 'connecting' ? t.liveConnecting : t.liveOffline}
        </span>
        <h2 id="live-invite-title">{t.liveInviteTitle}</h2>
        <p className="name-lead">{t.liveInviteLead}</p>

        <label className="name-label" htmlFor="live-invite-link">{t.liveInviteLabel}</label>
        <input
          id="live-invite-link"
          ref={linkRef}
          className="name-input invite-link"
          value={link}
          readOnly
          spellCheck="false"
          onFocus={(event) => revealLink(event.target)}
        />
        <p className="name-hint">{t.liveInviteHint}</p>
        {copyFailed ? <p className="copy-error" role="status">{t.copyFailed}</p> : null}

        <div className="name-actions">
          <button type="button" className="copy-button" onClick={onClose}>{t.liveInviteDone}</button>
          <button type="button" className={`primary-button ${copied ? 'copied' : ''}`} onClick={onCopy}>
            {copied ? t.copied : t.copyLink}
          </button>
        </div>
      </div>
    </div>
  )
}

function App({ initialLocale }) {
  const initial = useMemo(
    () => parseRollHash(typeof window === 'undefined' ? '' : window.location.hash),
    [],
  )
  const [mode, setMode] = useState(initial.mode ?? 'swift')
  const [locale, setLocale] = useState(initial.locale ?? detectLocale(initialLocale))
  const [count, setCount] = useState(initial.count ?? 5)
  const [playerNames, setPlayerNames] = useState(initial.names ?? ['', '', '', '', ''])
  const [seeds, setSeeds] = useState(initial.seeds ?? DEFAULT_SEEDS)
  const [nsfw, setNsfw] = useState(initial.nsfw ?? false)
  const [room, setRoom] = useState(null)
  // A room code from a shared link waits here until its visitor has picked the
  // name they join under — it stays in the URL so a reload still finds the room.
  const [pendingRoom, setPendingRoom] = useState(initial.room ?? null)
  const [username, setUsername] = useState(readStoredName)
  const [namePrompt, setNamePrompt] = useState(initial.room ? { room: initial.room, kind: 'join' } : null)
  // Whether this browser opened the session or walked into somebody else's, kept
  // past the prompt so analytics can tell a host apart from their guests.
  const [liveKind, setLiveKind] = useState(initial.room ? 'join' : 'host')
  // Shown to the host once the session exists, never to somebody who joined one.
  const [invitePrompt, setInvitePrompt] = useState(false)
  const [locks, setLocks] = useState([false, false, false, false, false])
  const [level, setLevel] = useState(initial.level)
  const [balanced, setBalanced] = useState(initial.balanced)
  const [limit, setLimit] = useState(initial.limit)
  const [used, setUsed] = useState(initial.used)
  // Names the last roll of the whole squad, so the room can reveal it together.
  const [rollId, setRollId] = useState('')
  const [reveal, setReveal] = useState(0)
  // Both live in this browser. The page is prerendered without them, so they
  // arrive after the first paint instead of contradicting it.
  const [missing, setMissing] = useState(EVERYTHING)
  const [soundOn, setSoundOn] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picture, setPicture] = useState(null)
  const [reportHidden, setReportHidden] = useState(false)
  // Cards somebody folded or unfolded by hand; the rest follow the seat.
  const [folds, setFolds] = useState({})
  const [tourOpen, setTourOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  // 'all' staggers the squad into a wave; a number keeps a single reroll instant.
  const [rollScope, setRollScope] = useState('all')
  // Cards leaving the squad stay mounted for the length of their exit.
  const [renderCount, setRenderCount] = useState(count)
  // Cards that mount later slide in; the ones on first paint must not.
  const [booted, setBooted] = useState(false)
  const copiedTimer = useRef(null)
  const liveButtonRef = useRef(null)
  const liveStatusRef = useRef('off')
  const writtenHashRef = useRef(null)
  const rollIdRef = useRef('')
  const revealEndRef = useRef(0)
  const gridRef = useRef(null)

  const t = UI[locale]
  // A room code that arrived in the link but has not been entered yet: this
  // visitor is joining somebody else's room, not opening one.
  const joining = !room && Boolean(pendingRoom)
  const visibleCount = Math.max(count, renderCount)
  const players = useMemo(
    () => buildSquad(seeds, visibleCount, mode, 400, locale, nsfw, level),
    [seeds, visibleCount, mode, locale, nsfw, level],
  )
  const budget = MODE_BUDGETS[mode]

  const liveState = useMemo(
    () => ({ seeds, mode, count, names: playerNames, nsfw, locks, level, balanced, limit, used, roll: rollId }),
    [seeds, mode, count, playerNames, nsfw, locks, level, balanced, limit, used, rollId],
  )

  const startReveal = useCallback((cards) => {
    // Rolling again restarts the covers, so what was still to come goes silent.
    stopSounds()
    setReveal((current) => current + 1)
    if (prefersReducedMotion()) {
      playSound('roll')
      return
    }
    revealEndRef.current = performance.now() + (REVEAL.lead + (cards - 1) * REVEAL.step + REVEAL.open) * 1000
    playSound('reveal', { cards, step: REVEAL.step, lead: REVEAL.lead })
  }, [])

  const linkState = useMemo(
    () => ({ seeds, mode, count, locale, names: playerNames, nsfw, level, balanced, limit, used }),
    [seeds, mode, count, locale, playerNames, nsfw, level, balanced, limit, used],
  )

  const applyRemoteState = useCallback((incoming, type) => {
    // The squad found on joining is old news; only a roll made while watching
    // deserves the reveal.
    if (type === 'state' && incoming.roll && incoming.roll !== rollIdRef.current) startReveal(incoming.count)
    rollIdRef.current = incoming.roll
    setRollId(incoming.roll)
    setLevel(incoming.level)
    setBalanced(incoming.balanced)
    setLimit(incoming.limit)
    setUsed(incoming.used)
    // Nobody here touched anything, so the cards themselves have to report it.
    setRollScope('all')
    setSeeds(incoming.seeds)
    setMode(incoming.mode)
    setCount(incoming.count)
    setPlayerNames(incoming.names)
    setNsfw(incoming.nsfw)
    setLocks(incoming.locks)
    setCopied(false)
  }, [startReveal])

  const {
    status: liveStatus, peers, reason: liveReason, roster, selfId, claimSlot,
    incomingSwap, outgoingSwap, swapNotice, requestSwap, cancelSwap, answerSwap, clearSwapNotice,
    match, strike, endMatch, newMatch,
  } = useLiveRoom(room, liveState, applyRemoteState, username, missing[0])

  // A room only speaks for the cards once it is actually connected; until then
  // the local names stay in charge so a dropped session never blanks a card.
  const liveActive = Boolean(room) && liveStatus === 'live'

  useLivePresence(room, liveActive, liveKind)
  const seats = useMemo(() => {
    const claimed = Array.from({ length: 5 }, () => null)
    if (!liveActive) return claimed
    for (const member of roster) {
      if (member.slot !== null) claimed[member.slot] = member
    }
    return claimed
  }, [liveActive, roster])
  const selfSeat = seats.findIndex((member) => member && member.id === selfId)
  // The squad can never be smaller than the cards people are holding.
  const claimedSize = seats.reduce((size, member, index) => (member ? index + 1 : size), 0)

  const cardName = (index) => {
    if (index === selfSeat) return username
    return seats[index]?.name || playerNames[index]
  }

  // In a room a seat brings its own selection, and a card nobody sits behind
  // has none. Alone, whoever holds the mouse decides for every card.
  const missingOf = (index) => {
    if (!liveActive) return missing[index]
    if (index === selfSeat) return missing[0]
    return seats[index]?.missing ?? ''
  }
  const isUnowned = (index) => !ownsAgent(missingOf(index), players[index].agent.name)
  const rollRules = { count, locks, balanced, nsfw, level, missing: EVERYTHING.map((_code, index) => missingOf(index)) }

  // What somebody folded was about the card they had then.
  useEffect(() => setFolds({}), [selfSeat])

  useEffect(() => setBooted(true), [])

  useEffect(() => {
    setMissing(readStoredAgents())
    const on = readSoundSetting()
    setSoundOn(on)
    setSound(on)
  }, [])

  // Everybody sees the result the moment somebody ends the match.
  useEffect(() => {
    setReportHidden(false)
    if (match.ended) playSound('finish')
  }, [match.ended])

  useEffect(() => announceAnalytics(), [])

  // The walkthrough is for a first visit. Somebody who followed a room link is
  // already being asked for a name, so theirs waits for the "?" button.
  useEffect(() => {
    if (initial.room || hasSeenTour()) return
    setTourOpen(true)
  }, [initial.room])

  useEffect(() => {
    if (claimedSize > count) setCount(claimedSize)
  }, [claimedSize, count])

  // A swap result is news for a moment. Left standing it would still be there
  // three rolls later, describing something nobody remembers doing.
  useEffect(() => {
    if (!swapNotice) return undefined
    const timer = window.setTimeout(clearSwapNotice, 6000)
    return () => window.clearTimeout(timer)
  }, [swapNotice, clearSwapNotice])

  useEffect(() => {
    if (count >= renderCount || prefersReducedMotion()) {
      setRenderCount(count)
      return undefined
    }
    const timer = window.setTimeout(() => setRenderCount(count), CARD_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [count, renderCount])

  // A dropped or restored connection is the one state change the user did not
  // trigger, so the button reports it once. The reconnect loop stays silent.
  useEffect(() => {
    const previous = liveStatusRef.current
    liveStatusRef.current = liveStatus
    if (previous === liveStatus || previous === 'off') return
    if (liveStatus === 'live' || previous === 'live') {
      playStatusPulse(liveButtonRef.current, prefersReducedMotion())
    }
  }, [liveStatus])

  // Opening another shared roll can be same-document navigation. Section
  // anchors carry no squad, and our own replaceState writes carry no news.
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash
      if (hash === writtenHashRef.current) return
      const incoming = parseRollHash(hash)
      if (!incoming.seeds || !incoming.mode || !incoming.count) return
      writtenHashRef.current = hash
      // Leave the previous room before applying the link, so it cannot publish
      // this roll into the session we just navigated away from. Joining the
      // destination still asks for a name, as it does on a fresh page load.
      setRoom(null)
      setPendingRoom(incoming.room)
      setNamePrompt(incoming.room ? { room: incoming.room, kind: 'join' } : null)
      setLiveKind(incoming.room ? 'join' : 'host')
      setInvitePrompt(false)
      setTourOpen(false)
      setSeeds(incoming.seeds)
      setMode(incoming.mode)
      setCount(incoming.count)
      setRenderCount(incoming.count)
      setLocale(incoming.locale ?? detectLocale(initialLocale))
      setPlayerNames(incoming.names)
      setNsfw(incoming.nsfw)
      setLocks([false, false, false, false, false])
      setLevel(incoming.level)
      setBalanced(incoming.balanced)
      setLimit(incoming.limit)
      setUsed(incoming.used)
      setPicking(false)
      setPicture(null)
      setFolds({})
      setRollScope('all')
      setCopied(false)
      setCopyFailed(false)
      window.clearTimeout(copiedTimer.current)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [initialLocale])

  useEffect(() => {
    const hash = serializeRollHash({ ...linkState, room: room ?? pendingRoom })
    writtenHashRef.current = hash
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
    const meta = pageMeta(locale)
    document.documentElement.lang = locale
    document.title = meta.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', meta.description)
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', meta.description)
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', meta.ogTitle)

    const canonicalUrl = `${window.location.origin}${window.location.pathname}`
    let canonical = document.querySelector('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = canonicalUrl
  }, [linkState, locale, room, pendingRoom])

  useEffect(() => () => window.clearTimeout(copiedTimer.current), [])

  const changeMode = (nextMode) => {
    setRollScope('all')
    setMode(nextMode)
    setSeeds(settleSeeds(seeds, nextMode, rollRules))
    setCopied(false)
  }

  const rollSquad = () => {
    setRollScope('all')
    setSeeds(rerollSquadSeeds(seeds, mode, rollRules))
    setUsed(NO_REROLLS_USED)
    const id = newSeed()
    rollIdRef.current = id
    setRollId(id)
    startReveal(count)
    setCopied(false)
  }

  const rerollPlayer = (index) => {
    // An agent its player cannot pick is no roll at all, so getting rid of it
    // costs nothing.
    const free = isUnowned(index)
    if (locks[index] || (limit && !free && used[index] >= limit)) return
    setRollScope(index)
    setSeeds(rerollPlayerSeed(seeds, index, mode, rollRules))
    if (limit && !free) setUsed(used.map((spent, card) => (card === index ? spent + 1 : spent)))
    playSound('roll')
    setCopied(false)
  }

  const changeCount = (next) => {
    setCount(next)
    if (next > count) setSeeds(settleSeeds(seeds, mode, { ...rollRules, count: next }))
  }

  const changeLevel = (next) => {
    setRollScope('all')
    setLevel(next)
    setCopied(false)
  }

  const changeLimit = (next) => {
    setLimit(next)
    setUsed(NO_REROLLS_USED)
  }

  const toggleSound = () => {
    setSound(!soundOn)
    setSoundOn(!soundOn)
    playSound('unlock')
  }

  const changeMissing = (index, code) => {
    const next = missing.map((old, card) => (card === index ? code : old))
    setMissing(next)
    storeAgents(next)
  }

  // Whatever fell out of reach is replaced right away, unless a lock says no.
  const closePicker = () => {
    setPicking(false)
    const own = liveActive ? [selfSeat] : seeds.map((_seed, index) => index)
    const affected = own.filter((index) => index >= 0 && index < count && !locks[index] && isUnowned(index))
    if (!affected.length) return
    setRollScope('all')
    setSeeds(affected.reduce((current, index) => rerollPlayerSeed(current, index, mode, rollRules), seeds))
  }

  // The first click during a reveal opens all cards. On a card that is still
  // covered it must not reach the button that happens to lie underneath.
  const skipReveal = (event) => {
    if (performance.now() >= revealEndRef.current) return
    revealEndRef.current = 0
    const veil = event.target.closest('.player-card')?.querySelector('.card-veil')
    if (veil && veil.getAnimations?.().length !== 0) {
      event.preventDefault()
      event.stopPropagation()
    }
    stopSounds()
    for (const veil of gridRef.current.querySelectorAll('.card-veil')) {
      for (const animation of veil.getAnimations?.() ?? []) animation.finish()
    }
  }

  const strikeCard = (index, by) => {
    strike(index, by)
    if (by > 0) playSound('strike')
  }

  const startNewMatch = () => {
    newMatch()
    rollSquad()
  }

  const openPicture = () => setPicture({
    cards: players.slice(0, count).map((player, index) => ({
      name: cardName(index) || `${t.player} ${index + 1}`,
      agent: player.agent.name,
      role: locale === 'de' ? player.agent.roleDe : player.agent.role,
      color: player.roleColor,
      portrait: player.agent.portrait,
      weapons: player.weapons,
      shield: locale === 'de' ? SHIELD_DE[player.shield.name] : player.shield.name,
      banned: player.banned,
      dare: player.dare,
      punishment: player.punishment,
    })),
    words: {
      title: 'RANDOM PROTOCOL',
      meta: [mode === 'swift' ? t.swift : t.unrated, level ? t.levels[level] : ''].filter(Boolean).join(' · '),
      site: window.location.host,
      shield: t.shield.toUpperCase(),
      banned: t.banned.toUpperCase(),
      dare: t.dare.toUpperCase(),
      punishment: t.punishment.toUpperCase(),
    },
  })

  const updatePlayerName = (index, value) => {
    setPlayerNames((current) => current.map((name, nameIndex) => (nameIndex === index ? clipName(value) : name)))
  }

  // Inside a room a claimed card carries a person, so editing it renames that
  // member instead of writing into the shared roll. Only its owner may.
  const changeCardName = (index, value) => {
    if (!seats[index]) {
      updatePlayerName(index, value)
      return
    }
    if (index !== selfSeat) return
    const next = clipName(value)
    setUsername(next)
    storeName(sanitizeMemberName(next))
  }

  const toggleNsfw = () => {
    setRollScope('all')
    setNsfw((current) => !current)
    setCopied(false)
  }

  const toggleLive = () => {
    if (room) {
      setRoom(null)
      setPendingRoom(null)
      setInvitePrompt(false)
      setCopied(false)
      return
    }
    setNamePrompt({ room: pendingRoom ?? createRoomCode(), kind: pendingRoom ? 'join' : 'host' })
  }

  const confirmLiveName = (value) => {
    const name = sanitizeMemberName(value)
    if (!name || !namePrompt) return
    setUsername(name)
    storeName(name)
    setLiveKind(namePrompt.kind)
    setRoom(namePrompt.room)
    setPendingRoom(namePrompt.room)
    // A guest already has the link; only the host still has to hand it out.
    setInvitePrompt(namePrompt.kind === 'host')
    setNamePrompt(null)
    setCopied(false)
  }

  // Trading needs a card on both sides: without one of your own there is
  // nothing to offer, and the button would only ever produce a refusal.
  const toggleSwap = (index) => {
    const owner = seats[index]
    if (!owner) return
    if (outgoingSwap?.to === owner.id) {
      cancelSwap()
      return
    }
    requestSwap(owner.id, owner.name)
  }

  const dismissLiveName = useCallback(() => setNamePrompt(null), [])

  const dismissInvite = useCallback(() => setInvitePrompt(false), [])

  // Closing counts as having seen it, whether it was finished or skipped —
  // nobody wants the same overlay again on their second visit.
  const closeTour = useCallback(() => {
    markTourSeen()
    setTourOpen(false)
  }, [])

  const toggleTour = () => {
    if (tourOpen) closeTour()
    else setTourOpen(true)
  }

  const applyLocale = (language) => {
    setLocale(language)
    window.history.replaceState(null, '', `${LOCALE_PATHS[language]}${window.location.search}${window.location.hash}`)
  }

  // The language switch is a real link so crawlers can find /de/, but clicking
  // it swaps the language in place and only rewrites the path.
  const switchLocale = (event, language) => {
    event.preventDefault()
    applyLocale(language)
  }

  // The hash holds the squad and the room, so a jump link must not replace it.
  const jumpToSection = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const heading = document.getElementById(event.currentTarget.hash.slice(1))
    if (!heading) return
    event.preventDefault()
    heading.scrollIntoView()
    heading.focus({ preventScroll: true })
  }

  const toggleLock = (index) => {
    playSound(locks[index] ? 'unlock' : 'lock')
    setLocks((current) => current.map((locked, lockIndex) => (lockIndex === index ? !locked : locked)))
  }

  const copyShareLink = async (link) => {
    setCopyFailed(false)
    let success = false
    try {
      await navigator.clipboard.writeText(link)
      success = true
    } catch {
      const input = document.createElement('textarea')
      input.value = link
      input.setAttribute('readonly', '')
      input.style.position = 'fixed'
      input.style.opacity = '0'
      input.tabIndex = -1
      // The keyboard guard must not pull focus away from the selected fallback.
      const destination = document.activeElement?.closest('[role="dialog"]') ?? document.body
      destination.appendChild(input)
      const previous = document.activeElement
      try {
        input.select()
        success = document.execCommand?.('copy') === true
      } catch {
        success = false
      } finally {
        input.remove()
        previous?.focus({ preventScroll: true })
      }
    }
    window.clearTimeout(copiedTimer.current)
    setCopied(success)
    if (!success) {
      setCopyFailed(true)
      return
    }
    copiedTimer.current = window.setTimeout(() => setCopied(false), 2000)
  }

  const copyLink = () => copyShareLink(shareLink)

  // The address bar is written by an effect, so during the render that opens the
  // invite it is still one step behind. This builds the same link from state.
  const shareLink = typeof window === 'undefined'
    ? ''
    : `${window.location.origin}${window.location.pathname}${window.location.search}${serializeRollHash({ ...linkState, room: room ?? pendingRoom })}`

  // One dialog at a time. What another person is waiting for goes first.
  const showSwap = liveActive && incomingSwap && selfSeat >= 0 && !namePrompt
  const showReport = liveActive && match.ended && !reportHidden && !namePrompt && !showSwap
  const urgent = namePrompt || showSwap || showReport

  const budgetLabels = mode === 'swift'
    ? [t.round1, t.round2, t.pistolWin, t.round3]
    : [t.pistolRound, t.lostPistol, t.wonPistol, t.fullBuyBudget]

  return (
    <main>
      <header className="topbar">
        <div className="brand-block">
          <span className="brand-mark" />
          <div>
            <div className="brand-kicker">{t.kicker}</div>
            <div className="brand-name">Random Protocol</div>
            <h1>{t.heading}</h1>
          </div>
        </div>

        <div className="toolbar" aria-label={locale === 'de' ? 'Steuerung' : 'Roll controls'}>
          <div className="language-toggle" aria-label={t.language}>
            {['de', 'en'].map((language) => (
              <a
                href={LOCALE_PATHS[language]}
                className={locale === language ? 'active' : ''}
                aria-current={locale === language ? 'true' : undefined}
                hrefLang={language}
                onClick={(event) => switchLocale(event, language)}
                key={language}
              >
                {language.toUpperCase()}
              </a>
            ))}
          </div>
          <div className="segmented" data-tour="mode" aria-label={locale === 'de' ? 'Spielmodus' : 'Game mode'}>
            {['swift', 'unrated'].map((item) => (
              <button
                type="button"
                className={mode === item ? 'active' : ''}
                aria-pressed={mode === item}
                onClick={() => changeMode(item)}
                key={item}
              >
                {item === 'swift' ? t.swift : t.unrated}
              </button>
            ))}
          </div>

          <div className="squad-control" data-tour="squad">
            <span>{t.squad}</span>
            <div className="count-buttons">
              {[1, 2, 3, 4, 5].map((number) => (
                <button
                  type="button"
                  className={count === number ? 'active' : ''}
                  aria-label={`${number} ${locale === 'de' ? 'Spieler' : 'player'} ${t.squad}`}
                  aria-pressed={count === number}
                  disabled={number < claimedSize}
                  title={number < claimedSize ? t.liveSquadLocked : undefined}
                  onClick={() => changeCount(number)}
                  key={number}
                >
                  {number}
                </button>
              ))}
            </div>
          </div>

          <button
            className={`toolbar-button nsfw-toggle ${nsfw ? 'active' : ''}`}
            type="button"
            data-tour="nsfw"
            aria-pressed={nsfw}
            title={nsfw ? t.nsfwOn : t.nsfwOff}
            onClick={toggleNsfw}
          >
            18+
          </button>

          <button
            ref={liveButtonRef}
            className={`toolbar-button live-toggle ${room ? `live-${liveStatus}` : ''}`}
            type="button"
            data-tour="live"
            aria-pressed={Boolean(room)}
            title={room ? t.liveStop : joining ? t.liveJoinTitle : t.liveStartTitle}
            onClick={toggleLive}
          >
            <span className="live-dot" aria-hidden="true" />
            {room
              ? `${liveStatus === 'live' ? t.liveOn : liveStatus === 'connecting' ? t.liveConnecting : t.liveOffline}${liveStatus === 'live' && peers > 1 ? ` · ${peers}` : ''}`
              : joining ? t.liveJoin : t.liveStart}
          </button>

          <button className="primary-button" type="button" data-tour="roll" onClick={rollSquad}>
            <RerollIcon />
            {t.rollSquad}
          </button>
          <button
            className={`copy-button ${copied ? 'copied' : ''}`}
            type="button"
            data-tour="copy"
            onClick={copyLink}
          >
            {copied ? t.copied : t.copyLink}
          </button>
          <button className="toolbar-button" type="button" title={t.imageTitle} onClick={openPicture}>{t.imageButton}</button>
          <button
            className="toolbar-button tour-button"
            type="button"
            title={tourOpen ? t.tourSkip : t.tourHelp}
            aria-label={t.tourHelp}
            aria-expanded={tourOpen}
            onClick={toggleTour}
          >
            ?
          </button>
        </div>
      </header>

      <HouseRules
        level={level}
        balanced={balanced}
        limit={limit}
        owned={AGENTS.length - missingAgents(missing[0]).size}
        total={AGENTS.length}
        sound={soundOn}
        adult={nsfw}
        t={t}
        onLevel={changeLevel}
        onBalanced={() => setBalanced(!balanced)}
        onLimit={changeLimit}
        onAgents={() => setPicking(true)}
        onSound={toggleSound}
      />

      <section className="rules-strip" aria-label={t.rulesTitle}>
        <span className="eyebrow">{t.rulesTitle}</span>
        <span className="rule-line" />
        <p>{t.rules}</p>
        <p className="challenge-priority">{t.challengePriority}</p>
        {copyFailed && !invitePrompt ? <p className="copy-error" role="status">{t.copyFailed}</p> : null}
        {room ? (
          <p className={`live-hint ${liveStatus === 'live' ? '' : 'live-hint-down'}`}>
            {liveStatus === 'live'
              ? t.liveHint
              : liveReason === 'proxy' ? t.liveHintProxy : t.liveHintOffline}
          </p>
        ) : null}
        {liveActive ? (
          <p className="live-seat">
            {selfSeat < 0
              ? t.liveSeatNone
              : fillTemplate(t.liveSeatSelf, { n: selfSeat + 1, name: username })}
            <button type="button" className="micro-button match-button" onClick={match.ended ? () => setReportHidden(false) : endMatch}>
              {match.ended ? t.matchShow : t.matchEnd}
            </button>
          </p>
        ) : null}
        {liveActive && swapNotice ? (
          <p className={`live-swap-notice ${swapNotice.kind === 'done' ? 'live-swap-done' : ''}`} role="status">
            {swapNotice.kind === 'done' ? fillTemplate(t.liveSwapDone, { name: swapNotice.name })
              : swapNotice.kind === 'declined' ? fillTemplate(t.liveSwapDeclined, { name: swapNotice.name })
                : t.liveSwapRefused}
          </p>
        ) : null}
      </section>

      <section className="player-grid" aria-live="polite" ref={gridRef} onClickCapture={skipReveal}>
        {players.map((player, index) => (
          <PlayerCard
            player={player}
            index={index}
            name={cardName(index)}
            locked={locks[index]}
            exiting={index >= count}
            stagger={rollScope === 'all' ? index * CARD_STAGGER_MS : 0}
            booted={booted}
            owner={seats[index]}
            isSelf={index === selfSeat}
            nameEditable={!seats[index] || index === selfSeat}
            claimable={liveActive && index < count && !seats[index]}
            swappable={liveActive && selfSeat >= 0 && index !== selfSeat && Boolean(seats[index])}
            swapPending={Boolean(seats[index]) && outgoingSwap?.to === seats[index].id}
            tourAnchor={index === 0}
            unowned={isUnowned(index)}
            rerollsLeft={limit ? Math.max(0, limit - used[index]) : null}
            reveal={reveal}
            folded={folds[index] ?? (selfSeat >= 0 && index !== selfSeat)}
            strikes={match.strikes[index]}
            onStrike={liveActive ? (by) => strikeCard(index, by) : null}
            onFold={() => setFolds({ ...folds, [index]: !(folds[index] ?? (selfSeat >= 0 && index !== selfSeat)) })}
            onClaim={() => claimSlot(index)}
            onSwap={() => toggleSwap(index)}
            onNameChange={(value) => changeCardName(index, value)}
            onToggleLock={() => toggleLock(index)}
            onReroll={() => rerollPlayer(index)}
            locale={locale}
            t={t}
            key={index}
          />
        ))}
      </section>

      <section className="seo-content" aria-labelledby="about-randomizer">
        <div className="seo-intro">
          <span className="eyebrow">Random Protocol</span>
          <h2 id="about-randomizer">{t.seoTitle}</h2>
          <p>{t.seoIntro}</p>
        </div>
        <div className="seo-details">
          <article>
            <h3>{t.seoWhyTitle}</h3>
            <p>{t.seoWhy}</p>
          </article>
          <article>
            <h3>{t.seoLiveTitle}</h3>
            <p>{t.seoLive}</p>
          </article>
        </div>
      </section>

      <section className="how-band" aria-labelledby="how-heading">
        <div className="section-head">
          <span className="eyebrow">{t.howToEyebrow}</span>
          <h2 id="how-heading" tabIndex={-1}>{t.seoHowTitle}</h2>
          <span className="rule-line" />
        </div>
        <p className="how-lead">{t.seoHow}</p>
        <ol className="how-steps">
          {t.howToSteps.map((step, stepIndex) => (
            <li key={step.name}>
              <span className="how-no" aria-hidden="true">{String(stepIndex + 1).padStart(2, '0')}</span>
              <h3>{step.name}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="faq-section" aria-labelledby="faq-heading">
        <div className="section-head">
          <span className="eyebrow">FAQ</span>
          <h2 id="faq-heading" tabIndex={-1}>{t.faqTitle}</h2>
          <span className="rule-line" />
        </div>
        <div className="faq-grid">
          {t.faq.map((entry, faqIndex) => (
            <article key={entry.q}>
              <span className="faq-index" aria-hidden="true">{String(faqIndex + 1).padStart(2, '0')}</span>
              <div>
                <h3>{entry.q}</h3>
                <p>{entry.a}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <footer className="page-footer">
        <div className="footer-brand">
          <div className="footer-identity">
            <span className="brand-mark" />
            <div>
              <strong>Random Protocol</strong>
              <span>{t.kicker}</span>
            </div>
          </div>
          <p>{t.footerTagline}</p>
          <p className="footer-rights">{t.footerRights}</p>
        </div>

        <nav className="footer-nav" aria-label={t.footerNav}>
          <span className="eyebrow">{t.footerNav}</span>
          <a href="#how-heading" onClick={jumpToSection}>{t.footerHow}</a>
          <a href="#faq-heading" onClick={jumpToSection}>{t.footerFaq}</a>
          <span className="eyebrow footer-nav-gap">{t.footerLanguage}</span>
          {['en', 'de'].map((language) => (
            <a
              href={LOCALE_PATHS[language]}
              hrefLang={language}
              aria-current={locale === language ? 'true' : undefined}
              onClick={(event) => switchLocale(event, language)}
              key={language}
            >
              {language === 'de' ? 'Deutsch' : 'English'}
            </a>
          ))}
        </nav>

        <section className="budget-reference">
          <span className="eyebrow">{t.budgetReference} · {mode === 'swift' ? t.swift : t.unrated}</span>
          <div className="budget-chips">
            {budget.reference.map(([, value], index) => (
              <div className="budget-chip" key={budgetLabels[index]}>
                <span>{budgetLabels[index]}</span>
                <strong>{locale === 'de' ? value.replace(',', '.') : value} <small>CR</small></strong>
              </div>
            ))}
          </div>
          <p className="footer-explainer">{t.explainer}</p>
        </section>

        <p className="attribution">{t.attribution}<br /><span lang="en">{RIOT_NOTICE}</span></p>
      </footer>

      {tourOpen && !urgent && !invitePrompt && !picking && !picture ? (
        <Tour steps={t.tourSteps} t={t} locale={locale} onLocaleChange={applyLocale} onClose={closeTour} />
      ) : null}

      {picking && !urgent ? (
        <AgentPicker
          cards={(liveActive ? [0] : seeds.slice(0, count).map((_seed, index) => index))
            .map((index) => ({ index, label: liveActive ? username : playerNames[index] || String(index + 1) }))}
          codes={missing}
          locale={locale}
          t={t}
          onChange={changeMissing}
          onClose={closePicker}
        />
      ) : null}

      {picture && !urgent && !picking ? (
        <ShareImageDialog cards={picture.cards} words={picture.words} t={t} onClose={() => setPicture(null)} />
      ) : null}

      {showReport ? (
        <MatchReport
          entries={players.slice(0, count).map((player, index) => ({
            index,
            name: cardName(index) || `${t.player} ${index + 1}`,
            agent: player.agent.name,
            image: player.agent.image,
            strikes: match.strikes[index],
          }))}
          t={t}
          onNewMatch={startNewMatch}
          onClose={() => setReportHidden(true)}
        />
      ) : null}

      {invitePrompt && !urgent && !picking && !picture ? (
        <LiveInviteDialog
          link={shareLink}
          status={liveStatus}
          copied={copied}
          copyFailed={copyFailed}
          t={t}
          onCopy={() => copyShareLink(shareLink)}
          onClose={dismissInvite}
        />
      ) : null}

      {namePrompt ? (
        <LiveNameDialog
          kind={namePrompt.kind}
          initialName={username}
          t={t}
          onConfirm={confirmLiveName}
          onCancel={dismissLiveName}
        />
      ) : null}

      {showSwap ? (
        <LiveSwapDialog
          request={incomingSwap}
          mineSlot={selfSeat}
          mineAgent={players[selfSeat]?.agent.name}
          theirAgent={players[incomingSwap.slot]?.agent.name}
          t={t}
          onAccept={() => answerSwap(true)}
          onDecline={() => answerSwap(false)}
        />
      ) : null}
    </main>
  )
}

export default App
