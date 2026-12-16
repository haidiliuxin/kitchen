import { useEffect, useState } from 'react'
import { difficultyOptions, formatMinutes, recipeCardStyle, timeOptions } from './shared.js'
import type { CookingHistoryEntry, Recipe } from '../../types.js'
import type { TimeLimit } from './shared.js'

type HomeScreenProps = {
  selectedRecipe: Recipe | null
  recipesData: Recipe[]
  searchQuery: string
  difficulty: (typeof difficultyOptions)[number]
  timeLimit: TimeLimit
  isRecipesLoading: boolean
  isHistoryLoading: boolean
  recipesError: string | null
  historyCount: number
  history: CookingHistoryEntry[]
  currentRecipeCompletions: number
  favoriteRecipeIds: string[]
  ongoingCookingSession: { recipeId: string; stepIndex: number } | null
  requestedEntry: {
    view: 'default' | 'history' | 'detail'
    recipeId?: string | null
    token: number
  }
  onStartCooking: (recipeId?: string) => void
  onResumeCooking: (recipeId: string, stepIndex: number) => void
  onToggleFavorite: (recipeId: string) => void
  onRetry: () => void
  onSelectRecipe: (recipeId: string) => void
  onSearchQueryChange: (value: string) => void
  onDifficultyChange: (value: (typeof difficultyOptions)[number]) => void
  onTimeLimitChange: (value: TimeLimit) => void
  onSearchEntryClick: () => void
  onImportEntryClick: () => void
  onDetailOpenChange?: (isOpen: boolean) => void
  onViewChange?: (view: 'default' | 'history' | 'detail') => void
  onDetailBackToSearch?: () => void
}

type HomeSubpage = 'history' | null


const covers = ['番茄炒蛋','青椒土豆丝','可乐鸡翅','葱油拌面','肉夹馍','九转大肠','韭菜炒鸡蛋','蛋挞','麻辣烫','堡','凉皮','煎饼果子','西瓜炒肉']

function coverPosition(title: string) {
  const match = covers.findIndex(name => title.includes(name))
  const tile = match < 0 ? 13 + title.length % 3 : match
  return ((tile % 4) * 100 / 3) + '% ' + (Math.floor(tile / 4) * 100 / 3) + '%'
}

export function HomeScreen(props: HomeScreenProps) {
  const [isDetailOpen, setIsDetailOpen] = useState(false)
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
    props.onDetailOpenChange?.(isDetailOpen)
  }, [isDetailOpen, props.onDetailOpenChange])

  useEffect(() => {
    props.onViewChange?.(isDetailOpen ? 'detail' : homeSubpage ?? 'default')
  }, [homeSubpage, isDetailOpen, props.onViewChange])

  useEffect(() => {
    if (!props.requestedEntry.token) {
      return
    }

    if (props.requestedEntry.view === 'history') {
      setIsDetailOpen(false)
      setHomeSubpage('history')
      return
    }

    if (props.requestedEntry.view === 'detail' && props.selectedRecipe) {
      setHomeSubpage(null)
      setIsDetailOpen(true)
      return
    }

    setIsDetailOpen(false)
    setHomeSubpage(null)
  }, [props.requestedEntry, props.selectedRecipe])

  const openRecipeDetail = (recipeId: string) => {
    props.onSelectRecipe(recipeId)
    setIsDetailOpen(true)
    setHomeSubpage(null)
  }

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
                      <strong>{recipe.title}</strong>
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
                    <button className="ghost-button small-button" type="button" onClick={() => openRecipeDetail(recipe.id)}>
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

  if (isDetailOpen && props.selectedRecipe) {
    return (
      <main className="mobile-page-stack recipe-detail-screen">
        <header className="recipe-detail-topbar ds-detail-topbar">
          <button
            className="back-button ghost-button small-button recipe-detail-back-button"
            onClick={() => {
              setIsDetailOpen(false)
              props.onDetailBackToSearch?.()
            }}
          >
            <span className="back-button-icon" aria-hidden="true">
              ←
            </span>
            <span>返回</span>
          </button>
          <div className="recipe-detail-topbar-copy">
            <span className="section-kicker">菜品详情</span>
            <strong>{props.selectedRecipe.title}</strong>
          </div>
        </header>

        <section className="panel mobile-page-section recipe-detail-page ds-detail-page">
          <div className="recipe-detail-hero recipe-detail-hero-mobile" style={recipeCardStyle(props.selectedRecipe)}>
            <span className="detail-scene">{props.selectedRecipe.scene}</span>
            <h2>{props.selectedRecipe.title}</h2>
            <p>{props.selectedRecipe.description}</p>

            <div className="recipe-detail-hero-meta">
              <span className="recipe-chip">{props.selectedRecipe.difficulty}</span>
              <span className="recipe-chip">{formatMinutes(props.selectedRecipe.duration)}</span>
              <span className="recipe-chip">{props.selectedRecipe.servings} 人份</span>
            </div>
          </div>

          <div className="detail-stack">
            <section className="detail-block detail-block-emphasis ds-card ds-card-detail-info">
              <div className="section-heading compact-heading">
                <div>
                  <span className="section-kicker">新手提示</span>
                  <h3>先看重点</h3>
                </div>
              </div>
              <div className="insight-grid">
                <article className="insight-card ds-card ds-card-state">
                  <span>成功关键</span>
                  <strong>{props.selectedRecipe.highlight}</strong>
                </article>
                <article className="insight-card ds-card ds-card-state">
                  <span>易错提醒</span>
                  <strong>{props.selectedRecipe.riskNote}</strong>
                </article>
              </div>
            </section>

            <section className="detail-block ds-card ds-card-detail-info">
              <div className="section-heading compact-heading">
                <div>
                  <span className="section-kicker">食材准备</span>
                  <h3>需要的食材和工具</h3>
                </div>
              </div>
              <ul className="ingredient-list">
                {props.selectedRecipe.ingredients.map((ingredient) => (
                  <li key={ingredient.name}>
                    <span>{ingredient.name}</span>
                    <strong>{ingredient.amount}</strong>
                  </li>
                ))}
              </ul>
              <div className="tool-row">
                {props.selectedRecipe.tools.map((tool) => (
                  <span key={tool} className="tool-chip">
                    {tool}
                  </span>
                ))}
              </div>
            </section>

            <section className="detail-block ds-card ds-card-detail-info">
              <div className="section-heading compact-heading">
                <div>
                  <span className="section-kicker">详细步骤</span>
                  <h3>按顺序完成</h3>
                </div>
              </div>
              <ol className="step-preview-list">
                {props.selectedRecipe.steps.map((step, index) => (
                  <li key={step.title}>
                    <span>{`${index + 1}`.padStart(2, '0')}</span>
                    <div>
                      <strong>{step.title}</strong>
                      <p>{step.instruction}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="detail-block ds-card ds-card-detail-info">
              <div className="section-heading compact-heading">
                <div>
                  <span className="section-kicker">易错点</span>
                  <h3>常见翻车补救</h3>
                </div>
              </div>
              <div className="rescue-list">
                {props.selectedRecipe.rescueTips.slice(0, 3).map((tip) => (
                  <article key={tip.issue} className="rescue-card ds-card ds-card-state">
                    <strong>{tip.issue}</strong>
                    <p>{tip.answer}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="detail-block detail-summary-card ds-card ds-card-state">
              <span className="section-kicker">完成记录</span>
              <strong>你已经做过这道菜 {props.currentRecipeCompletions} 次</strong>
            </section>
          </div>
        </section>

        <div className="recipe-detail-bottom-bar">
          <div className="detail-actions">
            <button
              className="ghost-button recipe-detail-favorite-button"
              onClick={() => props.onToggleFavorite(props.selectedRecipe!.id)}
            >
              {props.favoriteRecipeIds.includes(props.selectedRecipe.id) ? '已收藏' : '收藏这道菜'}
            </button>
            <button
              className="primary-button recipe-detail-cta"
              onClick={() => props.onStartCooking(props.selectedRecipe!.id)}
              disabled={props.selectedRecipe.steps.length === 0}
            >
              先备菜再跟做
            </button>
          </div>
        </div>
      </main>
    )
  }

  if (homeSubpage) {
    return renderSubpage()
  }

  return (
    <main className="dish-feed">
      <header className="feed-nav">
        <h1>发现</h1>
        <button onClick={() => openHomeSubpage('history')}>最近做过</button>
        <button className="feed-search" onClick={props.onSearchEntryClick} aria-label="搜索菜谱">
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        </button>
        <button className="feed-add" onClick={props.onImportEntryClick} aria-label="导入菜谱">＋</button>
      </header>
      <div className="feed-filters">
        <select aria-label="难度" value={props.difficulty} onChange={e => props.onDifficultyChange(difficultyOptions[e.target.selectedIndex])}>
          {difficultyOptions.map(v => <option key={v} value={v}>{v === '全部' ? '全部难度' : v}</option>)}
        </select>
        <select aria-label="时长" value={props.timeLimit} onChange={e => props.onTimeLimitChange(timeOptions[e.target.selectedIndex])}>
          {timeOptions.map(v => <option key={v} value={v}>{v === '全部' ? '全部时长' : v + ' 分钟内'}</option>)}
        </select>
        {(props.difficulty !== '全部' || props.timeLimit !== '全部') &&
          <button onClick={() => { props.onDifficultyChange('全部'); props.onTimeLimitChange('全部') }}>重置</button>}
      </div>
      {ongoingRecipe && props.ongoingCookingSession && (
        <button className="feed-resume" onClick={() => props.onResumeCooking(ongoingRecipe.id, props.ongoingCookingSession!.stepIndex)}>
          继续做 · {ongoingRecipe.title}　 第 {props.ongoingCookingSession.stepIndex + 1} 步 ›
        </button>
      )}
      <section aria-label="推荐菜谱">
        {props.recipesError ? (
          <div className="status-card ds-card ds-card-state">
            <h3>菜谱暂时无法加载</h3>
            <p>{props.recipesError}</p>
            <button className="primary-button" onClick={props.onRetry}>
              重新加载
            </button>
          </div>
        ) : props.isRecipesLoading && props.recipesData.length === 0 ? (
          <div className="status-card ds-card ds-card-state">
            <h3>正在连接菜谱服务</h3>
            <p>请稍等，正在从数据库加载菜谱。</p>
          </div>
        ) : (
          <div className="feed-grid">
            {props.recipesData.length > 0 ? props.recipesData.map(recipe => {
              const saved = props.favoriteRecipeIds.includes(recipe.id)
              return (
                <article className="feed-item" key={recipe.id}>
                  <button className="feed-open" onClick={() => openRecipeDetail(recipe.id)}>
                    <span className="feed-photo" aria-hidden="true">
                      <span style={{ backgroundPosition: coverPosition(recipe.title) }} />
                    </span>
                    <strong>{recipe.title}</strong>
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
