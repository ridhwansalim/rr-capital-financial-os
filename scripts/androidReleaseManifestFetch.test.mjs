import assert from 'node:assert/strict'
import { fetchAndroidReleaseManifest } from '../src/services/androidReleaseManifestFetch.ts'

const originalFetch = globalThis.fetch
let capturedRequest
globalThis.fetch = async (input, init) => {
  capturedRequest = { url: new URL(String(input)), init }
  return new Response(JSON.stringify({ version: '2026.10.07' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

try {
  assert.deepEqual(await fetchAndroidReleaseManifest(), { version: '2026.10.07' })
  assert.equal(capturedRequest.url.origin, 'https://financial-os-orcin-ten.vercel.app')
  assert.equal(capturedRequest.url.pathname, '/android/version.json')
  assert.ok(capturedRequest.url.searchParams.has('_'), 'manifest request must be cache-busted')
  assert.deepEqual(capturedRequest.init, { cache: 'no-store' }, 'request must avoid author headers that trigger CORS preflight')
} finally {
  globalThis.fetch = originalFetch
}

console.info('Android release manifest fetch tests passed.')
