import test from 'node:test'
import assert from 'node:assert/strict'
import { timerCommand } from '../src/features/kitchen/timerCommand.ts'

test('timer commands distinguish minutes and seconds, including spoken Chinese', () => {
  for (const [text, seconds] of [
    ['计时五分钟', 300], ['计时三十秒', 30], ['计时 5', 300],
    ['请帮我倒计时两分十五秒。', 135], ['开始计时', 180],
    ['计时179分59秒', 10799], ['计时180分钟', 'invalid'], ['计时零秒', 'invalid'],
  ]) assert.equal(timerCommand(text, 180), seconds)
})

test('resume, pause and cancel are separate from new timers or questions', () => {
  assert.equal(timerCommand('继续计时', 180), 'resume')
  assert.equal(timerCommand('暂停计时', 180), 'pause')
  assert.equal(timerCommand('取消倒计时', 180), 'cancel')
  assert.equal(timerCommand('应该计时多久？', 180), null)
  assert.equal(timerCommand('继续', 180), null)
})
