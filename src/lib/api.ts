import type {
  CookingHistoryEntry,
  AuthSession,
  ImportJobState,
  ImportSourceType,
  MissingIngredient,
  PrepPlan,
  Recipe,
  RecipeDraftPayload,
  RecipeFilters,
  VoiceInterpretation,
} from '../types.js'

export const API_BASE_URL_STORAGE_KEY = 'kitchen-helper:api-base-url'
const AUTH_STORAGE_KEY = 'kitchen-helper:auth'

const bundledApiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').trim()

function normalizeApiBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

export function getConfiguredApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    return normalizeApiBaseUrl(bundledApiBaseUrl)
  }

  const storedUrl = window.localStorage.getItem(API_BASE_URL_STORAGE_KEY)
  return normalizeApiBaseUrl(storedUrl || bundledApiBaseUrl)
}

export function setConfiguredApiBaseUrl(value: string): string {
  const normalized = normalizeApiBaseUrl(value)

  if (typeof window !== 'undefined') {
    if (normalized) {
      window.localStorage.setItem(API_BASE_URL_STORAGE_KEY, normalized)
    } else {
      window.localStorage.removeItem(API_BASE_URL_STORAGE_KEY)
    }
  }

  return getConfiguredApiBaseUrl()
}

export function resetConfiguredApiBaseUrl(): string {
  return setConfiguredApiBaseUrl('')
}

function buildApiUrl(path: string): string {
  const apiBaseUrl = getConfiguredApiBaseUrl()

  if (!apiBaseUrl) {
    return path
  }

  return `${apiBaseUrl.replace(/\/$/, '')}${path}`
}

export function buildMediaProxyUrl(url: string, referer?: string): string {
  const trimmedUrl = url.trim()
  if (!trimmedUrl || !/^https?:\/\//i.test(trimmedUrl)) {
    return trimmedUrl
  }

  const params = new URLSearchParams({ url: trimmedUrl })
  if (referer?.trim()) {
    params.set('referer', referer.trim())
  }

  return buildApiUrl(`/api/media/proxy?${params.toString()}`)
}

export async function reviewMedia(id:string){
  const token=getAuthSession()?.token
  const res=await fetch(buildApiUrl('/api/community/media/'+encodeURIComponent(id)),{headers:{Authorization:'Bearer '+token}})
  if(!res.ok||token!==getAuthSession()?.token)throw new Error('媒体读取失败')
  return URL.createObjectURL(await res.blob())
}
function getAuthSession(): AuthSession | null {
  if (typeof window === 'undefined') {
    return null
  }

  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) {
      return null
    }

    const parsed = JSON.parse(raw) as AuthSession
    if (parsed?.token && parsed?.user?.id) {
      return parsed
    }

    return null
  } catch {
    return null
  }
}

export function parseServerAddress(input: string): string | null {
  let value = input.trim()
  if (/^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\/?$/.test(value)) value = 'http://' + value
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\?#]/.test(value)) return null
  try {
    const url = new URL(value)
    if (url.username || url.password || url.port === '0') return null
    return normalizeApiBaseUrl(url.href)
  } catch {
    return null
  }
}

export async function testApiServer(baseUrl: string, signal: AbortSignal) {
  const response = await fetch(normalizeApiBaseUrl(baseUrl) + '/api/health', { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('服务器返回 HTTP ' + response.status + '，请核对地址和端口。')
  const payload = await response.json()
  if (payload?.status !== 'ok') throw new Error('服务状态异常，请检查后端。')
}

export async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const token = getAuthSession()?.token
  const response = await fetch(buildApiUrl(input), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  })

  if (token && token !== getAuthSession()?.token) throw new Error('登录状态已改变。')
  if (response.status === 401 && token && input !== '/api/auth/login') {
    window.dispatchEvent(new Event('kitchen-session-expired'))
  }
  if (!response.ok) {
    let message = '请求失败，请稍后再试。'

    try {
      const payload = (await response.json()) as { message?: string }
      if (payload.message) {
        message = payload.message
      }
    } catch {
      // Ignore JSON parse failures and keep the fallback message.
    }

    throw new Error(message)
  }

  return (await response.json()) as T
}

export async function loginOrRegister(identifier: string, password: string, mode: 'login' | 'register'): Promise<AuthSession> {
  const session = await requestJson<AuthSession>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password, mode }),
  })

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session))
  }

  return session
}

export async function logoutSession(): Promise<void> {
  await requestJson<{ status: string }>('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(AUTH_STORAGE_KEY)
  }
}

export function fetchRecipe(id: string, signal: AbortSignal) {
  return requestJson<Recipe>(`/api/recipes/${encodeURIComponent(id)}`, { signal })
}

export async function fetchRecipes(filters: RecipeFilters = {}): Promise<Recipe[]> {
  const params = new URLSearchParams()

  if (filters.query?.trim()) {
    params.set('query', filters.query.trim())
  }
  if (filters.difficulty && filters.difficulty !== '全部') {
    params.set('difficulty', filters.difficulty)
  }
  if (filters.timeLimit && filters.timeLimit !== '全部') {
    params.set('timeLimit', String(filters.timeLimit))
  }

  const suffix = params.toString() ? `?${params.toString()}` : ''
  return requestJson<Recipe[]>(`/api/recipes${suffix}`)
}

export async function fetchHistory(): Promise<CookingHistoryEntry[]> {
  return requestJson<CookingHistoryEntry[]>('/api/history')
}

export async function recordCompletion(recipeId: string): Promise<CookingHistoryEntry> {
  return requestJson<CookingHistoryEntry>('/api/history', {
    method: 'POST',
    body: JSON.stringify({ recipeId }),
  })
}

export async function fetchRecommendations(excludeRecipeId?: string, refresh = false): Promise<Recipe[]> {
  const params = new URLSearchParams()

  if (refresh) params.set('refresh','1')
  if (excludeRecipeId) {
    params.set('excludeRecipeId', excludeRecipeId)
  }

  const suffix = params.toString() ? `?${params.toString()}` : ''
  return requestJson<Recipe[]>(`/api/recommendations${suffix}`)
}

export async function fetchPrepPlan(
  recipeId: string,
  servings: number,
  missingIngredients: MissingIngredient[] = [],
): Promise<PrepPlan> {
  return requestJson<PrepPlan>(`/api/recipes/${encodeURIComponent(recipeId)}/prep-plan`, {
    method: 'POST',
    body: JSON.stringify({ servings, missingIngredients }),
  })
}

export async function createRecipeDraft(payload: RecipeDraftPayload): Promise<Recipe> {
  return requestJson<Recipe>('/api/recipes', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateRecipeVisibility(
  recipeId: string,
  visibility: 'public' | 'private',
): Promise<Recipe> {
  return requestJson<Recipe>(`/api/recipes/${encodeURIComponent(recipeId)}/visibility`, {
    method: 'POST',
    body: JSON.stringify({ visibility }),
  })
}

export async function askAssistant(
  recipeId: string,
  stepIndex: number,
  question: string,
  onDelta: (delta: string) => void,
  signal: AbortSignal,
): Promise<string> {
  const token = getAuthSession()?.token
  const response = await fetch(buildApiUrl('/api/assistant/reply'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ recipeId, stepIndex, question, stream: true }),
    signal,
  })
  if (!response.ok || !response.body) throw new Error('AI 教练暂时无法回复。')
  if (response.headers.get('content-type')?.includes('application/json')) {
    const { answer } = await response.json()
    onDelta(answer)
    return answer
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let answer = ''
  while (true) {
    const { value, done } = await reader.read()
    const delta = decoder.decode(value, { stream: !done })
    answer += delta
    if (delta) onDelta(delta)
    if (done) return answer
  }
}
export async function interpretVoiceTranscript(
  transcript: string,
): Promise<VoiceInterpretation> {
  return requestJson<VoiceInterpretation>('/api/voice/interpret', {
    method: 'POST',
    body: JSON.stringify({ transcript }),
  })
}

export async function importRecipeFromLink(url: string): Promise<{
  recipe: Recipe
  source: {
    url: string
    title: string
    sourceType: 'article' | 'video' | 'unknown'
  }
}> {
  return requestJson<{
    recipe: Recipe
    source: {
      url: string
      title: string
      sourceType: 'article' | 'video' | 'unknown'
    }
  }>('/api/imports/from-link', {
    method: 'POST',
    body: JSON.stringify({ url }),
  })
}

export type ImportTask = {
  id: string
  url: string
  sourceType: ImportSourceType
  startedAt: number
  submitted: boolean
}

export function importStorageKey() {
  return `kitchen-helper:pending-import:${getConfiguredApiBaseUrl()}:${getAuthSession()?.user.id ?? 'guest'}`
}

export function requestImport(task: ImportTask, signal: AbortSignal) {
  return task.submitted
    ? requestJson<ImportJobState>(`/api/imports/jobs/${task.id}`, { signal, cache: 'no-store' })
    : requestJson<ImportJobState>('/api/imports/jobs', {
        method: 'POST',
        body: JSON.stringify({ id: task.id, sourceType: task.sourceType, url: task.url }),
        signal,
      })
}
