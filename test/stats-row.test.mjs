/**
 * 统计清单的勾选必须按「发生日」记账，不能按「显示日」。
 *
 * 真实事故（2026-12-15，用户报「统计里面的待办没法点完成」+ 底部「操作失败，请重试」）：
 * occurrences() 每条同时给两个日期——
 *   `date`          显示/落位日（被「仅本次」挪过、被工作日规则顺延过就不再等于发生日）
 *   `occurrenceDate` 这次发生的身份日（store.complete() 用 isDueOn 校验的就是它）
 * 统计清单的适配函数只带了 `date`，于是 handleToggle 退回 dueDate，
 * 宿主回 400 `2026-12-16 不是这条循环任务的发生日`，界面上点勾选毫无反应。
 *
 * 矩阵那边由 expandRowsForWindow 补过同一个字段，统计这边漏了——所以这里钉住两件事：
 *   1. statsRowOf 必须把 occurrenceDate 带出来，缺省时才回落 date；
 *   2. 统计清单的映射必须走 statsRowOf，不许再内联一份漏字段的适配。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '..', 'client.js')

function load() {
  let src = fs.readFileSync(SRC, 'utf8')
  const marker = /return \{\r?\n\s*inject:/
  assert.ok(marker.test(src), 'factory return not found')
  src = src.replace(
    marker,
    'globalThis.__EXPOSED__ = { statsRowOf };\r\n    return {\r\n      inject:',
  )

  const react = {
    createElement: (type, props) => ({ type, props: props || {} }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect() {},
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    Fragment: 'Fragment',
  }
  const sandbox = {
    react,
    fetch: async () => ({ json: async () => ({ ok: true, result: {} }) }),
    URL,
    console: { error() {}, warn() {}, log() {} },
    JSON, Math, Date, Number, String, Boolean, Array, Object, Set, Map, Promise, RegExp, Error, Intl,
    window: { __ModuleLoader__: { load: ({ factory }) => { sandbox.__factory = factory } }, setTimeout: () => 0, clearTimeout() {}, addEventListener() {}, removeEventListener() {} },
    document: {
      baseURI: 'http://127.0.0.1:1/',
      querySelector: () => null,
      addEventListener() {},
      removeEventListener() {},
      createElement: () => ({ dataset: {}, appendChild() {}, setAttribute() {}, style: {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
    },
    location: { href: 'http://127.0.0.1:1/' },
    navigator: {},
    localStorage: { getItem: () => null, setItem() {} },
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(src, sandbox, { filename: 'client.js' })
  sandbox.__factory((name) => (name === 'react' ? react : {}))
  assert.ok(sandbox.__EXPOSED__, 'exposed bindings missing')
  return sandbox.__EXPOSED__
}

const { statsRowOf } = load()
const source = fs.readFileSync(SRC, 'utf8')

test('统计清单的行保留 occurrenceDate（勾选按发生日记账）', () => {
  // 被「仅本次」挪到 12-16 的那一次：身份日仍是 12-13。
  const row = statsRowOf({
    todoId: 't_mwcvuos3_0mcf',
    date: '2026-12-16',
    occurrenceDate: '2026-12-13',
    title: '月度经营分析',
    repeat: { freq: 'monthly', interval: 1, monthDay: 13 },
  })
  assert.equal(row.id, 't_mwcvuos3_0mcf')
  assert.equal(row.dueDate, '2026-12-16', '显示日仍按落位日')
  assert.equal(row.occurrenceDate, '2026-12-13', '身份日不能丢，否则 complete() 判「不是发生日」')
  assert.equal(row.isRepeating, true)
})

test('occurrenceDate 缺省时回落 date（单次 / 未被挪动的实例）', () => {
  const row = statsRowOf({ todoId: 't_x', date: '2026-12-15', title: 'x', repeat: null })
  assert.equal(row.occurrenceDate, '2026-12-15')
  assert.equal(row.isRepeating, false)
  assert.equal(row.done, false)
})

test('统计清单的映射走 statsRowOf，不再内联一份漏字段的适配', () => {
  assert.match(source, /\.map\(statsRowOf\)/, '统计清单应复用 statsRowOf')
  // 反例守卫：出现 `dueDate: i.date,` 且同一段里没有 occurrenceDate，就说明又内联回去了。
  const inline = /dueDate:\s*i\.date,\s*\r?\n(?!\s*\/\/[^\n]*\r?\n)*\s*(?!occurrenceDate)/.test(source)
  assert.equal(inline, false, '又出现了内联适配且没带 occurrenceDate')
})