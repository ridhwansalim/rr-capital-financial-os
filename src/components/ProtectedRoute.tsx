import {applyFreshProfileReset} from '../lib/freshProfileReset'
import React, { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { PageDataProvider } from '../lib/pageData'
const InitialSetupGate = lazy(() => import('./InitialSetupGate'))

function WorkspaceSyncBootstrap() {
  useEffect(() => {
    void import('../lib/sync').catch(() => { console.error('Could not start offline transaction sync') })
  }, [])
  return null
}

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [resetReady,setResetReady]=useState<string|null>(null)
  const [ownerId, setOwnerId] = useState<string | null | undefined>(undefined)
  const isAuthenticated = ownerId === undefined ? null : Boolean(ownerId)
  const location = useLocation()

  useEffect(() => {
    let active = true
    let authRevision = 0
    // Check active session on mount
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active && authRevision === 0) setOwnerId(session?.user.id || null)
    })

    // Listen for auth changes (e.g., token expiration or logout)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      authRevision++
      if (active) setOwnerId(session?.user.id || null)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(()=>{
    let current=true
    if(ownerId)void applyFreshProfileReset(ownerId).catch(()=>false).then(()=>{if(current)setResetReady(ownerId)})
    return()=>{current=false}
  },[ownerId])

  if (isAuthenticated === null || (ownerId && resetReady!==ownerId)) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    )
  }

  if (!isAuthenticated) {
    // Redirect to auth, saving the attempted URL so we can bounce them back after login if needed
    return <Navigate to="/auth" state={{ from: location }} replace />
  }

  return <PageDataProvider key={ownerId} ownerId={ownerId!}><Suspense fallback={<div role="status" className="min-h-screen flex items-center justify-center">Opening your workspace...</div>}><InitialSetupGate ownerId={ownerId!}><WorkspaceSyncBootstrap />{children}</InitialSetupGate></Suspense></PageDataProvider>
}
