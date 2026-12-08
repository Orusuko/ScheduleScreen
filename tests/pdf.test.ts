import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { extractPdfPages } from '../src/services/pdf/extract'
import { ImportError } from '../src/services/pdf/errors'
import { reconstruct, type RawPage } from '../src/services/pdf/reconstruct'
import { splitTitle } from '../src/services/pdf/title'
import { marginFor } from '../src/services/schedule/margin'
import { DEFAULT_SETTINGS } from '../src/types'
import { headers, item, reportPage, sessionRow } from './support'

beforeAll(() => {
  GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'),
  ).href
})

describe('título', () => {
  it('separa idioma y 3D', () => {
    expect(splitTitle('El Laberinto Del Fauno 3D Esp')).toEqual({
      title: 'El Laberinto Del Fauno',
      language: 'Esp',
      format: '3D',
    })
    expect(splitTitle('Yo Soy Rocky Sub')).toEqual({ title: 'Yo Soy Rocky', language: 'Sub', format: '2D' })
  })
})

describe('reconstrucción sintética', () => {
  const baseRow = {
    finish: '2:55PM',
    start: '1:10PM',
    feature: '1:30PM',
    screen: 'SALA 10',
    title: 'La Venganza Del Charro Negro Esp',
    censor: 'A',
    y: 400,
  }

  it('lee un reporte de una página', () => {
    const report = reconstruct([reportPage({ rows: sessionRow(baseRow) })])
    expect(report.sessions).toHaveLength(1)
    expect(report.operationalDate).toBe('2026-11-18')
    expect(report.sessions[0].screen).toBe(10)
    expect(report.sessions[0].finish).toBe('2026-11-18T14:55:00-06:00')
  })

  it('no depende del orden de las columnas', () => {
    const swapped = {
      finish: 190,
      start: 56,
    }
    const report = reconstruct([
      reportPage({
        title: 'Session by Start Time',
        headers: headers().map((entry) => {
          if (entry.text === 'Finish') return { ...entry, x: swapped.finish }
          if (entry.text === 'Start') return { ...entry, x: swapped.start }
          return entry
        }),
        rows: sessionRow({ ...baseRow, x: swapped }),
      }),
    ])
    expect(report.reportType).toBe('start-time')
    expect(report.sessions[0].start).toBe('2026-11-18T13:10:00-06:00')
    expect(report.sessions[0].finish).toBe('2026-11-18T14:55:00-06:00')
  })

  it('hereda la fecha si la segunda página no la trae y respeta el número de página', () => {
    const page1 = reportPage({
      page: '1 / 2',
      rows: sessionRow({ ...baseRow, y: 400, title: 'Primera Esp' }),
    })
    const page2 = reportPage({
      page: '2 / 2',
      date: null,
      rows: sessionRow({
        ...baseRow,
        y: 400,
        screen: 'SALA 1',
        finish: '0:03AM',
        start: '9:05PM',
        feature: '9:25PM',
        title: 'Los Juegos Del Hambre: Amanecer Sub',
        censor: 'B',
      }),
    })
    const report = reconstruct([page2, page1])
    expect(report.sessions.map((session) => session.title)).toEqual([
      'Primera',
      'Los Juegos Del Hambre: Amanecer',
    ])
    expect(report.sessions[1].finish).toBe('2026-11-19T00:03:00-06:00')
    expect(report.sessions[1].language).toBe('Sub')
  })

  it('acepta 11/12/2026 como 11 de diciembre cuando los dos formatos coinciden', () => {
    const report = reconstruct([
      reportPage({
        from: 'From 11/12/2026 06:00 AM',
        until: 'Until 12/12/2026 06:00 AM',
        date: '12/11/2026',
        rows: sessionRow(baseRow),
      }),
    ])
    expect(report.operationalDate).toBe('2026-12-11')
    expect(report.sessions[0].finish).toBe('2026-12-11T14:55:00-06:00')
  })

  it('rechaza el reporte si el encabezado y la fila de fecha no son el mismo día', () => {
    expect(() =>
      reconstruct([
        reportPage({
          from: 'From 11/12/2026 06:00 AM',
          until: 'Until 12/12/2026 06:00 AM',
          date: '11/12/2026',
          rows: sessionRow(baseRow),
        }),
      ]),
    ).toThrow(ImportError)
  })

  it('pega un título que baja de línea', () => {
    const report = reconstruct([
      reportPage({
        rows: [
          ...sessionRow({ ...baseRow, title: 'El Laberinto Del Fauno 3D', censor: 'B15' }),
          itemOnlyTitle('Esp', 380),
        ],
      }),
    ])
    expect(report.sessions[0]).toMatchObject({
      title: 'El Laberinto Del Fauno',
      format: '3D',
      language: 'Esp',
      censor: 'B15',
    })
  })

  it('rechaza fila incompleta, columnas faltantes y otro formato', () => {
    expect(() =>
      reconstruct([
        reportPage({
          rows: sessionRow(baseRow).filter((entry) => entry.text !== 'A'),
        }),
      ]),
    ).toThrow(/incompleta/)

    expect(() =>
      reconstruct([
        reportPage({
          headers: headers().filter((entry) => entry.text !== 'Censor'),
          rows: sessionRow(baseRow),
        }),
      ]),
    ).toThrow(/faltan columnas/i)

    expect(() => reconstruct([reportPage({ title: 'Reporte de dulcería', rows: sessionRow(baseRow) })])).toThrow(
      /Session by Finish Time/,
    )
  })
})

function itemOnlyTitle(text: string, y: number) {
  return { text, x: 420, y, width: 40 }
}

describe('PDF real de Vista', () => {
  it('obtiene las 31 funciones, la medianoche y los márgenes de referencia', async () => {
    const bytes = new Uint8Array(
      await readFile(path.resolve('fixtures/2026-11-18-session-by-finish-time.pdf')),
    )
    const expected = JSON.parse(
      await readFile(path.resolve('fixtures/2026-11-18-session-by-finish-time.expected.json'), 'utf8'),
    ) as {
      reportType: string
      operationalDate: string
      generatedAt: string
      rangeStart: string
      rangeEnd: string
      sessions: string[][]
    }
    const report = reconstruct(await extractPdfPages(bytes))
    expect(report.reportType).toBe(expected.reportType)
    expect(report.operationalDate).toBe(expected.operationalDate)
    expect(report.generatedAt).toBe(expected.generatedAt)
    expect(report.rangeStart).toBe(expected.rangeStart)
    expect(report.rangeEnd).toBe(expected.rangeEnd)
    expect(report.sessions).toHaveLength(31)
    expect(report.sessions.map(compact)).toEqual(expected.sessions)
    expect(report.sessions.every((session) => session.cleanupComplete === session.finish)).toBe(true)
    expect(report.sessions.every((session) => session.seatAllocation === 'Yes' && session.privateScreening == null)).toBe(
      true,
    )
    expect(new Set(report.sessions.map((session) => session.id)).size).toBe(31)

    const settings = DEFAULT_SETTINGS
    const by = (screen: number, finish: string) =>
      report.sessions.find((session) => session.screen === screen && session.finish.includes(finish))!
    expect(marginFor(by(10, 'T14:55:00'), report.sessions, settings).minutes).toBe(20)
    expect(marginFor(by(2, 'T15:56:00'), report.sessions, settings).minutes).toBe(19)
    expect(marginFor(by(8, 'T16:12:00'), report.sessions, settings).minutes).toBe(18)
    expect(marginFor(by(3, 'T16:42:00'), report.sessions, settings).minutes).toBe(18)
    expect(marginFor(by(7, 'T14:58:00'), report.sessions, settings).minutes).toBe(42)
    expect(marginFor(by(8, 'T20:22:00'), report.sessions, settings).minutes).toBe(98)
    expect(marginFor(by(1, 'T00:03:00'), report.sessions, settings).minutes).toBeNull()
    expect(marginFor(by(3, 'T23:18:00'), report.sessions, settings).minutes).toBeNull()
  })
})

describe('reporte en español v.260914', () => {
  it('lee Comienzo Función, Comienzo Película y el formato de la película', () => {
    const report = reconstruct([spanishPage()])
    expect(report.reportType).toBe('finish-time')
    expect(report.operationalDate).toBe('2026-12-07')
    expect(report.generatedAt).toBe('2026-12-07T09:08:48-06:00')
    expect(report.sessions).toHaveLength(2)
    expect(report.sessions[0]).toMatchObject({
      screen: 3,
      start: '2026-12-07T12:40:00-06:00',
      feature: '2026-12-07T13:00:00-06:00',
      finish: '2026-12-07T14:49:00-06:00',
      cleanupComplete: '2026-12-07T14:49:00-06:00',
      title: 'Hechizo: Bienvenidos a Hexe',
      language: 'Esp',
      format: '3D',
      censor: 'A',
      seatAllocation: 'S?',
      privateScreening: null,
    })
    expect(report.sessions[1]).toMatchObject({
      screen: 1,
      title: 'Los Juegos Del Hambre: Amanecer',
      language: 'Esp',
      format: '2D',
      seatAllocation: 'S?',
      privateScreening: null,
    })
  })

  it('obtiene las 31 funciones del 7/12/2026', async () => {
    const bytes = new Uint8Array(await readFile(path.resolve('fixtures/2026-12-07-session-by-finish-time.pdf')))
    const expected = JSON.parse(
      await readFile(path.resolve('fixtures/2026-12-07-session-by-finish-time.expected.json'), 'utf8'),
    ) as {
      reportType: string
      operationalDate: string
      generatedAt: string
      rangeStart: string
      rangeEnd: string
      sessions: string[][]
    }
    const report = reconstruct(await extractPdfPages(bytes))
    expect(report.reportType).toBe(expected.reportType)
    expect(report.operationalDate).toBe(expected.operationalDate)
    expect(report.generatedAt).toBe(expected.generatedAt)
    expect(report.rangeStart).toBe(expected.rangeStart)
    expect(report.rangeEnd).toBe(expected.rangeEnd)
    expect(report.sessions.map(compact)).toEqual(expected.sessions)
    expect(report.sessions.every((session) => session.cleanupComplete === session.finish)).toBe(true)
    expect(report.sessions.every((session) => session.seatAllocation === 'S?' && session.privateScreening == null)).toBe(
      true,
    )

    const settings = DEFAULT_SETTINGS
    const by = (screen: number, finish: string) =>
      report.sessions.find((session) => session.screen === screen && session.finish.includes(finish))!
    expect(marginFor(by(9, 'T14:52:00'), report.sessions, settings).minutes).toBe(18)
    expect(marginFor(by(6, 'T23:43:00'), report.sessions, settings).minutes).toBeNull()
  })
})

/** Encabezados del reporte traducido: dos «Comienzo» y «Asignación» partida en cuatro renglones. */
function spanishPage(): RawPage {
  const y = 500
  return {
    items: [
      item('Session by Finish Time', 333, 560, 150),
      item('From 07/12/2026 06:00 AM', 36, 530, 114),
      item('Until 08/12/2026 06:00 AM', 157, 530, 111),
      item('Finish', 56, y, 26),
      item('Cleanup', 115, y, 35),
      item('Complete', 113, y - 12, 40),
      item('Comienzo', 176, y, 42),
      item('Función', 180, y - 12, 34),
      item('Comienzo', 237, y, 42),
      item('Película', 242, y - 12, 33),
      item('Pantalla', 310, y, 34),
      item('Film Title', 418, y, 38),
      item('Movie', 547, y, 25),
      item('Format', 544, y - 12, 30),
      item('Función', 604, y, 34),
      item('Privada', 605, y - 12, 32),
      item('Asignació', 669, y, 42),
      item('n de', 681, y - 12, 18),
      item('Localidad', 670, y - 24, 41),
      item('es', 685, y - 36, 10),
      item('Censor', 728, y, 30),
      item('12/7/2026', 50, 430, 40),
      item('2:49PM', 59, 400, 28),
      item('2:49PM', 122, 400, 28),
      item('12:40PM', 180, 400, 32),
      item('1:00PM', 242, 400, 28),
      item('SALA 3', 314, 400, 27),
      item('Hechizo: Bienvenidos a Hexe Esp', 372, 400, 122),
      item('3D', 541, 400, 16),
      item('S?', 680, 400, 10),
      item('A', 740, 400, 6),
      item('4:18PM', 59, 370, 28),
      item('4:18PM', 122, 370, 28),
      item('1:20PM', 184, 370, 28),
      item('1:40PM', 242, 370, 28),
      item('SALA 1', 314, 370, 27),
      item('Los Juegos Del Hambre: Amanecer', 372, 368, 128),
      item('DEFAULT', 541, 370, 36),
      item('S?', 680, 370, 10),
      item('B', 740, 370, 6),
      item('Esp', 372, 357, 14),
      item('12/7/2026', 699, 42, 32),
      item('9:08:48AM', 736, 42, 48),
      item('1 / 1', 757, 30, 28),
    ],
  }
}

function compact(session: {
  screen: number
  start: string
  feature: string
  finish: string
  title: string
  language: string
  format: string
  censor: string
}): string[] {
  return [
    String(session.screen),
    session.start,
    session.feature,
    session.finish,
    session.title,
    session.language,
    session.format,
    session.censor,
  ]
}
