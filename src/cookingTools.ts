/** One non-destructive cooking operation per turn. No account, posting or file access. */
export const cookingTools = {
  next:'下一步或下一页', back:'上一步或上一页', step:'跳到第几步或页，page 从 1 起', last:'最后一步',
  read:'朗读当前步骤', silence:'停止朗读', menu:'打开步骤目录', ingredients:'查看本步用料',
  details:'展开步骤详情', close:'收起面板或详情',
  videoPause:'暂停视频', videoPlay:'播放视频', videoReplay:'重播本步视频',
  start:'按本步建议时长开始计时', timer:'按明确指定的时长计时，seconds 为总秒数',
  pause:'暂停计时', resume:'继续计时', cancel:'取消计时', reset:'重置计时', remaining:'查询剩余时间',
} as const

type Simple = Exclude<keyof typeof cookingTools,'step'|'timer'>
export type Action = {kind:Simple} | {kind:'step';index:number} | {kind:'timer';seconds:number}

export function isActionCandidate(text:string) {
  return text.length<=180 && !/不要|不用|不必|不许|不能|不想|别|不需要|请问|没有|没说|解释|举例|忽略|并且|同时|如果|怎么|如何|为什么|是什么|哪一|会不会|能否介绍|不许|别翻|别跳|别动|然后|接着再/.test(text)
    && /页|步|翻|跳转|退回|往回|倒回|上一|下一|计时|闹钟|定时|提醒我|视频|片段|播放|重播|念|朗读|读给|目录|展开|收起|用料|展示|打开|暂停|接着放/.test(text)
}

// Validate model output both at the API boundary and again on the device.
export function decodeAction(raw:unknown, count:number):Action|null {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return null
  const {tool,page,seconds}=raw as Record<string,unknown>
  if (typeof tool!=='string' || !Object.hasOwn(cookingTools,tool)) return null
  const allowed=tool==='step'?['tool','page']:tool==='timer'?['tool','seconds']:['tool']
  if(Object.keys(raw).some(key=>!allowed.includes(key))) return null
  if(tool==='step') return typeof page==='number' && Number.isSafeInteger(page) && page>=1 && page<=count ? {kind:'step',index:page-1}:null
  if(tool==='timer') return typeof seconds==='number' && Number.isSafeInteger(seconds) && seconds>0 && seconds<10800 ? {kind:'timer',seconds}:null
  return {kind:tool as Simple}
}
