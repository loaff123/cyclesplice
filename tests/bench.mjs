import { cpus, platform, arch } from 'node:os'
import assert from 'node:assert/strict'
import { examples } from '../examples.mjs'
import { analyze, stream } from '../engine.mjs'
import { verify, brute, verifyWitnesses } from './oracle.mjs'
import { suffix } from './suffix.mjs'
const rows = []
function time(label, f, runs = 1) {
  let value,
    total = 0,
    max = 0
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    value = f()
    const ms = performance.now() - start
    total += ms
    max = Math.max(max, ms)
  }
  rows.push({ label, runs, meanMs: +(total / runs).toFixed(4), maxMs: +max.toFixed(4) })
  assert(max < 10000)
  return value
}
const blade = examples[0].profile
const r = time('blade incremental DP', () => analyze(blade), 3)
verify(
  blade,
  r,
  time('blade offline suffix', () => suffix(blade), 3),
)
for (const n of [4, 21]) {
  const p = {
    ...blade,
    samples: blade.samples.slice(0, n),
    min: 1,
    max: n - 1,
    blocks: n === 4 ? 2 : 5,
  }
  const runs = n === 4 ? 800 : 3
  const ref = time(n + ' samples brute', () => brute(p), runs)
  verify(
    p,
    time(n + ' samples incremental DP', () => analyze(p), runs),
    ref,
  )
}
const seed = 713383
let s = seed
function fill(n) {
  return Array.from({ length: n }, () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return Math.floor((s / 4294967296) * 2000001) - 1000000
  })
}
const stress = { samples: fill(1025), exponent: 10, blocks: 8, min: 1, max: 1024 }
const large = time('1025 samples unrestricted', () => analyze(stress))
verifyWitnesses(stress, large)
function million(batch) {
  const c = stream(10)
  const data = fill(batch)
  let left = 1000000,
    depth = 0
  while (left > 0) {
    const row = c.push(data.slice(0, Math.min(left, batch)))
    depth = Math.max(depth, row.depth)
    left -= batch
  }
  const out = c.finish()
  assert.equal(out.count, 1000000)
  return { ...out, depthAtBatchEnds: depth }
}
const streamed = time('million samples repeating 4096', () => million(4096))
// Worst-case decreasing spans keep every reversal in memory.
const descending = time('100000 shrinking ranges', () => {
  const c = stream(4)
  c.push(Array.from({ length: 100000 }, (_, i) => (i % 2 ? 100000 - Math.floor(i / 2) : i / 2)))
  return c.finish()
})
assert.equal(descending.depth, 100000)
const peakKiB = process.resourceUsage().maxRSS
assert(peakKiB < 512 * 1024)
console.log(
  JSON.stringify(
    {
      node: process.version,
      cpu: cpus()[0].model,
      platform: platform(),
      arch: arch(),
      peakKiB,
      seed,
      rows,
      streamed,
      descending,
      stressPartitions: large.partitions,
    },
    null,
    2,
  ),
)
