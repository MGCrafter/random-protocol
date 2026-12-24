import { DARE_COUNTS, UI } from './i18n.js'

/** Production origin. Override at build time with SITE_URL=... npm run build. */
export const SITE_URL = (typeof process !== 'undefined' && process.env?.SITE_URL)
  || 'https://random-protocol.eu'

export const LOCALE_PATHS = { en: '/', de: '/de/' }

/** Each locale ships its own share card; the artwork bakes in the URL and copy. */
export const OG_IMAGES = { en: '/og.png', de: '/og-de.png' }

/**
 * Single source for everything a search engine reads. The runtime effect in
 * App.jsx and the build-time prerender both call this, so the tab title, the
 * meta description and the structured data can never drift apart.
 */
export function pageMeta(locale) {
  const t = UI[locale]
  return {
    lang: locale,
    title: locale === 'de'
      ? 'VALORANT Randomizer – Agenten, Waffen & Challenges | Random Protocol'
      : 'VALORANT Randomizer – Agents, Loadouts & Challenges | Random Protocol',
    description: locale === 'de'
      ? `Kostenloser VALORANT-Randomizer: zufällige Agenten, Waffen, Schilde und ${DARE_COUNTS.standard} echte Gameplay-Challenges für 1–5 Spieler. Ohne Anmeldung, mit teilbarem Link und Live-Session fürs ganze Team.`
      : `Free VALORANT randomizer: random agents, weapons, shields and ${DARE_COUNTS.standard} real gameplay challenges for 1–5 players. No account, shareable link, live session for the whole squad.`,
    ogTitle: locale === 'de'
      ? 'VALORANT Randomizer – Agenten, Waffen & Challenges'
      : 'VALORANT Randomizer – Agents, Loadouts & Challenges',
    canonical: `${SITE_URL}${LOCALE_PATHS[locale]}`,
    ogImage: `${SITE_URL}${OG_IMAGES[locale]}`,
    ogImageAlt: locale === 'de'
      ? 'Random Protocol – VALORANT-Randomizer für Agenten, Ausrüstung und Challenges'
      : 'Random Protocol – VALORANT agent, loadout and challenge randomizer',
    heading: t.seoTitle,
  }
}

/** JSON-LD blocks written into the prerendered HTML. */
export function structuredData(locale) {
  const t = UI[locale]
  const meta = pageMeta(locale)
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Random Protocol – VALORANT Randomizer',
      alternateName: locale === 'de'
        ? ['VALORANT Zufallsgenerator', 'VALORANT Challenge Generator', 'VALORANT Loadout Randomizer']
        : ['VALORANT Random Agent Generator', 'VALORANT Challenge Generator', 'VALORANT Loadout Randomizer'],
      url: meta.canonical,
      description: meta.description,
      applicationCategory: 'GameApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript',
      inLanguage: locale,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      featureList: t.faq.map((entry) => entry.q),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: locale,
      mainEntity: t.faq.map((entry) => ({
        '@type': 'Question',
        name: entry.q,
        acceptedAnswer: { '@type': 'Answer', text: entry.a },
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: t.seoHowTitle,
      inLanguage: locale,
      description: t.seoHow,
      step: t.howToSteps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: step.text,
      })),
    },
  ]
}
