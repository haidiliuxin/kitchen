import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createDatabase } from '../server-dist/server/database.js'
import { changePassword, getUserByToken, registerOrLoginUser } from '../server-dist/server/auth.js'
import { getCookingHistory, recordCookingCompletion } from '../server-dist/server/repository.js'

test('旧账号登录时升级密码，改密后所有会话失效', async t => {
  const db = createDatabase(':memory:')
  t.after(() => db.close())
  const hash = createHash('sha256').update('oldpass').digest('hex')
  db.prepare('INSERT INTO users (id, identifier, display_name, password_hash, created_at) VALUES (?,?,?,?,?)')
    .run('legacy', 'old', '厨友', hash, new Date().toISOString())
  const first = await registerOrLoginUser(db, 'old', 'oldpass', 'login')
  assert.match(db.prepare("SELECT password_hash FROM users WHERE id='legacy'").get().password_hash, /^scrypt\$/)
  const second = await registerOrLoginUser(db, 'old', 'oldpass', 'login')
  assert.equal(await changePassword(db, 'legacy', 'wrong', 'newpassword'), false)
  assert.equal(getUserByToken(db, first.token).id, 'legacy')
  assert.equal(await changePassword(db, 'legacy', 'oldpass', 'newpassword'), true)
  assert.equal(getUserByToken(db, first.token), null)
  assert.equal(getUserByToken(db, second.token), null)
  await assert.rejects(registerOrLoginUser(db, 'old', 'oldpass', 'login'))
  assert.equal((await registerOrLoginUser(db, 'old', 'newpassword', 'login')).user.id, 'legacy')
})

test('显式登录不会创建账号，做菜记录按账号隔离', async t => {
  const db = createDatabase(':memory:')
  t.after(() => db.close())
  await assert.rejects(registerOrLoginUser(db, 'new', 'test1234', 'login'))
  const a = await registerOrLoginUser(db, 'new', 'test1234', 'register')
  await assert.rejects(registerOrLoginUser(db, 'NEW', 'test1234', 'register'))
  const b = await registerOrLoginUser(db, 'other', 'test1234', 'register')
  const recipe = db.prepare("SELECT id FROM recipes WHERE visibility='official' LIMIT 1").get()
  recordCookingCompletion(db, recipe.id, a.user.id)
  assert.equal(getCookingHistory(db, a.user.id).length, 1)
  assert.deepEqual(getCookingHistory(db, b.user.id), [])
  assert.deepEqual(getCookingHistory(db, null), [])
})
