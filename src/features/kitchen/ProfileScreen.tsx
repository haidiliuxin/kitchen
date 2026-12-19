import { RecipeByline } from './RecipeByline.js'
import { coverPosition } from './recipeCover.js'
import { useState,useEffect } from 'react'
import type { Recipe, CookingHistoryEntry } from '../../types.js'
import type { RecipeDraftPayload } from '../../types.js'
import { AccountPanel } from './AccountPanel.js'
import type { Chef } from '../../types.js'
import { requestJson, reviewMedia } from '../../lib/api.js'

export type ProfileView = 'overview' | 'favorites' | 'history' | 'imports' | 'posts'

type ProfileScreenProps = {
  onBrowse: () => void
  isLoggedIn: boolean
  loginIdentifier: string
  loginPassword: string
  favoriteRecipes: Recipe[]
  recentHistoryItems: Array<{ entry: CookingHistoryEntry; recipe: Recipe }>
  profile: Chef | null
  onChanged: () => void
  myRecipes: Recipe[]
  isCreatingRecipe: boolean
  view: ProfileView
  serverBaseUrl: string
  serverBaseUrlDraft: string
  serverConnectionStatus: string | null
  isTestingServerConnection: boolean
  onViewChange: (view: ProfileView) => void
  onLoginIdentifierChange: (value: string) => void
  onLoginPasswordChange: (value: string) => void
  onLoginSubmit: (mode: 'login' | 'register') => Promise<void>
  onLogout: () => void
  revision:number
  onCreateRecipe: (payload: RecipeDraftPayload, file: File | null, publish: boolean,editId?:string) => Promise<boolean>
  onToggleRecipeVisibility: (recipeId: string, visibility: 'public' | 'private') => void
  onServerBaseUrlDraftChange: (value: string) => void
  onSaveServerBaseUrl: () => void
  onResetServerBaseUrl: () => void
  onTestServerConnection: () => void
  onOpenFavoriteRecipe: (recipeId: string) => void
  onOpenHistoryRecipe: (recipeId: string) => void
  onOpenImportHistory: () => void
  onOpenMyPost: (postId: string) => void
}

type Reviews={admin:boolean;mine:{recipe_id:string;status:string;reason:string}[];queue:{own:boolean;recipe:Recipe;revision:string;mime:string|null}[]}
function Preview({id,mime}:{id:string;mime:string}){
  const [url,setUrl]=useState('')
  useEffect(()=>{
    let disposed=false,src=''
    reviewMedia(id).then(value=>{src=value;if(disposed)URL.revokeObjectURL(src);else setUrl(src)}).catch(()=>setUrl('error'))
    return ()=>{disposed=true;if(src)URL.revokeObjectURL(src)}
  },[id])
  return !url?'加载附件…':url==='error'?'附件加载失败，请刷新':mime.startsWith('video/')?<video controls src={url} width="100%"/>:<img src={url} alt="待审成品" width="100%"/>
}
export function ProfileScreen({
  isLoggedIn,
  onBrowse,
  loginIdentifier,
  loginPassword,
  favoriteRecipes,
  recentHistoryItems,
  profile,
  onChanged,
  myRecipes,
  isCreatingRecipe,
  view,
  serverBaseUrl,
  serverBaseUrlDraft,
  serverConnectionStatus,
  isTestingServerConnection,
  onViewChange,
  onLoginIdentifierChange,
  onLoginPasswordChange,
  onLoginSubmit,
  onLogout,
  revision,onCreateRecipe,
  onToggleRecipeVisibility,
  onServerBaseUrlDraftChange,
  onSaveServerBaseUrl,
  onResetServerBaseUrl,
  onTestServerConnection,
  onOpenFavoriteRecipe,
  onOpenHistoryRecipe,
  onOpenImportHistory,
  onOpenMyPost,
}: ProfileScreenProps) {
  const [editing,setEditing]=useState<Recipe|null>(null)
  const [reviews,setReviews]=useState<Reviews|null>(null)
  const status=(id:string)=>reviews?.mine.find(v=>v.recipe_id===id)
  useEffect(()=>{
    let disposed=false
    if(view==='posts'&&isLoggedIn)requestJson<Reviews>('/api/reviews').then(data=>{if(!disposed)setReviews(data)}).catch(()=>{if(!disposed)setMessage('审核列表加载失败')})
    else setReviews(null)
    return ()=>{disposed=true}
  },[revision,view,isLoggedIn,serverBaseUrl])
  function fill(r:Recipe|null){
    setEditing(r);setRecipeTitle(r?.title??'');setRecipeDescription(r?.description??'');setRecipeServings(r?.servings??2)
    setRecipeIngredientsText(r?.ingredients.map(i=>i.name+' '+i.amount).join('\n')??'')
    setSteps(r?r.steps.map(({title,instruction,detail,durationMinutes,sensoryCue},sourceIndex)=>({title,instruction,detail,durationMinutes,sensoryCue,sourceIndex})):[emptyStep()])
    setFile(null);setFileKey(n=>n+1);setMessage('')
    document.querySelector('.profile-recipe-create-card')?.scrollIntoView({block:'start'})
  }
  async function decide(id:string,version:string,approve:boolean){
    const reason=approve?'':window.prompt('请填写退回原因')?.trim()
    if(!approve&&!reason)return
    setBusy(true)
    try{
      await requestJson('/api/reviews/'+encodeURIComponent(id),{method:'POST',body:JSON.stringify({approve,revision:version,reason})})
      onChanged()
    }catch{setMessage('审核失败，请刷新后重试')}finally{setBusy(false)}
  }
  const [recipeTitle, setRecipeTitle] = useState('')
  const [recipeDescription, setRecipeDescription] = useState('')
  const [recipeServings, setRecipeServings] = useState(2)
  const [recipeIngredientsText, setRecipeIngredientsText] = useState('')
  const emptyStep=()=>({title:'',instruction:'',detail:'',durationMinutes:3,sensoryCue:'',sourceIndex:-1})
  const [steps,setSteps]=useState(()=>[emptyStep()])
  const videoLocked=editing?.steps.some(s=>s.video)
  function changeStep(index:number,patch:Partial<typeof steps[number]>){
    setSteps(items=>items.map((s,i)=>i===index?{...s,...patch}:s))
  }
  function moveStep(index:number,delta:number){
    const next=[...steps]
    next.splice(index+delta,0,...next.splice(index,1))
    setSteps(next)
  }

  const [file, setFile] = useState<File | null>(null)
  const [message, setMessage] = useState('')
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [busy, setBusy] = useState(false)
  const [fileKey, setFileKey] = useState(0)
  const accept = 'image/png,image/jpeg,image/webp,video/mp4,video/webm'
  const valid = (media: File) => accept.split(',').includes(media.type) && media.size <= 80 * 1024 * 1024
  const submitRecipeDraft = async (publish: boolean) => {
    if (!Number.isInteger(recipeServings) || recipeServings < 1 || recipeServings > 12) {
      setMessage('请填写 1 到 12 之间的整数人份。')
      return
    }
    if (file && !valid(file)) {
      setMessage('请选择 80 MB 以内的 JPG、PNG、WebP、MP4 或 WebM。')
      return
    }
    setMessage('')
    const ingredients = recipeIngredientsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, ...amountParts] = line.split(/\s+/)
        return {
          name,
          amount: amountParts.join(' '),
        }
      })
    if(steps.some(s=>!s.title.trim()||!s.instruction.trim()||!Number.isInteger(s.durationMinutes)||s.durationMinutes<1||s.durationMinutes>1440)){
      setMessage('每步请填写标题、做法和1至1440的整数分钟');return
    }
    if(ingredients.some(i=>!i.amount)){setMessage('每行请填写食材和用量，以空格分隔');return}
    const saved = await onCreateRecipe(
      {
        title: recipeTitle.trim(),
        description: recipeDescription.trim() || '自己创建的菜谱。',
        servings: recipeServings,
        ingredients,
        steps,
        tags: ['自制菜谱'],
      },
      file,
      publish, editing?.id,
    )
    if (saved) {
      setEditing(null)
      setRecipeTitle('')
      setRecipeDescription('')
      setRecipeIngredientsText('')
      setSteps([emptyStep()])
      setFile(null)
      setFileKey((n) => n + 1)
      setMessage('已保存，请在下方查看审核状态。')
    } else setMessage('保存失败，请检查网络和登录状态。')
  }

  const entryCards = [
    { id: 'posts', title: '我的菜谱' },
    { id: 'favorites', title: '我的收藏' },
    { id: 'history', title: '最近做过' },
    { id: 'imports', title: '导入历史' },
  ] as const

  const renderTopbar = (title: string) => (
    <header className="studio-heading">
      <button type="button" aria-label="返回我的" onClick={() => onViewChange('overview')}>
        ‹
      </button>
      <h1>{title}</h1>
    </header>
  )

  const renderSubpage = () => {
    if (view === 'overview') {
      return null
    }

    if (view === 'favorites') {
      return (
        <main className="studio saved-page">
          <h1>我的收藏</h1>
          {favoriteRecipes.length ? (
            favoriteRecipes.map((recipe) => (
              <button key={recipe.id} className="dish-row" onClick={() => onOpenFavoriteRecipe(recipe.id)}>
                <span className="feed-photo">
                  <span style={{ backgroundPosition: coverPosition(recipe.title) }} />
                </span>
                <span>
                  <strong>{recipe.title}</strong><RecipeByline recipe={recipe} />
                  <small>
                    {recipe.duration} 分钟 · {recipe.difficulty}
                  </small>
                </span>
                <span aria-hidden="true">›</span>
              </button>
            ))
          ) : (
            <section className="quiet-card">
              <h2>还没有收藏菜谱</h2>
              <p>点菜谱图片上的爱心，把想做的菜存到这里。</p>
              <button onClick={onBrowse}>去首页选菜</button>
            </section>
          )}
        </main>
      )
    }

    if (view === 'history') {
      return (
        <div className="studio profile-studio">
          <main className="studio-body">
            {renderTopbar('最近做过')}
            <section className="panel mobile-page-section profile-posts-card ds-card-section">
              {recentHistoryItems.length > 0 ? (
                <div className="import-history-list">
                  {recentHistoryItems.map(({ entry, recipe }) => (
                    <article key={entry.id} className="import-history-item ds-card ds-card-asset">
                      <div>
                        <strong>{recipe.title}</strong><RecipeByline recipe={recipe} />
                        <p>{recipe.difficulty}</p>
                        <span>
                          {new Date(entry.finishedAt).toLocaleString('zh-CN', {
                            month: 'numeric',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <button
                        className="ghost-button small-button"
                        onClick={() => onOpenHistoryRecipe(recipe.id)}
                      >
                        再看一遍
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state ds-card ds-card-state">
                  <h3>还没有最近做过</h3>
                  <p>完成一道菜后，这里会显示最近的做菜记录。</p>
                </div>
              )}
            </section>
          </main>
        </div>
      )
    }

    if (view === 'imports') {
      return (
        <div className="studio profile-studio">
          <main className="studio-body">
            {renderTopbar('导入历史')}
            <section className="panel mobile-page-section profile-posts-card ds-card-section">
              <div className="community-entry-grid">
                <button type="button" className="community-entry-button" onClick={onOpenImportHistory}>
                  <span>入口</span>
                  <strong>打开导入历史</strong>
                  <p>这里作为“我的”页里的二级入口页，再进入完整的导入历史内容。</p>
                </button>
              </div>
            </section>
          </main>
        </div>
      )
    }

    return (
      <div className="studio profile-studio">
        <main className="studio-body">
          {renderTopbar('我的菜谱')}
          <section className="panel mobile-page-section profile-posts-card ds-card-section">
            <div className="profile-recipe-create-card ds-card ds-card-task">
              {reviews?.admin&&<section className="review-box"><h3>投稿审核 · {reviews.queue.length}</h3><button className="ghost-button" onClick={onChanged}>刷新审核列表</button>
                {reviews.queue.map(({recipe:r,revision:v,mime,own})=><details key={v}><summary>{r.title} · {r.publisherName}{own?' · 本人投稿，待其他管理员审核':''}</summary>
                  <p>{r.description} · {r.servings}人份</p>
                  <p>{r.ingredients.map(i=>i.name+' '+i.amount).join('、')}</p>
                  {r.steps.map((s,i)=><p key={i}>{i+1}. {s.title} · {s.durationMinutes} 分钟 · {s.instruction}<br/>{s.detail}<br/>{s.sensoryCue}</p>)}
                  {mime&&<Preview id={r.id} mime={mime}/>}
                  {!own&&<><button disabled={busy} className="primary-button" onClick={()=>void decide(r.id,v,true)}>通过并公开</button>
                  <button disabled={busy} className="ghost-button" onClick={()=>void decide(r.id,v,false)}>退回</button></>}
                </details>)}</section>}
              <h3>{editing?'编辑菜谱':'创建新菜谱'}</h3>
              <small>菜谱名、简介、人份、食材用量和带 * 的步骤字段必填，公开前需管理员审核。</small>
              {editing&&<><p>保存会撤下公开版或取消原审核。分步视频请保留步骤顺序和数量。</p>
              <button className="ghost-button" onClick={()=>fill(null)}>取消编辑</button></>}
              <label className="search-field">
                <span>菜谱名</span>
                <input
                  value={recipeTitle}
                  onChange={(event) => setRecipeTitle(event.target.value)}
                  placeholder="例如：空气炸锅鸡翅"
                />
              </label>
              <label className="search-field">
                <span>简介</span>
                <input
                  value={recipeDescription}
                  onChange={(event) => setRecipeDescription(event.target.value)}
                  placeholder="这道菜适合什么场景？"
                />
              </label>
              <label className="search-field">
                <span>人份 · 1 至 12 人</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={recipeServings}
                  onChange={(event) => setRecipeServings(Number(event.target.value))}
                />
              </label>
              <label className="search-field">
                <span>食材和用量 · 每行一种，用空格分隔</span>
                <textarea
                  value={recipeIngredientsText}
                  onChange={(event) => setRecipeIngredientsText(event.target.value)}
                  placeholder={'鸡翅 8 个\n生抽 2 勺\n蜂蜜 1 勺'}
                />
              </label>
              <h4>做法 · {steps.length} 步</h4>
              {steps.map((s,i)=><section className="edit-step" key={i}>
                <strong>第 {i+1} 步</strong>
                <label>步骤标题 *<input required value={s.title} placeholder="例如：腌制鸡翅" onChange={e=>changeStep(i,{title:e.target.value})}/></label>
                <label>具体做法 *<textarea required value={s.instruction} placeholder="鸡翅划刀，加入生抽拌匀" onChange={e=>changeStep(i,{instruction:e.target.value})}/></label>
                <label>预计分钟 *<input type="number" min={1} max={1440} required value={s.durationMinutes||''} onChange={e=>changeStep(i,{durationMinutes:Number(e.target.value)})}/></label>
                <label>详细说明（选填）<textarea value={s.detail} onChange={e=>changeStep(i,{detail:e.target.value})}/></label>
                <label>完成标志（选填）<input value={s.sensoryCue} onChange={e=>changeStep(i,{sensoryCue:e.target.value})}/></label>
                {!videoLocked&&<div>
                  <button className="ghost-button" disabled={!i} onClick={()=>moveStep(i,-1)}>上移</button>
                  <button className="ghost-button" disabled={i===steps.length-1} onClick={()=>moveStep(i,1)}>下移</button>
                  <button className="ghost-button" disabled={steps.length===1} onClick={()=>setSteps(steps.filter((_,j)=>j!==i))}>删除</button>
                </div>}
              </section>)}
              {!videoLocked&&<button className="ghost-button" disabled={steps.length>=100} onClick={()=>setSteps([...steps,emptyStep()])}>＋ 添加步骤</button>}
              <label className="search-field">
                成品图或视频 · 选填，最大 80 MB
                <input
                  key={fileKey}
                  type="file"
                  accept={accept}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
              {[true, false].map((publish) => (
                <button
                  key={String(publish)}
                  className={publish ? 'primary-button' : 'ghost-button'}
                  onClick={() => void submitRecipeDraft(publish)}
                  disabled={
                    isCreatingRecipe ||
                    !recipeTitle.trim() || !recipeDescription.trim() ||
                    !recipeIngredientsText.trim() ||
                    !steps.length
                  }
                >
                  {isCreatingRecipe ? '保存中…' : publish ? '提交审核' : '保存为私有菜谱'}
                </button>
              ))}
              {message && <p role="status">{message}</p>}
            </div>

            {myRecipes.length > 0 ? (
              <div className="community-feed">
                {myRecipes.map((recipe) => (
                  <article
                    key={recipe.id}
                    className="community-post-card profile-post-card ds-card ds-card-community"
                  >
                    <div className="community-post-head">
                      <div>
                        <span className="section-kicker">
                          {recipe.visibility === 'public' ? '已公开' : status(recipe.id)?.status==='pending'?'待审核':status(recipe.id)?.status==='rejected'?'已退回：'+status(recipe.id)?.reason:'私有'}
                        </span>
                        <h3>{recipe.title}</h3><RecipeByline recipe={recipe} />
                      </div>
                      <span className="community-like-pill">
                        {recipe.sourceType === 'imported' ? '导入' : '自制'}
                      </span>
                    </div>
                    <p>{recipe.description}</p>
                    <button className="ghost-button small-button" onClick={()=>fill(recipe)}>编辑菜谱</button>
                    {recipe.visibility==='private'&&status(recipe.id)?.status!=='pending'&&<label>
                      上传或替换成品图 / 视频
                      <input
                        type="file"
                        accept={accept}
                        disabled={busy}
                        onChange={async (e) => {
                          const media = e.target.files?.[0]
                          e.target.value = ''
                          if (!media) return
                          if (!valid(media)) {
                            setMessage('格式不支持或文件超过 80 MB。')
                            return
                          }
                          setBusy(true)
                          try {
                            await requestJson('/api/community/media/' + recipe.id, {
                              method: 'POST',
                              headers: { 'Content-Type': media.type },
                              body: media,
                            })
                            setMessage(recipe.title + ' · 上传成功')
                          } catch {
                            setMessage('上传失败，请重试。')
                          } finally {
                            setBusy(false)
                          }
                        }}
                      />
                    </label>}
                    <div className="tag-row">
                      {recipe.tags.map((tag) => (
                        <span key={tag} className="tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                    <button
                      className="ghost-button small-button"
                      onClick={() => onOpenFavoriteRecipe(recipe.id)}
                    >
                      查看菜谱
                    </button>
                    <button
                      className="ghost-button small-button"
                      onClick={() =>
                        onToggleRecipeVisibility(
                          recipe.id,
                          recipe.visibility === 'public'||status(recipe.id)?.status==='pending' ? 'private' : 'public',
                        )
                      }
                    >
                      {recipe.visibility === 'public' ? '设为私有' : status(recipe.id)?.status==='pending'?'撤回审核':'提交审核'}
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty-state ds-card ds-card-state">
                <h3>你还没有自己的菜谱</h3>
                <p>可以手动创建，也可以先从视频/文章导入。</p>
              </div>
            )}
          </section>
        </main>
      </div>
    )
  }

  if (view !== 'overview') return renderSubpage()

  return (
    <>
      <main className="mobile-page-stack kitchen-profile">
        <h1>我的</h1>
        {isLoggedIn ? (
          <AccountPanel
            profile={profile}
            account={loginIdentifier}
            onChanged={onChanged}
            onAuthor={onOpenMyPost}
            onLogout={onLogout}
            onPublish={() => onViewChange('posts')}
          />
        ) : (
          <form
            className="chef-person"
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              try {
                await onLoginSubmit(mode)
              } finally {
                setBusy(false)
              }
            }}
          >
            <h2>{mode === 'login' ? '欢迎回来' : '注册小白下厨'}</h2>
            <input
              required
              autoComplete="username"
              aria-label="账号"
              placeholder="登录账号或邮箱"
              value={loginIdentifier}
              onChange={(e) => onLoginIdentifierChange(e.target.value)}
            />
            <input
              required
              type="password"
              aria-label="密码"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'login' ? 4 : 8}
              placeholder={mode === 'login' ? '密码' : '设置密码，至少 8 位'}
              value={loginPassword}
              onChange={(e) => onLoginPasswordChange(e.target.value)}
            />
            <nav>
              <button className="chef-primary" disabled={busy}>
                {mode === 'login' ? '登录' : '注册并登录'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onLoginPasswordChange('')
                  setMode(mode === 'login' ? 'register' : 'login')
                }}
              >
                {mode === 'login' ? '注册新账号' : '已有账号，去登录'}
              </button>
            </nav>
          </form>
        )}

        <details
          className="server-settings-card"
          onToggle={(event) => {
            const panel = event.currentTarget
            if (panel.open) panel.scrollIntoView({ block: 'center' })
          }}
        >
          <summary>后端地址</summary>
          <div className="server-panel">
            <div className="server-active">
              <span>当前使用</span>
              <button type="button" onClick={onResetServerBaseUrl}>
                恢复默认
              </button>
              <strong>{serverBaseUrl || window.location.origin}</strong>
            </div>
            <label>
              服务器地址
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                value={serverBaseUrlDraft}
                onChange={(event) => onServerBaseUrlDraftChange(event.target.value)}
                placeholder="192.168.1.10:8787"
                aria-describedby="server-help"
              />
            </label>
            <p id="server-help" role="status">
              {serverConnectionStatus || '同一网络下，填电脑 IP 和端口即可。公网请填写完整的 HTTPS 地址。'}
            </p>
            <div className="server-settings-actions">
              <button type="button" onClick={onTestServerConnection} disabled={isTestingServerConnection}>
                {isTestingServerConnection ? '测试中…' : '测试连接'}
              </button>
              <button type="button" onClick={onSaveServerBaseUrl} disabled={isTestingServerConnection}>
                保存地址
              </button>
            </div>
          </div>
        </details>
        <section>
          <div className="community-entry-grid">
            {entryCards.map((item) => (
              <button
                key={item.id}
                type="button"
                className="community-entry-button"
                disabled={!isLoggedIn}
                onClick={() => onViewChange(item.id)}
              >
                <strong>{item.title}</strong>
                <span aria-hidden="true">›</span>
              </button>
            ))}
          </div>
        </section>
      </main>
    </>
  )
}
