import type { ClockRange, StaffMember } from '../../types'
import { parseClock } from '../../utils/time'

/** Palabra que devuelve el lector de texto, con su caja en píxeles de la foto. */
export type OcrWord = { text: string; left: number; top: number; right: number; bottom: number }

export type StaffDraft = {
  area: string
  name: string
  entry: string
  exit: string
  silla1Start: string
  silla1End: string
  restStart: string
  restEnd: string
  silla2Start: string
  silla2End: string
}

export const DRAFT_TIME_FIELDS = [
  'entry',
  'exit',
  'silla1Start',
  'silla1End',
  'restStart',
  'restEnd',
  'silla2Start',
  'silla2End',
] as const

export function emptyDraft(): StaffDraft {
  return {
    area: '',
    name: '',
    entry: '',
    exit: '',
    silla1Start: '',
    silla1End: '',
    restStart: '',
    restEnd: '',
    silla2Start: '',
    silla2End: '',
  }
}

const HEADER = /^(empleado|entrada|salida|break|horas|[áa]rea)$/i
const TIME = /(\d{1,2})\s*[:.;,]\s*(\d{2})\s*([AaPp])\s*\.?\s*[Mm]/g

type TimeToken = { text: string; x: number }

/** Centro horizontal de cada columna de horas, tomado del encabezado de la foto. */
type Columns = { entry: number | null; exit: number | null; silla1: number; rest: number; silla2: number }
type Slot = 'shift' | 'entry' | 'exit' | 'silla1' | 'rest' | 'silla2'

/**
 * Arma una fila por empleado: Área, Empleado y ocho horas (Entrada, Salida, Ley Silla 1,
 * Break, Ley Silla 2). Si se ve el encabezado, cada hora cae en la columna más cercana;
 * así una hora que no se leyó no recorre a las demás.
 */
export function draftsFromWords(words: OcrWord[]): StaffDraft[] {
  const usable = words.filter((word) => word.text.trim() !== '' && word.bottom > word.top)
  const rows = groupRows(usable)
  const columns = rows.map(headerColumns).find((found) => found != null) ?? null
  return rows.map((row) => draftFromRow(row, columns)).filter((draft): draft is StaffDraft => draft != null)
}

function groupRows(words: OcrWord[]): OcrWord[][] {
  const sorted = [...words].sort((a, b) => center(a) - center(b))
  const rows: { words: OcrWord[]; top: number; bottom: number }[] = []
  for (const word of sorted) {
    const mid = center(word)
    const row = rows.find((entry) => mid >= entry.top && mid <= entry.bottom)
    if (row) {
      row.words.push(word)
      continue
    }
    rows.push({ words: [word], top: word.top, bottom: word.bottom })
  }
  return rows.map((row) => row.words.sort((a, b) => a.left - b.left))
}

function headerColumns(words: OcrWord[]): Columns | null {
  const find = (pattern: RegExp) => words.filter((word) => pattern.test(clean(word.text)))
  const entry = find(/^entrada$/i)[0]
  const exit = find(/^salida$/i)[0]
  const rest = find(/^break$/i)[0]
  const chairs = find(/^silla\d?$/i)
  if (!rest || chairs.length < 2) return null
  const mid = (word: OcrWord) => (word.left + word.right) / 2
  return {
    entry: entry ? mid(entry) : null,
    exit: exit ? mid(exit) : null,
    silla1: mid(chairs[0]),
    rest: mid(rest),
    silla2: mid(chairs[1]),
  }
}

/** Horas de la fila con su posición. Las palabras se juntan porque «8:20» y «AM» pueden venir separadas. */
function timeTokens(words: OcrWord[]): TimeToken[] {
  const spans: { from: number; to: number; word: OcrWord }[] = []
  let text = ''
  for (const word of words) {
    if (text) text += ' '
    const fixed = normalizeDigits(word.text)
    spans.push({ from: text.length, to: text.length + fixed.length, word })
    text += fixed
  }
  return [...text.matchAll(TIME)].map((match) => {
    const from = match.index ?? 0
    const to = from + match[0].length
    const covered = spans.filter((span) => span.to > from && span.from < to).map((span) => span.word)
    const left = Math.min(...covered.map((word) => word.left))
    const right = Math.max(...covered.map((word) => word.right))
    return { text: `${Number(match[1])}:${match[2]} ${match[3].toUpperCase()}M`, x: (left + right) / 2 }
  })
}

function draftFromRow(words: OcrWord[], columns: Columns | null): StaffDraft | null {
  const times = timeTokens(words)
  const firstTime = words.findIndex((word) => /\d/.test(word.text) && /[:.;,]/.test(word.text))
  const labelWords = (firstTime === -1 ? words : words.slice(0, firstTime)).filter(
    (word) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(word.text),
  )
  if (labelWords.some((word) => HEADER.test(clean(word.text)))) return null
  if (times.length < 2 || labelWords.length === 0) return null
  const { area, name } = splitLabel(labelWords)
  const draft = emptyDraft()
  draft.area = area
  draft.name = name
  if (!columns) {
    DRAFT_TIME_FIELDS.forEach((field, index) => {
      draft[field] = times[index]?.text ?? ''
    })
    return draft
  }
  // Sin «Entrada» y «Salida» legibles, todo lo que queda a la izquierda de Ley Silla 1 es el turno.
  const anchors: [Slot, number][] = [
    ['silla1', columns.silla1],
    ['rest', columns.rest],
    ['silla2', columns.silla2],
  ]
  if (columns.entry != null && columns.exit != null) anchors.push(['entry', columns.entry], ['exit', columns.exit])
  else anchors.push(['shift', columns.silla1 - (columns.rest - columns.silla1)])
  const slots: Record<Slot, TimeToken[]> = { shift: [], entry: [], exit: [], silla1: [], rest: [], silla2: [] }
  for (const token of times) {
    const [nearest] = anchors.reduce((best, anchor) =>
      Math.abs(anchor[1] - token.x) < Math.abs(best[1] - token.x) ? anchor : best,
    )
    slots[nearest].push(token)
  }
  const shift = pair(slots.shift)
  draft.entry = slots.entry[0]?.text ?? shift[0]
  draft.exit = slots.exit[0]?.text ?? shift[1]
  ;[draft.silla1Start, draft.silla1End] = pair(slots.silla1)
  ;[draft.restStart, draft.restEnd] = pair(slots.rest)
  ;[draft.silla2Start, draft.silla2End] = pair(slots.silla2)
  return draft
}

function pair(tokens: TimeToken[]): [string, string] {
  const sorted = [...tokens].sort((a, b) => a.x - b.x)
  return [sorted[0]?.text ?? '', sorted[1]?.text ?? '']
}

/** Área y nombre van en celdas distintas: se separan en el hueco más ancho. */
function splitLabel(words: OcrWord[]): { area: string; name: string } {
  if (words.length < 2) return { area: '', name: tidy(words.map((word) => word.text).join(' ')) }
  const height = median(words.map((word) => word.bottom - word.top))
  let gapAt = -1
  let widest = 0
  for (let index = 1; index < words.length; index += 1) {
    const gap = words[index].left - words[index - 1].right
    if (gap > widest) {
      widest = gap
      gapAt = index
    }
  }
  if (gapAt === -1 || widest < height * 1.2) return { area: '', name: tidy(words.map((word) => word.text).join(' ')) }
  return {
    area: tidy(words.slice(0, gapAt).map((word) => word.text).join(' ')),
    name: tidy(words.slice(gapAt).map((word) => word.text).join(' ')),
  }
}

/** O y l confundidas con 0 y 1 dentro de una hora. */
function normalizeDigits(text: string): string {
  return text.replace(/[\dOoIl|]{1,2}\s*[:.;,]\s*[\dOoIl|]{2}/g, (chunk) =>
    chunk.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1'),
  )
}

function clean(text: string): string {
  return text.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '')
}

function tidy(text: string): string {
  return text
    .replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü\s.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function center(word: OcrWord): number {
  return (word.top + word.bottom) / 2
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

/** «8:20am», «08:20 AM» o «8.20 PM» quedan como «8:20 AM». Vacío si no se entiende. */
export function normalizeClock(raw: string): string {
  const match = normalizeDigits(raw.trim()).match(/^(\d{1,2})\s*[:.;,]\s*(\d{2})\s*([AaPp])\s*\.?\s*[Mm]\.?$/)
  if (!match) return ''
  const text = `${Number(match[1])}:${match[2]} ${match[3].toUpperCase()}M`
  return parseClock(text) ? text : ''
}

/** Los horarios van en múltiplos de 5 min; «3:08» casi siempre es un 0 leído como 8. */
export function looksMisread(value: string): boolean {
  const clock = normalizeClock(value)
  return clock !== '' && Number(clock.split(':')[1].slice(0, 2)) % 5 !== 0
}

export type DraftIssue = { index: number; message: string }

function rangeOf(start: string, end: string): ClockRange | null | 'invalid' {
  if (start.trim() === '' && end.trim() === '') return null
  const a = normalizeClock(start)
  const b = normalizeClock(end)
  if (!a || !b) return 'invalid'
  return { start: a, end: b }
}

/** Convierte la tabla revisada en el horario guardado. Devuelve los renglones con problemas. */
export function membersFromDrafts(drafts: StaffDraft[]): { members: StaffMember[]; issues: DraftIssue[] } {
  const members: StaffMember[] = []
  const issues: DraftIssue[] = []
  drafts.forEach((draft, index) => {
    const name = draft.name.trim()
    const entry = normalizeClock(draft.entry)
    const exit = normalizeClock(draft.exit)
    const silla1 = rangeOf(draft.silla1Start, draft.silla1End)
    const rest = rangeOf(draft.restStart, draft.restEnd)
    const silla2 = rangeOf(draft.silla2Start, draft.silla2End)
    if (!name) issues.push({ index, message: 'Falta el nombre' })
    else if (!entry || !exit) issues.push({ index, message: 'Revisa la entrada y la salida' })
    else if (silla1 === 'invalid' || rest === 'invalid' || silla2 === 'invalid') {
      issues.push({ index, message: 'Revisa las horas de descanso' })
    } else if (!fitsShift(entry, exit, [silla1, rest, silla2])) {
      issues.push({ index, message: 'Un descanso termina antes de empezar o queda fuera del turno' })
    } else {
      members.push({ area: draft.area.trim(), name, entry, exit, silla1, rest, silla2 })
    }
  })
  return { members, issues }
}

/** Minutos desde las 6:00 AM, el inicio del día operativo. */
function dayMinute(clock: string): number {
  const parsed = parseClock(clock)!
  return (parsed.hour * 60 + parsed.minute - 360 + 1440) % 1440
}

function fitsShift(entry: string, exit: string, ranges: (ClockRange | null)[]): boolean {
  const from = dayMinute(entry)
  const to = dayMinute(exit)
  if (to <= from) return false
  return ranges.every((range) => {
    if (!range) return true
    const start = dayMinute(range.start)
    const end = dayMinute(range.end)
    return start < end && start >= from && end <= to
  })
}

export function draftFromMember(member: StaffMember): StaffDraft {
  return {
    area: member.area,
    name: member.name,
    entry: member.entry,
    exit: member.exit,
    silla1Start: member.silla1?.start ?? '',
    silla1End: member.silla1?.end ?? '',
    restStart: member.rest?.start ?? '',
    restEnd: member.rest?.end ?? '',
    silla2Start: member.silla2?.start ?? '',
    silla2End: member.silla2?.end ?? '',
  }
}
