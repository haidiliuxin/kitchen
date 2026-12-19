import { planAction } from './cookingAgent.js'
import { playbackKey, preparePlayback } from './playback.js'
import { installCommunity, isReviewer } from './community.js'
import { EdgeTTS } from 'node-edge-tts'
import 'dotenv/config'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import express from 'express'
import { getUserByToken, registerOrLoginUser, revokeAuthToken } from './auth.js'
import type { AuthUser } from './auth.js'
import { getAiRuntimeInfo, getKitchenCoachReply } from './ai.js'
import { createDatabase, databaseFilePath } from './database.js'
import { importRecipeFromUrl } from './importer.js'
import { ImportJobs } from './import-jobs.js'
import {
  createPrepPlan,
  getCookingHistory,
  getRecommendations,
  getRecipeById,
  listRecipes,
  recordCookingCompletion,
  saveImportedRecipe,
  saveUserRecipe,
  updateRecipeVisibility,
} from './repository.js'
import type { Difficulty, Recipe } from '../src/types.js'

const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? '0.0.0.0'
const app = express()
const db = createDatabase()
const configuredWakeWords = (process.env.VOICE_WAKE_WORDS ?? '小白下厨,小白教练')
  .split(/[,\n]/)
  .map((item) => item.trim())
  .filter(Boolean)

function getBearerToken(request: express.Request): string | null {
  const authorization = request.headers.authorization
  if (!authorization?.startsWith('Bearer ')) {
    return null
  }

  const token = authorization.slice('Bearer '.length).trim()
  return token || null
}

function getRequestUser(request: express.Request): AuthUser | null {
  const token = getBearerToken(request)
  return token ? getUserByToken(db, token) : null
}

function getRequestUserId(request: express.Request): string | null {
  return getRequestUser(request)?.id ?? null
}

function requireRequestUser(request: express.Request, response: express.Response): AuthUser | null {
  const user = getRequestUser(request)
  if (!user) {
    response.status(401).json({ message: '请先登录。' })
    return null
  }

  return user
}

function createUserRecipeFromPayload(payload: unknown, ownerUserId: string): Recipe {
  const record = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
  const valid=(v:unknown,max:number)=>typeof v==='string' && v.trim().length>0 && v.length<=max
  if(!valid(record.title,100)||!valid(record.description,1000)||typeof record.servings!=='number'||!Number.isInteger(record.servings)||record.servings<1||record.servings>12)
    throw new Error('请填写菜名（100字以内）、简介（1000字以内）和1至12人份')
  if(Array.isArray(record.steps)&&record.steps.some(s=>s?.durationMinutes!==undefined&&(!Number.isInteger(s.durationMinutes)||s.durationMinutes<1||s.durationMinutes>1440)))
    throw new Error('每步时长请填写1至1440的整数分钟')
  if(!Array.isArray(record.ingredients)||record.ingredients.length>100||record.ingredients.some(i=>!valid(i?.name,100)||!valid(i?.amount,100))
    ||!Array.isArray(record.steps)||record.steps.length>100||record.steps.some(i=>!valid(i?.instruction,2000)))
    throw new Error('食材名称、用量和步骤必填，最多100项，每步最多2000字')
  const title = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : '我的新菜谱'
  const description = typeof record.description === 'string' && record.description.trim()
    ? record.description.trim()
    : '由用户手动创建的菜谱。'
  const servings = typeof record.servings === 'number' && Number.isFinite(record.servings)
    ? Math.max(1, Math.min(12, Math.round(record.servings)))
    : 2
  const difficulty: Difficulty =
    record.difficulty === '轻松进阶' || record.difficulty === '周末进阶' || record.difficulty === '零失败'
      ? record.difficulty
      : '零失败'
  const ingredients = Array.isArray(record.ingredients)
    ? record.ingredients
        .map((item) => {
          const ingredient = item && typeof item === 'object' ? item as Record<string, unknown> : {}
          const name = typeof ingredient.name === 'string' ? ingredient.name.trim() : ''
          const amount = typeof ingredient.amount === 'string' ? ingredient.amount.trim() : ''
          return name ? { name, amount: amount || '约 100 克' } : null
        })
        .filter((item): item is { name: string; amount: string } => item !== null)
    : []
  const steps = Array.isArray(record.steps)
    ? record.steps
        .map((item, index) => {
          const step = item && typeof item === 'object' ? item as Record<string, unknown> : {}
          const title = typeof step.title === 'string' && step.title.trim()
            ? step.title.trim()
            : `第 ${index + 1} 步`
          const instruction = typeof step.instruction === 'string' && step.instruction.trim()
            ? step.instruction.trim()
            : title
          return {
            title,
            instruction,
            detail: typeof step.detail === 'string' && step.detail.trim() ? step.detail.trim() : instruction,
            durationMinutes:
              typeof step.durationMinutes === 'number' && Number.isFinite(step.durationMinutes)
                ? Math.max(1, Math.round(step.durationMinutes))
                : 3,
            sensoryCue: typeof step.sensoryCue === 'string' && step.sensoryCue.trim()
              ? step.sensoryCue.trim()
              : '观察状态稳定后再进入下一步。',
            checkpoints: ['确认这一步已经完成'],
            commonMistakes: ['不要着急跳到下一步'],
            demoFrames: [title, instruction.slice(0, 24) || title, '完成后再继续'] as [string, string, string],
            voiceover: `${title}。${instruction}`,
          }
        })
        .filter((step) => step.instruction.trim())
    : []

  if (ingredients.length === 0) {
    throw new Error('至少需要填写 1 个食材。')
  }

  if (steps.length === 0) {
    throw new Error('至少需要填写 1 个步骤。')
  }

  return {
    id: `user-${ownerUserId.slice(0, 8)}-${Date.now()}`,
    title,
    subtitle: typeof record.subtitle === 'string' && record.subtitle.trim()
      ? record.subtitle.trim()
      : '自己创建的菜谱',
    scene: typeof record.scene === 'string' && record.scene.trim() ? record.scene.trim() : '自定义做饭任务',
    difficulty,
    duration: steps.reduce((sum, step) => sum + step.durationMinutes, 0),
    servings,
    highlight: typeof record.highlight === 'string' && record.highlight.trim()
      ? record.highlight.trim()
      : '这是你自己整理的做饭流程。',
    riskNote: typeof record.riskNote === 'string' && record.riskNote.trim()
      ? record.riskNote.trim()
      : '第一次做建议边看步骤边确认状态。',
    description,
    tags: Array.isArray(record.tags)
      ? record.tags.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 6)
      : ['自制菜谱'],
    searchTokens: [title, ...ingredients.map((ingredient) => ingredient.name)],
    tools: Array.isArray(record.tools)
      ? record.tools.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 8)
      : ['锅', '碗', '铲子'],
    ingredients,
    substitutions: [],
    rescueTips: [],
    steps,
    palette: {
      start: '#fed7aa',
      end: '#fb923c',
    },
    visibility: 'private',
    sourceType: 'user',
    ownerUserId,
  }
}

function normalizeSpeechText(value: string): string {
  return value.replace(/[，。！？、；：,.!?;:"'“”‘’\s]/g, '').toLowerCase()
}

function interpretVoiceTranscript(transcript: string) {
  const trimmedTranscript = transcript.trim()
  const normalizedTranscript = normalizeSpeechText(trimmedTranscript)
  const matchedWakeWord = configuredWakeWords.find((wakeWord) =>
    normalizedTranscript.includes(normalizeSpeechText(wakeWord)),
  )

  if (!matchedWakeWord) {
    return {
      activated: false,
      wakeWords: configuredWakeWords,
      transcript: trimmedTranscript,
      cleanedTranscript: '',
      matchedWakeWord: null,
    }
  }

  const matchedWakeWordNormalized = normalizeSpeechText(matchedWakeWord)
  const cleanedTranscript = trimmedTranscript
    .replace(new RegExp(matchedWakeWord, 'g'), '')
    .trim()
  const cleanedNormalizedTranscript = normalizedTranscript.replace(matchedWakeWordNormalized, '').trim()

  return {
    activated: true,
    wakeWords: configuredWakeWords,
    transcript: trimmedTranscript,
    cleanedTranscript: cleanedTranscript || cleanedNormalizedTranscript,
    matchedWakeWord,
  }
}

app.use((request, response, next) => {
  const origin = typeof request.headers.origin === 'string' ? request.headers.origin : '*'

  response.header('Access-Control-Allow-Origin', origin)
  response.header('Vary', 'Origin')
  response.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  response.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  response.header('Access-Control-Allow-Private-Network', 'true')

  if (request.method === 'OPTIONS') {
    response.sendStatus(204)
    return
  }

  next()
})

app.use(express.json())

const voices = new Set(['Xiaoxiao', 'Xiaoyi', 'Yunxi'])
let synthesizing = 0
app.post('/api/voice/speak', async (request, response) => {
  const { text, voice } = request.body ?? {}
  if (!voices.has(voice) || typeof text !== 'string' || !text.trim() || text.length > 600) {
    response.sendStatus(400)
    return
  }
  if (synthesizing >= 3) {
    response.sendStatus(429)
    return
  }
  synthesizing++
  try {
    const engine = new EdgeTTS({ voice: 'zh-CN-' + voice + 'Neural', lang: 'zh-CN', rate: '-4%', timeout: 9000 })
    const chunks: Buffer[] = []
    for await (const chunk of engine.streamAudio(text)) {
      if (response.destroyed) return
      if (Buffer.isBuffer(chunk)) chunks.push(chunk)
    }
    if (!chunks.length) throw new Error('Empty audio')
    response.set('Cache-Control', 'no-store').type('audio/mpeg').send(Buffer.concat(chunks))
  } catch {
    response.sendStatus(502)
  } finally {
    synthesizing--
  }
})

app.get('/api/health', (_request, response) => {
  response.json({
    status: 'ok',
    databaseFilePath,
    ai: getAiRuntimeInfo(),
    voice: {
      wakeWords: configuredWakeWords,
    },
    timestamp: new Date().toISOString(),
  })
})

installCommunity(app, db, getRequestUser)

app.post('/api/auth/login', async (request, response) => {
  const identifier = request.body?.identifier
  const password = request.body?.password

  if (typeof identifier !== 'string' || !identifier.trim()) {
    response.status(400).json({ message: 'identifier 是必填项。' })
    return
  }

  if (typeof password !== 'string' || password.length < 4) {
    response.status(400).json({ message: '密码至少需要 4 位。' })
    return
  }

  try {
    const mode = request.body.mode
    const result = await registerOrLoginUser(db, identifier, password, mode === 'register' || mode === 'login' ? mode : 'legacy')
    response.status(result.isNewUser ? 201 : 200).json(result)
  } catch (error) {
    response.status(401).json({
      message: error instanceof Error ? error.message : '登录失败。',
    })
  }
})

app.get('/api/auth/me', (request, response) => {
  const user = getRequestUser(request)
  response.json({ user })
})

app.post('/api/auth/logout', (request, response) => {
  const token = getBearerToken(request)
  if (token) {
    revokeAuthToken(db, token)
  }

  response.json({ status: 'ok' })
})

app.get('/api/recipes', (request, response) => {
  const userId = getRequestUserId(request)
  const query = typeof request.query.query === 'string' ? request.query.query : undefined
  const difficulty =
    typeof request.query.difficulty === 'string'
      ? request.query.difficulty
      : undefined
  const timeLimitParam =
    typeof request.query.timeLimit === 'string'
      ? Number(request.query.timeLimit)
      : undefined

  const recipes = listRecipes(
    db,
    {
      query,
      difficulty:
        difficulty === '全部' || difficulty === '零失败' || difficulty === '轻松进阶' || difficulty === '周末进阶'
          ? difficulty
          : undefined,
      timeLimit:
        timeLimitParam && Number.isFinite(timeLimitParam) ? timeLimitParam : undefined,
    },
    userId,
  )

  response.json(recipes)
})

app.get('/api/recipes/:recipeId', (request, response) => {
  const recipe = getRecipeById(db, request.params.recipeId, getRequestUserId(request))
  if (!recipe) {
    response.status(404).json({ message: '菜谱不存在。' })
    return
  }

  response.json(recipe)
})

app.post('/api/recipes', (request, response) => {
  const user = requireRequestUser(request, response)
  if (!user) {
    return
  }

  try {
    const recipe = createUserRecipeFromPayload(request.body, user.id)
    const savedRecipe = saveUserRecipe(db, recipe, user.id, 'private')
    response.status(201).json(savedRecipe)
  } catch (error) {
    response.status(400).json({
      message: error instanceof Error ? error.message : '创建菜谱失败。',
    })
  }
})

db.exec(`CREATE TABLE IF NOT EXISTS recipe_reviews(
 recipe_id TEXT PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
 revision TEXT NOT NULL, status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', reviewer TEXT)`)
app.post('/api/recipes/:id/edit',(req,res)=>{
  const user=requireRequestUser(req,res)
  if(!user)return
  const old=getRecipeById(db,req.params.id,user.id)
  if(!old || old.ownerUserId!==user.id)return res.sendStatus(403)
  try{
    const draft=createUserRecipeFromPayload(req.body,user.id)
    if(old.steps.some(s=>s.video) && old.steps.length!==draft.steps.length)throw new Error('分步视频需保留原步骤数量和顺序')
    const steps=draft.steps.map((step,i)=>{
      const source=req.body.steps[i].sourceIndex
      const prev=old.steps[old.steps.some(s=>s.video)||!Number.isInteger(source)?i:source]
      if(!prev)return step
      return {...prev,title:step.title,instruction:step.instruction,detail:step.detail,
        durationMinutes:step.durationMinutes,sensoryCue:step.sensoryCue,
        voiceover:step.voiceover,demoFrames:prev.title===step.title&&prev.instruction===step.instruction?prev.demoFrames:step.demoFrames}
    })
    res.json(saveImportedRecipe(db,{...old,title:draft.title,description:draft.description,servings:draft.servings,
      ingredients:draft.ingredients,searchTokens:draft.searchTokens,steps,duration:steps.reduce((s,t)=>s+t.durationMinutes,0)},user.id,'private',old.sourceType,undefined,true))
  }catch(e){res.status(400).json({message:e instanceof Error?e.message:'保存失败'})}
})
app.get('/api/reviews',(req,res)=>{
  const user=requireRequestUser(req,res)
  if(!user)return
  const mine=db.prepare('SELECT recipe_id,status,reason FROM recipe_reviews JOIN recipes ON id=recipe_id WHERE owner_user_id=?').all(user.id)
  const queue=isReviewer(user.id)?db.prepare(`SELECT v.recipe_id,v.revision,r.owner_user_id,m.mime FROM recipe_reviews v
    JOIN recipes r ON r.id=v.recipe_id LEFT JOIN recipe_media m ON m.recipe_id=r.id
    WHERE v.status='pending' ORDER BY v.rowid`).all().map(row=>({
      own:row.owner_user_id===user.id,
      revision:row.revision,mime:row.mime,recipe:getRecipeById(db,String(row.recipe_id),String(row.owner_user_id))
    })):[]
  res.json({mine,queue,admin:isReviewer(user.id)})
})
app.post('/api/reviews/:id',(req,res)=>{
  const user=requireRequestUser(req,res)
  if(!user)return
  if(!isReviewer(user.id))return res.sendStatus(403)
  const {revision,approve,reason}=req.body??{}
  if(typeof approve!=='boolean'||typeof revision!=='string'||(!approve && (typeof reason!=='string'||!reason.trim())))return res.sendStatus(400)
  const id=req.params.id
  db.exec('BEGIN IMMEDIATE')
  try{
    const changed=db.prepare(`UPDATE recipe_reviews SET status=?,reason=?,reviewer=? WHERE recipe_id=? AND revision=? AND status='pending'
      AND EXISTS(SELECT 1 FROM recipes WHERE id=? AND owner_user_id<>? AND visibility='private')`)
      .run(approve?'approved':'rejected',approve?'':reason.trim().slice(0,300),user.id,id,revision,id,user.id)
    if(!changed.changes){db.exec('ROLLBACK');return res.status(409).json({message:'稿件已变化，请刷新'})}
    if(approve)db.prepare("UPDATE recipes SET visibility='public' WHERE id=?").run(id)
    db.exec('COMMIT')
    res.json({ok:true})
  }catch(e){db.exec('ROLLBACK');throw e}
})

app.post('/api/recipes/:recipeId/visibility' , (request, response) => {
  const user = requireRequestUser(request, response)
  if (!user) {
    return
  }

  const visibility = request.body?.visibility
  if (visibility !== 'public' && visibility !== 'private') {
    response.status(400).json({ message: 'visibility 必须是 public 或 private。' })
    return
  }

  const id=request.params.recipeId
  const current=getRecipeById(db,id,user.id)
  if(!current||current.ownerUserId!==user.id)return response.sendStatus(403)
  if(visibility==='public'){
    if(current.visibility!=='private')return response.sendStatus(409)
    try{createUserRecipeFromPayload(current,user.id)}catch(e){return response.status(400).json({message:e instanceof Error?e.message:'请补全菜谱'})}
    db.prepare("INSERT OR REPLACE INTO recipe_reviews(recipe_id,revision,status) VALUES(?,lower(hex(randomblob(16))),'pending')").run(id)
    return response.json(current)
  }
  db.prepare('DELETE FROM recipe_reviews WHERE recipe_id=?').run(id)
  const recipe = updateRecipeVisibility(db,id,user.id,'private')
  if (!recipe) {
    response.status(404).json({ message: '菜谱不存在，或你没有权限修改。' })
    return
  }

  response.json(recipe)
})

app.post('/api/recipes/:recipeId/prep-plan', (request, response) => {
  const recipeId = request.params.recipeId
  const requestedServings = Number(request.body?.servings ?? 1)
  const missingIngredients = Array.isArray(request.body?.missingIngredients)
    ? request.body.missingIngredients
        .map((item: unknown) => {
          if (!item || typeof item !== 'object') {
            return null
          }

          const record = item as { name?: unknown; amount?: unknown }
          if (typeof record.name !== 'string' || !record.name.trim()) {
            return null
          }

          return {
            name: record.name.trim(),
            amount: typeof record.amount === 'string' ? record.amount.trim() : '',
          }
        })
        .filter((item: { name: string; amount: string } | null): item is { name: string; amount: string } => item !== null)
    : []

  if (!Number.isFinite(requestedServings) || requestedServings < 1) {
    response.status(400).json({ message: 'servings 必须是大于 0 的数字。' })
    return
  }

  const plan = createPrepPlan(
    db,
    recipeId,
    requestedServings,
    getRequestUserId(request),
    missingIngredients,
  )

  if (!plan) {
    response.status(404).json({ message: '菜谱不存在或当前用户无权访问。' })
    return
  }

  response.json(plan)
})

app.get('/api/history', (request, response) => {
  response.json(getCookingHistory(db, getRequestUserId(request)))
})

app.post('/api/history', (request, response) => {
  const recipeId = request.body?.recipeId

  if (typeof recipeId !== 'string' || !recipeId.trim()) {
    response.status(400).json({ message: 'recipeId 是必填项。' })
    return
  }

  const recipe = getRecipeById(db, recipeId, getRequestUserId(request))
  if (!recipe) {
    response.status(404).json({ message: '要记录的菜谱不存在。' })
    return
  }

  const entry = recordCookingCompletion(db, recipeId, getRequestUserId(request))
  response.status(201).json(entry)
})

app.get('/api/recommendations', (request, response) => {
  const userId = getRequestUserId(request)
  const excludeRecipeId =
    typeof request.query.excludeRecipeId === 'string'
      ? request.query.excludeRecipeId
      : undefined

  response.json(getRecommendations(db, excludeRecipeId, userId, request.query.refresh === '1' ? 15 : 3))
})

app.post('/api/assistant/action', async (request, response) => {
  const {text,page,count,timer} = request.body ?? {}
  if (typeof text !== 'string' || !text.trim() || text.length > 180 ||
      !Number.isSafeInteger(page) || !Number.isSafeInteger(count) || page < 1 || page > count || count > 500 ||
      !['idle','running','paused','finished','expired','done'].includes(timer)) {
    response.status(400).json({message:'指令参数无效'})
    return
  }
  try { response.json({action:await planAction(text,page,count,timer)}) }
  catch { response.json({action:null}) }
})

app.post('/api/voice/interpret', (request, response) => {
  const transcript = request.body?.transcript

  if (typeof transcript !== 'string') {
    response.status(400).json({ message: 'transcript 是必填项。' })
    return
  }

  response.json(interpretVoiceTranscript(transcript))
})

app.get('/api/media/proxy', async (request, response) => {
  const rawUrl = typeof request.query.url === 'string' ? request.query.url : ''
  const referer = typeof request.query.referer === 'string' ? request.query.referer : rawUrl

  let targetUrl: URL
  try {
    targetUrl = new URL(rawUrl)
  } catch {
    response.status(400).json({ message: 'url 参数不合法。' })
    return
  }

  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    response.status(400).json({ message: '只允许代理 HTTP/HTTPS 媒体。' })
    return
  }

  const key = playbackKey(targetUrl, referer)
  if (key && db.prepare('SELECT 1 FROM step_videos WHERE video_url=? AND credit_url=? LIMIT 1').get(rawUrl,referer)) {
    const file = await preparePlayback(key)
    if (file) {
      response.sendFile(path.basename(file), {root:path.dirname(file)})
      return
    }
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36',
    Accept: '*/*',
    Referer: referer || rawUrl,
  }
  const range = request.headers.range
  if (typeof range === 'string') {
    upstreamHeaders.Range = range
  }

  try {
    const upstream = await fetch(targetUrl, {
      headers: upstreamHeaders,
      redirect: 'follow',
    })

    response.status(upstream.status)
    const passthroughHeaders = [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'last-modified',
      'etag',
      'cache-control',
    ]
    for (const header of passthroughHeaders) {
      const value = upstream.headers.get(header)
      if (value) {
        response.setHeader(header, value)
      }
    }
    response.setHeader('Access-Control-Allow-Origin', '*')

    if (!upstream.body) {
      response.end()
      return
    }

    Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(response)
  } catch (error) {
    response.status(502).json({
      message: error instanceof Error ? `媒体代理失败：${error.message}` : '媒体代理失败。',
    })
  }
})

app.post('/api/imports/from-link', async (request, response) => {
  const user = requireRequestUser(request, response)
  if (!user) {
    return
  }

  const url = request.body?.url

  if (typeof url !== 'string' || !url.trim()) {
    response.status(400).json({ message: 'url 是必填项。' })
    return
  }

  try {
    const imported = await importRecipeFromUrl(url.trim())
    const savedRecipe = saveImportedRecipe(db, imported.recipe, user.id)

    response.status(201).json({
      recipe: savedRecipe,
      generationMode: imported.generationMode ?? 'deepseek',
      source: {
        url: imported.source.url,
        title: imported.source.title,
        sourceType: imported.source.sourceType,
      },
    })
  } catch (error) {
    response.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : '链接导入失败，请稍后重试。',
    })
  }
})

const importJobs = new ImportJobs(db)

app.get('/api/imports/jobs/:id', (request, response) => {
  const user = requireRequestUser(request, response)
  if (!user) return
  const state = importJobs.read(user.id, request.params.id)
  response.set('Cache-Control', 'no-store')
  if (state) response.json(state)
  else response.status(404).json({ message: '任务已过期或后台已重启。请先在首页搜索菜名，确认是否已保存。' })
})

// Older APKs still use the synchronous endpoint.
app.post(['/api/imports/analyze', '/api/imports/jobs'], async (request, response) => {
  const user = requireRequestUser(request, response)
  if (!user) {
    return
  }

  const url = request.body?.url
  const sourceType = request.body?.sourceType

  if (typeof url !== 'string' || !url.trim()) {
    response.status(400).json({ message: 'url 是必填项。' })
    return
  }

  if (sourceType !== 'video' && sourceType !== 'document') {
    response.status(400).json({ message: 'sourceType 必须是 video 或 document。' })
    return
  }

  const requestKey = JSON.stringify([sourceType, url.trim()])
  const run = async (id?: string, report?: (message: string) => void) => {
    const imported = await importRecipeFromUrl(url.trim(), report)
    const savedRecipe = imported.recipe

    const result = {
      status: 'ok' as const,
      message: imported.generationMode === 'fallback-draft'
        ? `已生成草稿，请对照原链接核实步骤和用量：${savedRecipe.title}`
        : `已根据${sourceType === 'video' ? '视频' : '文档'}链接生成菜谱：${savedRecipe.title}`,
      importedRecipes: [
        {
          id: savedRecipe.id,
          title: savedRecipe.title,
          sourceLabel: sourceType === 'video' ? '视频链接' : '文档链接',
          summary: savedRecipe.description || savedRecipe.highlight,
          tags: savedRecipe.tags.slice(0, 4),
          recipeId: savedRecipe.id,
        },
      ],
      generationMode: imported.generationMode ?? 'deepseek',
      source: {
        url: imported.source.url,
        title: imported.source.title,
        sourceType: imported.source.sourceType,
      },
    }
    saveImportedRecipe(db, savedRecipe, user.id, 'private', 'imported', id ? { id, requestKey, result } : undefined)
    return result
  }
  if (request.path === '/api/imports/jobs') {
    const id = request.body?.id
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) {
      response.status(400).json({ message: '导入任务编号无效。' })
      return
    }
    const state = importJobs.start(user.id, id, requestKey, report => run(id, report))
    if (!state) response.status(409).json({ message: '任务编号已被其他链接使用。' })
    else response.status(state.status === 'pending' ? 202 : 200).json(state)
    return
  }
  try {
    response.status(201).json(await run())
  } catch (error) {
    response.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : '链接识别失败，请稍后重试。',
    })
  }
})

app.post('/api/assistant/reply', async (request, response) => {
  const recipeId = request.body?.recipeId
  const stepIndex = request.body?.stepIndex
  const question = request.body?.question

  if (typeof recipeId !== 'string' || typeof question !== 'string') {
    response.status(400).json({ message: 'recipeId 和 question 是必填项。' })
    return
  }

  if (typeof stepIndex !== 'number' || !Number.isInteger(stepIndex)) {
    response.status(400).json({ message: 'stepIndex 必须是整数。' })
    return
  }

  const recipe = getRecipeById(db, recipeId, getRequestUserId(request))
  if (!recipe) {
    response.status(404).json({ message: '菜谱不存在。' })
    return
  }

  const step = recipe.steps[stepIndex]
  if (!step) {
    response.status(400).json({ message: '步骤不存在。' })
    return
  }

  const streaming = request.body.stream === true
  const controller = new AbortController()
  response.once('close', () => controller.abort())
  if (streaming) response.type('text/plain').set('Cache-Control', 'no-store, no-transform')
  const result = await getKitchenCoachReply({
    recipe,
    step,
    stepIndex,
    question,
  }, streaming ? delta => response.write(delta) : undefined, controller.signal)

  if (response.destroyed) return
  if (streaming) {
    if (!response.headersSent) response.end(result.answer)
    else if (result.mode === 'fallback') response.destroy()
    else response.end()
    return
  }
  response.json(result)
})

const distDir = path.join(process.cwd(), 'dist')
if (existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get(/^(?!\/api).*/, (_request, response) => {
    response.sendFile(path.join(distDir, 'index.html'))
  })
}

app.listen(port, host, () => {
  console.log(`Kitchen server listening on http://${host}:${port}`)
})
