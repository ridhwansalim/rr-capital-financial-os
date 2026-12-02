import test from 'node:test'
import assert from 'node:assert/strict'
import { vaultFinancialPosition } from '../../src/lib/vaultAccounting.ts'

const position = (mode, balance, excluded = true) => ({balance_mode:mode,current_balance:balance,exclude_from_liquidity:excluded})

test('vault savings are separate assets and do not reduce bank cash', () => {
  const result = vaultFinancialPosition([position('separate',250)],1000)
  assert.equal(result.separateAssets,250)
  assert.equal(result.spendableBalance,1000)
  assert.equal(result.reservedBalance,250)
})

test('separate opening savings are assets even without a bank account', () => {
  const result = vaultFinancialPosition([position('separate',300)],0)
  assert.equal(result.separateAssets,300)
  assert.equal(result.spendableBalance,0)
  assert.equal(result.reservedBalance,300)
  assert.equal(result.earmarkShortfall,0)
})

test('separate contributions and withdrawals conserve net assets', () => {
  for (const [bank,vault] of [[1000,300],[900,400],[1050,250]]) {
    const result = vaultFinancialPosition([position('separate',vault)],bank)
    assert.equal(bank+result.separateAssets,1300)
    assert.equal(result.spendableBalance,bank)
  }
})

test('unreserved separate savings count toward spendable cash once', () => {
  const result = vaultFinancialPosition([position('separate',300,false),position('separate',200,false)],1000)
  assert.equal(result.spendableBalance,1500)
  assert.equal(result.separateAssets,500)
  assert.equal(result.reservedBalance,0)
})

test('vaults can exceed bank balances without an account earmark deficit', () => {
  const result = vaultFinancialPosition([position('separate',1500),position('separate',200,false)],1000)
  assert.equal(result.earmarkShortfall,0)
  assert.equal(result.spendableBalance,1200)
  assert.equal(result.reservedBalance,1500)
})

test('the client treats a missing internal mode as separate savings', () => {
  const result = vaultFinancialPosition([position(undefined,200)],1000)
  assert.equal(result.separateAssets,200)
  assert.equal(result.spendableBalance,1000)
})
