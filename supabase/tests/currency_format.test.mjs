import assert from 'node:assert/strict'
import { formatINR } from '../../src/lib/formatCurrency.ts'

assert.equal(formatINR(-1234.5), '-₹1,234.50')
assert.equal(formatINR(1234.5), '₹1,234.50')
assert.equal(formatINR(-1234.5, 0), '-₹1,235')
console.log('PASS: INR currency formatting places a negative sign before the rupee symbol')
