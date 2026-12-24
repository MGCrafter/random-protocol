import DARE_TABLE from './data/dares.json' with { type: 'json' }
import PUNISHMENTS from './data/punishments.json' with { type: 'json' }
import { buildDarePool } from './darePool.js'

// To add a dare: append an entry to src/data/dares.json. See README → "Adding dares".
export const DARE_PAIRS = buildDarePool(DARE_TABLE, PUNISHMENTS.standard)

export const DARES = DARE_PAIRS.map(({ en }) => en)
export const DARES_DE = DARE_PAIRS.map(({ de }) => de)
