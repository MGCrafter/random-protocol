/**
 * Bakes the app into static HTML, one file per language.
 *
 * The page is a client-rendered SPA, which means a crawler that does not run
 * JavaScript sees an empty div — and the German copy never had a crawlable URL
 * at all, because the language lives in the hash. This step renders both
 * versions at build time to /index.html and /de/index.html, wires up canonical
 * and hreflang, and emits the sitemap.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { LOCALE_PATHS, SITE_URL, pageMeta, structuredData } from '../src/seo.js'
import { renderPage } from '../dist-ssr/entry-server.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const template = await readFile(path.join(dist, 'index.html'), 'utf8')
const locales = Object.keys(LOCALE_PATHS)

// Injected here rather than in index.html for two reasons: Vite warns about a
// non-module <script src> it cannot bundle, and `npm run dev` should not send
// events at all.
// The queue stub is what makes window.plausible callable before script.js has
// finished loading — without it every custom event fired early is dropped.
const analytics = process.env.PLAUSIBLE_DOMAIN
  ? `<script defer data-domain="${process.env.PLAUSIBLE_DOMAIN}" src="/js/script.js"></script>
    <script>window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)}</script>`
  : ''

const replaceTag = (html, pattern, replacement) => {
  if (!pattern.test(html)) throw new Error(`prerender: nothing matched ${pattern}`)
  return html.replace(pattern, replacement)
}

const alternates = (current) => [
  ...locales.map((locale) =>
    `<link rel="alternate" hreflang="${locale}" href="${SITE_URL}${LOCALE_PATHS[locale]}" />`),
  `<link rel="alternate" hreflang="x-default" href="${SITE_URL}${LOCALE_PATHS.en}" />`,
  `<link rel="canonical" href="${SITE_URL}${LOCALE_PATHS[current]}" />`,
  `<meta property="og:url" content="${SITE_URL}${LOCALE_PATHS[current]}" />`,
  `<meta property="og:locale" content="${current === 'de' ? 'de_DE' : 'en_US'}" />`,
].join('\n    ')

for (const locale of locales) {
  const meta = pageMeta(locale)
  const jsonLd = structuredData(locale)
    .map((block) => `<script type="application/ld+json">${JSON.stringify(block)}</script>`)
    .join('\n    ')

  let html = template
  html = replaceTag(html, /<html lang="[^"]*">/, `<html lang="${locale}">`)
  html = replaceTag(html, /<title>[\s\S]*?<\/title>/, `<title>${meta.title}</title>`)
  html = replaceTag(html, /<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${meta.description}" />`)
  html = replaceTag(html, /<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${meta.ogTitle}" />`)
  html = replaceTag(html, /<meta property="og:description" content="[^"]*" \/>/,
    `<meta property="og:description" content="${meta.description}" />`)
  html = replaceTag(html, /<meta name="twitter:title" content="[^"]*" \/>/,
    `<meta name="twitter:title" content="${meta.ogTitle}" />`)
  html = replaceTag(html, /<meta name="twitter:description" content="[^"]*" \/>/,
    `<meta name="twitter:description" content="${meta.description}" />`)
  // Absolute by spec, so they cannot be left as a hardcoded production URL:
  // a build with a different SITE_URL would otherwise advertise prod's image.
  html = replaceTag(html, /<meta property="og:image" content="[^"]*" \/>/,
    `<meta property="og:image" content="${meta.ogImage}" />`)
  html = replaceTag(html, /<meta property="og:image:alt" content="[^"]*" \/>/,
    `<meta property="og:image:alt" content="${meta.ogImageAlt}" />`)
  html = replaceTag(html, /<meta name="twitter:image" content="[^"]*" \/>/,
    `<meta name="twitter:image" content="${meta.ogImage}" />`)
  // The template ships one placeholder block; the real ones are language aware.
  html = replaceTag(html, /<script type="application\/ld\+json">[\s\S]*?<\/script>/, jsonLd)
  html = replaceTag(html, /<\/head>/, `  ${alternates(locale)}\n    ${analytics}\n  </head>`)
  html = replaceTag(html, /<div id="root"><\/div>/, `<div id="root">${renderPage(locale)}</div>`)

  const target = locale === 'en' ? dist : path.join(dist, locale)
  await mkdir(target, { recursive: true })
  await writeFile(path.join(target, 'index.html'), html)
  console.log(`prerendered ${LOCALE_PATHS[locale]} (${(html.length / 1024).toFixed(1)} kB)`)
}

const today = new Date().toISOString().slice(0, 10)
const urls = locales.map((locale) => `  <url>
    <loc>${SITE_URL}${LOCALE_PATHS[locale]}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${locale === 'en' ? '1.0' : '0.9'}</priority>
${locales.map((alt) => `    <xhtml:link rel="alternate" hreflang="${alt}" href="${SITE_URL}${LOCALE_PATHS[alt]}" />`).join('\n')}
  </url>`).join('\n')

await writeFile(path.join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`)
console.log(`sitemap.xml for ${SITE_URL}`)
