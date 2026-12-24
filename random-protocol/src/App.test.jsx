// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.jsx'

// jsdom here ships no localStorage at all, and whether the first-visit tour
// opens is decided by exactly that — so the tests bring their own.
const createMemoryStorage = () => {
  const store = new Map()
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  }
}

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    writable: true,
    value: createMemoryStorage(),
  })
})

describe('Random Protocol app', () => {
  // Every test here is a returning visitor; the first-visit tour has its own.
  beforeEach(() => window.localStorage.setItem('random-protocol:tour', '1'))

  afterEach(() => {
    cleanup()
    window.location.hash = ''
  })

  it('renders a full squad and keeps the roll in the URL', () => {
    render(<App initialLocale="en" />)

    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent))
      .toEqual(['VALORANT Agent & Loadout Randomizer'])
    expect(document.querySelectorAll('.player-card')).toHaveLength(5)
    expect(window.location.hash).toMatch(/^#s=[^&]+&m=(swift|unrated)&p=5/)
  })

  it('applies a different shared roll without reloading the page and clears old locks', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(screen.getByRole('button', { name: 'Lock Player 1' }))

    act(() => {
      window.location.hash = '#s=a1-b2-c3-d4-e5&m=unrated&p=2&l=de&n0=Jessy&x=1'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })

    expect(document.querySelectorAll('.player-card')).toHaveLength(2)
    expect(screen.getByLabelText('Name für Spieler 1').value).toBe('Jessy')
    expect(screen.getByRole('button', { name: '18+' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('.segmented .active').textContent).toBe('Ungewertet')
    expect(screen.getByRole('button', { name: 'Sperren Spieler 1' }).getAttribute('aria-pressed')).toBe('false')
    expect(window.location.hash).toContain('#s=a1-b2-c3-d4-e5&m=unrated&p=2&l=de')
    expect(document.documentElement.lang).toBe('de')
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent))
      .toEqual(['VALORANT-Agenten- & Loadout-Randomizer'])
  })

  it('ignores footer section hashes without changing the roll or its locks', () => {
    render(<App initialLocale="en" />)
    fireEvent.click(screen.getByRole('button', { name: 'Lock Player 1' }))
    const before = [...document.querySelectorAll('.player-card')].map((card) => card.textContent)

    for (const anchor of ['#faq-heading', '#how-heading']) {
      act(() => {
        window.location.hash = anchor
        window.dispatchEvent(new HashChangeEvent('hashchange'))
      })
      expect([...document.querySelectorAll('.player-card')].map((card) => card.textContent)).toEqual(before)
      expect(screen.getByRole('button', { name: 'Unlock Player 1' }).getAttribute('aria-pressed')).toBe('true')
    }
  })

  // The hash is where the squad and the room live, so a jump link that replaces
  // it throws both away on the next reload.
  it('jumps to a footer section without touching the shared roll in the URL', () => {
    const scrolled = []
    Element.prototype.scrollIntoView = function record() { scrolled.push(this.id) }
    try {
      render(<App initialLocale="en" />)
      const before = window.location.hash
      const entries = window.history.length
      for (const [name, id] of [['How it works', 'how-heading'], ['Frequently asked questions', 'faq-heading']]) {
        const proceed = fireEvent.click(screen.getByRole('link', { name }))
        expect(proceed).toBe(false)
        expect(document.activeElement.id).toBe(id)
      }
      // A modified click asks the browser for a new tab, not for a jump.
      for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey']) {
        expect(fireEvent.click(screen.getByRole('link', { name: 'How it works' }), { [modifier]: true })).toBe(true)
      }
      window.history.replaceState(null, '', before)
      expect(scrolled).toEqual(['how-heading', 'faq-heading'])
      expect(window.location.hash).toBe(before)
      expect(window.history.length).toBe(entries)
    } finally {
      delete Element.prototype.scrollIntoView
    }
  })

  it('renders a shared link whose name limit falls inside an emoji', () => {
    window.location.hash = `#s=a1-b2-c3-d4-e5&m=swift&p=2&l=en&n0=${encodeURIComponent(`${'a'.repeat(23)}\u{1f600}`)}`
    render(<App />)
    expect(document.querySelectorAll('.player-card')).toHaveLength(2)
  })

  it('asks before joining a room reached by a new share hash', () => {
    render(<App initialLocale="en" />)
    act(() => {
      window.location.hash = '#s=a1-b2-c3-d4-e5&m=swift&p=1&l=en&r=next1234'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })

    expect(document.querySelectorAll('.player-card')).toHaveLength(1)
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Join squad' })).toBeTruthy()
    expect(window.location.hash).toContain('&r=next1234')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Join squad' })).toBeTruthy()
    expect(window.location.hash).toContain('&r=next1234')
  })

  it('keeps the 18+ switch in the share link', () => {
    render(<App />)

    const nsfwButton = screen.getByRole('button', { name: '18+' })
    expect(nsfwButton.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(nsfwButton)
    expect(nsfwButton.getAttribute('aria-pressed')).toBe('true')
    expect(window.location.hash).toContain('&x=1')
  })

  it('asks for a username before it opens a live session', () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: /team einladen|invite squad/i }))
    const dialog = screen.getByRole('dialog')
    // Nothing is shared until the name exists: no room in the link yet.
    expect(window.location.hash).not.toMatch(/&r=/)

    const confirm = within(dialog).getByRole('button', { name: /team einladen|invite squad/i })
    expect(confirm.hasAttribute('disabled')).toBe(true)

    fireEvent.change(within(dialog).getByLabelText(/dein name|your name/i), { target: { value: 'Jessy' } })
    fireEvent.click(confirm)

    expect(window.location.hash).toMatch(/&r=[a-z0-9]{4,12}/)

    // Opening the room hands the host the link instead of dropping them back
    // on the page with nothing to share.
    const invite = screen.getByRole('dialog')
    expect(within(invite).getByLabelText(/session-link|session link/i).value).toMatch(/&r=[a-z0-9]{4,12}/)

    fireEvent.click(within(invite).getByRole('button', { name: /fertig|done/i }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('copies the session link straight from the invite', async () => {
    const written = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => { written.push(text) } },
    })
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: /team einladen|invite squad/i }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/dein name|your name/i), { target: { value: 'Jessy' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /team einladen|invite squad/i }))

    const invite = screen.getByRole('dialog')
    fireEvent.click(within(invite).getByRole('button', { name: /link kopieren|copy link/i }))
    await waitFor(() => expect(written).toHaveLength(1))
    expect(written[0]).toMatch(/&r=[a-z0-9]{4,12}/)
  })

  it('copies the current squad after navigating to a footer section', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<App initialLocale="en" />)
    fireEvent.change(screen.getByLabelText('Name for player 1'), { target: { value: 'Jessy' } })
    const squadHash = window.location.hash

    // An in-page link replaces the browser hash, but the displayed squad stays.
    window.location.hash = '#faq-heading'
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    expect(new URL(writeText.mock.calls[0][0]).hash).toBe(squadHash)
  })

  it('does not claim the link was copied when both clipboard methods fail', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    const original = document.execCommand
    document.execCommand = vi.fn().mockReturnValue(false)
    try {
      render(<App initialLocale="en" />)
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))

      await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/could not copy/i))
      expect(screen.queryByRole('button', { name: /copied/i })).toBeNull()
      expect(document.querySelector('textarea')).toBeNull()
    } finally {
      document.execCommand = original
    }
  })

  it('keeps the clipboard fallback inside the active invite dialog', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    const original = document.execCommand
    let copiedLink = ''
    document.execCommand = vi.fn(() => {
      const textarea = document.querySelector('textarea')
      expect(textarea.closest('[role="dialog"]')).toBe(screen.getByRole('dialog'))
      copiedLink = textarea.value
      return true
    })
    try {
      render(<App initialLocale="en" />)
      fireEvent.click(screen.getByRole('button', { name: 'Invite squad' }))
      fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Jessy' } })
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Invite squad' }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Copy link' }))

      await waitFor(() => expect(copiedLink).toMatch(/#s=.*&r=[a-z0-9]{4,12}/))
      expect(document.querySelector('textarea')).toBeNull()
      expect(document.activeElement.closest('[role="dialog"]')).toBe(screen.getByRole('dialog'))
    } finally {
      document.execCommand = original
    }
  })

  it('preserves query parameters when switching language or copying a link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    window.history.replaceState(null, '', '/?source=squad')
    try {
      render(<App initialLocale="en" />)
      fireEvent.click(screen.getByRole('link', { name: 'DE' }))
      fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }))
      await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
      expect(window.location.search).toBe('?source=squad')
      const link = new URL(writeText.mock.calls[0][0])
      expect(link.pathname).toBe('/de/')
      expect(link.search).toBe('?source=squad')
      expect(link.hash).toContain('&l=de')
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('keeps keyboard focus inside the name dialog and restores its opener', () => {
    render(<App initialLocale="en" />)
    const opener = screen.getByRole('button', { name: 'Invite squad' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Your name'), { target: { value: 'Jessy' } })
    const first = within(dialog).getByLabelText('Your name')
    const last = within(dialog).getByRole('button', { name: 'Invite squad' })

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)

    fireEvent.keyDown(last, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('does not push the invite on somebody who joined a room', () => {
    window.location.hash = '#s=ex4xuu-drfe4i-w3t5a8-ymf6te-1veood&m=swift&p=5&l=en&r=abcd1234'
    render(<App />)

    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/dein name|your name/i), { target: { value: 'Robin' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /beitreten|join squad/i }))

    // A guest already has the link that got them here.
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('greets a shared room link with the join dialog and keeps the room code', () => {
    window.location.hash = '#s=ex4xuu-drfe4i-w3t5a8-ymf6te-1veood&m=swift&p=5&l=en&r=abcd1234'
    render(<App />)

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /beitreten|join squad/i })).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: /abbrechen|cancel/i }))

    expect(screen.queryByRole('dialog')).toBeNull()
    // Cancelling only declines the join; the link must still lead to the room.
    expect(window.location.hash).toContain('&r=abcd1234')
  })
})

describe('motion follows the information', () => {
  let animated = []

  beforeEach(() => {
    window.localStorage.setItem('random-protocol:tour', '1')
    animated = []
    // jsdom ships no Web Animations API, so the calls are recorded instead.
    Element.prototype.animate = function record() {
      animated.push(this)
      return { cancel() {}, finish() {} }
    }
  })

  afterEach(() => {
    cleanup()
    delete Element.prototype.animate
  })

  it('moves only the card that was rerolled', () => {
    render(<App />)
    const cards = document.querySelectorAll('.player-card')
    animated = []

    fireEvent.click(screen.getByRole('button', { name: /reroll · player 2|neu würfeln · spieler 2/i }))

    expect(animated.length).toBeGreaterThan(0)
    expect(animated.every((node) => cards[1].contains(node))).toBe(true)
  })

  it('moves only the dare rows when the 18+ pool is switched on', () => {
    render(<App />)
    animated = []

    fireEvent.click(screen.getByRole('button', { name: '18+' }))

    expect(animated.length).toBeGreaterThan(0)
    expect(animated.every((node) => ['dare', 'punishment'].includes(node.dataset.region))).toBe(true)
  })
})

describe('first-visit tour', () => {
  afterEach(() => {
    cleanup()
    window.location.hash = ''
  })

  it('opens on a first visit and walks through every step', () => {
    render(<App />)

    const tour = screen.getByRole('dialog')
    expect(within(tour).getByText('1/7')).toBeTruthy()

    fireEvent.click(within(tour).getByRole('button', { name: /weiter|next/i }))
    expect(within(screen.getByRole('dialog')).getByText('2/7')).toBeTruthy()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /zurück|back/i }))
    expect(within(screen.getByRole('dialog')).getByText('1/7')).toBeTruthy()
  })

  it('switches language without losing the step', () => {
    render(<App />)

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /weiter|next/i }))
    const before = screen.getByRole('dialog')
    expect(within(before).getByText('2/7')).toBeTruthy()

    fireEvent.click(within(before).getByRole('button', { name: 'DE' }))

    const after = screen.getByRole('dialog')
    // Same step, other language — and the page followed along.
    expect(within(after).getByText('2/7')).toBeTruthy()
    expect(within(after).getByRole('heading', { level: 2 }).textContent).toBe('Team würfeln')
    expect(screen.getByRole('button', { name: /team würfeln/i })).toBeTruthy()
  })

  it('keeps keyboard focus inside the tour', () => {
    render(<App initialLocale="en" />)
    const tour = screen.getByRole('dialog')
    const first = within(tour).getByRole('button', { name: 'DE' })
    const last = within(tour).getByRole('button', { name: 'Next' })
    expect(document.activeElement).toBe(last)

    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('finishes the tour without setting App state while Tour is rendering', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(<StrictMode><App initialLocale="en" /></StrictMode>)
      for (let step = 1; step < 7; step += 1) fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Got it' }))

      expect(screen.queryByRole('dialog')).toBeNull()
      expect(error.mock.calls.flat().join(' ')).not.toMatch(/Cannot update a component.*while rendering/i)
    } finally {
      error.mockRestore()
    }
  })

  it('stays closed once it has been skipped', () => {
    render(<App />)

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /überspringen|skip/i }))
    expect(screen.queryByRole('dialog')).toBeNull()

    cleanup()
    render(<App />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('replays from the toolbar and never interrupts a room link', () => {
    window.localStorage.setItem('random-protocol:tour', '1')
    window.location.hash = '#s=ex4xuu-drfe4i-w3t5a8-ymf6te-1veood&m=swift&p=5&l=en&r=abcd1234'
    render(<App />)

    // The join dialog owns this visit; the tour must not stack on top of it.
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByText('1/7')).toBeNull()

    fireEvent.click(within(dialog).getByRole('button', { name: /abbrechen|cancel/i }))
    fireEvent.click(screen.getByRole('button', { name: /so funktioniert die seite|how this page works/i }))
    expect(within(screen.getByRole('dialog')).getByText('1/7')).toBeTruthy()
  })
})
