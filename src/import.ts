import { unzip, type Unzipped } from 'fflate'
import type { Chart, ChartSet } from './chart.ts'
import { parseOsu } from './formats/osu.ts'

const VIDEO = /\.(avi|flv|mp4|mkv|mov|wmv|webm|m4v)$/i
const ARCHIVE = /\.(osz|zip)$/i
const OSU = /\.osu$/i

function extract(data: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(data, { filter: (file) => !VIDEO.test(file.name) }, (error, files) =>
      error ? reject(error) : resolve(files),
    )
  })
}

function collect(source: string, entries: Iterable<[string, Uint8Array]>): ChartSet {
  const decoder = new TextDecoder('utf-8')
  const files = new Map<string, Uint8Array>()
  const charts: Chart[] = []
  let skipped = 0
  for (const [name, bytes] of entries) {
    if (OSU.test(name)) {
      const chart = parseOsu(decoder.decode(bytes))
      if (chart) charts.push(chart)
      else skipped++
    } else {
      files.set(name.toLowerCase(), bytes)
    }
  }
  charts.sort((a, b) => a.keys - b.keys || a.notes.length - b.notes.length)
  return { id: crypto.randomUUID(), source, charts, skipped, files }
}

export async function importFile(file: File): Promise<ChartSet> {
  const data = new Uint8Array(await file.arrayBuffer())
  if (ARCHIVE.test(file.name)) return collect(file.name, Object.entries(await extract(data)))
  if (OSU.test(file.name)) return collect(file.name, [[file.name, data]])
  throw new Error(`Unsupported file: ${file.name}`)
}
