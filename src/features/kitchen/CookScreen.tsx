import { useEffect, useState } from 'react'
import { formatTimer, speak } from './shared.js'
import type { Recipe, Step } from '../../types.js'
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
  voiceStatus: VoiceStatus
  lastVoiceCommand: string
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
  voiceStatus,
  lastVoiceCommand,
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

  return (
    <main className="cook-layout">
      <header className="cook-header">
        <button className="back-button ghost-button small-button" onClick={onBackToDiscover}>
          <span className="back-button-icon" aria-hidden="true">
            ←
          </span>
          <span>返回选菜</span>
        </button>
        <div className="cook-header-copy">
          <span className="eyebrow">跟做模式</span>
          <h2>{selectedRecipe.title}</h2>
          <p>
            第 {currentStepIndex + 1} / {selectedRecipe.steps.length} 步，专注做好眼前这一步。
          </p>
        </div>
        <div className="progress-block">
          <div className="progress-track progress-track-gradient">
            <div
              className="progress-value progress-value-animated"
              style={{
                width: `${((currentStepIndex + 1) / selectedRecipe.steps.length) * 100}%`,
              }}
            />
          </div>
          <span>{Math.round(((currentStepIndex + 1) / selectedRecipe.steps.length) * 100)}%</span>
        </div>
      </header>

      <div className="cook-primary-column">
        <section className="panel step-panel step-panel-active cook-page-section" data-page-kind="step">
          <div className="page-module-heading">
            <span className="section-kicker">页面 01</span>
            <h3>步骤操作</h3>
          </div>

          <div className="step-panel-head">
            <div>
              <span className="section-kicker">当前步骤</span>
              <h1 className="step-title">{currentStep.title}</h1>
            </div>
            <button
              className="ghost-button"
              onClick={() => {
                void speak(`第 ${currentStepIndex + 1} 步，${currentStep.title}。${currentStep.voiceover}`)
              }}
            >
              朗读这一步
            </button>
          </div>

          <p className="step-lead">{currentStep.instruction}</p>
          <p className="step-detail">{currentStep.detail}</p>

          <div className="timer-card">
            <div>
              <span className="section-kicker">厨房计时器</span>
              <h3>{formatTimer(timer.state === 'idle' ? suggestedMinutes * 60 : timer.secondsLeft)}</h3>
              {timerActive && <p>{timer.label}{timer.state === 'paused' ? ' · 已暂停' : ''}</p>}
              {timer.state === 'finished' && <p role="status">时间到 · {timer.label}</p>}
            </div>
            {timerActive ? (
              <div className="timer-actions">
                <button type="button" className="primary-button" onClick={timer.state === 'running' ? timer.pause : timer.resume}>
                  {timer.state === 'running' ? '暂停计时' : '继续计时'}
                </button>
                <button type="button" className="ghost-button" onClick={timer.cancel}>取消计时</button>
              </div>
            ) : (
              <form
                key={currentStepIndex}
                className="timer-duration-form"
                onInput={(event) => event.currentTarget.querySelector<HTMLInputElement>('[name="seconds"]')?.setCustomValidity('')}
                onSubmit={(event) => {
                  event.preventDefault()
                  const data = new FormData(event.currentTarget)
                  const seconds = Number(data.get('minutes')) * 60 + Number(data.get('seconds'))
                  if (seconds > 0) {
                    timer.start(seconds, currentStep.title)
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
            )}
            {timer.lockScreenMessage && (
              <div className="timer-lock-screen">
                <p role="status">{timer.lockScreenMessage}</p>
                <button type="button" className="ghost-button small-button" onClick={() => void timer.enableLockScreen()}>
                  开启锁屏提醒
                </button>
              </div>
            )}
          </div>

          <div className="step-nav">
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
        </section>

        <section className="panel cook-page-section cook-media-section" data-page-kind="media">
          <div className="page-module-heading">
            <span className="section-kicker">页面 02</span>
            <h3>动作演示</h3>
          </div>

          {currentStep.video && (
            <section className="step-video-card">
              <div className="step-video-head">
                <div>
                  <span className="section-kicker">
                    {playableStepMedia.kind === 'image' ? '本地离线演示' : '教学视频'}
                  </span>
                  <h3>{playableStepMedia.kind === 'external' ? '打开原视频对照跟做' : '边看边做'}</h3>
                </div>
              </div>
              {playableStepMedia.kind === 'image' ? (
                <img
                  className="step-video-player step-media-image"
                  src={playableStepMedia.url}
                  alt={`${currentStep.title} 离线动作演示`}
                />
              ) : playableStepMedia.kind === 'video' ? (
                <StepClipPlayer
                  key={[currentStepIndex, playableStepMedia.url, stepVideoSegment?.startSeconds, stepVideoSegment?.endSeconds].join(':')}
                  url={playableStepMedia.url}
                  poster={currentStep.video.posterUrl}
                  segment={stepVideoSegment}
                />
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
              <p className="step-video-caption">{currentStep.video.caption}</p>
              {currentStep.video.creditUrl && (
                <a className="video-credit-link" href={currentStep.video.creditUrl} target="_blank" rel="noreferrer">
                  {currentStep.video.creditLabel ?? '打开原始链接'}
                </a>
              )}
            </section>
          )}

          <div className="demo-board">
            {currentStep.demoFrames.map((frame, index) => (
              <article key={frame} className="demo-frame">
                <span>{`动作 ${index + 1}`}</span>
                <strong>{frame}</strong>
              </article>
            ))}
          </div>

          <div className="step-insight-grid">
            <article className="info-card emphasis-card">
              <span>观察重点</span>
              <strong>{currentStep.sensoryCue}</strong>
              <ul>
                {currentStep.checkpoints.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>

            <article className="info-card">
              <span>最容易翻车的地方</span>
              <ul>
                {currentStep.commonMistakes.map((mistake) => (
                  <li key={mistake}>{mistake}</li>
                ))}
              </ul>
            </article>
          </div>
        </section>
      </div>

      <aside className="panel coach-panel cook-page-section cook-support-section" data-page-kind="coach">
        <div className="page-module-heading">
          <span className="section-kicker">页面 03</span>
          <h3>语音与教练</h3>
        </div>

        <section className="coach-note coach-note-accent">
          <span className="section-kicker">实时提醒</span>
          <h3>AI 厨房教练</h3>
          <p>{liveCoachNote}</p>
        </section>

        <section className="voice-panel">
          <div className="voice-header">
            <div>
              <span className="section-kicker">免手动操作</span>
              <h3>语音控制</h3>
            </div>
            <button
              className={`toggle-button voice-toggle ${voiceEnabled ? 'voice-toggle-active' : ''}`}
              onClick={onToggleVoice}
              aria-pressed={voiceEnabled}
            >
              <span className="voice-toggle-dot" aria-hidden="true" />
              <span>{voiceEnabled ? '持续监听中' : '开启监听'}</span>
            </button>
          </div>
          <p>
            {voiceStatus === 'unsupported'
              ? '当前浏览器不支持语音识别，仍然可以通过按钮操作。'
              : voiceEnabled
                ? `持续监听中：可以说“${wakeWords.join('”或“')}，下一步”，也可以直接问做菜问题。`
                : `开启后会持续监听，用语音切换步骤、朗读步骤和启动计时。当前唤醒词：${wakeWords.join(' / ')}。`}
          </p>
          {lastVoiceCommand && (
            <div className="last-command">
              <span>最近识别到</span>
              <strong>{lastVoiceCommand}</strong>
            </div>
          )}
        </section>

        <section className="prompt-panel">
          <span className="section-kicker">一键求助</span>
          <h3>先问最常见的问题</h3>
          <div className="prompt-grid">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                className="prompt-chip"
                onClick={() => onPromptClick(prompt)}
                disabled={isAssistantLoading}
              >
                {prompt}
              </button>
            ))}
          </div>
        </section>

        <section className="chat-panel">
          <div className="chat-log">
            {messages.map((message) => (
              <article
                key={message.id}
                className={`chat-bubble ${
                  message.role === 'assistant' ? 'assistant-bubble' : 'user-bubble'
                }`}
              >
                <span>{message.role === 'assistant' ? 'AI 教练' : '我'}</span>
                <p>{message.text}</p>
              </article>
            ))}
            {isAssistantLoading && (
              <article className="chat-bubble assistant-bubble">
                <span>AI 教练</span>
                <p>正在结合当前菜谱和步骤状态生成回复...</p>
              </article>
            )}
          </div>

          <form
            className="chat-form"
            onSubmit={(event) => {
              event.preventDefault()
              onAssistantSubmit()
            }}
          >
            <textarea
              value={assistantInput}
              onChange={(event) => onAssistantInputChange(event.target.value)}
              rows={3}
              placeholder="例如：这一步做到什么程度算好？或者：太咸了怎么办？"
            />
            <button className="primary-button" type="submit" disabled={isAssistantLoading}>
              {isAssistantLoading ? 'AI 正在思考...' : '问 AI 教练'}
            </button>
          </form>
        </section>

        <section className="rescue-panel">
          <span className="section-kicker">快捷补救</span>
          <h3>常见翻车一键处理</h3>
          <div className="prompt-grid">
            {selectedRecipe.rescueTips.map((tip) => (
              <button
                key={tip.issue}
                className="prompt-chip rescue-chip"
                onClick={() => onPromptClick(tip.issue)}
                disabled={isAssistantLoading}
              >
                {tip.issue}
              </button>
            ))}
          </div>
        </section>
      </aside>
    </main>
  )
}
