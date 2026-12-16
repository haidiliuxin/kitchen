import { useMemo, useState } from 'react'
import type { Recipe, CookingHistoryEntry } from '../../types.js'
import type { RecipeDraftPayload } from '../../types.js'
import { AccountPanel } from './AccountPanel.js'
import type { Chef } from '../../types.js'
import { requestJson } from '../../lib/api.js'

export type ProfileView = 'overview' | 'favorites' | 'history' | 'imports' | 'posts'

type ProfileScreenProps = {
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
  onLoginSubmit: (mode:'login'|'register') => Promise<void>
  onLogout: () => void
  onCreateRecipe: (payload: RecipeDraftPayload, file:File|null, publish:boolean) => Promise<boolean>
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

export function ProfileScreen({
  isLoggedIn,
  loginIdentifier,
  loginPassword,
  favoriteRecipes,
  recentHistoryItems,
  profile, onChanged,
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
  onCreateRecipe,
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
  const [recipeTitle, setRecipeTitle] = useState('')
  const [recipeDescription, setRecipeDescription] = useState('')
  const [recipeServings, setRecipeServings] = useState(2)
  const [recipeIngredientsText, setRecipeIngredientsText] = useState('')
  const [recipeStepsText, setRecipeStepsText] = useState('')

  const [file,setFile]=useState<File|null>(null)
  const [message,setMessage]=useState('')
  const [mode,setMode]=useState<'login'|'register'>('login')
  const [busy,setBusy]=useState(false)
  const [fileKey,setFileKey]=useState(0)
  const accept='image/png,image/jpeg,image/webp,video/mp4,video/webm'
  const valid=(media:File)=>accept.split(',').includes(media.type)&&media.size<=80*1024*1024
  const submitRecipeDraft = async (publish:boolean) => {
    if(file&&!valid(file)){setMessage('请选择 80 MB 以内的 JPG、PNG、WebP、MP4 或 WebM。');return}
    setMessage('')
    const ingredients = recipeIngredientsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, ...amountParts] = line.split(/\s+/)
        return {
          name,
          amount: amountParts.join(' ') || '适量',
        }
      })
    const steps = recipeStepsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, index) => ({
        title: `第 ${index + 1} 步`,
        instruction: line,
        durationMinutes: 3,
      }))

    const saved=await onCreateRecipe({
      title: recipeTitle.trim(),
      description: recipeDescription.trim() || '自己创建的菜谱。',
      servings: recipeServings,
      ingredients,
      steps,
      tags: ['自制菜谱'],
    },file,publish)
    if(saved){
      setRecipeTitle('');setRecipeDescription('');setRecipeIngredientsText('');setRecipeStepsText('')
      setFile(null);setFileKey(n=>n+1);setMessage('已保存，请在下方管理菜谱。')
    }else setMessage('保存失败，请检查网络和登录状态。')
  }

  const entryCards = useMemo(
    () => [
      {
        id: 'favorites' as const,
        kicker: '收藏',
        title: '我的收藏',
        description:
          favoriteRecipes.length > 0
            ? `现在已经收藏了 ${favoriteRecipes.length} 道菜，点进去继续看。`
            : '把收藏的菜谱收进一个单独页面里，不再堆在总览页。',
      },
      {
        id: 'history' as const,
        kicker: '记录',
        title: '最近做过',
        description:
          recentHistoryItems.length > 0
            ? `最近做过 ${recentHistoryItems.length} 条内容，点进去继续回看。`
            : '这里会承接最近完成的做菜记录。',
      },
      {
        id: 'imports' as const,
        kicker: '导入',
        title: '导入历史',
        description: '查看最近导入过的链接结果，继续回看或完善生成的菜谱。',
      },
      {
        id: 'posts' as const,
        kicker: '发布',
        title: '我的菜谱',
        description:
          myRecipes.length > 0
            ? `已经拥有 ${myRecipes.length} 道自己的菜谱，可以公开或保持私有。`
            : '创建自己的菜谱，或把导入菜谱发布给其他用户。',
      },
    ],
    [favoriteRecipes.length, recentHistoryItems.length, myRecipes.length],
  )

  const renderTopbar = (title: string, kicker: string) => (
    <section className="panel mobile-page-section profile-hero-card ds-page-header ds-overlay-header">
      <div className="home-subpage-topbar">
        <button type="button" className="back-button ghost-button small-button" onClick={() => onViewChange('overview')}>
          <span className="back-button-icon" aria-hidden="true">
            ←
          </span>
          <span>返回我的</span>
        </button>
      </div>
      <span className="section-kicker">{kicker}</span>
      <h1>{title}</h1>
    </section>
  )

  const renderSubpage = () => {
    if (view === 'overview') {
      return null
    }

    if (view === 'favorites') {
      return (
        <div className="profile-subpage-overlay">
          <main className="mobile-page-stack profile-subpage-sheet">
            {renderTopbar('我的收藏', '收藏')}
            <section className="panel mobile-page-section profile-posts-card ds-card-section">
              {favoriteRecipes.length > 0 ? (
                <div className="community-feed">
                  {favoriteRecipes.map((recipe) => (
                    <article key={recipe.id} className="community-post-card profile-post-card ds-card ds-card-asset">
                      <div className="community-post-head">
                        <div>
                          <span className="section-kicker">已收藏</span>
                          <h3>{recipe.title}</h3>
                        </div>
                        <span className="community-like-pill">{recipe.difficulty}</span>
                      </div>
                      <p>{recipe.description}</p>
                      <div className="tag-row">
                        {recipe.tags.map((tag) => (
                          <span key={tag} className="tag">
                            {tag}
                          </span>
                        ))}
                      </div>
                      <button className="ghost-button small-button" onClick={() => onOpenFavoriteRecipe(recipe.id)}>
                        查看菜谱
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state ds-card ds-card-state">
                  <h3>还没有收藏菜谱</h3>
                  <p>你在菜谱详情页和完成页点收藏后，这里就会出现内容。</p>
                </div>
              )}
            </section>
          </main>
        </div>
      )
    }

    if (view === 'history') {
      return (
        <div className="profile-subpage-overlay">
          <main className="mobile-page-stack profile-subpage-sheet">
            {renderTopbar('最近做过', '记录')}
            <section className="panel mobile-page-section profile-posts-card ds-card-section">
              {recentHistoryItems.length > 0 ? (
                <div className="import-history-list">
                  {recentHistoryItems.map(({ entry, recipe }) => (
                    <article key={entry.id} className="import-history-item ds-card ds-card-asset">
                      <div>
                        <strong>{recipe.title}</strong>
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
                      <button className="ghost-button small-button" onClick={() => onOpenHistoryRecipe(recipe.id)}>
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
        <div className="profile-subpage-overlay">
          <main className="mobile-page-stack profile-subpage-sheet">
            {renderTopbar('导入历史', '导入')}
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
      <div className="profile-subpage-overlay">
        <main className="mobile-page-stack profile-subpage-sheet">
          {renderTopbar('我的菜谱', '发布')}
            <section className="panel mobile-page-section profile-posts-card ds-card-section">
            <div className="profile-recipe-create-card ds-card ds-card-task">
              <span className="section-kicker">制作菜谱</span>
              <h3>手动创建一道菜</h3>
              <label className="search-field">
                <span>菜谱名</span>
                <input value={recipeTitle} onChange={(event) => setRecipeTitle(event.target.value)} placeholder="例如：空气炸锅鸡翅" />
              </label>
              <label className="search-field">
                <span>简介</span>
                <input value={recipeDescription} onChange={(event) => setRecipeDescription(event.target.value)} placeholder="这道菜适合什么场景？" />
              </label>
              <label className="search-field">
                <span>人数</span>
                <input type="number" min={1} max={12} value={recipeServings} onChange={(event) => setRecipeServings(Number(event.target.value))} />
              </label>
              <label className="search-field">
                <span>食材，每行一个：鸡翅 8 个</span>
                <textarea value={recipeIngredientsText} onChange={(event) => setRecipeIngredientsText(event.target.value)} placeholder={'鸡翅 8 个\n生抽 2 勺\n蜂蜜 1 勺'} />
              </label>
              <label className="search-field">
                <span>步骤，每行一步</span>
                <textarea value={recipeStepsText} onChange={(event) => setRecipeStepsText(event.target.value)} placeholder={'鸡翅划刀并腌 20 分钟\n放入空气炸锅 180 度 12 分钟\n翻面再烤 8 分钟'} />
              </label>
              <label className="search-field">成品图或视频 · 选填，最大 80 MB
                <input key={fileKey} type="file" accept={accept} onChange={e=>setFile(e.target.files?.[0]??null)}/>
              </label>
              {[true,false].map(publish=><button key={String(publish)} className={publish?'primary-button':'ghost-button'} onClick={()=>void submitRecipeDraft(publish)} disabled={isCreatingRecipe||!recipeTitle.trim()||!recipeIngredientsText.trim()||!recipeStepsText.trim()}>
                {isCreatingRecipe?'保存中…':publish?'发布到广场':'保存为私有菜谱'}
              </button>)}
              {message&&<p role="status">{message}</p>}
            </div>

            {myRecipes.length > 0 ? (
              <div className="community-feed">
                {myRecipes.map((recipe) => (
                  <article key={recipe.id} className="community-post-card profile-post-card ds-card ds-card-community">
                    <div className="community-post-head">
                      <div>
                        <span className="section-kicker">{recipe.visibility === 'public' ? '已公开' : '私有'}</span>
                        <h3>{recipe.title}</h3>
                      </div>
                      <span className="community-like-pill">{recipe.sourceType === 'imported' ? '导入' : '自制'}</span>
                    </div>
                    <p>{recipe.description}</p>
                    <label>上传或替换成品图 / 视频
                      <input type="file" accept={accept} disabled={busy} onChange={async e=>{
                        const media=e.target.files?.[0]
                        e.target.value=''
                        if(!media)return
                        if(!valid(media)){setMessage('格式不支持或文件超过 80 MB。');return}
                        setBusy(true)
                        try{
                          await requestJson('/api/community/media/'+recipe.id,{method:'POST',headers:{'Content-Type':media.type},body:media})
                          setMessage(recipe.title+' · 上传成功')
                        }catch{setMessage('上传失败，请重试。')}finally{setBusy(false)}
                      }}/>
                    </label>
                    <div className="tag-row">
                      {recipe.tags.map((tag) => (
                        <span key={tag} className="tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                    <button className="ghost-button small-button" onClick={() => onOpenFavoriteRecipe(recipe.id)}>
                      查看菜谱
                    </button>
                    <button
                      className="ghost-button small-button"
                      onClick={() => onToggleRecipeVisibility(recipe.id, recipe.visibility === 'public' ? 'private' : 'public')}
                    >
                      {recipe.visibility === 'public' ? '设为私有' : '发布公开'}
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

  return (
    <>
      <main className="mobile-page-stack">
        {isLoggedIn?<AccountPanel profile={profile} account={loginIdentifier} onChanged={onChanged}
          onAuthor={onOpenMyPost} onLogout={onLogout} onPublish={()=>onViewChange('posts')}/>:
          <form className="chef-person" onSubmit={async e=>{
            e.preventDefault()
            setBusy(true)
            try{await onLoginSubmit(mode)}finally{setBusy(false)}
          }}>
            <h2>{mode==='login'?'欢迎回来':'注册小白下厨'}</h2>
            <input required autoComplete="username" aria-label="账号" placeholder="登录账号或邮箱" value={loginIdentifier} onChange={e=>onLoginIdentifierChange(e.target.value)}/>
            <input required type="password" aria-label="密码" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='login'?4:8} placeholder={mode==='login'?'密码':'设置密码，至少 8 位'} value={loginPassword} onChange={e=>onLoginPasswordChange(e.target.value)}/>
            <nav><button className="chef-primary" disabled={busy}>{mode==='login'?'登录':'注册并登录'}</button>
            <button type="button" disabled={busy} onClick={()=>{onLoginPasswordChange('');setMode(mode==='login'?'register':'login')}}>{mode==='login'?'注册新账号':'已有账号，去登录'}</button></nav>
          </form>}

        <section className="panel mobile-page-section server-settings-card ds-card ds-card-task">
          <div className="section-heading compact-heading">
            <div>
              <span className="section-kicker">服务器</span>
              <h3>后端地址设置</h3>
            </div>
          </div>

          <p className="server-settings-copy">
            如果你用 cloudflared / ngrok 做内网穿透，把公网 HTTPS 地址填在这里。以后地址变了，不用重新打 APK。
          </p>

          <label className="search-field">
            <span>当前服务器地址</span>
            <input
              value={serverBaseUrlDraft}
              onChange={(event) => onServerBaseUrlDraftChange(event.target.value)}
              placeholder="例如：https://xxxx.trycloudflare.com"
            />
          </label>

          <div className="server-settings-actions">
            <button
              type="button"
              className="primary-button secondary-action-button"
              onClick={onSaveServerBaseUrl}
            >
              保存地址
            </button>
            <button
              type="button"
              className="ghost-button secondary-action-button"
              onClick={onTestServerConnection}
              disabled={isTestingServerConnection}
            >
              {isTestingServerConnection ? '测试中...' : '测试连接'}
            </button>
            <button
              type="button"
              className="ghost-button secondary-action-button"
              onClick={onResetServerBaseUrl}
            >
              恢复默认
            </button>
          </div>

          <div className="server-settings-current">
            <span>正在使用</span>
            <strong>{serverBaseUrl || '打包时默认地址 / 同源接口'}</strong>
          </div>

          {serverConnectionStatus && <p className="server-settings-status">{serverConnectionStatus}</p>}
        </section>

        <section className="panel mobile-page-section community-entry-card ds-card-section">
          <div className="section-heading compact-heading">
            <div>
              <span className="section-kicker">功能入口</span>
              <h3>我的厨房</h3>
            </div>
          </div>

          <div className="community-entry-grid">
            {entryCards.map((item) => (
              <button key={item.id} type="button" className="community-entry-button" disabled={!isLoggedIn} onClick={() => onViewChange(item.id)}>
                <span>{item.kicker}</span>
                <strong>{item.title}</strong>
                <p>{item.description}</p>
              </button>
            ))}
          </div>
        </section>
      </main>

      {renderSubpage()}
    </>
  )
}
