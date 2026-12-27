// Independent offline reference. This module imports production code only when
// its test entry point runs. All endpoints are zero-based and inclusive.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

function reversals(x, lo, hi) {
  const indices = [lo]
  for (let i = lo + 1; i <= hi; i++) {
    if (x[i] !== x[i - 1]) indices.push(i)
  }
  return indices.filter(
    (i, k, a) => k === 0 || k === a.length - 1 || (x[a[k - 1]] - x[i]) * (x[a[k + 1]] - x[i]) > 0,
  )
}

// Scan backwards across the *entire* remaining sequence for a four-point
// enclosure A B C D. If BC is at most both AB and CD, record one BC loop
// and remove B,C. The surviving slopes form the half-cycle residue.
// Equal spans can choose different sample indices from a forward detector.
// Compare the joint histogram of range and twice the mean, in half units.
export function eliminate(x, lo = 0, hi = x.length - 1) {
  const a = reversals(x, lo, hi)
  const cycles = []
  const span = (k) => Math.abs(x[a[k + 1]] - x[a[k]])
  for (;;) {
    let k = a.length - 3
    while (k > 0 && (span(k) > span(k - 1) || span(k) > span(k + 1))) k--
    if (k <= 0) break
    cycles.push({ i: a[k], j: a[k + 1], units: 2 })
    a.splice(k, 2)
  }
  for (let k = 1; k < a.length; k++) cycles.push({ i: a[k - 1], j: a[k], units: 1 })
  return cycles
}

function histogram(x, cycles) {
  const result = new Map()
  for (const { i, j, units } of cycles) {
    const bin = [Math.abs(x[i] - x[j]), x[i] + x[j]].join(',')
    result.set(bin, (result.get(bin) ?? 0) + units)
  }
  return result
}

function weight({ samples: x, exponent }, cycles) {
  return cycles.reduce(
    (s, { i, j, units }) => s + BigInt(units) * BigInt(Math.abs(x[j] - x[i])) ** BigInt(exponent),
    0n,
  )
}

function files({ samples }, cuts) {
  return cuts.slice(1).flatMap((hi, b) => eliminate(samples, cuts[b], hi))
}

// Generate all subsets of cut positions with the requested cardinality.
// Only at a complete partition are length constraints and scores checked.
// No cost cache, incremental prefix updates or dynamic programming.
export function brute(profile) {
  const { samples, min, max, blocks } = profile
  const last = samples.length - 1
  const cuts = [0]
  let low,
    high,
    lowTies = 0n,
    highTies = 0n,
    count = 0n
  function visit() {
    if (cuts.length < blocks) {
      for (let i = cuts.at(-1) + 1; i < last; i++) {
        cuts.push(i)
        visit()
        cuts.pop()
      }
      return
    }
    const path = [...cuts, last]
    for (let k = 1; k < path.length; k++) {
      const size = path[k] - path[k - 1]
      if (size < min || size > max) return
    }
    count++
    const v = weight(profile, files(profile, path))
    if (low === undefined || v < low) {
      low = v
      lowTies = 0n
    }
    if (high === undefined || v > high) {
      high = v
      highTies = 0n
    }
    if (v === low) lowTies++
    if (v === high) highTies++
  }
  visit()
  assert(count > 0n)
  return { low, high, lowTies, highTies, count }
}

function verifyLedger(profile, { cuts, score, cycles }, type) {
  const { samples: x, blocks, min, max } = profile
  const last = x.length - 1
  assert.equal(cuts[0], 0)
  assert.equal(cuts.at(-1), last)
  assert.equal(cuts.length, type === 'continuous' ? 2 : blocks + 1)
  let consumed = 0
  for (let k = 1; k < cuts.length; k++) {
    const a = cuts[k - 1],
      b = cuts[k]
    assert(Number.isInteger(b) && b > a)
    if (type !== 'continuous') assert(b - a >= min && b - a <= max)
    if (type === 'even') assert(Math.abs(b - a - last / blocks) < 1)

    const local = cycles.filter(({ i, j }) => a <= i && j <= b)
    consumed += local.length
    const turns = reversals(x, a, b)
    const incidence = new Map(
      turns.map((i, idx) => [i, Number(idx > 0) + Number(idx < turns.length - 1)]),
    )
    for (const { i, j, units } of local) {
      assert(i < j && x[i] !== x[j] && (units === 1 || units === 2), 'invalid loop')
      for (const m of [i, j]) {
        assert(incidence.has(m), 'cycle endpoint must be a reversal')
        incidence.set(m, incidence.get(m) - units)
      }
    }
    assert(
      [...incidence.values()].every((n) => n === 0),
      'endpoint imbalance',
    )
    assert.deepEqual(histogram(x, local), histogram(x, eliminate(x, a, b)), 'histogram mismatch')
  }
  assert.equal(consumed, cycles.length, 'cross-file or unassigned cycle')
  assert.equal(score, String(weight(profile, cycles)), 'score mismatch')
  if (profile.exponent === 1) {
    const totalVariation = x.slice(1).reduce((s, v, i) => s + Math.abs(v - x[i]), 0)
    assert.equal(score, String(totalVariation))
  }
}

// Count weak compositions after subtracting the mandatory file length.
// Inclusion-exclusion removes choices violating one or more upper limits.
function partitionCount({ samples, blocks, min, max }) {
  function choose(n, k) {
    if (n < k) return 0n
    let v = 1n
    for (let i = 1; i <= k; i++) v = (v * BigInt(n + 1 - i)) / BigInt(i)
    return v
  }
  const free = samples.length - 1 - blocks * min
  let total = 0n
  for (let j = 0; j <= blocks; j++) {
    const remaining = free - j * (max - min + 1)
    const term = choose(blocks, j) * choose(remaining + blocks - 1, blocks - 1)
    total += j % 2 ? -term : term
  }
  return total
}

export function verifyWitnesses(profile, report) {
  assert.deepEqual(report.profile, profile)
  for (const type of ['continuous', 'even', 'minimum', 'maximum']) {
    verifyLedger(profile, report[type], type)
  }
  assert.equal(report.partitions, String(partitionCount(profile)), 'feasible count')
  assert(BigInt(report.minimum.score) <= BigInt(report.even.score))
  assert(BigInt(report.maximum.score) >= BigInt(report.even.score))
}

export function verify(profile, report, ref = brute(profile)) {
  verifyWitnesses(profile, report)
  assert.equal(report.partitions, String(ref.count), 'feasible count')
  assert.equal(report.minimum.score, String(ref.low), 'minimum')
  assert.equal(report.maximum.score, String(ref.high), 'maximum')
  assert.equal(report.minimum.ties, String(ref.lowTies), 'minimum ties')
  assert.equal(report.maximum.ties, String(ref.highTies), 'maximum ties')
}

const reference = [-2, 1, -3, 5, -1, 3, -4, 4, -2]
export function anchors() {
  assert.deepEqual(
    histogram(reference, eliminate(reference)),
    new Map([
      ['3,-1', 1],
      ['4,-2', 1],
      ['8,2', 1],
      ['4,2', 2],
      ['9,1', 1],
      ['8,0', 1],
      ['6,2', 1],
    ]),
  )
  assert.deepEqual(eliminate([1, 1, 1]), [])
  assert.deepEqual(eliminate([2, 2, 4, 4, 3, 3]), [
    { i: 0, j: 2, units: 1 },
    { i: 2, j: 4, units: 1 },
  ])
  assert.deepEqual(brute({ samples: [0, 2, 4, 0], exponent: 2, blocks: 2, min: 1, max: 2 }), {
    low: 24n,
    high: 32n,
    lowTies: 1n,
    highTies: 1n,
    count: 2n,
  })
}

async function run() {
  anchors()
  const { analyze } = await import('../engine.mjs')
  const seed = 403053
  let state = seed
  const random = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((n * state) / 4294967296)
  }
  const stats = {
    seed,
    ternary: 0,
    random: 0,
    anchors: 0,
    searches: 0,
    feasible: 0,
    nontrivial: 0,
    exponentOne: 0,
    tied: 0,
    negativeControls: 0,
  }
  function check(profile, kind) {
    try {
      const ref = brute(profile)
      const report = analyze(structuredClone(profile))
      verify(profile, report, ref)
      stats[kind]++
      stats.searches++
      stats.feasible += Number(ref.count)
      if (ref.low < ref.high) stats.nontrivial++
      if (profile.exponent === 1) stats.exponentOne++
      if (ref.lowTies > 1n || ref.highTies > 1n) stats.tied++
    } catch (error) {
      throw new Error('Failing profile ' + JSON.stringify(profile), { cause: error })
    }
  }
  // Every string over three levels up to seven samples including flat traces.
  for (let n = 2; n <= 7; n++) {
    for (let code = 0; code < 3 ** n; code++) {
      const samples = Array.from({ length: n }, (_, k) => (Math.floor(code / 3 ** k) % 3) - 1)
      const blocks = Math.min(n - 1, 2 + (code % 3))
      check({ samples, exponent: 1 + (code % 10), blocks, min: 1, max: n - 1 }, 'ternary')
    }
  }
  for (let r = 0; r < 500; r++) {
    const end = 5 + random(10)
    const blocks = 1 + random(Math.min(6, end))
    const min = 1 + random(Math.floor(end / blocks))
    const max = end - random(end - Math.ceil(end / blocks) + 1)
    const samples = Array.from({ length: end + 1 }, () =>
      r % 2 ? random(2000001) - 1000000 : random(9) - 4,
    )
    check({ samples, blocks, min, max, exponent: 1 + (r % 10) }, 'random')
  }
  const example = { samples: reference, blocks: 3, min: 1, max: 5, exponent: 4 }
  check(example, 'anchors')
  check({ ...example, samples: [-1000000, 1000000, -1000000, 1000000], exponent: 10 }, 'anchors')
  const pristine = analyze(example)
  for (const [alter, reason] of [
    [
      (r) => {
        r.minimum.score = '0'
      },
      /score mismatch/,
    ],
    [
      (r) => {
        r.minimum.ties = '0'
      },
      /minimum ties/,
    ],
    [
      (r) => {
        r.continuous.cycles[0].units = 0
      },
      /invalid loop/,
    ],
    [
      (r) => {
        r.partitions = '0'
      },
      /feasible count/,
    ],
  ]) {
    const damaged = structuredClone(pristine)
    alter(damaged)
    assert.throws(() => verify(example, damaged), reason)
    stats.negativeControls++
  }
  // Replacing nested cycles with all adjacent edges preserves every endpoint
  // incidence and the entire first-power score. Only the histogram exposes it.
  const nested = { samples: [0, 2, 1, 3], exponent: 1, blocks: 1, min: 1, max: 3 }
  const impostor = structuredClone(analyze(nested))
  impostor.continuous.cycles = [0, 1, 2].map((i) => ({ i, j: i + 1, units: 1 }))
  assert.equal(String(weight(nested, impostor.continuous.cycles)), impostor.continuous.score)
  assert.throws(() => verify(nested, impostor), /histogram mismatch/)
  stats.negativeControls++

  // Every split of a flat trace ties. Choose 9 of 255 interior boundaries,
  // well outside reliable floating-point integer counting.
  const flat = { samples: Array(257).fill(3), exponent: 10, blocks: 10, min: 1, max: 256 }
  let count = 1n
  for (let t = 1n; t <= 9n; t++) count = (count * (256n - t)) / t
  assert(count > BigInt(Number.MAX_SAFE_INTEGER))
  verify(flat, analyze(flat), { low: 0n, high: 0n, count, lowTies: count, highTies: count })
  stats.flatPartitions = String(count)

  // The long public case is too large for brute force. Recount its complete
  // record and each claimed split independently, and count feasible plans.
  const { examples } = await import('../examples.mjs')
  stats.examples = examples.map(({ en, profile }) => {
    const r = analyze(structuredClone(profile))
    const exhaustive = profile.samples.length <= 21 && profile.blocks <= 5
    if (exhaustive) verify(profile, r)
    else verifyWitnesses(profile, r)
    return { en, exhaustive, continuous: r.continuous.score, partitions: r.partitions }
  })
  assert(stats.nontrivial > 250)
  console.log(JSON.stringify(stats, null, 2))
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await run()
