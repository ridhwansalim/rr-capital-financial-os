import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createThemeReveal, type ThemeRevealOptions } from '../lib/themeReveal'
import { supabase } from '../lib/supabase'

export type ThemeMode = 'light' | 'dark'

export function normalizeThemeMode(value: unknown): ThemeMode {
  if (value === 'light') return 'light'
  if (value === 'dark') return 'dark'
  if (value === 'amoled') return 'dark'
  if (value === 'system') return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  return 'light'
}

function applyThemeToDocument(mode: ThemeMode) {
  const canvas = mode === 'light' ? '#faf9f5' : '#141413'
  document.documentElement.dataset.theme = mode
  document.documentElement.style.colorScheme = mode
  document.documentElement.style.backgroundColor = canvas
  document.body.style.backgroundColor = canvas
  document.getElementById('root')?.style.setProperty('background-color', canvas)
}

let themeFadeTimer = 0
/** index.css fades every element's colors only while this marker is set. */
function markThemeFade() {
  document.documentElement.dataset.themeFading = ''
  window.clearTimeout(themeFadeTimer)
  themeFadeTimer = window.setTimeout(() => { delete document.documentElement.dataset.themeFading }, 400)
}

interface ThemeContextType {
  themeMode: ThemeMode
  setTheme: (mode: ThemeMode, options?: ThemeRevealOptions) => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const reveal = useRef<ReturnType<typeof createThemeReveal> | null>(null)
  if (!reveal.current) reveal.current = createThemeReveal()
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('rr_theme_mode')
    const normalized = normalizeThemeMode(saved)
    localStorage.setItem('rr_theme_mode', normalized)
    return normalized
  })

  const requestedMode = useRef(themeMode)
  const setTheme = useCallback((mode: ThemeMode, options?: ThemeRevealOptions) => {
    if (mode === requestedMode.current) return
    requestedMode.current = mode
    try { localStorage.setItem('rr_theme_mode', mode) } catch { /* The current session can still switch themes. */ }
    const apply = () => {
      markThemeFade()
      applyThemeToDocument(mode)
      if (options?.origin) flushSync(() => setThemeMode(mode))
      else setThemeMode(mode)
    }

    void reveal.current?.run(apply, options)
  }, [])

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const finish = () => { if (media.matches) reveal.current?.cancel(true) }
    media.addEventListener('change', finish)
    return () => { media.removeEventListener('change', finish); reveal.current?.cancel() }
  }, [])

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      supabase.from('profiles').select('theme_mode').eq('id', user.id).single().then(({ data }) => {
        if (data?.theme_mode) setTheme(normalizeThemeMode(data.theme_mode))
      })
    })
  }, [setTheme])

  useEffect(()=>{const reset=()=>setTheme('dark');window.addEventListener('rr:profile-reset',reset);return()=>window.removeEventListener('rr:profile-reset',reset)},[setTheme])

  useEffect(() => applyThemeToDocument(themeMode), [themeMode])

  return <ThemeContext.Provider value={{ themeMode, setTheme }}>{children}</ThemeContext.Provider>
}

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider')
  return context
}
