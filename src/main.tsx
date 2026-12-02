import './styles/dropdowns.css'
import './styles/platform-inputs.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import { restoreBrowserLauncherIcon } from './lib/nativeLauncherIcon'
import './index.css'

const NATIVE_CACHE_CLEANUP_KEY = 'rr-native-web-cache-cleaned-build'
const NATIVE_CACHE_CLEANUP_BUILD = '20261014'

async function clearNativeWebRuntimeCaches(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false

  let hadStaleRuntimeState = false
  try {
    if ('serviceWorker' in navigator) {
      hadStaleRuntimeState ||= Boolean(navigator.serviceWorker.controller)
      const registrations = await navigator.serviceWorker.getRegistrations()
      hadStaleRuntimeState ||= registrations.length > 0
      await Promise.all(registrations.map(registration => registration.unregister()))
    }
  } catch (error) {
    console.warn('Could not unregister the old native WebView service worker', error)
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys()
      hadStaleRuntimeState ||= keys.length > 0
      await Promise.all(keys.map(key => window.caches.delete(key)))
    }
  } catch (error) {
    console.warn('Could not clear the old native WebView CacheStorage', error)
  }

  // The first native launch after this fix reloads once after removing the old
  // controller and its precache, so React starts from the APK's bundled assets.
  if (hadStaleRuntimeState && localStorage.getItem(NATIVE_CACHE_CLEANUP_KEY) !== NATIVE_CACHE_CLEANUP_BUILD) {
    localStorage.setItem(NATIVE_CACHE_CLEANUP_KEY, NATIVE_CACHE_CLEANUP_BUILD)
    window.location.reload()
    return true
  }
  return false
}

// Remove the old persistent browser copy of the BYOK provider credential.
localStorage.removeItem('financial_os_ai_key')
import App from './App.tsx'

async function startApp() {
  const isReloadingAfterCleanup = await clearNativeWebRuntimeCaches()
  if (isReloadingAfterCleanup) return
  if (!Capacitor.isNativePlatform()) restoreBrowserLauncherIcon()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void startApp()
