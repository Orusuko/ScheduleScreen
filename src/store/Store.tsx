import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SyncQueue } from '../services/native/plugins'
import { syncNotifications } from '../services/notifications/scheduler'
import { capacitorFiles } from '../services/storage/capacitorFiles'
import { Repository, applySettings, touchClean } from '../services/storage/repository'
import { exchangeMarks, pushBody, syncEnv } from '../services/sync/client'
import { dayFromReport, planReimport } from '../services/storage/reimport'
import type { AppData, ParsedReport, Settings, ThemeChoice } from '../types'

export type SyncStatus = 'off' | 'synced' | 'offline'

type StoreValue = {
  data: AppData
  ready: boolean
  syncStatus: SyncStatus
  storageError: string | null
  patchSettings: (patch: Partial<Settings>) => Promise<void>
  toggleClean: (id: string) => Promise<void>
  commitImport: (report: ParsedReport, dropFuture: boolean) => Promise<void>
  finishIntro: () => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)
const repository = new Repository(capacitorFiles)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(syncEnv().enabled ? 'offline' : 'off')
  const [storageError, setStorageError] = useState<string | null>(null)
  const dataRef = useRef<AppData | null>(null)
  const syncing = useRef(false)
  dataRef.current = data

  const remember = useCallback(async (next: AppData) => {
    await repository.save(next)
    const saved = await repository.load()
    dataRef.current = saved
    setData(saved)
    await syncNotifications(saved)
    return saved
  }, [])

  const runSync = useCallback(async (source?: AppData) => {
    const env = syncEnv()
    const current = source ?? dataRef.current
    if (!env.enabled || !current || syncing.current) return
    syncing.current = true
    try {
      const result = await exchangeMarks(current, env)
      setSyncStatus(result.ok ? 'synced' : 'offline')
      const changed = JSON.stringify(result.data.days) !== JSON.stringify(current.days)
      const saved = changed ? await remember(result.data) : current
      if (Capacitor.isNativePlatform() && collectHasMarks(saved)) {
        await SyncQueue.enqueue({ url: env.url, key: env.key, body: pushBody(saved) }).catch(() => undefined)
      }
    } catch {
      setSyncStatus('offline')
    } finally {
      syncing.current = false
    }
  }, [remember])

  useEffect(() => {
    let cancelled = false
    repository
      .load()
      .then(async (loaded) => {
        if (cancelled) return
        dataRef.current = loaded
        setData(loaded)
        await syncNotifications(loaded)
        void runSync(loaded)
      })
      .catch((error: unknown) => {
        if (!cancelled) setStorageError(error instanceof Error ? error.message : 'No se pudieron leer los datos.')
      })
    return () => {
      cancelled = true
    }
  }, [runSync])

  useEffect(() => {
    if (!data) return
    const remove = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void syncNotifications(dataRef.current ?? data)
        void runSync()
      } else if (syncEnv().enabled && dataRef.current && Capacitor.isNativePlatform()) {
        void SyncQueue.enqueue({
          url: syncEnv().url,
          key: syncEnv().key,
          body: pushBody(dataRef.current),
        }).catch(() => undefined)
      }
    })
    return () => {
      void remove.then((handle) => handle.remove())
    }
  }, [data, runSync])

  useEffect(() => {
    if (!syncEnv().enabled) return
    const tick = () => {
      if (document.visibilityState === 'visible') void runSync()
    }
    const timer = window.setInterval(tick, 60_000)
    window.addEventListener('online', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [runSync])

  useEffect(() => {
    if (!data) return
    applyTheme(data.settings.theme)
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (data.settings.theme === 'system') applyTheme('system')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [data?.settings.theme])

  const value = useMemo<StoreValue | null>(() => {
    if (!data) return null
    return {
      data,
      ready: true,
      syncStatus,
      storageError,
      async patchSettings(patch) {
        await remember(applySettings(data, patch))
      },
      async toggleClean(id) {
        const at = new Date().toISOString()
        const days = data.days.map((day) => ({
          ...day,
          sessions: day.sessions.map((session) => (session.id === id ? touchClean(session, !session.clean, at) : session)),
        }))
        const saved = await remember({ ...data, days })
        await runSync(saved)
      },
      async commitImport(report, dropFuture) {
        const existing = data.days.find((day) => day.operationalDate === report.operationalDate)
        const plan = planReimport(existing?.sessions ?? [], report.sessions, report.generatedAt)
        const sessions = dropFuture ? plan.dropping : plan.keeping
        const day = dayFromReport(report, sessions, new Date().toISOString())
        const days = data.days.filter((entry) => entry.operationalDate !== report.operationalDate)
        const saved = await remember({ ...data, days: [...days, day] })
        await runSync(saved)
      },
      async finishIntro() {
        await remember({ ...data, permissionsIntroSeen: true })
      },
    }
  }, [data, remember, runSync, storageError, syncStatus])

  if (storageError && !data) {
    return (
      <main className="gate">
        <h1>No se pudieron abrir los datos</h1>
        <p>{storageError}</p>
      </main>
    )
  }
  if (!value) {
    return (
      <main className="gate">
        <p>Cargando el día…</p>
      </main>
    )
  }
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore fuera del proveedor')
  return value
}

function collectHasMarks(data: AppData): boolean {
  return data.days.some((day) => day.sessions.some((session) => session.cleanUpdatedAt))
}

function applyTheme(choice: ThemeChoice): void {
  const dark =
    choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  localStorage.setItem('ods-theme', choice)
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#111827' : '#F8FAFC')
  if (Capacitor.isNativePlatform()) {
    void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    void StatusBar.setBackgroundColor({ color: dark ? '#111827' : '#F8FAFC' })
  }
}
