import { useRef, useState } from 'react'

export type StepVideoSegment = { startSeconds: number; endSeconds: number }

// Decoders may round seek targets to the nearest timestamp tick.
const seekTolerance = 0.001

export function StepClipPlayer({
  url,
  poster,
  segment,
}: {
  url: string
  poster?: string
  segment?: StepVideoSegment
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const playableRange = useRef<StepVideoSegment | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  const prepare = (video: HTMLVideoElement) => {
    if (!segment) return
    const endSeconds = Math.min(video.duration, segment.endSeconds)
    if (!Number.isFinite(endSeconds) || endSeconds <= segment.startSeconds) {
      setFailed(true)
      return
    }
    playableRange.current = { startSeconds: segment.startSeconds, endSeconds }
    video.currentTime = segment.startSeconds
    setReady(true)
  }

  const constrainPlayback = (video: HTMLVideoElement) => {
    const range = playableRange.current
    if (!range) return
    if (video.currentTime < range.startSeconds - seekTolerance) {
      video.currentTime = range.startSeconds
    } else if (video.currentTime >= range.endSeconds - seekTolerance) {
      video.pause()
      if (video.currentTime > range.endSeconds + seekTolerance) video.currentTime = range.endSeconds
    }
  }

  const restartIfEnded = (video: HTMLVideoElement) => {
    const range = playableRange.current
    if (range && video.currentTime >= range.endSeconds - seekTolerance) video.currentTime = range.startSeconds
  }

  const replay = () => {
    const video = videoRef.current
    const range = playableRange.current
    if (!video || !range) return
    video.currentTime = range.startSeconds
    void video.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setFailed(true)
    })
  }

  if (failed) return <p role="status" className="step-video-segment">片段暂时无法播放，可打开下方的视频来源。</p>

  return (
    <>
      <video
        ref={videoRef}
        className="step-video-player"
        src={url}
        poster={poster}
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={(event) => prepare(event.currentTarget)}
        onTimeUpdate={(event) => constrainPlayback(event.currentTarget)}
        onSeeking={(event) => constrainPlayback(event.currentTarget)}
        onPlay={(event) => restartIfEnded(event.currentTarget)}
        onError={() => setFailed(true)}
      >
        当前设备无法播放，请打开原视频。
      </video>
      {segment && (
        <button type="button" className="ghost-button" onClick={replay} disabled={!ready}>
          播放本步片段
        </button>
      )}
    </>
  )
}
