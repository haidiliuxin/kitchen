import { RecipeByline } from './RecipeByline.js'
import { coverPosition } from './recipeCover.js'
import { useEffect, useState, useRef, useMemo } from 'react'
import { difficultyOptions, formatMinutes, timeOptions } from './shared.js'
import type { CookingHistoryEntry, Recipe } from '../../types.js'
import type { TimeLimit } from './shared.js'

type HomeScreenProps = {
  personalized:boolean
  recipesData: Recipe[]
  difficulty: (typeof difficultyOptions)[number]
  timeLimit: TimeLimit
  isRecipesLoading: boolean
  isHistoryLoading: boolean
  recipesError: string | null
  historyCount: number
  history: CookingHistoryEntry[]
  favoriteRecipeIds: string[]
  ongoingCookingSession: { recipeId: string; stepIndex: number } | null
  requestedEntry: {
    view: 'default' | 'history' | 'detail'
    recipeId?: string | null
    token: number
  }
  onResumeCooking: (recipeId: string, stepIndex: number) => void
  onToggleFavorite: (recipeId: string) => void
  onRetry: () => void
  onSelectRecipe: (recipeId: string) => void
  onDifficultyChange: (value: (typeof difficultyOptions)[number]) => void
  onTimeLimitChange: (value: TimeLimit) => void
  onSearchEntryClick: () => void
  onFollowing: () => void
  onViewChange?: (view: 'default' | 'history' | 'detail') => void
}

type HomeSubpage = 'history' | null


export function HomeScreen(props: HomeScreenProps) {
  const [offset,setOffset] = useState(0)
  const start = offset % Math.max(1, props.recipesData.length)
  const ranked = useMemo(() => {
    if(!props.personalized)return props.recipesData
    const prefs = new Map<string,number>()
    const features = (r:Recipe) => [...new Set(r.ingredients.map(i=>i.name).filter(n=>!['盐','油','水','食用油','生抽','糖'].includes(n)))].map(n=>['食材'+n,3] as const)
    const signals = (r:Recipe):[string,number][] => [
      ...features(r).map(([k,w]):[string,number]=>[k,w]),
      ...r.tags.map((tag):[string,number]=>['标签'+tag,1]),
      [r.difficulty,0.6], ['时长'+Math.ceil(r.duration/15),0.8]]
    const byId = new Map(props.recipesData.map(r=>[r.id,r]))
    function learn(id:string,weight:number){
      const r=byId.get(id)
      if(r) for(const [k] of signals(r)) prefs.set(k,(prefs.get(k)??0)+weight)
    }
    props.favoriteRecipeIds.forEach(id=>learn(id,2))
    props.history.slice(0,40).forEach((h,i)=>learn(h.recipeId,3/(1+i/8)))
    return props.recipesData.map(r=>({r,score:signals(r).reduce((s,[k,w])=>s+w*Math.log1p(prefs.get(k)??0),0)
      /Math.sqrt(1+r.ingredients.length)- (props.history.slice(0,3).some(h=>h.recipeId===r.id)?4:0)}))
      .sort((a,b)=>b.score-a.score).map(item=>item.r)
  },[props.personalized,props.recipesData,props.favoriteRecipeIds,props.history])
  const displayed = [...ranked.slice(start), ...ranked.slice(0,start)]
  const [slide,setSlide]=useState(0)
  const touch=useRef(0)
  const count = Math.min(5, Math.max(1, displayed.length - 2))
  const active=slide%Math.max(count,1)
  useEffect(()=>{
    if(count<2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const id=setInterval(()=>{if(!document.hidden)setSlide(n=>(n+1)%count)},5500)
    return ()=>clearInterval(id)
  },[count,slide])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [homeSubpage, setHomeSubpage] = useState<HomeSubpage>(null)
  const recentHistoryItems = props.history.reduce<Array<{ entry: CookingHistoryEntry; recipe: Recipe }>>((items, entry) => {
    if (items.some((item) => item.entry.recipeId === entry.recipeId)) {
      return items
    }

    const recipe = props.recipesData.find((candidate) => candidate.id === entry.recipeId)
    if (!recipe) {
      return items
    }

    items.push({ entry, recipe })
    return items
  }, [])
  const ongoingRecipe =
    props.ongoingCookingSession
      ? props.recipesData.find((recipe) => recipe.id === props.ongoingCookingSession?.recipeId) ?? null
      : null

  useEffect(() => {
    props.onViewChange?.(homeSubpage ?? 'default')
  }, [homeSubpage, props.onViewChange])

  useEffect(() => {
    setHomeSubpage(props.requestedEntry.view === 'history' ? 'history' : null)
  }, [props.requestedEntry])

  const openHomeSubpage = (subpage: Exclude<HomeSubpage, null>) => {
    setHomeSubpage(subpage)
  }

  const renderSubpage = () => {
    if (homeSubpage === 'history') {
      return (
        <main className="mobile-page-stack">
          <section className="panel mobile-page-section ds-page-header ds-subpage-header">
            <div className="home-subpage-topbar">
              <button className="back-button ghost-button small-button" onClick={() => setHomeSubpage(null)}>
                <span className="back-button-icon" aria-hidden="true">
                  ←
                </span>
                <span>返回首页</span>
              </button>
            </div>
            <div className="section-heading compact-heading">
              <div>
                <span className="section-kicker">记录</span>
                <h2>最近做过</h2>
              </div>
              <p>你已完成 {props.historyCount} 次下厨</p>
            </div>
            {recentHistoryItems.length > 0 ? (
              <div className="import-history-list">
                {recentHistoryItems.slice(0, 6).map(({ entry, recipe }) => (
                  <article key={entry.id} className="import-history-item ds-card ds-card-asset">
                    <div>
                      <strong>{recipe.title}</strong><RecipeByline recipe={recipe} />
                      <p>{recipe.difficulty} · {formatMinutes(recipe.duration)}</p>
                      <span>
                        {new Date(entry.finishedAt).toLocaleString('zh-CN', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <button className="ghost-button small-button" type="button" onClick={() => props.onSelectRecipe(recipe.id)}>
                      再看一遍
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <div className="status-card ds-card ds-card-state">
                <h3>最近做过还没有内容</h3>
                <p>你完成第一道菜之后，这里就会优先显示最近的做菜记录。</p>
              </div>
            )}
          </section>
        </main>
      )
    }

    return null
  }

  if (homeSubpage) {
    return renderSubpage()
  }

  return (
    <main className="dish-feed">
      <header className="feed-nav">
        <h1><svg aria-hidden="true" width="29" height="29" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M7 20C0 19 1 8 9 9c2-8 13-8 15 0 8-1 9 10 1 11v7H7zM8 23h16M13 14v2m6-2v2"/></svg>小白下厨</h1>
        <button onClick={props.onFollowing}>关注</button>
        <button onClick={() => openHomeSubpage('history')}>最近做过</button>
        <button className="feed-search" onClick={props.onSearchEntryClick} aria-label="搜索菜谱">
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        </button>
      </header>
      <div className="filter-strip">
      <div className="quick-filters">
        {([['全部','全部','全部'],['15 分钟内','全部',15],['新手友好','零失败','全部'],['周末进阶','周末进阶','全部']] as const).map(([label,d,t]) =>
          <button key={label} aria-pressed={props.difficulty===d && props.timeLimit===t} onClick={()=>{props.onDifficultyChange(d);props.onTimeLimitChange(t)}}>{label}</button>)}
      </div>
      <button type="button" className="fine-toggle" aria-label="筛选菜谱" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(!filtersOpen)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg></button>
      {filtersOpen && <div className="feed-filters">
        <select aria-label="难度" value={props.difficulty} onChange={e => props.onDifficultyChange(difficultyOptions[e.target.selectedIndex])}>
          {difficultyOptions.map(v => <option key={v} value={v}>{v === '全部' ? '全部难度' : v}</option>)}
        </select>
        <select aria-label="时长" value={props.timeLimit} onChange={e => props.onTimeLimitChange(timeOptions[e.target.selectedIndex])}>
          {timeOptions.map(v => <option key={v} value={v}>{v === '全部' ? '全部时长' : v + ' 分钟内'}</option>)}
        </select>
        {(props.difficulty !== '全部' || props.timeLimit !== '全部') &&
          <button onClick={() => { props.onDifficultyChange('全部'); props.onTimeLimitChange('全部') }}>重置</button>}
      </div>
      }
      </div>
      {ongoingRecipe && props.ongoingCookingSession && (
        <button className="feed-resume" onClick={() => props.onResumeCooking(ongoingRecipe.id, props.ongoingCookingSession!.stepIndex)}>
          继续做 · {ongoingRecipe.title}　 第 {props.ongoingCookingSession.stepIndex + 1} 步 ›
        </button>
      )}
      <section aria-label="推荐菜谱" aria-busy={props.isRecipesLoading}>
        <div className="recommend-heading">为你推荐
          <button disabled={props.isRecipesLoading} onClick={()=>{
            setSlide(0)
            setOffset(n=>n+Math.max(1,Math.floor(props.recipesData.length/3)))
            props.onRetry()
          }}>{props.isRecipesLoading ? '刷新中…' : '↻ 刷新'}</button>
        </div>
        {props.recipesError ? (
          <div className="status-card ds-card ds-card-state">
            <h3>菜谱暂时无法加载</h3>
            <p>{props.recipesError}</p>
            <button className="primary-button" onClick={props.onRetry}>
              重新加载
            </button>
          </div>
        ) : props.isRecipesLoading && props.recipesData.length === 0 ? (
          <div className="dish-loading" role="status" aria-label="正在加载菜谱"><i/><i/><i/></div>
        ) : (
          <div className="feed-grid">
            {props.recipesData.length > 0 ? displayed.slice(count-1).map((item,index) => {
              const recipe=index===0?displayed[active]:item
              const saved = props.favoriteRecipeIds.includes(recipe.id)
              return (
                <article className={index===0?"feed-item featured-dish":"feed-item"} key={recipe.id}
                  onTouchStart={index?undefined:e=>{touch.current=e.touches[0].clientX}}
                  onTouchEnd={index?undefined:e=>{
                    const dx=e.changedTouches[0].clientX-touch.current
                    if(Math.abs(dx)>48)setSlide((active+(dx<0?1:-1)+count)%count)
                  }}>
                  {index===0 && count>1 && <div className="dish-dots">{displayed.slice(0,count).map((r,i)=>
                    <button key={r.id} aria-label={'推荐第'+(i+1)+'张'} aria-pressed={active===i} onClick={()=>setSlide(i)}/>)}</div>}
                  <button className="feed-open" onClick={() => props.onSelectRecipe(recipe.id)}>
                    <span className="feed-photo" aria-hidden="true">
                      <span style={{ backgroundPosition: coverPosition(recipe.title) }} />
                    </span>
                    <strong>{recipe.title}</strong><RecipeByline recipe={recipe} />
                    <small>{formatMinutes(recipe.duration)} · {recipe.difficulty}</small>
                  </button>
                  <button className="feed-save" aria-label={(saved ? '取消收藏' : '收藏') + recipe.title}
                    aria-pressed={saved} onClick={() => props.onToggleFavorite(recipe.id)}>
                    <svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill={saved ? 'currentColor' : 'none'}>
                      <path d="M12 21 3.4 12.5C-2 6.7 6.6-.3 12 5.8 17.4-.3 26 6.7 20.6 12.5Z"/>
                    </svg>
                  </button>
                </article>
              )
            }) : (
              <div className="empty-state">
                <h3>没有找到匹配的菜</h3>
                <p>可以调整一下难度或时长筛选，看看别的推荐。</p>
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  )
}
