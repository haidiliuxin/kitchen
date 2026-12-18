import { useEffect, useRef, useState } from 'react'
import { fetchRecipe, importStorageKey } from '../../lib/api.js'
import { useImportTask } from './useImportTask.js'
import type { ImportedRecipeSummary, ImportSourceType, Recipe } from '../../types.js'

type ImportScreenProps = {
  onBack: () => void
  requestedEntry: { view: 'default' | 'history'; token: number }
  onOpenGeneratedRecipe: (recipe: Recipe) => void
  onImportCompleted: () => void
}

type ImportHistoryItem = {
  id: string
  title: string
  source: string
  time: string
  recipeId?: string
}

const historyKey = () => importStorageKey().replace('pending-import:', 'import-history:')

function readImportHistory(): ImportHistoryItem[] {
  if (typeof window === 'undefined') {
    return []
  }

  try {
    const raw = window.localStorage.getItem(historyKey())
    if (!raw) {
      return []
    }

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter(
      (item): item is ImportHistoryItem =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.source === 'string' &&
        typeof item.time === 'string',
    )
  } catch {
    return []
  }
}

export function ImportScreen({
  onBack,
  requestedEntry,
  onOpenGeneratedRecipe,
  onImportCompleted,
}: ImportScreenProps) {
  const [importType, setImportType] = useState<ImportSourceType>('video')
  const [linkValue, setLinkValue] = useState('')
  const [generatedRecipes, setGeneratedRecipes] = useState<ImportedRecipeSummary[]>([])
  const [validationMessage, setValidationMessage] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [failureDialog, setFailureDialog] = useState<{ title: string; message: string } | null>(null)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [selectedPreview, setSelectedPreview] = useState<ImportedRecipeSummary | null>(null)
  const [importHistory, setImportHistory] = useState<ImportHistoryItem[]>(() => readImportHistory())

  const sourceLabel = importType === 'video' ? '视频链接' : '文档链接'
  const placeholder =
    importType === 'video'
      ? '粘贴视频链接，例如教程视频、短视频或课程地址'
      : '粘贴文档链接，例如图文菜谱、云文档或网页文章地址'

  useEffect(() => {
    if (!requestedEntry.token) {
      return
    }

    setIsHistoryOpen(requestedEntry.view === 'history')
    setSelectedPreview(null)
  }, [requestedEntry])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    try {
      window.localStorage.setItem(historyKey(), JSON.stringify(importHistory))
    } catch {
      // Ignore storage write failures.
    }
  }, [importHistory])

  const detailRequest = useRef<AbortController | null>(null)
  const [detailStatus, setDetailStatus] = useState('')
  useEffect(() => () => detailRequest.current?.abort(), [])

  const openDetail = async (recipeId: string) => {
    detailRequest.current?.abort()
    const controller = new AbortController()
    detailRequest.current = controller
    setDetailStatus('正在打开菜谱…')
    const timeout = window.setTimeout(() => controller.abort(), 10000)
    try {
      const recipe = await fetchRecipe(recipeId, controller.signal)
      if (!controller.signal.aborted) onOpenGeneratedRecipe(recipe)
    } catch (error) {
      if (detailRequest.current !== controller) return
      setDetailStatus(
        error instanceof TypeError || controller.signal.aborted
          ? '暂时连不上后台，请检查网络后再打开详情。'
          : error instanceof Error
            ? error.message
            : '无法打开菜谱，请稍后重试。',
      )
    } finally {
      window.clearTimeout(timeout)
    }
  }

  const { task, message, seconds, start } = useImportTask(
    (result) => {
      setGeneratedRecipes(result.importedRecipes)
      setStatusMessage(result.message)
      onImportCompleted()
      setImportHistory((previous) =>
        [
          ...result.importedRecipes.map((item, index) => ({
            id: `import-${item.id}-${Date.now()}-${index}`,
            title: item.title,
            source: item.sourceLabel,
            time: new Date().toLocaleString('zh-CN', {
              month: 'numeric',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
            recipeId: item.recipeId ?? undefined,
          })),
          ...previous.filter(
            (entry) =>
              !result.importedRecipes.some((item) => item.recipeId && item.recipeId === entry.recipeId),
          ),
        ].slice(0, 20),
      )
    },
    (reason) => {
      if (task) {
        setLinkValue(task.url)
        setImportType(task.sourceType)
      }
      setFailureDialog({ title: '导入识别失败', message: reason })
    },
  )
  const isAnalyzing = Boolean(task)
  // Only advance on stages reported by the import service.
  const stages =
    task?.sourceType === 'video' ? ['读取链接', '解析视频', '整理步骤'] : ['读取图文', '整理步骤']
  const stage = /整理|时间轴|保存菜谱/.test(message)
    ? stages.length - 1
    : stages.length === 3 && /字幕|转写|音轨|音频/.test(message)
      ? 1
      : 0

  const handleStartAnalyze = () => {
    if (!linkValue.trim()) {
      setValidationMessage('请先粘贴一个视频或文档链接。')
      return
    }
    setFailureDialog(null)
    setValidationMessage('')
    setStatusMessage('')
    setGeneratedRecipes([])
    setSelectedPreview(null)
    setDetailStatus('')
    start(importType, linkValue.trim())
  }

  const handleReset = () => {
    setLinkValue('')
    setValidationMessage('')
    setStatusMessage('')
    setGeneratedRecipes([])
    setSelectedPreview(null)
    setFailureDialog(null)
  }

  const renderPreviewOverlay = () => {
    if (!selectedPreview) {
      return null
    }

    return (
      <div className="studio">
        <main className="studio-body">
          <header className="studio-heading">
            <button aria-label="返回导入结果" onClick={() => setSelectedPreview(null)}>
              ‹
            </button>
            <h1>菜谱预览</h1>
          </header>
          <section className="panel mobile-page-section import-result-card ds-card-section">
            <div className="import-preview-stack">
              <article className="import-result-item ds-card ds-card-import">
                <span>{selectedPreview.sourceLabel}</span>
                <strong>{selectedPreview.title}</strong>
                <p>{selectedPreview.summary}</p>
                <div className="import-result-tags">
                  {selectedPreview.tags.map((tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  ))}
                </div>
              </article>

              <article className="status-card ds-card ds-card-state">
                <h3>{selectedPreview.recipeId ? '菜谱已保存' : '仅供预览'}</h3>
                <p>
                  {selectedPreview.recipeId
                    ? '可以进入详情查看步骤，跟做前请核对原视频和用量。'
                    : '暂时没有可打开的菜谱详情。'}
                </p>
              </article>

              {detailStatus && <p role="status">{detailStatus}</p>}
              <div className="finish-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    if (selectedPreview.recipeId) {
                      void openDetail(selectedPreview.recipeId)
                    }
                  }}
                  disabled={!selectedPreview.recipeId}
                >
                  进入菜谱详情
                </button>
                <button
                  type="button"
                  className="ghost-button secondary-action-button"
                  onClick={() => setSelectedPreview(null)}
                >
                  返回结果列表
                </button>
              </div>
            </div>
          </section>
        </main>
      </div>
    )
  }

  const renderHistoryOverlay = () => {
    if (!isHistoryOpen) {
      return null
    }

    return (
      <div className="studio">
        <main className="studio-body">
          <header className="studio-heading">
            <button aria-label="返回导入页" onClick={() => setIsHistoryOpen(false)}>
              ‹
            </button>
            <h1>导入历史</h1>
          </header>
          <section>
            {!importHistory.length && (
              <div className="quiet-card">
                <h2>还没有导入记录</h2>
                <p>成功识别的菜谱会保存在这里。</p>
                <button onClick={() => setIsHistoryOpen(false)}>去导入</button>
              </div>
            )}
            <div className="import-history-list">
              {detailStatus && <p role="status">{detailStatus}</p>}
              {importHistory.map((item) => (
                <article key={item.id} className="import-history-item ds-card ds-card-asset">
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.source}</p>
                    <span>{item.time === '刚刚' ? '' : item.time}</span>
                  </div>
                  {item.recipeId ? (
                    <button
                      className="ghost-button small-button"
                      type="button"
                      onClick={() => void openDetail(item.recipeId!)}
                    >
                      查看结果
                    </button>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        </main>
      </div>
    )
  }

  if (selectedPreview) return renderPreviewOverlay()
  if (isHistoryOpen && !isAnalyzing && !failureDialog) return renderHistoryOverlay()
  return (
    <>
      <main className="studio import-studio">
        <header className="studio-heading">
          <button aria-label="返回" onClick={onBack}>
            ‹
          </button>
          <h1>导入菜谱</h1>
          <button className="history-link" onClick={() => setIsHistoryOpen(true)}>
            导入历史
          </button>
        </header>
        <section className="link-intro">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2" />
          </svg>
          <h2>把收藏的链接变成菜谱</h2>
          <p>小白会整理食材、用量和做法，带你一步步跟着做。</p>
        </section>
        <section className="link-editor">
          <div className="import-type-row">
            <button
              type="button"
              aria-pressed={importType === 'video'}
              className={`toggle-button ${importType === 'video' ? 'toggle-active' : ''}`}
              onClick={() => setImportType('video')}
            >
              视频链接
            </button>
            <button
              type="button"
              aria-pressed={importType === 'document'}
              className={`toggle-button ${importType === 'document' ? 'toggle-active' : ''}`}
              onClick={() => setImportType('document')}
            >
              文档链接
            </button>
          </div>

          <label className="link-field">
            <span>粘贴{sourceLabel}</span>
            <textarea
              rows={4}
              value={linkValue}
              onChange={(event) => {
                setLinkValue(event.target.value)
                setValidationMessage('')
              }}
              placeholder={placeholder}
            />
          </label>

          <div className="import-actions">
            <button
              className="primary-button"
              onClick={() => void handleStartAnalyze()}
              disabled={isAnalyzing}
            >
              {isAnalyzing ? '识别中...' : '开始识别'}
            </button>
            <button className="ghost-button secondary-action-button" onClick={handleReset}>
              清空
            </button>
          </div>
          {(validationMessage || statusMessage) && <p role="status">{validationMessage || statusMessage}</p>}
        </section>

        {generatedRecipes.length > 0 && (
          <section className="import-result-card">
            <h2>识别结果</h2>
            <div className="import-result-list">
              {detailStatus && <p role="status">{detailStatus}</p>}
              {generatedRecipes.map((item) => (
                <article key={item.id} className="import-result-item ds-card ds-card-import">
                  <span>{item.sourceLabel}</span>
                  <strong>{item.title}</strong>
                  <p>{item.summary}</p>
                  <div className="import-result-tags">
                    {item.tags.map((tag) => (
                      <span key={tag} className="tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                  <div className="import-result-actions">
                    <button
                      className="primary-button small-button"
                      type="button"
                      onClick={() => setSelectedPreview(item)}
                    >
                      查看预览
                    </button>
                    <button
                      className="ghost-button small-button"
                      type="button"
                      onClick={() => {
                        if (item.recipeId) {
                          void openDetail(item.recipeId)
                        }
                      }}
                      disabled={!item.recipeId}
                    >
                      进入详情
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        <details className="link-guide">
          <summary>哪些链接可以导入？</summary>
          <p>视频需要可读取的字幕或音频。图文菜谱需要公开可访问的正文。仅登录后可见的内容可能无法识别。</p>
        </details>
        {isAnalyzing ? (
          <div className="import-progress-overlay" role="status" aria-live="polite" aria-label="识别状态">
            <div className="import-progress-dialog">
              <h3>小白正在整理菜谱</h3>
              {!/中断|重连/.test(message) && (
                <ol className="import-stages">
                  {stages.map((name, index) => (
                    <li
                      key={name}
                      aria-current={stage === index ? 'step' : undefined}
                      className={index < stage ? 'complete' : ''}
                    >
                      {name}
                    </li>
                  ))}
                </ol>
              )}
              <strong className="import-progress-number" aria-live="off">
                已等待 {seconds} 秒
              </strong>
              <p className="import-progress-copy">{message}</p>
              <button className="ghost-button" type="button" onClick={onBack}>
                稍后再看
              </button>
              <p className="import-progress-copy">再次打开导入页可查看进度和结果。</p>
            </div>
          </div>
        ) : null}

        {failureDialog ? (
          <div className="import-progress-overlay" role="alertdialog" aria-modal="true" aria-label="导入失败">
            <div className="import-progress-dialog import-failure-dialog">
              <h3>{failureDialog.title}</h3>
              <p className="import-progress-copy">{failureDialog.message}</p>
              <div className="import-failure-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    setFailureDialog(null)
                    void handleStartAnalyze()
                  }}
                >
                  重新识别
                </button>
                <button
                  type="button"
                  className="ghost-button secondary-action-button"
                  onClick={() => setFailureDialog(null)}
                >
                  先返回修改
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </>
  )
}
