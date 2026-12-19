import { randomUUID } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { changePassword, type AuthUser } from './auth.js'

export function isReviewer(uid:string){
  return !!uid && (process.env.KITCHEN_ADMIN_IDS??'').split(',').map(id=>id.trim()).includes(uid)
}
const uploads = path.resolve('data/uploads')
const mediaTypes = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

function validFile(data: Buffer, type: string) {
  if (!Buffer.isBuffer(data) || data.length < 12) return false
  switch (type) {
    case 'image/jpeg':
      return data.readUIntBE(0, 3) === 0xffd8ff
    case 'image/png':
      return data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    case 'image/webp':
      return data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
    case 'video/mp4':
      return data.toString('ascii', 4, 8) === 'ftyp'
    case 'video/webm':
      return data.readUInt32BE() === 0x1a45dfa3
    default:
      return false
  }
}

export function installCommunity(
  app: express.Express,
  db: DatabaseSync,
  identify: (req: express.Request) => AuthUser | null,
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, bio TEXT NOT NULL, avatar TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS follows (
      fan TEXT REFERENCES users(id) ON DELETE CASCADE, author TEXT REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY(fan, author), CHECK(fan <> author)
    );
    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE, recipe_id TEXT REFERENCES recipes(id) ON DELETE CASCADE,
      PRIMARY KEY(user_id, recipe_id)
    );
    CREATE TABLE IF NOT EXISTS recipe_media (
      recipe_id TEXT PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE, filename TEXT NOT NULL, mime TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, author TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id TEXT UNIQUE REFERENCES recipes(id) ON DELETE CASCADE, title TEXT, body TEXT,
      published INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS post_likes (
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE, post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
      PRIMARY KEY(user_id, post_id)
    );
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY, post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
      author TEXT REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id);
    CREATE INDEX IF NOT EXISTS likes_post ON post_likes(post_id);
    CREATE INDEX IF NOT EXISTS posts_date ON posts(published DESC);
    CREATE INDEX IF NOT EXISTS follows_author ON follows(author);
    INSERT OR IGNORE INTO posts (id,author,recipe_id,published)
      SELECT r.id, u.id, r.id, 0 FROM recipes r JOIN users u ON u.id=r.owner_user_id WHERE visibility='public';
    CREATE TRIGGER IF NOT EXISTS publish_recipe AFTER UPDATE OF visibility ON recipes
    WHEN NEW.visibility='public' AND OLD.visibility<>'public'
    BEGIN
      INSERT INTO posts(id,author,recipe_id,published) VALUES(NEW.id,NEW.owner_user_id,NEW.id,unixepoch('subsec')*1000)
      ON CONFLICT(recipe_id) DO UPDATE SET published=excluded.published;
    END;
    CREATE VIEW IF NOT EXISTS visible_posts AS
      SELECT p.*,coalesce(r.title,p.title) AS headline,coalesce(r.description,p.body) AS description,
        r.servings,r.duration FROM posts p LEFT JOIN recipes r ON p.recipe_id=r.id
      WHERE p.recipe_id IS NULL OR (r.visibility='public' AND r.owner_user_id=p.author);
  `)

  app.use('/api/community', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    const user = identify(req)
    if (req.method === 'POST' && !user) return res.status(401).json({ message: '请先登录。' })
    res.locals.uid = user?.id ?? null
    next()
  })

  const people = `SELECT u.id,u.display_name AS name,coalesce(b.avatar,'🍳') AS avatar,coalesce(b.bio,'') AS bio,
    (SELECT count(*) FROM follows WHERE author=u.id) AS fans,
    (SELECT count(*) FROM follows WHERE fan=u.id) AS followingCount,
    (SELECT count(*) FROM visible_posts WHERE author=u.id) AS works,
    EXISTS(SELECT 1 FROM follows WHERE author=u.id AND fan=?) AS following
    FROM users u LEFT JOIN profiles b ON b.user_id=u.id`

  app.get('/api/community/me', (_req, res) => {
    const id = res.locals.uid
    const profile = db.prepare(people + ' WHERE u.id=?').get(id, id)
    const favorites = db
      .prepare(
        `SELECT r.id FROM favorites f JOIN recipes r ON f.recipe_id=r.id
      WHERE f.user_id=? AND (r.owner_user_id=? OR r.visibility IN ('official','public')) ORDER BY f.rowid DESC`,
      )
      .all(id, id)
      .map((row) => row.id)
    res.json({ profile: profile ?? null, favorites })
  })

  app.post('/api/community/profile', (req, res) => {
    const name = clean(req.body?.name),
      bio = clean(req.body?.bio),
      avatar = clean(req.body?.avatar)
    if (!name || name.length > 24 || bio.length > 140 || avatar.length > 8)
      return res.status(400).json({ message: '昵称限 1–24 字，简介限 140 字。' })
    const id = res.locals.uid
    db.exec('BEGIN')
    try {
      db.prepare('UPDATE users SET display_name=? WHERE id=?').run(name, id)
      db.prepare('INSERT OR REPLACE INTO profiles VALUES(?,?,?)').run(id, bio, avatar || '🍳')
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    res.json({ ok: true })
  })

  app.post('/api/community/password', async (req, res) => {
    const next = req.body?.next
    if (typeof next !== 'string' || next.trim().length < 8 || next.length > 256 || !next.trim())
      return res.status(400).json({ message: '新密码需 8–256 位。' })
    if (!(await changePassword(db, res.locals.uid, clean(req.body?.old), next.trim())))
      return res.status(400).json({ message: '原密码不正确。' })
    res.json({ ok: true })
  })

  app.get('/api/community/feed', (req, res) => {
    const uid = res.locals.uid
    const author = clean(req.query.author)
    const cursor = Math.max(0, Number(req.query.offset) || 0)
    const filter = req.query.filter
    const clauses = ['1=1']
    if (filter === 'following')
      clauses.push('EXISTS(SELECT 1 FROM follows WHERE fan=$uid AND author=p.author)')
    if (filter === 'recipes') clauses.push('p.recipe_id IS NOT NULL')
    if (filter === 'talk') clauses.push('p.recipe_id IS NULL')
    if (filter === 'liked')
      clauses.push('EXISTS(SELECT 1 FROM post_likes WHERE user_id=$uid AND post_id=p.id)')
    const profile = author ? db.prepare(people + ' WHERE u.id=?').get(uid, author) : null
    const rows = db
      .prepare(
        `SELECT p.id, p.recipe_id AS recipeId,p.headline AS title,p.description AS content,
      p.author AS authorId, u.display_name AS author,coalesce(b.avatar,'🍳') AS avatar,p.duration,p.servings,
      m.mime, (SELECT count(*) FROM post_likes WHERE post_id=p.id) AS likes,
      (SELECT count(*) FROM comments WHERE post_id=p.id) AS replies,
      EXISTS(SELECT 1 FROM post_likes WHERE post_id=p.id AND user_id=$uid) AS liked,
      EXISTS(SELECT 1 FROM follows WHERE author=p.author AND fan=$uid) AS following
      FROM visible_posts p JOIN users u ON u.id=p.author LEFT JOIN profiles b ON b.user_id=u.id
      LEFT JOIN recipe_media m ON m.recipe_id=p.recipe_id
      WHERE ($author='' OR p.author=$author) AND ${clauses.join(' AND ')}
      ORDER BY p.published DESC,p.id DESC LIMIT 13 OFFSET $offset`,
      )
      .all({ $uid: uid, $author: author, $offset: Math.trunc(cursor) })
    res.json({ items: rows.slice(0, 12), more: rows.length > 12, profile })
  })

  app.get('/api/community/people', (req, res) => {
    const id = res.locals.uid
    const fans = req.query.list === 'fans'
    res.json(
      db
        .prepare(
          people +
            (fans
              ? ' JOIN follows f ON f.fan=u.id WHERE f.author=?'
              : ' JOIN follows f ON f.author=u.id WHERE f.fan=?') +
            ' ORDER BY f.rowid DESC',
        )
        .all(id, id),
    )
  })

  app.post('/api/community/action', (req, res) => {
    const uid = res.locals.uid
    const id = clean(req.body?.id)
    const enabled = req.body?.enabled === true
    const missing = () => res.status(404).json({ message: '内容已删除或设为私有。' })
    switch (req.body?.kind) {
      case 'follow':
        if (id === uid || !db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) return missing()
        db.prepare(
          enabled
            ? 'INSERT OR IGNORE INTO follows VALUES(?,?)'
            : 'DELETE FROM follows WHERE fan=? AND author=?',
        ).run(uid, id)
        break
      case 'favorite':
        if (
          !db
            .prepare(
              "SELECT 1 FROM recipes WHERE id=? AND (owner_user_id=? OR visibility IN ('official','public'))",
            )
            .get(id, uid)
        )
          return missing()
        db.prepare(
          enabled
            ? 'INSERT OR IGNORE INTO favorites VALUES(?,?)'
            : 'DELETE FROM favorites WHERE user_id=? AND recipe_id=?',
        ).run(uid, id)
        break
      case 'like':
        if (!db.prepare('SELECT 1 FROM visible_posts WHERE id=?').get(id)) return missing()
        db.prepare(
          enabled
            ? 'INSERT OR IGNORE INTO post_likes VALUES(?,?)'
            : 'DELETE FROM post_likes WHERE user_id=? AND post_id=?',
        ).run(uid, id)
        break
      case 'removeComment':
        if (!db.prepare('DELETE FROM comments WHERE id=? AND author=?').run(id, uid).changes) return missing()
        break
      case 'removePost':
        if (
          !db.prepare('DELETE FROM posts WHERE id=? AND author=? AND recipe_id IS NULL').run(id, uid).changes
        )
          return missing()
        break
      default:
        return res.status(400).json({ message: '操作无效。' })
    }
    res.json({ ok: true })
  })

  app.post('/api/community/posts', (req, res) => {
    const title = clean(req.body?.title),
      body = clean(req.body?.content)
    if (!title || title.length > 80 || !body || body.length > 2000)
      return res.status(400).json({ message: '请填写标题和正文。' })
    const id = randomUUID()
    db.prepare('INSERT INTO posts(id,author,title,body,published) VALUES(?,?,?,?,?)').run(
      id,
      res.locals.uid,
      title,
      body,
      Date.now(),
    )
    res.json({ id })
  })

  app.all('/api/community/comments/:id', (req, res) => {
    const id = req.params.id
    if (!db.prepare('SELECT 1 FROM visible_posts WHERE id=?').get(id))
      return res.status(404).json({ message: '作品已下架。' })
    if (req.method === 'POST') {
      const body = clean(req.body?.content)
      if (!body || body.length > 500) return res.status(400).json({ message: '评论限 1–500 字。' })
      db.prepare('INSERT INTO comments VALUES(?,?,?,?)').run(randomUUID(), id, res.locals.uid, body)
    }
    res.json(
      db
        .prepare(
          `SELECT c.id,c.author AS authorId,u.display_name AS author,c.body AS content
      FROM comments c JOIN users u ON u.id=c.author WHERE post_id=? ORDER BY c.rowid DESC LIMIT 100`,
        )
        .all(id),
    )
  })

  app.post('/api/community/media/:id', express.raw({ type: mediaTypes, limit: '80mb' }), async (req, res) => {
    const id = req.params.id
    const type = req.get('Content-Type')?.split(';')[0] ?? ''
    if (!validFile(req.body, type))
      return res.status(400).json({ message: '请上传 JPG、PNG、WebP、MP4 或 WebM。' })
    const owns = db.prepare('SELECT 1 FROM recipes WHERE id=? AND owner_user_id=? AND visibility=\'private\' AND NOT EXISTS(SELECT 1 FROM recipe_reviews WHERE recipe_id=recipes.id AND status=\'pending\')')
    if (!owns.get(id, res.locals.uid)) return res.status(404).json({ message: '未找到你的菜谱。' })
    await mkdir(uploads, { recursive: true })
    const filename = randomUUID()
    const file = path.join(uploads, filename)
    try {
      await writeFile(file, req.body, { flag: 'wx' })
      if (!owns.get(id,res.locals.uid)){await unlink(file);return res.sendStatus(409)}
      const previous = db.prepare('SELECT filename FROM recipe_media WHERE recipe_id=?').get(id)?.filename
      db.prepare('INSERT OR REPLACE INTO recipe_media VALUES(?,?,?)').run(id, filename, type)
      if (previous) await unlink(path.join(uploads, String(previous))).catch(() => undefined)
      res.json({ ok: true })
    } catch {
      await unlink(file).catch(() => undefined)
      res.status(500).json({ message: '媒体保存失败，请重试。' })
    }
  })

  app.get('/api/community/media/:id', (req, res) => {
    const row = db
      .prepare(
        `SELECT filename,mime FROM recipe_media m JOIN recipes r ON m.recipe_id=r.id
      WHERE r.id=? AND (r.visibility='public' OR r.owner_user_id=? OR (?=1 AND EXISTS(SELECT 1 FROM recipe_reviews WHERE recipe_id=r.id AND status='pending')))`,
      )
      .get(req.params.id, res.locals.uid,Number(isReviewer(res.locals.uid)))
    if (!row) return res.sendStatus(404)
    res.set('X-Content-Type-Options', 'nosniff')
    res.type(String(row.mime)).sendFile(String(row.filename), { root: uploads })
  })
}
