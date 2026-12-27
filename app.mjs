import { analyze } from './engine.mjs'
import { examples } from './examples.mjs'

const $ = (id) => document.getElementById(id)
const set = (id, value) => ($(id).textContent = value)
const element = (tag, value, css) => {
  const e = document.createElement(tag)
  if (value !== undefined) e.textContent = value
  if (css) e.className = css
  return e
}
const strings = Array.from(document.querySelectorAll('[data-zh]'), (e) => [e, e.textContent])
const modes = ['continuous', 'minimum', 'even', 'maximum', 'specified']
const names = {
  specified: ['Your split', '自定分段'],
  continuous: ['One pass', '连续计数'],
  minimum: ['Minimum', '最小分数'],
  even: ['Even spacing', '均分'],
  maximum: ['Maximum', '最大分数'],
  lost: ['Lost', '减少'],
  added: ['Added', '增加'],
}
let zh = false,
  id = 0,
  mode = 'even',
  report,
  filter,
  rows,
  pick,
  page,
  file,
  lo,
  hi,
  geometry
const t = (en, cn) => (zh ? cn : en)
const name = (k) => t(...names[k])
const short = (n) =>
  String(n).length < 8 ? String(n) : Number(n).toExponential(2).replace('+', '')
const perPage = 7
const last = () => report.profile.samples.length - 1
const sourceIndex = () =>
  examples.findIndex(
    ({ profile: p }) =>
      p.samples.length === report.profile.samples.length &&
      p.samples.every((x, i) => x === report.profile.samples[i]),
  )
const unit = () => (sourceIndex() === 0 ? ' kN·m' : '')
function percent(score) {
  const base = BigInt(report.continuous.score),
    delta = BigInt(score) - base
  if (!base) return t('No range', '无变化幅度')
  if (!delta) return '0.00%'
  const abs = delta < 0n ? -delta : delta
  const value = (abs * 10000n + base / 2n) / base
  return (delta < 0n ? '−' : '+') + (value ? (Number(value) / 100).toFixed(2) : '<0.01') + '%'
}
function localize() {
  document.documentElement.lang = t('en', 'zh-Hans')
  document.title = 'CycleSplice · ' + t('Rainflow audit', '雨流计数审查')
  for (const [e, en] of strings) e.textContent = t(en, e.dataset.zh)
  set('lang', t('中文', 'EN'))
  $('lang').lang = t('zh-Hans', 'en')
  for (const [key, en, cn] of [
    ['example', 'Load history', '载荷记录'],
    ['modes', 'File boundaries', '分段方案'],
    ['filters', 'Filter cycles', '筛选循环'],
    ['prev', 'Previous page', '上一页'],
    ['next', 'Next page', '下一页'],
  ])
    $(key).setAttribute('aria-label', t(en, cn))
}
function overview() {
  const { min, max, blocks, samples, exponent } = report.profile
  const cases = examples.map((e, i) => new Option(t(e.en, e.zh), i))
  if (id < 0) cases.push(new Option(t('Custom history', '自定义记录'), -1))
  $('example').replaceChildren(...cases)
  $('example').value = id
  set('dimensions', samples.length + t(' samples', ' 个样本') + ' · m = ' + exponent)
  const note = examples[sourceIndex()]
  set(
    'source',
    note
      ? t(note.noteEn, note.noteZh)
      : t(
          'Custom integer history · check continuity before interpreting.',
          '自定义整数记录 · 解读前请确认记录连续。',
        ),
  )
  set(
    'scope',
    blocks +
      t(blocks === 1 ? ' file · ' : ' files · ', ' 个文件 · ') +
      min +
      '–' +
      max +
      t(' intervals each', ' 个间隔 / 文件'),
  )
  $('raw').replaceChildren(
    element('p', t('Feasible partitions · ', '可行方案 · ') + report.partitions),
  )
  $('specified').hidden = !report.specified
  $('modes').classList.toggle('custom', !!report.specified)
  for (const k of modes) {
    if (!report[k]) continue
    const r = report[k]
    const value = k === 'continuous' ? short(r.score) : percent(r.score)
    $(k).replaceChildren(
      element('span', name(k)),
      element('strong', value),
      element(
        'small',
        k === 'continuous'
          ? t('Reference score', '参考分数')
          : t('Score ', '分数 ') + short(r.score),
      ),
    )
    $(k).title = name(k) + ' · ' + r.score
    if (k !== 'continuous') $(k).setAttribute('aria-pressed', k === mode)
    let line = name(k) + ' · ' + r.score
    if (r.ties != null) line += ' · ' + t('attained by ', '达到该分数的方案数 ') + r.ties
    $('raw').append(element('p', line))
  }
  const cuts = report[mode].cuts.slice(1, -1)
  set(
    'summary',
    name(mode) +
      ' · ' +
      (cuts.length
        ? t('Reset at samples ', '重置点 ') + cuts.join(', ')
        : t('No resets', '无重置点')),
  )
}
function contribution({ i, j, units }) {
  const { samples, exponent } = report.profile
  const range = Math.abs(samples[i] - samples[j])
  return { range, weight: BigInt(Math.abs(units)) * BigInt(range) ** BigInt(exponent) }
}
function differences() {
  const map = new Map()
  for (const k of ['continuous', mode]) {
    for (const { i, j, units } of report[k].cycles) {
      const key = i + ',' + j
      if (!map.has(key)) map.set(key, { i, j, units: 0 })
      map.get(key).units += k === 'continuous' ? -units : units
    }
  }
  rows = { lost: [], added: [] }
  for (const row of map.values()) {
    if (row.units) rows[row.units > 0 ? 'added' : 'lost'].push({ ...row, ...contribution(row) })
  }
  for (const list of Object.values(rows))
    list.sort((a, b) => (a.weight === b.weight ? a.i - b.i : a.weight > b.weight ? -1 : 1))
}
function entry(values, css) {
  const e = element('button', undefined, 'columns ' + css)
  e.append(...values.map((v) => element('span', v)))
  return e
}
function table() {
  for (const f of ['lost', 'added']) {
    set(f, name(f) + ' · ' + rows[f].length)
    $(f).setAttribute('aria-pressed', filter === f)
  }
  const list = rows[filter],
    pages = Math.ceil(list.length / perPage)
  $('pager').hidden = pages <= 1
  set('page', page + 1 + ' / ' + pages)
  $('prev').disabled = page === 0
  $('next').disabled = page >= pages - 1
  $('changes').replaceChildren()
  if (!list.length)
    $('changes').append(element('p', t('No cycles in this group.', '该组没有循环。'), 'hint'))
  for (const row of list.slice(page * perPage, (page + 1) * perPage)) {
    const { i, j, range, units, weight } = row,
      sign = units > 0 ? '+' : '−'
    const button = entry([i + '–' + j, range, sign + Math.abs(units), sign + short(weight)], filter)
    button.dataset.i = i
    button.dataset.j = j
    button.title = sign + weight
    button.setAttribute(
      'aria-label',
      name(filter) +
        ' · ' +
        i +
        '–' +
        j +
        t(' · range ', ' · 范围 ') +
        range +
        t(' · half cycles ', ' · 半循环 ') +
        Math.abs(units) +
        t(' · score ', ' · 分数 ') +
        sign +
        weight,
    )
    button.onclick = () => {
      pick = row
      file = null
      $('cursor').value = i
      show(0, last(), true, i)
    }
    button._row = row
    $('changes').append(button)
  }
  const { cycles, cuts } = report[mode]
  $('files').replaceChildren()
  let half = 0,
    full = 0
  for (const [k, start] of cuts.slice(0, -1).entries()) {
    const end = cuts[k + 1]
    const group = cycles.filter((c) => c.i >= start && c.j <= end)
    const n = group.filter((c) => c.units === 2).length,
      m = group.length - n
    const sum = group.reduce((s, c) => s + contribution(c).weight, 0n)
    full += n
    half += m
    const button = entry([start + '–' + end, n, m, short(sum)], 'file')
    button.title = String(sum)
    button.setAttribute(
      'aria-label',
      t('File ', '文件 ') +
        (k + 1) +
        ' · ' +
        start +
        '–' +
        end +
        t(' · full ', ' · 整循环 ') +
        n +
        t(' · half ', ' · 半循环 ') +
        m +
        t(' · score ', ' · 分数 ') +
        sum,
    )
    button.onclick = () => {
      pick = null
      file = k
      show(start, end, true, start)
    }
    $('files').append(button)
  }
  set(
    'total',
    t('Across files · ', '文件合计 · ') +
      full +
      t(' full · ', ' 整循环 · ') +
      half +
      t(' half', ' 半循环'),
  )
}
function show(a, b, scroll = false, cursor = a) {
  lo = a
  hi = b
  $('cursor').min = a
  $('cursor').max = b
  $('cursor').value = cursor
  $('full').disabled = a === 0 && b === last() && file === null
  $('focusCycle').hidden = !pick
  $('marker').hidden = !pick
  $('marker').className = filter
  set('marker', name(filter))
  for (const btn of $('changes').querySelectorAll('button'))
    btn.setAttribute('aria-pressed', btn._row === pick)
  Array.from($('files').children).forEach((btn, k) => btn.setAttribute('aria-pressed', k === file))
  let description = t('No cycle selected.', '未选择循环。')
  if (pick) {
    const { i, j, range, units } = pick
    description =
      name(filter) +
      ' · ' +
      i +
      ' → ' +
      j +
      t(' · range ', ' · 范围 ') +
      range +
      unit() +
      t(' · half cycles ', ' · 半循环 ') +
      (units > 0 ? '+' : '') +
      units
  } else if (file !== null) {
    description =
      t('File ', '文件 ') +
      (file + 1) +
      ' · ' +
      a +
      ' → ' +
      b +
      ' · ' +
      (b - a) +
      t(' intervals', ' 个间隔')
  }
  set('pair', description)
  draw()
  if (scroll) $('plot').scrollIntoView({ block: 'center' })
}
function selectFilter(f, p = 0) {
  filter = f
  page = p
  pick = rows[f][page * perPage] ?? null
  file = null
  table()
  show(0, last(), false, pick?.i ?? 0)
}
function change(k) {
  mode = k
  overview()
  differences()
  selectFilter(rows.lost.length ? 'lost' : rows.added.length ? 'added' : 'lost')
}

// The plot uses CSS pixels so labels and strokes stay readable on small screens.
function svg(parent, tag, attrs, label) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  if (label !== undefined) e.textContent = label
  parent.append(e)
  return e
}
function draw() {
  const plot = $('plot'),
    { samples } = report.profile
  const w = plot.clientWidth,
    h = plot.clientHeight
  if (!w || !h) return
  plot.replaceChildren()
  plot.setAttribute('viewBox', '0 0 ' + w + ' ' + h)
  plot.setAttribute(
    'aria-label',
    t('Load by sample ', '载荷随采样点的变化 ') + lo + '–' + hi + ' · ' + $('pair').textContent,
  )
  const values = samples.slice(lo, hi + 1)
  const min = Math.min(...values),
    max = Math.max(...values)
  const top = 32,
    bottom = h - 31,
    left = Math.max(34, Math.max(String(min).length, String(max).length) * 8 + 12),
    right = w - 18
  const x = (i) => left + ((i - lo) * (right - left)) / (hi - lo)
  const y = (v) =>
    min === max ? (bottom + top) / 2 : bottom - ((v - min) * (bottom - top)) / (max - min)
  const line = (x1, y1, x2, y2, css) => svg(plot, 'line', { x1, y1, x2, y2, class: css })
  const label = (x, y, v, anchor = 'middle', css = '') =>
    svg(plot, 'text', { x, y, 'text-anchor': anchor, class: css }, v)
  const cuts = report[mode].cuts
  for (let i = 1; i < cuts.length; i++) {
    const a = x(Math.max(cuts[i - 1], lo)),
      b = x(Math.min(cuts[i], hi))
    if (b <= a) continue
    if (i % 2)
      svg(plot, 'rect', { x: a, y: top, width: b - a, height: bottom - top, class: 'band' })
    if (b - a > 28) label((a + b) / 2, 18, 'F' + i, 'middle', 'bandName')
  }
  const ticks = Math.min(4, max - min)
  for (let i = 0; i <= ticks; i++) {
    const v = min + Math.round(((max - min) * i) / (ticks || 1))
    line(left, y(v), right, y(v), 'guide')
    label(left - 7, y(v) + 4, v, 'end')
  }
  const count = Math.max(1, Math.min(hi - lo, 10, Math.floor((right - left) / 57)))
  for (let i = 0; i <= count; i++) {
    const k = lo + Math.round(((hi - lo) * i) / count)
    label(x(k), h - 8, k)
  }
  for (const k of cuts.slice(1, -1))
    if (k >= lo && k <= hi) line(x(k), top - 8, x(k), bottom + 3, 'cut')
  if (pick) {
    const a = x(pick.i),
      b = x(pick.j)
    svg(plot, 'rect', {
      x: a,
      y: top,
      width: b - a,
      height: bottom - top,
      fill: 'currentColor',
      opacity: 0.08,
      class: filter,
    })
  }
  const d = values
    .map((v, i) => (i ? 'L' : 'M') + x(lo + i).toFixed(2) + ' ' + y(v).toFixed(2))
    .join('')
  svg(plot, 'path', { d, class: 'history' })
  if (values.length <= 30)
    values.forEach((v, i) =>
      svg(plot, 'circle', { cx: x(lo + i), cy: y(v), r: 3, fill: '#194d9c' }),
    )
  const cursor = svg(plot, 'g', {})
  const hair = svg(cursor, 'line', { y1: top, y2: bottom, class: 'cursor' })
  const dot = svg(cursor, 'circle', { r: 4, stroke: 'white', 'stroke-width': 1.5, fill: '#142744' })
  if (pick) {
    const group = svg(plot, 'g', { class: filter })
    const { i, j } = pick
    const segment = { x1: x(i), x2: x(j), y1: y(samples[i]), y2: y(samples[j]) }
    svg(group, 'line', { ...segment, stroke: 'white', 'stroke-width': 5 })
    svg(group, 'line', { ...segment, stroke: 'currentColor', 'stroke-width': 2.6 })
    for (const k of [i, j])
      svg(group, 'circle', {
        cx: x(k),
        cy: y(samples[k]),
        r: 5,
        fill: 'currentColor',
        stroke: 'white',
        'stroke-width': 1.5,
      })
  }
  geometry = { hair, dot, x, y, left, right }
  inspect()
}
function inspect() {
  if (!geometry) return
  const { hair, dot, x, y } = geometry
  const k = +$('cursor').value,
    v = report.profile.samples[k]
  const label =
    '#' +
    k +
    (sourceIndex() === 0 ? ' · ' + (k * 0.075).toFixed(3) + ' s' : '') +
    ' · ' +
    v +
    unit()
  $('cursor').setAttribute('aria-valuetext', label)
  set('reading', label)
  hair.setAttribute('x1', x(k))
  hair.setAttribute('x2', x(k))
  dot.setAttribute('cx', x(k))
  dot.setAttribute('cy', y(v))
}
function point(e) {
  if (!geometry) return
  const { left, right } = geometry
  const u = e.clientX - $('plot').getBoundingClientRect().left
  $('cursor').value = lo + Math.round(((u - left) * (hi - lo)) / (right - left))
  inspect()
}
$('plot').onpointerdown = point
$('plot').onpointermove = (e) => {
  if (e.buttons) point(e)
}
$('cursor').oninput = inspect
$('focusCycle').onclick = () => {
  const pad = Math.max(1, Math.floor((pick.j - pick.i) * 0.12))
  show(Math.max(0, pick.i - pad), Math.min(last(), pick.j + pad), false, pick.i)
}
$('full').onclick = () => {
  file = null
  show(0, last(), false, +$('cursor').value)
}
for (const k of modes.slice(1)) $(k).onclick = () => change(k)
for (const k of ['lost', 'added']) $(k).onclick = () => selectFilter(k)
$('prev').onclick = () => selectFilter(filter, page - 1)
$('next').onclick = () => selectFilter(filter, page + 1)
$('lang').onclick = () => {
  zh = !zh
  set('notice', '')
  localize()
  overview()
  table()
  show(lo, hi, false, +$('cursor').value)
}
$('guide').onclick = () => $('method').showModal()
function load(p, example = -1) {
  report = analyze(p)
  id = example
  set('notice', '')
  change(report.specified ? 'specified' : 'even')
}
$('example').onchange = () => {
  const k = +$('example').value
  if (k >= 0) load(examples[k].profile, k)
}

const params = ['blocks', 'min', 'max', 'exponent']
function parse() {
  const raw = $('samples').value.trim()
  if (!raw || /^(,)|,$|,\s*,|\n\s*\n/.test(raw)) return null
  const tokens = raw.split(/[,\s]+/)
  if (tokens.some((s) => !/^[-+]?\d+$/.test(s) || Math.abs(Number(s)) > 1000000)) return null
  return tokens.map(Number)
}
function hint() {
  const n = parse()?.length
  const min = +$('min').value * +$('blocks').value,
    max = +$('max').value * +$('blocks').value
  set(
    'constraints',
    (n === undefined ? '?' : n - 1) +
      t(' intervals · required ', ' 个间隔 · 可行范围 ') +
      min +
      '–' +
      max,
  )
}
$('form').oninput = hint
$('edit').onclick = () => {
  const p = report.profile
  $('samples').value = p.samples.join(', ')
  $('boundaries').value = p.boundaries?.join(' ') ?? ''
  for (const k of params) $(k).value = p[k]
  set('error', '')
  hint()
  $('editor').showModal()
}
$('cancel').onclick = () => $('editor').close()
$('form').onsubmit = (e) => {
  e.preventDefault()
  const samples = parse()
  if (!samples || samples.length < 2 || samples.length > 1025)
    return set(
      'error',
      t(
        'Check the sample count, blank entries and integer limits.',
        '请核对样本数量、空值和整数范围。',
      ),
    )
  const p = { samples }
  for (const k of params) p[k] = +$(k).value
  if (
    p.min > p.max ||
    samples.length - 1 < p.blocks * p.min ||
    samples.length - 1 > p.blocks * p.max
  )
    return set(
      'error',
      t(
        'No feasible split. Adjust the file count or interval limits.',
        '无法按要求分段。请调整文件数或间隔范围。',
      ),
    )
  const raw = $('boundaries').value.trim()
  if (raw) {
    const parts = raw.split(/\s+/)
    if (parts.some((v) => !/^\d+$/.test(v)))
      return set('error', t('Use space-separated sample indices.', '请用空格分隔样本编号。'))
    p.boundaries = parts.map(Number)
  }
  try {
    load(p)
  } catch {
    return set(
      'error',
      t(
        'Check the boundary count, order and file lengths.',
        '请核对分界点的数量、顺序与文件长度。',
      ),
    )
  }
  $('editor').close()
}
$('download').onclick = () => {
  const link = element('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(report) + '\n'], { type: 'application/json' }),
  )
  link.download = 'cyclesplice.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
$('upload').onclick = () => $('file').click()
$('file').onchange = async () => {
  const f = $('file').files[0]
  $('file').value = ''
  if (!f) return
  if (f.size > 1000000)
    return set('notice', t('Choose a JSON file up to 1 MB.', '请选择不超过 1 MB 的 JSON 文件。'))
  try {
    const data = JSON.parse(await f.text())
    load(data?.profile ?? data)
    set('notice', t('Recomputed from the imported profile.', '已根据导入的配置重新计算。'))
  } catch {
    set(
      'notice',
      t(
        'Invalid JSON or profile. Check samples, blocks, min, max and exponent.',
        'JSON 或配置无效。请检查 samples、blocks、min、max 和 exponent。',
      ),
    )
  }
}
localize()
load(examples[0].profile, 0)
new ResizeObserver(draw).observe($('plot'))
