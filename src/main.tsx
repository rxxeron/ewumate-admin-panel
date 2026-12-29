import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'react-hot-toast'
import { ThemeProvider } from './components/ThemeContext.tsx'
// Imported here, not in index.css: Tailwind would keep their file paths as they are and the build would lose the fonts.
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/sora/latin-600.css'
import '@fontsource/sora/latin-700.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: 'var(--popover)',
            color: 'var(--popover-foreground)',
            borderRadius: '14px',
            padding: '12px 16px',
            fontSize: '14px',
            fontWeight: 500,
            boxShadow: '0 12px 32px rgb(37 28 59 / 0.18)',
          },
          success: {
            iconTheme: { primary: '#0A7567', secondary: '#064e3b' },
          },
          error: {
            iconTheme: { primary: '#A3231A', secondary: '#7f1d1d' },
            duration: 6000,
          },
        }}
      />
      <App />
    </ThemeProvider>
  </StrictMode>,
)

