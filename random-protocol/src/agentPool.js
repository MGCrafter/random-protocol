import { sanitizeMissing } from './liveState.js'

/** Every account has these from the start, so nobody can be left without one. */
export const STARTERS = ['Brimstone', 'Jett', 'Phoenix', 'Sage', 'Sova']

/**
 * Append only. What a player has not unlocked is stored in their browser and
 * sent through rooms as one bit per position in this list, so moving an entry
 * would silently change everybody's selection.
 */
export const AGENT_ORDER = [
  'Brimstone', 'Viper', 'Omen', 'Killjoy', 'Cypher', 'Sova', 'Sage', 'Phoenix', 'Jett', 'Reyna',
  'Raze', 'Breach', 'Skye', 'Yoru', 'Astra', 'KAY/O', 'Chamber', 'Neon', 'Fade', 'Harbor',
  'Gekko', 'Deadlock', 'Iso', 'Clove', 'Vyse', 'Tejo', 'Waylay', 'Veto', 'Miks', 'Hush',
]

// It says what is missing rather than what is owned: an empty code is somebody
// who never opened the selection, and an agent released later counts as owned
// until its player says otherwise.
export function encodeMissing(names) {
  const missing = new Set(names)
  const bits = AGENT_ORDER.reduce(
    (sum, name, position) => (missing.has(name) && !STARTERS.includes(name) ? sum + 2 ** position : sum),
    0,
  )
  return bits ? bits.toString(36) : ''
}

export function missingAgents(code) {
  const bits = Number.parseInt(sanitizeMissing(code) || '0', 36)
  return new Set(AGENT_ORDER.filter((name, position) =>
    !STARTERS.includes(name) && Math.floor(bits / 2 ** position) % 2 === 1))
}

export function ownsAgent(code, name) {
  return !missingAgents(code).has(name)
}
