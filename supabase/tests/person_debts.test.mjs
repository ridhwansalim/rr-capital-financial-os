import {test} from 'node:test'
import assert from 'node:assert/strict'
import {debtTotals,owedToViewer,canSettleDebt} from '../../src/lib/personDebts.ts'
const base={id:'test',owner_id:'me',description:'Debt',type:'lent',amount:300,status:'ACCEPTED',created_at:'2026-01-01',creditor_profile_id:'me',debtor_profile_id:'friend'}
test('shared debts follow the viewer, not the original writer type',()=>{
 assert.equal(owedToViewer(base,'me'),true);assert.equal(owedToViewer(base,'friend'),false)
 assert.equal(canSettleDebt(base,'me'),false);assert.equal(canSettleDebt(base,'friend'),true)
})
test('contacts use local direction and only their owner records repayments',()=>{
 const debt={...base,shadow_contact_id:'contact',type:'borrowed'}
 assert.equal(owedToViewer(debt,'me'),false);assert.equal(canSettleDebt(debt,'me'),true);assert.equal(canSettleDebt(debt,'other'),false)
})
test('totals use cents, remaining balances and only active debts',()=>{
 assert.deepEqual(debtTotals([{...base,amount:0.1},{...base,amount:0.2},{...base,amount:100,status:'SETTLED'},{...base,amount:500,creditor_profile_id:'friend',debtor_profile_id:'me'}],'me'),{lent:30,borrowed:50000})
 assert.equal(canSettleDebt({...base,amount:0,status:'SETTLED'},'friend'),false)
 assert.equal(canSettleDebt({...base,status:'PENDING_APPROVAL'},'friend'),false)
})
