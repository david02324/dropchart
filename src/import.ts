import { unzip, zipSync, type Unzipped } from 'fflate'
import type { Chart, ChartSet } from './chart.ts'
import { parseOsu } from './formats/osu.ts'
import { parseSm } from './formats/sm.ts'

const ARCHIVE = /\.(osz|zip)$/i
const OSU = /\.osu$/i
const SM = /\.(sm|ssc)$/i

function extract(data: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(data, (error, files) => (error ? reject(error) : resolve(files)))
  })
}

function digest(bytes: Uint8Array): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 0x01000193)
    b = Math.imul(b + byte, 0x85ebca6b) ^ (b >>> 13)
  }
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, '0')
  return `${hex(a)}${hex(b)}${bytes.length.toString(16)}`
}

const AUDIO = /\.(ogg|mp3|wav|m4a|flac|opus)$/
const IMAGE = /\.(png|jpe?g|gif|bmp|webp)$/
const ART = [/(^|[^a-z])(bg|background)([^a-z]|$)/, /(^|[^a-z])(jk|jacket)([^a-z]|$)/, /(^|[^a-z])(bn|banner)([^a-z]|$)/, /./]

function settle(set: ChartSet) {
  const names = [...set.files.keys()].filter((name) => !name.includes('/'))
  const has = (name: string | undefined) => name !== undefined && set.files.has(name.replace(/\\/g, '/').toLowerCase())
  const images = names.filter((name) => IMAGE.test(name))
  for (const chart of set.charts) {
    if (!has(chart.audioFile)) chart.audioFile = names.find((name) => AUDIO.test(name)) ?? chart.audioFile
    if (has(chart.backgroundFile)) continue
    chart.backgroundFile = undefined
    for (const pattern of ART) {
      const found = images.find((name) => pattern.test(name))
      if (!found) continue
      chart.backgroundFile = found
      break
    }
  }
}

function collectSm(source: string, entries: [string, Uint8Array][]): ChartSet[] {
  const decoder = new TextDecoder('utf-8')
  const folders = new Map<string, [string, Uint8Array]>()
  for (const entry of entries) {
    const name = entry[0].replace(/\\/g, '/')
    if (!SM.test(name) || name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX')) continue
    const folder = name.slice(0, name.lastIndexOf('/') + 1)
    const before = folders.get(folder)
    if (!before || (/\.ssc$/i.test(name) && !/\.ssc$/i.test(before[0]))) folders.set(folder, [name, entry[1]])
  }
  const sets: ChartSet[] = []
  for (const [folder, [name, bytes]] of [...folders].sort((a, b) => a[0].localeCompare(b[0]))) {
    const parsed = parseSm(decoder.decode(bytes), /\.ssc$/i.test(name))
    if (parsed.charts.length === 0) continue
    const mark = digest(bytes)
    for (const chart of parsed.charts) chart.hash = `${mark}/${chart.hash}`
    const files = new Map<string, Uint8Array>()
    for (const [path, data] of entries) {
      const clean = path.replace(/\\/g, '/')
      if (clean.startsWith(folder) && !SM.test(clean) && !clean.endsWith('/')) files.set(clean.slice(folder.length).toLowerCase(), data)
    }
    const label = folder ? folder.slice(0, -1).split('/').pop()! : source
    const set: ChartSet = { id: crypto.randomUUID(), source: label, charts: parsed.charts, skipped: parsed.skipped, files, folder }
    settle(set)
    sets.push(set)
  }
  return sets
}

export function collect(source: string, entries: Iterable<[string, Uint8Array]>): ChartSet {
  const decoder = new TextDecoder('utf-8')
  const files = new Map<string, Uint8Array>()
  const charts: Chart[] = []
  let skipped = 0
  for (const [name, bytes] of entries) {
    if (OSU.test(name)) {
      const chart = parseOsu(decoder.decode(bytes))
      if (chart) {
        chart.hash = digest(bytes)
        charts.push(chart)
      }
      else skipped++
    } else {
      files.set(name.toLowerCase(), bytes)
    }
  }
  return { id: crypto.randomUUID(), source, charts, skipped, files }
}

function gather(name: string, entries: [string, Uint8Array][]): ChartSet[] {
  const sets = collectSm(name, entries)
  if (entries.some((entry) => OSU.test(entry[0]))) sets.unshift(collect(name, entries))
  return sets
}

export async function importBytes(name: string, data: Uint8Array): Promise<ChartSet[]> {
  if (ARCHIVE.test(name)) return gather(name, Object.entries(await extract(data)))
  if (OSU.test(name) || SM.test(name)) return gather(name, [[name, data]])
  throw new Error(`Unsupported file: ${name}`)
}

export function bundle(files: [string, Uint8Array][]): Uint8Array {
  const tree: Record<string, [Uint8Array, { level: 0 }]> = {}
  for (const [name, bytes] of files) tree[name] = [bytes, { level: 0 }]
  return zipSync(tree)
}
