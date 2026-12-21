import type { BreakKind, StaffMember, StaffRoster } from '../../types'
import { atOperationalTime, parseClock } from '../../utils/time'

export const BREAK_LABEL: Record<BreakKind, string> = {
  silla1: 'Ley Silla 1',
  rest: 'Break',
  silla2: 'Ley Silla 2',
}

export type StaffBreak = { kind: BreakKind; start: string; end: string }

export type StaffBlock = {
  member: StaffMember
  start: string
  end: string
  breaks: StaffBreak[]
}

export type BreakEvent = {
  at: string
  type: 'go' | 'back'
  kind: BreakKind
  member: StaffMember
  /** Hora de regreso cuando el evento es la salida al descanso. */
  until: string
}

function iso(operationalDate: string, clock: string): string | null {
  const parsed = parseClock(clock)
  return parsed ? atOperationalTime(operationalDate, parsed) : null
}

export function staffBlocks(roster: StaffRoster): StaffBlock[] {
  const blocks: StaffBlock[] = []
  for (const member of roster.members) {
    const start = iso(roster.operationalDate, member.entry)
    const end = iso(roster.operationalDate, member.exit)
    if (!start || !end) continue
    const breaks: StaffBreak[] = []
    for (const kind of ['silla1', 'rest', 'silla2'] as BreakKind[]) {
      const range = member[kind]
      if (!range) continue
      const from = iso(roster.operationalDate, range.start)
      const to = iso(roster.operationalDate, range.end)
      if (from && to && Date.parse(to) > Date.parse(from)) breaks.push({ kind, start: from, end: to })
    }
    blocks.push({ member, start, end, breaks })
  }
  return blocks
}

export function breakEvents(roster: StaffRoster): BreakEvent[] {
  const events: BreakEvent[] = []
  for (const block of staffBlocks(roster)) {
    for (const item of block.breaks) {
      events.push({ at: item.start, type: 'go', kind: item.kind, member: block.member, until: item.end })
      events.push({ at: item.end, type: 'back', kind: item.kind, member: block.member, until: item.end })
    }
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** Quién está en descanso en este momento. */
export function onBreak(roster: StaffRoster, now: Date): { member: StaffMember; item: StaffBreak }[] {
  const at = now.getTime()
  const result: { member: StaffMember; item: StaffBreak }[] = []
  for (const block of staffBlocks(roster)) {
    const item = block.breaks.find((entry) => Date.parse(entry.start) <= at && at < Date.parse(entry.end))
    if (item) result.push({ member: block.member, item })
  }
  return result
}

/** «AGUILAR ANTONIO FEDERICO» → «Aguilar Antonio Federico». */
export function displayName(name: string): string {
  return name
    .toLocaleLowerCase('es-MX')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toLocaleUpperCase('es-MX') + part.slice(1))
    .join(' ')
}

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'san', 'santa'])

/** Primer apellido e inicial del nombre para la columna angosta del timeline. */
export function shortName(name: string): string {
  const parts = displayName(name).split(' ')
  let index = 0
  const surname: string[] = []
  while (index < parts.length - 1 && PARTICLES.has(parts[index].toLowerCase())) surname.push(parts[index++])
  surname.push(parts[index++] ?? '')
  const given = parts[index]
  return given ? `${surname.join(' ')} ${given.charAt(0)}.` : surname.join(' ')
}
