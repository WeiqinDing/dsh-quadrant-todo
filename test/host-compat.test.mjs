/**
 * 宿主兼容守卫（DSH 0.3.0-rc.2 起）。
 *
 * 真实事故：`index.js` 里手写的一层 `ctx.connection.requestRejection(req)` 在 0.3.0 被删除，
 * 调用不存在的方法抛 TypeError → 被宿主 dispatch 的 catch 兜成「400 + 空 body + 无 content-type」，
 * 界面上表现为「读取失败 重试」、待办全空、四象限计数归零——看着像接口没注册或鉴权没过，
 * 实际是我们自己抛错。
 *
 * 0.3.0 起鉴权由 webServer 在 handler 之前完成（`authPolicy` 默认 `'required'`），
 * 手写一层不但多余，还会挡住同源页面的正常请求。这里用源码断言把这个前提钉住：
 * 1. 不许再出现 requestRejection；
 * 2. inject 不许把已无用途的 'connection' 拉回来；
 * 3. 路由注册方式保持 prefix 形态。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '..', 'index.js')
const SOURCE = fs.readFileSync(SRC, 'utf8')
/** 去掉行注释，避免「注释里解释为什么不能调 requestRejection」把断言自己绊倒。 */
const CODE = SOURCE.split('\n')
  .map((line) => line.replace(/\/\/[^\r\n]*/, ''))
  .join('\n')

test('不再调用 ctx.connection.requestRejection（0.3.0 已删除，调用会变成 400 空响应）', () => {
  assert.equal(
    /\.requestRejection\s*\(/.test(CODE),
    false,
    'index.js 又在调 requestRejection 了：宿主已删除该 API，调用只会抛 TypeError 被兜成 400',
  )
})

test('inject 只声明真正用到的服务', () => {
  const match = SOURCE.match(/export const inject\s*=\s*\[([^\]]*)\]/)
  assert.ok(match, '没找到 export const inject')
  const services = match[1]
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
  assert.deepEqual(services.sort(), ['tools', 'webServer'])
  assert.equal(services.includes('connection'), false, 'connection 已无使用，不该写进 inject')
})

test('路由仍以 prefix 形态挂在 /todo/api 上', () => {
  assert.match(SOURCE, /kind:\s*'prefix'/)
  assert.match(SOURCE, /path:\s*'\/todo\/api'/)
})

test('handler 仍然只有 (req, res) 两个显式参数，且自己写 JSON 响应', () => {
  assert.match(SOURCE, /handler:\s*async\s*\(req,\s*res\)/)
  assert.match(SOURCE, /content-type[\s\S]{0,40}application\/json/)
})