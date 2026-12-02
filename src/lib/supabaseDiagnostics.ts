type SupabaseErrorShape = {
  code?: unknown
  message?: unknown
  details?: unknown
  hint?: unknown
}

function safeText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 1200) || null
}

/** Log only the Supabase response fields requested for diagnosis; never log a request or JWT. */
export function logSupabaseFailure(
  context: string,
  error: unknown,
  status?: number | null,
  statusText?: string
) {
  const value = error && typeof error === 'object' ? error as SupabaseErrorShape : {}
  const diagnostic = {
    status: status ?? null,
    statusText: statusText ?? null,
    code: safeText(value.code),
    message: safeText(value.message),
    details: safeText(value.details),
    hint: safeText(value.hint),
  }
  console.error(`[RR_SUPABASE_ERROR:${context}] ${JSON.stringify(diagnostic)}`)
  return diagnostic
}

export function formatSupabaseFailure(diagnostic: ReturnType<typeof logSupabaseFailure>): string {
  const lines = [
    diagnostic.code ? `Code: ${diagnostic.code}` : null,
    diagnostic.status !== null ? `HTTP: ${diagnostic.status}${diagnostic.statusText ? ` ${diagnostic.statusText}` : ''}` : null,
    diagnostic.message ? `Message: ${diagnostic.message}` : null,
    diagnostic.details ? `Details: ${diagnostic.details}` : null,
    diagnostic.hint ? `Hint: ${diagnostic.hint}` : null,
  ].filter((line): line is string => Boolean(line))
  return lines.length ? `Supabase rejected the request.\n\n${lines.join('\n')}` : 'Supabase rejected the request without diagnostic details.'
}

export function isDefiniteSupabaseRejection(code?: string | null, status?: number | null): boolean {
  if (code && (/^(22|23|28|42501|PGRST)/.test(code))) return true
  return typeof status === 'number'
    && status >= 400 && status < 500
    && ![408, 425, 429].includes(status)
}

export function isSupabaseAuthRejection(code?: string | null, status?: number | null): boolean {
  return status === 401 || code === '28000' || code === 'PGRST301'
}

export function serverRetryMessage(status?: number | null, code?: string | null): string {
  const statusLabel = typeof status === 'number' ? `HTTP ${status}` : 'an HTTP error'
  const codeLabel = code ? ` (code ${code})` : ''
  return `Supabase responded with ${statusLabel}${codeLabel}. This entry remains queued and will retry with its original request ID.`
}
