import { getConfiguredApiBaseUrl } from '../../lib/api.js'
import { Capacitor, registerPlugin, type PluginListenerHandle, type PermissionState } from '@capacitor/core'
import { TextToSpeech } from '@capacitor-community/text-to-speech'
import type { CSSProperties } from 'react'
import type { Difficulty, Recipe } from '../../types.js'

export type Screen = 'discover' | 'prep' | 'cook' | 'finish'

export type TimeLimit = '全部' | 15 | 20 | 30 | 45

export type ChatMessage = {
  id: string
  role: 'assistant' | 'user'
  text: string
}

export type VoiceStatus = 'loading' | 'idle' | 'listening' | 'unsupported'

export const difficultyOptions: Array<'全部' | Difficulty> = [
  '全部',
  '零失败',
  '轻松进阶',
  '周末进阶',
]

export const timeOptions: TimeLimit[] = ['全部', 15, 20, 30, 45]

export function createMessage(
  role: ChatMessage['role'],
  text: string,
): ChatMessage {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    text,
  }
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} 分钟`
  }

  const hour = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hour} 小时` : `${hour} 小时 ${rest} 分钟`
}

export function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function recipeCardStyle(recipe: Recipe): CSSProperties {
  return {
    background: `linear-gradient(140deg, ${recipe.palette.start}, ${recipe.palette.end})`,
  }
}

export const OfflineSpeech = registerPlugin<{
  checkPermissions(): Promise<{ speechRecognition: PermissionState }>
  requestPermissions(): Promise<{ speechRecognition: PermissionState }>
  playback(options: { active: boolean }): Promise<void>
  start(): Promise<void>
  stop(): Promise<void>
  addListener(event: 'transcript', fn: (data: { text: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'failure', fn: (data: { message: string }) => void): Promise<PluginListenerHandle>
}>('OfflineSpeech')

export const voiceKey = 'kitchen:coach-voice'
let playbackId = 0
let cancelOnline: (() => void) | undefined

async function synthesize(text: string, voice: string, signal: AbortSignal) {
  const response = await fetch(getConfiguredApiBaseUrl() + '/api/voice/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw new Error()
  return response.blob()
}

let context: AudioContext | undefined

async function prepareAudio(blob: Blob) {
  try {
    context ??= new AudioContext()
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    const samples = buffer.getChannelData(0)
    let first = 0
    let last = samples.length - 1
    while (first < last && Math.abs(samples[first]) < 0.002) first++
    while (last > first && Math.abs(samples[last]) < 0.002) last--
    if (first === last) return null
    // Keep quiet consonants and a short breath, without trimming internal pauses.
    const start = Math.max(0, first / buffer.sampleRate - 0.065)
    const end = Math.min(buffer.duration, (last + 1) / buffer.sampleRate + 0.13)
    return { buffer, start, duration: end - start }
  } catch {
    return null
  }
}

async function playPrepared(clip: NonNullable<Awaited<ReturnType<typeof prepareAudio>>>, signal: AbortSignal) {
  if (!context || context.state !== 'running') throw new Error('音频上下文不可用')
  const source = context.createBufferSource()
  source.buffer = clip.buffer
  source.connect(context.destination)
  const stop = () => source.stop()
  try {
    await new Promise<void>(resolve => {
      source.onended = () => resolve()
      source.start(0, clip.start, clip.duration)
      signal.addEventListener('abort', stop, { once: true })
    })
  } finally {
    signal.removeEventListener('abort', stop)
    source.disconnect()
  }
}
async function playOnline(blob: Blob, signal: AbortSignal) {
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  try {
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => { audio.pause(); resolve() }, { once: true })
      audio.onended = () => resolve()
      audio.onerror = () => reject(new Error('播放失败'))
      void audio.play().catch(reject)
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
const android = Capacitor.getPlatform() === 'android'

function playbackStatus(status: string) {
  window.dispatchEvent(new CustomEvent('kitchen-playback', { detail: status }))
}

export async function stopSpeaking() {
  playbackId++
  cancelOnline?.()
  playbackStatus('')
  if (Capacitor.isNativePlatform()) {
    await TextToSpeech.stop().catch(() => undefined)
    if (android) await OfflineSpeech.playback({ active: false }).catch(() => undefined)
  } else {
    window.speechSynthesis?.cancel()
  }
}

function normalizeSpeech(input: string) {
  return input.replace(/[*#_\x60]/g, '').replace(/\n+/g, '。')
    .replace(/。+/g, '。').replace(/℃/g, '摄氏度').replace(/(\d+)\s*ml\b/gi, '$1毫升')
    .replace(/(\d+)\s*g\b/gi, '$1克').trim()
}

export function createSpeechQueue() {
  const id = ++playbackId
  cancelOnline?.()
  const controller = new AbortController()
  const signal = controller.signal
  cancelOnline = () => controller.abort()
  const voice = localStorage.getItem(voiceKey)
  let buffer = ''
  let sentFirst = false
  let started = false
  let failed = false
  let tail = Promise.resolve()
  let prefetchSlot = tail
  const ready = Capacitor.isNativePlatform()
    ? TextToSpeech.stop().catch(() => undefined)
    : Promise.resolve(window.speechSynthesis?.cancel())
  playbackStatus('playing')

  function enqueue(input: string) {
    const text = normalizeSpeech(input)
    if (!text || signal.aborted) return
    // Synthesis overlaps playback; only the playback chain is serialized.
    // Keep only the current sentence and one look-ahead request in flight.
    const audio = voice ? prefetchSlot.then(async () => {
      if (signal.aborted) return null
      try {
        return await synthesize(text, voice, signal)
      } catch {
        if (signal.aborted) return null
        return synthesize(text, voice, signal).catch(() => null)
      }
    }).then(async blob => blob ? { blob, clip: await prepareAudio(blob) } : null) : null
    prefetchSlot = tail
    tail = tail.then(async () => {
      await ready
      if (signal.aborted) return
      if (!started && android) await OfflineSpeech.playback({ active: true })
      started = true
      const prepared = await audio
      if (signal.aborted) return
      if (prepared) {
        try {
          if (prepared.clip && context?.state === 'running') await playPrepared(prepared.clip, signal)
          else await playOnline(prepared.blob, signal)
          return
        } catch {
          if (signal.aborted) return
        }
      }
      if (voice) playbackStatus('fallback')
      if (Capacitor.isNativePlatform()) {
        await TextToSpeech.speak({ text, lang: 'zh-CN', rate: 0.96, pitch: 1.04, volume: 1 })
      } else {
        await new Promise<void>((resolve, reject) => {
          const utterance = new SpeechSynthesisUtterance(text)
          utterance.lang = 'zh-CN'
          utterance.rate = 0.96
          utterance.onend = () => resolve()
          utterance.onerror = () => reject(new Error())
          window.speechSynthesis.speak(utterance)
        })
      }
    }).catch(() => { failed = true })
  }

  return {
    push(delta: string) {
      buffer += delta
      // Start the first sentence early, then preserve prosody across the rest.
      const boundary = buffer.search(/[。！？；\n]/u)
      if (!sentFirst && boundary >= 0) {
        const first = buffer.slice(0, boundary + 1)
        buffer = buffer.slice(boundary + 1)
        if (first.trim()) {
          enqueue(first)
          sentFirst = true
        }
      }
      while (buffer.length > 160) {
        const split = buffer.slice(0, 160).search(/[。！？；，][^。！？；，]*$/u)
        const length = split >= 0 ? split + 1 : 160
        enqueue(buffer.slice(0, length))
        buffer = buffer.slice(length)
        sentFirst = true
      }
    },
    async end(rest = '') {
      enqueue(buffer + rest)
      buffer = ''
      await tail
      if (id !== playbackId) return
      cancelOnline = undefined
      playbackStatus(failed ? 'error' : '')
      if (android) await OfflineSpeech.playback({ active: false }).catch(() => undefined)
    },
  }
}

export async function speak(input: string) {
  if (input.trim()) await createSpeechQueue().end(input)
}