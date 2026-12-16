import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { MemoryMarkStore, RateLimiter, handleMarksRequest, type Mark, type MarkStore } from '../src/services/sync/marks.ts'

const key = process.env.SYNC_KEY ?? ''
const port = Number(process.env.PORT ?? 8787)
if (!key) {
  console.error('Falta SYNC_KEY')
  process.exit(1)
}

const rate = new RateLimiter()
const store = await openStore()

const server = createServer((req, res) => {
  void serve(req, res)
})
server.listen(port, () => {
  console.log(`Marcas en el puerto ${port}`)
})

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = req.url ?? '/'
  if (!url.startsWith('/v1/marks')) {
    send(res, 404, { error: 'ruta' })
    return
  }
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  const raw = Buffer.concat(chunks).toString('utf8')
  let body: unknown = null
  if (raw) {
    try {
      body = JSON.parse(raw)
    } catch {
      send(res, 400, { error: 'json' })
      return
    }
  }
  const result = await handleMarksRequest({
    method: req.method ?? 'GET',
    url,
    authorization: req.headers.authorization ?? null,
    deviceId: header(req.headers['x-device-id']),
    body,
    store,
    key,
    now: new Date(),
    rate,
  })
  send(res, result.status, result.body)
}

function header(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json) })
  res.end(json)
}

async function openStore(): Promise<MarkStore> {
  const databaseUrl = process.env.DATABASE_URL ?? ''
  if (!databaseUrl) {
    console.log('Sin DATABASE_URL: las marcas se quedan en memoria')
    return new MemoryMarkStore()
  }
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 })
  await pool.query(`
    create table if not exists marks (
      id text primary key,
      operational_date text not null,
      screen integer not null,
      start_at text not null,
      clean boolean not null,
      cleaned_at text,
      updated_at text not null,
      device_id text not null
    )
  `)
  return {
    async get(id) {
      const result = await pool.query('select * from marks where id = $1', [id])
      return result.rows[0] ? rowToMark(result.rows[0] as Row) : null
    },
    async save(mark) {
      await pool.query(
        `insert into marks (id, operational_date, screen, start_at, clean, cleaned_at, updated_at, device_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (id) do update set
           operational_date = excluded.operational_date,
           screen = excluded.screen,
           start_at = excluded.start_at,
           clean = excluded.clean,
           cleaned_at = excluded.cleaned_at,
           updated_at = excluded.updated_at,
           device_id = excluded.device_id`,
        [mark.id, mark.operationalDate, mark.screen, mark.start, mark.clean, mark.cleanedAt, mark.updatedAt, mark.deviceId],
      )
    },
    async list(dates) {
      const result = await pool.query('select * from marks where operational_date = any($1::text[])', [dates])
      return result.rows.map((row) => rowToMark(row as Row))
    },
    async purgeBefore(date) {
      await pool.query('delete from marks where operational_date < $1', [date])
    },
  }
}

type Row = {
  id: string
  operational_date: string
  screen: number
  start_at: string
  clean: boolean
  cleaned_at: string | null
  updated_at: string
  device_id: string
}

function rowToMark(row: Row): Mark {
  return {
    id: row.id,
    operationalDate: row.operational_date,
    screen: row.screen,
    start: row.start_at,
    clean: row.clean,
    cleanedAt: row.cleaned_at,
    updatedAt: row.updated_at,
    deviceId: row.device_id,
  }
}
