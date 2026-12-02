import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'

const publicAndroidDir = path.resolve('public/android')
const distAndroidDir = path.resolve('dist/android')
const originalManifest = JSON.parse(await readFile(path.join(publicAndroidDir, 'version.json'), 'utf8'))
const apk = await readFile(path.join(publicAndroidDir, 'RR-Capital.apk'))
const checksum = createHash('sha256').update(apk).digest('hex')

if (originalManifest.packageId !== 'com.rrcapital.finance'
  || !Number.isSafeInteger(originalManifest.versionCode)
  || !originalManifest.apkUrl
  || checksum !== String(originalManifest.sha256).toLowerCase()) {
  throw new Error('The staged Android APK does not match its release manifest.')
}

const [year, month, day] = String(originalManifest.versionName || '').split('.').map(Number)
const derivedDateVersion = `${year}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`
const manifest = {
  ...originalManifest,
  version: originalManifest.version || derivedDateVersion,
  buildNumber: originalManifest.buildNumber || originalManifest.versionCode,
  downloadUrl: originalManifest.downloadUrl || originalManifest.apkUrl,
  releaseNotes: originalManifest.releaseNotes || 'Bug fixes and performance improvements',
  minSupportedVersion: originalManifest.minSupportedVersion || '2026.01.01',
}
if (manifest.buildNumber !== manifest.versionCode
  || !/^\d{4}\.\d{2}\.\d{2}$/.test(manifest.version)
  || !/^\d{4}\.\d{2}\.\d{2}$/.test(manifest.minSupportedVersion)
  || manifest.downloadUrl !== manifest.apkUrl) {
  throw new Error('The Android release manifest fields do not match the APK release metadata.')
}

await mkdir(distAndroidDir, { recursive: true })
await writeFile(path.join(publicAndroidDir, 'version.json'), JSON.stringify(manifest, null, 2) + '\n')
await writeFile('api/android/releaseManifest.ts', `export const androidReleaseManifest = ${JSON.stringify(manifest)} as const\n`)
await copyFile(path.join(publicAndroidDir, 'RR-Capital.apk'), path.join(distAndroidDir, 'RR-Capital.apk'))
await copyFile(path.join(publicAndroidDir, 'version.json'), path.join(distAndroidDir, 'version.json'))
process.stdout.write(`Staged verified Android APK for deployment: ${manifest.versionName} (${manifest.versionCode})\n`)
