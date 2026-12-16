import { DateTime } from 'luxon'
import { useState } from 'react'
import { useNow } from '../hooks/useNow'
import { helpLabel, buildDashboard, type RoomBar } from '../services/schedule/dashboard'
import { syncEnv } from '../services/sync/client'
import { useStore } from '../store/Store'
import { currentOperationalDate, formatOperationalDate, formatTime, ZONE } from '../utils/time'

export function DashboardScreen() {
  const { data, syncStatus } = useStore()
  const now = useNow()
  const [selected, setSelected] = useState<RoomBar | null>(null)
  const operationalDate = currentOperationalDate(now)
  const day = data.days.find((entry) => entry.operationalDate === operationalDate) ?? null
  const board = day ? buildDashboard(day.sessions, now) : null
  const configured = syncEnv().enabled

  return (
    <div className="screen">
      <header className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="fine">{formatOperationalDate(operationalDate)}</p>
        </div>
      </header>

      <div className="dash-pills">
        {board ? <span className={board.helpRooms > 0 ? 'pill pill--help' : 'pill'}>{helpLabel(board.helpRooms)}</span> : null}
        {configured ? (
          <span className={syncStatus === 'synced' ? 'pill pill--ok' : 'pill pill--wait'}>
            {syncStatus === 'synced' ? 'Al día' : 'Sin conexión'}
          </span>
        ) : null}
      </div>

      <div className="legend" aria-hidden="true">
        <span><i className="swatch swatch--en-curso" />En curso</span>
        <span><i className="swatch swatch--sin-limpiar" />Sin limpiar</span>
        <span><i className="swatch swatch--limpia" />Limpia</span>
        <span><i className="swatch swatch--por-empezar" />Por empezar</span>
      </div>

      {!board ? (
        <div className="empty">
          <h1>Sin funciones para este día</h1>
          <p>Importa el PDF de Vista en Inicio. El Dashboard no arma salas solo con las marcas guardadas.</p>
        </div>
      ) : (
        <Timeline board={board} now={now.getTime()} onSelect={setSelected} />
      )}

      {selected ? (
        <div className="modal" role="presentation" onClick={() => setSelected(null)}>
          <div className="modal__card" role="dialog" aria-labelledby="bar-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="bar-title">Sala {selected.screen}</h2>
            <p>{selected.title}</p>
            <p className="fine">
              Película {formatTime(selected.feature)} · Sale {formatTime(selected.finish)}
            </p>
            <p className={`state state--${selected.tone}`}>{selected.label}</p>
            <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>
              Cerrar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Timeline({
  board,
  now,
  onSelect,
}: {
  board: NonNullable<ReturnType<typeof buildDashboard>>
  now: number
  onSelect: (bar: RoomBar) => void
}) {
  const span = Math.max(1, board.axisEnd - board.axisStart)
  const hours = hourTicks(board.axisStart, board.axisEnd)
  const width = Math.max(320, hours.length * 76)
  const nowLeft = ((now - board.axisStart) / span) * 100
  const showNow = now >= board.axisStart && now <= board.axisEnd

  return (
    <div className="timeline" role="list" aria-label="Salas del día">
      <div className="timeline__scroll">
        <div className="timeline__canvas" style={{ width }}>
          <div className="timeline__hours">
            {hours.map((tick) => (
              <span key={tick.ms} style={{ left: `${((tick.ms - board.axisStart) / span) * 100}%` }}>
                {tick.label}
              </span>
            ))}
          </div>
          {board.rows.map((row) => (
            <div className="timeline__row" key={row.screen} role="listitem">
              <div className="timeline__sala">Sala {row.screen}</div>
              <div className="timeline__track">
                {showNow ? <div className="timeline__now" style={{ left: `${nowLeft}%` }} /> : null}
                {row.bars.map((bar) => {
                  const left = ((Date.parse(bar.feature) - board.axisStart) / span) * 100
                  const size = Math.max(2.2, ((Date.parse(bar.finish) - Date.parse(bar.feature)) / span) * 100)
                  return (
                    <button
                      key={bar.id}
                      type="button"
                      className={`bar bar--${bar.tone}`}
                      style={{ left: `${left}%`, width: `${size}%` }}
                      aria-label={`Sala ${bar.screen}, ${bar.title}, ${bar.label}`}
                      onClick={() => onSelect(bar)}
                    >
                      {bar.tone === 'ayuda' ? 'Ayuda' : ''}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function hourTicks(start: number, end: number): { ms: number; label: string }[] {
  const ticks: { ms: number; label: string }[] = []
  let cursor = DateTime.fromMillis(start, { zone: ZONE }).startOf('hour')
  if (cursor.toMillis() < start) cursor = cursor.plus({ hours: 1 })
  while (cursor.toMillis() <= end) {
    const label = cursor.hour % 12 === 0 ? '12' : String(cursor.hour % 12)
    ticks.push({ ms: cursor.toMillis(), label })
    cursor = cursor.plus({ hours: 1 })
  }
  return ticks
}
