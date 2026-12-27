import { stream } from '../engine.mjs'
import { examples } from '../examples.mjs'
// Rebuild the shipped numerical example from the pinned OpenFAST regression file.
// This decoder only accepts the specific uncompressed little-endian reference.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const data = readFileSync(process.argv[2])
assert.equal(
  createHash('sha256').update(data).digest('hex'),
  '47759818419c87536af2ec09905b0fd0ebe97530018268a5370e530e2da8ce89',
)
assert.equal(data.readInt16LE(), 3)
const m = data.readInt32LE(2),
  n = data.readInt32LE(6)
assert.deepEqual([m, n, data.readDoubleLE(10), data.readDoubleLE(18)], [41, 9601, 0, 0.00625])
const header = 30 + data.readInt32LE(26)
const labels = Array.from({ length: (m + 1) * 2 }, (_, i) =>
  data.toString('ascii', header + 10 * i, header + 10 * i + 10).trim(),
)
const channel = labels.indexOf('RootMyb1')
assert.equal(labels[m + 1 + channel], '(kN-m)')
const start = header + 20 * (m + 1)
assert.equal(start + n * m * 8, data.length)
const signal = Array.from({ length: 801 }, (_, i) =>
  Math.round(data.readDoubleLE(start + 8 * (12 * i * m + channel - 1))),
)
assert.deepEqual(signal, examples[0].profile.samples)
const rows = []
for (const stride of [1, 2, 3, 4, 6, 8, 12, 16, 24, 32]) {
  const x = Array.from({ length: 9600 / stride + 1 }, (_, i) =>
    Math.round(data.readDoubleLE(start + 8 * (stride * i * m + channel - 1))),
  )
  function total(v) {
    const c = stream(4)
    c.push(v)
    return BigInt(c.finish().score)
  }
  const score = total(x)
  const size = (x.length - 1) / 5
  const reset = Array.from({ length: 5 }, (_, i) =>
    total(x.slice(i * size, (i + 1) * size + 1)),
  ).reduce((a, b) => a + b)
  rows.push({
    stride,
    samples: x.length,
    score: String(score),
    reset: String(reset),
    resetChangePct: (100 * Number(reset - score)) / Number(score),
  })
}
console.log(JSON.stringify(rows, null, 2))
