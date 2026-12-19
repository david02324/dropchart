import type { Chart, ChartSet } from './chart.ts'
import { run } from './library.ts'

const STORE = 'meta'

export const CACHE = 1

export interface Outline {
  folder?: string
  source: string
  skipped: number
  charts: Chart[]
}

export interface Listing {
  id: number
  version: number
  name: string
  size: number
  sets: Outline[]
}

export async function listings(): Promise<Listing[]> {
  try {
    return ((await run(STORE, 'readonly', (store) => store.getAll())) as Listing[]).filter((listing) => listing.version === CACHE)
  } catch {
    return []
  }
}

export function remember(listing: Listing) {
  void run(STORE, 'readwrite', (store) => store.put(listing)).catch(() => undefined)
}

export function forget(id: number) {
  void run(STORE, 'readwrite', (store) => store.delete(id)).catch(() => undefined)
}

export function revive(listing: Listing): ChartSet[] {
  const origin = `${listing.name}/${listing.size}`
  return listing.sets.map((outline) => ({
    id: crypto.randomUUID(),
    source: outline.source,
    charts: outline.charts,
    skipped: outline.skipped,
    files: new Map(),
    folder: outline.folder,
    stored: listing.id,
    origin,
    mark: outline.folder ? `${origin}#${outline.folder}` : origin,
    lite: true,
  }))
}
