import {supabase} from './supabase'
import {localDB} from './db'
import {disableBiometricForOwner} from './biometrics'

const active=new Map<string,Promise<boolean>>()
/** Only a server-authorized, owner-verified full-profile reset clears device preferences. */
export function applyFreshProfileReset(ownerId:string):Promise<boolean>{
 const existing=active.get(ownerId);if(existing)return existing
 const run=(async()=>{
  let timer:ReturnType<typeof setTimeout>|undefined
  const result=await Promise.race([
   supabase.rpc('get_profile_reset_state'),
   new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Profile reset check timed out')),8000)})
  ]).finally(()=>clearTimeout(timer))
  if(result.error)throw result.error
  const cutoff=typeof result.data==='string'?result.data:''
  if(!cutoff||!Number.isFinite(Date.parse(cutoff)))return false
  const marker=`rr:profile-reset-applied:${ownerId}`
  if(localStorage.getItem(marker)===cutoff)return false
  const current=await supabase.auth.getSession()
  if(current.error||current.data.session?.user.id!==ownerId)return false
  await disableBiometricForOwner(ownerId)
  const verified=await supabase.auth.getSession()
  if(verified.error||verified.data.session?.user.id!==ownerId)return false
  await localDB.transaction('rw',localDB.outbox,localDB.accountCache,localDB.contactCache,async()=>{
   await localDB.outbox.where('owner_id').equals(ownerId).delete()
   await localDB.accountCache.delete(ownerId);await localDB.contactCache.delete(ownerId)
  })
  // Keep Supabase sign-in tokens and other owners' namespaced preferences.
  for(const key of Object.keys(localStorage)){
   if(key.startsWith('financial_os_')||key=== 'rr_theme_mode'||(key.includes(ownerId)&&key!==marker))localStorage.removeItem(key)
  }
  localStorage.setItem('rr_theme_mode','dark')
  localStorage.setItem(marker,cutoff)
  window.dispatchEvent(new CustomEvent('rr:profile-reset',{detail:{ownerId}}))
  return true
 })().finally(()=>active.delete(ownerId))
 active.set(ownerId,run);return run
}
