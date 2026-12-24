// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// jsdom has no Web Audio. This keeps the calls, so a test can tell silence from
// sound; what it sounds like is checked in a real browser.
let started
let stopped
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} })
const node = () => ({ connect() {}, gain: param(), frequency: param(), Q: param() })
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 100; this.destination = {} }
  resume() { return Promise.resolve() }
  createGain() { return node() }
  createDynamicsCompressor() { return node() }
  createBiquadFilter() { return node() }
  createBuffer() { return { getChannelData: () => new Float32Array(100) } }
  createOscillator() { return { ...node(), start: (at) => started.push(at), stop: (at) => { if (at === undefined) stopped += 1 } } }
  createBufferSource() { return this.createOscillator() }
}

let sound
beforeEach(async () => {
  started = []
  stopped = 0
  const store = new Map()
  Object.defineProperty(window, 'localStorage', {
    configurable: true, value: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
  })
  vi.stubGlobal('AudioContext', FakeContext)
  vi.resetModules()
  sound = await import('./sound.js')
})
afterEach(() => vi.unstubAllGlobals())

describe('sound', () => {
  it('stays silent until somebody turns it on, and remembers that they did', () => {
    sound.playSound('reveal')
    expect(started).toEqual([])
    expect(sound.readSoundSetting()).toBe(false)
    sound.setSound(true)
    sound.playSound('lock')
    expect(started.length).toBeGreaterThan(0)
    expect(sound.readSoundSetting()).toBe(true)
  })

  it('gives every revealed card its own impact', () => {
    sound.setSound(true)
    sound.playSound('reveal', { cards: 2 })
    const two = started.length
    sound.playSound('reveal', { cards: 5 })
    expect(started.length - two).toBeGreaterThan(two)
  })

  it('goes quiet at once when the reveal is skipped or the sound turned off', () => {
    sound.setSound(true)
    sound.playSound('reveal', { cards: 5 })
    sound.stopSounds()
    expect(stopped).toBe(started.length)
    sound.playSound('finish')
    sound.setSound(false)
    expect(stopped).toBe(started.length)
  })

  it('does nothing in a browser without Web Audio or for an unknown name', async () => {
    sound.setSound(true)
    expect(() => sound.playSound('nope')).not.toThrow()
    vi.stubGlobal('AudioContext', undefined)
    vi.resetModules()
    const bare = await import('./sound.js')
    bare.setSound(true)
    expect(() => bare.playSound('reveal')).not.toThrow()
  })
})
