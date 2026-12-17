type VideoRange = { startSeconds: number; endSeconds: number }

export type TimedTextSegment = VideoRange & { text: string }
export type TimelineChapter = {
  title: string
  startSeconds: number
  endSeconds?: number
}

type StepText = { title: string; instruction: string }
type TimedHint = { title: string; action: string; startSeconds?: number; endSeconds?: number }
type Candidate = VideoRange & { score: number }
type TimelineSource = {
  transcriptSegments: TimedTextSegment[]
  timelineChapters: TimelineChapter[]
  durationSeconds?: number
}

const insignificantBigrams = new Set([
  '这个', '然后', '一下', '我们', '可以', '开始', '步骤', '视频', '继续', '注意', '接着', '最后',
])

// A dish name in the introduction can share several bigrams with a real step.
// When the step names a specific action, require evidence for that action too.
const specificActions = [
  /洗[净干]|清洗|冲洗|洗一洗/u,
  /切.{0,4}[块片丁丝段末]|剁碎|切碎/u,
  /打散|打匀|搅打|打均匀/u,
  /下锅|入锅|(?:放|倒)[^，。]{0,5}锅/u,
  /收汁|收浓|汤汁浓稠/u,
  /出汁|出汤|出水|炒软|炒烂|汁水出来/u,
  /凝固|定型|炒熟|断生/u,
  /盛出|出锅|装盘|捞出/u,
]

function terms(text: string): Set<string> {
  text = text.replace(/胡罗卜/g, '胡萝卜').replace(/鸡胸肉|鸡肉丁|鸡胸丁/g, '鸡丁')
    .replace(/碗汁|酱汁|调味汁/g, '料汁').replace(/滑炒|滑油|划熟|滑熟/g, '滑熟')
    .replace(/切成小丁|切小丁/g, '切丁').replace(/捞出来|捞出/g, '盛出')
  const tokens = new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? [])
  for (const block of text.match(/\p{Script=Han}+/gu) ?? []) {
    const chars = [...block]
    for (let index = 0; index < chars.length - 1; index += 1) {
      const pair = chars[index] + chars[index + 1]
      if (!insignificantBigrams.has(pair)) tokens.add(pair)
    }
  }
  return tokens
}

function similarity(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0
  let common = 0
  for (const term of left) {
    if (right.has(term)) common += 1
  }
  return common / Math.sqrt(left.size * right.size)
}

function sourceRanges(source: TimelineSource) {
  const duration = source.durationSeconds && source.durationSeconds > 0 ? source.durationSeconds : Infinity
  const normalize = (segment: TimedTextSegment): TimedTextSegment | null => {
    const { startSeconds, text } = segment
    const endSeconds = Math.min(segment.endSeconds, duration)
    if (!text.trim() || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)
      || startSeconds < 0 || endSeconds - startSeconds < 0.5) return null
    return { startSeconds, endSeconds, text }
  }
  const chapters = source.timelineChapters
    .filter((chapter) => Number.isFinite(chapter.startSeconds) && chapter.startSeconds >= 0)
    .sort((left, right) => left.startSeconds - right.startSeconds)
  return {
    chapters: chapters.map((chapter, index) => normalize({
      startSeconds: chapter.startSeconds,
      endSeconds: chapter.endSeconds ?? chapters[index + 1]?.startSeconds ?? duration,
      text: chapter.title,
    })).filter((chapter) => chapter !== null),
    segments: source.transcriptSegments.map(normalize)
      .filter((segment) => segment !== null)
      .sort((left, right) => left.startSeconds - right.startSeconds || left.endSeconds - right.endSeconds),
  }
}

// Without a model we can still expose the original, timed cooking instructions.
// Preserve the source wording and times. Do not invent steps for untimed pages.
export function timedDraftClips(source: TimelineSource): TimedTextSegment[] {
  const { chapters, segments } = sourceRanges(source)
  const cooking = /切|焯|剁|洗|沥|腌|煮|蒸|炖|焖|烤|煎|炸|拌|揉|搅|打散|倒入|翻炒|炒熟|炒出|下锅|入锅|出锅|盛出|装盘|调味|加盐|收汁|关火|开火|改刀|备菜|备料|起锅|热油/
  const usable = (cues: TimedTextSegment[]) => cues.filter(({ text }) => cooking.test(text)
    && !/大家好|今天.{0,6}(分享|教|做)|点赞|关注|订阅/.test(text))
  const chapterSteps = usable(chapters)
  const selected = chapterSteps.length >= 2 ? chapterSteps : usable(segments)
  const clips: TimedTextSegment[] = []
  for (const cue of selected) {
    const startSeconds = Math.max(cue.startSeconds, clips.at(-1)?.endSeconds ?? 0)
    if (cue.endSeconds - startSeconds < 0.5) continue
    clips.push({ ...cue, startSeconds })
  }
  return clips
}

function stepCandidates(
  step: StepText,
  { chapters, segments }: ReturnType<typeof sourceRanges>,
  hints: TimedHint[],
): Candidate[] {
  const titleTerms = terms(step.title)
  const actionTerms = terms(step.instruction)
  const titleCues = specificActions.filter((cue) => cue.test(step.title))
  const stepCues = titleCues.length ? titleCues : specificActions.filter((cue) => cue.test(step.instruction))
  // Short ASR cues split nouns from actions. Require two independent cues for a paraphrase.
  const description = step.title + step.instruction
  const vegetables = [...new Set(description.match(/胡萝卜|黄瓜|土豆|青椒|洋葱|西红柿|番茄|芹菜|茄子|莴笋|西葫芦/g))]
  const pairedAction = (text: string) => {
    if (/切|备菜/.test(step.title) && vegetables.filter(v => text.includes(v)).length >= 2
      && /切|小丁|薄片|细丝/.test(text)) return true
    if (/滑油|滑炒|滑熟/.test(description) && /下锅/.test(text) && /滑熟|划熟|滑散|划散|拨散|剥散/.test(text)) return true
    if (/爆香|炒香/.test(description) && /炒香|爆香/.test(text)
      && ['葱','姜','蒜','花椒','豆瓣','辣椒'].some(v => description.includes(v) && text.includes(v))) return true
    return false
  }
  const scoreText = (text: string) => {
    if (pairedAction(text)) return 0.59
    if (stepCues.length && !stepCues.some((cue) => cue.test(text))) return 0
    const candidateTerms = terms(text)
    return Math.max(similarity(titleTerms, candidateTerms), similarity(actionTerms, candidateTerms))
  }
  const nearbyHints = hints.filter((hint) => scoreText(hint.title + ' ' + hint.action) >= 0.4)
  const candidates: Candidate[] = []
  const addCandidate = (range: VideoRange, score: number, minimum: number) => {
    if (score < minimum) return
    const corroborated = nearbyHints.some(({ startSeconds, endSeconds }) =>
      startSeconds !== undefined && endSeconds !== undefined
      && Math.abs(startSeconds - range.startSeconds) <= 1.5
      && Math.abs(endSeconds - range.endSeconds) <= 1.5,
    )
    candidates.push({ startSeconds: range.startSeconds, endSeconds: range.endSeconds, score: score + (corroborated ? 0.04 : 0) })
  }

  for (const chapter of chapters) addCandidate(chapter, scoreText(chapter.text), 0.42)

  for (let firstIndex = 0; firstIndex < segments.length; firstIndex += 1) {
    const first = segments[firstIndex]
    let endSeconds = first.startSeconds
    let text = ''
    for (let lastIndex = firstIndex; lastIndex < Math.min(firstIndex + 6, segments.length); lastIndex += 1) {
      const last = segments[lastIndex]
      if (lastIndex > firstIndex && (last.startSeconds - endSeconds > 4 || last.endSeconds - first.startSeconds > 45)) break
      endSeconds = Math.max(endSeconds, last.endSeconds)
      text += ' ' + last.text
      // Prefer a tight clip when an adjacent caption adds little evidence.
      const score = scoreText(text) - (lastIndex - firstIndex) * 0.035
      addCandidate({ startSeconds: first.startSeconds, endSeconds }, score, 0.34)
    }
  }

  candidates.sort((left, right) => right.score - left.score || left.endSeconds - right.endSeconds || left.startSeconds - right.startSeconds)
  const distinct = new Map<string, Candidate>()
  for (const candidate of candidates) {
    const key = [candidate.startSeconds, candidate.endSeconds].join(':')
    if (!distinct.has(key)) distinct.set(key, candidate)
    if (distinct.size >= 24) break
  }
  return [...distinct.values()]
}

export function matchVideoTimeline(
  steps: StepText[],
  source: TimelineSource,
  hints: TimedHint[] = [],
): Array<VideoRange | undefined> {
  const ranges = sourceRanges(source)
  type Path = { end: number; score: number; clips: Array<VideoRange | undefined> }
  let paths: Path[] = [{ end: 0, score: 0, clips: [] }]

  for (const step of steps) {
    const options = paths.map((path) => ({ ...path, clips: [...path.clips, undefined] }))
    for (const candidate of stepCandidates(step, ranges, hints)) {
      // Subtitle cues can overlap slightly. Trim the overlap without reusing the previous clip.
      const previous = paths.findLast((path) =>
        path.end <= candidate.startSeconds + 0.35 && candidate.endSeconds - path.end >= 0.5,
      )
      if (!previous) continue
      const clip = { startSeconds: Math.max(previous.end, candidate.startSeconds), endSeconds: candidate.endSeconds }
      options.push({ end: clip.endSeconds, score: previous.score + candidate.score, clips: [...previous.clips, clip] })
    }

    // An earlier ending path with a higher score can serve all later steps just as well.
    options.sort((left, right) => left.end - right.end || right.score - left.score)
    let best = -Infinity
    paths = options.filter(({ score }) => {
      if (score <= best) return false
      best = score
      return true
    })
  }

  return paths.at(-1)!.clips
}

export function cueRange(cues: TimedTextSegment[], first: number, last: number, previous: number) {
  if (!Number.isInteger(first) || !Number.isInteger(last) || first <= previous ||
      first < 0 || last < first || last >= cues.length) return
  const startSeconds = Math.max(cues[first].startSeconds, cues[previous]?.endSeconds ?? 0)
  const endSeconds = cues[last].endSeconds
  if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || endSeconds-startSeconds < 0.5) return
  return {startSeconds,endSeconds}
}
