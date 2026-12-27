// Each file holds new samples only. Preserve the seam for the shared-endpoint
// comparison by prepending the preceding file's last sample to the next file.
import { createReadStream } from 'node:fs'
import { stream } from './engine.mjs'

async function* batches(path) {
  let rest = '',
    row = 0,
    chunk = []
  function add(line) {
    row++
    if (!/^-?(0|[1-9][0-9]{0,6})$/.test(line) || Math.abs(Number(line)) > 1e6)
      throw Error('Invalid integer at row ' + row)
    chunk.push(Number(line))
  }
  for await (const data of createReadStream(path, { encoding: 'utf8' })) {
    const rows = (rest + data).split('\n')
    rest = rows.pop()
    if (rest.length > 9) throw Error('Sample too long at row ' + (row + rows.length + 1))
    for (const line of rows) {
      add(line.replace(/\r$/, ''))
      if (chunk.length === 4096) {
        yield chunk
        chunk = []
      }
    }
  }
  if (rest) add(rest)
  if (!row) throw Error('Empty file')
  if (chunk.length) yield chunk
}

export async function auditFiles(exponent, paths) {
  const one = stream(exponent),
    files = []
  let last,
    isolated = 0n,
    shared = 0n,
    seamVariation = 0n
  if (!paths.length) throw Error('Provide at least one file')
  for (const path of paths) {
    const fresh = stream(exponent),
      overlap = stream(exponent)
    let first = true
    if (last !== undefined) overlap.push([last])
    try {
      for await (const chunk of batches(path)) {
        if (first && last !== undefined) seamVariation += BigInt(Math.abs(chunk[0] - last))
        one.push(chunk)
        fresh.push(chunk)
        overlap.push(chunk)
        first = false
        last = chunk.at(-1)
      }
    } catch (e) {
      throw Error('File ' + (files.length + 1) + ': ' + (e.code ?? e.message))
    }
    const a = fresh.finish(),
      b = overlap.finish()
    files.push({ samples: a.count, isolated: a.score, shared: b.score })
    isolated += BigInt(a.score)
    shared += BigInt(b.score)
  }
  const { count, score } = one.finish()
  return {
    exponent,
    samples: count,
    continuous: score,
    isolated: String(isolated),
    shared: String(shared),
    seamVariation: String(seamVariation),
    files,
  }
}
