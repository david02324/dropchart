import { unzip, type Unzipped } from 'fflate'
import type { Chart, ChartSet } from './chart.ts'
import { parseOsu } from './formats/osu.ts'

const ARCHIVE = /\.(osz|zip)$/i
const OSU = /\.osu$/i

function extract(data: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(data, (error, files) => (error ? reject(error) : resolve(files)))
  })
}

export function collect(source: string, entries: Iterable<[string, Uint8Array]>): ChartSet {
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
  return { id: crypto.randomUUID(), source, charts, skipped, files }
}

export async function importBytes(name: string, data: Uint8Array): Promise<ChartSet> {
  if (ARCHIVE.test(name)) return collect(name, Object.entries(await extract(data)))
  if (OSU.test(name)) return collect(name, [[name, data]])
  throw new Error(`Unsupported file: ${name}`)
}
