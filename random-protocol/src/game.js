import { AGENTS, WEAPONS } from './gameData.generated.js'
import { DARE_PAIRS } from './dares.js'
import { NSFW_DARE_PAIRS } from './daresNsfw.js'
import { clipName } from './liveState.js'

export const ROLE_COLORS = {
  Duelist: '#ff4655',
  Initiator: '#3adbc1',
  Controller: '#9b8cff',
  Sentinel: '#e8c56a',
}

export const SHIELDS = [
  { name: 'Heavy Shield', price: 1000 },
  { name: 'Regen Shield', price: 650 },
  { name: 'Light Shield', price: 400 },
  { name: 'No shield', price: 0 },
]

export const MODE_BUDGETS = {
  swift: {
    pistol: 800,
    eco: 2400,
    ecoReserve: 400,
    full: 4250,
    reference: [
      ['Round 1', '800'],
      ['Round 2', '2,400'],
      ['Pistol win', '3,000'],
      ['Round 3+', '4,250'],
    ],
  },
  unrated: {
    pistol: 800,
    // What a lost pistol round leaves. Gun and shield may take all of it: with
    // 400 held back for utility no gun would fit next to a Heavy Shield, and
    // the Judge could not come up at all.
    eco: 2000,
    ecoReserve: 0,
    full: 5400,
    reference: [
      ['Pistol', '800'],
      ['After lost pistol', '~2,000'],
      ['After won pistol', '~3,400'],
      ['Full buy', '5,400'],
    ],
  },
}

const pistolNames = new Set(['Classic', 'Shorty', 'Frenzy', 'Ghost', 'Bandit', 'Sheriff'])
const ecoNames = new Set(['Bucky', 'Marshal', 'Stinger', 'Spectre', 'Ares', 'Judge'])
const fullNames = new Set(['Bulldog', 'Guardian', 'Outlaw', 'Phantom', 'Vandal', 'Warden', 'Odin', 'Operator'])

export const PISTOLS = WEAPONS.filter((weapon) => pistolNames.has(weapon.name))
export const ECO_WEAPONS = WEAPONS.filter((weapon) => ecoNames.has(weapon.name))
export const FULL_WEAPONS = WEAPONS.filter((weapon) => fullNames.has(weapon.name))

export function newSeed() {
  const values = new Uint32Array(1)
  globalThis.crypto?.getRandomValues?.(values)
  const value = values[0] || Math.floor(Math.random() * 0xffffffff)
  return value.toString(36).padStart(6, '0').slice(0, 6)
}

export function freshSeeds() {
  return Array.from({ length: 5 }, newSeed)
}

/**
 * The squad a visitor sees before rolling anything. It is fixed on purpose: the
 * page is prerendered at build time, and a random start squad would make the
 * client replace that HTML on load — a visible jump and a Cumulative Layout
 * Shift penalty. Swap in freshSeeds() here to go back to a random first paint.
 */
export const DEFAULT_SEEDS = ['ex4xuu', 'drfe4i', 'w3t5a8', 'ymf6te', '1veood']

export function parseRollHash(hash) {
  const query = new URLSearchParams((hash || '').replace(/^#/, ''))
  const rawSeeds = (query.get('s') || '').split('-').filter(Boolean)
  const parsedCount = Number.parseInt(query.get('p'), 10)
  return {
    seeds: rawSeeds.length === 5 ? rawSeeds : null,
    mode: ['swift', 'unrated'].includes(query.get('m')) ? query.get('m') : null,
    count: parsedCount >= 1 && parsedCount <= 5 ? parsedCount : null,
    locale: ['de', 'en'].includes(query.get('l')) ? query.get('l') : null,
    names: Array.from({ length: 5 }, (_, index) => clipName(query.get(`n${index}`) || '')),
    nsfw: query.get('x') === '1',
    room: sanitizeRoomCode(query.get('r')),
  }
}

export function sanitizeRoomCode(code) {
  return /^[a-z0-9]{4,12}$/.test(code || '') ? code : null
}

export function serializeRollHash({ seeds, mode, count, locale = 'en', names = [], nsfw = false, room = null }) {
  const nameParams = names
    .map((name, index) => name?.trim() ? `&n${index}=${encodeURIComponent(clipName(name.trim()))}` : '')
    .join('')
  const nsfwParam = nsfw ? '&x=1' : ''
  const roomParam = sanitizeRoomCode(room) ? `&r=${room}` : ''
  return `#s=${seeds.join('-')}&m=${mode}&p=${count}&l=${locale}${nameParams}${nsfwParam}${roomParam}`
}

export function seededRandom(input) {
  let state = 2166136261
  for (let index = 0; index < input.length; index += 1) {
    state ^= input.charCodeAt(index)
    state = Math.imul(state, 16777619)
  }
  return () => {
    state |= 0
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function pick(items, random) {
  return items[Math.floor(random() * items.length)]
}

export function darePool(nsfw) {
  return nsfw ? [...DARE_PAIRS, ...NSFW_DARE_PAIRS] : DARE_PAIRS
}

// Linear probing keeps the roster unique without letting one player's roll shift
// the agent of anybody else who is not directly blocking them.
function claimAgent(preferredIndex, takenAgents) {
  for (let offset = 0; offset < AGENTS.length; offset += 1) {
    const agent = AGENTS[(preferredIndex + offset) % AGENTS.length]
    if (!takenAgents.has(agent.name)) {
      takenAgents.add(agent.name)
      return agent
    }
  }
  return AGENTS[preferredIndex]
}

export function buildPlayer(index, seed, mode, takenAgents = new Set(), abilityReserve = 400, locale = 'en', nsfw = false) {
  const random = seededRandom(`${seed}|${mode}|${index}`)
  // Always draw against the full roster so a collision never shifts the rest of the stream.
  const agent = claimAgent(Math.floor(random() * AGENTS.length), takenAgents)

  const budgets = MODE_BUDGETS[mode]
  const shield = pick(SHIELDS, random)
  const pistolPool = PISTOLS.filter((weapon) => weapon.price <= budgets.pistol)
  const ecoPool = ECO_WEAPONS.filter((weapon) => weapon.price + shield.price <= budgets.eco - budgets.ecoReserve)
  const fullPool = FULL_WEAPONS.filter((weapon) => weapon.price + shield.price <= budgets.full - abilityReserve)
  const pistol = pick(pistolPool.length ? pistolPool : [PISTOLS[0]], random)
  const eco = pick(ecoPool.length ? ecoPool : [ECO_WEAPONS[0]], random)
  const full = pick(fullPool.length ? fullPool : [FULL_WEAPONS[0]], random)
  const abilityIndex = Math.floor(random() * 3)
  const dare = pick(darePool(nsfw), random)

  return {
    agent,
    roleColor: ROLE_COLORS[agent.role],
    shield,
    weapons: [
      { ...pistol, slot: 'Pistol', tint: '#8d9aa7' },
      { ...eco, slot: 'Eco gun', tint: '#3adbc1' },
      { ...full, slot: 'Full buy', tint: '#ff4655' },
    ],
    banned: `${['C', 'Q', 'E'][abilityIndex]} · ${(locale === 'de' ? agent.abilitiesDe : agent.abilities)[abilityIndex]}`,
    dare: dare[locale],
    punishment: dare.punishment[locale],
    nsfwDare: dare.nsfw === true,
  }
}

export function buildSquad(seeds, count, mode, abilityReserve = 400, locale = 'en', nsfw = false) {
  const takenAgents = new Set()
  return Array.from({ length: count }, (_, index) =>
    buildPlayer(index, seeds[index], mode, takenAgents, abilityReserve, locale, nsfw),
  )
}

function samePlayer(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function rerollPlayerSeed(
  seeds,
  index,
  mode,
  locale = 'en',
  seedFactory = newSeed,
  count = seeds.length,
  maxAttempts = 240,
  locks = [],
) {
  if (locks[index]) return seeds
  const squadSize = Math.min(Math.max(count, index + 1), seeds.length)
  const baseline = buildSquad(seeds, squadSize, mode, 400, locale)
  let fallback = null
  let sameAgentFallback = null
  const hasLocks = locks.slice(0, squadSize).some(Boolean)

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidateSeeds = seeds.map((seed, seedIndex) => (seedIndex === index ? seedFactory() : seed))
    const candidate = buildSquad(candidateSeeds, squadSize, mode, 400, locale)
    // Unique-agent probing can move another card even when its seed stays fixed.
    if (candidate.some((player, playerIndex) => locks[playerIndex] && !samePlayer(player, baseline[playerIndex]))) continue

    const disturbed = candidate.reduce(
      (total, player, playerIndex) =>
        playerIndex === index || samePlayer(player, baseline[playerIndex]) ? total : total + 1,
      0,
    )
    if (candidate[index].agent.name === baseline[index].agent.name) {
      // A locked neighbour may be displaced from exactly this agent. Releasing
      // it would change their card, so keep the agent and roll a fresh loadout.
      if (hasLocks && !samePlayer(candidate[index], baseline[index]) &&
        (!sameAgentFallback || disturbed < sameAgentFallback.disturbed)) {
        sameAgentFallback = { seeds: candidateSeeds, disturbed }
      }
      continue
    }
    if (disturbed === 0) return candidateSeeds
    if (!fallback || disturbed < fallback.disturbed) fallback = { seeds: candidateSeeds, disturbed }
  }

  // A squad can lock itself into a state where this player cannot move at all:
  // the neighbour wanted exactly this agent and was only pushed off it, so the
  // moment this player releases it the neighbour takes it back. Demanding that
  // everybody else stays byte-identical leaves the button permanently dead
  // there, so the roll that disturbs the fewest teammates wins instead.
  return fallback?.seeds ?? sameAgentFallback?.seeds ?? seeds
}

export function rerollUnlockedSeeds(seeds, locks, mode, locale = 'en', seedFactory = newSeed, count = seeds.length) {
  return seeds.reduce(
    (current, _seed, index) => locks[index] || index >= count
      ? current
      : rerollPlayerSeed(current, index, mode, locale, seedFactory, count, undefined, locks),
    seeds,
  )
}
