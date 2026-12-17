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
  let text = input.replace(/[\s，。！、,.!？?]/g, '')
  const wake = [...wakeWords, '小白下厨', '小白教练', '小白'].find(w => text.startsWith(w))
  if (wake) text = text.slice(wake.length)
  // A completed action can precede a command, but never strip negations or questions.
  text = text.replace(/^(?:我|这一步|我这一步)?(?:已经)?(?:把)?[\u4e00-\u9fa5]{0,8}(?:完了|好了|完成了|搞定了)(?:现在|接着|然后)?/u,
    prefix => /不|没|别|取消|怎么|如果|是否|能否|为什么/.test(prefix) ? prefix : '')
  text = text.replace(/^(?:可以|能不能|能|麻烦你|麻烦|请你|请|帮我|给我|带我|切换到|跳转到|进入|跳到|回到|返回到)+/, '')
    .replace(/(?:可以吗|好吗|行吗|好不好|吗|吧|呀|啊|啦)+$/, '')
    .replace(/^(?:订|定|设|设置|设定|开启|开)(?:一个|个)?(?=.+闹钟$)/, '')
    .replace(/的?闹钟$/, '倒计时')
  if (/^(?:(?:翻到|翻至|翻|去|打开)?下[一1]?页|(?:往|向)?下翻(?:[一1]?页)?|翻页)$/.test(text)) return { kind: 'next' } as const
  if (/^(?:(?:翻到|翻至|翻|去|打开|返回)?上[一1]?页|(?:往|向)?上翻(?:[一1]?页)?)$/.test(text)) return { kind: 'back' } as const
  const page = text.match(/^(?:翻到|翻至|打开)?第([一二三四五六七八九十0-9]+)页$/)
  if (page) return { kind: 'step', index: numberOf(page[1]) - 1 } as const
  if (/^(下一步|下一部|下一个步骤|继续下一步|继续)$/.test(text)) return { kind: 'next' } as const
  if (/^(上一步|上一部|上一个步骤|返回上一步|返回|退一步)$/.test(text)) return { kind: 'back' } as const
  if (/^(?:停止朗读|别说了|停一下|先停一下|暂停朗读|停止说话|打住)$/.test(text)) return { kind: 'silence' } as const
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


// Discard narration before the last complete wake phrase, not the user's follow-up.
export function extractWakeRequest(input: string, words: string[]) {
  const text = input.replace(/\s/g, '').replace(/小白教练|小白教炼|小白教链/g, '小白教练')
  const index = Math.max(...words.map(word => text.lastIndexOf(word)))
  return index < 0 ? null : text.slice(index)
}

// During playback only accept a wake phrase or a complete, explicit control command.
// Never feed arbitrary speaker audio back into the assistant.
export function playbackRequest(input: string, words: string[]) {
  const wake = extractWakeRequest(input, words)
  if (wake) return wake
  const command = parseCommand(input, words)
  if (command && !['read','start'].includes(command.kind) && !/^(继续|返回)$/.test(input)) return input
  const tail = input.match(/(?:请帮我|帮我|麻烦你|给我)(?:跳转到|跳到|翻到|切换到|进入|回到)?[上下]一[页步部](?:可以吗|吧)?$/)?.[0]
  return tail && !/不|没|别|禁止/.test(input) ? tail : null
}
