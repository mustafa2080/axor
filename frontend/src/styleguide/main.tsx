import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../fonts.css'
import '../index.css'
import '../components.css'
import '../motifs.css'
import '../shell.css'
import './styleguide.css'
import { StyleGuide } from './StyleGuide.tsx'

// نقطة دخول ورقة الأنماط. مش جزء من التطبيق: بتتبني لوحدها بـ vite.styleguide.config.ts.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StyleGuide />
  </StrictMode>,
)
