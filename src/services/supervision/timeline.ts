import type { BreakKind, OperationalDay, StaffRoster } from '../../types'
import { BREAK_LABEL, breakEvents, displayName, shortName, staffBlocks } from '../staff/schedule'

export type BarTone = 'upcoming' | 'running' | 'done' | 'clean' | 'shift' | BreakKind

export type Bar = {
  key: string
  start: number
  end: number
  tone: BarTone
  label: string
  detail: string
}

export type Lane = { key: string; label: string; group: 'salas' | 'personal'; bars: Bar[] }

export type Timeline = { start: number; end: number; lanes: Lane[] }

const HOUR = 3_600_000

export function buildTimeline(day: OperationalDay | null, roster: StaffRoster | null, now: Date): Timeline | null {
  const lanes: Lane[] = []
  const at = now.getTime()
  if (day) {
    const screens = [...new Set(day.sessions.map((session) => session.screen))].sort((a, b) => a - b)
    for (const screen of screens) {
      const bars = day.sessions
        .filter((session) => session.screen === screen)
        .map<Bar>((session) => {
          const start = Date.parse(session.start)
          const end = Date.parse(session.finish)
          const tone: BarTone = session.clean ? 'clean' : at >= end ? 'done' : at >= start ? 'running' : 'upcoming'
          return { key: session.id, start, end, tone, label: session.title, detail: `Sala ${screen}` }
        })
      lanes.push({ key: `sala-${screen}`, label: `Sala ${screen}`, group: 'salas', bars })
    }
  }
  if (roster) {
    staffBlocks(roster).forEach((block, index) => {
      const name = displayName(block.member.name)
      const bars: Bar[] = [
        {
          key: `shift-${index}`,
          start: Date.parse(block.start),
          end: Date.parse(block.end),
          tone: 'shift',
          label: '',
          detail: name,
        },
        ...block.breaks.map<Bar>((item) => ({
          key: `${item.kind}-${index}`,
          start: Date.parse(item.start),
          end: Date.parse(item.end),
          tone: item.kind,
          label: item.kind === 'rest' ? 'Break' : 'Silla',
          detail: `${name} · ${BREAK_LABEL[item.kind]}`,
        })),
      ]
      lanes.push({ key: `staff-${index}`, label: shortName(block.member.name), group: 'personal', bars })
    })
  }
  const all = lanes.flatMap((lane) => lane.bars)
  if (all.length === 0) return null
  const start = Math.floor(Math.min(...all.map((bar) => bar.start)) / HOUR) * HOUR
  const end = Math.ceil(Math.max(...all.map((bar) => bar.end)) / HOUR) * HOUR
  return { start, end, lanes }
}

export type Move = { key: string; at: string; tone: 'enter' | 'exit' | 'go' | 'back'; title: string; detail: string }

/** Lo que pasa en la próxima ventana: salas que entran o salen y personal que se va o regresa. */
export function upcomingMoves(
  day: OperationalDay | null,
  roster: StaffRoster | null,
  now: Date,
  windowMinutes = 90,
): Move[] {
  const from = now.getTime()
  const until = from + windowMinutes * 60_000
  const inWindow = (iso: string) => {
    const at = Date.parse(iso)
    return at >= from && at <= until
  }
  const moves: Move[] = []
  for (const session of day?.sessions ?? []) {
    if (inWindow(session.start)) {
      moves.push({
        key: `in-${session.id}`,
        at: session.start,
        tone: 'enter',
        title: `Entra Sala ${session.screen}`,
        detail: session.title,
      })
    }
    if (!session.clean && inWindow(session.finish)) {
      moves.push({
        key: `out-${session.id}`,
        at: session.finish,
        tone: 'exit',
        title: `Sale Sala ${session.screen}`,
        detail: session.title,
      })
    }
  }
  if (roster) {
    breakEvents(roster).forEach((event, index) => {
      if (!inWindow(event.at)) return
      const name = displayName(event.member.name)
      moves.push({
        key: `staff-${index}`,
        at: event.at,
        tone: event.type,
        title: event.type === 'go' ? `Se va ${name}` : `Regresa ${name}`,
        detail: BREAK_LABEL[event.kind] + (event.member.area ? ` · ${displayName(event.member.area)}` : ''),
      })
    })
  }
  return moves.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}
