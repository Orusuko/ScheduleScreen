import type { Session } from '../../types'

export type RoomTone = 'limpia' | 'por-empezar' | 'en-curso' | 'sin-limpiar' | 'ayuda'

export type RoomState = { tone: RoomTone; label: string }

export type RoomBar = RoomState & {
  id: string
  screen: number
  title: string
  feature: string
  finish: string
}

export type DashboardBoard = {
  rows: { screen: number; bars: RoomBar[] }[]
  axisStart: number
  axisEnd: number
  helpRooms: number
}

/** La siguiente entrada es el Start posterior de la misma sala. */
function nextStart(session: Session, sessions: Session[]): string | null {
  const next = sessions
    .filter((other) => other.screen === session.screen && other.id !== session.id && other.start > session.start)
    .sort((a, b) => a.start.localeCompare(b.start))[0]
  return next?.start ?? null
}

export function roomTone(session: Session, sessions: Session[], now: Date): RoomState {
  if (session.clean) return { tone: 'limpia', label: 'Limpia' }
  const nowMs = now.getTime()
  if (nowMs < Date.parse(session.feature)) return { tone: 'por-empezar', label: 'Por empezar' }
  if (nowMs < Date.parse(session.finish)) return { tone: 'en-curso', label: 'En curso' }
  const following = nextStart(session, sessions)
  if (following && Date.parse(following) <= nowMs) return { tone: 'ayuda', label: 'Ayuda' }
  return { tone: 'sin-limpiar', label: 'Sin limpiar' }
}

export function buildDashboard(sessions: Session[], now: Date): DashboardBoard | null {
  if (sessions.length === 0) return null
  const bars = sessions.map((session) => ({
    ...roomTone(session, sessions, now),
    id: session.id,
    screen: session.screen,
    title: session.title,
    feature: session.feature,
    finish: session.finish,
  }))
  const screens = [...new Set(bars.map((bar) => bar.screen))].sort((a, b) => a - b)
  const helpRooms = new Set(bars.filter((bar) => bar.tone === 'ayuda').map((bar) => bar.screen)).size
  return {
    rows: screens.map((screen) => ({
      screen,
      bars: bars.filter((bar) => bar.screen === screen).sort((a, b) => a.feature.localeCompare(b.feature)),
    })),
    axisStart: Math.min(...sessions.map((session) => Date.parse(session.feature))),
    axisEnd: Math.max(...sessions.map((session) => Date.parse(session.finish))),
    helpRooms,
  }
}

export function helpLabel(count: number): string {
  return count === 1 ? '1 sala pide ayuda' : `${count} salas piden ayuda`
}
