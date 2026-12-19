import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { maxTimerSeconds } from './timerCommand.js'

const storageKey = 'kitchen-helper:cooking-timer'
const notificationId = 34201
const channelId = 'kitchen-timer'
const android = Capacitor.getPlatform() === 'android'

type ReturnPoint = {recipeId:string;title:string;stepIndex:number}
type CookingTimer = { target?:ReturnPoint; label: string; durationMs?: number } & (
  | { state: 'running'; endsAt: number; nativeScheduled: boolean }
  | { state: 'paused'; remainingMs: number }
  | { state: 'finished' }
)

function readTimer(): CookingTimer | null {
  try {
    const raw = localStorage.getItem(storageKey)
    const timer = raw ? JSON.parse(raw) : null
    if (!timer || typeof timer.label !== 'string') return null
    if (timer.state === 'running' && Number.isFinite(timer.endsAt) && timer.endsAt > 0) return timer
    if (timer.state === 'paused' && Number.isFinite(timer.remainingMs) && timer.remainingMs > 0) return timer
    if (timer.state === 'finished') return timer
  } catch {
    // Storage can be unavailable in some browser modes.
  }
  return null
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
  const [timer, setTimer] = useState(readTimer)
  const [now, setNow] = useState(Date.now)
  const [lockScreenMessage, setLockScreenMessage] = useState('')
  const current = useRef(timer)
  const audio = useRef<AudioContext | null>(null)
  const notificationQueue = useRef(Promise.resolve())

  const save = (next: CookingTimer | null) => {
    current.current = next
    setTimer(next)
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next))
      else localStorage.removeItem(storageKey)
    } catch {
      // Keep the active timer usable even if it cannot be persisted.
    }
  }

  const rememberStep = useEffectEvent(() => {
    const active=current.current
    if(position && active?.target?.recipeId===position.recipeId && active.target.stepIndex!==position.stepIndex)
      save({...active,target:position})
  })
  useEffect(()=>{rememberStep()},[position?.recipeId,position?.stepIndex])

  const unlockAudio = () => {
    try {
      if (!audio.current && typeof AudioContext !== 'undefined') audio.current = new AudioContext()
      void audio.current?.resume().catch(() => undefined)
    } catch {
      // The timer still has a visual completion state.
    }
  }

  const syncAlarm = (endsAt?: number, requestPermission = false) => {
    if (!android) return
    notificationQueue.current = notificationQueue.current.then(async () => {
      const matches = () => current.current?.state === 'running' && current.current.endsAt === endsAt
      if (endsAt === undefined && current.current?.state === 'running') return
      if (endsAt !== undefined && !matches()) return
      await LocalNotifications.cancel({ notifications: [{ id: notificationId }] })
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
      const label = current.current!.label
      await LocalNotifications.schedule({ notifications: [{
        id: notificationId,
        title: '小白下厨 · 时间到',
        body: label,
        channelId,
        schedule: { at: new Date(endsAt), allowWhileIdle: true },
        isExactMandatory: true,
      }] })

      const active = current.current
      if (active?.state === 'running' && active.endsAt === endsAt) {
        save({ ...active, nativeScheduled: true })
        setLockScreenMessage('')
      } else if (active?.state !== 'finished') {
        await LocalNotifications.cancel({ notifications: [{ id: notificationId }] })
      }
    }).catch(() => {
      if (current.current?.state === 'running' && current.current.endsAt === endsAt) {
        setLockScreenMessage('系统提醒设置失败。请保持 App 在前台。')
      }
    })
  }

  const activate = (remainingMs: number, label: string, durationMs = remainingMs, target = position) => {
    unlockAudio()
    const startedAt = Date.now()
    const endsAt = startedAt + remainingMs
    save({ state: 'running', target, label, durationMs, endsAt, nativeScheduled: false })
    setNow(startedAt)
    setLockScreenMessage('')
    syncAlarm(endsAt, true)
  }

  const start = (seconds: number, label: string) => {
    if (Number.isInteger(seconds) && seconds > 0 && seconds <= maxTimerSeconds) activate(seconds * 1000, label)
  }

  const pause = () => {
    const active = current.current
    if (active?.state !== 'running') return
    const remainingMs = active.endsAt - Date.now()
    if (remainingMs <= 0) return
    save({ state: 'paused', target:active.target, label: active.label, durationMs: active.durationMs, remainingMs })
    setLockScreenMessage('')
    syncAlarm()
  }

  const resume = () => {
    const paused = current.current
    if (paused?.state === 'paused') activate(paused.remainingMs, paused.label, paused.durationMs, paused.target)
  }

  const reset = () => {
    const active = current.current
    if (!active || active.state === 'finished') return
    const remainingMs = active.durationMs ?? 60000
    save({ state: 'paused', target:active.target, label: active.label, durationMs: remainingMs, remainingMs })
    setLockScreenMessage('')
    syncAlarm()
  }

  const cancel = () => {
    save(null)
    setLockScreenMessage('')
    syncAlarm()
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
      const active = current.current
      if (active?.state === 'running' && !active.nativeScheduled) syncAlarm(active.endsAt)
    } catch {
      setLockScreenMessage('无法打开系统提醒设置。')
    }
  }

  const refresh = useEffectEvent(() => {
    const active = current.current
    if (active?.state !== 'running') return
    const latest = Date.now()
    setNow(latest)
    if (latest < active.endsAt) return

    save({ state: 'finished', target:active.target, label: active.label })
    setLockScreenMessage('')
    if (!active.nativeScheduled) playAlarm(audio.current)
    onFinished(active.label)
  })

  const rescheduleIfNeeded = useEffectEvent(() => {
    refresh()
    const active = current.current
    if (android && active?.state === 'running' && !active.nativeScheduled) syncAlarm(active.endsAt)
  })

  const running = timer?.state === 'running'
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

  const remainingMs = timer?.state === 'running'
    ? Math.max(0, timer.endsAt - now)
    : timer?.state === 'paused' ? timer.remainingMs : 0
  return {
    state: timer?.state ?? 'idle',
    target:timer?.target,
    label: timer?.label,
    secondsLeft: Math.ceil(remainingMs / 1000),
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
