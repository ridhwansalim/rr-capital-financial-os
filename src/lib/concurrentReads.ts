/** Bound background read fan-out while preserving Promise.all result order. */
export async function concurrentReads<T>(jobs: Array<() => Promise<T>>, limit: number, signal?: AbortSignal): Promise<T[]> {
  const results = new Array<T>(jobs.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, limit)) }, async () => {
    while (next < jobs.length) {
      if (signal?.aborted) throw new Error('Read cancelled')
      const index = next++
      results[index] = await jobs[index]()
    }
  }))
  return results
}
