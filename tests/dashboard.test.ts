import { describe, expect, it } from 'vitest'
import { buildDashboard, roomTone } from '../src/services/schedule/dashboard'
import { makeSession } from './support'

const first = makeSession({
  screen: 1,
  title: 'Los Juegos Del Hambre: Amanecer',
  start: '2026-12-07T13:20:00-06:00',
  feature: '2026-12-07T13:40:00-06:00',
  finish: '2026-12-07T16:18:00-06:00',
})
const second = makeSession({
  screen: 1,
  title: 'Los Juegos Del Hambre: Amanecer',
  start: '2026-12-07T16:35:00-06:00',
  feature: '2026-12-07T16:55:00-06:00',
  finish: '2026-12-07T19:33:00-06:00',
})
const other = makeSession({
  screen: 8,
  title: 'El Gato Con Sombrero',
  start: '2026-12-07T14:00:00-06:00',
  feature: '2026-12-07T14:20:00-06:00',
  finish: '2026-12-07T16:15:00-06:00',
})

describe('estado de la sala', () => {
  const sessions = [first, second, other]

  it('pasa de gris a azul, rojo, ayuda y verde', () => {
    expect(roomTone(first, sessions, at('2026-12-07T13:00:00-06:00'))).toEqual({
      tone: 'por-empezar',
      label: 'Por empezar',
    })
    expect(roomTone(first, sessions, at('2026-12-07T13:40:00-06:00')).tone).toBe('en-curso')
    expect(roomTone(first, sessions, at('2026-12-07T16:17:00-06:00')).tone).toBe('en-curso')
    expect(roomTone(first, sessions, at('2026-12-07T16:18:00-06:00'))).toEqual({
      tone: 'sin-limpiar',
      label: 'Sin limpiar',
    })
    expect(roomTone(first, sessions, at('2026-12-07T16:35:00-06:00'))).toEqual({
      tone: 'ayuda',
      label: 'Ayuda',
    })
    expect(roomTone({ ...first, clean: true }, sessions, at('2026-12-07T15:00:00-06:00'))).toEqual({
      tone: 'limpia',
      label: 'Limpia',
    })
  })

  it('la última función no pide ayuda', () => {
    expect(roomTone(second, sessions, at('2026-12-07T20:00:00-06:00')).tone).toBe('sin-limpiar')
  })

  it('arma una fila por sala y cuenta las salas que piden ayuda', () => {
    const board = buildDashboard(sessions, at('2026-12-07T16:40:00-06:00'))
    expect(board).not.toBeNull()
    if (!board) return
    expect(board.rows.map((row) => row.screen)).toEqual([1, 8])
    expect(board.rows[0].bars.map((bar) => bar.tone)).toEqual(['ayuda', 'por-empezar'])
    expect(board.helpRooms).toBe(1)
    expect(board.axisStart).toBe(Date.parse(first.feature))
    expect(board.axisEnd).toBe(Date.parse(second.finish))
  })

  it('sin funciones no dibuja el día', () => {
    expect(buildDashboard([], at('2026-12-07T16:40:00-06:00'))).toBeNull()
  })
})

function at(iso: string): Date {
  return new Date(iso)
}
