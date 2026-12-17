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

test('matches split ingredient and action cues without assigning an introduction', () => {
  const steps = [{title:'切配菜',instruction:'胡萝卜和黄瓜切丁'}, {title:'滑油鸡丁',instruction:'下锅滑熟'}, {title:'炒香底料',instruction:'葱蒜炒香'}]
  const transcriptSegments = ['今天做黄瓜和胡萝卜','先准备工具','胡萝卜和黄瓜','切成小丁','鸡丁下锅','用筷子拨散','加入葱花蒜末炒香'].map((text,i)=>({text,startSeconds:i*2,endSeconds:i*2+2}))
  const clips = matchVideoTimeline(steps,{transcriptSegments,timelineChapters:[]})
  assert.deepEqual(clips.map(c=>c?.startSeconds),[4,8,12])
})

test('cue indexes resolve to source times and reject overlapping or invented indexes', async () => {
  const {cueRange} = await import('../server-dist/server/video-timeline.js')
  assert.deepEqual(cueRange(segments,1,2,0),{startSeconds:4.1,endSeconds:11.52})
  for (const [a,b] of [[0,1],[2,1],[1,9],[1.2,3]]) assert.equal(cueRange(segments,a,b,0),undefined)
})

test('Bilibili playback cache separates parts and rejects unrelated origins', async () => {
  const {playbackKey} = await import('../server-dist/server/playback.js')
  const url = new URL('https://upos.bilivideo.com/file')
  const ref = 'https://www.bilibili.com/video/BV1zZAAerEJ3/?p=2'
  assert.equal(playbackKey(url,ref),'BV1zZAAerEJ3-2')
  assert.equal(playbackKey(url,ref.replace('www.bilibili.com','example.com')),undefined)
  assert.equal(playbackKey(url,ref+'bad'),undefined)
})
