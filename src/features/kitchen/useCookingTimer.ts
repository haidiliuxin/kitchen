import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { PrepPlan, MissingIngredient } from '../../types.js'
import { maxTimerSeconds } from './timerCommand.js'

const storageKey = 'kitchen-helper:cooking-timer'
const notificationId = 34201
const channelId = 'kitchen-timer'
const android = Capacitor.getPlatform() === 'android'

type ReturnPoint = {
  recipeId: string
  title: string
  stepIndex: number
  plan?: PrepPlan
  missing?: MissingIngredient[]
}
type CookingTimer = { target?: ReturnPoint; label: string; durationMs?: number; alarmId: number } & (
  | { state: 'running'; endsAt: number; nativeScheduled: boolean }
  | { state: 'paused'; remainingMs: number }
  | { state: 'finished' }
)

function readTimers(): CookingTimer[] {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || 'null')
    // Previous releases stored one timer with a fixed notification ID.
    return (Array.isArray(raw) ? raw : [raw])
      .filter(item => item && typeof item.label === 'string' && (
        item.state === 'finished' ||
        (item.state === 'running' && Number.isFinite(item.endsAt)) ||
        (item.state === 'paused' && Number.isFinite(item.remainingMs))
      ))
      .map(item => ({...item, alarmId: item.alarmId ?? notificationId}))
  } catch {
    return []
  }
}

function secondsLeft(timer: CookingTimer | undefined, now: number) {
  const ms = timer?.state === 'running' ? timer.endsAt - now :
    timer?.state === 'paused' ? timer.remainingMs : 0
  return Math.max(0, Math.ceil(ms / 1000))
}

function playAlarm(audio: AudioContext | null) {
  if (audio?.state !== 'running') return
  for (let index = 0; index < 3; index += 1) {
    const start = audio.currentTime + index * 0.27
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.frequency.value = 880
    gain.gain.setValueAtTime(0.22, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.17)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start(start)
    oscillator.stop(start + 0.18)
    oscillator.onended = () => {
      oscillator.disconnect()
      gain.disconnect()
    }
  }
}

export function useCookingTimer(onFinished: (label: string) => void, position?: ReturnPoint) {
  const [timers, setTimers] = useState(readTimers)
  const [now, setNow] = useState(Date.now)
  const [lockScreenMessage, setLockScreenMessage] = useState('')
  const current = useRef(timers)
  const audio = useRef<AudioContext | null>(null)
  const notificationQueue = useRef(Promise.resolve())
  const timer = timers.find(item => item.target?.recipeId === position?.recipeId) ??
    timers.find(item => !item.target)
  const alarmId = timer?.alarmId ?? Math.max(notificationId - 1, ...timers.map(t => t.alarmId)) + 1
  const lookup = (id = alarmId) => current.current.find(item => item.alarmId === id)

  const persist = (items: CookingTimer[]) => {
    current.current = items
    setTimers(items)
    try {
      if (items.length) localStorage.setItem(storageKey, JSON.stringify(items.length === 1 ? items[0] : items))
      else localStorage.removeItem(storageKey)
    } catch {
      // Keep the active timers usable even if storage is unavailable.
    }
  }

  const save = (next: CookingTimer) => {
    const items = current.current
    persist(lookup(next.alarmId) ? items.map(item => item.alarmId === next.alarmId ? next : item) : [...items, next])
  }

  const rememberStep = useEffectEvent(() => {
    const active = lookup()
    if (position && active && active.target?.stepIndex !== position.stepIndex) {
      save({...active, target: {...active.target, ...position}})
    }
  })
  useEffect(() => {rememberStep()}, [position?.recipeId, position?.stepIndex])

  const unlockAudio = () => {
    try {
      if (!audio.current && typeof AudioContext !== 'undefined') audio.current = new AudioContext()
      void audio.current?.resume().catch(() => undefined)
    } catch {
      // The timer still has a visual completion state.
    }
  }

  const syncAlarm = (endsAt?: number, requestPermission = false, id = alarmId) => {
    if (!android) return
    notificationQueue.current = notificationQueue.current.then(async () => {
      const matches = () => {
        const item = lookup(id)
        return item?.state === 'running' && item.endsAt === endsAt
      }
      if (endsAt === undefined && lookup(id)?.state === 'running') return
      if (endsAt !== undefined && !matches()) return
      await LocalNotifications.cancel({ notifications: [{ id }] })
      if (endsAt === undefined) return

      let permission = (await LocalNotifications.checkPermissions()).display
      if (requestPermission && (permission === 'prompt' || permission === 'prompt-with-rationale')) {
        permission = (await LocalNotifications.requestPermissions()).display
      }
      if (!matches()) return
      if (permission !== 'granted') {
        setLockScreenMessage('通知权限未开启。请保持 App 在前台，或开启锁屏提醒。')
        return
      }
      if ((await LocalNotifications.checkExactNotificationSetting()).exact_alarm !== 'granted') {
        if (matches()) setLockScreenMessage('精确闹钟未开启。请保持 App 在前台，或开启锁屏提醒。')
        return
      }

      await LocalNotifications.createChannel({ id: channelId, name: '厨房计时', importance: 5, vibration: true })
      if (!matches() || endsAt <= Date.now()) return
      const item = lookup(id)!
      const label = item.target ? item.target.title + ' · ' + item.label : item.label
      await LocalNotifications.schedule({ notifications: [{
        id,
        title: '小白下厨 · 时间到',
        body: label,
        channelId,
        schedule: { at: new Date(endsAt), allowWhileIdle: true },
        isExactMandatory: true,
      }] })

      const active = lookup(id)
      if (active?.state === 'running' && active.endsAt === endsAt) {
        save({ ...active, nativeScheduled: true })
        setLockScreenMessage('')
      } else if (active?.state !== 'finished') {
        await LocalNotifications.cancel({ notifications: [{ id }] })
      }
    }).catch(() => {
      const failed = lookup(id)
      if (failed?.state === 'running' && failed.endsAt === endsAt) {
        setLockScreenMessage('系统提醒设置失败。请保持 App 在前台。')
      }
    })
  }

  const activate = (remainingMs: number, label: string, durationMs = remainingMs, target = position) => {
    unlockAudio()
    const startedAt = Date.now()
    const endsAt = startedAt + remainingMs
    save({ state: 'running', alarmId, target, label, durationMs, endsAt, nativeScheduled: false })
    setNow(startedAt)
    setLockScreenMessage('')
    syncAlarm(endsAt, true)
  }

  const start = (seconds: number, label: string) => {
    if (Number.isInteger(seconds) && seconds > 0 && seconds <= maxTimerSeconds) activate(seconds * 1000, label)
  }

  const pause = () => {
    const active = lookup()
    if (active?.state !== 'running') return
    const remainingMs = active.endsAt - Date.now()
    if (remainingMs <= 0) return
    save({ state: 'paused', alarmId, target:active.target, label: active.label, durationMs: active.durationMs, remainingMs })
    setLockScreenMessage('')
    syncAlarm()
  }

  const resume = () => {
    const paused = lookup()
    if (paused?.state === 'paused') activate(paused.remainingMs, paused.label, paused.durationMs, paused.target)
  }

  const reset = () => {
    const active = lookup()
    if (!active || active.state === 'finished') return
    const remainingMs = active.durationMs ?? 60000
    save({ state: 'paused', alarmId, target:active.target, label: active.label, durationMs: remainingMs, remainingMs })
    setLockScreenMessage('')
    syncAlarm()
  }

  const dismiss = (id: number) => {
    persist(current.current.filter(item => item.alarmId !== id))
    setLockScreenMessage('')
    syncAlarm(undefined, false, id)
  }
  const cancel = () => dismiss(alarmId)
  const cancelAll = () => {
    for (const item of current.current) dismiss(item.alarmId)
  }

  const enableLockScreen = async () => {
    try {
      const permission = (await LocalNotifications.requestPermissions()).display
      if (permission !== 'granted') {
        setLockScreenMessage('请在系统设置中允许小白下厨发送通知。')
        return
      }
      if ((await LocalNotifications.checkExactNotificationSetting()).exact_alarm !== 'granted') {
        await LocalNotifications.changeExactNotificationSetting()
      }
      const active = lookup()
      if (active?.state === 'running' && !active.nativeScheduled) syncAlarm(active.endsAt)
    } catch {
      setLockScreenMessage('无法打开系统提醒设置。')
    }
  }

  const refresh = useEffectEvent(() => {
    const latest = Date.now()
    setNow(latest)
    for (const active of current.current) {
      if (active.state !== 'running' || latest < active.endsAt) continue
      save({ state:'finished', alarmId:active.alarmId, target:active.target, label:active.label })
      if (!active.nativeScheduled) playAlarm(audio.current)
      onFinished(active.target ? active.target.title + ' · ' + active.label : active.label)
    }
  })

  const rescheduleIfNeeded = useEffectEvent(() => {
    refresh()
    for (const active of current.current) {
      if (android && active.state === 'running' && !active.nativeScheduled) {
        syncAlarm(active.endsAt, false, active.alarmId)
      }
    }
  })

  const running = timers.some(item => item.state === 'running')
  useEffect(() => {
    if (!running) return
    const tick = () => refresh()
    const initial = window.setTimeout(tick, 0)
    const interval = window.setInterval(tick, 200)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(interval)
    }
  }, [running])

  useEffect(() => {
    const handleVisible = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', handleVisible)
    let removed = false
    let listener: PluginListenerHandle | undefined
    if (android) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) rescheduleIfNeeded()
      }).then((handle) => {
        if (removed) void handle.remove()
        else listener = handle
      }).catch(() => undefined)
    }
    const initial = window.setTimeout(() => rescheduleIfNeeded(), 0)
    return () => {
      removed = true
      window.clearTimeout(initial)
      void listener?.remove()
      document.removeEventListener('visibilitychange', handleVisible)
    }
  }, [])

  const reminders = timers.flatMap(item => {
    if (!item.target || item.target.recipeId === position?.recipeId) return []
    return [{...item, target:item.target, secondsLeft:secondsLeft(item, now)}]
  })
  return {
    reminders, dismiss, cancelAll,
    state: timer?.state ?? 'idle',
    target:timer?.target,
    label: timer?.label,
    secondsLeft: secondsLeft(timer, now),
    lockScreenMessage,
    start,
    pause,
    resume,
    reset,
    cancel,
    enableLockScreen,
    prepareAudio: unlockAudio,
  }
}

export type CookingTimerControls = ReturnType<typeof useCookingTimer>
