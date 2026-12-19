import { layoutFor } from './play/keys.ts'

const KEY = 'orbiculus.settings'

export interface Settings {
  video: boolean
  volume: number
  speed: number
  offset: number
  line: number
  keys: Record<string, string[]>
  last?: { mark: string; version: string; stored?: number }
  skin?: number
  skins: { id: number; name: string; mark?: string }[]
  hitsounds: boolean
  muted: boolean
  offsets: Record<string, number>
}

const DEFAULTS: Settings = { video: true, volume: 0.7, speed: 8, offset: 0, line: 29, keys: {}, skins: [], hitsounds: true, muted: false, offsets: {} }

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export const settings = load()

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    return
  }
}

export function bindingFor(keys: number | string): string[] | undefined {
  const custom = settings.keys[keys]
  const base = layoutFor(keys)
  return custom && base && custom.length === base.length ? custom : base
}
