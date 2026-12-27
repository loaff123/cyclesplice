import { auditFiles } from './files.mjs'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { analyze } from './engine.mjs'
import { examples } from './examples.mjs'
function read(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}
try {
  const args = process.argv.slice(2)
  if (!args.length) {
    const report = analyze(examples[0].profile)
    console.log(examples[0].noteEn)
    console.log(report.partitions + ' possible file layouts')
    for (const k of ['continuous', 'even', 'minimum', 'maximum']) {
      const r = report[k]
      const percent = (100 * Number(r.score)) / Number(report.continuous.score)
      console.log(k + ' | ' + r.score + ' | ' + percent.toFixed(3) + '% | cuts ' + r.cuts.join(','))
    }
  } else if (args[0] === '--files' && args.length >= 3) {
    console.log(JSON.stringify(await auditFiles(Number(args[1]), args.slice(2)), null, 2))
  } else if (args[0] === '--json' && args.length <= 2) {
    console.log(JSON.stringify(analyze(args[1] ? read(args[1]) : examples[0].profile)))
  } else if (args[0] === '--verify' && args.length === 2) {
    const r = read(args[1])
    if (!isDeepStrictEqual(analyze(r.profile), r)) throw Error('Report differs from replay')
    console.log('Verified all scores, cycles and partitions.')
  } else
    throw Error(
      'Usage: node cli.mjs [--json [profile.json] | --verify report.json | --files exponent file1 ...]',
    )
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
