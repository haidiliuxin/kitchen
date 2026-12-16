import { parseCommand } from './voiceCommand'
import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import {
  askAssistant,
  fetchPrepPlan,
  fetchHistory,
  fetchRecommendations,
  fetchRecipes,
  recordCompletion,
} from '../../lib/api.js'
import {
  getLiveCoachNote,
  getQuickPrompts,
  getWelcomeMessage,
} from '../../lib/assistant.js'
import type { CookingHistoryEntry, Difficulty, MissingIngredient, PrepPlan, Recipe } from '../../types.js'
import {
  createMessage,
  OfflineSpeech,
  stopSpeaking,
  createSpeechQueue,
  speak,
  type ChatMessage,
  type Screen,
  type TimeLimit,
  type VoiceStatus,
} from './shared.js'

const offlineAndroid = Capacitor.getPlatform() === 'android'
type SpeechRecognitionResultLike = {
  0: {
    transcript: string
  }
}

type SpeechRecognitionEventLike = {
  results: ArrayLike<SpeechRecognitionResultLike>
  resultIndex: number
}

type SpeechRecognitionLike = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

const LOCAL_HISTORY_STORAGE_KEY = 'kitchen-helper:history'

function readLocalHistory(): CookingHistoryEntry[] {
  if (typeof window === 'undefined') {
    return []
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_HISTORY_STORAGE_KEY)
    if (!raw) {
      return []
    }

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter(
      (item): item is CookingHistoryEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.recipeId === 'string' &&
        typeof item.finishedAt === 'string',
    )
  } catch {
    return []
  }
}

function mergeHistoryEntries(...groups: CookingHistoryEntry[][]): CookingHistoryEntry[] {
  const map = new Map<string, CookingHistoryEntry>()

  groups.flat().forEach((entry) => {
    map.set(entry.id, entry)
  })

  return [...map.values()].sort((left, right) => right.finishedAt.localeCompare(left.finishedAt))
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
}

export function useKitchenApp() {
  const webRecognitionSupported = Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition)
  const isNativePlatform = Capacitor.isNativePlatform()
  const [screen, setScreen] = useState<Screen>('discover')
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null)
  const [recipesData, setRecipesData] = useState<Recipe[]>([])
  const [recommendations, setRecommendations] = useState<Recipe[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [difficulty, setDifficulty] = useState<'全部' | Difficulty>('全部')
  const [timeLimit, setTimeLimit] = useState<TimeLimit>('全部')
  const [currentStepIndex, setCurrentStepIndex] = useState(0)
  const [assistantInput, setAssistantInput] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [history, setHistory] = useState<CookingHistoryEntry[]>(() => readLocalHistory())
  const [timerLeft, setTimerLeft] = useState(0)
  const [isTimerRunning, setIsTimerRunning] = useState(false)
  const [coachOpen, setCoachOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [timerRun, setTimerRun] = useState(0)
  const [timerDuration, setTimerDuration] = useState(0)
  const [voiceEnabled, setVoiceEnabled] = useState(false)
  const [lastVoiceCommand, setLastVoiceCommand] = useState('')
  const [wakeWords] = useState(['小白下厨', '小白教练'])
  const [isNativeVoiceListening, setIsNativeVoiceListening] = useState(false)
  const [isRecipesLoading, setIsRecipesLoading] = useState(true)
  const [isHistoryLoading, setIsHistoryLoading] = useState(true)
  const [recipesError, setRecipesError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isAssistantLoading, setIsAssistantLoading] = useState(false)
  const [isFinishing, setIsFinishing] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [prepServings, setPrepServings] = useState(2)
  const [prepPlan, setPrepPlan] = useState<PrepPlan | null>(null)
  const [prepMissingIngredients, setPrepMissingIngredients] = useState<MissingIngredient[]>([])
  const [isPrepPlanLoading, setIsPrepPlanLoading] = useState(false)
  const [prepPlanError, setPrepPlanError] = useState<string | null>(null)
  const [prepReloadNonce, setPrepReloadNonce] = useState(0)
  const [recognitionSupported, setRecognitionSupported] = useState(
    isNativePlatform ? true : webRecognitionSupported,
  )
  const [recognitionMode, setRecognitionMode] = useState<'native' | 'web' | 'none'>(
    isNativePlatform ? 'native' : webRecognitionSupported ? 'web' : 'none',
  )

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const nativeRecognitionActiveRef = useRef(false)
  const nativeRecognitionRestartTimerRef = useRef<number | null>(null)
  const lastNativeTranscriptRef = useRef({ text: '', at: 0 })
  const deferredQuery = useDeferredValue(searchQuery)

  const selectedRecipe =
    recipesData.find((recipe) => recipe.id === selectedRecipeId) ?? recipesData[0] ?? null
  const currentStep = selectedRecipe?.steps[currentStepIndex] ?? null
  const quickPrompts = selectedRecipe ? getQuickPrompts(selectedRecipe) : []
  const currentRecipeCompletions = selectedRecipe
    ? history.filter((entry) => entry.recipeId === selectedRecipe.id).length
    : 0

  useEffect(() => {
    if (!selectedRecipe || screen !== 'prep') {
      return
    }

    let cancelled = false

    const loadPrepPlan = async () => {
      setIsPrepPlanLoading(true)
      setPrepPlanError(null)

      try {
        const plan = await fetchPrepPlan(selectedRecipe.id, prepServings, prepMissingIngredients)
        if (cancelled) {
          return
        }

        setPrepPlan(plan)
      } catch (error) {
        if (cancelled) {
          return
        }

        setPrepPlan(null)
        setPrepPlanError(error instanceof Error ? error.message : '备菜计划生成失败，请稍后再试。')
      } finally {
        if (!cancelled) {
          setIsPrepPlanLoading(false)
        }
      }
    }

    void loadPrepPlan()

    return () => {
      cancelled = true
    }
  }, [prepMissingIngredients, prepReloadNonce, prepServings, screen, selectedRecipe])

  useEffect(() => {
    let cancelled = false

    const resolveRecognitionSupport = async () => {
      if (!isNativePlatform) {
        setRecognitionSupported(webRecognitionSupported)
        setRecognitionMode(webRecognitionSupported ? 'web' : 'none')
        return
      }

      if (cancelled) {
        return
      }

      // On some Android devices `available()` is overly conservative.
      // We treat native platforms as supported and surface concrete errors on start.
      setRecognitionSupported(true)
      setRecognitionMode('native')
    }

    void resolveRecognitionSupport()

    return () => {
      cancelled = true
    }
  }, [isNativePlatform, webRecognitionSupported])

  useEffect(() => {
    let cancelled = false

    const loadRecipes = async () => {
      setIsRecipesLoading(true)
      setRecipesError(null)

      try {
        const nextRecipes = await fetchRecipes({
          query: deferredQuery,
          difficulty,
          timeLimit,
        })

        if (cancelled) {
          return
        }

        setRecipesData(nextRecipes)
      } catch (error) {
        if (cancelled) {
          return
        }

        setRecipesData([])
        setRecipesError(
          error instanceof Error ? error.message : '菜谱加载失败，请稍后再试。',
        )
      } finally {
        if (!cancelled) {
          setIsRecipesLoading(false)
        }
      }
    }

    void loadRecipes()

    return () => {
      cancelled = true
    }
  }, [deferredQuery, difficulty, reloadNonce, timeLimit])

  useEffect(() => {
    let cancelled = false

    const loadHistory = async () => {
      setIsHistoryLoading(true)

      try {
        const nextHistory = await fetchHistory()
        if (cancelled) {
          return
        }

        setHistory((previous) => mergeHistoryEntries(nextHistory, previous))
      } catch (error) {
        if (cancelled) {
          return
        }

        setNotice(
          error instanceof Error
            ? error.message
            : '历史记录加载失败，稍后可以再试一次。',
        )
      } finally {
        if (!cancelled) {
          setIsHistoryLoading(false)
        }
      }
    }

    void loadHistory()

    return () => {
      cancelled = true
    }
  }, [reloadNonce])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    try {
      window.localStorage.setItem(LOCAL_HISTORY_STORAGE_KEY, JSON.stringify(history))
    } catch {
      // Ignore storage write failures and keep in-memory state.
    }
  }, [history])

  const startTimer = (seconds: number) => {
    setTimerRun(id => id + 1)
    setTimerDuration(seconds)
    setTimerLeft(seconds)
    setIsTimerRunning(seconds > 0)
  }

  useEffect(() => {
    if (screen !== 'cook') {
      setMenuOpen(false)
      setCoachOpen(false)
      setTimerDuration(0)
      setIsTimerRunning(false)
    }
  }, [screen])

  const remaining = useEffectEvent(() => timerLeft)
  useEffect(() => {
    if (!isTimerRunning || screen !== 'cook') return
    const deadline = Date.now() + remaining() * 1000
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setTimerLeft(left)
      if (!left) {
        window.clearInterval(timer)
        setIsTimerRunning(false)
        setTimerDuration(0)
        navigator.vibrate?.([250, 120, 250])
        setNotice('计时结束，请检查锅里的状态。')
        void speak('时间到啦，看看锅里吧。')
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [isTimerRunning, timerRun, screen])

  const jumpToStep = (nextIndex: number) => {
    if (!selectedRecipe) {
      return
    }

    const safeIndex = Math.max(0, Math.min(nextIndex, selectedRecipe.steps.length - 1))
    setCurrentStepIndex(safeIndex)
    setCoachOpen(false)
    setMenuOpen(false)
  }

  const pendingReply = useRef<AbortController | null>(null)
  useEffect(() => () => {
    pendingReply.current?.abort()
    void stopSpeaking()
  }, [screen, currentStepIndex, selectedRecipe?.id, voiceEnabled])

  const closeCoach = useCallback(() => {
    pendingReply.current?.abort()
    setCoachOpen(false)
    setAssistantInput('')
    void stopSpeaking()
  }, [])

  const openCoach = () => {
    setMenuOpen(false)
    setCoachOpen(true)
    setMessages([])
    setAssistantInput('')
  }

  const submitAssistantQuestion = async (question: string, readAloud = false) => {
    if (!selectedRecipe || !currentStep || !question.trim()) {
      return
    }

    setCoachOpen(true)
    setMenuOpen(false)
    const recipeId = selectedRecipe.id
    const stepIndex = currentStepIndex
    const safeQuestion = question.trim()
    pendingReply.current?.abort()
    const controller = new AbortController()
    pendingReply.current = controller
    const queue = readAloud ? createSpeechQueue() : null
    if (!queue) void stopSpeaking()

    setMessages((previous) => [...previous, createMessage('user', safeQuestion)].slice(-10))
    setIsAssistantLoading(true)

    try {
      const message = createMessage('assistant', '')
      let text = ''
      await askAssistant(recipeId, stepIndex, safeQuestion, delta => {
        if (controller.signal.aborted) return
        text += delta
        const updated = { ...message, text }
        setMessages(previous => [...previous.filter(item => item.id !== message.id), updated].slice(-10))
        queue?.push(delta)
      }, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) return
      const fallback = error instanceof Error ? error.message : 'AI 教练暂时没连上，请稍后再试。'
      setMessages(previous => [...previous, createMessage('assistant', fallback)].slice(-10))
    } finally {
      void queue?.end()
      if (pendingReply.current === controller) setIsAssistantLoading(false)
    }
  }
  const handleVoiceCommand = useEffectEvent((transcript: string): boolean => {
    const command = parseCommand(transcript, wakeWords)
    if (!command || !selectedRecipe || !currentStep) return false
    setLastVoiceCommand(transcript)
    switch (command.kind) {
      case 'scroll': {
        const root = document.scrollingElement ?? document.documentElement
        const limit = Math.max(0, root.scrollHeight - window.innerHeight)
        const distance = Math.max(100, window.innerHeight - 160)
        const top = Math.max(0, Math.min(limit, window.scrollY + command.direction * distance))
        if (Math.abs(top - window.scrollY) < 2) {
          setNotice(command.direction > 0 ? '已经到底了。切换做菜步骤请说“下一步”。' : '已经到顶部了。')
        } else {
          setNotice(null)
          window.scrollTo({ top, behavior: 'smooth' })
        }
        break
      }
      case 'page': {
        if (command.index === 2) { openCoach(); break }
        const page = document.querySelectorAll('.cook-page-section')[1 - command.index]
        if (page) {
          setNotice(null)
          page.scrollIntoView({ block: 'start', behavior: 'smooth' })
        } else setNotice('没有这个页面，请说“第一页”“第二页”或“第三页”。')
        break
      }
      case 'next':
      case 'back':
      case 'step': {
        const index = command.kind === 'step' ? command.index : currentStepIndex + (command.kind === 'next' ? 1 : -1)
        if (!selectedRecipe.steps[index]) setNotice('没有这个步骤，请检查步骤编号。')
        else if (index !== currentStepIndex) jumpToStep(index)
        break
      }
      case 'read':
        void speak(currentStep.title + '。' + currentStep.voiceover)
        break
      case 'cancel':
        startTimer(0)
        break
      case 'pause':
        setIsTimerRunning(false)
        break
      case 'resume':
        if (timerDuration > 0 && timerLeft > 0) setIsTimerRunning(true)
        else setNotice('没有剩余时间，请重新设置计时。')
        break
      case 'start':
      case 'timer': {
        const seconds = command.kind === 'timer' ? command.seconds : currentStep.durationMinutes * 60
        if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 86400) {
          setNotice('请指定 1 秒至 24 小时之间的计时时长。')
          break
        }
        startTimer(seconds)
        break
      }
    }
    return true
  })
  const handleSpokenInput = useEffectEvent(async (transcript: string) => {
    const text = transcript.trim()
    if (!text || screen !== 'cook' || !voiceEnabled) return
    if (handleVoiceCommand(text)) return
    if (coachOpen && /^(退出|关闭|退下|再见|谢谢)(小白教练)?$/.test(text)) {
      closeCoach()
      return
    }
    const wake = wakeWords.find(word => text.startsWith(word))
    let question = text
    if (wake) {
      question = text.slice(wake.length).replace(/^[，。！、,.!\s]+/, '')
      if (!question) {
        openCoach()
        return
      }
    } else if (!coachOpen) {
      return
    }
    setLastVoiceCommand(question)
    void submitAssistantQuestion(question, true)
  })

  useEffect(() => {
    if (!recognitionSupported || recognitionMode !== 'web') {
      return
    }

    const Recognition = (window.SpeechRecognition ?? window.webkitSpeechRecognition)!

    if (!voiceEnabled || screen !== 'cook') {
      recognitionRef.current?.stop()
      recognitionRef.current = null
      return
    }

    let isDisposed = false
    const recognition = new Recognition()
    recognition.lang = 'zh-CN'
    recognition.continuous = true
    recognition.interimResults = false
    recognition.onresult = (event) => {
      const latest = event.results[event.resultIndex]
      const transcript = latest?.[0]?.transcript?.trim()
      if (transcript) {
        handleSpokenInput(transcript)
      }
    }
    recognition.onend = () => {
      if (!isDisposed && voiceEnabled && screen === 'cook') {
        recognition.start()
      }
    }
    recognition.onerror = () => {}

    recognitionRef.current = recognition
    recognition.start()

    return () => {
      isDisposed = true
      recognition.onresult = null
      recognition.onend = null
      recognition.onerror = null
      recognition.stop()
      recognitionRef.current = null
    }
  }, [recognitionMode, recognitionSupported, screen, voiceEnabled])

  useEffect(() => {
    if (offlineAndroid || recognitionMode !== 'native') {
      return
    }

    if (screen !== 'cook') {
      if (nativeRecognitionRestartTimerRef.current !== null) {
        window.clearTimeout(nativeRecognitionRestartTimerRef.current)
        nativeRecognitionRestartTimerRef.current = null
      }

      nativeRecognitionActiveRef.current = false
      setIsNativeVoiceListening(false)
      setVoiceEnabled(false)
      void SpeechRecognition.stop().catch(() => undefined)
      void SpeechRecognition.removeAllListeners().catch(() => undefined)
    }
  }, [recognitionMode, screen])

  useEffect(() => {
    if (offlineAndroid || recognitionMode !== 'native') {
      return
    }

    return () => {
      if (nativeRecognitionRestartTimerRef.current !== null) {
        window.clearTimeout(nativeRecognitionRestartTimerRef.current)
        nativeRecognitionRestartTimerRef.current = null
      }

      nativeRecognitionActiveRef.current = false
      setIsNativeVoiceListening(false)
      void SpeechRecognition.stop().catch(() => undefined)
      void SpeechRecognition.removeAllListeners().catch(() => undefined)
    }
  }, [recognitionMode])

  useEffect(() => {
    if (offlineAndroid || !recognitionSupported || recognitionMode !== 'native') {
      return
    }

    if (!voiceEnabled || screen !== 'cook') {
      if (nativeRecognitionRestartTimerRef.current !== null) {
        window.clearTimeout(nativeRecognitionRestartTimerRef.current)
        nativeRecognitionRestartTimerRef.current = null
      }

      nativeRecognitionActiveRef.current = false
      setIsNativeVoiceListening(false)
      void SpeechRecognition.stop().catch(() => undefined)
      void SpeechRecognition.removeAllListeners().catch(() => undefined)
      return
    }

    let disposed = false

    const clearRestartTimer = () => {
      if (nativeRecognitionRestartTimerRef.current !== null) {
        window.clearTimeout(nativeRecognitionRestartTimerRef.current)
        nativeRecognitionRestartTimerRef.current = null
      }
    }

    const queueRestart = (delayMs = 1200) => {
      if (disposed || !voiceEnabled || screen !== 'cook') {
        return
      }

      clearRestartTimer()
      nativeRecognitionRestartTimerRef.current = window.setTimeout(() => {
        nativeRecognitionRestartTimerRef.current = null
        void startListening()
      }, delayMs)
    }

    const handleNativeMatches = (matches?: string[]) => {
      const transcript = matches?.find((match) => match.trim())?.trim()
      if (!transcript) {
        return
      }

      const now = Date.now()
      const last = lastNativeTranscriptRef.current
      if (last.text === transcript && now - last.at < 1800) {
        return
      }

      lastNativeTranscriptRef.current = { text: transcript, at: now }
      void handleSpokenInput(transcript)
    }

    const startListening = async () => {
      if (disposed || nativeRecognitionActiveRef.current) {
        return
      }

      nativeRecognitionActiveRef.current = true

      try {
        await SpeechRecognition.start({
          language: 'zh-CN',
          maxResults: 3,
          partialResults: true,
          popup: false,
        })
        if (disposed) return
        setIsNativeVoiceListening(true)
        setNotice(null)
      } catch (error) {
        if (disposed) return
        nativeRecognitionActiveRef.current = false
        setIsNativeVoiceListening(false)

        const rawMessage = error instanceof Error ? error.message : String(error)
        const friendlyMessage =
          /not available/i.test(rawMessage)
            ? '当前手机没有可用的系统语音识别服务，请在系统设置中启用语音助手/语音输入。'
            : /permission|insufficient/i.test(rawMessage)
              ? '请在系统设置里允许小白下厨使用麦克风权限。'
              : /busy/i.test(rawMessage)
                ? '系统语音服务正忙，正在自动重试。'
                : rawMessage
                  ? `语音识别启动失败：${rawMessage}`
                  : '语音识别启动失败，正在自动重试。'

        setNotice(friendlyMessage)
        if (!/not available|permission|insufficient/i.test(rawMessage)) {
          queueRestart(/busy/i.test(rawMessage) ? 1800 : 2500)
        } else {
          setVoiceEnabled(false)
        }
      }
    }

    const setupContinuousNativeRecognition = async () => {
      // Android 插件的 stop() 成功时不回调，不能等待它再启动监听。
      void SpeechRecognition.stop().catch(() => undefined)
      await SpeechRecognition.removeAllListeners().catch(() => undefined)
      if (disposed) return
      await SpeechRecognition.addListener('partialResults', (data) => {
        handleNativeMatches(data.matches)
      })
      await SpeechRecognition.addListener('listeningState', (data) => {
        if (data.status === 'started') {
          nativeRecognitionActiveRef.current = true
          setIsNativeVoiceListening(true)
          return
        }

        nativeRecognitionActiveRef.current = false
        setIsNativeVoiceListening(false)
        queueRestart()
      })
      await startListening()
    }

    void setupContinuousNativeRecognition()

    return () => {
      disposed = true
      clearRestartTimer()
      nativeRecognitionActiveRef.current = false
      setIsNativeVoiceListening(false)
      void SpeechRecognition.stop().catch(() => undefined)
      void SpeechRecognition.removeAllListeners().catch(() => undefined)
    }
  }, [recognitionMode, recognitionSupported, screen, voiceEnabled])

  useEffect(() => {
    if (!offlineAndroid || !voiceEnabled) return
    if (screen !== 'cook') {
      setVoiceEnabled(false)
      return
    }
    let disposed = false
    const fail = (message: string) => {
      if (disposed) return
      setNotice(message)
      setVoiceEnabled(false)
    }
    const listeners = [
      OfflineSpeech.addListener('transcript', ({ text }) => {
        if (disposed) return
        setLastVoiceCommand(text)
        void handleSpokenInput(text)
      }),
      OfflineSpeech.addListener('failure', ({ message }) => fail(message)),
    ]
    setNotice(null)
    void Promise.all(listeners).then(async () => {
      if (disposed) return
      await OfflineSpeech.start()
      if (disposed) return
      setIsNativeVoiceListening(true)
      setNotice(null)
    }).catch(error => fail(error instanceof Error ? error.message : String(error)))

    return () => {
      disposed = true
      setIsNativeVoiceListening(false)
      void OfflineSpeech.stop().catch(() => undefined)
      for (const listener of listeners) {
        void listener.then(handle => handle.remove()).catch(() => undefined)
      }
    }
  }, [screen, voiceEnabled])
  const toggleVoice = async () => {
    if (offlineAndroid) {
      if (voiceEnabled) {
        setVoiceEnabled(false)
        setNotice(null)
        return
      }
      try {
        let permission = await OfflineSpeech.checkPermissions()
        if (permission.speechRecognition !== 'granted') permission = await OfflineSpeech.requestPermissions()
        if (permission.speechRecognition !== 'granted') {
          setNotice('请允许麦克风权限后再开启语音控制。')
          return
        }
        setVoiceEnabled(true)
      } catch {
        setNotice('离线语音插件不可用，请检查安装包和麦克风权限。')
      }
      return
    }
    if (voiceEnabled) {
      if (recognitionMode === 'native') {
        if (nativeRecognitionRestartTimerRef.current !== null) {
          window.clearTimeout(nativeRecognitionRestartTimerRef.current)
          nativeRecognitionRestartTimerRef.current = null
        }

        nativeRecognitionActiveRef.current = false
        setIsNativeVoiceListening(false)
        void SpeechRecognition.stop().catch(() => undefined)
        await SpeechRecognition.removeAllListeners().catch(() => undefined)
      }

      setVoiceEnabled(false)
      return
    }

    if (!recognitionSupported) {
      setNotice('当前设备不支持语音识别，仍然可以通过按钮完成操作。')
      return
    }

    if (recognitionMode === 'native') {
      try {
        const { available } = await SpeechRecognition.available()
        if (!available) {
          setNotice('系统未提供可用的语音识别服务。请在系统设置中检查默认语音识别服务，或使用按钮操作。')
          return
        }

        const permissions = await SpeechRecognition.checkPermissions()
        const currentPermission = permissions.speechRecognition

        if (currentPermission !== 'granted') {
          const requested = await SpeechRecognition.requestPermissions()
          if (requested.speechRecognition !== 'granted') {
            setNotice('请允许麦克风权限后再开启语音控制。')
            return
          }
        }
      } catch (error) {
        setNotice('语音服务或权限检查失败：' + (error instanceof Error ? error.message : String(error)))
        return
      }

      setNotice(null)
      setVoiceEnabled(true)
      return
    }

    setNotice(null)
    setVoiceEnabled(true)
  }

  const disableVoice = () => {
    setVoiceEnabled(false)
  }

  const openPrep = (recipeId?: string) => {
    const recipe = recipeId
      ? recipesData.find((item) => item.id === recipeId) ?? selectedRecipe
      : selectedRecipe

    if (!recipe) {
      return
    }

    startTransition(() => {
      setSelectedRecipeId(recipe.id)
      setPrepServings(Math.max(1, recipe.servings))
      setPrepMissingIngredients([])
      setPrepPlan(null)
      setPrepPlanError(null)
      setScreen('prep')
      setNotice(null)
    })
  }

  const startCooking = () => {
    if (!selectedRecipe) {
      return
    }

    startTransition(() => {
      setScreen('cook')
      setCurrentStepIndex(0)
      setTimerLeft(0)
      setIsTimerRunning(false)
      setMessages([createMessage('assistant', getWelcomeMessage(selectedRecipe))])
      setAssistantInput('')
      setNotice(null)
    })
  }

  const toggleMissingIngredient = (name: string, defaultAmount: string) => {
    setPrepMissingIngredients((previous) => {
      if (previous.some((item) => item.name === name)) {
        return previous.filter((item) => item.name !== name)
      }

      return [...previous, { name, amount: defaultAmount }]
    })
  }

  const updateMissingIngredientAmount = (name: string, amount: string) => {
    setPrepMissingIngredients((previous) =>
      previous.map((item) => (item.name === name ? { ...item, amount } : item)),
    )
  }

  const resumeCooking = (recipeId: string, stepIndex: number) => {
    const recipe = recipesData.find((item) => item.id === recipeId)
    if (!recipe) {
      return
    }

    const safeIndex = Math.max(0, Math.min(stepIndex, recipe.steps.length - 1))

    startTransition(() => {
      setSelectedRecipeId(recipeId)
      setScreen('cook')
      setCurrentStepIndex(safeIndex)
      setTimerLeft(0)
      setIsTimerRunning(false)
      setMessages([createMessage('assistant', getWelcomeMessage(recipe))])
      setAssistantInput('')
      setNotice(null)
    })
  }

  const finishCooking = async () => {
    if (!selectedRecipe || isFinishing) {
      return
    }

    setIsFinishing(true)
    setVoiceEnabled(false)

    try {
      const entry = await recordCompletion(selectedRecipe.id)
      setHistory((previous) => [entry, ...previous])

      try {
        const nextRecommendations = await fetchRecommendations(selectedRecipe.id)
        setRecommendations(nextRecommendations)
      } catch (error) {
        setRecommendations([])
        setNotice(
          error instanceof Error ? error.message : '推荐菜谱暂时没有返回成功。',
        )
      }

      setScreen('finish')
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : '完成记录保存失败，请稍后再试。',
      )
    } finally {
      setIsFinishing(false)
    }
  }

  const retryLoading = () => {
    setReloadNonce((previous) => previous + 1)
    setNotice(null)
  }

  const voiceStatus: VoiceStatus = !recognitionSupported
    ? 'unsupported'
    : offlineAndroid && voiceEnabled && !isNativeVoiceListening
      ? 'loading'
      : (voiceEnabled || isNativeVoiceListening) && screen === 'cook'
      ? 'listening'
      : 'idle'

  const liveCoachNote =
    selectedRecipe && currentStep
      ? getLiveCoachNote(selectedRecipe, currentStep, currentStepIndex)
      : '选定一道菜后，AI 教练会根据当前步骤给出实时提醒。'

  return {
    screen,
    selectedRecipe,
    recipesData,
    recommendations,
    searchQuery,
    difficulty,
    timeLimit,
    currentStepIndex,
    currentStep,
    assistantInput,
    messages,
    history,
    coachOpen, openCoach, closeCoach, menuOpen, setMenuOpen, timerDuration, startTimer,
    timerLeft,
    isTimerRunning,
    voiceEnabled,
    lastVoiceCommand,
    wakeWords,
    isRecipesLoading,
    isHistoryLoading,
    recipesError,
    notice,
    isAssistantLoading,
    isFinishing,
    prepServings,
    prepPlan,
    prepMissingIngredients,
    isPrepPlanLoading,
    prepPlanError,
    quickPrompts,
    currentRecipeCompletions,
    voiceStatus,
    liveCoachNote,
    setScreen,
    setSelectedRecipeId,
    setSearchQuery,
    setDifficulty,
    setTimeLimit,
    setAssistantInput,
    setIsTimerRunning,
    setTimerLeft,
    setPrepServings,
    setVoiceEnabled,
    toggleVoice,
    disableVoice,
    setNotice,
    jumpToStep,
    openPrep,
    startCooking,
    toggleMissingIngredient,
    updateMissingIngredientAmount,
    refreshPrepPlan: () => setPrepReloadNonce((previous) => previous + 1),
    resumeCooking,
    finishCooking,
    retryLoading,
    setReloadNonce,
    submitAssistantQuestion,
  }
}
