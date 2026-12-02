import test from 'node:test'
import assert from 'node:assert/strict'
import {createPageDataCache} from '../../src/lib/pageDataCache.ts'
import {isPageDataMutation} from '../../src/lib/pageDataMutation.ts'
import {concurrentReads} from '../../src/lib/concurrentReads.ts'
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
const tick=()=>new Promise(resolve=>queueMicrotask(resolve))

test('page snapshots deduplicate pending reads and cache only completed data',async()=>{
 const cache=createPageDataCache('owner-a'),gate=deferred();let calls=0
 const load=()=>{calls++;return gate.promise}
 const first=cache.load('accounts',load),second=cache.load('accounts',load)
 assert.equal(first,second);assert.equal(cache.peek('accounts'),undefined)
 await tick();assert.equal(calls,1);gate.resolve({balance:1250})
 await first;assert.deepEqual(cache.peek('accounts').data,{balance:1250})
})
test('writes supersede old reads; rejected refreshes retain the last completed snapshot',async()=>{
 const cache=createPageDataCache('owner-a'),old=deferred();let signal
 const stale=cache.load('ledger',s=>{signal=s;return old.promise});await tick()
 cache.invalidate();assert.equal(signal.aborted,true)
 await cache.load('ledger',async()=>({amount:200}))
 old.resolve({amount:100});await stale
 assert.deepEqual(cache.peek('ledger').data,{amount:200})
 await assert.rejects(cache.load('ledger',async()=>{throw new Error('network unavailable')}))
 assert.deepEqual(cache.peek('ledger').data,{amount:200})
})
test('owner lifetimes and parameter keys never share cached financial rows',async()=>{
 const first=createPageDataCache('owner-a'),second=createPageDataCache('owner-b'),gate=deferred()
 await first.load('account:1',async()=>({name:'private-a'}))
 assert.equal(first.peek('account:2'),undefined);assert.equal(second.peek('account:1'),undefined)
 const stale=first.load('private',()=>gate.promise);await tick();first.clear()
 gate.resolve({name:'private-a-late'});await stale
 assert.equal(first.peek('private'),undefined);assert.equal(first.peek('account:1'),undefined)
 assert.equal(second.peek('private'),undefined)
})
test('page cache expires old snapshots and evicts least recently used pages',async()=>{
 let now=0;const cache=createPageDataCache('owner',2,100,()=>now)
 await cache.load('a',async()=>1);await cache.load('b',async()=>2);cache.peek('a')
 await cache.load('c',async()=>3);assert.equal(cache.peek('b'),undefined)
 assert.equal(cache.peek('a').data,1);now=101;assert.equal(cache.peek('a'),undefined)
})
test('StrictMode effect replay reuses a pending read; real release aborts it',async()=>{
 const cache=createPageDataCache('owner');let signal,calls=0
 const releaseFirst=cache.hold('reports')
 const first=cache.load('reports',s=>{signal=s;calls++;return new Promise((_,reject)=>s.addEventListener('abort',()=>reject(new Error('cancelled'))))})
 await tick();releaseFirst();const releaseSecond=cache.hold('reports')
 const second=cache.load('reports',async()=>99)
 await tick();assert.equal(first,second);assert.equal(calls,1);assert.equal(signal.aborted,false)
 releaseSecond();await assert.rejects(first);assert.equal(signal.aborted,true)
})
test('all active refreshes keep a status until they finish, and errors take priority',()=>{
 const cache=createPageDataCache('owner'),base={refreshing:true,error:null,hasSnapshot:true,retry:()=>{}}
 cache.setStatus({...base,key:'accounts'});cache.setStatus({...base,key:'vaults'})
 cache.clearStatus('accounts');assert.equal(cache.getStatus().key,'vaults')
 cache.setStatus({...base,key:'accounts',error:'failed',refreshing:false})
 assert.equal(cache.getStatus().error,'failed');cache.clearStatus('accounts');assert.equal(cache.getStatus().key,'vaults')
 cache.clear();assert.equal(cache.getStatus(),null)
})
test('only financial writes invalidate snapshots; read RPCs and preferences never create reload loops',()=>{
 for(const path of ['/rest/v1/accounts','/rest/v1/contacts','/rest/v1/transactions']){
  assert.equal(isPageDataMutation(path,'PATCH'),true);assert.equal(isPageDataMutation(path,'GET'),false)
 }
 for(const rpc of ['profile_labels','search_users','list_installment_occurrences','list_pending_account_invites','sync_recent_searches','get_telegram_link_status']) assert.equal(isPageDataMutation('/rest/v1/rpc/'+rpc,'POST'),false)
 assert.equal(isPageDataMutation('/rest/v1/profiles','PATCH'),false)
 assert.equal(isPageDataMutation('/auth/v1/logout','POST'),false)
 assert.equal(isPageDataMutation('/rest/v1/rpc/post_ledger_transaction','POST'),true)
 assert.equal(isPageDataMutation('/rest/v1/rpc/adjust_savings_vault_balance','POST'),true)
})
test('background occurrence reads are bounded and retain their original order',async()=>{
 let active=0,peak=0;const gates=Array.from({length:5},deferred)
 const result=concurrentReads(gates.map((gate,index)=>async()=>{active++;peak=Math.max(peak,active);await gate.promise;active--;return index}),2)
 await tick();assert.equal(active,2);gates[1].resolve();await tick();await tick();gates[0].resolve();gates[2].resolve();await tick();await tick();gates[3].resolve();gates[4].resolve()
 assert.deepEqual(await result,[0,1,2,3,4]);assert.equal(peak,2)
 const controller=new AbortController();controller.abort()
 await assert.rejects(concurrentReads([async()=>1],1,controller.signal))
})
