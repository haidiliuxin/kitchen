import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './App.css'
import { ChefFeed } from './features/kitchen/ChefFeed.js'
import { CookScreen } from './features/kitchen/CookScreen.js'
import { FinishScreen } from './features/kitchen/FinishScreen.js'
import { formatTimer } from './features/kitchen/shared.js'
import { HomeScreen } from './features/kitchen/HomeScreen.js'
import { ImportScreen } from './features/kitchen/ImportScreen.js'
import { PrepScreen } from './features/kitchen/PrepScreen.js'
import { ProfileScreen } from './features/kitchen/ProfileScreen.js'
import type { ProfileView } from './features/kitchen/ProfileScreen.js'
import { SearchHubScreen } from './features/kitchen/SearchHubScreen.js'
import { useKitchenApp } from './features/kitchen/useKitchenApp.js'
import {
  requestJson, fetchRecipes, fetchRecipe, loginOrRegister,
  logoutSession,
  createRecipeDraft,
  getConfiguredApiBaseUrl,
  resetConfiguredApiBaseUrl,
  setConfiguredApiBaseUrl,
  testApiServer,
  parseServerAddress,
  updateRecipeVisibility,
} from './lib/api.js'
import type { AuthSession, AccountData, Recipe } from './types.js'

type MainTab = 'home' | 'community' | 'profile'
type AuthState = AuthSession
const AUTH_STORAGE_KEY = 'kitchen-helper:auth'

const tabItems = [
  ['home','首页','M3 10 12 3l9 7v11h-7v-7h-4v7H3Z'],
  ['community','社区','M16 21v-2a6 6 0 0 0-12 0v2 M10 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M17 4q6 4 0 7 M18 14q4 1 4 7'],
  ['create','添加','M4 12h16 M12 4v16'],
  ['favorites','收藏','M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z'],
  ['profile','我的','M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M4 21a8 7 0 0 1 16 0Z'],
] as const

function readLocalStorageValue<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') {
    return fallback
  }

  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) {
      return fallback
    }

    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function getScrollTop() {
  return window.scrollY ?? document.documentElement.scrollTop ?? document.body.scrollTop ?? 0
}

function restoreScrollPosition(top: number) {
  window.scrollTo({ top, left: 0, behavior: 'auto' })
  document.documentElement.scrollTop = top
  document.body.scrollTop = top
  document.scrollingElement?.scrollTo({ top, left: 0, behavior: 'auto' })
}

function App() {
  const app = useKitchenApp()
  const createMenu = useRef<HTMLDialogElement>(null)
  const [following,setFollowing] = useState(false)
  const [activeTab, setActiveTab] = useState<MainTab>('home')
  const [authState, setAuthState] = useState<AuthState | null>(() => readLocalStorageValue<AuthState | null>(AUTH_STORAGE_KEY, null))
  const [loginIdentifier, setLoginIdentifier] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [account,setAccount] = useState<AccountData>({profile:null,favorites:[]})
  const [searchStatus,setSearchStatus] = useState('')
  const [catalog,setCatalog] = useState<Recipe[]>([])
  const [revision, setRevision] = useState(0)
  const refreshAccount = () => setRevision(n=>n+1)
  const favoriteRecipeIds = account.favorites
  const [lastCookingSession, setLastCookingSession] = useState<{ recipeId: string; stepIndex: number } | null>(null)
  const [communityDetailRequest, setCommunityDetailRequest] = useState<string | null>(null)
  const [isSearchScreenOpen, setIsSearchScreenOpen] = useState(false)
  const [isImportScreenOpen, setIsImportScreenOpen] = useState(false)
  const [importScreenEntryRequest, setImportScreenEntryRequest] = useState<{ view: 'default' | 'history'; token: number }>({
    view: 'default',
    token: 0,
  })
  const [profileView, setProfileView] = useState<ProfileView>('overview')
  const [serverBaseUrl, setServerBaseUrl] = useState(() => getConfiguredApiBaseUrl())
  const [serverBaseUrlDraft, setServerBaseUrlDraft] = useState(() => getConfiguredApiBaseUrl() || window.location.origin)
  const [serverConnectionStatus, setServerConnectionStatus] = useState<string | null>(null)
  const [isTestingServerConnection, setIsTestingServerConnection] = useState(false)
  const [isCreatingRecipe, setIsCreatingRecipe] = useState(false)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const [returnToSearchAfterDetail, setReturnToSearchAfterDetail] = useState(false)
  const [homeView, setHomeView] = useState<'default' | 'history' | 'detail'>('default')
  const [homeEntryRequest, setHomeEntryRequest] = useState<{
    view: 'default' | 'history' | 'detail'
    recipeId?: string | null
    token: number
  }>({
    view: 'default',
    recipeId: null,
    token: 0,
  })
  const lastRootBackAtRef = useRef(0)
  const handleAppBackRef = useRef<() => boolean>(() => true)

  const isCookingFlow = app.screen === 'prep' || app.screen === 'cook' || app.screen === 'finish'
  const isLoggedIn = Boolean(authState)
  const shouldShowBottomTabBar =
    !isSearchScreenOpen && !isImportScreenOpen
  const scrollPositionsRef = useRef<Record<string, number>>({})
  const currentViewKey = isCookingFlow
    ? `flow:${app.screen}`
    : isImportScreenOpen
      ? `overlay:import:${importScreenEntryRequest.view}`
      : isSearchScreenOpen
        ? 'overlay:search'
        : activeTab === 'home'
          ? `tab:home:${homeView}`
          : activeTab === 'profile' ? `tab:profile:${profileView}` : `tab:${activeTab}`

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual'
    }
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return
    }

    let isDisposed = false
    let removeListener: (() => void) | null = null

    void CapacitorApp.addListener('backButton', () => {
      const handled = handleAppBackRef.current()
      if (!handled) {
        void CapacitorApp.exitApp()
      }
    }).then((handle) => {
      if (isDisposed) {
        void handle.remove()
        return
      }

      removeListener = () => {
        void handle.remove()
      }
    })

    return () => {
      isDisposed = true
      removeListener?.()
    }
  }, [])

  useEffect(() => {
    if (authState && !authState.user?.id) {
      setAuthState(null)
      return
    }

    if (typeof window === 'undefined') {
      return
    }

    try {
      if (authState) {
        window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authState))
      } else {
        window.localStorage.removeItem(AUTH_STORAGE_KEY)
      }
    } catch {
      // Ignore storage write failures.
    }
  }, [authState])

  useEffect(() => {
    const expired = () => {
      localStorage.removeItem(AUTH_STORAGE_KEY)
      window.location.reload()
    }
    window.addEventListener('kitchen-session-expired', expired)
    return () => window.removeEventListener('kitchen-session-expired', expired)
  }, [])

  useEffect(()=>{
    if (!authState) return
    let stopped=false
    requestJson<AccountData>('/api/community/me').then(data=>{
      if(stopped) return
      if(!data.profile) window.dispatchEvent(new Event('kitchen-session-expired'))
      else setAccount(data)
    }).catch(()=>{if(!stopped) setServerConnectionStatus('账户同步失败，请检查服务器地址。')})
    return ()=>{stopped=true}
  },[authState,activeTab,revision,serverBaseUrl])

  useEffect(()=>{
    if(activeTab!=='profile' && !isSearchScreenOpen)return
    if(isSearchScreenOpen) setSearchStatus('正在加载菜谱…')
    let stopped=false
    fetchRecipes().then(data=>{
      if(!stopped){ setCatalog(data); setSearchStatus('') }
    }).catch(()=>{
      if(stopped) return
      if(isSearchScreenOpen) setSearchStatus('暂时连不上服务器，请检查网络后重新打开搜索。')
      else setServerConnectionStatus('菜谱同步失败，请检查网络。')
    })
    return ()=>{stopped=true}
  },[activeTab,revision,authState,serverBaseUrl,isSearchScreenOpen])

  useLayoutEffect(() => {
    const savedTop = scrollPositionsRef.current[currentViewKey] ?? 0
    restoreScrollPosition(savedTop)
    const frameId = window.requestAnimationFrame(() => {
      restoreScrollPosition(savedTop)
    })

    return () => {
      window.cancelAnimationFrame(frameId)
      scrollPositionsRef.current[currentViewKey] = getScrollTop()
    }
  }, [currentViewKey])

  useEffect(() => {
    if (app.screen === 'cook' && app.selectedRecipe) {
      setLastCookingSession({
        recipeId: app.selectedRecipe.id,
        stepIndex: app.currentStepIndex,
      })
    }
  }, [app.currentStepIndex, app.screen, app.selectedRecipe])

  useEffect(() => {
    if (authState) {
      setLoginIdentifier(authState.user.identifier)
      return
    }

    setLoginIdentifier('')
  }, [authState])

  const handleTabChange = (nextTab: MainTab) => {
    app.setNotice(null)
    importAfterLogin.current = false
    setFollowing(false)
    setActiveTab(nextTab)
    setHomeView('default')
    if (nextTab !== 'profile') {
      setProfileView('overview')
    }
    if (nextTab !== 'community') {
      setCommunityDetailRequest(null)
    }
    setIsSearchScreenOpen(false)
    setIsImportScreenOpen(false)
    setReturnToSearchAfterDetail(false)
  }

  const handleAppBack = () => {
    if (createMenu.current?.open) { createMenu.current.close(); return true }
    if (app.screen === 'prep') {
      app.setScreen('discover')
      if (returnToSearchAfterDetail) openSearchScreen()
      else if (activeTab === 'home') openHomeEntry(homeView === 'history' ? 'history' : 'default')
      return true
    }

    if (app.screen === 'cook') {
      if (app.coachOpen) { app.closeCoach(); return true }
      if (app.menuOpen) { app.setMenuOpen(false); return true }
      app.disableVoice()
      app.setNotice(null)
      app.setScreen('prep')
      return true
    }

    if (app.screen === 'finish') {
      app.setScreen('discover')
      openHomeEntry('default')
      return true
    }

    if (isImportScreenOpen) {
      closeImportScreen()
      return true
    }

    if (isSearchScreenOpen) {
      closeSearchScreen()
      return true
    }

    if (activeTab === 'home' && homeView !== 'default') {
      openHomeEntry('default')
      return true
    }

    if (activeTab === 'profile' && profileView !== 'overview') {
      setProfileView('overview')
      return true
    }

    if (activeTab !== 'home') {
      handleTabChange('home')
      return true
    }

    const now = Date.now()
    if (now - lastRootBackAtRef.current < 1800) {
      return false
    }

    lastRootBackAtRef.current = now
    app.setNotice('再按一次返回键退出小白下厨。')
    return true
  }

  handleAppBackRef.current = handleAppBack

  const openSearchScreen = () => {
    app.setNotice(null)
    setIsImportScreenOpen(false)
    setIsSearchScreenOpen(true)
    setReturnToSearchAfterDetail(false)
  }

  const closeSearchScreen = () => {
    app.setSearchQuery('')
    setIsSearchScreenOpen(false)
    setReturnToSearchAfterDetail(false)
  }

  const importAfterLogin = useRef(false)
  const openImportScreen = () => {
    if (!isLoggedIn) {
      handleTabChange('profile')
      setProfileView('overview')
      importAfterLogin.current = true
      app.setNotice('登录后即可导入菜谱。')
      return
    }
    app.setNotice(null)
    setIsSearchScreenOpen(false)
    setIsImportScreenOpen(true)
    setImportScreenEntryRequest((previous) => ({ view: 'default', token: previous.token + 1 }))
    setReturnToSearchAfterDetail(false)
  }

  const closeImportScreen = () => {
    setIsImportScreenOpen(false)
    setReturnToSearchAfterDetail(false)
  }

  const openHomeEntry = (view: 'default' | 'history' | 'detail', recipeId?: string | null) => {
    setActiveTab('home')
    setIsSearchScreenOpen(false)
    setIsImportScreenOpen(false)
    if (view === 'detail') {
      app.openPrep(recipeId ?? undefined)
      return
    }
    setHomeView(view)
    setHomeEntryRequest((previous) => ({
      view,
      recipeId: recipeId ?? null,
      token: previous.token + 1,
    }))
  }

  const openImportHistoryEntry = () => {
    setIsSearchScreenOpen(false)
    setIsImportScreenOpen(true)
    setImportScreenEntryRequest((previous) => ({ view: 'history', token: previous.token + 1 }))
  }

  const saveRecentSearch = (value: string) => {
    const normalized = value.trim()
    if (!normalized) {
      return
    }

    setRecentSearches((previous) => [normalized, ...previous.filter((item) => item !== normalized)].slice(0, 8))
  }

  const openRecipe = async (id:string) => {
    try {
      const recipe=await fetchRecipe(id,AbortSignal.timeout(12000))
      app.openPrep(recipe)
    } catch {app.setNotice('无法打开菜谱，请检查网络或作品是否仍然公开。')}
  }

  const myRecipes = catalog.filter((recipe) => authState?.user.id && recipe.ownerUserId === authState.user.id)
  const favoriteRecipes = catalog.filter((recipe) => favoriteRecipeIds.includes(recipe.id))
  const recentHistoryRecipes = app.history
    .map((entry) => ({
      entry,
      recipe: catalog.find((recipe) => recipe.id === entry.recipeId) ?? null,
    }))
    .filter((item): item is { entry: (typeof app.history)[number]; recipe: (typeof app.recipesData)[number] } => Boolean(item.recipe))
    .filter((item, index, all) => all.findIndex((candidate) => candidate.entry.recipeId === item.entry.recipeId) === index)
    .slice(0, 6)

  const toggleFavoriteRecipe = async (id:string) => {
    if(!authState){app.setNotice('登录后可以收藏菜谱。');return}
    const enabled=!favoriteRecipeIds.includes(id)
    try {
      await requestJson('/api/community/action',{method:'POST',body:JSON.stringify({kind:'favorite',id,enabled})})
      refreshAccount()
    } catch {app.setNotice('收藏更新失败，请检查网络。')}
  }

  const clearRecentSearches = () => {
    setRecentSearches([])
  }

  const handleLoginSubmit = async (mode:'login'|'register') => {
    const identifier = loginIdentifier.trim()
    const password = loginPassword.trim()
    if (!identifier || !password) {
      return
    }

    try {
      const session = await loginOrRegister(identifier, password,mode)
      app.clearAccountData()
      setLastCookingSession(null)
      setAuthState(session)
      if (importAfterLogin.current) {
        importAfterLogin.current = false
        setIsImportScreenOpen(true)
        setImportScreenEntryRequest(previous => ({view:'default', token:previous.token+1}))
      }
      setLoginPassword('')
      app.setReloadNonce((previous) => previous + 1)
      app.setNotice(session.isNewUser ? '已创建账户并登录。' : '登录成功。')
    } catch (error) {
      app.setNotice(error instanceof Error ? error.message : '登录失败，请稍后再试。')
    }
  }

  const handleLogout = async () => {
    app.setImportedDetail(null)
    await logoutSession()
    setAuthState(null)
    setAccount({profile:null,favorites:[]})
    setCatalog([])
    setLastCookingSession(null)
    app.clearAccountData()
    setLoginIdentifier('')
    setLoginPassword('')
    app.setReloadNonce((previous) => previous + 1)
    app.setNotice('已退出登录。')
  }

  const handleProfileViewChange = (nextView: ProfileView) => {
    scrollPositionsRef.current[`tab:profile:${profileView}`] = getScrollTop()
    setProfileView(nextView)
  }

  const handleCreateRecipe = async (payload: Parameters<typeof createRecipeDraft>[0], file: File | null, publish:boolean,editId?:string) => {
    if (!isLoggedIn || isCreatingRecipe) return false
    setIsCreatingRecipe(true)
    let saved=false
    try {
      const recipe=editId?await requestJson<{id:string}>('/api/recipes/'+encodeURIComponent(editId)+'/edit',{method:'POST',body:JSON.stringify(payload)}):await createRecipeDraft(payload)
      saved=true
      if(file) await requestJson('/api/community/media/'+recipe.id,{method:'POST',headers:{'Content-Type':file.type},body:file})
      if(publish) await updateRecipeVisibility(recipe.id,'public')

      app.setNotice(publish?'已提交审核，通过后公开。':'已保存到我的菜谱。')
      return true
    } catch(error) {
      app.setNotice((saved?'已保存私有草稿，可在下方重新上传或发布。':'')+(error instanceof Error?error.message:'创建失败。'))
      return saved
    } finally {
      setIsCreatingRecipe(false)
      app.setReloadNonce(n=>n+1)
      refreshAccount()
    }
  }

  const handleToggleRecipeVisibility = async (recipeId: string, visibility: 'public' | 'private') => {
    if (!isLoggedIn) {
      app.setNotice('请先登录。')
      return
    }

    try {
      await updateRecipeVisibility(recipeId, visibility)
      refreshAccount()
      app.setReloadNonce((previous) => previous + 1)
      app.setNotice(visibility === 'public' ? '已提交审核，通过后公开。' : '菜谱已设为私有。')
    } catch (error) {
      app.setNotice(error instanceof Error ? error.message : '更新菜谱状态失败。')
    }
  }

  useEffect(() => {
    if (!app.notice) return
    const delay = /成功|已保存|已发布|已退出|已创建|已收藏/.test(app.notice) ? 3000 : 8000
    const id = window.setTimeout(() => app.setNotice(null), delay)
    return () => window.clearTimeout(id)
  }, [app.notice, app.setNotice])

  const testRequest = useRef<AbortController | null>(null)
  useEffect(() => () => testRequest.current?.abort(), [])

  const changeServerDraft = (value: string) => {
    testRequest.current?.abort()
    testRequest.current = null
    setIsTestingServerConnection(false)
    setServerConnectionStatus(null)
    setServerBaseUrlDraft(value)
  }

  const validAddress = () => {
    const address = parseServerAddress(serverBaseUrlDraft)
    if (!address) setServerConnectionStatus('请输入 IP 和端口或完整的 HTTP / HTTPS 地址。')
    return address
  }

  const applyAddress = (reset: boolean) => {
    const address = reset ? null : validAddress()
    if (!reset && !address) return
    const active = address ? setConfiguredApiBaseUrl(address) : resetConfiguredApiBaseUrl()
    if (authState && (active || window.location.origin) !== (serverBaseUrl || window.location.origin)) {
      window.dispatchEvent(new Event('kitchen-session-expired'))
      return
    }
    setServerBaseUrl(active)
    changeServerDraft(active || window.location.origin)
    setServerConnectionStatus(reset ? '已恢复默认地址。' : '地址已保存。')
    app.setReloadNonce((previous) => previous + 1)
  }

  const handleTestServerConnection = async () => {
    const target = validAddress()
    if (!target) return
    testRequest.current?.abort()
    const request = new AbortController()
    testRequest.current = request
    const timeout = window.setTimeout(() => request.abort(), 8000)
    setIsTestingServerConnection(true)
    setServerConnectionStatus(null)
    try {
      await testApiServer(target, request.signal)
      if (testRequest.current === request) {
        setServerConnectionStatus(target === (serverBaseUrl || window.location.origin) ? '连接成功。' : '连接成功，保存后生效。')
      }
    } catch (error) {
      if (testRequest.current !== request) return
      if (request.signal.aborted) setServerConnectionStatus('连接超时，请确认手机和电脑在同一网络，后端已启动。')
      else if (error instanceof SyntaxError) setServerConnectionStatus('响应格式不正确，请确认填写的是后端地址。')
      else if (error instanceof TypeError) setServerConnectionStatus('连接失败，请检查网络、电脑 IP 和端口。')
      else setServerConnectionStatus(error instanceof Error ? error.message : '连接失败。')
    } finally {
      window.clearTimeout(timeout)
      if (testRequest.current === request) {
        testRequest.current = null
        setIsTestingServerConnection(false)
      }
    }
  }

  const {timer}=app
  const reminders = timer.reminders.filter(item => app.screen !== 'cook' || item.state === 'finished')
  const showReturn = reminders.length > 0
  const continueTimer = async (item: typeof reminders[number]) => {
    const {target} = item
    try{
      const recipe=catalog.find(r=>r.id===target.recipeId)??app.recipesData.find(r=>r.id===target.recipeId)
        ??await fetchRecipe(target.recipeId,AbortSignal.timeout(12000))
      setIsSearchScreenOpen(false)
      setIsImportScreenOpen(false)
      setReturnToSearchAfterDetail(false)
      app.closeCoach()
      app.resumeCooking(target.recipeId,target.stepIndex,recipe)
      if(item.state==='finished') timer.dismiss(item.alarmId)
    }catch{app.setNotice('暂时无法打开这道菜，请检查网络或菜谱权限后重试。')}
  }
  return (
    <div className={`app-shell ${isCookingFlow ? 'app-shell-cooking' : 'app-shell-mobile'}`}>
      {showReturn && <div className="timer-space">
        <div className="timer-stack">
          {reminders.map(item => (
            <div className="timer-return" key={item.alarmId}>
              <button onClick={()=>void continueTimer(item)}>
                <strong>◷ {item.state==='finished'?'时间到':(item.state==='paused'?'已暂停 ':'')+formatTimer(item.secondsLeft)}</strong>
                <span><b>{item.target.title} · 第 {item.target.stepIndex+1} 步</b><small>{item.label}</small></span>
                <b>继续做 ›</b>
              </button>
              {item.state==='finished' && <button aria-label="关闭计时提醒" onClick={()=>timer.dismiss(item.alarmId)}>×</button>}
            </div>
          ))}
        </div>
      </div>}
      {app.notice && (
        <div className="notice-banner" role="status">
          <span>{app.notice}</span>
          <button className="ghost-button small-button" onClick={() => app.setNotice(null)}>
            关闭
          </button>
        </div>
      )}

      {isCookingFlow ? (
        <>
          {app.screen === 'prep' && app.selectedRecipe && (
            <PrepScreen
              selectedRecipe={app.selectedRecipe}
              prepPlan={app.prepPlan}
              servings={app.prepServings}
              missingIngredients={app.prepMissingIngredients}
              isLoading={app.isPrepPlanLoading}
              error={app.prepPlanError}
              onBack={handleAppBack}
              favorite={favoriteRecipeIds.includes(app.selectedRecipe.id)}
              onFavorite={() => toggleFavoriteRecipe(app.selectedRecipe!.id)}
              onServingsChange={app.setPrepServings}
              onToggleMissingIngredient={app.toggleMissingIngredient}
              onMissingAmountChange={app.updateMissingIngredientAmount}
              onRefreshPlan={app.refreshPrepPlan}
              onStartCooking={app.startCooking}
            />
          )}

          {app.screen === 'cook' && app.selectedRecipe && app.currentStep && (
            <CookScreen
              selectedRecipe={app.selectedRecipe}
              currentStep={app.currentStep}
              currentStepIndex={app.currentStepIndex}
              timer={app.timer}
              voiceEnabled={app.voiceEnabled}
              voiceStatus={app.voiceStatus}
              lastCommand={app.lastVoiceCommand}
              coachOpen={app.coachOpen}
              onOpenCoach={app.openCoach}
              onCloseCoach={app.closeCoach}
              menuOpen={app.menuOpen}
              onMenu={app.setMenuOpen}
              prepPlan={app.prepPlan}
              wakeWords={app.wakeWords}
              liveCoachNote={app.liveCoachNote}
              messages={app.messages}
              quickPrompts={app.quickPrompts}
              assistantInput={app.assistantInput}
              isAssistantLoading={app.isAssistantLoading}
              isFinishing={app.isFinishing}
              onBackToDiscover={handleAppBack}
              onJumpToStep={app.jumpToStep}
              onToggleVoice={() => {
                app.timer.prepareAudio()
                void app.toggleVoice()
              }}
              onPromptClick={(question) => {
                void app.submitAssistantQuestion(question, true)
              }}
              onAssistantInputChange={app.setAssistantInput}
              onAssistantSubmit={() => {
                const question = app.assistantInput.trim()
                if (!question) {
                  return
                }

                void app.submitAssistantQuestion(question, true)
                app.setAssistantInput('')
              }}
              onFinishCooking={() => {
                void app.finishCooking()
              }}
            />
          )}

          {app.screen === 'finish' && app.selectedRecipe && (
            <FinishScreen
              selectedRecipe={app.selectedRecipe}
              recommendations={app.recommendations} onRefresh={app.refreshRecommendations} refreshing={app.refreshing}
              historyCount={app.history.length}
              currentRecipeCompletions={app.currentRecipeCompletions}
              isFavorite={app.selectedRecipe ? favoriteRecipeIds.includes(app.selectedRecipe.id) : false}
              onRestartRecipe={app.startCooking}
              onToggleFavorite={() => {
                if (app.selectedRecipe) {
                  toggleFavoriteRecipe(app.selectedRecipe.id)
                }
              }}
              onOpenCurrentRecipeDetail={() => {
                if (app.selectedRecipe) {
                  app.setSelectedRecipeId(app.selectedRecipe.id)
                }
                app.setScreen('discover')
                openHomeEntry('detail', app.selectedRecipe?.id ?? null)
              }}
              onOpenRecentHistory={() => {
                app.setScreen('discover')
                openHomeEntry('history')
              }}
              onOpenCommunity={() => {
                app.setScreen('discover')
                handleTabChange('community')
              }}
              onOpenRecipe={(recipeId) => {
                app.setSelectedRecipeId(recipeId)
                app.setScreen('discover')
                openHomeEntry('detail', recipeId)
              }}
              onBackToDiscover={() => {
                app.setScreen('discover')
                openHomeEntry('default')
              }}
            />
          )}
        </>
      ) : (
        <div className="mobile-app-frame">
          <div className="mobile-app-content">
            {isImportScreenOpen ? (
              <ImportScreen
                onBack={closeImportScreen}
                requestedEntry={importScreenEntryRequest}
                onImportCompleted={() => {
                  app.setReloadNonce((previous) => previous + 1)
                }}
                onOpenGeneratedRecipe={(recipe) => {
                  setIsImportScreenOpen(false)
                  app.openPrep(recipe)
                }}
              />
            ) : isSearchScreenOpen ? (
              <SearchHubScreen
                onBack={closeSearchScreen}
                status={searchStatus}
                recipesData={catalog}
                searchQuery={app.searchQuery}
                onSearchQueryChange={app.setSearchQuery}
                recentSearches={recentSearches}
                onSaveRecentSearch={saveRecentSearch}
                onClearRecentSearches={clearRecentSearches}
                onOpenRecipe={(recipeId) => {
                  saveRecentSearch(app.searchQuery)
                  setReturnToSearchAfterDetail(true)
                  setIsSearchScreenOpen(false)
                  app.openPrep(catalog.find(recipe => recipe.id === recipeId) ?? recipeId)
                }}
              />
            ) : (
              <>
                {activeTab === 'home' && (
                  <HomeScreen personalized={isLoggedIn} key={authState?.user.id??"guest"}
                    recipesData={app.recipesData}
                    difficulty={app.difficulty as any}
                    timeLimit={app.timeLimit}
                    isRecipesLoading={app.isRecipesLoading}
                    isHistoryLoading={app.isHistoryLoading}
                    recipesError={app.recipesError}
                    historyCount={app.history.length}
              history={app.history}
                    requestedEntry={homeEntryRequest}
                    favoriteRecipeIds={favoriteRecipeIds}
                    ongoingCookingSession={showReturn?null:lastCookingSession}
                    onResumeCooking={(recipeId, stepIndex) => app.resumeCooking(recipeId, stepIndex)}
                    onToggleFavorite={toggleFavoriteRecipe}
                    onRetry={app.retryLoading}
                    onSelectRecipe={app.openPrep}
                    onDifficultyChange={app.setDifficulty as any}
                    onTimeLimitChange={app.setTimeLimit}
                    onSearchEntryClick={openSearchScreen}
                    onFollowing={() => { handleTabChange(isLoggedIn ? 'community' : 'profile'); setFollowing(isLoggedIn) }}
                    onViewChange={setHomeView}
                  />
                )}

                {activeTab === 'community' && (
                  <ChefFeed
                    key={authState?.user.id}
                    userId={authState?.user.id}
                    initialFollowing={following} initialAuthor={communityDetailRequest || ''}
                    favorites={favoriteRecipeIds}
                    onFavorite={toggleFavoriteRecipe}
                    onOpen={openRecipe}
                    onLogin={()=>handleTabChange('profile')}
                    onPublish={()=>{handleTabChange('profile');setProfileView('posts')}}
                  />
                )}
                {activeTab === 'profile' && (
                  <ProfileScreen key={authState?.user.id ?? "guest"}
                    onBrowse={()=>handleTabChange('home')}
                    isLoggedIn={isLoggedIn}
                    loginIdentifier={loginIdentifier}
                    loginPassword={loginPassword}
                    favoriteRecipes={favoriteRecipes}
                    recentHistoryItems={recentHistoryRecipes}
                    profile={account.profile}
                    onChanged={refreshAccount}
                    myRecipes={myRecipes}
                    isCreatingRecipe={isCreatingRecipe}
                    view={profileView}
                    serverBaseUrl={serverBaseUrl}
                    serverBaseUrlDraft={serverBaseUrlDraft}
                    serverConnectionStatus={serverConnectionStatus}
                    isTestingServerConnection={isTestingServerConnection}
                    onViewChange={handleProfileViewChange}
                    onLoginIdentifierChange={setLoginIdentifier}
                    onLoginPasswordChange={setLoginPassword}
                    onLoginSubmit={handleLoginSubmit}
                    onLogout={() => {
                      void handleLogout()
                    }}
                    revision={revision} onCreateRecipe={handleCreateRecipe}
                    onToggleRecipeVisibility={(recipeId, visibility) => {
                      void handleToggleRecipeVisibility(recipeId, visibility)
                    }}
                    onServerBaseUrlDraftChange={changeServerDraft}
                    onSaveServerBaseUrl={() => applyAddress(false)}
                    onResetServerBaseUrl={() => applyAddress(true)}
                    onTestServerConnection={() => {
                      void handleTestServerConnection()
                    }}
                    onOpenFavoriteRecipe={openRecipe}
                    onOpenHistoryRecipe={openRecipe}
                    onOpenImportHistory={openImportHistoryEntry}
                    onOpenMyPost={(postId) => {
                      setCommunityDetailRequest(postId)
                      handleTabChange('community')
                    }}
                  />
                )}
              </>
            )}
          </div>

          {shouldShowBottomTabBar ? (
            <>
              <nav className="bottom-tab-bar kitchen-tabs" aria-label="主导航">
                {tabItems.map(([id,label,path]) => (
                  <button key={id} aria-label={label} aria-current={(profileView==='favorites' && activeTab==='profile' ? 'favorites' : activeTab)===id ? 'page' : undefined}
                    onClick={() => {
                      if(id==='create') return createMenu.current?.showModal()
                      handleTabChange(id==='favorites' ? 'profile' : id)
                      setProfileView(id==='favorites' && isLoggedIn ? 'favorites' : 'overview')
                      if(id==='favorites' && !isLoggedIn) app.setNotice('登录后即可查看收藏。')
                    }}>
                    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={path}/></svg>
                    {id!=='create' && label}
                  </button>
                ))}
              </nav>
              <dialog className="create-menu" ref={createMenu} aria-label="添加菜谱">
                <button onClick={()=>{createMenu.current?.close();openImportScreen()}}>{isLoggedIn ? '导入视频菜谱' : '登录后导入菜谱'}</button>
                <button onClick={()=>{createMenu.current?.close();handleTabChange('profile');if(isLoggedIn)setProfileView('posts')}}>{isLoggedIn?'制作与发布菜谱':'登录后发布菜谱'}</button>
                <button onClick={()=>createMenu.current?.close()}>取消</button>
              </dialog>
            </>
          ) : null}
        </div>
      )}
    </div>
  )
}

export default App
