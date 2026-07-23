import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Service worker (phase 8 task 3): registered in PROD only — in dev it would
// fight Vite's HMR. Gives offline play and satisfies Chrome's installability
// (a fetch-handling SW). Scope defaults to BASE_URL (/tetris-pixi/).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
  })
}
