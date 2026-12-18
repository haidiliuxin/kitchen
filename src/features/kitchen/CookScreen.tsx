import { useEffect, useRef, useState } from 'react'
import { formatTimer, speak, stopSpeaking, voiceKey } from './shared.js'
import "./focusCook.css"
import type { Recipe, Step, PrepPlan } from '../../types.js'
import type { ChatMessage, VoiceStatus } from './shared.js'
import { buildMediaProxyUrl } from '../../lib/api.js'
import type { CookingTimerControls } from './useCookingTimer.js'
import { StepClipPlayer, type StepVideoSegment } from './StepClipPlayer.js'

type CookScreenProps = {
  selectedRecipe: Recipe
  currentStep: Step
  currentStepIndex: number
  timer: CookingTimerControls
  voiceEnabled: boolean
  lastCommand: string
  voiceStatus: VoiceStatus
  coachOpen: boolean
  menuOpen: boolean
  onMenu: (open: boolean) => void
  onOpenCoach: () => void
  onCloseCoach: () => void
  prepPlan: PrepPlan | null
  wakeWords: string[]
  liveCoachNote: string
  messages: ChatMessage[]
  quickPrompts: string[]
  assistantInput: string
  isAssistantLoading: boolean
  isFinishing: boolean
  onBackToDiscover: () => void
  onJumpToStep: (nextIndex: number) => void
  onToggleVoice: () => void
  onPromptClick: (question: string) => void
  onAssistantInputChange: (value: string) => void
  onAssistantSubmit: () => void
  onFinishCooking: () => void
}

type StepMedia =
  | { kind: 'none' }
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string }
  | { kind: 'embed'; url: string; provider: 'bilibili' | 'youtube' }
  | { kind: 'external'; url: string }

function parseVideoUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function getYouTubeEmbedUrl(url: URL, segment?: StepVideoSegment): string | null {
  const host = url.hostname.replace(/^www\./, '')
  if (host !== 'youtube.com' && !host.endsWith('.youtube.com') && host !== 'youtu.be') {
    return null
  }

  const watchId = url.searchParams.get('v')
  const pathParts = url.pathname.split('/').filter(Boolean)
  const embeddedId = host === 'youtu.be'
    ? pathParts[0]
    : watchId || (pathParts[0] === 'shorts' || pathParts[0] === 'embed' ? pathParts[1] : undefined)

  if (!embeddedId || !/^[\w-]{11}$/.test(embeddedId)) {
    return null
  }

  const params = new URLSearchParams({
    rel: '0',
    playsinline: '1',
    start: String(Math.floor(segment?.startSeconds ?? 0)),
  })

  if (segment && segment.endSeconds > segment.startSeconds) {
    params.set('end', String(Math.ceil(segment.endSeconds)))
  }

  return `https://www.youtube.com/embed/${embeddedId}?${params.toString()}`
}

function getBilibiliEmbedUrl(url: URL, segment?: StepVideoSegment): string | null {
  if (url.hostname !== 'bilibili.com' && !url.hostname.endsWith('.bilibili.com')) return null
  const page = url.searchParams.get('p') ?? '1'
  const params = new URLSearchParams({ page: /^\d+$/.test(page) ? page : '1', high_quality: '1', autoplay: '0' })
  if (segment) params.set('t', String(Math.floor(segment.startSeconds)))
  const bvMatch = url.pathname.match(/\/video\/(BV[a-zA-Z0-9]+)/)
  if (bvMatch?.[1]) {
    params.set('bvid', bvMatch[1])
    return `https://player.bilibili.com/player.html?${params}`
  }

  const avMatch = url.pathname.match(/\/video\/av(\d+)/i)
  if (avMatch?.[1]) {
    params.set('aid', avMatch[1])
    return `https://player.bilibili.com/player.html?${params}`
  }

  return null
}

function resolveStepMedia(mediaUrl: string, segment?: StepVideoSegment): StepMedia {
  const trimmedUrl = mediaUrl.trim()
  if (!trimmedUrl) {
    return { kind: 'none' }
  }

  const lowerUrl = trimmedUrl.toLowerCase()
  if (/\.(svg|gif|webp|png|jpe?g)(\?|#|$)/.test(lowerUrl)) {
    return { kind: 'image', url: trimmedUrl }
  }

  if (
    /\.(mp4|webm|ogg|mov)(\?|#|$)/.test(lowerUrl) ||
    lowerUrl.includes('mime_type=video_mp4') ||
    lowerUrl.includes('video_mp4') ||
    lowerUrl.includes('douyinvod.com') ||
    lowerUrl.includes('bytecdn.cn') ||
    lowerUrl.includes('bilivideo.com') ||
    lowerUrl.includes('mcdn.bilivideo.cn') ||
    lowerUrl.includes('upos')
  ) {
    return { kind: 'video', url: trimmedUrl }
  }

  const parsedUrl = parseVideoUrl(trimmedUrl)
  if (!parsedUrl) {
    return { kind: 'external', url: trimmedUrl }
  }

  const bilibiliEmbedUrl = getBilibiliEmbedUrl(parsedUrl, segment)
  if (bilibiliEmbedUrl) {
    return { kind: 'embed', provider: 'bilibili', url: bilibiliEmbedUrl }
  }

  const youtubeEmbedUrl = getYouTubeEmbedUrl(parsedUrl, segment)
  if (youtubeEmbedUrl) {
    return { kind: 'embed', provider: 'youtube', url: youtubeEmbedUrl }
  }

  return { kind: 'external', url: trimmedUrl }
}

function shouldProxyVideoUrl(url: string): boolean {
  const lowerUrl = url.toLowerCase()
  return (
    lowerUrl.includes('bilivideo.com') ||
    lowerUrl.includes('mcdn.bilivideo.cn') ||
    lowerUrl.includes('douyinvod.com') ||
    lowerUrl.includes('bytecdn.cn') ||
    lowerUrl.includes('byteimg.com') ||
    lowerUrl.includes('upos') ||
    lowerUrl.includes('mime_type=video_mp4')
  )
}

function getStepVideoSegment(recipe: Recipe, stepIndex: number): StepVideoSegment | undefined {
  const currentVideo = recipe.steps[stepIndex]?.video
  const explicitStart =
    typeof currentVideo?.startSeconds === 'number' && Number.isFinite(currentVideo.startSeconds)
      ? Math.max(0, currentVideo.startSeconds)
      : undefined
  const explicitEnd =
    typeof currentVideo?.endSeconds === 'number' && Number.isFinite(currentVideo.endSeconds)
      ? Math.max(0, currentVideo.endSeconds)
      : undefined

  if (explicitStart !== undefined && explicitEnd !== undefined && explicitEnd > explicitStart) {
    return {
      startSeconds: explicitStart,
      endSeconds: explicitEnd,
    }
  }

  return undefined
}

export function CookScreen({
  selectedRecipe,
  currentStep,
  currentStepIndex,
  timer,
  voiceEnabled,
  voiceStatus, lastCommand,
  coachOpen, menuOpen, onMenu, onOpenCoach, onCloseCoach, prepPlan,
  wakeWords,
  liveCoachNote,
  messages,
  quickPrompts,
  assistantInput,
  isAssistantLoading,
  isFinishing,
  onBackToDiscover,
  onJumpToStep,
  onToggleVoice,
  onPromptClick,
  onAssistantInputChange,
  onAssistantSubmit,
  onFinishCooking,
}: CookScreenProps) {
  const isTimerRunning = timer.state === 'running'
  const [voice, setVoice] = useState(() => localStorage.getItem(voiceKey) || '')
  const [playback, setPlayback] = useState('')
  useEffect(() => {
    const update = (event: Event) => setPlayback((event as CustomEvent<string>).detail)
    window.addEventListener('kitchen-playback', update)
    return () => window.removeEventListener('kitchen-playback', update)
  }, [])

  const [offlineFrameIndex, setOfflineFrameIndex] = useState(0)
  const mediaUrl = currentStep.video?.url ?? ''
  const stepVideoSegment = getStepVideoSegment(selectedRecipe, currentStepIndex)
  const stepMedia = resolveStepMedia(mediaUrl, stepVideoSegment)
  const playableStepMedia =
    stepMedia.kind === 'video' && shouldProxyVideoUrl(stepMedia.url)
      ? {
          ...stepMedia,
          url: buildMediaProxyUrl(stepMedia.url, currentStep.video?.creditUrl ?? selectedRecipe.steps[0]?.video?.creditUrl),
        }
      : stepMedia

  useEffect(() => {
    setOfflineFrameIndex(0)
    const timer = window.setInterval(() => {
      setOfflineFrameIndex((previous) => (previous + 1) % currentStep.demoFrames.length)
    }, 1800)

    return () => window.clearInterval(timer)
  }, [currentStep.demoFrames])

  const timerActive = timer.state === 'running' || timer.state === 'paused'
  const suggestedMinutes = Math.min(179, Math.max(1, Math.round(currentStep.durationMinutes)))


  const [demoStep, setDemoStep] = useState<Step | null>(null)
  const photoRow = ['tomato-egg', 'pepper-potato', 'coke-wings', 'scallion-noodle'].indexOf(selectedRecipe.id)
  const hasPhoto = photoRow >= 0 && currentStepIndex < 5 && playableStepMedia.kind === 'image'
  const [expanded, setExpanded] = useState(false)
  const [dock, setDock] = useState({ right: true, top: 27 })
  const drag = useRef({ x: 0, y: 0, moved: false })
  const [editing, setEditing] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const playing = playback === 'playing' || playback === 'fallback'
  const last = messages.at(-1)
  const question = messages.filter(m => m.role === 'user').at(-1)
  const answer = last?.role === 'assistant' ? last.text : ''
  const ingredients = prepPlan?.recipeId === selectedRecipe.id
    ? prepPlan.ingredients.map(i => ({ name: i.name, amount: i.scaledAmount }))
    : selectedRecipe.ingredients
  const description = currentStep.title + currentStep.instruction
  const used = ingredients.filter(i => description.includes(i.name) ||
    (i.name === '食用油' && /下油|倒油|放油|加油|热油|少油/.test(description)) ||
    (i.name === '鸡翅中' && description.includes('鸡翅')) ||
    (i.name === '小葱' && /葱花|葱段/.test(description)) ||
    (i.name === '鲜面条' && /煮面|面条|把面/.test(description)))
  const dismiss = () => {
    if (coachOpen) onCloseCoach()
    else onMenu(false)
  }
  const visible = menuOpen || coachOpen
  useEffect(() => {
    if (visible) dialog.current?.showModal()
    else dialog.current?.close()
  }, [visible])
  useEffect(() => {
    setDemoStep(null)
    window.scrollTo(0, 0)
  }, [currentStepIndex])
  useEffect(() => {
    if (!timerActive) setExpanded(false)
  }, [timerActive])
  useEffect(() => {
    if (!coachOpen || playing || isAssistantLoading || assistantInput || editing) return
    const timeout = window.setTimeout(onCloseCoach, answer ? 8500 : 15000)
    return () => window.clearTimeout(timeout)
  }, [coachOpen, playing, isAssistantLoading, assistantInput, editing, answer, onCloseCoach])
  return (
    <main className="focus-cook">
      <header>
        <button onClick={onBackToDiscover} aria-label="返回选菜">‹</button>
        <strong>{selectedRecipe.title}</strong>
        <button onClick={() => onMenu(true)} aria-label="步骤与设置">☷</button>
      </header>
      <div className="fc-progress" aria-hidden="true">
        {selectedRecipe.steps.map((_, i) => <i key={i} className={i <= currentStepIndex ? 'done' : ''} />)}
      </div>
      <section className="cook-page-section fc-media">
        {hasPhoto && <button className="fc-demo-button" onClick={() => setDemoStep(demoStep === currentStep ? null : currentStep)}>
          {demoStep === currentStep ? '查看示意图' : '▷ 动作演示'}
        </button>}
        {hasPhoto && demoStep !== currentStep ? (
          <div className="fc-photo" role="img" aria-label={currentStep.title + '示意图'}
            style={{ backgroundPosition: currentStepIndex * 25 + '% ' + photoRow * 100 / 3 + '%' }}/>
        ) : currentStep.video ? (
          <>
              {playableStepMedia.kind === 'image' ? (
                <img
                  className="step-video-player step-media-image"
                  src={playableStepMedia.url}
                  alt={`${currentStep.title} 离线动作演示`}
                />
              ) : playableStepMedia.kind === 'video' ? (
                <>
                <StepClipPlayer
                  key={[currentStepIndex, playableStepMedia.url, stepVideoSegment?.startSeconds, stepVideoSegment?.endSeconds].join(':')}
                  url={playableStepMedia.url}
                  poster={currentStep.video.posterUrl}
                  segment={stepVideoSegment}
                  listening={voiceEnabled}
                />
                </>
              ) : playableStepMedia.kind === 'embed' ? (
                <iframe
                  className="step-video-player step-video-frame"
                  src={playableStepMedia.url}
                  title={`${currentStep.title} 教学视频`}
                  allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : playableStepMedia.kind === 'external' ? (
                <div className="offline-video-player" role="group" aria-label={`${currentStep.title} 教学视频入口`}>
                  <div className="offline-video-stage video-open-stage">
                    <span className="offline-video-badge">原视频</span>
                    <strong>这个平台不允许页面内嵌播放</strong>
                    <p>你可以点下面的按钮打开原视频，对照当前步骤边看边做。</p>
                  </div>
                  <a className="primary-button video-open-link" href={playableStepMedia.url} target="_blank" rel="noreferrer">
                    打开教学视频
                  </a>
                </div>
              ) : (
                <div className="offline-video-player" role="img" aria-label={`${currentStep.title} 离线动作演示`}>
                  <div className="offline-video-stage">
                    <span className="offline-video-badge">{`动作 ${offlineFrameIndex + 1}`}</span>
                    <strong>{currentStep.demoFrames[offlineFrameIndex]}</strong>
                    <p>{currentStep.voiceover}</p>
                  </div>
                  <div className="offline-video-dots">
                    {currentStep.demoFrames.map((frame, index) => (
                      <button
                        key={frame}
                        className={`offline-video-dot ${index === offlineFrameIndex ? 'offline-video-dot-active' : ''}`}
                        onClick={() => setOfflineFrameIndex(index)}
                        aria-label={`查看动作 ${index + 1}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {playableStepMedia.kind !== 'image' && stepVideoSegment && (
                <p className="step-video-segment">
                  {playableStepMedia.kind === 'video' ? '当前步骤片段' : '原视频参考时间'}：
                  {formatTimer(Math.floor(stepVideoSegment.startSeconds))} - {formatTimer(Math.ceil(stepVideoSegment.endSeconds))}
                  {playableStepMedia.kind === 'embed' && playableStepMedia.provider === 'bilibili'
                    ? '（嵌入播放器可定位起点）' : ''}
                </p>
              )}
              {playableStepMedia.kind !== 'image' && !stepVideoSegment && (
                <p className="step-video-segment">
                  暂无可靠时间轴：先播放完整原视频，对照当前步骤看关键动作。
                </p>
              )}
          </>
        ) : <div className="fc-demo">{currentStep.demoFrames[offlineFrameIndex]}</div>}
      </section>
      <section className="cook-page-section fc-step">
        <div className="fc-row fc-tools">
          <b>第 {currentStepIndex + 1} 步 / 共 {selectedRecipe.steps.length} 步</b>
          <button type="button" aria-pressed={voiceEnabled} disabled={voiceStatus === 'unsupported'} onClick={onToggleVoice}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/></svg>
            {voiceStatus==='loading'?'启动中':voiceEnabled?'聆听中':'开启语音'}
          </button>
          <button type="button" onClick={onOpenCoach}>问小白</button>
        </div>
        {voiceEnabled && <div className="voice-hint" role="status">{lastCommand ? '刚才识别到「'+lastCommand+'」' : '试试说“小白，下一步”'}</div>}
        <div className="fc-row">
          <h1>{currentStep.title}</h1>
          <button aria-label={playing ? '停止朗读' : '朗读步骤'} onClick={() => playing ? void stopSpeaking() : void speak(currentStep.title + '。' + currentStep.voiceover)}>
            {playing ? '■' : <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 9h4l6-5v16l-6-5H3zM16 8q4 4 0 8M19 5q7 7 0 14"/></svg>}
          </button>
        </div>
        <p>{currentStep.instruction}</p>
        {currentStep.durationMinutes > 0 && <button type="button" className="step-estimate" onClick={()=> timerActive ? setExpanded(true) : timer.start(suggestedMinutes*60,currentStep.title)}>{timerActive?'管理计时':'计时 '+suggestedMinutes+' 分钟'}</button>}
        <div className="fc-tip">{currentStep.sensoryCue || liveCoachNote}</div>
        <h2>{used.length ? '本步用料' : '整道菜用料'}</h2>
        <div className="fc-ingredients">
          {(used.length ? used : ingredients).map((i,index) => <div key={index}><strong>{i.name}</strong><span>{i.amount}</span></div>)}
        </div>
        <details key={currentStepIndex}>
          <summary>步骤详解与注意事项</summary>
          <p>{currentStep.detail}</p>
          {[...currentStep.checkpoints, ...currentStep.commonMistakes].map((line,i) => <p key={i}>· {line}</p>)}
          {currentStep.video?.creditUrl && <a href={currentStep.video.creditUrl} target="_blank" rel="noreferrer">查看原视频</a>}
        </details>
      </section>
      {timerActive && <div className="fc-clock" style={{ top: dock.top + 'dvh', [dock.right ? 'right' : 'left']: 10 }}>
        <div>
          <button aria-label="计时器选项" aria-expanded={expanded}
            onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX, y: e.clientY, moved: false }
            }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              if (Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) < 6) return
              drag.current.moved = true
              setDock({ right: e.clientX > window.innerWidth / 2, top: Math.max(8, Math.min(70, (e.clientY - 22) * 100 / window.innerHeight)) })
            }}
            onClick={e => { if (!drag.current.moved || !e.detail) setExpanded(!expanded) }}>◷ {formatTimer(timer.secondsLeft)}</button>
          <button aria-label={isTimerRunning ? '暂停计时' : '继续计时'} onClick={isTimerRunning ? timer.pause : timer.resume}>{isTimerRunning ? 'Ⅱ' : '▶'}</button>
        </div>
        {expanded && <div><button onClick={timer.reset}>重置</button><button onClick={timer.cancel}>取消</button></div>}
      </div>}
          <div className="fc-nav">
            {timer.lockScreenMessage && (
              <div className="fc-alarm-warning" role="status">
                <span>{timer.lockScreenMessage}</span>
                <button type="button" onClick={() => void timer.enableLockScreen()}>开启锁屏提醒</button>
              </div>
            )}
            <button
              className="ghost-button"
              disabled={currentStepIndex === 0}
              onClick={() => onJumpToStep(currentStepIndex - 1)}
            >
              上一步
            </button>
            {currentStepIndex < selectedRecipe.steps.length - 1 ? (
              <button className="primary-button" onClick={() => onJumpToStep(currentStepIndex + 1)}>
                下一步
              </button>
            ) : (
              <button className="primary-button" onClick={onFinishCooking} disabled={isFinishing}>
                {isFinishing ? '正在保存完成记录...' : '我做完了'}
              </button>
            )}

          </div>
      <dialog ref={dialog} className="fc-sheet" aria-label={coachOpen ? '小白教练' : '步骤与设置'}
        onCancel={e => { e.preventDefault(); dismiss() }}
        onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
        <div>
          <div className="fc-row"><h2>{coachOpen ? '小白教练' : '步骤与设置'}</h2><button aria-label="关闭" onClick={dismiss}>×</button></div>
          {coachOpen ? <>
            <div className="voice-hint" role="status">{playing ? '正在朗读' : isAssistantLoading ? '正在思考' : voiceStatus === 'listening' ? '正在聆听' : voiceStatus === 'loading' ? '正在启动麦克风' : voiceStatus === 'unsupported' ? '当前设备请使用文字输入' : '麦克风已关闭 · 可直接打字'}</div>
            {voiceStatus === 'listening' && !playing && !isAssistantLoading && <div className="fc-wave" aria-hidden="true">{Array.from({length: 35}, (_,i) => <i key={i} style={{ animationDelay: (-i * .13) + 's' }}/>)}</div>}
            <div className="fc-answer" aria-live="polite">
              <small>{question?.text}</small>
              <p>{answer || (isAssistantLoading ? '正在想办法…' : voiceEnabled ? '我在，请说。' : '想问点什么？')}</p>
            </div>
            {answer && <button onClick={() => playing ? void stopSpeaking() : void speak(answer)}>{playing ? '停止朗读' : '重新朗读'}</button>}
            {!question && <div className="fc-choices">{quickPrompts.slice(0,2).map(q => <button key={q} onClick={() => onPromptClick(q)}>{q}</button>)}</div>}
            <form onSubmit={e => { e.preventDefault(); onAssistantSubmit() }}>
              <input aria-label="向小白提问或发指令" placeholder="输入问题或指令" value={assistantInput} onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={e => onAssistantInputChange(e.target.value)}/>
              <button disabled={!assistantInput.trim()} type="submit">发送</button>
            </form>
          </> : <>
            <div className="fc-choices">
              <button onClick={onToggleVoice} disabled={voiceStatus === 'unsupported'}>{voiceStatus === 'loading' ? '加载中…' : voiceEnabled ? '关闭麦克风' : '开启麦克风'}</button>
              <button onClick={onOpenCoach}>问小白教练</button>
              {!timerActive && <button onClick={() => { timer.start(suggestedMinutes * 60, currentStep.title); onMenu(false) }}>计时 {suggestedMinutes} 分钟</button>}
              {timerActive && <button onClick={() => { setExpanded(true); onMenu(false) }}>管理计时 · {timer.label}</button>}
            </div>
            <small>开启麦克风后，说“{wakeWords.at(-1)}”唤醒，也可直接说“下一步”或“计时三分钟”。</small>
            <div className="fc-row">
              <select aria-label="教练音色" value={voice} onChange={e => { void stopSpeaking(); setVoice(e.target.value); localStorage.setItem(voiceKey,e.target.value) }}>
                <option value="">系统默认</option><option value="Xiaoxiao">晓晓 · 温柔女声</option><option value="Xiaoyi">晓伊 · 活泼女声</option><option value="Yunxi">云希 · 青年男声</option>
              </select>
              <button onClick={() => playing ? void stopSpeaking() : void speak('先把火调小一点，别着急翻面。')}>{playing ? '停止' : '试听'}</button>
            </div>
            <small>在线音色会将朗读文字发给微软合成。</small>
            {!timerActive && <details><summary>自定义计时</summary>
              <form
                key={currentStepIndex}
                className="timer-duration-form"
                onInput={(event) => event.currentTarget.querySelector<HTMLInputElement>('[name="seconds"]')?.setCustomValidity('')}
                onSubmit={(event) => {
                  event.preventDefault()
                  const data = new FormData(event.currentTarget)
                  const seconds = Number(data.get('minutes')) * 60 + Number(data.get('seconds'))
                  if (seconds > 0) {
                    timer.start(seconds, currentStep.title); onMenu(false)
                  } else {
                    const input = event.currentTarget.querySelector<HTMLInputElement>('[name="seconds"]')
                    input?.setCustomValidity('计时至少需要 1 秒。')
                    input?.reportValidity()
                  }
                }}
              >
                <label>分钟<input name="minutes" type="number" inputMode="numeric" min="0" max="179" defaultValue={suggestedMinutes} required /></label>
                <label>秒<input name="seconds" type="number" inputMode="numeric" min="0" max="59" defaultValue="0" required /></label>
                <button className="primary-button" type="submit">开始计时</button>
              </form>

            </details>}
            <h2>步骤目录</h2>
            {selectedRecipe.steps.map((step,i) => <button key={i} className="fc-link" aria-current={i === currentStepIndex} onClick={() => onJumpToStep(i)}>{i+1}　{step.title}</button>)}
            {selectedRecipe.rescueTips.map(t => <details key={t.issue}><summary>{t.issue}</summary>{t.answer}</details>)}
          </>}
          {playback === 'error' && <p role="alert">朗读失败，请检查语音服务。</p>}
        </div>
      </dialog>
    </main>
  )
}
