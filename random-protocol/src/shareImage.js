/**
 * Paints the squad as one picture for a chat, where a link shows nothing until
 * somebody opens it. Drawn by hand instead of photographing the page: the
 * picture has its own layout and has to look the same from every device.
 */

const WIDTH = 1200
const HEAD = 132
const ROW = 146
const LINE = 25
const FOOT = 52
const TITLE = '"Bebas Neue", "Arial Narrow", sans-serif'
const TEXT = 'Barlow, Arial, sans-serif'

/** Breaks text to a width; what does not fit in the last line ends in an ellipsis. */
export function wrapText(measure, text, width, maxLines) {
  const lines = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word
    if (!line || measure(longer) <= width) line = longer
    else {
      lines.push(line)
      line = word
    }
  }
  lines.push(line)
  if (lines.length <= maxLines) return lines
  let last = lines[maxLines - 1]
  while (last && measure(`${last}…`) > width) last = last.replace(/\s*\S+$/, '')
  return [...lines.slice(0, maxLines - 1), `${last}…`]
}

const loadImage = (src) => new Promise((resolve) => {
  const image = new Image()
  image.onload = () => resolve(image)
  // One missing picture must not cost the whole image.
  image.onerror = () => resolve(null)
  image.src = src
})

function contain(context, image, x, y, width, height) {
  if (!image) return
  const scale = Math.min(width / image.width, height / image.height)
  context.drawImage(image, x + (width - image.width * scale) / 2, y + (height - image.height * scale) / 2, image.width * scale, image.height * scale)
}

function label(context, text, x, y, color, background) {
  context.font = `800 13px ${TEXT}`
  const width = context.measureText(text).width + 18
  context.fillStyle = background
  context.fillRect(x, y - 16, width, 22)
  context.fillStyle = color
  context.fillText(text, x + 9, y)
  return x + width + 12
}

/**
 * @param cards [{ name, agent, role, color, portrait, weapons:[{ name, image }], shield, banned, dare, punishment }]
 * @param words { title, meta, site, shield, banned, dare, punishment }
 */
export async function drawSquad(cards, words) {
  await document.fonts?.ready
  const pictures = await Promise.all(cards.map((card) => Promise.all([card.portrait, ...card.weapons.map((weapon) => weapon.image)].map(loadImage))))

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  // A rule cut short is no rule, so a long one gets a second line and its row
  // grows. That has to be known before the canvas has a size.
  const rules = cards.map((card) => [[words.dare, card.dare], [words.punishment, card.punishment]].map(([word, text]) => {
    context.font = `800 13px ${TEXT}`
    const indent = 300 + context.measureText(word).width + 30
    context.font = `600 17px ${TEXT}`
    return { word, indent, lines: wrapText((part) => context.measureText(part).width, text, WIDTH - 64 - indent, 2) }
  }))
  const heights = rules.map((rows) => ROW + rows.reduce((sum, { lines }) => sum + lines.length * LINE + 6, 0) + 26)
  canvas.width = WIDTH
  canvas.height = HEAD + heights.reduce((sum, height) => sum + height, 0) + FOOT
  const write = (text, x, y, font, color) => {
    context.font = font
    context.fillStyle = color
    context.fillText(text, x, y)
  }

  context.fillStyle = '#0b121a'
  context.fillRect(0, 0, WIDTH, canvas.height)
  context.fillStyle = '#ff4655'
  context.fillRect(40, 34, 7, 62)
  write(words.title, 64, 92, `66px ${TITLE}`, '#ece8e1')
  context.textAlign = 'right'
  write(words.meta, WIDTH - 40, 88, `700 22px ${TEXT}`, '#8794a0')
  context.textAlign = 'left'

  let next = HEAD
  cards.forEach((card, row) => {
    const [portrait, ...weapons] = pictures[row]
    const top = next
    const height = heights[row] - 14
    next += heights[row]
    context.save()
    context.beginPath()
    context.rect(40, top, WIDTH - 80, height)
    context.clip()
    context.fillStyle = '#151f2b'
    context.fillRect(40, top, WIDTH - 80, height)
    if (portrait) {
      // Head and shoulders: the figure is far taller than the row.
      const scale = 500 / portrait.height
      const width = portrait.width * scale
      context.drawImage(portrait, 150 - width / 2, top + 4, width, 500)
    }
    const fade = context.createLinearGradient(170, 0, 300, 0)
    fade.addColorStop(0, 'rgba(21,31,43,0)')
    fade.addColorStop(1, '#151f2b')
    context.fillStyle = fade
    context.fillRect(170, top, 130, height)
    context.fillStyle = '#151f2b'
    context.fillRect(299, top, WIDTH, height)
    context.fillStyle = card.color
    context.fillRect(40, top, 6, height)
    context.restore()

    write(card.name.toUpperCase(), 300, top + 34, `700 15px ${TEXT}`, '#aeb8c1')
    write(card.agent, 300, top + 80, `50px ${TITLE}`, '#ece8e1')
    write(card.role.toUpperCase(), 300, top + 104, `700 14px ${TEXT}`, card.color)

    card.weapons.forEach((weapon, column) => {
      const left = 540 + column * 208
      contain(context, weapons[column], left, top + 16, 180, 60)
      write(weapon.name, left, top + 104, `28px ${TITLE}`, '#ece8e1')
    })

    const measure = (text) => context.measureText(text).width
    let x = label(context, words.shield, 300, top + 137, '#aab8c4', '#2b3d4c')
    write(card.shield, x, top + 138, `600 17px ${TEXT}`, '#d8d7d2')
    x = label(context, words.banned, 660, top + 137, '#0b121a', '#ff4655')
    write(wrapText(measure, card.banned, WIDTH - 60 - x, 1)[0], x, top + 138, `600 17px ${TEXT}`, '#d8d7d2')
    let y = top + ROW + 22
    rules[row].forEach(({ word, indent, lines }, position) => {
      label(context, word, 300, y, ...(position ? ['#ff8791', '#3a1f28'] : ['#0b121a', '#e8c56a']))
      lines.forEach((line, number) => write(line, indent, y + 1 + number * LINE, `600 17px ${TEXT}`, position ? '#c8b8ba' : '#ece8e1'))
      y += lines.length * LINE + 6
    })
  })
  write(words.site, 40, canvas.height - 20, `600 18px ${TEXT}`, '#657481')
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no image'))), 'image/png')
  })
}
