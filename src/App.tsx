import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './App.css'
import { ChefFeed } from './features/kitchen/ChefFeed.js'
import { CookScreen } from './features/kitchen/CookScreen.js'
import { FinishScreen } from './features/kitchen/FinishScreen.js'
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
  updateRecipeVisibility,
} from './lib/api.js'
import type { AuthSession, AccountData, Recipe } from './types.js'

type MainTab = 'home' | 'community' | 'profile'
type AuthState = AuthSession
const AUTH_STORAGE_KEY = 'kitchen-helper:auth'

const tabItems: Array<{ id: MainTab; label: string; icon: string }> = [
  { id: 'home', label: '首页', icon: '⌂' },
  { id: 'community', label: '交流', icon: '✦' },
  { id: 'profile', label: '我的', icon: '我' },
]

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

function isValidApiBaseUrl(value: string): boolean {
  const normalized = value.trim()
  if (!normalized) {
    return true
  }

  try {
    const parsedUrl = new URL(normalized)
    return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:'
  } catch {
    return false
  }
}

function App() {
  const app = useKitchenApp()
  const [activeTab, setActiveTab] = useState<MainTab>('home')
  const [authState, setAuthState] = useState<AuthState | null>(() => readLocalStorageValue<AuthState | null>(AUTH_STORAGE_KEY, null))
  const [loginIdentifier, setLoginIdentifier] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [isHomeDetailOpen, setIsHomeDetailOpen] = useState(false)
  const [account,setAccount] = useState<AccountData>({profile:null,favorites:[]})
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
  const [serverBaseUrlDraft, setServerBaseUrlDraft] = useState(() => getConfiguredApiBaseUrl())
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
    !isSearchScreenOpen && !isImportScreenOpen && !(activeTab === 'home' && isHomeDetailOpen)
  const scrollPositionsRef = useRef<Record<string, number>>({})
  const currentViewKey = isCookingFlow
    ? `flow:${app.screen}`
    : isImportScreenOpen
      ? `overlay:import:${importScreenEntryRequest.view}`
      : isSearchScreenOpen
        ? 'overlay:search'
        : activeTab === 'home'
          ? `tab:home:${homeView}`
          : `tab:${activeTab}`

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
    if(activeTab!=='profile')return
    let stopped=false
    fetchRecipes().then(data=>{if(!stopped)setCatalog(data)})
      .catch(()=>{if(!stopped)setServerConnectionStatus('菜谱同步失败，请检查网络。')})
    return ()=>{stopped=true}
  },[activeTab,revision,authState,serverBaseUrl])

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
    setActiveTab(nextTab)
    setIsHomeDetailOpen(false)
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
    if (app.screen === 'prep') {
      app.setScreen('discover')
      openHomeEntry('detail', app.selectedRecipe?.id ?? null)
      return true
    }

    if (app.screen === 'cook') {
      if (app.coachOpen) { app.closeCoach(); return true }
      if (app.menuOpen) { app.setMenuOpen(false); return true }
      app.disableVoice()
      app.setScreen('discover')
      openHomeEntry('detail', app.selectedRecipe?.id ?? null)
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

    if (activeTab === 'home' && isHomeDetailOpen) {
      if (returnToSearchAfterDetail) {
        setReturnToSearchAfterDetail(false)
        setIsSearchScreenOpen(true)
      } else {
        openHomeEntry('default')
      }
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
    setIsImportScreenOpen(false)
    setIsSearchScreenOpen(true)
    setIsHomeDetailOpen(false)
    setReturnToSearchAfterDetail(false)
  }

  const closeSearchScreen = () => {
    setIsSearchScreenOpen(false)
    setIsHomeDetailOpen(false)
    setReturnToSearchAfterDetail(false)
  }

  const openImportScreen = () => {
    setIsSearchScreenOpen(false)
    setIsImportScreenOpen(true)
    setIsHomeDetailOpen(false)
    setImportScreenEntryRequest((previous) => ({ view: 'default', token: previous.token + 1 }))
    setReturnToSearchAfterDetail(false)
  }

  const closeImportScreen = () => {
    setIsImportScreenOpen(false)
    setIsHomeDetailOpen(false)
    setReturnToSearchAfterDetail(false)
  }

  const openHomeEntry = (view: 'default' | 'history' | 'detail', recipeId?: string | null) => {
    setActiveTab('home')
    setIsSearchScreenOpen(false)
    setIsImportScreenOpen(false)
    setIsHomeDetailOpen(view === 'detail')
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
      app.setImportedDetail(recipe)
      app.setSelectedRecipeId(id)
      app.setScreen('discover')
      openHomeEntry('detail',id)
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

  const handleCreateRecipe = async (payload: Parameters<typeof createRecipeDraft>[0], file: File | null, publish:boolean) => {
    if (!isLoggedIn || isCreatingRecipe) return false
    setIsCreatingRecipe(true)
    let saved=false
    try {
      const recipe=await createRecipeDraft(payload)
      saved=true
      if(file) await requestJson('/api/community/media/'+recipe.id,{method:'POST',headers:{'Content-Type':file.type},body:file})
      if(publish) await updateRecipeVisibility(recipe.id,'public')
      app.setNotice(publish?'已发布到厨友广场。':'已保存到我的菜谱。')
      if(publish)handleTabChange('community')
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
      app.setNotice(visibility === 'public' ? '菜谱已公开，其他用户可以看到了。' : '菜谱已设为私有。')
    } catch (error) {
      app.setNotice(error instanceof Error ? error.message : '更新菜谱状态失败。')
    }
  }

  const handleSaveServerBaseUrl = () => {
    const nextUrl = serverBaseUrlDraft.trim()
    if (!isValidApiBaseUrl(nextUrl)) {
      setServerConnectionStatus('地址格式不对，请填写 http:// 或 https:// 开头的服务器地址。')
      return
    }

    const normalized = setConfiguredApiBaseUrl(nextUrl)
    if(authState && normalized!==serverBaseUrl) window.dispatchEvent(new Event('kitchen-session-expired'))
    setServerBaseUrl(normalized)
    setServerBaseUrlDraft(normalized)
    setServerConnectionStatus(normalized ? `已保存服务器地址：${normalized}` : '已恢复为打包时的默认服务器地址。')
    app.setReloadNonce((previous) => previous + 1)
  }

  const handleResetServerBaseUrl = () => {
    const normalized = resetConfiguredApiBaseUrl()
    if(authState && normalized!==serverBaseUrl) window.dispatchEvent(new Event('kitchen-session-expired'))
    setServerBaseUrl(normalized)
    setServerBaseUrlDraft(normalized)
    setServerConnectionStatus('已清除自定义服务器地址，正在使用打包时默认配置。')
    app.setReloadNonce((previous) => previous + 1)
  }

  const handleTestServerConnection = async () => {
    const targetUrl = serverBaseUrlDraft.trim()
    if (!isValidApiBaseUrl(targetUrl)) {
      setServerConnectionStatus('地址格式不对，请填写 http:// 或 https:// 开头的服务器地址。')
      return
    }

    setIsTestingServerConnection(true)
    setServerConnectionStatus('正在测试服务器连接...')

    try {
      const payload = await testApiServer(targetUrl)
      setServerConnectionStatus(payload.status === 'ok' ? '连接成功，服务器可用。' : '服务器有响应，但状态不是 ok。')
    } catch (error) {
      setServerConnectionStatus(error instanceof Error ? `连接失败：${error.message}` : '连接失败，请检查地址和穿透服务。')
    } finally {
      setIsTestingServerConnection(false)
    }
  }

  return (
    <div className={`app-shell ${isCookingFlow ? 'app-shell-cooking' : 'app-shell-mobile'}`}>
      {app.notice && (
        <div className="notice-banner">
          <span>{app.notice}</span>
          <button className="ghost-button small-button" onClick={() => app.setNotice(null)}>
            收起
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
              onBack={() => {
                app.setScreen('discover')
                openHomeEntry('detail', app.selectedRecipe?.id ?? null)
              }}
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
              onBackToDiscover={() => {
                app.setScreen('discover')
                app.disableVoice()
              }}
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
              recommendations={app.recommendations}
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
                  app.setImportedDetail(recipe)
                  app.setSelectedRecipeId(recipe.id)
                  app.setScreen('discover')
                  openHomeEntry('detail', recipe.id)
                }}
              />
            ) : isSearchScreenOpen ? (
              <SearchHubScreen
                recipesData={app.recipesData}
                searchQuery={app.searchQuery}
                onSearchQueryChange={app.setSearchQuery}
                recentSearches={recentSearches}
                onSaveRecentSearch={saveRecentSearch}
                onClearRecentSearches={clearRecentSearches}
                onOpenRecipe={(recipeId) => {
                  saveRecentSearch(app.searchQuery)
                  setReturnToSearchAfterDetail(true)
                  app.setSelectedRecipeId(recipeId)
                  app.setScreen('discover')
                  setIsSearchScreenOpen(false)
                  openHomeEntry('detail', recipeId)
                }}
              />
            ) : (
              <>
                {activeTab === 'home' && (
                  <HomeScreen
                    selectedRecipe={app.selectedRecipe}
                    recipesData={app.recipesData}
                    searchQuery={app.searchQuery}
                    difficulty={app.difficulty as any}
                    timeLimit={app.timeLimit}
                    isRecipesLoading={app.isRecipesLoading}
                    isHistoryLoading={app.isHistoryLoading}
                    recipesError={app.recipesError}
                    historyCount={app.history.length}
              history={app.history}
              currentRecipeCompletions={app.currentRecipeCompletions}
                    requestedEntry={homeEntryRequest}
                    favoriteRecipeIds={favoriteRecipeIds}
                    ongoingCookingSession={lastCookingSession}
                    onStartCooking={(recipeId) => {
                      setIsHomeDetailOpen(false)
                      setHomeView('default')
                      setReturnToSearchAfterDetail(false)
                      if (recipeId) {
                        app.openPrep(recipeId)
                        return
                      }

                      app.openPrep()
                    }}
                    onResumeCooking={(recipeId, stepIndex) => app.resumeCooking(recipeId, stepIndex)}
                    onToggleFavorite={toggleFavoriteRecipe}
                    onRetry={app.retryLoading}
                    onSelectRecipe={(recipeId) => {
                      app.setSelectedRecipeId(recipeId)
                      app.setScreen('discover')
                    }}
                    onSearchQueryChange={app.setSearchQuery}
                    onDifficultyChange={app.setDifficulty as any}
                    onTimeLimitChange={app.setTimeLimit}
                    onSearchEntryClick={openSearchScreen}
                    onImportEntryClick={openImportScreen}
                    onDetailOpenChange={setIsHomeDetailOpen}
                    onViewChange={setHomeView}
                    onDetailBackToSearch={
                      returnToSearchAfterDetail
                        ? () => {
                            setReturnToSearchAfterDetail(false)
                            setIsSearchScreenOpen(true)
                          }
                        : undefined
                    }
                  />
                )}

                {activeTab === 'community' && (
                  <ChefFeed
                    key={authState?.user.id}
                    userId={authState?.user.id}
                    initialAuthor={communityDetailRequest || ''}
                    favorites={favoriteRecipeIds}
                    onFavorite={toggleFavoriteRecipe}
                    onOpen={openRecipe}
                    onLogin={()=>handleTabChange('profile')}
                    onPublish={()=>{handleTabChange('profile');setProfileView('posts')}}
                  />
                )}
                {activeTab === 'profile' && (
                  <ProfileScreen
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
                    onCreateRecipe={handleCreateRecipe}
                    onToggleRecipeVisibility={(recipeId, visibility) => {
                      void handleToggleRecipeVisibility(recipeId, visibility)
                    }}
                    onServerBaseUrlDraftChange={setServerBaseUrlDraft}
                    onSaveServerBaseUrl={handleSaveServerBaseUrl}
                    onResetServerBaseUrl={handleResetServerBaseUrl}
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
            <nav className="bottom-tab-bar bottom-tab-bar-compact" aria-label="主导航">
              {tabItems.map((item) => (
                <button
                  key={item.id}
                  className={`bottom-tab-item ${activeTab === item.id ? 'bottom-tab-item-active' : ''}`}
                  onClick={() => handleTabChange(item.id)}
                >
                  <span className="bottom-tab-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          ) : isSearchScreenOpen || isImportScreenOpen ? (
            <div className="bottom-tab-bar bottom-tab-bar-search-return">
              <button
                className="bottom-tab-item bottom-tab-item-active"
                onClick={isImportScreenOpen ? closeImportScreen : closeSearchScreen}
              >
                <span className="bottom-tab-icon" aria-hidden="true">
                  ←
                </span>
                <span>返回首页</span>
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

export default App
