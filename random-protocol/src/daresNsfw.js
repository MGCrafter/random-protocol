import NSFW_TABLE from './data/dares-18plus.json' with { type: 'json' }
import PUNISHMENTS from './data/punishments.json' with { type: 'json' }
import { buildDarePool } from './darePool.js'

// Adult party pool. Only mixed into the roll when the 18+ switch is on.
export const NSFW_DARE_PAIRS = buildDarePool(NSFW_TABLE, PUNISHMENTS.adult, { nsfw: true })
