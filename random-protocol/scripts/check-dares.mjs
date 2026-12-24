#!/usr/bin/env node
/**
 * Lints the hand-edited dare tables in src/data.
 *
 * Checks IDs, categories, bilingual text and punishment references across both
 * pools. Also checks the language length/sentence parity and adult intensity
 * tiers. Reports all findings together, including malformed JSON values.
 *
 *   node scripts/check-dares.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MAX_GAP = 0.3
const TIERS = [1, 2, 3, 4]
const STANDARD_CATEGORIES = ['aim', 'movement', 'positioning', 'abilities', 'economy', 'comms', 'objective', 'meta']
const ADULT_CATEGORIES = ['party', 'edate']
const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/
const globalIds = new Map()
const wording = { en: new Map(), de: new Map() }
let punishments
try {
  punishments = JSON.parse(readFileSync(join(ROOT, 'src/data/punishments.json'), 'utf8'))
} catch (error) {
  console.error(`src/data/punishments.json: cannot be read as JSON — ${error.message}`)
  process.exit(1)
}

// The 18+ table carries tiers, how far a dare goes; the standard pool carries
// levels, how hard it is to play with.
const TABLES = [
  { file: 'src/data/dares.json', tiers: false, pool: 'standard', categories: STANDARD_CATEGORIES },
  { file: 'src/data/dares-18plus.json', tiers: true, pool: 'adult', categories: ADULT_CATEGORIES },
]

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalized(value) {
  return value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
}

// Sentence-final punctuation followed by a space or the end of the dare. Dares
// usually carry no trailing full stop, so a one-sentence dare scores zero here
// and the comparison stays fair as long as both languages are counted alike.
function sentences(text) {
  return (text.match(/[.!?](\s|$)/g) ?? []).length
}

function gap(a, b) {
  const longer = Math.max(a.length, b.length)
  return longer === 0 ? 0 : Math.abs(a.length - b.length) / longer
}

function check({ file, tiers, pool, categories }) {
  const path = join(ROOT, file)
  const findings = []
  let table

  try {
    table = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    return [`${file}: cannot be read as JSON — ${error.message}`]
  }
  if (!Array.isArray(table)) return [`${file}: expected an array of dares`]

  for (const [index, entry] of table.entries()) {
    const where = `${file}[${index}] ${entry?.id ?? '<no id>'}`

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      findings.push(`${where}: expected a dare object`)
      continue
    }

    if (!text(entry.id) || !ID_PATTERN.test(entry.id)) {
      findings.push(`${where}: id must be a nonempty kebab-case string`)
    } else if (globalIds.has(entry.id)) {
      findings.push(`${where}: duplicate id, first seen at ${globalIds.get(entry.id)}`)
    } else {
      globalIds.set(entry.id, where)
    }

    if (!categories.includes(entry.category)) {
      findings.push(`${where}: category ${JSON.stringify(entry.category)} is not valid for the ${pool} pool`)
    }
    if (entry.punishment !== undefined && (
      typeof entry.punishment !== 'string' || !Object.hasOwn(punishments?.[pool] ?? {}, entry.punishment)
    )) {
      findings.push(`${where}: unknown ${pool} punishment ${JSON.stringify(entry.punishment)}`)
    }

    const en = text(entry.en)
    const de = text(entry.de)
    if (!en) findings.push(`${where}: missing English version`)
    if (!de) findings.push(`${where}: missing German version`)

    if (tiers && !TIERS.includes(entry?.tier)) {
      findings.push(`${where}: tier ${JSON.stringify(entry?.tier)} is outside 1-4`)
    }
    if (!tiers && entry.tier !== undefined) {
      findings.push(`${where}: the standard pool must not carry an adult intensity tier`)
    }
    if (!tiers && !TIERS.includes(entry.level)) {
      findings.push(`${where}: level ${JSON.stringify(entry.level)} is outside 1-4`)
    }

    for (const [locale, value] of Object.entries({ en, de })) {
      if (!value) continue
      const key = normalized(value)
      if (wording[locale].has(key)) {
        findings.push(`${where}: duplicate ${locale} wording, first seen at ${wording[locale].get(key)}`)
      } else {
        wording[locale].set(key, where)
      }
    }

    if (en && de) {
      const spread = gap(en, de)
      if (spread > MAX_GAP) {
        findings.push(
          `${where}: length gap ${Math.round(spread * 100)}% > ${MAX_GAP * 100}% ` +
            `(en ${en.length}, de ${de.length})`,
        )
      }
      const [enCount, deCount] = [sentences(en), sentences(de)]
      if (enCount !== deCount) {
        findings.push(`${where}: ${enCount + 1} sentences in English, ${deCount + 1} in German`)
      }
    }
  }

  return findings
}

function checkPunishments() {
  const findings = []
  for (const pool of ['standard', 'adult']) {
    const entries = punishments?.[pool]
    if (!entries || typeof entries !== 'object' || Array.isArray(entries) || !Object.keys(entries).length) {
      findings.push(`src/data/punishments.json: ${pool} must be a nonempty punishment object`)
      continue
    }
    for (const [key, entry] of Object.entries(entries)) {
      const where = `src/data/punishments.json ${pool}.${key}`
      if (!text(entry?.en) || !text(entry?.de)) {
        findings.push(`${where}: both language versions must be nonempty strings`)
      }
    }
  }
  return findings
}

const findings = [...checkPunishments(), ...TABLES.flatMap(check)]
if (findings.length === 0) {
  const counts = TABLES.map(({ file }) => {
    const table = JSON.parse(readFileSync(join(ROOT, file), 'utf8'))
    return `${relative('src/data', file)} ${table.length}`
  })
  console.log(`dares ok — ${counts.join(', ')}`)
  process.exit(0)
}

for (const finding of findings) console.error(finding)
console.error(`\n${findings.length} finding${findings.length === 1 ? '' : 's'}`)
process.exit(1)
