import { describe, expect, it } from 'vitest'
import { AGENTS } from './gameData.generated.js'
import { AGENT_ORDER, STARTERS, encodeMissing, missingAgents, ownsAgent } from './agentPool.js'

describe('which agents somebody has unlocked', () => {
  // The code stored in browsers and sent through rooms is a position in this
  // list, so a new agent has to be appended to it and nothing may ever move.
  it('lists every agent exactly once', () => {
    expect([...AGENT_ORDER].sort()).toEqual(AGENTS.map((agent) => agent.name).sort())
    expect(AGENT_ORDER.slice(0, 3)).toEqual(['Brimstone', 'Viper', 'Omen'])
    expect(AGENT_ORDER[29]).toBe('Hush')
  })

  it('round-trips a selection through its short code', () => {
    for (const names of [[], ['Hush'], ['Viper', 'KAY/O', 'Yoru'], AGENT_ORDER.filter((name) => !STARTERS.includes(name))]) {
      const code = encodeMissing(names)
      expect(code).toMatch(/^[0-9a-z]{0,8}$/)
      expect([...missingAgents(code)].sort()).toEqual([...names].sort())
    }
    expect(encodeMissing([])).toBe('')
  })

  it('never takes the starter agents away, whatever a code claims', () => {
    const everything = (2 ** AGENT_ORDER.length - 1).toString(36)
    for (const name of STARTERS) expect(ownsAgent(everything, name)).toBe(true)
    expect(ownsAgent(everything, 'Hush')).toBe(false)
    expect(encodeMissing(['Jett'])).toBe('')
  })

  it('reads anything broken as owning everything', () => {
    for (const code of [undefined, null, '', 'zz zz', '<script>', 42, 'z'.repeat(40)]) {
      expect(AGENTS.every((agent) => ownsAgent(code, agent.name))).toBe(true)
    }
  })
})
