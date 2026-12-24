import { missingAgents } from './agentPool.js'
import { buildPlayer, newSeed, preferredAgent, seatAgents } from './game.js'
import { AGENTS } from './gameData.generated.js'

/**
 * Finds the seeds for a roll that follows the house rules.
 *
 * The rules live here and not in buildSquad: a seed means the same card on
 * every screen and in every link, whatever its viewer has unlocked. A rule only
 * decides which seeds get picked. That happens in two steps, first the agents
 * and then a seed for each that asks for exactly this one.
 */

const ALL_ROLES = 4
const SQUAD_TRIES = 400
const SEED_TRIES = 5000

// What a roll is worth avoiding, most important first.
const COST = { unowned: 1000, stuck: 500, moved: 50, role: 5, same: 1 }

const pickFrom = (items) => items[Math.floor(Math.random() * items.length)]

/** How many roles are absent that a squad of this size could still cover. */
function missingRoles(seated) {
  return Math.min(seated.length, ALL_ROLES) - new Set(seated.map((agent) => AGENTS[agent].role)).size
}

/** A seed that gives this seat this agent, or null should the factory never deliver one. */
function seedFor(agent, index, mode, seedFactory, accept = () => true) {
  for (let attempt = 0; attempt < SEED_TRIES; attempt += 1) {
    const seed = seedFactory()
    if (preferredAgent(seed, mode, index) === agent && accept(seed)) return seed
  }
  return null
}

/** Whether a seed's dare is one nobody else in the squad has. */
function freshDare(index, mode, { nsfw, level }, others) {
  const dareOf = (seed, seat) => buildPlayer(seat, seed, mode, new Set(), 400, 'en', nsfw, level).dare
  const taken = new Set(others.map(([seed, seat]) => dareOf(seed, seat)))
  return (seed) => !taken.has(dareOf(seed, index))
}

const ownedBy = (missing) => Array.from({ length: 5 }, (_, index) => {
  const gone = missingAgents(missing?.[index])
  return new Set(AGENTS.flatMap((agent, position) => (gone.has(agent.name) ? [] : [position])))
})

export function rerollPlayerSeed(seeds, index, mode, {
  count = seeds.length, locks = [], missing = [], balanced = false, nsfw = false, level = 0, seedFactory = newSeed,
} = {}) {
  if (locks[index]) return seeds
  const size = Math.min(Math.max(count, index + 1), seeds.length)
  const wants = seeds.slice(0, size).map((seed, seat) => preferredAgent(seed, mode, seat))
  const before = seatAgents(wants)
  const owned = ownedBy(missing)

  // Keeping the agent and changing the rest of the card is always possible. It
  // is what remains when locks or small selections leave nothing else.
  let lowest = COST.stuck + (owned[index].has(before[index]) ? 0 : COST.unowned)
  let best = [wants[index]]
  for (let agent = 0; agent < AGENTS.length; agent += 1) {
    if (agent === before[index]) continue
    const after = seatAgents(wants.map((want, seat) => (seat === index ? agent : want)))
    // Somebody above holds this one, so the card would slide on to another.
    if (after[index] !== agent) continue
    // Two players can want the same agent. Letting go of it then moves the one
    // who had to step aside, which a lock forbids and everybody else dislikes.
    const moved = after.flatMap((seated, seat) => (seat !== index && seated !== before[seat] ? [seat] : []))
    if (moved.some((seat) => locks[seat])) continue
    const cost = (owned[index].has(agent) ? 0 : COST.unowned)
      + moved.reduce((sum, seat) => sum + COST.moved + (owned[seat].has(after[seat]) ? 0 : COST.unowned), 0)
      + (balanced ? missingRoles(after) * COST.role : 0)
    if (cost < lowest) {
      lowest = cost
      best = []
    }
    if (cost === lowest) best.push(agent)
  }

  const loadout = (seed) => JSON.stringify(buildPlayer(index, seed, mode))
  const others = seeds.slice(0, size).flatMap((seed, seat) => (seat === index ? [] : [[seed, seat]]))
  const isFresh = freshDare(index, mode, { nsfw, level }, others)
  const seed = seedFor(pickFrom(best), index, mode, seedFactory, (next) => loadout(next) !== loadout(seeds[index]) && isFresh(next))
  return seed === null ? seeds : seeds.map((old, seat) => (seat === index ? seed : old))
}

/**
 * Another mode gives every seed another agent, and a larger squad brings in
 * seeds nobody chose. This rerolls the cards that break a rule because of it
 * and leaves the others as they came.
 */
export function settleSeeds(seeds, mode, options = {}) {
  const { count = seeds.length, locks = [], missing = [], balanced = false } = options
  const owned = ownedBy(missing)
  const seated = (current) => seatAgents(current.slice(0, count).map((seed, seat) => preferredAgent(seed, mode, seat)))
  let current = seeds
  for (let seat = 0; seat < count; seat += 1) {
    if (!locks[seat] && !owned[seat].has(seated(current)[seat])) current = rerollPlayerSeed(current, seat, mode, options)
  }
  for (let attempt = 0; balanced && attempt < count; attempt += 1) {
    const roles = seated(current).map((agent) => AGENTS[agent].role)
    const doubled = roles.flatMap((role, seat) => (!locks[seat] && roles.indexOf(role) !== roles.lastIndexOf(role) ? [seat] : []))
    if (!missingRoles(seated(current)) || !doubled.length) break
    current = rerollPlayerSeed(current, pickFrom(doubled), mode, options)
  }
  return current
}

export function rerollSquadSeeds(seeds, mode, {
  count = seeds.length, locks = [], missing = [], balanced = false, nsfw = false, level = 0, seedFactory = newSeed,
} = {}) {
  const wants = seeds.slice(0, count).map((seed, seat) => preferredAgent(seed, mode, seat))
  const before = seatAgents(wants)
  const owned = ownedBy(missing)
  const open = wants.flatMap((_want, seat) => (locks[seat] ? [] : [seat]))
  if (!open.length) return seeds

  let best = null
  for (let attempt = 0; attempt < SQUAD_TRIES && best?.cost !== 0; attempt += 1) {
    const taken = new Set(before.filter((_agent, seat) => locks[seat]))
    const next = [...wants]
    // Whoever owns the fewest agents chooses first, or the others take them all.
    const order = [...open].sort((a, b) => owned[a].size - owned[b].size || Math.random() - 0.5)
    let cost = 0
    for (const seat of order) {
      const free = [...owned[seat]].filter((agent) => !taken.has(agent))
      const fresh = free.filter((agent) => agent !== before[seat])
      const anybody = AGENTS.map((_agent, position) => position).filter((agent) => !taken.has(agent))
      cost += fresh.length ? 0 : free.length ? COST.same : COST.unowned
      next[seat] = pickFrom(fresh.length ? fresh : free.length ? free : anybody)
      taken.add(next[seat])
    }
    const after = seatAgents(next)
    if (after.some((agent, seat) => agent !== (locks[seat] ? before[seat] : next[seat]))) continue
    if (balanced) cost += missingRoles(after) * COST.role
    if (!best || cost < best.cost) best = { cost, next }
  }

  // A locked player who was pushed off the agent an open card holds would take
  // it back. No free choice avoids that, so the cards are rolled one by one.
  if (!best) {
    return open.reduce((current, seat) =>
      rerollPlayerSeed(current, seat, mode, { count, locks, missing, balanced, nsfw, level, seedFactory }), seeds)
  }
  const rolled = [...seeds]
  const settled = before.flatMap((_agent, seat) => (locks[seat] ? [[seeds[seat], seat]] : []))
  for (const seat of open) {
    rolled[seat] = seedFor(best.next[seat], seat, mode, seedFactory, freshDare(seat, mode, { nsfw, level }, settled)) ?? seeds[seat]
    settled.push([rolled[seat], seat])
  }
  return rolled
}
