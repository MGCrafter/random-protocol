import { describe, expect, it } from 'vitest'
import DARE_TABLE from './data/dares.json' with { type: 'json' }
import NSFW_TABLE from './data/dares-18plus.json' with { type: 'json' }
import PUNISHMENTS from './data/punishments.json' with { type: 'json' }
import { DARE_PAIRS } from './dares.js'
import { NSFW_DARE_PAIRS } from './daresNsfw.js'
import { buildDarePool } from './darePool.js'

const STANDARD_CATEGORIES = ['aim', 'movement', 'positioning', 'abilities', 'economy', 'comms', 'objective', 'meta']
const ADULT_CATEGORIES = ['party', 'edate']
const normalized = (text) => text.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')

// These run over the hand-edited tables in src/data, so a typo in a new dare
// fails here instead of shipping a broken card.
describe.each([
  ['dares.json', DARE_TABLE, PUNISHMENTS.standard, STANDARD_CATEGORIES],
  ['dares-18plus.json', NSFW_TABLE, PUNISHMENTS.adult, ADULT_CATEGORIES],
])('%s', (_name, table, punishments, categories) => {
  it('gives every entry a unique kebab-case id', () => {
    const ids = table.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([])
  })

  it('carries both languages and no duplicated wording', () => {
    expect(table.filter((entry) => !entry.en?.trim() || !entry.de?.trim())).toEqual([])
    expect(new Set(table.map((entry) => normalized(entry.en))).size).toBe(table.length)
    expect(new Set(table.map((entry) => normalized(entry.de))).size).toBe(table.length)
  })

  it('uses known categories and only existing punishment keys', () => {
    expect(table.filter((entry) => !categories.includes(entry.category))).toEqual([])
    expect(table.filter((entry) => entry.punishment !== undefined && !Object.hasOwn(punishments, entry.punishment))).toEqual([])
  })
})

it('keeps IDs and wording unique across the standard and adult pools', () => {
  const all = [...DARE_TABLE, ...NSFW_TABLE]
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length)
  for (const locale of ['en', 'de']) {
    expect(new Set(all.map((entry) => normalized(entry[locale]))).size).toBe(all.length)
  }
})

it('gives only adult dares a valid intensity tier', () => {
  expect(DARE_TABLE.filter((entry) => entry.tier !== undefined)).toEqual([])
  expect(NSFW_TABLE.filter((entry) => ![1, 2, 3, 4].includes(entry.tier))).toEqual([])
})

it('gives every standard dare a difficulty, with enough of each to roll from', () => {
  const counts = [1, 2, 3, 4].map((level) => DARE_TABLE.filter((entry) => entry.level === level).length)
  expect(counts.reduce((sum, count) => sum + count)).toBe(DARE_TABLE.length)
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(25)
  expect(NSFW_TABLE.filter((entry) => entry.level !== undefined)).toEqual([])
})

it('keeps punishments attached to IDs when dares are inserted or reordered', () => {
  const before = buildDarePool(DARE_TABLE, PUNISHMENTS.standard)
  const after = buildDarePool([
    { id: 'future-dare', en: 'A new dare', de: 'Eine neue Challenge' },
    ...DARE_TABLE.toReversed(),
  ], PUNISHMENTS.standard)
  const byId = new Map(after.map(({ id, punishment }) => [id, punishment]))
  expect(before.every(({ id, punishment }) => byId.get(id) === punishment)).toBe(true)
})

it('uses explicit punishment keys and rejects unknown ones', () => {
  expect(buildDarePool([{ id: 'explicit', punishment: 'pistolOnly' }], PUNISHMENTS.standard)[0].punishment)
    .toBe(PUNISHMENTS.standard.pistolOnly)
  expect(() => buildDarePool([{ id: 'invalid', punishment: 'missing' }], PUNISHMENTS.standard))
    .toThrow('Unknown punishment "missing" on dare "invalid"')
  expect(() => buildDarePool([{ id: 'invalid', punishment: 'toString' }], PUNISHMENTS.standard))
    .toThrow('Unknown punishment "toString" on dare "invalid"')
})

it('keeps every punishment bilingual and distinct within its pool', () => {
  for (const pool of Object.values(PUNISHMENTS)) {
    const entries = Object.values(pool)
    for (const locale of ['en', 'de']) {
      expect(entries.every((entry) => typeof entry[locale] === 'string' && entry[locale].trim().length > 24)).toBe(true)
      expect(new Set(entries.map((entry) => normalized(entry[locale]))).size).toBe(entries.length)
    }
  }
})

it('builds both pools with a punishment attached to every dare', () => {
  expect(DARE_PAIRS).toHaveLength(DARE_TABLE.length)
  expect(NSFW_DARE_PAIRS).toHaveLength(NSFW_TABLE.length)
  expect(DARE_PAIRS.every((dare) => dare.punishment?.en && dare.punishment?.de)).toBe(true)
  expect(NSFW_DARE_PAIRS.every((dare) => dare.nsfw === true)).toBe(true)
})

it('spreads punishments across the whole punishment table', () => {
  const used = new Set(DARE_PAIRS.map((dare) => dare.punishment.en))
  expect(used.size).toBe(Object.keys(PUNISHMENTS.standard).length)
})
