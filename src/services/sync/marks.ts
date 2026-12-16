import { DateTime } from 'luxon'
import type { AppData, Session } from '../../types'
import { currentOperationalDate, ZONE } from '../../utils/time'

export type Mark = {
  id: string
  operationalDate: string
  screen: number
  start: string
  clean: boolean
  cleanedAt: string | null
  updatedAt: string
  deviceId: string
}

const ID_RE =
  /^(\d{4}-\d{2}-\d{2})\|([1-9]\d*)\|(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2}))$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const FUTURE_MS = 5 * 60 * 1000

export function collectMarks(data: AppData): Mark[] {
  const marks: Mark[] = []
  for (const day of data.days) {
    for (const session of day.sessions) {
      if (!session.cleanUpdatedAt) continue
      marks.push({
        id: session.id,
        operationalDate: day.operationalDate,
        screen: session.screen,
        start: session.start,
        clean: session.clean,
        cleanedAt: session.cleanedAt,
        updatedAt: session.cleanUpdatedAt,
        deviceId: data.deviceId,
      })
    }
  }
  return marks
}

function isNewer(incomingMs: number, incomingClean: boolean, currentMs: number, currentClean: boolean): boolean {
  if (incomingMs > currentMs) return true
  return incomingMs === currentMs && incomingClean && !currentClean
}

export function applyRemoteMark(session: Session, mark: Mark): Session {
  const incoming = Date.parse(mark.updatedAt)
  if (Number.isNaN(incoming)) return session
  if (!session.cleanUpdatedAt) {
    return { ...session, clean: mark.clean, cleanedAt: mark.cleanedAt, cleanUpdatedAt: mark.updatedAt }
  }
  const current = Date.parse(session.cleanUpdatedAt)
  if (!isNewer(incoming, mark.clean, current, session.clean)) return session
  return { ...session, clean: mark.clean, cleanedAt: mark.cleanedAt, cleanUpdatedAt: mark.updatedAt }
}

export function mergeRemoteMarks(data: AppData, marks: Mark[]): AppData {
  const byId = new Map(marks.map((mark) => [mark.id, mark]))
  return {
    ...data,
    days: data.days.map((day) => ({
      ...day,
      sessions: day.sessions.map((session) => {
        const mark = byId.get(session.id)
        return mark ? applyRemoteMark(session, mark) : session
      }),
    })),
  }
}

export class RateLimiter {
  private readonly hits = new Map<string, number[]>()

  allow(deviceId: string, nowMs: number): boolean {
    const recent = (this.hits.get(deviceId) ?? []).filter((time) => nowMs - time < 60_000)
    if (recent.length >= 30) {
      this.hits.set(deviceId, recent)
      return false
    }
    recent.push(nowMs)
    this.hits.set(deviceId, recent)
    return true
  }
}

export type MarkStore = {
  get(id: string): Promise<Mark | null>
  save(mark: Mark): Promise<void>
  list(dates: string[]): Promise<Mark[]>
  purgeBefore(date: string): Promise<void>
}

export class MemoryMarkStore implements MarkStore {
  readonly rows = new Map<string, Mark>()

  async get(id: string): Promise<Mark | null> {
    return this.rows.get(id) ?? null
  }

  async save(mark: Mark): Promise<void> {
    this.rows.set(mark.id, mark)
  }

  async list(dates: string[]): Promise<Mark[]> {
    const wanted = new Set(dates)
    return [...this.rows.values()].filter((mark) => wanted.has(mark.operationalDate))
  }

  async purgeBefore(date: string): Promise<void> {
    for (const [id, mark] of this.rows) {
      if (mark.operationalDate < date) this.rows.delete(id)
    }
  }
}

export function purgeCutoff(now: Date): string {
  const day = currentOperationalDate(now)
  return DateTime.fromISO(day, { zone: ZONE }).minus({ days: 7 }).toISODate() ?? day
}

function parseMark(value: unknown): Mark | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'string') return null
  const match = ID_RE.exec(row.id)
  if (!match) return null
  const screen = Number(match[2])
  if (row.operationalDate !== match[1] || row.screen !== screen || row.start !== match[3]) return null
  if (typeof row.deviceId !== 'string' || row.deviceId.length === 0 || row.deviceId.length > 80) return null
  if (typeof row.clean !== 'boolean') return null
  if (row.cleanedAt != null && typeof row.cleanedAt !== 'string') return null
  if (typeof row.updatedAt !== 'string' || Number.isNaN(Date.parse(row.updatedAt))) return null
  return {
    id: row.id,
    operationalDate: match[1],
    screen,
    start: match[3],
    clean: row.clean,
    cleanedAt: row.clean && typeof row.cleanedAt === 'string' ? row.cleanedAt : null,
    updatedAt: row.updatedAt,
    deviceId: row.deviceId,
  }
}

export async function handleMarksRequest(input: {
  method: string
  url: string
  authorization: string | null
  deviceId?: string | null
  body: unknown
  store: MarkStore
  key: string
  now: Date
  rate?: RateLimiter
}): Promise<{ status: number; body: unknown }> {
  if (input.authorization !== `Bearer ${input.key}`) return { status: 401, body: { error: 'clave' } }
  const rate = input.rate ?? new RateLimiter()
  const deviceHint = deviceOf(input)
  if (!rate.allow(deviceHint, input.now.getTime())) return { status: 429, body: { error: 'limite' } }
  await input.store.purgeBefore(purgeCutoff(input.now))
  if (input.method === 'GET') return listMarks(input.url, input.store)
  if (input.method === 'PUT') return putMarks(input.body, input.store, input.now)
  return { status: 405, body: { error: 'metodo' } }
}

function deviceOf(input: { deviceId?: string | null; body: unknown }): string {
  if (input.deviceId) return input.deviceId
  if (input.body && typeof input.body === 'object' && typeof (input.body as { deviceId?: unknown }).deviceId === 'string') {
    return (input.body as { deviceId: string }).deviceId
  }
  return 'sin-device'
}

async function listMarks(url: string, store: MarkStore): Promise<{ status: number; body: unknown }> {
  const dates = new URL(url, 'http://local').searchParams.get('dates') ?? ''
  const list = dates.split(',').filter(Boolean)
  if (list.length === 0 || list.length > 3 || list.some((date) => !DATE_RE.test(date))) {
    return { status: 400, body: { error: 'fechas' } }
  }
  return { status: 200, body: { marks: await store.list(list) } }
}

async function putMarks(body: unknown, store: MarkStore, now: Date): Promise<{ status: number; body: unknown }> {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { marks?: unknown }).marks)) {
    return { status: 400, body: { error: 'marcas' } }
  }
  const raw = (body as { marks: unknown[] }).marks
  if (raw.length > 100) return { status: 400, body: { error: 'lote' } }
  const marks: Mark[] = []
  for (const item of raw) {
    const parsed = parseMark(item)
    if (!parsed) return { status: 400, body: { error: 'marca' } }
    marks.push(parsed)
  }
  const stored: Mark[] = []
  const rejected: string[] = []
  for (const mark of marks) {
    if (Date.parse(mark.updatedAt) > now.getTime() + FUTURE_MS) {
      rejected.push(mark.id)
      continue
    }
    const existing = await store.get(mark.id)
    if (!existing || isNewer(Date.parse(mark.updatedAt), mark.clean, Date.parse(existing.updatedAt), existing.clean)) {
      await store.save(mark)
      stored.push(mark)
    } else {
      stored.push(existing)
    }
  }
  return { status: 200, body: { stored, rejected } }
}
