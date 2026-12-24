/**
 * Downscales the artwork pulled by sync-assets.mjs to the size the page
 * actually paints it at. The API ships 1024x1024 agent portraits; the card
 * renders them in a 62px frame, so shipping the originals costs megabytes of
 * Largest Contentful Paint for nothing.
 *
 * Needs ImageMagick on PATH. Without it the sync still works, the images are
 * just left at their original size.
 */
import { execFile } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import path from 'node:path'

const run = promisify(execFile)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const assets = path.join(root, 'public', 'assets')

// Roughly three times the largest painted size, so the artwork still holds up
// on high-density displays.
const TARGETS = [
  { dir: 'agents', geometry: '192x192', colors: 256 },
  { dir: 'weapons', geometry: '360x360', colors: 256 },
]

const magick = await run('magick', ['-version']).then(() => 'magick', () => null)
if (!magick) {
  console.warn('ImageMagick not found — skipping image optimisation.')
  process.exit(0)
}

let before = 0
let after = 0
for (const { dir, geometry, colors } of TARGETS) {
  const folder = path.join(assets, dir)
  const files = (await readdir(folder)).filter((file) => file.endsWith('.png'))
  for (const file of files) {
    const target = path.join(folder, file)
    before += (await stat(target)).size
    await run(magick, [
      target,
      '-resize', `${geometry}>`,
      '-strip',
      '-colors', String(colors),
      '-define', 'png:compression-level=9',
      target,
    ])
    after += (await stat(target)).size
  }
  console.log(`${dir}: ${files.length} files -> max ${geometry}`)
}
console.log(`Artwork: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(2)} MB`)
