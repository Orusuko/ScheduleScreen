import { useEffect, useMemo, useRef, useState } from 'react'
import { useNow } from '../hooks/useNow'
import { StaffOcr } from '../services/native/plugins'
import {
  draftFromMember,
  draftsFromWords,
  emptyDraft,
  looksMisread,
  membersFromDrafts,
  type DraftIssue,
  type StaffDraft,
} from '../services/staff/ocr'
import { BREAK_LABEL, displayName, onBreak } from '../services/staff/schedule'
import { buildTimeline, upcomingMoves, type Bar, type Timeline } from '../services/supervision/timeline'
import { minutesText } from '../services/schedule/format'
import { useStore } from '../store/Store'
import { currentOperationalDate, formatOperationalDate, formatTime, minutesUntil } from '../utils/time'

const PX_PER_MIN = 2
const LABEL_W = 96

export function SupervisionScreen({ onBack }: { onBack: () => void }) {
  const { data, patchSettings, setStaff } = useStore()
  const now = useNow()
  const today = currentOperationalDate(now)
  const day = data.days.find((entry) => entry.operationalDate === today) ?? null
  const roster = data.staff && data.staff.operationalDate === today ? data.staff : null
  const staleRoster = data.staff && data.staff.operationalDate !== today ? data.staff : null
  const timeline = useMemo(() => buildTimeline(day, roster, now), [day, roster, now])
  const moves = useMemo(() => upcomingMoves(day, roster, now), [day, roster, now])
  const resting = roster ? onBreak(roster, now) : []
  const [drafts, setDrafts] = useState<StaffDraft[] | null>(null)

  return (
    <div className="screen">
      <header className="page-head">
        <button type="button" className="icon-btn" aria-label="Volver a Ajustes" onClick={onBack}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5 8 12l7 7" />
          </svg>
        </button>
        <div className="top__copy">
          <h1>Supervisión</h1>
          <p className="fine">Día operativo {formatOperationalDate(today)}</p>
        </div>
      </header>

      {drafts ? (
        <StaffEditor
          initial={drafts}
          onCancel={() => setDrafts(null)}
          onSave={async (members) => {
            await setStaff({ operationalDate: today, importedAt: new Date().toISOString(), members })
            setDrafts(null)
          }}
        />
      ) : (
        <>
          {resting.length > 0 && (
            <section className="panel">
              <h2>En descanso ahora · {resting.length}</h2>
              <ul className="moves">
                {resting.map(({ member, item }) => {
                  const left = minutesUntil(item.end, now)
                  return (
                    <li key={`${member.name}-${item.kind}`} className="move move--go">
                      <time>{formatTime(item.end)}</time>
                      <div>
                        <strong>{displayName(member.name)}</strong>
                        <span>
                          {BREAK_LABEL[item.kind]} · regresa en {left < 1 ? 'menos de 1 min' : minutesText(left)}
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="panel">
            <h2>Timeline · ahora {formatTime(now.toISOString())}</h2>
            {timeline ? (
              <TimelineView timeline={timeline} now={now} />
            ) : (
              <p className="fine">Importa el PDF de hoy o carga la foto de horarios para ver el timeline.</p>
            )}
          </section>

          <section className="panel">
            <h2>Próximos 90 min</h2>
            {moves.length === 0 ? (
              <p className="fine">Sin entradas, salidas ni descansos en este rato.</p>
            ) : (
              <ul className="moves">
                {moves.map((move) => (
                  <li key={move.key} className={`move move--${move.tone}`}>
                    <time>{formatTime(move.at)}</time>
                    <div>
                      <strong>{move.title}</strong>
                      <span>{move.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Horario del personal</h2>
            {roster ? (
              <p className="fine">
                {roster.members.length} empleados para el {formatOperationalDate(roster.operationalDate)}. Los avisos de
                descanso salen solos, aunque la app esté cerrada.
              </p>
            ) : staleRoster ? (
              <p className="fine">
                La foto guardada es del {formatOperationalDate(staleRoster.operationalDate)}. Carga la de hoy o úsala otra vez.
              </p>
            ) : (
              <p className="fine">Carga una vez la foto con Ley Silla y Break. Revisas lo leído, guardas y la app avisa a cada quien.</p>
            )}
            <label className="toggle">
              <span>Avisos de descansos</span>
              <input
                type="checkbox"
                checked={data.settings.breakAlerts}
                onChange={(event) => void patchSettings({ breakAlerts: event.target.checked })}
              />
            </label>
            {!data.settings.notificationsEnabled && (
              <p className="fine">Los avisos están apagados en Ajustes › Notificaciones.</p>
            )}
            <PhotoReader onRead={setDrafts} />
            <div className="row-actions">
              {staleRoster && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void setStaff({ ...staleRoster, operationalDate: today, importedAt: new Date().toISOString() })}
                >
                  Usar para hoy
                </button>
              )}
              {(roster ?? staleRoster) && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setDrafts((roster ?? staleRoster)!.members.map(draftFromMember))}
                >
                  Editar
                </button>
              )}
              {!roster && !staleRoster && (
                <button type="button" className="btn btn-ghost" onClick={() => setDrafts([emptyDraft()])}>
                  Capturar a mano
                </button>
              )}
              {(roster ?? staleRoster) && (
                <button type="button" className="btn btn-ghost" onClick={() => void setStaff(null)}>
                  Borrar
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function TimelineView({ timeline, now }: { timeline: Timeline; now: Date }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<Bar | null>(null)
  const span = (timeline.end - timeline.start) / 60_000
  const x = (ms: number) => ((ms - timeline.start) / 60_000) * PX_PER_MIN
  const nowX = now.getTime() >= timeline.start && now.getTime() <= timeline.end ? x(now.getTime()) : null
  const hours: number[] = []
  for (let at = timeline.start; at <= timeline.end; at += 3_600_000) hours.push(at)
  const quarters: number[] = []
  for (let at = timeline.start; at <= timeline.end; at += 900_000) quarters.push(at)

  useEffect(() => {
    const element = scroller.current
    if (!element || nowX == null) return
    element.scrollLeft = Math.max(0, nowX - 60)
    // Solo al abrir: después, quien supervisa desliza a su gusto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  let lastGroup = ''
  return (
    <>
      <div className="tl" ref={scroller}>
        <div className="tl__inner" style={{ width: LABEL_W + span * PX_PER_MIN }}>
          <div className="tl__row tl__row--hours">
            <div className="tl__label" />
            <div className="tl__track">
              {hours.map((at) => (
                <span key={at} className="tl__hour" style={{ left: x(at) }}>
                  {formatTime(new Date(at).toISOString()).replace(':00', '')}
                </span>
              ))}
              {nowX != null && (
                <span className="tl__nowtag" style={{ left: nowX }}>
                  {formatTime(now.toISOString()).slice(0, -3)}
                </span>
              )}
            </div>
          </div>
          {timeline.lanes.map((lane) => {
            const heading = lane.group !== lastGroup
            lastGroup = lane.group
            return (
              <div key={lane.key}>
                {heading && (
                  <div className="tl__row tl__row--group">
                    <div className="tl__label">{lane.group === 'salas' ? 'Salas' : 'Personal'}</div>
                  </div>
                )}
                <div className="tl__row">
                  <div className="tl__label">{lane.label}</div>
                  <div className="tl__track">
                    {quarters.map((at) => (
                      <span
                        key={at}
                        className={(at - timeline.start) % 3_600_000 === 0 ? 'tl__grid' : 'tl__grid tl__grid--minor'}
                        style={{ left: x(at) }}
                      />
                    ))}
                    {lane.bars.map((bar) => (
                      <button
                        key={bar.key}
                        type="button"
                        className={`tl__bar tl__bar--${bar.tone}`}
                        style={{ left: x(bar.start), width: Math.max(4, x(bar.end) - x(bar.start)) }}
                        aria-pressed={selected?.key === bar.key}
                        onClick={() => setSelected(bar)}
                      >
                        {bar.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          })}
          {nowX != null && <span className="tl__now" style={{ left: LABEL_W + nowX - 1 }} />}
        </div>
      </div>
      {selected && (
        <p className="tl__detail">
          <strong>{selected.detail}</strong>
          {selected.detail.startsWith('Sala') ? ` · ${selected.label}` : ''} ·{' '}
          {formatTime(new Date(selected.start).toISOString())} – {formatTime(new Date(selected.end).toISOString())}
        </p>
      )}
    </>
  )
}

function PhotoReader({ onRead }: { onRead: (drafts: StaffDraft[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function read(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const result = await StaffOcr.read({ base64: await photoBase64(file) })
      const drafts = draftsFromWords(result.words)
      if (drafts.length === 0) throw new Error('No encontré renglones con nombre y horas. Prueba con una foto más nítida.')
      onRead(drafts)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo leer la foto.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <label className="drop">
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(event) => {
            void read(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <strong>{busy ? 'Leyendo la foto…' : 'Cargar foto de horarios'}</strong>
        <span>Captura de pantalla o foto de la tabla de descansos</span>
      </label>
      {error && <p className="alert">{error}</p>}
    </>
  )
}

/** Reduce la foto antes de mandarla al lector: rápido y con la orientación correcta. */
async function photoBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No se pudo preparar la foto.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.92).split(',')[1] ?? ''
}

const FIELDS: { key: keyof StaffDraft; label: string }[] = [
  { key: 'entry', label: 'Entrada' },
  { key: 'exit', label: 'Salida' },
  { key: 'silla1Start', label: 'Ley Silla 1' },
  { key: 'silla1End', label: 'hasta' },
  { key: 'restStart', label: 'Break' },
  { key: 'restEnd', label: 'hasta' },
  { key: 'silla2Start', label: 'Ley Silla 2' },
  { key: 'silla2End', label: 'hasta' },
]

function StaffEditor({
  initial,
  onCancel,
  onSave,
}: {
  initial: StaffDraft[]
  onCancel: () => void
  onSave: (members: ReturnType<typeof membersFromDrafts>['members']) => Promise<void>
}) {
  const [drafts, setDrafts] = useState(initial)
  const [busy, setBusy] = useState(false)
  const { members, issues } = membersFromDrafts(drafts)
  const issueAt = new Map<number, DraftIssue>(issues.map((issue) => [issue.index, issue]))

  function patch(index: number, key: keyof StaffDraft, value: string) {
    setDrafts((current) => current.map((draft, at) => (at === index ? { ...draft, [key]: value } : draft)))
  }

  return (
    <section className="panel">
      <h2>Revisa el horario · {drafts.length} empleados</h2>
      <p className="fine">Corrige lo que se haya leído mal; las horas en ámbar se ven raras. Escríbelas como 8:20 AM y deja vacío un descanso que no aplique.</p>
      <div className="staff-list">
        {drafts.map((draft, index) => (
          <div key={index} className={`staff-card${issueAt.has(index) ? ' staff-card--issue' : ''}`}>
            <div className="staff-card__head">
              <input aria-label="Nombre" value={draft.name} placeholder="Nombre" onChange={(event) => patch(index, 'name', event.target.value)} />
              <button
                type="button"
                className="icon-btn icon-btn--small"
                aria-label="Quitar renglón"
                onClick={() => setDrafts((current) => current.filter((_, at) => at !== index))}
              >
                ×
              </button>
            </div>
            <input aria-label="Área" value={draft.area} placeholder="Área" onChange={(event) => patch(index, 'area', event.target.value)} />
            <div className="staff-card__times">
              {FIELDS.map((field) => (
                <label key={field.key}>
                  <span>{field.label}</span>
                  <input
                    inputMode="text"
                    className={looksMisread(draft[field.key]) ? 'suspect' : undefined}
                    value={draft[field.key]}
                    placeholder="--:-- AM"
                    onChange={(event) => patch(index, field.key, event.target.value)}
                  />
                </label>
              ))}
            </div>
            {issueAt.has(index) && <p className="staff-card__issue">{issueAt.get(index)!.message}</p>}
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-ghost" onClick={() => setDrafts((current) => [...current, emptyDraft()])}>
        Agregar empleado
      </button>
      <div className="row-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancelar
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || issues.length > 0 || members.length === 0}
          onClick={() => {
            setBusy(true)
            void onSave(members).finally(() => setBusy(false))
          }}
        >
          {issues.length > 0 ? `Faltan ${issues.length} por corregir` : 'Guardar horario'}
        </button>
      </div>
    </section>
  )
}
