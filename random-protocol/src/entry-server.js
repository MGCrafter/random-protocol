import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import App from './App.jsx'

/** Used by scripts/prerender.mjs to bake the default roll into the HTML. */
export function renderPage(locale) {
  return renderToString(createElement(App, { initialLocale: locale }))
}
