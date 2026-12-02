import { Capacitor, registerPlugin } from '@capacitor/core'

export type LauncherIconId = 'system' | 'dark' | 'cream' | 'monochrome'
export const LAUNCHER_ICON_CHANGE_EVENT = 'rr:launcher-icon-change'

interface LauncherIconPlugin {
  changeIcon(options: { aliasName: string }): Promise<{ icon: LauncherIconId; aliasName: string }>
  getIcon(): Promise<{ icon: LauncherIconId; aliasName: string }>
}

const LauncherIcon = registerPlugin<LauncherIconPlugin>('LauncherIcon')

export const LAUNCHER_ICON_PATHS: Record<LauncherIconId, string> = {
  system: '/android-icons/rr-capital-icon-512.png',
  dark: '/android-icons/rr-capital-icon-dark-512.png',
  cream: '/android-icons/rr-capital-icon-cream-512.png',
  monochrome: '/android-icons/rr-capital-icon-monochrome-512.png',
}

const ANDROID_ICON_ALIASES: Record<LauncherIconId, string> = {
  system: '.MainActivityDefault',
  dark: '.MainActivityDark',
  cream: '.MainActivityCream',
  monochrome: '.MainActivityMonochrome',
}

function isAndroidApk() {
  return Capacitor.getPlatform() === 'android'
}

function applyBrowserIcon(icon: LauncherIconId) {
  document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]')
    .forEach(link => { link.href = LAUNCHER_ICON_PATHS[icon] })
}

/** Restore the persisted favicon after a browser or PWA reload. */
export function restoreBrowserLauncherIcon() {
  if (isAndroidApk()) return
  const saved = localStorage.getItem('rr-capital-app-icon')
  const icon: LauncherIconId = saved === 'dark' || saved === 'cream' || saved === 'monochrome' ? saved : 'system'
  applyBrowserIcon(icon)
}

function publishLauncherIconChange(icon: LauncherIconId) {
  localStorage.setItem('rr-capital-app-icon', icon)
  applyBrowserIcon(icon)
  window.dispatchEvent(new CustomEvent<LauncherIconId>(LAUNCHER_ICON_CHANGE_EVENT, { detail: icon }))
}

export async function getNativeLauncherIcon(): Promise<LauncherIconId> {
  if (!isAndroidApk()) {
    const saved = localStorage.getItem('rr-capital-app-icon')
    const icon = saved === 'dark' || saved === 'cream' || saved === 'monochrome' ? saved : 'system'
    publishLauncherIconChange(icon)
    return icon
  }
  const result = await LauncherIcon.getIcon()
  publishLauncherIconChange(result.icon)
  return result.icon
}

export async function setNativeLauncherIcon(icon: LauncherIconId): Promise<LauncherIconId> {
  if (!isAndroidApk()) {
    publishLauncherIconChange(icon)
    return icon
  }
  const result = await LauncherIcon.changeIcon({ aliasName: ANDROID_ICON_ALIASES[icon] })
  publishLauncherIconChange(result.icon)
  return result.icon
}
