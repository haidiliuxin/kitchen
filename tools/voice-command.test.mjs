import assert from 'node:assert/strict'
import { parseCommand } from '../src/features/kitchen/voiceCommand.ts'

for (const [text, expected] of [
  ['小白教练，取消计时', {kind:'cancel'}],
  ['小白教练，计时三分钟', {kind:'timer', seconds:180}],
  ['帮我翻到下一页', {kind:'next'}],
  ['小白教练，请帮我翻到上一页。', {kind:'back'}],
  ['往下翻一页', {kind:'next'}],
  ['翻到第二页', {kind:'step', index:1}],
  ['帮我翻到下一页可以吗？', {kind:'next'}],
  ['可以帮我订一个三十分钟的闹钟吗', {kind:'timer', seconds:1800}],
  ['帮我定个30秒的闹钟', {kind:'timer', seconds:30}],
  ['取消闹钟', {kind:'cancel'}],
  ['不要设一个五分钟的闹钟', null],
  ['不要翻到下一页', null],
  ['下一页是什么', null],
  ['小白，帮我计时三分钟', {kind:'timer', seconds:180}],
  ['倒计时两分三十秒', {kind:'timer', seconds:150}],
  ['设置10分钟倒计时', {kind:'timer', seconds:600}],
  ['继续计时', {kind:'resume'}],
  ['暂停倒计时', {kind:'pause'}],
  ['小白教练，回到第三步', {kind:'step', index:2}],
  ['下一步', {kind:'next'}],
  ['返回上一步', {kind:'back'}],
  ['朗读当前步骤', {kind:'read'}],
  ['下一步怎么做', null],
  ['不要继续计时', null],
  ['继续炒多久', null],
]) assert.deepEqual(parseCommand(text), expected, text)

import { extractWakeRequest } from '../src/features/kitchen/voiceCommand.ts'
import test from 'node:test'
test('视频旁白与唤醒词混在同一段时保留用户问题和指令', () => {
  const words = ['小白教练','小白下厨']
  assert.equal(extractWakeRequest('然后加入胡萝卜，翻炒均匀', words), null)
  assert.equal(extractWakeRequest('然后加入 小白 教练 我该加多少盐', words), '小白教练我该加多少盐')
  assert.equal(extractWakeRequest('炒熟小白教练小白下厨', words), '小白下厨')
  assert.deepEqual(parseCommand(extractWakeRequest('鸡丁下锅小白教练下一步', words)), {kind:'next'})
})

import { playbackRequest } from '../src/features/kitchen/voiceCommand.ts'
test('完成说明加翻页指令及朗读打断', () => {
  const words = ['小白教练']
  for(const text of ['我已经切完了请帮我跳到下一步','我切好了，帮我翻到下一页','这一步完成了，进入下一步']) {
    assert.equal(parseCommand(text)?.kind,'next')
    assert.equal(playbackRequest(text,words),text)
  }
  assert.equal(parseCommand('我已经做好了请帮我回到上一步')?.kind,'back')
  assert.equal(parseCommand('我还没切完了请帮我跳到下一步'),null)
  assert.equal(playbackRequest('先切条再切丁小白教练帮我翻到上一页',words),'小白教练帮我翻到上一页')
  assert.equal(playbackRequest('先切条再切丁帮我跳到下一步',words),'帮我跳到下一步')
  assert.equal(playbackRequest('好，切完就进入下一步',words),null)
  assert.equal(playbackRequest('不要帮我跳到下一步',words),null)
  assert.equal(parseCommand('停止朗读')?.kind,'silence')
})
