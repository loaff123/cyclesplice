import { createServer } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { examples } from '../examples.mjs'
const path = process.env.CAPTURE
mkdirSync(path, { recursive: true })
const root = process.env.STATIC_ROOT
const types = { html: 'text/html', css: 'text/css', mjs: 'text/javascript' }
const files = ['index.html', 'app.mjs', 'style.css', 'engine.mjs', 'examples.mjs']
const server = createServer((req, res) => {
  const name = req.url === '/cyclesplice/' ? 'index.html' : req.url.slice('/cyclesplice/'.length)
  if (!req.url.startsWith('/cyclesplice/') || !files.includes(name)) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-type': types[name.split('.').at(-1)] + '; charset=utf-8' })
  res.end(readFileSync(root + '/' + name))
})
if (!process.argv[2]) await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = process.argv[2] ?? 'http://127.0.0.1:' + server.address().port + '/cyclesplice/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
})
console.log('Chromium', browser.version(), url)
try {
  for (const width of [1280, 390, 320]) {
    const mobile = width < 500
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      hasTouch: mobile,
      isMobile: mobile,
    })
    page.setDefaultTimeout(6000)
    const errors = [],
      seen = new Set()
    page.on('requestfailed', (r) => errors.push(r.url()))
    page.on('response', (r) => {
      if (r.status() >= 400 || !r.url().startsWith(url)) errors.push(r.url())
      seen.add(r.url().slice(url.length) || 'index.html')
    })
    page.on('console', (m) => {
      if (['error', 'warning'].includes(m.type())) errors.push(m.text())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    const el = (s) => page.locator(s)
    const txt = (s) => el(s).innerText()
    const hit = (s) => (mobile ? el(s).tap() : el(s).click())
    const snap = async (name) => {
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'overflow ' + width + ' ' + name,
      )
      await page.screenshot({ path: path + '/' + width + '-' + name + '.png', fullPage: true })
    }
    const axe = async () => {
      const violations = await page.evaluate(async () =>
        (await window.axe.run()).violations.map((v) => [
          v.id,
          v.impact,
          v.nodes.map((n) => n.target),
        ]),
      )
      if (violations.length) console.log(width, JSON.stringify(violations))
      assert.deepEqual(
        violations.filter((v) => ['serious', 'critical'].includes(v[1])),
        [],
      )
    }
    const save = async (name) => {
      const [d] = await Promise.all([page.waitForEvent('download'), hit('#download')])
      const f = path + '/' + width + '-' + name + '.json'
      await d.saveAs(f)
      return JSON.parse(readFileSync(f))
    }
    await page.goto(url)
    await el('#files button').first().waitFor()
    assert.deepEqual([...seen].sort(), [...files].sort())
    await page.reload()
    await el('#files button').first().waitFor()
    assert.match(await txt('#even'), /7.69%/)
    assert.equal(await el('html').getAttribute('lang'), 'en')
    await snap('demo')
    await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') })
    await axe()
    await page.keyboard.press('Tab')
    assert(await el('#guide').evaluate((e) => e === document.activeElement))
    await page.keyboard.press('Enter')
    await el('#method').waitFor()
    await page.keyboard.press('Escape')
    const blade = await save('blade')
    assert.deepEqual(blade, JSON.parse(readFileSync('results/blade.json')))
    assert.match(await txt('#source'), /OpenFAST/)
    for (const mode of ['minimum', 'maximum', 'even']) {
      await hit('#' + mode)
      assert.equal(await el('#' + mode).getAttribute('aria-pressed'), 'true')
      assert((await txt('#summary')).includes(blade[mode].cuts.slice(1, -1).join(', ')))
      const sum = (await el('#files button').evaluateAll((bs) => bs.map((b) => b.title))).reduce(
        (s, w) => s + BigInt(w),
        0n,
      )
      assert.equal(String(sum), blade[mode].score)
      if (width === 1280) {
        for (const filter of ['lost', 'added']) {
          await hit('#' + filter)
          const changes = new Map()
          for (const key of ['continuous', mode])
            for (const c of blade[key].cycles) {
              const tag = c.i + ',' + c.j
              changes.set(tag, (changes.get(tag) || 0) + c.units * (key === mode ? 1 : -1))
            }
          for (const [key, v] of changes)
            if (filter === 'lost' ? v >= 0 : v <= 0) changes.delete(key)
          for (let step = 0; step < 200; step++) {
            const rows = await el('#changes button').evaluateAll((bs) =>
              bs.map((b) => [b.dataset.i, b.dataset.j, b.title]),
            )
            for (const [i, j, label] of rows) {
              const k = i + ',' + j
              const range = Math.abs(blade.profile.samples[i] - blade.profile.samples[j])
              assert.equal(
                BigInt(label.replace('−', '-')),
                BigInt(changes.get(k)) * BigInt(range) ** 4n,
              )
              changes.delete(k)
            }
            if (!(await el('#next').isVisible()) || (await el('#next').isDisabled())) break
            await hit('#next')
          }
          assert.equal(changes.size, 0)
        }
      }
    }
    await hit('#lost')
    await hit('#changes button:first-child')
    await hit('#focusCycle')
    const before = await txt('#pair')
    await el('#cursor').press('Home')
    const a = +(await el('#cursor').inputValue())
    await el('#cursor').press('ArrowRight')
    assert.equal(+(await el('#cursor').inputValue()), a + 1)
    await hit('#plot')
    assert.equal(await txt('#pair'), before)
    await hit('#full')
    await hit('#files button:nth-child(2)')
    assert.equal(await el('#cursor').getAttribute('min'), '160')
    await hit('#full')
    await hit('#added')
    await hit('#edit')
    await el('#samples').fill('1,,3')
    await hit('#apply')
    assert.match(await txt('#error'), /Check/)
    await el('#samples').fill('1,2,3')
    await hit('#apply')
    assert.match(await txt('#error'), /feasible/)
    await hit('#cancel')
    await el('#file').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"samples":[null]}'),
    })
    await page.waitForFunction(() =>
      document.querySelector('#notice').textContent.includes('Invalid'),
    )
    await el('#file').setInputFiles(path + '/' + width + '-blade.json')
    await page.waitForFunction(() =>
      document.querySelector('#notice').textContent.includes('Recomputed'),
    )
    assert.match(await txt('#source'), /OpenFAST/)
    await hit('#edit')
    await el('#boundaries').fill('10 20 30 40')
    await hit('#apply')
    assert.match(await txt('#error'), /boundary/)
    await el('#boundaries').fill('163 260 350 590')
    await hit('#apply')
    assert.equal(await el('#specified').getAttribute('aria-pressed'), 'true')
    assert.match(await txt('#specified'), /14.35%/)
    assert.match(await txt('#reading'), /kN/)
    assert.equal((await save('chosen')).specified.score, blade.minimum.score)
    await snap('specified')
    await el('#example').selectOption('1')
    await hit('#minimum')
    await hit('#lang')
    assert.equal(await el('html').getAttribute('lang'), 'zh-Hans')
    assert.equal(await el('#minimum').getAttribute('aria-pressed'), 'true')
    await hit('details summary')
    assert.match(await txt('#raw'), /1954/)
    await snap('zh')
    await axe()
    const nine = await save('nine')
    assert.deepEqual(nine.profile, examples[1].profile)
    await hit('#edit')
    await el('#samples').fill('0 0 0 0 0')
    await el('#blocks').fill('2')
    await hit('#apply')
    assert.match(await txt('#even'), /无变化幅度/)
    assert.equal((await save('flat')).minimum.ties, '3')
    assert.deepEqual(errors, [])
    console.log(width, 'passed', seen.size, 'resources, no console or request failures')
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
}
