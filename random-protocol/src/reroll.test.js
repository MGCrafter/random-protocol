import { describe, expect, it } from 'vitest'
import { AGENT_ORDER, STARTERS, encodeMissing, ownsAgent } from './agentPool.js'
import { buildSquad, freshSeeds } from './game.js'
import { rerollPlayerSeed, rerollSquadSeeds, settleSeeds } from './reroll.js'

const NONE = [false, false, false, false, false]
const agentsOf = (seeds, count = 5) => buildSquad(seeds, count, 'swift').map((player) => player.agent)
const onlyStarters = encodeMissing(AGENT_ORDER.filter((name) => !STARTERS.includes(name)))
const roles = (agents) => new Set(agents.map((agent) => agent.role)).size

describe('rolling only what somebody has unlocked', () => {
  it('gives every player an agent of their own selection', () => {
    const missing = [onlyStarters, '', encodeMissing(['Jett', 'Hush', 'Omen', 'Viper']), onlyStarters, '']
    for (let trial = 0; trial < 60; trial += 1) {
      const agents = agentsOf(rerollSquadSeeds(freshSeeds(), 'swift', { missing }))
      agents.forEach((agent, index) => expect(ownsAgent(missing[index], agent.name)).toBe(true))
      expect(new Set(agents.map((agent) => agent.name)).size).toBe(5)
    }
  })

  it('still finds a squad when five new players share the same five agents', () => {
    const missing = Array(5).fill(onlyStarters)
    for (let trial = 0; trial < 30; trial += 1) {
      const names = agentsOf(rerollSquadSeeds(freshSeeds(), 'swift', { missing })).map((agent) => agent.name)
      expect([...names].sort()).toEqual([...STARTERS].sort())
    }
  })

  it('keeps to the selection for a single card too, without moving the others', () => {
    const missing = ['', onlyStarters, '', '', '']
    for (let trial = 0; trial < 60; trial += 1) {
      const seeds = rerollSquadSeeds(freshSeeds(), 'swift', { missing })
      const before = agentsOf(seeds)
      const after = agentsOf(rerollPlayerSeed(seeds, 1, 'swift', { missing }))
      expect(ownsAgent(onlyStarters, after[1].name)).toBe(true)
      expect(after[1].name).not.toBe(before[1].name)
      expect(after.filter((_agent, index) => index !== 1)).toEqual(before.filter((_agent, index) => index !== 1))
    }
  })

  // With nothing else left to give, the card keeps its agent and changes the
  // rest. Handing out one nobody owns, or a teammate's, would help nobody.
  it('keeps the agent when five new players have no other one left', () => {
    const missing = Array(5).fill(onlyStarters)
    for (let trial = 0; trial < 30; trial += 1) {
      const seeds = rerollSquadSeeds(freshSeeds(), 'swift', { missing })
      const rolled = rerollPlayerSeed(seeds, trial % 5, 'swift', { missing })
      expect(agentsOf(rolled)).toEqual(agentsOf(seeds))
      expect(rolled[trial % 5]).not.toBe(seeds[trial % 5])
    }
  })
})

describe('changing the mode or the size of a rolled squad', () => {
  // The mode is part of what a seed means, so every card gets another agent.
  it('brings the new agents in line with the rules', () => {
    const missing = [onlyStarters, '', '', '', '']
    for (let trial = 0; trial < 40; trial += 1) {
      const seeds = rerollSquadSeeds(freshSeeds(), 'swift', { missing, balanced: true })
      const settled = settleSeeds(seeds, 'unrated', { missing, balanced: true })
      const agents = buildSquad(settled, 5, 'unrated').map((player) => player.agent)
      expect(ownsAgent(onlyStarters, agents[0].name)).toBe(true)
      expect(roles(agents)).toBe(4)
    }
  })

  it('touches nothing that already fits, and no locked card', () => {
    const seeds = rerollSquadSeeds(freshSeeds(), 'swift', { balanced: true })
    expect(settleSeeds(seeds, 'swift', { balanced: true })).toEqual(seeds)
    const missing = Array(5).fill(onlyStarters)
    const locks = [true, true, false, true, true]
    const settled = settleSeeds(seeds, 'swift', { missing, locks })
    expect(settled.filter((_seed, index) => locks[index])).toEqual(seeds.filter((_seed, index) => locks[index]))
  })
})

describe('a balanced squad', () => {
  it('covers all four roles from four players on, and never doubles one below that', () => {
    for (const count of [1, 2, 3, 4, 5]) {
      for (let trial = 0; trial < 40; trial += 1) {
        const agents = agentsOf(rerollSquadSeeds(freshSeeds(), 'swift', { count, balanced: true }), count)
        expect(roles(agents)).toBe(Math.min(count, 4))
      }
    }
  })

  it('stays balanced when one card is rerolled', () => {
    let seeds = rerollSquadSeeds(freshSeeds(), 'swift', { balanced: true })
    for (let trial = 0; trial < 60; trial += 1) {
      seeds = rerollPlayerSeed(seeds, trial % 5, 'swift', { balanced: true })
      expect(roles(agentsOf(seeds))).toBe(4)
    }
  })

  it('fills the roles around locked cards and leaves those alone', () => {
    const locks = [true, false, true, false, false]
    for (let trial = 0; trial < 40; trial += 1) {
      const seeds = rerollSquadSeeds(freshSeeds(), 'swift', {})
      const before = buildSquad(seeds, 5, 'swift')
      const rolled = rerollSquadSeeds(seeds, 'swift', { locks, balanced: true })
      const after = buildSquad(rolled, 5, 'swift')
      expect([after[0], after[2]]).toEqual([before[0], before[2]])
      expect(roles(after.map((player) => player.agent))).toBe(4)
    }
  })

  // Somebody who owns five agents cannot fill every gap. Being able to play the
  // agent matters more than the role it has.
  it('gives way to what a player owns', () => {
    const missing = Array(5).fill(onlyStarters)
    const agents = agentsOf(rerollSquadSeeds(freshSeeds(), 'swift', { count: 2, missing, balanced: true }), 2)
    expect(agents.every((agent) => STARTERS.includes(agent.name))).toBe(true)
  })
})

describe('dares in one squad', () => {
  // The hardest pool holds thirty, so five free draws would repeat one in every
  // third squad, and two players with the same rule look like a mistake.
  it('are all different, also within a single difficulty and after a reroll', () => {
    const rules = { nsfw: false, level: 4 }
    for (let trial = 0; trial < 60; trial += 1) {
      const rolled = rerollSquadSeeds(freshSeeds(), 'swift', rules)
      const again = rerollPlayerSeed(rolled, trial % 5, 'swift', rules)
      for (const seeds of [rolled, again]) {
        const dares = buildSquad(seeds, 5, 'swift', 400, 'en', false, 4).map((player) => player.dare)
        expect(new Set(dares).size).toBe(5)
      }
    }
  })
})

describe('a squad roll', () => {
  it('gives every open card a new agent and does not touch cards outside the squad', () => {
    for (let trial = 0; trial < 60; trial += 1) {
      const seeds = freshSeeds()
      const rolled = rerollSquadSeeds(seeds, 'swift', { count: 3, locks: NONE })
      const [before, after] = [agentsOf(seeds, 3), agentsOf(rolled, 3)]
      after.forEach((agent, index) => expect(agent.name).not.toBe(before[index].name))
      expect(rolled.slice(3)).toEqual(seeds.slice(3))
    }
  })
})
