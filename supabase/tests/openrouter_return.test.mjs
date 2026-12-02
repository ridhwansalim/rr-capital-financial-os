import assert from 'node:assert/strict'
import { isOpenRouterReturn } from '../../src/lib/openRouterReturn.ts'
const now=1000,owner='owner-one',other='owner-two',state='fixture-state'
function storage(value, keyOwner=owner){const key=`rr-ai-openrouter-${keyOwner}`;return {length:1,key:()=>key,getItem:()=>JSON.stringify(value)}}
const pending={owner,state,verifier:'x'.repeat(64),expires:now+10000,headless:false}
const search='?code=fixture-code&state=fixture-state'
assert.equal(isOpenRouterReturn('/settings',search,owner,storage(pending),now),true)
assert.equal(isOpenRouterReturn('/settings',search,undefined,storage(pending),now),true)
assert.equal(isOpenRouterReturn('/auth/callback',search,owner,storage(pending),now),false)
assert.equal(isOpenRouterReturn('/settings',search,other,storage(pending),now),false)
assert.equal(isOpenRouterReturn('/settings','?code=fixture-code&state=wrong',owner,storage(pending),now),false)
assert.equal(isOpenRouterReturn('/settings','?code=fixture-code',owner,storage(pending),now),false)
for(const p of [{...pending,expires:now-1},{...pending,headless:true},{...pending,verifier:''},{...pending,owner:other}])assert.equal(isOpenRouterReturn('/settings',search,owner,storage(p),now),false)
assert.equal(isOpenRouterReturn('/settings','?ai_oauth=openrouter&code=fixture',owner,storage(null),now),true)
assert.equal(isOpenRouterReturn('/settings',search,owner,{length:1,key(){throw new Error('blocked')}},now),false)
console.log('OpenRouter return: code/state-only correlation, owner, expiry, PKCE presence, headless and unrelated auth callback boundaries passed.')
