const ANDROID_MANIFEST_URL = 'https://financial-os-orcin-ten.vercel.app/android/version.json'

export async function fetchAndroidReleaseManifest(cacheBust = Date.now()): Promise<unknown> {
  const url = new URL(ANDROID_MANIFEST_URL)
  url.searchParams.set('t', String(cacheBust))
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Update check failed (HTTP ${response.status}).`)
  return response.json() as Promise<unknown>
}
