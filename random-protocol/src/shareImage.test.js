import { describe, expect, it } from 'vitest'
import { wrapText } from './shareImage.js'

const measure = (text) => text.length * 10

describe('text in the squad picture', () => {
  it('breaks between words and never past the width', () => {
    expect(wrapText(measure, 'one two three four', 90, 5)).toEqual(['one two', 'three', 'four'])
    expect(wrapText(measure, 'short', 90, 1)).toEqual(['short'])
  })

  it('says with an ellipsis that something was left out', () => {
    const lines = wrapText(measure, 'one two three four five', 90, 2)
    expect(lines).toEqual(['one two', 'three…'])
    expect(lines.every((line) => measure(line) <= 90)).toBe(true)
  })

  it('copes with a word that is wider than the line', () => {
    expect(wrapText(measure, 'Verlangsamungssphäre jetzt', 90, 3)).toEqual(['Verlangsamungssphäre', 'jetzt'])
  })
})
