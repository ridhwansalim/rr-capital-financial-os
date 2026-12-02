import { createClient } from '@supabase/supabase-js'
import { isPageDataMutation } from './pageDataMutation'
import { isOpenRouterReturn } from './openRouterReturn'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables. Check your .env.local file.")
}

// This creates the single connection tunnel we will use across the entire app
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { detectSessionInUrl: !(typeof window !== 'undefined' && isOpenRouterReturn(window.location.pathname, window.location.search)) },
  global: { fetch: async (input, init) => {
    const response = await fetch(input, init)
    if (response.ok && typeof window !== 'undefined') {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      const method = init?.method || (input instanceof Request ? input.method : 'GET')
      if (isPageDataMutation(url.pathname, method)) window.dispatchEvent(new Event('rr:page-data-mutated'))
    }
    return response
  } },
})
