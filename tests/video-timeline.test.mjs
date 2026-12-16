import assert from 'node:assert/strict'
import test from 'node:test'
import { matchVideoTimeline } from '../server-dist/server/video-timeline.js'

const segments = [
  { startSeconds: 0, endSeconds: 3.32, text: '先把番茄洗干净，切成小块' },
  { startSeconds: 4.1, endSeconds: 7.68, text: '接着把鸡蛋打散，倒进锅中炒熟' },
  { startSeconds: 8.44, endSeconds: 11.52, text: '等鸡蛋凝固的时候盛出来' },
  { startSeconds: 12.04, endSeconds: 16.9, text: '番茄炒出汁，最后把鸡蛋和番茄一起翻炒' },
]

test('matches timed narration and leaves an unsupported step unassigned', () => {
  const steps = [
    { title: '番茄切成小块', instruction: '洗干净番茄后切成小块' },
    { title: '鸡蛋打散炒熟', instruction: '把鸡蛋打散，倒进锅中炒熟' },
    { title: '解冻牛排', instruction: '用厨房纸擦干牛排表面的水分' },
    { title: '番茄炒出汁', instruction: '最后把鸡蛋和番茄一起翻炒' },
  ]
  const hints = [{ ...steps[2], action: steps[2].instruction, startSeconds: 8.44, endSeconds: 11.52 }]
  assert.deepEqual(matchVideoTimeline(steps, { transcriptSegments: segments, timelineChapters: [] }, hints), [
    { startSeconds: 0, endSeconds: 3.32 },
    { startSeconds: 4.1, endSeconds: 7.68 },
    undefined,
    { startSeconds: 12.04, endSeconds: 16.9 },
  ])
})

test('uses chronological chapter boundaries and the known end of the video', () => {
  const steps = [
    { title: '土豆切丝', instruction: '把土豆切成丝' },
    { title: '酸辣土豆丝下锅翻炒', instruction: '把土豆丝倒进锅里翻炒' },
  ]
  const timelineChapters = [
    { title: steps[1].title, startSeconds: 60, endSeconds: 150 },
    { title: steps[0].title, startSeconds: 15 },
  ]
  assert.deepEqual(matchVideoTimeline(steps, { transcriptSegments: [], timelineChapters, durationSeconds: 120 }), [
    { startSeconds: 15, endSeconds: 60 },
    { startSeconds: 60, endSeconds: 120 },
  ])
})

test('uses real ranges only and never attaches the same clip to two steps', () => {
  const step = { title: '切番茄成小块', instruction: '把番茄洗干净，切成小块' }
  const hint = { ...step, action: step.instruction, startSeconds: 50, endSeconds: 80 }
  assert.deepEqual(matchVideoTimeline([step], { transcriptSegments: [], timelineChapters: [] }, [hint]), [undefined])
  const clips = matchVideoTimeline([step, step], { transcriptSegments: [segments[0]], timelineChapters: [] })
  assert.equal(clips.filter(Boolean).length, 1)
  assert.deepEqual(clips.find(Boolean), { startSeconds: 0, endSeconds: 3.32 })
})

test('does not use the dish title as evidence for a cooking action', () => {
  const step = { title: '番茄炒出汁', instruction: '把番茄炒出汁，再放回炒好的鸡蛋' }
  const intro = { startSeconds: 4.01, endSeconds: 5.31, text: '番茄炒鸡蛋' }
  assert.deepEqual(matchVideoTimeline([step], { transcriptSegments: [intro], timelineChapters: [] }), [undefined])
  assert.deepEqual(matchVideoTimeline([step], {
    transcriptSegments: [intro, segments[3]],
    timelineChapters: [],
  }), [{ startSeconds: 12.04, endSeconds: 16.9 }])
})
