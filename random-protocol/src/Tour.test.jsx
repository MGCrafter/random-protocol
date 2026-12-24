// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Tour from './Tour.jsx'
import { UI } from './i18n.js'

let viewport
let target
let tipSize
let onTipResize

function box({ left = 0, top = 0, width, height }) {
  return { left, top, width, height, right: left + width, bottom: top + height }
}

function renderTour() {
  render(<>
    <div data-tour="card-actions" />
    <Tour steps={[UI.en.tourSteps.find((step) => step.id === 'cardActions')]} t={UI.en} locale="en" onLocaleChange={() => {}} onClose={() => {}} />
  </>)
  return screen.getByRole('dialog')
}

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { width: 540, height: 700, offsetLeft: 0, offsetTop: 0 })
  vi.stubGlobal('visualViewport', viewport)
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { onTipResize = callback }
    observe() {}
    disconnect() {}
  })
  target = { left: 440, top: 600, width: 100, height: 50 }
  tipSize = { width: 360, height: 240 }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    if (this.matches('[data-tour="card-actions"]')) return box(target)
    if (this.matches('.tour-tip')) return box(tipSize)
    return box({ width: 0, height: 0 })
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('tour viewport placement', () => {
  it('keeps the complete tip inside the visible mobile viewport', () => {
    const tip = renderTour()
    expect(Number.parseFloat(tip.style.left)).toBe(164)
    expect(Number.parseFloat(tip.style.top) + tipSize.height).toBeLessThanOrEqual(viewport.height - 16)
  })

  it('repositions when the visible height shrinks without moving the target', () => {
    target = { left: 280, top: 400, width: 100, height: 40 }
    viewport.height = 800
    const tip = renderTour()
    expect(Number.parseFloat(tip.style.top)).toBe(462)

    act(() => {
      viewport.height = 600
      viewport.dispatchEvent(new Event('resize'))
    })

    expect(Number.parseFloat(tip.style.top)).toBe(138)
  })

  it('follows a visible viewport that pans over the layout viewport', () => {
    target = { left: 0, top: 0, width: 100, height: 50 }
    const tip = renderTour()

    act(() => {
      viewport.offsetLeft = 120
      viewport.offsetTop = 140
      viewport.dispatchEvent(new Event('scroll'))
    })

    expect(Number.parseFloat(tip.style.left)).toBe(136)
    expect(Number.parseFloat(tip.style.top)).toBe(156)
  })

  it('repositions after text or font loading changes the tip height', () => {
    target = { left: 280, top: 400, width: 100, height: 40 }
    tipSize.height = 180
    const tip = renderTour()
    expect(Number.parseFloat(tip.style.top)).toBe(462)

    act(() => {
      tipSize.height = 260
      onTipResize()
    })

    expect(Number.parseFloat(tip.style.top)).toBe(118)
  })
})
