import assert from 'node:assert/strict'
import test from 'node:test'
import { parseVttSubtitles, parseJsonSubtitles } from '../server-dist/server/importer.js'
import { timedDraftClips } from '../server-dist/server/video-timeline.js'

test('VTT keeps normal Chinese instructions and short actions but drops spam', () => {
  const { segments } = parseVttSubtitles([
    'WEBVTT', '',
    '00:00:00.000 --> 00:00:03.320', '先把番茄洗干净，切成小块。', '',
    '00:00:04.100 --> 00:00:11.520', '接着把鸡蛋打散，倒进锅中炒熟，凝固后盛出来。', '',
    '00:00:12.040 --> 00:00:16.900', '出锅', '',
    '00:00:17.000 --> 00:00:18.000', '哈哈哈哈', '',
    '00:00:18.000 --> 00:00:19.000', '看这里呀呀呀呀呀呀',
  ].join('\r\n'))
  assert.deepEqual(segments.map(s => [s.startSeconds, s.endSeconds]), [[0, 3.32], [4.1, 11.52], [12.04, 16.9]])
})

test('Bilibili subtitle times are seconds, JSON3 times are milliseconds', () => {
  const body = [{ from: 4.1, to: 7.68, content: '鸡蛋打散炒熟' }]
  const events = [{ tStartMs: 4100, dDurationMs: 3580, segs: [{ utf8: body[0].content }] }]
  for (const payload of [{ body }, { events }]) {
    assert.deepEqual(parseJsonSubtitles(JSON.stringify(payload)).segments, [
      { startSeconds: 4.1, endSeconds: 7.68, text: body[0].content },
    ])
  }
})

test('local draft ignores the introduction, preserves order and clamps overlapping captions', () => {
  const source = { timelineChapters: [], durationSeconds: 12, transcriptSegments: [
    { startSeconds: 0, endSeconds: 3, text: '今天教你做土豆切丝' },
    { startSeconds: 8, endSeconds: 13, text: '下锅翻炒' },
    { startSeconds: 4, endSeconds: 8.2, text: '土豆切丝' },
  ] }
  assert.deepEqual(timedDraftClips(source), [
    { startSeconds: 4, endSeconds: 8.2, text: '土豆切丝' },
    { startSeconds: 8.2, endSeconds: 12, text: '下锅翻炒' },
  ])
  assert.deepEqual(timedDraftClips({ timelineChapters: [], transcriptSegments: [] }), [])
})
