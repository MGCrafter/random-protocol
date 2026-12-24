import { describe, expect, it } from 'vitest'
import { DARES, DARES_DE, DARE_PAIRS } from './dares.js'
import { NSFW_DARE_PAIRS } from './daresNsfw.js'
import { existsSync } from 'node:fs'
import { AGENTS, WEAPONS } from './gameData.generated.js'
import PUNISHMENTS from './data/punishments.json' with { type: 'json' }
import {
  FULL_WEAPONS,
  ECO_WEAPONS,
  PISTOLS,
  MODE_BUDGETS,
  buildPlayer,
  buildSquad,
  freshSeeds,
  parseRollHash,
  serializeRollHash,
} from './game.js'
import { rerollPlayerSeed, rerollSquadSeeds } from './reroll.js'

describe('Random Protocol generation', () => {
  const seeds = ['alpha1', 'bravo2', 'charl3', 'delta4', 'echo55']

  it('reproduces an identical squad from the same inputs', () => {
    expect(buildSquad(seeds, 5, 'swift')).toEqual(buildSquad(seeds, 5, 'swift'))
  })

  it('keeps agents unique inside a five-player squad', () => {
    const names = buildSquad(seeds, 5, 'unrated').map((player) => player.agent.name)
    expect(new Set(names).size).toBe(5)
  })

  it('respects shield, reserve, and weapon budgets', () => {
    for (const mode of ['swift', 'unrated']) {
      const players = buildSquad(seeds, 5, mode)
      for (const player of players) {
        expect(player.weapons[0].price).toBeLessThanOrEqual(MODE_BUDGETS[mode].pistol)
        expect(player.weapons[1].price + player.shield.price)
          .toBeLessThanOrEqual(MODE_BUDGETS[mode].eco - MODE_BUDGETS[mode].ecoReserve)
        expect(player.weapons[2].price + player.shield.price).toBeLessThanOrEqual(MODE_BUDGETS[mode].full - 400)
      }
    }
  })

  // A weapon that is listed but filtered out everywhere is one nobody notices
  // is missing: the Sheriff sat in the pool without ever coming up.
  it('can roll every listed weapon in at least one mode', () => {
    const rolled = new Set()
    for (const mode of ['swift', 'unrated']) {
      for (let index = 0; index < 1500; index += 1) {
        for (const weapon of buildPlayer(0, `pool${index}`, mode).weapons) rolled.add(weapon.name)
      }
    }
    expect(WEAPONS.map((weapon) => weapon.name).filter((name) => !rolled.has(name))).toEqual([])
  })

  it('keeps the eco buy inside the credits the page shows for a lost pistol round', () => {
    const shown = Number(MODE_BUDGETS.unrated.reference[1][1].replace(/\D/g, ''))
    expect(MODE_BUDGETS.unrated.eco).toBe(shown)
    for (let index = 0; index < 1500; index += 1) {
      const player = buildPlayer(0, `eco${index}`, 'unrated')
      expect(player.weapons[1].price + player.shield.price).toBeLessThanOrEqual(shown)
    }
  })

  it('never rolls an Operator in Swiftplay but retains it in the Unrated pool', () => {
    expect(MODE_BUDGETS.swift.full).toBeLessThan(FULL_WEAPONS.find((weapon) => weapon.name === 'Operator').price)
    for (let index = 0; index < 100; index += 1) {
      expect(buildPlayer(0, `seed${index}`, 'swift').weapons[2].name).not.toBe('Operator')
    }
  })

  it('rolls Warden as a 2,900-credit full-buy rifle in both modes with a real local asset', () => {
    const warden = WEAPONS.find((weapon) => weapon.name === 'Warden')
    expect(warden).toMatchObject({ price: 2900, category: 'Rifle', image: '/assets/weapons/warden.png' })
    expect(existsSync(new URL(`../public${warden.image}`, import.meta.url))).toBe(true)
    expect(FULL_WEAPONS).toContain(warden)
    expect(PISTOLS).not.toContain(warden)
    expect(ECO_WEAPONS).not.toContain(warden)

    for (const mode of ['swift', 'unrated']) {
      const wardenRolls = Array.from({ length: 256 }, (_, index) => buildPlayer(0, `warden${index}`, mode))
        .filter((player) => player.weapons[2].name === 'Warden')
      expect(wardenRolls.length).toBeGreaterThan(0)
      for (const player of wardenRolls) {
        expect(player.weapons[2].price + player.shield.price + 400).toBeLessThanOrEqual(MODE_BUDGETS[mode].full)
      }
    }
  })

  it('can roll Hush, and has a portrait and three bannable abilities for every agent', () => {
    expect(AGENTS.find((agent) => agent.name === 'Hush')).toMatchObject({
      role: 'Duelist', roleDe: 'Duellant', abilities: ['Flow', 'Flashbulb', 'Displacement'],
    })
    expect(Array.from({ length: 400 }, (_, index) => buildPlayer(0, `hush${index}`, 'swift').agent.name)).toContain('Hush')

    for (const agent of AGENTS) {
      expect(agent.abilities.filter(Boolean)).toHaveLength(3)
      expect(agent.abilitiesDe.filter(Boolean)).toHaveLength(3)
      expect(existsSync(new URL(`../public${agent.image}`, import.meta.url))).toBe(true)
    }
  })

  it('keeps Bandit available as a 600-credit pistol alongside the new rifle', () => {
    expect(PISTOLS.find((weapon) => weapon.name === 'Bandit')).toMatchObject({ price: 600, category: 'Sidearm' })
    expect(Array.from({ length: 100 }, (_, index) => buildPlayer(0, `bandit${index}`, 'swift').weapons[0].name))
      .toContain('Bandit')
  })

  it('ships matching broad dare pools without duplicates', () => {
    expect(DARES.length).toBeGreaterThanOrEqual(70)
    expect(DARES_DE).toHaveLength(DARES.length)
    expect(DARE_PAIRS).toHaveLength(DARES.length)
    expect(DARE_PAIRS.every(({ en, de, punishment }) =>
      en.length > 20 && de.length > 20 && punishment.en.length > 24 && punishment.de.length > 24,
    )).toBe(true)
    expect(new Set(DARES).size).toBe(DARES.length)
    expect(new Set(DARES_DE).size).toBe(DARES_DE.length)
  })

  it('localizes text without changing the rolled agent or loadout', () => {
    const english = buildSquad(seeds, 5, 'swift', 400, 'en')
    const german = buildSquad(seeds, 5, 'swift', 400, 'de')
    expect(german.map((player) => player.agent.name)).toEqual(english.map((player) => player.agent.name))
    expect(german.map((player) => player.weapons)).toEqual(english.map((player) => player.weapons))
    expect(german[0].dare).not.toBe(english[0].dare)
    expect(german[0].punishment).not.toBe(english[0].punishment)
    expect(Object.values(PUNISHMENTS.standard).map((entry) => entry.de)).toContain(german[0].punishment)
  })

  it('round-trips the share hash, player names, and rejects malformed values', () => {
    const names = ['Jessy', 'Äther Mage', '', 'Player & Four', '五']
    const hash = serializeRollHash({ seeds, mode: 'unrated', count: 3, locale: 'de', names, nsfw: true, room: 'ab12cd' })
    expect(parseRollHash(hash)).toEqual({
      seeds,
      mode: 'unrated',
      count: 3,
      locale: 'de',
      names,
      nsfw: true,
      room: 'ab12cd',
      level: 0,
      balanced: false,
      limit: 0,
      used: [0, 0, 0, 0, 0],
    })
    expect(parseRollHash('#s=bad&m=ranked&p=9&l=fr&x=yes&r=NOPE!')).toEqual({
      seeds: null,
      mode: null,
      count: null,
      locale: null,
      names: ['', '', '', '', ''],
      nsfw: false,
      room: null,
      level: 0,
      balanced: false,
      limit: 0,
      used: [0, 0, 0, 0, 0],
    })
  })

  it('carries difficulty, balance and spent rerolls, and leaves plain links as they were', () => {
    const plain = { seeds, mode: 'swift', count: 5, names: [] }
    expect(serializeRollHash(plain)).toBe(`#s=${seeds.join('-')}&m=swift&p=5&l=en`)
    const rules = { level: 3, balanced: true, limit: 2, used: [0, 1, 0, 0, 2] }
    expect(parseRollHash(serializeRollHash({ ...plain, ...rules }))).toMatchObject(rules)
    expect(parseRollHash('#d=9&b=yes&w=-1&u=0a999')).toMatchObject({ level: 0, balanced: false, limit: 0, used: [0, 0, 0, 0, 0] })
  })

  it('draws only dares of the chosen difficulty and changes nothing else on the card', () => {
    const levelOf = new Map([...DARE_PAIRS, ...NSFW_DARE_PAIRS].map((dare) => [dare.en, dare.level ?? dare.tier]))
    for (const level of [1, 2, 3, 4]) {
      for (let index = 0; index < 120; index += 1) {
        const all = buildPlayer(0, `level${index}`, 'swift')
        const some = buildPlayer(0, `level${index}`, 'swift', new Set(), 400, 'en', index % 2 === 0, level)
        expect(levelOf.get(some.dare)).toBe(level)
        expect([some.agent, some.weapons, some.shield, some.banned]).toEqual([all.agent, all.weapons, all.shield, all.banned])
      }
    }
  })

  // Cutting a name in the middle of an emoji leaves half a character behind,
  // which encodeURIComponent refuses with an exception while the page renders.
  it('survives a name whose limit falls inside an emoji', () => {
    const long = `${'a'.repeat(23)}\u{1f600}`
    const [parsed] = parseRollHash(`#s=a-b-c-d-e&n0=${encodeURIComponent(long)}`).names
    expect(parsed).toBe('a'.repeat(23))
    for (const name of [parsed, long, 'half \ud83d', '\ude00 half']) {
      const hash = serializeRollHash({ seeds, mode: 'swift', count: 1, names: [name] })
      expect(parseRollHash(hash).names[0].isWellFormed()).toBe(true)
    }
    const kept = `${'a'.repeat(22)}\u{1f600}`
    expect(parseRollHash(serializeRollHash({ seeds, mode: 'swift', count: 1, names: [kept] })).names[0]).toBe(kept)
  })

  it('only mixes 18+ dares in when the switch is on, without touching the loadout', () => {
    const clean = buildSquad(seeds, 5, 'swift', 400, 'de', false)
    const spicy = buildSquad(seeds, 5, 'swift', 400, 'de', true)

    expect(clean.every((player) => player.nsfwDare === false)).toBe(true)
    const spicyHits = Array.from({ length: 40 }, (_, index) =>
      buildPlayer(0, `spice${index}`, 'swift', new Set(), 400, 'de', true).nsfwDare,
    ).filter(Boolean)
    expect(spicyHits.length).toBeGreaterThan(4)
    expect(spicy.map((player) => player.agent.name)).toEqual(clean.map((player) => player.agent.name))
    expect(spicy.map((player) => player.weapons)).toEqual(clean.map((player) => player.weapons))
    expect(NSFW_DARE_PAIRS.every(({ en, de, punishment }) =>
      en.length > 20 && de.length > 20 && punishment.en.length > 24 && punishment.de.length > 24,
    )).toBe(true)
    expect(new Set(NSFW_DARE_PAIRS.map(({ de }) => de)).size).toBe(NSFW_DARE_PAIRS.length)
  })

  it('rerolls exactly one complete card without changing cards below it', () => {
    let counter = 0
    const seedFactory = () => `single-${counter += 1}`
    // Five players who each want a different agent. Where two want the same one,
    // a reroll may have to move a second card; that case has its own tests below.
    const distinct = [...seeds.slice(0, 4), 'foxtr6']
    const before = buildSquad(distinct, 5, 'swift', 400, 'de')
    for (const index of [0, 1, 2, 3, 4]) {
      expect(buildPlayer(index, distinct[index], 'swift').agent.name).toBe(before[index].agent.name)
    }
    const nextSeeds = rerollPlayerSeed(distinct, 1, 'swift', { seedFactory })
    const after = buildSquad(nextSeeds, 5, 'swift', 400, 'de')

    expect(after[1]).not.toEqual(before[1])
    expect(after.filter((_player, index) => index !== 1)).toEqual(
      before.filter((_player, index) => index !== 1),
    )
  })

  it('reaches a wide agent pool on every card instead of locking a slot to one agent', () => {
    for (const index of [0, 1, 2, 3, 4]) {
      let counter = 0
      const seedFactory = () => `variety-${index}-${counter += 1}`
      let current = seeds
      const rolled = new Set()
      for (let attempt = 0; attempt < 25; attempt += 1) {
        current = rerollPlayerSeed(current, index, 'swift', { seedFactory })
        rolled.add(buildSquad(current, 5, 'swift', 400, 'de')[index].agent.name)
      }
      expect(rolled.size).toBeGreaterThan(10)
    }
  })

  it('rerolls a card without being constrained by players outside the squad size', () => {
    let counter = 0
    const seedFactory = () => `sized-${counter += 1}`
    const before = buildSquad(seeds, 3, 'swift', 400, 'de')
    const nextSeeds = rerollPlayerSeed(seeds, 2, 'swift', { seedFactory, count: 3 })
    const after = buildSquad(nextSeeds, 3, 'swift', 400, 'de')

    expect(after[2].agent.name).not.toBe(before[2].agent.name)
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2))
  })

  it('keeps every part of locked cards unchanged during a squad reroll', () => {
    let counter = 0
    const seedFactory = () => `squad-${counter += 1}`
    const locks = [false, true, false, true, false]
    const before = buildSquad(seeds, 5, 'unrated', 400, 'de')
    const nextSeeds = rerollSquadSeeds(seeds, 'unrated', { locks, seedFactory })
    const after = buildSquad(nextSeeds, 5, 'unrated', 400, 'de')

    expect(after[1]).toEqual(before[1])
    expect(after[3]).toEqual(before[3])
    expect(after[0]).not.toEqual(before[0])
    expect(after[2]).not.toEqual(before[2])
    expect(after[4]).not.toEqual(before[4])
  })

  it('preserves locked cards when an unlocked card holds a locked neighbour\'s preferred agent', () => {
    const deadlocked = ['1ulz55', '1d2ccq', 'tr8ftk', 'dp7r1r', '1u4jnz']
    const locks = [true, true, false, true, true]
    const before = buildSquad(deadlocked, 5, 'swift')
    let counter = 0
    const rolled = rerollSquadSeeds(deadlocked, 'swift', { locks, seedFactory: () => `locked-${counter += 1}` })
    const after = buildSquad(rolled, 5, 'swift')

    expect(after[2].agent.name).toBe(before[2].agent.name)
    expect(after[2]).not.toEqual(before[2])
    expect(after.filter((_player, index) => locks[index])).toEqual(before.filter((_player, index) => locks[index]))
    expect(new Set(after.map((player) => player.agent.name)).size).toBe(5)
  })

  it('honours lock constraints for individual rerolls too', () => {
    const deadlocked = ['1ulz55', '1d2ccq', 'tr8ftk', 'dp7r1r', '1u4jnz']
    const locks = [false, false, false, true, false]
    const before = buildSquad(deadlocked, 5, 'swift')
    let counter = 0
    const rolled = rerollPlayerSeed(deadlocked, 2, 'swift', { locks, seedFactory: () => `single-lock-${counter += 1}` })
    const after = buildSquad(rolled, 5, 'swift')

    expect(after[3]).toEqual(before[3])
    expect(after[2]).not.toEqual(before[2])
    expect(rerollPlayerSeed(deadlocked, 3, 'swift', { locks })).toBe(deadlocked)
  })
})

describe('a reroll always moves the card that was clicked', () => {
  // Agents are unique per squad, so a squad can end up in a state where the
  // neighbour is only one probe away from this player's agent. That used to
  // make the reroll button permanently dead on that card.
  it('breaks out of a squad that blocks itself', () => {
    const deadlocked = ['1ulz55', '1d2ccq', 'tr8ftk', 'dp7r1r', '1u4jnz']
    const before = buildSquad(deadlocked, 5, 'swift', 400, 'en')
    expect(before.map((player) => player.agent.name)).toEqual(['Iso', 'Veto', 'Viper', 'Vyse', 'Deadlock'])

    for (let attempt = 0; attempt < 25; attempt += 1) {
      const rolled = rerollPlayerSeed(deadlocked, 2, 'swift')
      const after = buildSquad(rolled, 5, 'swift', 400, 'en')
      expect(after[2].agent.name).not.toBe('Viper')
    }
  })

  it('never returns the squad unchanged', () => {
    for (let trial = 0; trial < 120; trial += 1) {
      let seeds = freshSeeds()
      for (let index = 0; index < 5; index += 1) {
        const before = buildSquad(seeds, 5, 'swift', 400, 'en')
        seeds = rerollPlayerSeed(seeds, index, 'swift')
        const after = buildSquad(seeds, 5, 'swift', 400, 'en')
        expect(after[index].agent.name).not.toBe(before[index].agent.name)
      }
    }
  })
})
