import { describe, expect, it } from 'vitest'
import { planNotifications } from '../src/services/notifications/plan'
import { draftsFromWords, looksMisread, membersFromDrafts, normalizeClock, type OcrWord } from '../src/services/staff/ocr'
import { breakEvents, displayName, onBreak } from '../src/services/staff/schedule'
import { buildTimeline, upcomingMoves } from '../src/services/supervision/timeline'
import { defaultAppData, type OperationalDay, type StaffRoster } from '../src/types'
import { makeSession } from './support'

function word(text: string, left: number, top: number): OcrWord {
  return { text, left, top, right: left + text.length * 8, bottom: top + 16 }
}

/** Una línea de texto partida en palabras, como las devuelve el lector. */
function line(text: string, left: number, top: number): OcrWord[] {
  let x = left
  return text.split(' ').map((part) => {
    const result = word(part, x, top)
    x = result.right + 6
    return result
  })
}

const header = [
  ...line('ÁREA', 20, 30),
  ...line('Empleado', 290, 30),
  ...line('Entrada', 520, 30),
  ...line('Salida', 650, 30),
  ...line('Ley Silla 1', 830, 30),
  ...line('Break', 1100, 30),
  ...line('Ley Silla 2', 1320, 30),
  ...line('Horas', 1520, 30),
]

function row(top: number, area: string, name: string, times: [string, string, string, string, string]): OcrWord[] {
  const xs = [510, 640, 780, 1040, 1280]
  return [
    ...line(area, 20, top),
    ...line(name, 230, top),
    ...times.flatMap((text, index) => (text ? line(text, xs[index], top) : [])),
    ...line('8.0 h', 1520, top),
  ]
}

describe('lectura de la foto de descansos', () => {
  it('arma un renglón por empleado y acomoda cada hora en su columna', () => {
    const words = [
      ...header,
      ...row(80, 'LIMPIEZA PROFUNDA', 'AGUILAR ANTONIO FEDERICO', [
        '6:30 AM',
        '2:30 PM',
        '8:20 AM – 8:35 AM',
        '10:15 AM – 10:45 AM',
        '1:15 PM – 1:30 PM',
      ]),
      // Sin hora de salida legible: las demás no se recorren.
      ...row(120, 'COCINA', 'RAMIREZ VALERIA', ['8:30 AM', '', '10:00 AM – 10:15 AM', '12:45 PM – 1:15 PM', '3:30 PM – 3:45 PM']),
    ]
    const drafts = draftsFromWords(words)
    expect(drafts).toHaveLength(2)
    expect(drafts[0]).toEqual({
      area: 'LIMPIEZA PROFUNDA',
      name: 'AGUILAR ANTONIO FEDERICO',
      entry: '6:30 AM',
      exit: '2:30 PM',
      silla1Start: '8:20 AM',
      silla1End: '8:35 AM',
      restStart: '10:15 AM',
      restEnd: '10:45 AM',
      silla2Start: '1:15 PM',
      silla2End: '1:30 PM',
    })
    expect(drafts[1].exit).toBe('')
    expect(drafts[1].restStart).toBe('12:45 PM')
    const { members, issues } = membersFromDrafts(drafts)
    expect(members).toHaveLength(1)
    expect(issues).toEqual([{ index: 1, message: 'Revisa la entrada y la salida' }])
  })

  it('entiende horas escritas de varias formas y marca las sospechosas', () => {
    expect(normalizeClock('08:20am')).toBe('8:20 AM')
    expect(normalizeClock('8.20 p.m.')).toBe('8:20 PM')
    expect(normalizeClock('1O:15 AM')).toBe('10:15 AM')
    expect(normalizeClock('14:15 AM')).toBe('')
    expect(looksMisread('3:08 PM')).toBe(true)
    expect(looksMisread('3:00 PM')).toBe(false)
  })

  it('rechaza descansos al revés o fuera del turno', () => {
    const base = {
      area: '',
      name: 'Saldivar Judith',
      entry: '8:30 AM',
      exit: '4:30 PM',
      silla1Start: '10:15 AM',
      silla1End: '10:30 AM',
      restStart: '4:15 PM',
      restEnd: '1:45 PM',
      silla2Start: '',
      silla2End: '',
    }
    expect(membersFromDrafts([base]).issues).toHaveLength(1)
    expect(membersFromDrafts([{ ...base, restStart: '1:15 PM' }]).issues).toHaveLength(0)
  })
})

const roster: StaffRoster = {
  operationalDate: '2026-11-18',
  importedAt: '2026-11-18T07:00:00-06:00',
  members: [
    {
      area: 'COCINA',
      name: 'DE LEON EMMANUEL',
      entry: '8:30 AM',
      exit: '4:30 PM',
      silla1: { start: '10:30 AM', end: '10:45 AM' },
      rest: { start: '1:45 PM', end: '2:15 PM' },
      silla2: null,
    },
    {
      area: 'CORREDORES',
      name: 'ROSALES SALVADOR',
      entry: '8:00 AM',
      exit: '4:00 PM',
      silla1: null,
      rest: { start: '1:45 PM', end: '2:15 PM' },
      silla2: null,
    },
  ],
}

describe('descansos del personal', () => {
  it('genera salida y regreso de cada descanso', () => {
    const events = breakEvents(roster)
    expect(events).toHaveLength(6)
    expect(events[0]).toMatchObject({ type: 'go', kind: 'silla1', at: '2026-11-18T10:30:00-06:00' })
    expect(displayName('DE LEON EMMANUEL')).toBe('De Leon Emmanuel')
  })

  it('sabe quién está descansando', () => {
    const resting = onBreak(roster, new Date('2026-11-18T14:00:00-06:00'))
    expect(resting.map((entry) => entry.member.name)).toEqual(['DE LEON EMMANUEL', 'ROSALES SALVADOR'])
  })

  it('avisa por el canal de descansos y junta a quienes salen a la misma hora', () => {
    const data = defaultAppData()
    data.staff = roster
    const alerts = planNotifications(data, new Date('2026-11-18T10:40:00-06:00'))
    expect(alerts.every((alert) => alert.channel === 'descansos')).toBe(true)
    expect(alerts.map((alert) => alert.title)).toEqual([
      'Ley Silla 1 · debe regresar De Leon Emmanuel',
      'Descansos · 2 se van',
      'Descansos · 2 regresan',
    ])
    expect(alerts[1].body).toContain('Se va: Rosales Salvador (Break, regresa 2:15 PM)')
  })

  it('no programa nada si se apagan los avisos de descanso', () => {
    const data = defaultAppData()
    data.staff = roster
    data.settings.breakAlerts = false
    expect(planNotifications(data, new Date('2026-11-18T10:40:00-06:00'))).toEqual([])
  })
})

describe('timeline de supervisión', () => {
  it('dibuja una fila por empleado y lista los próximos movimientos', () => {
    const now = new Date('2026-11-18T13:30:00-06:00')
    const timeline = buildTimeline(null, roster, now)!
    expect(timeline.lanes.map((lane) => lane.label)).toHaveLength(2)
    expect(timeline.start).toBe(Date.parse('2026-11-18T08:00:00-06:00'))
    expect(timeline.end).toBe(Date.parse('2026-11-18T17:00:00-06:00'))
    const moves = upcomingMoves(null, roster, now, 30)
    expect(moves.map((move) => move.title)).toEqual(['Se va De Leon Emmanuel', 'Se va Rosales Salvador'])
  })
})

describe('timeline de salas', () => {
  it('pone cada función en la fila de su sala y avisa quién entra y quién sale', () => {
    const day: OperationalDay = {
      operationalDate: '2026-11-18',
      reportType: 'finish-time',
      rangeStart: '2026-11-18T06:00:00-06:00',
      rangeEnd: '2026-11-19T06:00:00-06:00',
      generatedAt: '2026-11-18T12:28:41-06:00',
      importedAt: '2026-11-18T12:40:00-06:00',
      sessions: [
        makeSession({ screen: 8, title: 'Atrápelo Quien Pueda', start: '2026-11-18T12:25:00-06:00', finish: '2026-11-18T14:55:00-06:00' }),
        makeSession({ screen: 3, title: 'Zootopia 2', start: '2026-11-18T13:10:00-06:00', finish: '2026-11-18T15:05:00-06:00' }),
        makeSession({ screen: 8, title: 'Wicked', start: '2026-11-18T15:30:00-06:00', finish: '2026-11-18T18:10:00-06:00' }),
      ],
    }
    const now = new Date('2026-11-18T13:00:00-06:00')
    const timeline = buildTimeline(day, null, now)!
    expect(timeline.lanes.map((lane) => lane.label)).toEqual(['Sala 3', 'Sala 8'])
    expect(timeline.lanes[1].bars.map((bar) => bar.tone)).toEqual(['running', 'upcoming'])
    expect(upcomingMoves(day, null, now).map((move) => move.title)).toEqual(['Entra Sala 3'])
    expect(upcomingMoves(day, null, now, 120).map((move) => move.title)).toEqual(['Entra Sala 3', 'Sale Sala 8'])
  })
})
