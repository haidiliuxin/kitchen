export const maxTimerSeconds = 179 * 60 + 59

export function numberValue(value: string): number {
  if (/^\d+$/.test(value)) return Number(value)
  const digits = '零一二三四五六七八九'
  const text = value.replace(/两/g, '二')
  const hundreds = text.match(/^([一二])百(?:零?(.+))?$/)
  if (hundreds && !hundreds[2]?.includes('百')) {
    const rest = hundreds[2] || '零'
    return digits.indexOf(hundreds[1]) * 100 + numberValue(rest)
  }
  if (text.length === 1 && digits.includes(text)) return digits.indexOf(text)
  const tens = text.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/)
  if (!tens) return NaN
  return digits.indexOf(tens[1] || '一') * 10 + digits.indexOf(tens[2] || '零')
}

export function timerCommand(text: string, defaultSeconds: number) {
  const command = text
    .replace(/[\s，。！、,!]/g, '')
    .replace(/^(?:请)?(?:帮我)?/, '')
    .replace(/(计时\d+)$/, '$1分钟')
  if (!command.includes('计时')) return null
  if (/^(暂停|停止|取消|继续|恢复)倒?计时$/.test(command)) {
    if (command.startsWith('暂停')) return 'pause'
    return /^(继续|恢复)/.test(command) ? 'resume' : 'cancel'
  }
  if (/^(开始|启动)?倒?计时$/.test(command)) return defaultSeconds
  const duration = command.match(
    /^(?:开始|启动)?倒?计时(?:([\d零一二两三四五六七八九十百]+)分(?:钟)?)?(?:([\d零一二两三四五六七八九十百]+)秒(?:钟)?)?$/,
  )
  if (!duration) return null
  const seconds = numberValue(duration[1] || '0') * 60 + numberValue(duration[2] || '0')
  return seconds > 0 && seconds <= maxTimerSeconds ? seconds : 'invalid'
}
