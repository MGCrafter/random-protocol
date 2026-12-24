/**
 * Turns the dare tables in src/data into the pool the roll draws from.
 *
 * The punishment of a dare is derived from its id, not from its position in the
 * file. Adding, removing or reordering entries therefore never changes what any
 * other dare is paired with — which is what makes the tables safe to edit by
 * hand. A dare may still name its own punishment key explicitly.
 */

function hashId(id) {
  let hash = 2166136261
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function buildDarePool(entries, punishments, extra) {
  const keys = Object.keys(punishments)
  return entries.map((entry) => {
    const key = entry.punishment ?? keys[hashId(entry.id) % keys.length]
    if (!Object.hasOwn(punishments, key)) throw new Error(`Unknown punishment "${key}" on dare "${entry.id}"`)
    const punishment = punishments[key]
    if (!punishment) throw new Error(`Unknown punishment "${key}" on dare "${entry.id}"`)
    return { ...entry, ...extra, punishment }
  })
}
