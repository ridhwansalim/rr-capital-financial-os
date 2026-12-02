import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'

const [manifest, plugin, activity, service, layout, settings, main, updateService, gradle, releaseManifest] = await Promise.all([
  readFile('android/app/src/main/AndroidManifest.xml', 'utf8'),
  readFile('android/app/src/main/java/com/rrcapital/finance/LauncherIconPlugin.java', 'utf8'),
  readFile('android/app/src/main/java/com/rrcapital/finance/MainActivity.java', 'utf8'),
  readFile('src/lib/nativeLauncherIcon.ts', 'utf8'),
  readFile('src/components/Layout.tsx', 'utf8'),
  readFile('src/screens/Settings.tsx', 'utf8'),
  readFile('src/main.tsx', 'utf8'),
  readFile('src/services/appUpdateService.ts', 'utf8'),
  readFile('android/app/build.gradle', 'utf8'),
  readFile('public/android/version.json', 'utf8'),
])

const aliases = ['DefaultIcon', 'InvertedDarkIcon', 'LightBrandIcon', 'MonochromeIcon']
const icons = ['system', 'dark', 'cream', 'monochrome']
for (const alias of aliases) {
  assert.match(manifest, new RegExp(`<activity-alias[\\s\\S]*?android:name="\\.${alias}"[\\s\\S]*?android:targetActivity="\\.MainActivity"[\\s\\S]*?android:icon="@mipmap/ic_launcher(?:_dark|_light|_monochrome)?"[\\s\\S]*?</activity-alias>`))
  assert.match(plugin, new RegExp(`"\\.${alias}"`))
}
for (const icon of icons) assert.match(plugin, new RegExp(`"${icon}"`))
assert.match(plugin, /setComponentEnabledSetting[\s\S]*?PackageManager\.DONT_KILL_APP/)
assert.match(activity, /registerPlugin\(LauncherIconPlugin\.class\)/)
assert.match(settings, /showAppearance && \(/)
assert.match(settings, /onClick=\{\(\) => void chooseLauncherIcon\(option\.id\)\}/)
assert.match(layout, /LAUNCHER_ICON_CHANGE_EVENT/)
assert.match(layout, /LAUNCHER_ICON_PATHS\[launcherIcon\]/)
assert.match(service, /Capacitor\.getPlatform\(\) === 'android'/)
assert.match(main, /restoreBrowserLauncherIcon\(\)/)
assert.match(settings, /Capacitor\.getPlatform\(\) === 'android'[\s\S]*?checkAndroidApkUpdate\(\)/)
assert.match(settings, /const showAppearance = Capacitor\.getPlatform\(\) === 'android'/)
assert.match(updateService, /value\.buildNumber > currentBuild/)

const versionName = gradle.match(/versionName\s+["']([^"']+)["']/)?.[1]
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1])
const publishedManifest = JSON.parse(releaseManifest)
assert.equal(publishedManifest.versionName, versionName)
assert.equal(publishedManifest.versionCode, versionCode)
assert.equal(publishedManifest.buildNumber, versionCode)
assert.ok(versionCode > 20261007, 'APK versionCode must be newer than the previously published build.')

for (const suffix of ['', '-dark', '-cream', '-monochrome']) {
  await access(`public/android-icons/rr-capital-icon${suffix}-512.png`)
}

process.stdout.write('Launcher icon aliases, Capacitor bridge, settings selector, live branding, and PNG assets are wired.\n')
