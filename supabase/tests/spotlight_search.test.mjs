import assert from 'node:assert/strict'
import { orderSpotlightResults, parseSpotlightAmount, resolveSpotlightKey } from '../../src/lib/spotlightSearch.ts'
import { searchSettings, settingsSearchUrl, settingsHashTarget } from '../../src/lib/settingsSearch.ts'

const unordered = [
  { category: 'Ledger', label: 'Groceries' },
  { category: 'Accounts', label: 'Everyday account' },
  { category: 'People', label: 'A customer' },
  { category: 'Shortcuts', label: 'App updates' },
  { category: 'Credit Cards', label: 'Travel card' },
  { category: 'Commitments', label: 'Car EMI' },
]
assert.deepEqual(orderSpotlightResults(unordered).map(result => result.label), [
  'App updates', 'A customer', 'Travel card', 'Everyday account', 'Groceries', 'Car EMI',
])

assert.deepEqual(resolveSpotlightKey('ArrowDown', 0, 3), { handled: true, index: 1 })
assert.deepEqual(resolveSpotlightKey('ArrowDown', 2, 3), { handled: true, index: 2 })
assert.deepEqual(resolveSpotlightKey('ArrowUp', 0, 3), { handled: true, index: 0 })
assert.deepEqual(resolveSpotlightKey('Home', 2, 3), { handled: true, index: 0 })
assert.deepEqual(resolveSpotlightKey('End', 0, 3), { handled: true, index: 2 })
assert.deepEqual(resolveSpotlightKey('PageDown', 0, 9), { handled: true, index: 5 })
assert.deepEqual(resolveSpotlightKey('PageUp', 8, 9), { handled: true, index: 3 })
assert.deepEqual(resolveSpotlightKey('Enter', 1, 3), { handled: true, index: 1, command: 'select' })
assert.equal(resolveSpotlightKey('Escape', 0, 0).command, 'close')
assert.equal(resolveSpotlightKey('ArrowDown', 0, 0).handled, false)

assert.equal(parseSpotlightAmount('₹ 50,900'), 50900)
assert.equal(parseSpotlightAmount('50,900.25'), 50900.25)
assert.equal(parseSpotlightAmount('0'), null)
assert.equal(parseSpotlightAmount('credit card'), null)
assert.equal(parseSpotlightAmount('50.900'), null)

for (const term of ['dark', 'light', 'DARK MODE', 'night mode', 'colour theme']) {
  const results=searchSettings(term)
  assert.ok(results.some(item=>item.title==='Color theme'),term)
  assert.equal(settingsSearchUrl(results.find(item=>item.title==='Color theme')),'/settings?section=appearance')
}
assert.ok(searchSettings('p').length>0)
assert.equal(settingsSearchUrl(searchSettings('passcode').find(item=>item.title==='App PIN')),'/settings?section=security#settings-app-pin')
assert.equal(settingsHashTarget('#settings-app-pin','security'),'settings-app-pin')
assert.equal(settingsHashTarget('#settings-app-pin','profile'),null)
assert.equal(settingsHashTarget('#unrelated-control','security'),null)
assert.equal(searchSettings('sms').length,0)
assert.ok(searchSettings('sms',true).some(item=>item.target==='bank-message-capture'))

console.log('Spotlight result ordering, keyboard movement, and INR amount parsing passed.')

const {searchPlatform,createSearchRecordIndex,transactionSearchType,matchesSearch}=await import('../../src/lib/platformSearch.ts')
for(const [term,path] of [
 ['money sent','/ledger'],['friends','/contacts'],['borrow','/debts'],['pots','/vaults'],
 ['due bills','/calendar'],['chitty','/chittis'],['credit cards','/accounts'],['charts','/'],
 ['analytics','/reports'],['unsent','/offline'],['parsed suggestions','/notifications'],
 ['grocery','/shopping-lists'],['allowance','/budgets'],['compounding','/calculators'],['fitness','/financial-health'],
])assert.ok(searchPlatform(term,{shopping_lists:true,budgets:true,calculators:true,financial_health_score:true}).some(item=>item.to===path),term)
assert.ok(!searchPlatform('grocery',{}).some(item=>item.to==='/shopping-lists'))
assert.ok(searchPlatform('dark').some(item=>item.label==='Color theme'))
assert.ok(searchPlatform('new debt').some(item=>item.to==='/?widgetAction=debt'))
assert.ok(searchPlatform('split bill').some(item=>item.to==='/?widgetAction=split'))
assert.ok(searchPlatform('record payment').some(item=>item.to==='/?widgetAction=expense'))
assert.deepEqual(searchPlatform('   '),[])
assert.equal(matchesSearch('Pay-later card','card pay later'),true)
assert.equal(transactionSearchType('SPENDING'),'expense')
assert.equal(transactionSearchType('transfers'),'transfer')
assert.equal(transactionSearchType('name of my friend'),null)
let clock=0
const recordIndex=createSearchRecordIndex(2,100,()=>clock)
recordIndex.add([{id:'a',label:'Primary bank',detail:'Checking account'},{id:'b',label:'Cousin',detail:'Connected person'}])
assert.equal(recordIndex.search('bank primary')[0].id,'a')
recordIndex.add([{id:'c',label:'Holiday',detail:'Savings vault'}])
assert.equal(recordIndex.search('primary').length,0)
clock=101
assert.equal(recordIndex.search('cousin').length,0)
recordIndex.add([{id:'owner-a',label:'Private record',detail:'Account'}]);recordIndex.clear()
assert.equal(recordIndex.search('private').length,0)
console.log('Platform vocabulary, feature gating, actions and bounded expiring record reuse passed.')

assert.equal(searchPlatform('appearance')[0].label,'Color theme')
