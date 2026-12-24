/**
 * 扩展时间范围：未来 3 个月 / 半年 / 1 年（含本月，连续完整自然月）与自定义起止日期。
 *
 * 直接从真实 client.js 提取纯函数验证，避免测试复制一份实现。
 * 关注边界：跨年、闰年、短月、包含首尾、倒置/缺失日期，以及大窗口下与重复任务、状态、分类计数的同口径。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, '..', 'client.js'), 'utf8')

function extractFn(name) {
  const start = SRC.indexOf(`function ${name}(`)
  assert.ok(start >= 0, `${name} not found in client.js`)
  let depth = 0
  let i = SRC.indexOf('{', start)
  for (; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1
    else if (SRC[i] === '}') {
      depth -= 1
      if (depth === 0) break
    }
  }
  assert.ok(depth === 0, `${name} braces unbalanced`)
  return SRC.slice(start, i + 1)
}

const names = [
  'asText', 'dateKeyOf', 'parseDateKey', 'fullMonthRangeOf', 'customRangeIssue', 'windowRangeOf',
  'expandRowsForWindow', 'matchesStatus', 'countRowsByCategory',
]
const bundle = names.map(extractFn).join('\n')
// eslint-disable-next-line no-new-func
const api = new Function(`${bundle}; return { windowRangeOf, customRangeIssue, expandRowsForWindow, matchesStatus, countRowsByCategory }`)()
const { windowRangeOf, customRangeIssue, expandRowsForWindow, matchesStatus, countRowsByCategory } = api

const localDate = (year, month, day) => new Date(year, month - 1, day)

test('未来 3 个月 / 半年 / 1 年：包含本月，按连续完整自然月计算', () => {
  const today = localDate(2026, 12, 24)
  // 迷你日历故意停在其他年月：未来范围仍以「今天」为锚。
  const cursor = { year: 2031, month: 4 }
  assert.deepEqual(windowRangeOf('next3m', null, cursor, null, today), { from: '2026-12-01', to: '2027-02-28' })
  assert.deepEqual(windowRangeOf('next6m', null, cursor, null, today), { from: '2026-12-01', to: '2027-05-31' })
  assert.deepEqual(windowRangeOf('next12m', null, cursor, null, today), { from: '2026-12-01', to: '2027-11-30' })
})

test('未来范围跨年、闰年与短月都落在最后一个自然月的月底', () => {
  // 2028 是闰年：2027-12 起的 3 个月截止到 2028-02-29。
  const leapStart = localDate(2027, 12, 15)
  assert.deepEqual(windowRangeOf('next3m', null, null, null, leapStart), { from: '2027-12-01', to: '2028-02-29' })
  assert.deepEqual(windowRangeOf('next6m', null, null, null, leapStart), { from: '2027-12-01', to: '2028-05-31' })
  assert.deepEqual(windowRangeOf('next12m', null, null, null, leapStart), { from: '2027-12-01', to: '2028-11-30' })
  // 8 月 31 日 + 6 个月 → 次年 1 月 31 日，不能把 31 号截成 30 号。
  assert.deepEqual(windowRangeOf('next6m', null, null, null, localDate(2027, 8, 31)), { from: '2027-08-01', to: '2028-01-31' })
  // 闰日当天作为起点：12 个月覆盖 2028-02 至 2029-01。
  assert.deepEqual(windowRangeOf('next12m', null, null, null, localDate(2028, 2, 29)), { from: '2028-02-01', to: '2029-01-31' })
})

test('原有的当月 / 当年仍跟迷你日历走，行为不变', () => {
  const today = localDate(2026, 12, 24)
  const cursor = { year: 2031, month: 4 } // 2031-05
  assert.deepEqual(windowRangeOf('month', null, cursor, null, today), { from: '2031-05-01', to: '2031-05-31' })
  assert.deepEqual(windowRangeOf('year', null, cursor, null, today), { from: '2031-01-01', to: '2031-12-31' })
  assert.deepEqual(windowRangeOf('day', '2027-01-03', cursor, null, today), { from: '2027-01-03', to: '2027-01-03' })
})

test('自定义范围包含起止两天，允许同一天；非法输入会被识别', () => {
  const today = localDate(2026, 12, 24)
  assert.deepEqual(windowRangeOf('custom', null, null, { from: '2027-03-15', to: '2027-06-01' }, today), { from: '2027-03-15', to: '2027-06-01' })
  assert.deepEqual(windowRangeOf('custom', null, null, { from: '2027-03-15', to: '2027-03-15' }, today), { from: '2027-03-15', to: '2027-03-15' })
  assert.equal(customRangeIssue({ from: '2027-03-15', to: '2027-06-01' }), null)
  assert.equal(customRangeIssue({ from: '', to: '2027-06-01' }), 'required')
  assert.equal(customRangeIssue(null), 'required')
  assert.equal(customRangeIssue({ from: '2027-02-30', to: '2027-03-01' }), 'required', '不存在的日期不合法')
  assert.equal(customRangeIssue({ from: '2027-04-01', to: '2027-03-31' }), 'order')
  assert.deepEqual(windowRangeOf('custom', null, null, { from: '2027-04-01', to: '2027-03-31' }, today), { from: '2026-12-24', to: '2026-12-24' }, '纯函数遇非法范围安全退回今天')
})

test('大窗口下重复展开、状态筛选和分类计数仍使用同一份行', () => {
  const range = windowRangeOf('next3m', null, null, null, localDate(2026, 12, 24))
  const monthly = {
    id: 't_rep', title: '月报', isRepeating: true, dueDate: '2026-12-03', done: false,
    quadrant: 'important_not_urgent', category: '工作',
  }
  const inRange = {
    id: 't_in', title: '二月末任务', isRepeating: false, dueDate: '2027-02-28', done: false,
    quadrant: 'urgent_important', category: '工作',
  }
  const outOfRange = {
    id: 't_out', title: '三月任务', isRepeating: false, dueDate: '2027-03-01', done: false,
    quadrant: 'urgent_important', category: '生活',
  }
  const occurrences = new Map([
    ['t_rep', new Map([
      ['2026-12-03', { done: true, occurrenceDate: '2026-12-03', overridden: false }],
      ['2027-01-03', { done: false, occurrenceDate: '2027-01-03', overridden: false }],
      ['2027-02-03', { done: false, occurrenceDate: '2027-02-03', overridden: false }],
      ['2027-03-03', { done: false, occurrenceDate: '2027-03-03', overridden: false }],
    ])],
    ['t_in', new Map([['2027-02-28', { done: false, occurrenceDate: '2027-02-28', overridden: false }]])],
    ['t_out', new Map([['2027-03-01', { done: false, occurrenceDate: '2027-03-01', overridden: false }]])],
  ])
  const rows = expandRowsForWindow([monthly, inRange, outOfRange], range, occurrences)
  assert.deepEqual(rows.map((row) => row.dueDate), ['2026-12-03', '2027-01-03', '2027-02-03', '2027-02-28'])
  assert.equal(rows[0].done, true)
  assert.equal(rows.filter((row) => matchesStatus(row, 'all')).length, 4)
  assert.equal(rows.filter((row) => matchesStatus(row, 'todo')).length, 3)
  assert.equal(rows.filter((row) => matchesStatus(row, 'done')).length, 1)
  const counts = countRowsByCategory(rows)
  assert.equal(counts.get('工作'), 4)
  assert.equal(counts.get('生活'), undefined)
  for (const [name, count] of counts) {
    assert.equal(rows.filter((row) => row.category === name).length, count)
  }
})

test('未来 1 年包含第 12 个自然月的最后一天，不越界到下一年', () => {
  const range = windowRangeOf('next12m', null, null, null, localDate(2026, 12, 24))
  assert.deepEqual(range, { from: '2026-12-01', to: '2027-11-30' })
  const row = (dueDate) => ({ id: dueDate, title: dueDate, isRepeating: false, dueDate, done: false, quadrant: 'urgent_important' })
  const occurrences = new Map([
    ['2027-11-30', new Map([['2027-11-30', { done: false, occurrenceDate: '2027-11-30', overridden: false }]])],
    ['2027-12-01', new Map([['2027-12-01', { done: false, occurrenceDate: '2027-12-01', overridden: false }]])],
  ])
  const rows = expandRowsForWindow([row('2027-11-30'), row('2027-12-01')], range, occurrences)
  assert.deepEqual(rows.map((item) => item.dueDate), ['2027-11-30'])
})
