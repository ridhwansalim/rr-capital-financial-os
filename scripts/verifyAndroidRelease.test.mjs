import assert from 'node:assert/strict'
import { findReleaseProblems, RELEASE_CERT_SHA256 } from './verifyAndroidRelease.mjs'

const good = {
  badging: "package: name='com.rrcapital.finance' versionCode='20261230' versionName='2026.12.30' platformBuildVersionName='16'\n",
  certs: `Signer #1 certificate SHA-256 digest: ${RELEASE_CERT_SHA256}\n`,
  versionCode: 20261230,
  versionName: '2026.12.30',
}
assert.deepEqual(findReleaseProblems(good), [])
assert.equal(findReleaseProblems({ ...good, badging: `${good.badging}application-debuggable\n` }).length, 1)
assert.equal(findReleaseProblems({ ...good, certs: `Signer #1 certificate SHA-256 digest: ${'a'.repeat(64)}\n` }).length, 1)
assert.equal(findReleaseProblems({ ...good, certs: '' }).length, 1)
assert.equal(findReleaseProblems({ ...good, versionCode: 20261231 }).length, 1)
