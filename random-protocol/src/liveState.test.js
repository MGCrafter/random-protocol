import { describe, expect, it } from 'vitest'
import { firstFreeSlot, liveStateFingerprint, sanitizeLiveState, sanitizeMemberName, sanitizeRoster } from './liveState.js'

describe('live room payloads', () => {
  const state = {
    seeds: ['a1', 'b2', 'c3', 'd4', 'e5'], mode: 'swift', count: 3,
    names: ['Jessy'], nsfw: true, locks: [false, true],
  }

  it('accepts a well-formed payload and pads the name list', () => {
    expect(sanitizeLiveState(state)).toEqual({
      seeds: ['a1', 'b2', 'c3', 'd4', 'e5'],
      mode: 'swift',
      count: 3,
      names: ['Jessy', '', '', '', ''],
      nsfw: true,
      locks: [false, true, false, false, false],
      level: 0,
      balanced: false,
      limit: 0,
      used: [0, 0, 0, 0, 0],
      roll: '',
    })
  })

  // A payload from before these rules existed says nothing about them, and a
  // forged one must not be able to say anything the page could not.
  it('reads the house rules as small numbers and falls back to the open game', () => {
    const rules = { level: 4, balanced: true, limit: 3, used: [0, 1, 2, 3, 0], roll: 'ab12cd' }
    expect(sanitizeLiveState({ ...state, ...rules })).toMatchObject(rules)
    expect(sanitizeLiveState({ ...state, level: 9, balanced: 'yes', limit: -1, used: [1.5, '2', {}, 99, null], roll: '<b>' }))
      .toMatchObject({ level: 0, balanced: false, limit: 0, used: [0, 0, 0, 0, 0], roll: '' })
  })

  // Locks decide which cards a roll may touch, so a forged one must not be able
  // to say anything but yes or no — and an older client says nothing at all.
  it('reads locks as five plain booleans, whatever arrives', () => {
    expect(sanitizeLiveState({ ...state, locks: undefined }).locks).toEqual([false, false, false, false, false])
    expect(sanitizeLiveState({ ...state, locks: 'all' }).locks).toEqual([false, false, false, false, false])
    expect(sanitizeLiveState({ ...state, locks: [1, 'yes', true, {}, null] }).locks)
      .toEqual([false, false, true, false, false])
    expect(sanitizeLiveState({ ...state, locks: Array(40).fill(true) }).locks).toHaveLength(5)
  })

  it('rejects payloads that another client could use to break the roll', () => {
    expect(sanitizeLiveState(null)).toBeNull()
    expect(sanitizeLiveState({ ...state, seeds: ['a1'] })).toBeNull()
    expect(sanitizeLiveState({ ...state, seeds: [...state.seeds.slice(1), '<script>'] })).toBeNull()
    expect(sanitizeLiveState({ ...state, mode: 'ranked' })).toBeNull()
    expect(sanitizeLiveState({ ...state, count: 9 })).toBeNull()
  })

  it('trims oversized names and produces a stable fingerprint', () => {
    const long = sanitizeLiveState({ ...state, names: ['x'.repeat(80)] })
    expect(long.names[0]).toHaveLength(24)
    expect(liveStateFingerprint(state)).toBe(liveStateFingerprint({ ...state }))
    expect(liveStateFingerprint({ ...state, count: 4 })).not.toBe(liveStateFingerprint(state))
    // A lock changing is a change the room has to hear about.
    expect(liveStateFingerprint({ ...state, locks: [true] })).not.toBe(liveStateFingerprint(state))
    expect(liveStateFingerprint({ mode: 'nope' })).toBe('')
  })
})

// A half emoji in a name crashes the page of everybody it is sent to.
describe('names cut inside an emoji', () => {
  const long = `${'a'.repeat(23)}\u{1f600}`

  it('drops the half character from a shared squad', () => {
    const { names } = sanitizeLiveState({ seeds: ['a', 'b', 'c', 'd', 'e'], mode: 'swift', count: 1, names: [long, '\ud83d', 'ok \u{1f600}'] })
    expect(names).toEqual(['a'.repeat(23), '', 'ok \u{1f600}', '', ''])
  })

  it('drops it from a member name too', () => {
    expect(sanitizeMemberName(long)).toBe('a'.repeat(23))
  })
})

describe('room roster', () => {
  it('flattens a name a text input could never have produced', () => {
    expect(sanitizeMemberName('  Jessy   K  ')).toBe('Jessy K')
    expect(sanitizeMemberName('Jessy\u0000\u200e')).toBe('Jessy')
    expect(sanitizeMemberName('x'.repeat(80))).toHaveLength(24)
    expect(sanitizeMemberName(42)).toBe('')
  })

  it('keeps one member per card and drops what a forged roster adds', () => {
    const roster = sanitizeRoster([
      { id: 'aa', name: 'Jessy', slot: 0 },
      { id: 'bb', name: 'Robin', slot: 0 },
      { id: 'aa', name: 'clone', slot: 3 },
      { id: 'cc', name: 'Sam', slot: 9 },
      { id: 'd d', name: 'broken', slot: 1 },
      { id: 'ee', name: 'Kim', slot: 1 },
    ])

    expect(roster).toEqual([
      { id: 'aa', name: 'Jessy', slot: 0 },
      { id: 'bb', name: 'Robin', slot: null },
      { id: 'cc', name: 'Sam', slot: null },
      { id: 'ee', name: 'Kim', slot: 1 },
    ])
    expect(sanitizeRoster('nope')).toEqual([])
  })

  it('hands out the lowest free card and nothing once all five are taken', () => {
    expect(firstFreeSlot([{ slot: 0 }, { slot: 2 }])).toBe(1)
    expect(firstFreeSlot([])).toBe(0)
    expect(firstFreeSlot([0, 1, 2, 3, 4].map((slot) => ({ slot })))).toBeNull()
  })
})
