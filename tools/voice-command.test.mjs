import assert from 'node:assert/strict'
import { parseCommand } from '../src/features/kitchen/voiceCommand.ts'

for (const [text, expected] of [
  ['小白教练，取消计时', {kind:'cancel'}],
  ['小白教练，计时三分钟', {kind:'timer', seconds:180}],
  ['帮我翻到下一页', {kind:'scroll', direction:1}],
  ['小白教练，请帮我翻到上一页。', {kind:'scroll', direction:-1}],
  ['往下翻一页', {kind:'scroll', direction:1}],
  ['翻到第二页', {kind:'page', index:1}],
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
