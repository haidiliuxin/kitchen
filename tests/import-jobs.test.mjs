import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createDatabase } from '../server-dist/server/database.js'
import { ImportJobs } from '../server-dist/server/import-jobs.js'
import { saveImportedRecipe } from '../server-dist/server/repository.js'
import { recipes } from '../server-dist/src/data/recipes.js'

const id = '0123456789abcdef0123456789abcdef'
const requestKey = 'video-1'
const result = { status: 'ok', message: '已保存', importedRecipes: [{ recipeId: 'saved' }] }

test('丢失提交响应后用相同编号重试只启动一次，进度按账号隔离', async t => {
  const db = createDatabase(':memory:')
  t.after(() => db.close())
  const jobs = new ImportJobs(db)
  let runs = 0
  const task = async report => {
    runs++
    report('正在转写')
    await setImmediate()
    return result
  }
  assert.equal(jobs.start('alice', id, requestKey, task).status, 'pending')
  await Promise.resolve()
  assert.equal(jobs.start('alice', id, requestKey, task).message, '正在转写')
  assert.equal(jobs.read('bob', id), undefined)
  assert.equal(jobs.start('alice', id, 'video-2', task), null)
  await setImmediate()
  assert.deepEqual(jobs.start('alice', id, requestKey, task), result)
  assert.equal(runs, 1)
})

test('后台重启后可读取已完成的结果，重复写入会回滚整份菜谱', t => {
  const db = createDatabase(':memory:')
  t.after(() => db.close())
  const save = recipeId => saveImportedRecipe(db, { ...recipes[0], id: recipeId },
    'alice', 'private', 'imported', { id, requestKey, result })
  save('saved')
  const jobs = new ImportJobs(db)
  assert.deepEqual(jobs.read('alice', id), result)
  assert.equal(jobs.read('bob', id), undefined)
  assert.deepEqual(jobs.start('alice', id, requestKey, () => assert.fail('重复执行')), result)
  assert.equal(jobs.start('alice', id, 'video-2', () => assert.fail('链接冲突')), null)
  assert.throws(() => save('duplicate'), /UNIQUE constraint failed: import_receipts/)
  assert.equal(db.prepare('SELECT count(*) AS n FROM recipes WHERE owner_user_id = ?').get('alice').n, 1)
})

test('真实的解析错误会结束轮询并显示原因', async t => {
  const db = createDatabase(':memory:')
  t.after(() => db.close())
  const jobs = new ImportJobs(db)
  jobs.start('alice', id, requestKey, async () => { throw new Error('没有可用字幕') })
  await setImmediate()
  assert.deepEqual(jobs.read('alice', id), { status: 'failed', message: '没有可用字幕' })
})
