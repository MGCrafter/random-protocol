/**
 * Sound for the moments that already move.
 *
 * Every sound is computed here when it plays. There are no audio files, so there
 * is nothing to download, nothing to license and nobody to credit, and none of
 * it comes from the game, whose sounds a fan page may not simply take.
 *
 * It is off until somebody turns it on: people roll in voice chat.
 */

const STORAGE_KEY = 'random-protocol:sound'

let context = null
let output = null
let noise = null
let enabled = false
let running = []

export function readSoundSetting() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function setSound(on) {
  enabled = on
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? '1' : '0')
  } catch {
    // Private windows forget it; the switch still works for this visit.
  }
  if (!on) stopSounds()
}

/** Browsers only allow a context after a click, so it is made on first use. */
function ready() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
  if (!enabled || !Context) return false
  if (!context) {
    context = new Context()
    // Several cards can sound at once; the compressor keeps that from clipping.
    const limiter = context.createDynamicsCompressor()
    output = context.createGain()
    output.gain.value = 0.5
    output.connect(limiter)
    limiter.connect(context.destination)
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const samples = noise.getChannelData(0)
    for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1
  }
  context.resume?.()?.catch?.(() => {})
  return true
}

function play(source, target, start, length, peak, attack = 0.004) {
  const gain = context.createGain()
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(peak, start + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  target.connect(gain)
  gain.connect(output)
  source.start(start)
  source.stop(start + length + 0.02)
  running.push(source)
  source.onended = () => { running = running.filter((other) => other !== source) }
}

function tone({ at = 0, from, to = from, length, peak = 0.3, type = 'sine' }) {
  const start = context.currentTime + at
  const oscillator = context.createOscillator()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(from, start)
  oscillator.frequency.exponentialRampToValueAtTime(to, start + length)
  play(oscillator, oscillator, start, length, peak)
}

/** Filtered noise: a short one is a click, a long rising one a whoosh. */
function hiss({ at = 0, from, to = from, length, peak = 0.3, attack }) {
  const start = context.currentTime + at
  const source = context.createBufferSource()
  source.buffer = noise
  source.loop = true
  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 1.2
  filter.frequency.setValueAtTime(from, start)
  filter.frequency.exponentialRampToValueAtTime(to, start + length)
  source.connect(filter)
  play(source, filter, start, length, peak, attack)
}

const SOUNDS = {
  /** The whole squad: a charge-up, then one impact for each card that opens. */
  reveal: ({ cards = 5, step = 0.24, lead = 0.2 } = {}) => {
    hiss({ from: 300, to: 3200, length: lead + 0.18, peak: 0.22, attack: lead })
    for (let index = 0; index < cards; index += 1) {
      const at = lead + index * step
      hiss({ at, from: 5200, to: 900, length: 0.16, peak: 0.3 })
      tone({ at, from: 190, to: 52, length: index === cards - 1 ? 0.42 : 0.2, peak: 0.55 })
      tone({ at: at + 0.02, from: 520 + index * 70, length: 0.12, peak: 0.1, type: 'triangle' })
    }
  },
  /** One card. */
  roll: () => {
    hiss({ from: 900, to: 3600, length: 0.14, peak: 0.5 })
    tone({ at: 0.07, from: 170, to: 70, length: 0.2, peak: 0.6 })
  },
  lock: () => {
    hiss({ from: 3000, length: 0.05, peak: 0.9 })
    tone({ from: 480, to: 720, length: 0.14, peak: 0.45, type: 'triangle' })
  },
  unlock: () => {
    hiss({ from: 2200, length: 0.05, peak: 0.8 })
    tone({ from: 640, to: 420, length: 0.14, peak: 0.4, type: 'triangle' })
  },
  /** A broken rule: a flat double buzz. */
  strike: () => {
    for (const at of [0, 0.13]) {
      tone({ at, from: 155, to: 138, length: 0.13, peak: 0.45, type: 'sawtooth' })
      tone({ at, from: 78, to: 70, length: 0.13, peak: 0.5 })
    }
  },
  /** The end of a match: three steps up and a held chord. */
  finish: () => {
    [294, 370, 440].forEach((from, index) => tone({ at: index * 0.11, from, length: 0.2, peak: 0.2, type: 'triangle' }))
    for (const from of [294, 440, 587]) tone({ at: 0.34, from, length: 0.9, peak: 0.14, type: 'triangle' })
    tone({ at: 0.34, from: 98, to: 73, length: 0.7, peak: 0.4 })
  },
}

export function playSound(name, options) {
  if (ready()) SOUNDS[name]?.(options)
}

/** Skipping the reveal has to silence what was scheduled for it. */
export function stopSounds() {
  for (const source of running) {
    try {
      source.stop()
    } catch {
      // Already over.
    }
  }
  running = []
}
