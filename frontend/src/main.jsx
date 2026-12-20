import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { native } from './platform'
import { beforeLaunch } from './updates'

// Switch bundles only before rendering, never during editing or sync.
if (native) await beforeLaunch().catch(console.warn)
else if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(console.warn)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
