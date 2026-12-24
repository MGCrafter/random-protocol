import { useState } from 'react'
import { STARTERS, encodeMissing, missingAgents } from './agentPool.js'
import Dialog from './Dialog.jsx'
import { ROLE_COLORS } from './game.js'
import { AGENTS } from './gameData.generated.js'

const ROLES = Object.keys(ROLE_COLORS)

/**
 * Ticks off which agents somebody has unlocked. In a room everybody does this
 * for themselves; without one a single person may roll for the whole squad, so
 * every card has its own selection.
 */
export default function AgentPicker({ cards, codes, locale, t, onChange, onClose }) {
  const [current, setCurrent] = useState(cards[0].index)
  const missing = missingAgents(codes[current])
  const toggle = (name) => {
    const next = new Set(missing)
    if (!next.delete(name)) next.add(name)
    onChange(current, encodeMissing(next))
  }

  return (
    <Dialog id="agents-title" eyebrow={t.myAgents} title={t.agentsTitle} className="agent-dialog" onClose={onClose}>
      <p className="name-lead">{t.agentsLead}</p>
      {cards.length > 1 ? (
        <div className="agent-cards count-buttons" role="group" aria-label={t.squad}>
          {cards.map(({ index, label }) => (
            <button type="button" key={index} className={index === current ? 'active' : ''} aria-pressed={index === current} onClick={() => setCurrent(index)}>
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="agent-roles">
        {ROLES.map((role) => {
          const agents = AGENTS.filter((agent) => agent.role === role)
          return (
            <fieldset key={role} style={{ '--role-color': ROLE_COLORS[role] }}>
              <legend>{locale === 'de' ? agents[0].roleDe : role}</legend>
              {agents.map((agent) => {
                const starter = STARTERS.includes(agent.name)
                const owned = !missing.has(agent.name)
                return (
                  <button
                    type="button"
                    key={agent.name}
                    className={`agent-pick ${owned ? 'owned' : ''}`}
                    aria-pressed={owned}
                    disabled={starter}
                    title={starter ? `${agent.name} · ${t.agentsStarter}` : agent.name}
                    onClick={() => toggle(agent.name)}
                  >
                    <img src={agent.image} alt="" width="44" height="44" loading="lazy" decoding="async" />
                    <span>{agent.name}</span>
                  </button>
                )
              })}
            </fieldset>
          )
        })}
      </div>

      <div className="name-actions agent-actions">
        <button type="button" className="copy-button" onClick={() => onChange(current, encodeMissing(AGENTS.map((agent) => agent.name)))}>{t.agentsStarters}</button>
        <button type="button" className="copy-button" onClick={() => onChange(current, '')}>{t.agentsAll}</button>
        <button type="button" className="primary-button" onClick={onClose}>{t.agentsDone}</button>
      </div>
    </Dialog>
  )
}
