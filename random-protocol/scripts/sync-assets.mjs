import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = path.join(root, 'public', 'assets')
const srcFile = path.join(root, 'src', 'gameData.generated.js')
// The originals wait outside public/: whatever lies in there is shipped, and
// they are 22 MB nobody would ever load.
const portraitCache = path.join(root, 'node_modules', '.cache', 'random-protocol', 'portraits')

const slug = (value) => value.toLowerCase().replaceAll('/', '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const fetchJson = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`)
  return response.json()
}
const download = async (url, destination) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`)
  await writeFile(destination, Buffer.from(await response.arrayBuffer()))
}

await mkdir(path.join(publicDir, 'agents'), { recursive: true })
await mkdir(path.join(publicDir, 'weapons'), { recursive: true })
await mkdir(portraitCache, { recursive: true })

const [{ data: rawAgents }, { data: rawAgentsDe }, { data: rawWeapons }] = await Promise.all([
  fetchJson('https://valorant-api.com/v1/agents?isPlayableCharacter=true'),
  fetchJson('https://valorant-api.com/v1/agents?isPlayableCharacter=true&language=de-DE'),
  fetchJson('https://valorant-api.com/v1/weapons'),
])
const germanAgents = new Map(rawAgentsDe.map((agent) => [agent.uuid, agent]))

const slotOrder = { Grenade: 0, Ability1: 1, Ability2: 2 }
const agents = rawAgents
  .filter((agent) => agent.role)
  .map((agent) => {
    const file = `${slug(agent.displayName)}.png`
    const germanAgent = germanAgents.get(agent.uuid)
    const abilityNames = (source) => source.abilities
      .filter((ability) => ability.slot in slotOrder)
      .sort((a, b) => slotOrder[a.slot] - slotOrder[b.slot])
      .map((ability) => ability.displayName)
    return {
      name: agent.displayName,
      role: agent.role.displayName,
      roleDe: germanAgent?.role?.displayName ?? agent.role.displayName,
      abilities: abilityNames(agent),
      abilitiesDe: germanAgent ? abilityNames(germanAgent) : abilityNames(agent),
      image: `/assets/agents/${file}`,
      // Downloaded as PNG; optimize-assets.mjs turns it into the WebP named here.
      portrait: `/assets/portraits/${file.replace('.png', '.webp')}`,
      source: agent.displayIcon,
      portraitSource: agent.fullPortrait,
    }
  })
  .sort((a, b) => a.name.localeCompare(b.name))

const allowedWeapons = new Set([
  'Classic', 'Shorty', 'Frenzy', 'Ghost', 'Bandit', 'Sheriff',
  'Bucky', 'Marshal', 'Stinger', 'Spectre', 'Ares', 'Judge',
  'Bulldog', 'Guardian', 'Outlaw', 'Phantom', 'Vandal', 'Warden', 'Odin', 'Operator',
])
const categoryMap = {
  Pistols: 'Sidearm',
  SMGs: 'SMG',
  Rifles: 'Rifle',
  Shotguns: 'Shotgun',
  'Sniper Rifles': 'Sniper',
  'Heavy Weapons': 'Machine gun',
}
const weapons = rawWeapons
  .filter((weapon) => weapon.shopData && allowedWeapons.has(weapon.displayName))
  .map((weapon) => {
    const file = `${slug(weapon.displayName)}.png`
    return {
      name: weapon.displayName,
      price: weapon.shopData.cost,
      category: categoryMap[weapon.shopData.category] ?? weapon.shopData.category,
      image: `/assets/weapons/${file}`,
      source: weapon.displayIcon,
    }
  })
  .sort((a, b) => a.price - b.price || a.name.localeCompare(b.name))

await Promise.all([
  ...agents.map((agent) => download(agent.source, path.join(publicDir, 'agents', path.basename(agent.image)))),
  ...agents.map((agent) => download(agent.portraitSource, path.join(portraitCache, path.basename(agent.image)))),
  ...weapons.map((weapon) => download(weapon.source, path.join(publicDir, 'weapons', path.basename(weapon.image)))),
])

const clean = (items) => items.map((item) => {
  const clone = { ...item }
  delete clone.source
  delete clone.portraitSource
  return clone
})
const output = `// Generated from valorant-api.com by scripts/sync-assets.mjs.\n// Do not edit by hand; run npm run sync-assets.\n\nexport const AGENTS = ${JSON.stringify(clean(agents), null, 2)}\n\nexport const WEAPONS = ${JSON.stringify(clean(weapons), null, 2)}\n`
await writeFile(srcFile, output)
console.log(`Synced ${agents.length} agents and ${weapons.length} weapons.`)
