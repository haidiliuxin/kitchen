import { decodeAction, isActionCandidate, type Action } from '../../cookingTools.js'
import { useCookingTimer } from './useCookingTimer.js'
import { maxTimerSeconds } from './timerCommand.js'
import { extractWakeRequest, numberedJump, parseCommand, playbackRequest } from './voiceCommand'
import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'
import {
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import {
  askAssistant, requestJson,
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
  stopSpeaking, speechActive, mayHearPlayback,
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
  onerror: ((event: {error:string}) => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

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
  const [importedDetail, setImportedDetail] = useState<Recipe | null>(null)
  const [recipesData, setRecipesData] = useState<Recipe[]>([])
  const [refreshing,setRefreshing] = useState(false)
  const [recommendations, setRecommendations] = useState<Recipe[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [difficulty, setDifficulty] = useState<'全部' | Difficulty>('全部')
  const [timeLimit, setTimeLimit] = useState<TimeLimit>('全部')
  const [currentStepIndex, setCurrentStepIndex] = useState(0)
  const [assistantInput, setAssistantInput] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [history, setHistory] = useState<CookingHistoryEntry[]>([])
  const [coachOpen, setCoachOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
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


  // Import detail is independent of the home feed's search and duration filters.
  const findRecipe = (id: string | null) =>
    recipesData.find(recipe => recipe.id === id) ?? (importedDetail?.id === id ? importedDetail : null)
  const selectedRecipe = findRecipe(selectedRecipeId) ?? recipesData[0] ?? null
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
          error instanceof TypeError
              ? '连不上服务器，请检查网络，或在「我的 → 后端地址」中测试连接。'
              : error instanceof Error ? error.message : '菜谱加载失败，请稍后再试。',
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
  }, [difficulty, reloadNonce, timeLimit])

  useEffect(() => {
    let cancelled = false

    const loadHistory = async () => {
      setIsHistoryLoading(true)

      try {
        const nextHistory = await fetchHistory()
        if (cancelled) {
          return
        }

        setHistory(nextHistory)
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

  const timer = useCookingTimer(label => {
    setNotice(label + '：计时结束，请检查锅里的状态。')
    if (!document.hidden) {
      navigator.vibrate?.([250, 120, 250])
      void speak('时间到啦，看看锅里吧。')
    }
  }, screen === 'cook' && selectedRecipe ? {
    recipeId: selectedRecipe.id,
    title: selectedRecipe.title,
    stepIndex: currentStepIndex,
    plan: prepPlan?.recipeId === selectedRecipe.id ? prepPlan : undefined,
    missing: prepMissingIngredients,
  } : undefined)
  useEffect(() => {
    if (screen !== 'cook') {
      setMenuOpen(false)
      setCoachOpen(false)
    }
  }, [screen])

  const jumpToStep = (nextIndex: number) => {
    if (!selectedRecipe) {
      return
    }

    const safeIndex = Math.max(0, Math.min(nextIndex, selectedRecipe.steps.length - 1))
    setCurrentStepIndex(safeIndex)
    window.scrollTo(0, 0)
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
    setIsAssistantLoading(false)
    setCoachOpen(false)
    setAssistantInput('')
    void stopSpeaking()
  }, [])

  const stepVideo = () => document.querySelector<HTMLVideoElement>('.focus-cook video.step-video-player')
  const openCoach = () => {
    stepVideo()?.pause()
    setMenuOpen(false)
    setCoachOpen(true)
    setMessages([])
    setAssistantInput('')
  }

  const submitAssistantQuestion = async (question: string, readAloud = false) => {
    if (!selectedRecipe || !currentStep || !question.trim()) {
      return
    }

    if (handleVoiceCommand(question)) return
    setCoachOpen(true)
    setMenuOpen(false)
    const recipeId = selectedRecipe.id
    const stepIndex = currentStepIndex
    const safeQuestion = question.trim()
    pendingReply.current?.abort()
    const controller = new AbortController()
    pendingReply.current = controller
    void stopSpeaking()
    let queue: ReturnType<typeof createSpeechQueue> | null = null

    setMessages((previous) => [...previous, createMessage('user', safeQuestion)].slice(-10))
    setIsAssistantLoading(true)

    try {
      if (isActionCandidate(safeQuestion)) {
        const result = await requestJson<{action:unknown}>('/api/assistant/action', {
          method:'POST', signal:controller.signal,
          body:JSON.stringify({text:safeQuestion,page:stepIndex+1,count:selectedRecipe.steps.length,timer:timer.state}),
        }).catch(()=>null)
        if (controller.signal.aborted || pendingReply.current !== controller) return
        const action = decodeAction(result?.action, selectedRecipe.steps.length)
        if (action) {
          executeAction(action)
          return
        }
        if (/翻到|跳到|跳转|上一页|下一页|翻页|切换到/.test(safeQuestion)) {
          setMessages(previous=>[...previous,createMessage('assistant','还没有切换步骤。请说“上一页”或“跳到第三页”。')])
          return
        }
      }
      queue = readAloud ? createSpeechQueue() : null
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
  const handleVoiceCommand = (transcript: string): boolean => {
    const command = parseCommand(transcript, wakeWords, timer.state === 'paused')
    return command ? executeAction(command) : false
  }
  const executeAction = (command: Action | NonNullable<ReturnType<typeof parseCommand>>): boolean => {
    if (!command || !selectedRecipe || !currentStep) return false
    closeCoach()
    setMenuOpen(false)
    setNotice(null)
    switch (command.kind) {
      case 'menu': setMenuOpen(true); break
      case 'reset':
        if (timer.state === 'idle') setNotice('目前没有计时。')
        else timer.reset()
        break
      case 'close':
      case 'ingredients':
      case 'details': {
        const details = document.querySelector<HTMLDetailsElement>('.fc-step details')
        if (details && command.kind !== 'ingredients') details.open = command.kind === 'details'
        const target = command.kind === 'ingredients' ? document.querySelector('.fc-ingredients') : details
        if (command.kind !== 'close') target?.scrollIntoView({block:'center',behavior:'smooth'})
        break
      }
      case 'clarifyStep':
        setNotice(`没听清步骤编号。这道菜共 ${selectedRecipe.steps.length} 步，请再说一次。`)
        break
      case 'silence': break
      case 'videoPause':
      case 'videoPlay':
      case 'videoReplay': {
        const video = stepVideo()
        if (!video) setNotice('这一步没有可播放的视频。')
        else if (command.kind === 'videoPause') video.pause()
        else {
          if (command.kind === 'videoReplay') video.currentTime = Number(video.dataset.clipStart || 0)
          void video.play().catch(() => setNotice('请点视频上的播放按钮。'))
        }
        break
      }
      case 'remaining': {
        const minutes = Math.floor(timer.secondsLeft / 60)
        const remaining = (minutes ? minutes + '分' : '') + timer.secondsLeft % 60 + '秒'
        const message = timer.state === 'running' ? '还剩' + remaining :
          timer.state === 'paused' ? '计时已暂停，还剩' + remaining : '目前没有计时。'
        setNotice(message)
        void speak(message)
        break
      }
      case 'last':
      case 'next':
      case 'back':
      case 'step': {
        const index = command.kind === 'last' ? selectedRecipe.steps.length - 1 : command.kind === 'step' ? command.index : currentStepIndex + (command.kind === 'next' ? 1 : -1)
        if (!selectedRecipe.steps[index]) setNotice(`这道菜共 ${selectedRecipe.steps.length} 步，请说出范围内的步骤编号。`)
        else if (index !== currentStepIndex) jumpToStep(index)
        break
      }
      case 'read':
        void speak(currentStep.title + '。' + currentStep.voiceover)
        break
      case 'cancel':
        if (timer.state === 'idle') setNotice('目前没有计时。')
        else timer.cancel()
        break
      case 'pause':
        if (timer.state !== 'running') setNotice('目前没有正在运行的计时。')
        else timer.pause()
        break
      case 'resume':
        if (timer.state === 'paused') timer.resume()
        else if (timer.state === 'running') break
        else setNotice('没有剩余时间，请重新设置计时。')
        break
      case 'start':
      case 'timer': {
        const seconds = command.kind === 'timer' ? command.seconds : currentStep.durationMinutes * 60
        if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > maxTimerSeconds) {
          setNotice('请指定 1 秒至 179 分 59 秒之间的计时时长。')
          break
        }
        if (timer.state === 'running' || timer.state === 'paused') setNotice('已有计时，请先取消再重新设置。')
        else timer.start(seconds, currentStep.title)
        break
      }
    }
    return true
  }
  const handleSpokenInput = useEffectEvent(async (transcript: string) => {
    if (mayHearPlayback()) {
      const control = playbackRequest(transcript, wakeWords)
      if (!control) return
      transcript = control
      if (speechActive()) closeCoach()
    }
    const request = extractWakeRequest(transcript, wakeWords)
    const text = request ?? transcript.trim()
    if (!text || screen !== 'cook' || !voiceEnabled) return
    const jump = numberedJump(text)
    const video = stepVideo()
    if (video && !video.paused) {
      if (!request && !jump && !/^(back|next|step|last|videoPause)$/.test(parseCommand(text, wakeWords)?.kind ?? '')) return
      video.pause()
    }
    if (handleVoiceCommand(text)) {
      setLastVoiceCommand(jump ? `跳到第 ${jump.index + 1} 步` : text)
      return
    }
    if (coachOpen && /^(退出|关闭|退下|再见|谢谢)(小白教练)?$/.test(text)) {
      closeCoach()
      return
    }
    const wake = wakeWords.find(word => text.startsWith(word)) ?? (request?.startsWith('小白') ? '小白' : undefined)
    let question = text
    if (wake) {
      question = text.slice(wake.length).replace(/^[，。！、,.!\s]+/, '')
      if (!question) {
        openCoach()
        return
      }
    } else if (!coachOpen && !(isActionCandidate(text) && /请|帮我|给我|跳到|翻到|退回/.test(text))) {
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
    recognition.onerror = (event) => {
      if (isDisposed || !['not-allowed','service-not-allowed','audio-capture'].includes(event.error)) return
      isDisposed = true
      setVoiceEnabled(false)
      setNotice('请检查麦克风权限或设备，然后重新开启语音。')
    }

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
      OfflineSpeech.addListener('partial', ({ text }) => {
        if (disposed || !extractWakeRequest(text, wakeWords)) return
        const video = stepVideo()
        if (speechActive()) {
          pendingReply.current?.abort()
          void stopSpeaking()
          openCoach()
        } else if (video && !video.paused) openCoach()
      }),
      OfflineSpeech.addListener('transcript', ({ text }) => {
        if (disposed) return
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
    setLastVoiceCommand('')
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

  const openPrep = (source?: string | Recipe) => {
    const recipe = typeof source === 'string' ? findRecipe(source) : source ?? selectedRecipe

    if (!recipe) {
      return
    }

    startTransition(() => {
      if (typeof source === 'object') setImportedDetail(source)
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

  const resumeCooking = (recipeId: string, stepIndex: number, fallback?:Recipe) => {
    const point = timer.reminders.find(item => item.target.recipeId === recipeId)?.target
    const recipe = findRecipe(recipeId) ?? fallback
    if(recipe && !findRecipe(recipeId))setImportedDetail(recipe)
    if (!recipe) {
      return
    }

    const safeIndex = Math.max(0, Math.min(stepIndex, recipe.steps.length - 1))

    startTransition(() => {
      if (point) {
        setPrepPlan(point.plan ?? null)
        setPrepServings(point.plan?.requestedServings ?? recipe.servings)
        setPrepMissingIngredients(point.missing ?? [])
      }
      setSelectedRecipeId(recipeId)
      setScreen('cook')
      setCurrentStepIndex(safeIndex)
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

      if(timer.target?.recipeId===selectedRecipe.id)timer.cancel()
      setScreen('finish')
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : '完成记录保存失败，请稍后再试。',
      )
    } finally {
      setIsFinishing(false)
    }
  }

  const refreshRecommendations = async () => {
    if (!selectedRecipe || refreshing) return
    setRefreshing(true)
    try {
      const pool = await fetchRecommendations(selectedRecipe.id,true)
      const old = new Set(recommendations.map(r=>r.id))
      const other = pool.filter(r=>!old.has(r.id))
      const start = Math.floor(Math.random()*other.length)
      setRecommendations([...other.slice(start),...other.slice(0,start),...pool.filter(r=>old.has(r.id))].slice(0,3))
    } catch { setNotice('刷新失败，请稍后重试。') }
    finally { setRefreshing(false) }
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
    recommendations, refreshRecommendations, refreshing,
    searchQuery,
    difficulty,
    timeLimit,
    currentStepIndex,
    currentStep,
    assistantInput,
    messages,
    history,
    coachOpen, openCoach, closeCoach, menuOpen, setMenuOpen, timer,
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
    setImportedDetail,
    clearAccountData: () => {timer.cancelAll();setPrepPlan(null);setPrepMissingIngredients([]);setRecipesData([]);setHistory([]);setImportedDetail(null);setSelectedRecipeId(null);setRecommendations([])},
    setSearchQuery,
    setDifficulty,
    setTimeLimit,
    setAssistantInput,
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
