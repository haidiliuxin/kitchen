import { useState } from 'react'
import type { Chef } from '../../types.js'
import { requestJson } from '../../lib/api.js'

type Props = {
  profile: Chef | null
  onChanged: () => void
  onAuthor: (id: string) => void
  onPublish: () => void
  onLogout: () => void
  account: string
}

export function AccountPanel({ profile, onChanged, onAuthor, onPublish, onLogout, account }: Props) {
  const [view, setView] = useState('')
  const [people, setPeople] = useState<Chef[]>([])
  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '请求失败。')
    } finally {
      setBusy(false)
    }
  }
  function list(type: string) {
    void run(async () => {
      setPeople(await requestJson<Chef[]>('/api/community/people?list=' + type))
      setView(type)
    })
  }
  return (
    <section className="chef-person">
      {profile && (
        <>
          <h2>
            {profile.avatar} {profile.name}
          </h2>
          <small>账号 · {account}</small>
          <p>{profile.bio}</p>
          <nav>
            <button onClick={() => onAuthor(profile.id)}>{profile.works} 作品</button>
            <button disabled={busy} onClick={() => list('following')}>
              {profile.followingCount} 关注
            </button>
            <button disabled={busy} onClick={() => list('fans')}>
              {profile.fans} 粉丝
            </button>
          </nav>
          <nav>
            <button className="chef-primary" onClick={onPublish}>
              ＋ 发菜谱
            </button>
            <button
              onClick={() => {
                setName(profile.name)
                setBio(profile.bio)
                setAvatar(profile.avatar)
                setView('edit')
                setMessage('')
              }}
            >
              编辑资料
            </button>
            <button
              onClick={() => {
                setView('password')
                setMessage('')
              }}
            >
              修改密码
            </button>
          </nav>
          {view === 'edit' && (
            <>
              <input
                value={name}
                placeholder="昵称"
                maxLength={24}
                onChange={(e) => setName(e.target.value)}
              />
              <textarea
                value={bio}
                placeholder="个人简介"
                maxLength={140}
                onChange={(e) => setBio(e.target.value)}
              />
              <nav>
                {['🍳', '🍓', '🍣', '🥑', '🍜', '🥐'].map((item) => (
                  <button key={item} aria-pressed={avatar === item} onClick={() => setAvatar(item)}>
                    {item}
                  </button>
                ))}
              </nav>
              <button
                disabled={busy || !name.trim()}
                onClick={() =>
                  void run(async () => {
                    await requestJson('/api/community/profile', {
                      method: 'POST',
                      body: JSON.stringify({ name, bio, avatar }),
                    })
                    onChanged()
                    setView('')
                    setMessage('资料已更新')
                  })
                }
              >
                保存资料
              </button>
            </>
          )}
          {view === 'password' && (
            <>
              <input
                type="password"
                placeholder="原密码"
                autoComplete="current-password"
                value={old}
                onChange={(e) => setOld(e.target.value)}
              />
              <input
                type="password"
                placeholder="新密码，至少 8 位"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
              <button
                disabled={busy || !old || next.trim().length < 8}
                onClick={() =>
                  void run(async () => {
                    await requestJson('/api/community/password', {
                      method: 'POST',
                      body: JSON.stringify({ old, next }),
                    })
                    onLogout()
                  })
                }
              >
                保存密码并退出所有设备
              </button>
            </>
          )}
          {['fans', 'following'].includes(view) && (
            <>
              <h3>{view === 'fans' ? '我的粉丝' : '我的关注'}</h3>
              {!people.length && <p>还没有厨友</p>}
              {people.map((p) => (
                <button key={p.id} onClick={() => onAuthor(p.id)}>
                  {p.avatar} {p.name} ›
                </button>
              ))}
            </>
          )}
          {view && (
            <button
              disabled={busy}
              onClick={() => {
                setView('')
                setNext('')
                setOld('')
              }}
            >
              收起
            </button>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      <button disabled={busy} onClick={onLogout}>
        退出登录
      </button>
    </section>
  )
}
