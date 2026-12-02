import assert from 'node:assert/strict'
import { selectExposure } from '../../src/lib/dashboardExposure.ts'

const parties = [
  { id: 'both', receivable: 1200, payable: 900, net: 300 },
  { id: 'receive', receivable: 500, payable: 0, net: 500 },
  { id: 'pay', receivable: 0, payable: 1500, net: -1500 },
  { id: 'offset', receivable: 800, payable: 800, net: 0 },
]
assert.deepEqual(selectExposure(parties, 'receivable').map(p => [p.id, p.displayedBalance]), [['both',1200], ['offset',800], ['receive',500]])
assert.deepEqual(selectExposure(parties, 'payable').map(p => [p.id, p.displayedBalance]), [['pay',-1500], ['both',-900], ['offset',-800]])
assert.deepEqual(selectExposure(parties, 'all').map(p => [p.id, p.displayedBalance]), [['pay',-1500], ['receive',500], ['both',300], ['offset',0]])
assert.equal(parties[0].net, 300)
assert.deepEqual(selectExposure([], 'all'), [])
console.log('Exposure: directional gross balances, zero-net parties, ordering and empty state passed')
