import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

const container = document.getElementById('root')
// Production serves /de/ with lang already set; the path check keeps the dev
// server, where every route falls back to the same index.html, honest too.
const germanRoute = window.location.pathname.startsWith('/de')
const locale = document.documentElement.lang === 'de' || germanRoute ? 'de' : 'en'
const app = (
  <StrictMode>
    <App initialLocale={locale} />
  </StrictMode>
)

// The build prerenders the default roll, so a plain visit can hydrate that
// markup instead of throwing it away. A share link carries a different roll in
// the hash and would not match, so it renders from scratch.
if (!window.location.hash && container.hasChildNodes()) hydrateRoot(container, app)
else createRoot(container).render(app)
