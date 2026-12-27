const integer = (x, lo, hi) => Number.isSafeInteger(x) && x >= lo && x <= hi
const sample = (x) => integer(x, -1000000, 1000000)
export function validate(p) {
  if (
    !p ||
    Object.keys(p)
      .filter((k) => k !== 'boundaries')
      .sort()
      .join() !== 'blocks,exponent,max,min,samples'
  )
    throw Error('Expected samples, blocks, exponent, min and max')
  if (
    !Array.isArray(p.samples) ||
    !integer(p.samples.length, 2, 1025) ||
    !Array.from(p.samples).every(sample)
  )
    throw Error('Use 2–1025 integer samples between -1000000 and 1000000')
  if (!integer(p.exponent, 1, 10) || !integer(p.blocks, 1, 10))
    throw Error('Use 1–10 files and an integer exponent from 1 to 10')
  if (
    !integer(p.min, 1, 1024) ||
    !integer(p.max, p.min, 1024) ||
    p.min * p.blocks > p.samples.length - 1 ||
    p.max * p.blocks < p.samples.length - 1
  )
    throw Error('Infeasible length bounds in intervals')
  if (Object.hasOwn(p, 'boundaries')) {
    if (!Array.isArray(p.boundaries) || p.boundaries.length !== p.blocks - 1)
      throw Error('Provide exactly one interior boundary between each pair of files')
    let i = 0
    for (const j of [...p.boundaries, p.samples.length - 1]) {
      if (!integer(j, i + p.min, i + p.max)) throw Error('Boundary outside the length constraints')
      i = j
    }
  }
}

// Each entry stores the power of its incoming residual edge. Score includes
// those edges as half cycles, so reading a prefix never flushes the counter.
function counter(exponent, record) {
  const stack = []
  let score = 0n,
    direction = 0
  const power = (x) => BigInt(Math.abs(x)) ** BigInt(exponent)
  function add(x, index) {
    let last = stack.at(-1)
    if (!last) {
      stack.push({ x, index, edge: 0n })
      return
    }
    const trend = Math.sign(x - last.x)
    if (!trend) return
    // Extending a monotone run preserves every earlier closure because the
    // newer range that triggered each closure can only become larger.
    if (direction === trend) {
      score -= stack.pop().edge
      last = stack.at(-1)
    }
    direction = trend
    const c = { x, index, edge: power(x - last.x) }
    score += c.edge
    stack.push(c)
    while (stack.length >= 3) {
      const a = stack.at(-3),
        b = stack.at(-2)
      if (b.edge > c.edge) break
      if (stack.length === 3) {
        record?.(a.index, b.index, 1)
        stack.shift()
        b.edge = 0n // now a permanent half cycle, no change in score
        break
      }
      const d = stack.at(-4)
      record?.(a.index, b.index, 2)
      const joined = power(c.x - d.x)
      // Replace DA, AB, BC by DC plus two units of AB.
      score += joined + b.edge - a.edge - c.edge
      c.edge = joined
      stack.splice(-3, 2)
    }
  }
  function residue(emit) {
    for (let i = 1; i < stack.length; i++) emit(stack[i - 1].index, stack[i].index, 1)
  }
  return {
    add,
    residue,
    get score() {
      return score
    },
    get depth() {
      return stack.length
    },
  }
}

// Push disjoint batches in chronological order. The stack persists across calls.
export function stream(exponent, emit) {
  if (!integer(exponent, 1, 10) || (emit !== undefined && typeof emit !== 'function'))
    throw Error('Invalid stream parameters')
  const state = counter(exponent, emit)
  let index = 0,
    closed = false,
    busy = false
  function snapshot() {
    return { count: index, score: String(state.score), depth: state.depth }
  }
  return {
    push(chunk) {
      if (busy) throw Error('Counter busy')
      if (closed) throw Error('Already finished')
      if (!Array.isArray(chunk) && !(ArrayBuffer.isView(chunk) && Number.isInteger(chunk.length)))
        throw Error('Expected a numeric batch')
      busy = true
      try {
        // Use a snapshot so an event callback cannot mutate unprocessed input.
        const batch = Array.from(chunk)
        for (const x of batch) if (!sample(x)) throw Error('Invalid sample')
        try {
          for (const x of batch) state.add(x, index++)
          return snapshot()
        } catch (error) {
          closed = true
          throw error
        }
      } finally {
        busy = false
      }
    },
    finish() {
      if (busy) throw Error('Counter busy')
      if (closed) throw Error('Already finished')
      closed = true
      if (emit) state.residue(emit)
      return snapshot()
    },
  }
}
function replay(p, cuts, ties = null) {
  const cycles = []
  let score = 0n
  const record = (i, j, units) => cycles.push({ i, j, units })
  for (let b = 1; b < cuts.length; b++) {
    const s = counter(p.exponent, record)
    for (let i = cuts[b - 1]; i <= cuts[b]; i++) s.add(p.samples[i], i)
    score += s.score
    s.residue(record)
  }
  let proof = 0n
  for (const { i, j, units } of cycles)
    proof += BigInt(units) * BigInt(Math.abs(p.samples[i] - p.samples[j])) ** BigInt(p.exponent)
  if (proof !== score) throw Error('Cycle attribution failed')
  return { cuts, score: String(score), cycles, ties }
}
// A path has one edge per file. Memoise a row of exact costs only if the
// starting cut is reached. One incremental scan produces all ends of that row.
function partitions(p) {
  const { blocks, min, max, samples, exponent } = p,
    n = samples.length - 1
  const rows = []
  function costs(i) {
    if (!rows[i]) {
      const r = (rows[i] = [])
      const s = counter(exponent)
      for (let j = i; j <= Math.min(n, i + max); j++) {
        s.add(samples[j], j)
        if (j - i >= min) r[j - i - min] = s.score
      }
    }
    return rows[i]
  }
  const start = { value: 0n, ties: 1n, prev: null, end: 0 }
  let layer = new Map([[0, { count: 1n, lo: start, hi: start }]])
  function extend(old, prev, edge, end, low) {
    const value = prev.value + edge
    if (!old || (low ? value < old.value : value > old.value))
      return { value, ties: prev.ties, prev, end }
    if (value === old.value) old.ties += prev.ties
    return old
  }
  for (let b = 1; b <= blocks; b++) {
    const next = new Map(),
      left = blocks - b
    for (const [i, cell] of layer) {
      const r = costs(i)
      const first = Math.max(i + min, n - left * max),
        last = Math.min(i + max, n - left * min)
      for (let j = first; j <= last; j++) {
        const edge = r[j - i - min]
        if (!next.has(j)) next.set(j, { count: 0n })
        const to = next.get(j)
        to.count += cell.count
        to.lo = extend(to.lo, cell.lo, edge, j, true)
        to.hi = extend(to.hi, cell.hi, edge, j, false)
      }
    }
    layer = next
  }
  function plan(best) {
    const cuts = []
    for (let t = best; t; t = t.prev) cuts.push(t.end)
    const out = replay(p, cuts.reverse(), String(best.ties))
    if (out.score !== String(best.value)) throw Error('Cut replay failed')
    return out
  }
  const { lo, hi, count } = layer.get(n)
  return { minimum: plan(lo), maximum: plan(hi), partitions: String(count) }
}

export function analyze(profile) {
  validate(profile)
  const p = structuredClone(profile)
  const n = p.samples.length - 1
  const cuts = Array.from({ length: p.blocks + 1 }, (_, i) => Math.floor((i * n) / p.blocks))
  const report = {
    profile: p,
    continuous: replay(p, [0, n]),
    even: replay(p, cuts),
    ...partitions(p),
  }
  if (p.boundaries) {
    const chosen = (report.specified = replay(p, [0, ...p.boundaries, n]))
    if (
      BigInt(chosen.score) < BigInt(report.minimum.score) ||
      BigInt(chosen.score) > BigInt(report.maximum.score)
    )
      throw Error('Specified layout outside bounds')
  }
  return report
}
