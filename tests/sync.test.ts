import { describe, expect, it } from 'vitest'
import { defaultAppData, sessionId, type AppData, type OperationalDay } from '../src/types'
import {
  MemoryMarkStore,
  applyRemoteMark,
  collectMarks,
  handleMarksRequest,
  mergeRemoteMarks,
  type Mark,
} from '../src/services/sync/marks'
import { makeSession } from './support'

const now = new Date('2026-12-07T18:00:00-06:00')

function day(sessions: OperationalDay['sessions']): AppData {
  const data = defaultAppData()
  data.deviceId = 'phone-a'
  const operationalDate = '2026-12-07'
  const stored: OperationalDay = {
    operationalDate,
    reportType: 'finish-time',
    rangeStart: '2026-12-07T06:00:00-06:00',
    rangeEnd: '2026-12-08T06:00:00-06:00',
    generatedAt: '2026-12-07T09:00:00-06:00',
    importedAt: '2026-12-07T09:10:00-06:00',
    sessions,
  }
  return { ...data, days: [stored] }
}

function mark(partial: Partial<Mark> & Pick<Mark, 'updatedAt' | 'clean'>): Mark {
  const start = partial.start ?? '2026-12-07T13:20:00-06:00'
  return {
    id: partial.id ?? sessionId('2026-12-07', partial.screen ?? 1, start),
    operationalDate: '2026-12-07',
    screen: partial.screen ?? 1,
    start,
    clean: partial.clean,
    cleanedAt: partial.cleanedAt ?? (partial.clean ? partial.updatedAt : null),
    updatedAt: partial.updatedAt,
    deviceId: partial.deviceId ?? 'phone-b',
  }
}

describe('fusión de marcas', () => {
  const local = makeSession({
    screen: 1,
    title: 'Los Juegos',
    start: '2026-12-07T13:20:00-06:00',
    finish: '2026-12-07T16:18:00-06:00',
    clean: true,
    cleanedAt: '2026-12-07T16:20:00-06:00',
    cleanUpdatedAt: '2026-12-07T16:20:00-06:00',
  })

  it('la hora más nueva gana y una vieja no pisa', () => {
    const newer = applyRemoteMark(local, mark({ clean: false, updatedAt: '2026-12-07T16:30:00-06:00', cleanedAt: null }))
    expect(newer.clean).toBe(false)
    const older = applyRemoteMark(local, mark({ clean: false, updatedAt: '2026-12-07T16:10:00-06:00', cleanedAt: null }))
    expect(older.clean).toBe(true)
  })

  it('en empate se queda limpia', () => {
    const dirty = { ...local, clean: false, cleanedAt: null }
    const tied = applyRemoteMark(dirty, mark({ clean: true, updatedAt: '2026-12-07T16:20:00-06:00' }))
    expect(tied.clean).toBe(true)
  })

  it('solo sube funciones tocadas y aplica la remota si la local no tiene marca', () => {
    const untouched = makeSession({
      screen: 8,
      title: 'El Gato',
      start: '2026-12-07T14:00:00-06:00',
      finish: '2026-12-07T16:15:00-06:00',
    })
    const data = day([local, untouched])
    expect(collectMarks(data).map((item) => item.id)).toEqual([local.id])
    const merged = mergeRemoteMarks(data, [
      mark({
        screen: 8,
        start: untouched.start,
        clean: true,
        updatedAt: '2026-12-07T16:40:00-06:00',
      }),
    ])
    expect(merged.days[0].sessions[1].clean).toBe(true)
    expect(merged.days[0].sessions[0].clean).toBe(true)
  })
})

describe('servicio de marcas', () => {
  const key = 'cine'
  const auth = 'Bearer cine'

  it('guarda, rechaza el futuro y no deja que una hora vieja borre', async () => {
    const store = new MemoryMarkStore()
    const saved = await handleMarksRequest({
      method: 'PUT',
      url: '/v1/marks',
      authorization: auth,
      body: {
        deviceId: 'phone-a',
        marks: [mark({ clean: true, updatedAt: '2026-12-07T16:20:00-06:00', deviceId: 'phone-a' })],
      },
      store,
      key,
      now,
    })
    expect(saved.status).toBe(200)
    const late = await handleMarksRequest({
      method: 'PUT',
      url: '/v1/marks',
      authorization: auth,
      body: {
        deviceId: 'phone-b',
        marks: [mark({ clean: false, updatedAt: '2026-12-07T16:10:00-06:00', cleanedAt: null })],
      },
      store,
      key,
      now,
    })
    expect(late.status).toBe(200)
    const listed = await handleMarksRequest({
      method: 'GET',
      url: '/v1/marks?dates=2026-12-07',
      authorization: auth,
      body: null,
      store,
      key,
      now,
    })
    const rows = (listed.body as { marks: Mark[] }).marks
    expect(rows).toHaveLength(1)
    expect(rows[0].clean).toBe(true)

    const future = await handleMarksRequest({
      method: 'PUT',
      url: '/v1/marks',
      authorization: auth,
      body: {
        deviceId: 'phone-a',
        marks: [mark({ clean: false, updatedAt: '2026-12-07T18:06:00-06:00', cleanedAt: null })],
      },
      store,
      key,
      now,
    })
    expect(future.status).toBe(200)
    expect((future.body as { rejected: string[] }).rejected).toHaveLength(1)
    expect(store.rows.get(rows[0].id)?.clean).toBe(true)
  })

  it('rechaza lotes grandes, fechas de más y un identificador mal formado', async () => {
    const store = new MemoryMarkStore()
    const tooMany = await handleMarksRequest({
      method: 'PUT',
      url: '/v1/marks',
      authorization: auth,
      body: { deviceId: 'phone-a', marks: Array.from({ length: 101 }, (_, index) => mark({ clean: true, updatedAt: now.toISOString(), screen: index + 1 })) },
      store,
      key,
      now,
    })
    expect(tooMany.status).toBe(400)
    const dates = await handleMarksRequest({
      method: 'GET',
      url: '/v1/marks?dates=2026-12-07,2026-12-06,2026-12-05,2026-12-04',
      authorization: auth,
      body: null,
      store,
      key,
      now,
    })
    expect(dates.status).toBe(400)
    const bad = await handleMarksRequest({
      method: 'PUT',
      url: '/v1/marks',
      authorization: auth,
      body: { deviceId: 'phone-a', marks: [{ ...mark({ clean: true, updatedAt: now.toISOString() }), id: 'no' }] },
      store,
      key,
      now,
    })
    expect(bad.status).toBe(400)
  })

  it('borra las marcas de hace más de siete días operativos', async () => {
    const store = new MemoryMarkStore()
    store.rows.set('old', {
      ...mark({ clean: true, updatedAt: '2026-11-01T12:00:00-06:00' }),
      id: '2026-11-01|1|2026-11-01T12:00:00-06:00',
      operationalDate: '2026-11-01',
      start: '2026-11-01T12:00:00-06:00',
    })
    await handleMarksRequest({
      method: 'GET',
      url: '/v1/marks?dates=2026-12-07',
      authorization: auth,
      body: null,
      store,
      key,
      now,
    })
    expect(store.rows.has('old')).toBe(false)
  })
})
