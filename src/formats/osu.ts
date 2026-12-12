import type { Chart, Note } from '../chart.ts'

const MANIA = 3
const HOLD = 128

function readSections(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>()
  let current: string[] | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('//')) continue
    const header = /^\[(\w+)\]$/.exec(line)
    if (header) {
      current = []
      sections.set(header[1], current)
      continue
    }
    current?.push(line)
  }
  return sections
}

function readPairs(lines: string[] | undefined): Map<string, string> {
  const pairs = new Map<string, string>()
  for (const line of lines ?? []) {
    const at = line.indexOf(':')
    if (at > 0) pairs.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }
  return pairs
}

function readBackground(lines: string[] | undefined): string | undefined {
  for (const line of lines ?? []) {
    const match = /^0,0,"?([^",]+)"?/.exec(line)
    if (match) return match[1]
  }
  return undefined
}

export function parseOsu(text: string): Chart | null {
  const sections = readSections(text)
  const general = readPairs(sections.get('General'))
  if (Number(general.get('Mode') ?? 0) !== MANIA) return null

  const metadata = readPairs(sections.get('Metadata'))
  const difficulty = readPairs(sections.get('Difficulty'))
  const keys = Math.round(Number(difficulty.get('CircleSize')))
  if (!Number.isFinite(keys) || keys < 1) return null

  const notes: Note[] = []
  for (const line of sections.get('HitObjects') ?? []) {
    const parts = line.split(',')
    const x = Number(parts[0])
    const time = Number(parts[2])
    const type = Number(parts[3])
    if (!Number.isFinite(x) || !Number.isFinite(time)) continue
    const lane = Math.min(keys - 1, Math.max(0, Math.floor((x * keys) / 512)))
    const note: Note = { time, lane }
    if (type & HOLD) {
      const end = Number((parts[5] ?? '').split(':')[0])
      if (Number.isFinite(end) && end > time) note.end = end
    }
    notes.push(note)
  }
  if (notes.length === 0) return null
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane)

  const preview = Number(general.get('PreviewTime'))
  return {
    format: 'osu',
    title: metadata.get('Title') ?? '',
    artist: metadata.get('Artist') ?? '',
    creator: metadata.get('Creator') ?? '',
    version: metadata.get('Version') ?? '',
    keys,
    audioFile: general.get('AudioFilename') ?? '',
    backgroundFile: readBackground(sections.get('Events')),
    previewTime: Number.isFinite(preview) && preview >= 0 ? preview : undefined,
    notes,
    duration: notes.reduce((max, n) => Math.max(max, n.end ?? n.time), 0),
  }
}
