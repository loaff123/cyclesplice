import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { stream, analyze } from '../engine.mjs'
import { auditFiles } from '../files.mjs'
import { eliminate } from './oracle.mjs'
import { examples } from '../examples.mjs'

const base = process.argv[2],
  seed = 890376
let state = seed
const rand = (n) =>
  Math.floor(((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296) * n)
function slow(a, m) {
  return String(
    eliminate(a).reduce(
      (sum, c) => sum + BigInt(c.units) * BigInt(Math.abs(a[c.i] - a[c.j])) ** BigInt(m),
      0n,
    ),
  )
}
let cases = 0,
  prefixes = 0
for (let r = 0; r < 650; r++) {
  const n = 2 + rand(63),
    x = Array.from({ length: n }, () => rand(r % 2 ? 7 : 1400) - 3)
  const m = 1 + (r % 10),
    events = []
  const c = stream(m, (i, j, units) => events.push({ i, j, units }))
  for (let i = 0; i < n; ) {
    const batch = x.slice(i, i + 1 + rand(8))
    i += batch.length
    const out = c.push(batch)
    assert.equal(out.score, slow(x.slice(0, i), m))
    prefixes++
  }
  const final = c.finish()
  const p = analyze({ samples: x, exponent: m, min: n - 1, max: n - 1, blocks: 1 })
  assert.equal(final.score, p.continuous.score)
  assert.deepEqual(events, p.continuous.cycles)
  assert.throws(() => c.push([]))
  assert.throws(() => c.finish())
  cases++
}
const blade = examples[0].profile
for (const entry of examples) {
  const r = analyze(entry.profile)
  for (const plan of [r.minimum, r.maximum, r.even]) {
    const p = analyze({ ...entry.profile, boundaries: plan.cuts.slice(1, -1) })
    assert.deepEqual(p.specified, { ...plan, ties: null })
  }
}
for (const width of [1, 2, 11, 32, 47, 160, 801]) {
  const c = stream(4)
  for (let i = 0; i < 801; i += width) c.push(new Int32Array(blade.samples.slice(i, i + width)))
  assert.equal(c.finish().score, '27130725101221513')
}
const invalid = [
  ...[
    undefined,
    null,
    '',
    [],
    [1, 2, 3, 4],
    [160, 320, 480, 799],
    [160, 320, 480.5, 640],
    [160, 320, 320, 640],
    [160, 320, 640, 480],
  ].map((boundaries) => ({ ...blade, boundaries })),
  null,
  {},
  [],
  { ...blade, units: 'x' },
  ...[
    ['blocks', 0],
    ['blocks', 1.5],
    ['blocks', 11],
    ['min', 0],
    ['min', 241],
    ['min', 161],
    ['max', 159],
    ['max', 1025],
    ['exponent', 11],
    ['exponent', 0],
    ['exponent', '2'],
    ['samples', []],
    ['samples', Array(1026).fill(0)],
    ...[undefined, null, '0', -1000001, 1000001, NaN, Infinity, 0.25].map((v) => [
      'samples',
      [...blade.samples, v],
    ]),
  ].map(([k, v]) => ({ ...blade, [k]: v })),
]
for (const p of invalid) assert.throws(() => analyze(p))
const atomic = stream(2)
atomic.push([0])
assert.throws(() => atomic.push([30, NaN]))
assert.equal(atomic.push([1]).score, '1')
const badCallback = stream(2, () => {
  throw Error('failed callback')
})
assert.throws(() => badCallback.push([0, 3, 1, 4]), /failed callback/)
assert.throws(() => badCallback.finish())
assert.throws(() => badCallback.push([2]))
const mutable = [0, 3, 1, 4, 5]
const safe = stream(2, () => {
  mutable[4] = 400
  assert.throws(() => safe.finish())
  assert.throws(() => safe.push([0]))
})
safe.push(mutable)
assert.equal(safe.finish().score, '33')
const flat = analyze({ samples: [0, 1, 1, 0, 0], blocks: 2, min: 2, max: 2, exponent: 4 })
assert.equal(flat.continuous.score, flat.even.score)
assert.notDeepEqual(flat.continuous.cycles, flat.even.cycles)
const paths = [0, 1, 2].map((i) => base + '/file' + i)
for (let i = 0; i < 60; i++) {
  const x = paths.map((file, k) => {
    const a = Array.from({ length: 1 + rand(32) }, () => rand(30) - 15)
    writeFileSync(file, a.join(k ? '\n' : '\r\n') + (k ? '' : '\r\n'))
    return a
  })
  const m = 1 + (i % 10)
  const r = await auditFiles(m, paths)
  assert.equal(r.continuous, slow(x.flat(), m))
  assert.equal(r.isolated, String(x.reduce((s, a) => s + BigInt(slow(a, m)), 0n)))
  assert.equal(
    r.shared,
    String(x.reduce((s, a, j) => s + BigInt(slow(j ? [x[j - 1].at(-1), ...a] : a, m)), 0n)),
  )
  if (m === 1) {
    assert.equal(r.shared, r.continuous)
    assert.equal(BigInt(r.shared) - BigInt(r.isolated), BigInt(r.seamVariation))
  }
}
const bad = ['', ' ', '1\n\n2', 'NaN', '3.2', '1,2', '-1000001', '1\n-', '2\n3ms', '0x10']
for (const text of bad) {
  writeFileSync(paths[0], text)
  await assert.rejects(auditFiles(4, paths))
}
const ramp = Array.from({ length: 30000 }, (_, i) => i - 15000)
writeFileSync(paths[0], ramp.join('\r\n'))
assert.equal((await auditFiles(10, [paths[0]])).continuous, String(29999n ** 10n))
console.log(
  JSON.stringify(
    {
      seed,
      cases,
      prefixes,
      bladeBatchSizes: 7,
      invalidProfiles: invalid.length,
      fileSets: 60,
      invalidFiles: bad.length,
      crlfRows: ramp.length,
    },
    null,
    2,
  ),
)
