import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

// Certificate of every APK published so far. Android refuses an update signed with
// another key, and people would have to uninstall the app first.
export const RELEASE_CERT_SHA256 = '29861ea2dd5c7cb073339e410d8877af38694c25914d1f1f5163f58ca60c4725'

/** Problems that must stop a release, given the output of aapt2 and apksigner. */
export function findReleaseProblems({ badging, certs, versionCode, versionName }) {
  const problems = []
  if (/^application-debuggable/m.test(badging)) problems.push('it is a debug build')
  if (!badging.includes("package: name='com.rrcapital.finance'")) problems.push('it has the wrong package name')
  if (!badging.includes(`versionCode='${versionCode}' versionName='${versionName}'`)) problems.push('its version does not match android/app/build.gradle')
  const signers = [...certs.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g)].map(match => match[1])
  if (!signers.length || signers.some(signer => signer !== RELEASE_CERT_SHA256)) problems.push('it is not signed with the key used by the published app')
  return problems
}

function buildToolsDir() {
  const local = existsSync('android/local.properties') ? readFileSync('android/local.properties', 'utf8') : ''
  const sdk = local.match(/^sdk\.dir=(.+)$/m)?.[1].trim().replace(/\\(.)/g, '$1') || process.env.ANDROID_HOME
  if (!sdk) throw new Error('Android SDK not found: set sdk.dir in android/local.properties or ANDROID_HOME.')
  const root = path.join(sdk, 'build-tools')
  return path.join(root, readdirSync(root).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1))
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error || result.status !== 0) throw new Error(`Could not check the APK: ${result.error?.message || result.stderr}`)
  return result.stdout
}

export function verifyAndroidRelease(apkPath, version) {
  const tools = buildToolsDir()
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java'
  const problems = findReleaseProblems({
    ...version,
    badging: run(path.join(tools, 'aapt2'), ['dump', 'badging', apkPath]),
    certs: run(java, ['-jar', path.join(tools, 'lib', 'apksigner.jar'), 'verify', '--print-certs', apkPath]),
  })
  if (problems.length) throw new Error(`This APK must not be released: ${problems.join('; ')}.`)
}
