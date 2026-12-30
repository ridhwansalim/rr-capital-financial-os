import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createAppVersionManifest } from './appVersionManifest.mjs'
import { verifyAndroidRelease } from './verifyAndroidRelease.mjs'

const gradle = await readFile('android/app/build.gradle', 'utf8')
const versionName = gradle.match(/versionName\s+["']([^"']+)["']/)?.[1]
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1])
if (!versionName || !Number.isSafeInteger(versionCode) || versionCode <= 0) throw new Error('Could not read a valid Android version from android/app/build.gradle.')
const versionParts = versionName.split('.').map(Number)
if (versionParts.length !== 3 || versionParts.some(part => !Number.isSafeInteger(part))) throw new Error('Android versionName must use YYYY.M.D components.')
const dateVersion = `${versionParts[0]}.${String(versionParts[1]).padStart(2, '0')}.${String(versionParts[2]).padStart(2, '0')}`
const minSupportedVersion = process.env.RR_MIN_SUPPORTED_VERSION || '2026.01.01'
if (!/^\d{4}\.\d{2}\.\d{2}$/.test(minSupportedVersion)) throw new Error('RR_MIN_SUPPORTED_VERSION must use YYYY.MM.DD format.')

const apkPath = 'android/app/build/outputs/apk/release/app-release.apk'
verifyAndroidRelease(apkPath, { versionCode, versionName })
const apk = await readFile(apkPath)
const sha256 = createHash('sha256').update(apk).digest('hex')
const manifest = {
  version: dateVersion,
  buildNumber: versionCode,
  downloadUrl: 'https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk',
  releaseNotes: process.env.RR_RELEASE_NOTES || 'Bug fixes and performance improvements',
  minSupportedVersion,
  packageId: 'com.rrcapital.finance',
  versionName,
  versionCode,
  apkUrl: 'https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk',
  sha256,
  releasedAt: new Date().toISOString(),
}
const appVersionManifest = await createAppVersionManifest({
  version: JSON.parse(await readFile('dist/ota/manifest.json', 'utf8')).version,
})

await mkdir('public/android', { recursive: true })
await copyFile(apkPath, 'RR-Capital.apk')
await copyFile(apkPath, 'public/android/RR-Capital.apk')
await writeFile('public/android/version.json', JSON.stringify(manifest, null, 2) + '\n')
await writeFile('public/version.json', JSON.stringify(appVersionManifest, null, 2) + '\n')
// Keep the web deployment's installer current after the APK has been built.
// The next web build removes this copy before Capacitor sync to avoid nesting.
await mkdir('dist/android', { recursive: true })
await copyFile(apkPath, 'dist/android/RR-Capital.apk')
await writeFile('dist/android/version.json', JSON.stringify(manifest, null, 2) + '\n')
await writeFile('dist/version.json', JSON.stringify(appVersionManifest, null, 2) + '\n')
await writeFile('api/android/releaseManifest.ts', `export const androidReleaseManifest = ${JSON.stringify(manifest)} as const\n`)
process.stdout.write(`Android APK release asset staged: public/android/RR-Capital.apk\nVersion: ${versionName} (${versionCode})\nSHA-256: ${sha256}\n`)
