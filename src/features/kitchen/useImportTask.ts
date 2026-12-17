import { useEffect, useEffectEvent, useState } from 'react'
import { importStorageKey, requestImport, type ImportTask } from '../../lib/api.js'
import type { ImportAnalyzeResponse, ImportSourceType } from '../../types.js'

function restoreTask(): ImportTask | null {
  try {
    const item = JSON.parse(localStorage.getItem(importStorageKey()) || 'null')
    if (item && /^[a-f0-9]{32}$/.test(item.id) && typeof item.url === 'string'
      && Number.isFinite(item.startedAt) && ['video', 'document'].includes(item.sourceType)) {
      return { ...item, submitted: item.submitted === true }
    }
  } catch { /* Storage is optional. */ }
  return null
}

export function useImportTask(onSuccess: (result: ImportAnalyzeResponse) => void, onError: (message: string) => void) {
  const [task, setTask] = useState(restoreTask)
  const [message, setMessage] = useState('正在查询导入状态…')
  const [seconds, setSeconds] = useState(0)
  const success = useEffectEvent(onSuccess)
  const fail = useEffectEvent(onError)

  function start(sourceType: ImportSourceType, url: string) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
    const next = { id, url, sourceType, startedAt: Date.now(), submitted: false }
    try { localStorage.setItem(importStorageKey(), JSON.stringify(next)) } catch { /* Remain usable in memory. */ }
    setMessage('正在提交链接…')
    setSeconds(0)
    setTask(next)
  }

  useEffect(() => {
    if (!task) return
    const key = importStorageKey()
    let stopped = false
    let next = task
    let timer: number
    let inFlight: AbortController | undefined
    const clock = window.setInterval(() => setSeconds(Math.max(0, Math.floor((Date.now() - task.startedAt) / 1000))), 1000)
    const finish = () => {
      try { localStorage.removeItem(key) } catch { /* Storage is optional. */ }
      setTask(null)
    }
    const poll = async () => {
      if (stopped || importStorageKey() !== key) return
      const controller = new AbortController()
      inFlight = controller
      const timeout = window.setTimeout(() => controller.abort(), 8000)
      try {
        const state = await requestImport(next, controller.signal)
        if (stopped || importStorageKey() !== key) return
        if (state.status === 'pending') {
          if (!next.submitted) {
            next = { ...next, submitted: true }
            try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Retry with the same id. */ }
          }
          setMessage(state.message)
          timer = window.setTimeout(poll, 1800)
          return
        }
        finish()
        if ('importedRecipes' in state) success(state)
        else fail(state.message)
      } catch (error) {
        if (stopped || importStorageKey() !== key) return
        if (controller.signal.aborted || error instanceof TypeError) {
          // If the POST response was lost, repeat it with the same idempotency key.
          setMessage('与后台的连接中断，正在重连。请检查网络和后端地址，无需重复导入。')
          timer = window.setTimeout(poll, 3000)
          return
        }
        finish()
        fail(error instanceof SyntaxError ? '后台返回内容异常，请检查后端地址和版本。'
          : error instanceof Error ? error.message : '导入失败，请稍后再试。')
      } finally {
        window.clearTimeout(timeout)
      }
    }
    void poll()
    return () => {
      stopped = true
      inFlight?.abort()
      window.clearInterval(clock)
      window.clearTimeout(timer)
    }
  }, [task])

  return { task, message, seconds, start }
}
