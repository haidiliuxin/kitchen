import { timerCommand } from './timerCommand.ts'
function numberOf(text: string): number {
  if (/^\d+$/.test(text)) return Number(text)
  const digits = '零一二三四五六七八九'
  const value = text.replace(/两/g, '二')
  if (value.length === 1 && digits.includes(value)) return digits.indexOf(value)
  const tens = value.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/)
  return tens ? digits.indexOf(tens[1] || '一') * 10 + digits.indexOf(tens[2]) : NaN
}

export function parseCommand(input: string, wakeWords: string[] = []) {
  let text = input.replace(/[\s，。！、,.!]/g, '')
  const wake = [...wakeWords, '小白下厨', '小白教练', '小白'].find(w => text.startsWith(w))
  if (wake) text = text.slice(wake.length)
  text = text.replace(/^(?:麻烦你|麻烦|请你|请|帮我|给我|切换到|进入|跳到|回到|返回到)+/, '')
    .replace(/[吧呀啊啦]+$/, '')
  if (/^(翻到|翻至|翻|去|打开)?下(一)?页$|^(往|向)下翻(一页)?$|^翻页$/.test(text)) return { kind: 'scroll', direction: 1 } as const
  if (/^(翻到|翻至|翻|去|打开|返回)?上(一)?页$|^(往|向)上翻(一页)?$/.test(text)) return { kind: 'scroll', direction: -1 } as const
  const page = text.match(/^(?:翻到|翻至|打开)?第([一二三四五六七八九十0-9]+)页$/)
  if (page) return { kind: 'page', index: numberOf(page[1]) - 1 } as const
  if (/^(下一步|下一部|下一个步骤|继续下一步|继续)$/.test(text)) return { kind: 'next' } as const
  if (/^(上一步|上一部|上一个步骤|返回上一步|返回|退一步)$/.test(text)) return { kind: 'back' } as const
  if (/^(重复|朗读|再读一遍|再说一遍|再讲一遍|重播|读一下)(当前步骤|这一步|本步骤|一遍)?$/.test(text)) return { kind: 'read' } as const
  if (/^取消(计时器?|倒计时)$/.test(text)) return { kind: 'cancel' } as const
  if (/^(暂停|停止)(一下)?(计时器?|倒计时)?$/.test(text)) return { kind: 'pause' } as const
  if (/^(继续|恢复)(计时器?|倒计时)$/.test(text)) return { kind: 'resume' } as const
  if (/^(开始|启动)?(计时器?|倒计时)$/.test(text)) return { kind: 'start' } as const
  const step = text.match(/^第([\d一二两三四五六七八九十]+)[步部]$/)
  if (step) return { kind: 'step', index: numberOf(step[1]) - 1 } as const
  const timed = timerCommand(text, 0)
  if (typeof timed === 'number' || timed === 'invalid') return { kind: 'timer', seconds: timed === 'invalid' ? 0 : timed } as const
  const duration = text.match(/^(?:开始|设置|设定|启动)?(?:一个)?(倒计时|计时器?|定时)?(?:为)?(?:([\d一二两三四五六七八九十]+)分钟?)?(?:([\d一二两三四五六七八九十]+)秒钟?)?(倒计时|计时|定时|后提醒我)?$/)
  if (!duration || !(duration[1] || duration[4]) || !(duration[2] || duration[3])) return null
  const seconds = numberOf(duration[2] || '0') * 60 + numberOf(duration[3] || '0')
  return { kind: 'timer', seconds } as const
}

