import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { ExternalBrowser } from './androidExternalBrowser'
import { fetchAndroidReleaseManifest } from './androidReleaseManifestFetch'

const RELEASE_HOST = 'financial-os-orcin-ten.vercel.app'

export interface ApkUpdateManifest {
  version: string
  buildNumber: number
  downloadUrl: string
  releaseNotes: string
  minSupportedVersion: string
  packageId: string
  versionCode: number
  sha256: string
}

export interface ApkUpdateCheck {
  currentVersion: string
  currentBuild: number
  manifest: ApkUpdateManifest | null
  updateAvailable: boolean
}

function isApkUpdateManifest(value: unknown): value is ApkUpdateManifest {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<ApkUpdateManifest>
  return item.packageId === 'com.rrcapital.finance'
    && typeof item.version === 'string'
    && Number.isSafeInteger(item.buildNumber)
    && typeof item.downloadUrl === 'string'
    && typeof item.releaseNotes === 'string'
    && typeof item.minSupportedVersion === 'string'
    && Number.isSafeInteger(item.versionCode)
    && typeof item.sha256 === 'string'
    && /^[a-f\d]{64}$/i.test(item.sha256)
}

function isAndroidApk() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export async function checkAndroidApkUpdate(): Promise<ApkUpdateCheck | null> {
  if (!isAndroidApk()) return null

  const appInfo = await App.getInfo()
  const currentBuild = Number.parseInt(appInfo.build || '', 10)
  if (!Number.isSafeInteger(currentBuild)) throw new Error('Android did not provide a valid installed build number.')
  const value = await fetchAndroidReleaseManifest(Date.now())
  if (!isApkUpdateManifest(value)) throw new Error('The Android update manifest is invalid.')

  const download = new URL(value.downloadUrl)
  if (download.protocol !== 'https:' || download.hostname !== RELEASE_HOST || download.pathname !== '/android/RR-Capital.apk') {
    throw new Error('The Android update manifest has an untrusted download URL.')
  }

  return {
    currentVersion: appInfo.version || 'Unknown',
    currentBuild,
    manifest: value,
    updateAvailable: value.buildNumber > currentBuild && value.versionCode === value.buildNumber,
  }
}

export async function downloadAndInstallAndroidApk(manifest: ApkUpdateManifest) {
  if (!isAndroidApk()) return null
  const download = new URL(manifest.downloadUrl)
  if (download.protocol !== 'https:' || download.hostname !== RELEASE_HOST || download.pathname !== '/android/RR-Capital.apk') {
    throw new Error('The Android APK URL is not from the trusted release host.')
  }
  await ExternalBrowser.openApkDownload({ url: download.href })
  return { permissionRequired: false, opened: true }
}
