import '@fontsource-variable/archivo/wdth.css'
import './styles/base.css'
import './styles/auth.css'
import './styles/library.css'
import './styles/pages.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'

const container = document.getElementById('root')
if (!container) throw new Error('Falta el elemento #root')
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
