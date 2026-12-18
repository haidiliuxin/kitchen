import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const jobs = new Map<string, Promise<string | undefined>>()
const run = promisify(execFile)

export function playbackKey(media: URL, referer: string) {
  if (!media.hostname.endsWith('.bilivideo.com') && !media.hostname.endsWith('.bilivideo.cn')) return
  const page = URL.parse(referer)
  if (!page || !/^(www\.|m\.)?bilibili\.com$/.test(page.hostname)) return
  const id = page.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1]
  const part = page.searchParams.get('p') || '1'
  if (id && /^[1-9]\d{0,3}$/.test(part)) return id + '-' + part
}

export async function preparePlayback(key: string) {
  const file = path.resolve('data/playback', key + '.mp4')
  if (existsSync(file)) return file
  const moduleDir = path.dirname(fileURLToPath(import.meta.url))
  const root = path.dirname(moduleDir)
  const service = path.resolve(
    path.basename(root) === 'server-dist' ? path.dirname(root) : root,
    'tools/whisper-service',
  )
  const python = path.resolve(
    service,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  )
  if (!existsSync(python)) return
  if (!jobs.has(key) && jobs.size < 2) {
    jobs.set(
      key,
      run(python, [path.join(service, 'prepare_playback.py'), key], { windowsHide: true, timeout: 170000 })
        .then(() => file)
        .catch(() => undefined)
        .finally(() => jobs.delete(key)),
    )
  }
  return jobs.get(key)
}
