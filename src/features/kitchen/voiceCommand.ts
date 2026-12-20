import { maxTimerSeconds, numberValue, timerCommand } from './timerCommand.ts'

function normalizeSpeech(input: string) {
  return input
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/小白教[炼链練]/g, '小白教练')
    .replace(/小白下[橱厨]/g, '小白下厨')
}

function durationSeconds(value: string) {
  const duration = value
    .replace(/半个?小时/g, '30分钟')
    .replace(/(?:半分钟|半分)$/, '30秒')
    .replace(/分(?:钟)?半$/, '分30秒')
    .replace(/个?小时半$/, '小时30分钟')
  const match = duration.match(
    /^(?:([\d零一二两三四五六七八九十百]+)个?小时)?(?:([\d零一二两三四五六七八九十百]+)分(?:钟)?)?(?:([\d零一二两三四五六七八九十百]+)秒(?:钟)?)?$/,
  )
  if (!match || !duration) return null
  const total =
    numberValue(match[1] || '0') * 3600 + numberValue(match[2] || '0') * 60 + numberValue(match[3] || '0')
  return Number.isSafeInteger(total) && total <= maxTimerSeconds ? total : 0
}

// Keep ASR substitutions local to a complete navigation request.
export function numberedJump(input: string) {
  const text = normalizeSpeech(input).replace(/[，。！、,.!？?：:]/g, '')
  const request = text.match(
    /^(?:小白(?:教练|下厨)?)?(?:我想要?|我要|我想让你|请你?|能不能|可以|麻烦你?|帮我|给我|直接|现在)*(?:跳转到|跳到|调到|跳至|切换到|切到|转到|回到|返回到|翻到|翻至|进入|打开)(第|地)?([0-9零一二两三四五六七八九十]+)(步骤|步|部|布|不|页)?(?:吧|啊|谢谢|好吗|可以吗)?$/,
  )
  if (!request || (!request[1] && !request[3])) return null
  const digits = request[2].replace(/[零一二三四五六七八九]/g, digit => String(numberValue(digit)))
  const step = numberValue(digits.includes('十') ? request[2] : digits)
  return Number.isSafeInteger(step) ? { kind: 'step', index: step - 1 } as const : null
}

export function parseCommand(input: string, wakeWords: string[] = [], paused = false) {
  let text = normalizeSpeech(input)
    .replace(/(\d+)\.5分钟/g, '$1分30秒')
    .replace(/(\d+)\.5小时/g, '$1小时30分钟')
  if (/\d[.,:]\d/.test(text)) return null
  text = text.replace(/[，。！、,.!？?：:]/g, '')
  const names = [...wakeWords, '小白下厨', '小白教练', '小白']
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  const wake = names.find((w) => text.startsWith(w))
  if (wake) text = text.slice(wake.length)
  text = text.replace(/([上下第零一两二三四五六七八九十0-9])(?:夜|叶|业|頁)(?=了|吧|吗|谢谢|可以吗|$)/g, '$1页')
    .replace(/^(?:你能不能|你能|可不可以|劳驾|帮忙|请|麻烦你|麻烦|给我|帮我|直接|现在|一下子|再帮我|把我|带我|让他|让你|能不能|可以)+(?=翻|跳|退|切|回|转|去|往|上|下|第)/,'')
    .replace(/^(?:退回到|退回|回退到|退到|切换至|跳回到|跳回|翻回到|翻回|翻一下到|翻去|转至|调到|跳去)(?=[上下第])/,'翻到')
    .replace(/^(?:往|向)([前后])翻(?:一|1)?页$/,(_,dir)=>dir==='前'?'上一页':'下一页')
  if (/^(?:翻到|跳到|跳转到|切到)?第几(?:页|步)$/.test(text)) return {kind:'clarifyStep'} as const
  const jump = numberedJump(text)
  if (jump) return jump
  if (/^(?:我想|我要|请|帮我|给我|直接)*(?:跳到|跳转到|切到|转到|翻到)第(?:[0-9零一二两三四五六七八九十]+|几)?(?:步|部|布|不)?$/.test(text))
    return { kind: 'clarifyStep' } as const
  if (
    /^(?:倒?计时|定时|下[一1]步|上[一1]步|继续计时|取消计时).*(?:吗|么|呢)$/.test(text) &&
    !/可以吗|好吗|行吗/.test(text)
  )
    return null
  text = text.replace(/^(?:嗯|好嘞|好的|那个|现在|来吧)+/, '')
  text = text
    .replace(/^你(?=可以|能不能|能帮我|可不可以)/, '')
    .replace(/([一两二12])个半小时/g, '$1小时30分钟')
  // A completed action can precede a command, but never strip negations or questions.
  text = text.replace(
    /^(?:我|这一步|我这一步)?(?:已经)?(?:把)?[\u4e00-\u9fa5]{0,8}(?:完了|好了|完成了|搞定了)(?:现在|接着|然后)?/u,
    (prefix) => (/不|没|别|取消|怎么|如果|是否|能否|为什么/.test(prefix) ? prefix : ''),
  )
  text = text
    .replace(
      /^(?:可以|能不能|能|麻烦你|可不可以|帮忙|咱们|让我们|切到|转到|跳至|回去|往回到|麻烦|请你|请|帮我|给我|带我|切换到|跳转到|进入|跳到|回到|返回到)+/,
      '',
    )
    .replace(/(?:可以吗|好吗|行吗|好不好|一下|谢谢|行不行|吗|吧|呀|啊|啦|了)+$/, '')
    .replace(/^(?:订|定|设|设置|设定|开启|开)(?:一个|个)?(?=.+闹钟$)/, '')
    .replace(/的?闹钟$/, '倒计时')
  if (/^(打开|查看|显示)?(步骤目录|目录|步骤列表)$/.test(text)) return {kind:'menu'} as const
  if (/^(展开|打开|查看|显示)(本步|步骤)?(详情|详解|注意事项)$/.test(text)) return {kind:'details'} as const
  if (/^(查看|打开|显示|看看)(本步|这一步)?(食材|用料|配料)$/.test(text)) return {kind:'ingredients'} as const
  if (/^(重置|重新开始)(计时器?|倒计时)$/.test(text)) return {kind:'reset'} as const
  if (/^(收起|关闭)(详情|面板|小白教练|目录)?$/.test(text)) return {kind:'close'} as const
  if (paused && /^(继续|恢复)$/.test(text)) return { kind: 'resume' } as const
  if (/^(?:停|先停|停止朗读|别说|不读|别读|别念|停止播报|暂停播报|安静|闭嘴)$/.test(text))
    return { kind: 'silence' } as const
  if (/^(?:暂停|停止|停下)(?:播放)?(?:这个|本步)?(?:视频|片段)$/.test(text))
    return { kind: 'videoPause' } as const
  if (/^(?:播放|继续播放|继续|恢复播放)(?:这个|本步)?(?:视频|片段)$/.test(text))
    return { kind: 'videoPlay' } as const
  if (/^(?:重播|重新播放|再放一遍)(?:这个|本步)?(?:视频|片段)$/.test(text))
    return { kind: 'videoReplay' } as const
  if (/^(?:(?:倒计时|计时器?|闹钟)?(?:还剩下?|还有|剩下?)(?:多久|多长时间|多少时间|(?:多少|几)(?:分钟?|秒钟?|小时))|还要等多久)$/.test(text))
    return { kind: 'remaining' } as const
  if (/^(?:从头开始|第一步|重新开始第一步)$/.test(text)) return { kind: 'step', index: 0 } as const
  if (/^最后一(?:步|页)$/.test(text)) return { kind: 'last' } as const
  text = text
    .replace(
      /^把(计时器?|倒计时|闹钟)(先)?(暂停|取消|停掉|继续|恢复|关掉)$/,
      (_, target, _first, action) => action + target,
    )
    .replace(/^先(?=暂停|停止|取消|继续)/, '')
    .replace(/^(关掉|停掉|清除)(?=闹钟|计时|倒计时)/, '取消')
    .replace(/闹钟$/, '倒计时')
    .replace(/^([上下])[一1]([部布不页步])$/, (_, dir, unit) => dir + '一' + (unit === '页' ? '页' : '步'))
  if (/^(?:(?:翻到|翻至|翻|去|打开)?下[一1]?页|(?:往|向)?下翻(?:[一1]?页)?|翻页)$/.test(text))
    return { kind: 'next' } as const
  if (/^(?:(?:翻到|翻至|翻|去|打开|返回)?上[一1]?页|(?:往|向)?上翻(?:[一1]?页)?)$/.test(text))
    return { kind: 'back' } as const
  const page = text.match(/^(?:翻到|翻至|打开)?第([一二三四五六七八九十0-9]+)页$/)
  if (page) return { kind: 'step', index: numberValue(page[1]) - 1 } as const
  if (
    /^(下一步|下一部|下步|下一个步骤|继续下一步|继续|往后翻一页|下一步操作|接着下一步|开始下一步|下一步走)$/.test(
      text,
    )
  )
    return { kind: 'next' } as const
  if (/^(上一步|上一部|上步|往前翻一页|前一步|上一个步骤|返回上一步|返回|退一步)$/.test(text))
    return { kind: 'back' } as const
  if (/^(?:暂停朗读|停止说话|打住)$/.test(text)) return { kind: 'silence' } as const
  if (
    /^(?:把)?(?:当前步骤|这一步|刚才那一步)?(?:再|重新)?(?:念|读|说|讲|朗读|重复|播报)(?:一遍|一次|这一步|当前步骤)?$/.test(
      text,
    )
  )
    return { kind: 'read' } as const
  if (/^(重复|朗读|再读一遍|再说一遍|再讲一遍|重播|读一下)(当前步骤|这一步|本步骤|一遍)?$/.test(text))
    return { kind: 'read' } as const
  if (/^取消(计时器?|倒计时)$/.test(text)) return { kind: 'cancel' } as const
  if (/^(暂停|停止)(一下)?(计时器?|倒计时)?$/.test(text)) return { kind: 'pause' } as const
  if (/^(继续|恢复)(计时器?|倒计时)$/.test(text)) return { kind: 'resume' } as const
  if (/^(开始|启动)?(计时器?|倒计时)$/.test(text)) return { kind: 'start' } as const
  const step = text.match(/^(?:翻到|翻至|打开)?第([\d一二两三四五六七八九十]+)(?:步|部|布|不|步骤)$/)
  if (step) return { kind: 'step', index: numberValue(step[1]) - 1 } as const
  const normalized = text
    .replace(/^(?:设置|设定|设|定|订|来|开|开启|开始|启动)(?:一?个)?/, '')
    .replace(/^(?:记时|及时|计十|计事|计实)(?=[0-9零一二两三四五六七八九十半])/, '计时')
  const timed = timerCommand(normalized, 0)
  if (typeof timed === 'number' || timed === 'invalid')
    return { kind: 'timer', seconds: timed === 'invalid' ? 0 : timed } as const
  const request = normalized.match(
    /^(倒计时|计时器?|定时)?(?:为|一?个)?(.+?)(?:的)?(倒计时|计时器?|定时|后提醒我|以后提醒我|后叫我)?$/,
  )
  if (!request || !(request[1] || request[3] || (normalized !== text && /^(设置|设定|定|订|设)/.test(text))))
    return null
  const seconds = durationSeconds(request[2])
  return seconds === null ? null : ({ kind: 'timer', seconds } as const)
}

// Discard narration before the last complete wake phrase, not the user's follow-up.
export function extractWakeRequest(input: string, words: string[]) {
  const text = normalizeSpeech(input)
  const index = Math.max(...words.map((word) => text.lastIndexOf(word)))
  if (index >= 0) return text.slice(index)
  return /^小白(?!菜|糖|酒|醋|粉|兔|鱼|虾|碗|勺|锅)/.test(text) ? text : null
}

// During playback only accept a wake phrase or a complete, explicit control command.
// Never feed arbitrary speaker audio back into the assistant.
export function playbackRequest(input: string, words: string[]) {
  const wake = extractWakeRequest(input, words)
  if (wake) return wake
  const command = parseCommand(input, words)
  if (
    command &&
    !['read', 'start'].includes(command.kind) &&
    !/^(继续|返回)[。！!，,]*$/.test(normalizeSpeech(input))
  )
    return input
  const tail = input.match(
    /(?:请帮我|帮我|麻烦你|给我)(?:跳转到|跳到|翻到|切换到|进入|回到)?[上下]一[页步部](?:可以吗|吧)?$/,
  )?.[0]
  return tail && !/不|没|别|禁止/.test(input) ? tail : null
}
