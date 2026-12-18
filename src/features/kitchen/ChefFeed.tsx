import { useEffect, useRef, useState } from 'react'
import { getConfiguredApiBaseUrl, requestJson } from '../../lib/api.js'
import type { Chef } from '../../types.js'
import './social.css'

type Post = {
  id: string
  title: string
  content: string
  recipeId: string | null
  authorId: string
  author: string
  avatar: string
  mime: string | null
  likes: number
  replies: number
  liked: number
  following: number
  duration: number
  servings: number
}
type Reply = Pick<Post, 'id' | 'authorId' | 'author' | 'content'>
type Feed = { items: Post[]; more: boolean; profile: Chef | null }
type Props = {
  userId?: string
  favorites: string[]
  onFavorite: (id: string) => void
  onOpen: (id: string) => void
  onLogin: () => void
  onPublish: () => void
  initialFollowing: boolean
  initialAuthor: string
}

const filters = [
  ['all', '最新'],
  ['following', '关注'],
  ['recipes', '菜谱'],
  ['talk', '交流'],
  ['liked', '喜欢'],
]
const write = <T,>(route: string, data: unknown) =>
  requestJson<T>('/api/community/' + route, { method: 'POST', body: JSON.stringify(data) })

function Clip({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current!
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio >= 0.65 && !document.hidden) void video.play().catch(() => undefined)
        else video.pause()
      },
      { threshold: 0.65 },
    )
    observer.observe(video)
    const pause = () => {
      if (document.hidden) video.pause()
    }
    document.addEventListener('visibilitychange', pause)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', pause)
      video.pause()
    }
  }, [src])
  return <video ref={ref} src={src} loop muted playsInline controls preload="metadata" />
}

export function ChefFeed({
  userId,
  favorites,
  onFavorite,
  onOpen,
  onLogin,
  onPublish,
  initialFollowing, initialAuthor,
}: Props) {
  const [author, setAuthor] = useState(initialAuthor)
  const [filter, setFilter] = useState(initialFollowing ? 'following' : 'all')
  const [items, setItems] = useState<Post[]>([])
  const [profile, setProfile] = useState<Chef | null>(null)
  const [more, setMore] = useState(false)
  const [offset, setOffset] = useState(0)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState('')
  const [comments, setComments] = useState<Reply[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [reply, setReply] = useState('')
  const modal = useRef<HTMLDialogElement>(null)

  function visit(who = '', tab = 'all') {
    setOffset(0)
    setItems([])
    setProfile(null)
    setAuthor(who)
    setFilter(tab)
    setReload((n) => n + 1)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const query = new URLSearchParams({ author, filter, offset: String(offset) })
    requestJson<Feed>('/api/community/feed?' + query, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setItems((old) =>
          offset ? [...old, ...data.items.filter((x) => !old.some((y) => x.id === y.id))] : data.items,
        )
        setMore(data.more)
        setProfile(data.profile)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [author, filter, offset, reload])
  useEffect(() => {
    if (dialog) modal.current?.showModal()
    else modal.current?.close()
  }, [dialog])
  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : '请稍后重试。')
    } finally {
      setBusy(false)
    }
  }
  function action(kind: string, id: string, enabled = true) {
    if (!userId) return onLogin()
    void run(async () => {
      await write('action', { kind, id, enabled })
      if (kind === 'removeComment') {
        setComments((list) => list.filter((x) => x.id !== id))
        setItems((list) => list.map((p) => (p.id === dialog ? { ...p, replies: p.replies - 1 } : p)))
      } else if (kind === 'removePost') setItems((list) => list.filter((x) => x.id !== id))
      else if (kind === 'like')
        setItems((list) =>
          list
            .map((p) => (p.id === id ? { ...p, liked: +enabled, likes: p.likes + (enabled ? 1 : -1) } : p))
            .filter((p) => filter !== 'liked' || p.liked),
        )
      else {
        setItems((list) =>
          list
            .map((p) => (p.authorId === id ? { ...p, following: +enabled } : p))
            .filter((p) => filter !== 'following' || p.following),
        )
        setProfile((p) =>
          p && p.id === id ? { ...p, following: +enabled, fans: p.fans + (enabled ? 1 : -1) } : p,
        )
      }
    })
  }
  const follow = (id: string, active: number) =>
    id !== userId && (
      <button disabled={busy} aria-pressed={!!active} onClick={() => action('follow', id, !active)}>
        {active ? '已关注' : '+ 关注'}
      </button>
    )
  return (
    <main className="chef-feed">
      <header>
        <strong>厨友广场</strong>
        <button onClick={() => visit(author, filter)}>刷新</button>
        <button onClick={() => (userId ? setDialog('compose') : onLogin())}>写心得</button>
        <button className="chef-primary" onClick={userId ? onPublish : onLogin}>
          ＋ 发菜谱
        </button>
      </header>
      {author ? (
        <section className="chef-person">
          <button onClick={() => visit()}>‹ 返回广场</button>
          {profile && (
            <>
              <h2>
                {profile.avatar} {profile.name}
              </h2>
              <p>{profile.bio}</p>
              <span>
                {profile.works} 作品 · {profile.fans} 粉丝 · {profile.followingCount} 关注
              </span>{' '}
              {follow(profile.id, profile.following)}
            </>
          )}
        </section>
      ) : (
        <nav>
          {filters.map(([key, label]) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => (!userId && ['following', 'liked'].includes(key) ? onLogin() : visit('', key))}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {error && !dialog && <p role="alert">{error}</p>}
      {items.map((post) => {
        const url = getConfiguredApiBaseUrl() + '/api/community/media/' + encodeURIComponent(post.id)
        return (
          <article className="chef-post" key={post.id}>
            <header>
              <button className="chef-name" onClick={() => visit(post.authorId)}>
                {post.avatar} {post.author}
              </button>
              {follow(post.authorId, post.following)}
              {userId === post.authorId && !post.recipeId && (
                <button
                  onClick={() => window.confirm('删除这条心得和评论？') && action('removePost', post.id)}
                >
                  删除
                </button>
              )}
            </header>
            {post.mime &&
              (post.mime.startsWith('video/') ? (
                <Clip src={url} />
              ) : (
                <img src={url} alt={post.title} loading="lazy" />
              ))}
            <section>
              <h2>{post.title}</h2>
              <p>{post.content}</p>
              {post.recipeId && (
                <div className="chef-cook">
                  <span>
                    {post.duration} 分钟 · {post.servings} 人份
                  </span>
                  <button className="chef-primary" onClick={() => onOpen(post.recipeId!)}>
                    我也要做
                  </button>
                </div>
              )}
            </section>
            <footer>
              <button
                disabled={busy}
                aria-pressed={!!post.liked}
                onClick={() => action('like', post.id, !post.liked)}
              >
                {post.liked ? '已赞' : '点赞'} {post.likes}
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    setComments(await requestJson<Reply[]>('/api/community/comments/' + post.id))
                    setReply('')
                    setDialog(post.id)
                  })
                }
              >
                评论 {post.replies}
              </button>
              {post.recipeId && (
                <button
                  aria-pressed={favorites.includes(post.recipeId)}
                  onClick={() => (userId ? onFavorite(post.recipeId!) : onLogin())}
                >
                  {favorites.includes(post.recipeId) ? '已收藏' : '收藏'}
                </button>
              )}
            </footer>
          </article>
        )
      })}
      {loading ? (
        <p>正在加载…</p>
      ) : more ? (
        <button onClick={() => setOffset(offset + 12)}>加载更多</button>
      ) : (
        !items.length &&
        !error && (
          <div className="chef-person quiet-card">
            <h2>
              {filter === 'following'
                ? '还没有关注的动态'
                : filter === 'liked'
                  ? '还没有点赞的作品'
                  : '这里还没有作品'}
            </h2>
            {filter === 'all' && !author && <p>分享一道拿手菜，和厨友一起交流做法。</p>}
            <button onClick={filter === 'all' && !author ? (userId ? onPublish : onLogin) : () => visit()}>
              {filter === 'all' && !author ? '发布第一道菜' : '去广场看看'}
            </button>
          </div>
        )
      )}
      <dialog
        ref={modal}
        className="chef-modal"
        onCancel={(e) => {
          e.preventDefault()
          if (!busy) setDialog('')
        }}
      >
        <header>
          <strong>{dialog === 'compose' ? '分享下厨心得' : '评论'}</strong>
          <button disabled={busy} onClick={() => setDialog('')}>
            关闭
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        {dialog === 'compose' ? (
          <>
            <input
              placeholder="心得标题"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
            <textarea
              rows={6}
              value={body}
              placeholder="分享做法或提问"
              maxLength={2000}
              onChange={(e) => setBody(e.target.value)}
            />
            <button
              className="chef-primary"
              disabled={busy || !title.trim() || !body.trim()}
              onClick={() =>
                void run(async () => {
                  await write('posts', { title, content: body })
                  setDialog('')
                  setTitle('')
                  setBody('')
                  visit()
                })
              }
            >
              发布心得
            </button>
          </>
        ) : (
          <>
            {userId ? (
              <>
                <textarea
                  value={reply}
                  placeholder="写评论"
                  maxLength={500}
                  onChange={(e) => setReply(e.target.value)}
                />
                <button
                  className="chef-primary"
                  disabled={busy || !reply.trim()}
                  onClick={() =>
                    void run(async () => {
                      setComments(await write<Reply[]>('comments/' + dialog, { content: reply }))
                      setReply('')
                      setItems((old) =>
                        old.map((p) => (p.id === dialog ? { ...p, replies: p.replies + 1 } : p)),
                      )
                    })
                  }
                >
                  发送评论
                </button>
              </>
            ) : (
              <button onClick={onLogin}>登录后评论</button>
            )}
            {!comments.length && <p>还没有评论</p>}
            {comments.map((c) => (
              <p key={c.id}>
                <b>{c.author}</b> {c.content}{' '}
                {c.authorId === userId && (
                  <button disabled={busy} onClick={() => action('removeComment', c.id)}>
                    删除
                  </button>
                )}
              </p>
            ))}
          </>
        )}
      </dialog>
    </main>
  )
}
