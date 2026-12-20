import assert from 'node:assert/strict'
import { numberedJump, parseCommand } from '../src/features/kitchen/voiceCommand.ts'

for (const [text, expected] of [
  ['还剩几分钟', {kind:'remaining'}],
  ['计时器还剩多少秒', {kind:'remaining'}],
  ['还剩几分钟可以下锅', null],
  ['小白教炼，切到下一布吧', { kind: 'next' }],
  ['请翻到第３步', { kind: 'step', index: 2 }],
  ['你能不能帮我计时一分半', { kind: 'timer', seconds: 90 }],
  ['计时一个半小时', { kind: 'timer', seconds: 5400 }],
  ['给我定个半小时的闹钟', { kind: 'timer', seconds: 1800 }],
  ['帮我设置一个两分半的倒计时', { kind: 'timer', seconds: 150 }],
  ['记时一百二十秒', { kind: 'timer', seconds: 120 }],
  ['半分钟后提醒我', { kind: 'timer', seconds: 30 }],
  ['把计时器暂停一下', { kind: 'pause' }],
  ['还剩多久', { kind: 'remaining' }],
  ['计时三分钟吗？', null],
  ['如果我做好了就下一步', null],
  ['别帮我暂停视频', null],
  ['计时三小时', { kind: 'timer', seconds: 0 }],
  ['继续播放视频', { kind: 'videoPlay' }],
  ['重播本步视频', { kind: 'videoReplay' }],
  ['暂停视频', { kind: 'videoPause' }],
  ['最后一步', { kind: 'last' }],
  ['重新念一遍', { kind: 'read' }],
  ['小白教练，取消计时', { kind: 'cancel' }],
  ['小白教练，计时三分钟', { kind: 'timer', seconds: 180 }],
  ['帮我翻到下一页', { kind: 'next' }],
  ['小白教练，请帮我翻到上一页。', { kind: 'back' }],
  ['往下翻一页', { kind: 'next' }],
  ['翻到第二页', { kind: 'step', index: 1 }],
  ['帮我翻到下一页可以吗？', { kind: 'next' }],
  ['可以帮我订一个三十分钟的闹钟吗', { kind: 'timer', seconds: 1800 }],
  ['帮我定个30秒的闹钟', { kind: 'timer', seconds: 30 }],
  ['取消闹钟', { kind: 'cancel' }],
  ['不要设一个五分钟的闹钟', null],
  ['不要翻到下一页', null],
  ['下一页是什么', null],
  ['小白，帮我计时三分钟', { kind: 'timer', seconds: 180 }],
  ['倒计时两分三十秒', { kind: 'timer', seconds: 150 }],
  ['设置10分钟倒计时', { kind: 'timer', seconds: 600 }],
  ['继续计时', { kind: 'resume' }],
  ['暂停倒计时', { kind: 'pause' }],
  ['小白教练，回到第三步', { kind: 'step', index: 2 }],
  ['下一步', { kind: 'next' }],
  ['返回上一步', { kind: 'back' }],
  ['朗读当前步骤', { kind: 'read' }],
  ['下一步怎么做', null],
  ['不要继续计时', null],
  ['继续炒多久', null],
])
  assert.deepEqual(parseCommand(text), expected, text)

import { extractWakeRequest } from '../src/features/kitchen/voiceCommand.ts'
import test from 'node:test'
test('视频旁白与唤醒词混在同一段时保留用户问题和指令', () => {
  const words = ['小白教练', '小白下厨']
  assert.equal(extractWakeRequest('然后加入胡萝卜，翻炒均匀', words), null)
  assert.equal(extractWakeRequest('然后加入 小白 教练 我该加多少盐', words), '小白教练我该加多少盐')
  assert.equal(extractWakeRequest('炒熟小白教练小白下厨', words), '小白下厨')
  assert.deepEqual(parseCommand(extractWakeRequest('鸡丁下锅小白教练下一步', words)), { kind: 'next' })
})

import { playbackRequest } from '../src/features/kitchen/voiceCommand.ts'

test('跳步容错覆盖手机转写和朗读打断，保留普通提问和否定句', () => {
  for (const [text, index] of [
    ['跳到第七不', 6], ['我想跳到第7步', 6], ['小白教练，帮我跳到第十一布', 10],
    ['第十一不', 10], ['我想跳到第11步', 10], ['跳到第一一步', 10], ['跳到第十一', 10],
  ]) {
    assert.deepEqual(parseCommand(text), {kind: 'step', index}, text)
    assert.ok(playbackRequest(text, ['小白教练']), text)
  }
  for (const text of ['别跳到第七步', '我不想跳到第11步', '第七步怎么做', '我想跳到第七步之前要做什么']) {
    assert.equal(parseCommand(text), null, text)
  }
  assert.equal(numberedJump('第七步'), null)
  assert.equal(parseCommand('帮我跳到第')?.kind, 'clarifyStep')
  assert.equal(numberedJump('跳到第七不')?.index, 6)
})
test('完成说明加翻页指令及朗读打断', () => {
  const words = ['小白教练']
  for (const text of [
    '我已经切完了请帮我跳到下一步',
    '我切好了，帮我翻到下一页',
    '这一步完成了，进入下一步',
  ]) {
    assert.equal(parseCommand(text)?.kind, 'next')
    assert.equal(playbackRequest(text, words), text)
  }
  assert.equal(parseCommand('我已经做好了请帮我回到上一步')?.kind, 'back')
  assert.equal(parseCommand('我还没切完了请帮我跳到下一步'), null)
  assert.equal(playbackRequest('先切条再切丁小白教练帮我翻到上一页', words), '小白教练帮我翻到上一页')
  assert.equal(playbackRequest('先切条再切丁帮我跳到下一步', words), '帮我跳到下一步')
  assert.equal(playbackRequest('好，切完就进入下一步', words), null)
  assert.equal(playbackRequest('不要帮我跳到下一步', words), null)
  assert.equal(parseCommand('停止朗读')?.kind, 'silence')
})

test('暂停时继续计时，明确翻页优先，旁白中的食材不会唤醒', () => {
  assert.equal(parseCommand('继续', [], true)?.kind, 'resume')
  assert.equal(parseCommand('继续下一步', [], true)?.kind, 'next')
  assert.equal(parseCommand('继续', [], false)?.kind, 'next')
  assert.equal(extractWakeRequest('小白菜洗干净', ['小白教练']), null)
  assert.equal(extractWakeRequest('小白，土豆怎么切', ['小白教练']), '小白,土豆怎么切')
})
test('口语、同音字、视频控制与时间单位', () => {
  for (const [text, seconds] of [
    ['计时一个半小时', 5400],
    ['给我定个半小时的闹钟', 1800],
    ['帮我定一个半分钟的闹钟', 30],
    ['计时1.5分钟', 90],
    ['计时一百二十秒', 120],
  ]) {
    assert.deepEqual(parseCommand(text), { kind: 'timer', seconds }, text)
  }
  assert.equal(parseCommand('计时1.2分钟'), null)
  for (const [text, kind] of [
    ['小白教炼，切到下一布吧', 'next'],
    ['暂停视频', 'videoPause'],
    ['继续播放视频', 'videoPlay'],
    ['重播视频', 'videoReplay'],
    ['还剩多久', 'remaining'],
    ['把计时器暂停一下', 'pause'],
    ['取消闹钟', 'cancel'],
    ['跳到最后一步', 'last'],
  ]) {
    assert.equal(parseCommand(text)?.kind, kind, text)
  }
  for (const text of ['不要下一步', '下一步怎么做', '还没做好', '计时三分钟吗'])
    assert.equal(parseCommand(text), null, text)
})

test('翻页口语、同音词和跟做工具', () => {
  for (const phrase of ['给我翻到上一页','麻烦你帮我退回到上一页','小白教练给我翻到上一夜','往前翻一页'])
    assert.deepEqual(parseCommand(phrase),{kind:'back'})
  for (const phrase of ['跳到第3页','帮我跳转到第三页','调到第三夜','请帮我翻到第三页'])
    assert.deepEqual(parseCommand(phrase),{kind:'step',index:2})
  assert.equal(parseCommand('跳到第几页')?.kind,'clarifyStep')
  assert.equal(parseCommand('打开步骤目录')?.kind,'menu')
  assert.equal(parseCommand('重置计时器')?.kind,'reset')
  assert.equal(parseCommand('展开详情')?.kind,'details')
  assert.equal(parseCommand('别给我翻到上一页'),null)
})
test('模型工具调用必须在白名单且参数有效', async () => {
  const {decodeAction,isActionCandidate}=await import('../src/cookingTools.ts')
  assert.deepEqual(decodeAction({tool:'step',page:4},5),{kind:'step',index:3})
  assert.deepEqual(decodeAction({tool:'timer',seconds:90},5),{kind:'timer',seconds:90})
  for(const action of [{tool:'step',page:0},{tool:'step',page:6},{tool:'step',page:1.1},{tool:'timer',seconds:10800},{tool:'delete'},{tool:'constructor'},{tool:'next',extra:true}])
    assert.equal(decodeAction(action,5),null)
  for(const q of ['别给我翻到上一页','我不想跳到第三页','下一步怎么做','如果跳到第四页会怎样']) assert.equal(isActionCandidate(q),false)
})
