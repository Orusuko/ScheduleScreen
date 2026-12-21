import type { AppData, OperationalDay, Session } from '../../types'
import { marginFor } from '../schedule/margin'
import { minutesText } from '../schedule/format'
import { BREAK_LABEL, breakEvents, displayName, type BreakEvent } from '../staff/schedule'
import { formatTime } from '../../utils/time'
import { DateTime } from 'luxon'

export type PlannedAlert = {
  id: number
  at: string
  title: string
  body: string
  channel: 'salidas' | 'descansos'
}

/** Un aviso por hora de salida. Si la sala ya está limpia, no entra al grupo. */
export function planNotifications(data: AppData, now: Date): PlannedAlert[] {
  if (!data.settings.notificationsEnabled) return []
  const alerts: PlannedAlert[] = []
  for (const day of data.days) alerts.push(...planDay(day, data, now))
  if (data.settings.breakAlerts && data.staff) alerts.push(...planBreaks(data, now))
  return alerts
}

/** Un aviso por hora: quién se va a descanso y quién debe regresar. */
function planBreaks(data: AppData, now: Date): PlannedAlert[] {
  if (!data.staff) return []
  const groups = new Map<string, BreakEvent[]>()
  for (const event of breakEvents(data.staff)) {
    if (Date.parse(event.at) <= now.getTime()) continue
    const list = groups.get(event.at) ?? []
    list.push(event)
    groups.set(event.at, list)
  }
  const alerts: PlannedAlert[] = []
  for (const [at, events] of groups) {
    alerts.push({
      id: alertId(data.staff.operationalDate, `staff|${at}`),
      at,
      channel: 'descansos',
      ...breakText(events),
    })
  }
  return alerts
}

function breakText(events: BreakEvent[]): { title: string; body: string } {
  const goes = events.filter((event) => event.type === 'go')
  const backs = events.filter((event) => event.type === 'back')
  if (events.length === 1) {
    const [event] = events
    const name = displayName(event.member.name)
    const area = event.member.area ? `${displayName(event.member.area)} · ` : ''
    if (event.type === 'go') {
      return {
        title: `${BREAK_LABEL[event.kind]} · se va ${name}`,
        body: `${area}regresa a las ${formatTime(event.until)}`,
      }
    }
    return { title: `${BREAK_LABEL[event.kind]} · debe regresar ${name}`, body: `${area}terminó su descanso` }
  }
  const parts: string[] = []
  if (goes.length > 0) parts.push(goes.length === 1 ? '1 se va' : `${goes.length} se van`)
  if (backs.length > 0) parts.push(backs.length === 1 ? '1 regresa' : `${backs.length} regresan`)
  const lines = [
    ...goes.map(
      (event) =>
        `Se va: ${displayName(event.member.name)} (${BREAK_LABEL[event.kind]}, regresa ${formatTime(event.until)})`,
    ),
    ...backs.map((event) => `Regresa: ${displayName(event.member.name)} (${BREAK_LABEL[event.kind]})`),
  ]
  return { title: `Descansos · ${parts.join(' · ')}`, body: lines.join('\n') }
}

function planDay(day: OperationalDay, data: AppData, now: Date): PlannedAlert[] {
  const lead = data.settings.leadMinutes
  const groups = new Map<string, Session[]>()
  for (const session of day.sessions) {
    if (session.clean) continue
    const list = groups.get(session.finish) ?? []
    list.push(session)
    groups.set(session.finish, list)
  }
  const alerts: PlannedAlert[] = []
  for (const [finish, sessions] of groups) {
    const at = DateTime.fromISO(finish, { setZone: true }).minus({ minutes: lead })
    if (at.toMillis() <= now.getTime()) continue
    const ordered = [...sessions].sort((a, b) => a.screen - b.screen)
    const margins = ordered.map((session) => ({
      session,
      margin: marginFor(session, day.sessions, data.settings),
    }))
    const ranked = margins
      .filter((entry) => entry.margin.adjustedMinutes != null && !entry.margin.overlap)
      .sort((a, b) => a.margin.adjustedMinutes! - b.margin.adjustedMinutes!)
    const iso = at.toISO({ suppressMilliseconds: true })
    if (!iso) continue
    if (ordered.length === 1) {
      const only = margins[0]
      alerts.push({
        id: alertId(day.operationalDate, finish),
        at: iso,
        title: individualTitle(only.session.screen, lead, only.margin),
        body: only.session.title,
        channel: 'salidas',
      })
    } else {
      const shortest = ranked[0]
      const title = shortest
        ? `${ordered.length} salas salen en ${lead} min · margen más corto ${minutesText(shortest.margin.adjustedMinutes!)} (Sala ${shortest.session.screen})`
        : `${ordered.length} salas salen en ${lead} min · sin siguiente función en el reporte`
      alerts.push({
        id: alertId(day.operationalDate, finish),
        at: iso,
        title,
        channel: 'salidas',
        body: ordered.map((session) => `Sala ${session.screen} · ${session.title}`).join('\n'),
      })
    }
  }
  return alerts
}

function individualTitle(
  screen: number,
  lead: number,
  margin: { adjustedMinutes: number | null; overlap: boolean },
): string {
  if (margin.overlap) return `Sala ${screen} sale en ${lead} min · la siguiente ya se empalma`
  if (margin.adjustedMinutes == null) return `Sala ${screen} sale en ${lead} min · última función de la sala`
  return `Sala ${screen} sale en ${lead} min · margen de limpieza ${minutesText(margin.adjustedMinutes)}`
}

export function alertId(operationalDate: string, finishIso: string): number {
  const text = `${operationalDate}|${finishIso}`
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  const id = (hash >>> 0) % 2_000_000_000
  return id === 0 ? 1 : id
}
