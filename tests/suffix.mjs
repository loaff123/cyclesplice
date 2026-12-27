// Independent default-case solver. Work backwards and try every possible
// first file, memoising only suffix optima. Recount each edge offline.
import { eliminate } from './oracle.mjs'
export function suffix({ samples: x, min, max, blocks, exponent }) {
  const memo = Array.from({ length: blocks + 1 }, () => new Map())
  const end = x.length - 1
  const empty = { low: 0n, high: 0n, lowTies: 1n, highTies: 1n, count: 1n }
  function best(i, k) {
    if (!k) return empty
    if (memo[k].has(i)) return memo[k].get(i)
    let low,
      high,
      lowTies = 0n,
      highTies = 0n,
      count = 0n
    for (let length = max; length >= min; length--) {
      const j = i + length
      if (end - j < min * (k - 1) || end - j > max * (k - 1)) continue
      let w = 0n
      for (const c of eliminate(x, i, j)) {
        w += BigInt(c.units) * BigInt(Math.abs(x[c.i] - x[c.j])) ** BigInt(exponent)
      }
      const child = best(j, k - 1)
      count += child.count
      const a = w + child.low,
        b = w + child.high
      if (low === undefined || a < low) {
        low = a
        lowTies = 0n
      }
      if (high === undefined || b > high) {
        high = b
        highTies = 0n
      }
      if (a === low) lowTies += child.lowTies
      if (b === high) highTies += child.highTies
    }
    const result = { low, high, lowTies, highTies, count }
    memo[k].set(i, result)
    return result
  }
  return best(0, blocks)
}
