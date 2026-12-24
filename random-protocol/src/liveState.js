// Shared by the browser and the live server: never trust a payload from another client.
export const LIVE_MODES = ['swift', 'unrated']
export const MAX_SLOTS = 5
export const MAX_NAME_LENGTH = 24
// The server caps a room at 25 sockets, so a longer roster can only be forged.
export const MAX_ROSTER = 25

/**
 * Shortens a name without leaving half an emoji at the end. A lone surrogate is
 * not a character: encodeURIComponent throws on it, and since the share link is
 * built while rendering, one such name takes the whole page down.
 */
export function clipName(value) {
  let clipped = ''
  for (const character of value.replace(/\p{Cs}/gu, '')) {
    if (clipped.length + character.length > MAX_NAME_LENGTH) break
    clipped += character
  }
  return clipped
}

export function sanitizeLiveState(input) {
  if (!input || typeof input !== 'object') return null
  if (!Array.isArray(input.seeds) || input.seeds.length !== 5) return null
  if (!input.seeds.every((seed) => typeof seed === 'string' && /^[a-z0-9-]{1,16}$/i.test(seed))) return null
  if (!LIVE_MODES.includes(input.mode)) return null

  const { count } = input
  if (!Number.isInteger(count) || count < 1 || count > 5) return null

  return {
    seeds: [...input.seeds],
    mode: input.mode,
    count,
    names: Array.from({ length: 5 }, (_, index) =>
      typeof input.names?.[index] === 'string' ? clipName(input.names[index]) : '',
    ),
    nsfw: input.nsfw === true,
    // A lock is a promise to the room — "this card stays" — so it has to travel
    // with the roll. A payload from before locks were shared simply has none.
    locks: Array.from({ length: 5 }, (_, index) => input.locks?.[index] === true),
  }
}

export function liveStateFingerprint(state) {
  const safe = sanitizeLiveState(state)
  return safe ? JSON.stringify([safe.seeds, safe.mode, safe.count, safe.names, safe.nsfw, safe.locks]) : ''
}

/**
 * A member name is painted onto a card on every other screen in the room, so
 * control and formatting characters, which a hand-written client can send but a
 * text input can never produce, are flattened before the name gets there.
 */
export function sanitizeMemberName(value) {
  if (typeof value !== 'string') return ''
  return clipName(value.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim())
}

export function sanitizeSlot(value) {
  // Checked before converting: Number() throws on an object like {toString: 1}.
  if (value === '' || (typeof value !== 'number' && typeof value !== 'string')) return null
  const slot = Number(value)
  return Number.isInteger(slot) && slot >= 0 && slot < MAX_SLOTS ? slot : null
}

export function sanitizeMember(input) {
  if (!input || typeof input !== 'object') return null
  if (typeof input.id !== 'string' || !/^[a-z0-9]{1,24}$/i.test(input.id)) return null
  return { id: input.id, name: sanitizeMemberName(input.name), slot: sanitizeSlot(input.slot) }
}

/**
 * Two members holding the same card would make "this one is mine" ambiguous on
 * every screen, so a duplicated slot loses its claim instead of overwriting the
 * member who got there first.
 */
export function sanitizeRoster(input) {
  if (!Array.isArray(input)) return []
  const seenIds = new Set()
  const takenSlots = new Set()
  const members = []

  for (const entry of input) {
    if (members.length >= MAX_ROSTER) break
    const member = sanitizeMember(entry)
    if (!member || seenIds.has(member.id)) continue
    seenIds.add(member.id)
    if (member.slot !== null && takenSlots.has(member.slot)) member.slot = null
    if (member.slot !== null) takenSlots.add(member.slot)
    members.push(member)
  }

  return members
}

/** The first card nobody in the room has claimed, or null when all five are taken. */
export function firstFreeSlot(roster) {
  const taken = new Set(roster.map((member) => member.slot))
  for (let slot = 0; slot < MAX_SLOTS; slot += 1) {
    if (!taken.has(slot)) return slot
  }
  return null
}
