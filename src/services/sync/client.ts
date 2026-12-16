import type { AppData } from '../../types'
import { collectMarks, mergeRemoteMarks, type Mark } from './marks'

export type SyncEnv = { url: string; key: string; enabled: boolean }

export function syncEnv(): SyncEnv {
  const url = String(import.meta.env.VITE_SYNC_URL ?? '').trim().replace(/\/$/, '')
  const key = String(import.meta.env.VITE_SYNC_KEY ?? '').trim()
  return { url, key, enabled: url !== '' && key !== '' }
}

export function pushBody(data: AppData): string {
  return JSON.stringify({ deviceId: data.deviceId, marks: collectMarks(data) })
}

/** Baja las marcas de los días guardados y sube las acciones locales. */
export async function exchangeMarks(
  data: AppData,
  env: SyncEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<{ data: AppData; ok: boolean }> {
  if (!env.enabled) return { data, ok: true }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { data, ok: false }
  const headers = { Authorization: `Bearer ${env.key}`, 'X-Device-Id': data.deviceId }
  try {
    let merged = data
    const dates = data.days.map((day) => day.operationalDate)
    if (dates.length > 0) {
      const got = await fetchImpl(`${env.url}/v1/marks?dates=${encodeURIComponent(dates.join(','))}`, { headers })
      if (!got.ok) return { data, ok: false }
      const payload = (await got.json()) as { marks?: Mark[] }
      merged = mergeRemoteMarks(data, payload.marks ?? [])
    }
    const sent = await fetchImpl(`${env.url}/v1/marks`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: pushBody(merged),
    })
    if (!sent.ok) return { data: merged, ok: false }
    const result = (await sent.json()) as { rejected?: string[] }
    return { data: merged, ok: (result.rejected?.length ?? 0) === 0 }
  } catch {
    return { data, ok: false }
  }
}
