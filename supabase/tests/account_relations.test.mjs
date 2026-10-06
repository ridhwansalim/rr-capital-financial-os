import assert from 'node:assert/strict'
import { sharedCreditAvailable, balanceAdjustmentTransaction } from '../../src/lib/accountRelations.ts'

assert.equal(sharedCreditAvailable(100000, [-12500, -27500, 9000]), 60000)
assert.equal(sharedCreditAvailable(50000, [1000, 4000]), 50000)
assert.equal(sharedCreditAvailable(10000, [-15000]), -5000)
assert.deepEqual(balanceAdjustmentTransaction(125.678), { amount: 125.68, fromAccount: false, toAccount: true })
assert.deepEqual(balanceAdjustmentTransaction(-50), { amount: 50, fromAccount: true, toAccount: false })
assert.equal(balanceAdjustmentTransaction(0), null)

console.log('Account relation tests passed.')
