import type { DatabaseSync } from 'node:sqlite'
import type { ImportAnalyzeResponse, ImportJobState } from '../src/types.js'

type Job = { requestKey: string; state: ImportJobState; expiresAt: number }
type Run = (report: (message: string) => void) => Promise<ImportAnalyzeResponse>

// Keep only the small summary. The recipe itself is saved to SQLite.
export class ImportJobs {
  private jobs = new Map<string, Job>()

  constructor(private db: DatabaseSync) {}

  private find(userId: string, id: string) {
    const key = `${userId}:${id}`
    const job = this.jobs.get(key)
    if (job && job.expiresAt > Date.now()) return job
    this.jobs.delete(key)
    const row = this.db.prepare(`
      SELECT request_key, result_json FROM import_receipts WHERE owner_user_id = ? AND job_id = ?
    `).get(userId, id)
    if (row) return {
      requestKey: String(row.request_key),
      state: JSON.parse(String(row.result_json)) as ImportAnalyzeResponse,
    }
  }

  read(userId: string, id: string) {
    return this.find(userId, id)?.state
  }

  start(userId: string, id: string, requestKey: string, run: Run) {
    const key = `${userId}:${id}`
    const previous = this.find(userId, id)
    if (previous) return previous.requestKey === requestKey ? previous.state : null

    for (const [entry, job] of this.jobs) {
      if (job.expiresAt <= Date.now()) this.jobs.delete(entry)
    }
    const job: Job = {
      requestKey,
      state: { status: 'pending', message: '正在读取链接内容…' },
      expiresAt: Infinity,
    }
    this.jobs.set(key, job)
    const report = (message: string) => { job.state = { status: 'pending', message } }
    void Promise.resolve().then(() => run(report))
      .then((result) => { job.state = result })
      .catch((error: unknown) => {
        job.state = { status: 'failed', message: error instanceof Error ? error.message : '链接识别失败，请稍后重试。' }
      }).finally(() => { job.expiresAt = Date.now() + 60 * 60 * 1000 })
    return job.state
  }
}
