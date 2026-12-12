import type { Chart, Note, SamplePoint, ScrollPoint } from '../chart.ts'

const MANIA = 3
const HOLD = 128
const EARLY_VERSION_OFFSET = 24
const DEFAULT_BEAT_LENGTH = 1000

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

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

function readScroll(lines: string[] | undefined, offset: number): ScrollPoint[] {
  const groups = new Map<number, { timing?: number; velocity?: number; kiai?: boolean; meter?: number; omit?: boolean }>()
  for (const line of lines ?? []) {
    const parts = line.split(',')
    const time = Number(parts[0]) + offset
    const beatLength = Number(parts[1])
    if (!Number.isFinite(time) || !Number.isFinite(beatLength)) continue
    const group = groups.get(time) ?? {}
    const uninherited = parts.length < 7 || parts[6].trim().startsWith('1')
    if (uninherited) {
      const meter = (parts[2] ?? '').trim()
      group.timing = clamp(beatLength, 6, 60000)
      group.meter = meter === '' || meter[0] === '0' ? 4 : Math.max(1, Math.trunc(Number(meter)) || 4)
      group.omit = (Number(parts[7]) & 8) === 8
    }
    else group.velocity = beatLength < 0 ? clamp(100 / -beatLength, 0.01, 10) : 1
    group.kiai = (Number(parts[7]) & 1) === 1
    groups.set(time, group)
  }
  const points: ScrollPoint[] = []
  let beatLength = DEFAULT_BEAT_LENGTH
  let velocity = 1
  let origin = 0
  for (const time of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(time)!
    if (group.timing !== undefined) {
      beatLength = group.timing
      velocity = 1
      origin = time
    }
    if (group.velocity !== undefined) velocity = group.velocity
    points.push({ time, beatLength, velocity, origin, kiai: group.kiai === true, meter: group.timing !== undefined ? group.meter : undefined, omit: group.timing !== undefined ? group.omit : undefined })
  }
  return points
}

function readSamples(lines: string[] | undefined, offset: number): SamplePoint[] {
  const points: SamplePoint[] = []
  for (const line of lines ?? []) {
    const parts = line.split(',')
    const time = Number(parts[0]) + offset
    if (!Number.isFinite(time)) continue
    points.push({ time, set: Number(parts[3]) || 0, index: Number(parts[4]) || 0, volume: Number.isFinite(Number(parts[5])) ? Number(parts[5]) : 100 })
  }
  return points.sort((a, b) => a.time - b.time)
}

function readBreaks(lines: string[] | undefined, offset: number): { start: number; end: number }[] {
  const breaks: { start: number; end: number }[] = []
  for (const line of lines ?? []) {
    const match = /^(?:2|Break),(-?[\d.]+),(-?[\d.]+)/.exec(line)
    if (!match) continue
    const start = Number(match[1]) + offset
    const end = Number(match[2]) + offset
    if (end > start) breaks.push({ start, end })
  }
  return breaks
}

function readNumber(pairs: Map<string, string>, key: string, fallback: number): number {
  const value = Number(pairs.get(key))
  return Number.isFinite(value) ? value : fallback
}

function readVideo(lines: string[] | undefined): { file: string; offset: number } | undefined {
  for (const line of lines ?? []) {
    const match = /^(?:Video|1),(-?[\d.]+),"?([^",]+)"?/.exec(line)
    if (match) return { file: match[2], offset: Number(match[1]) || 0 }
  }
  return undefined
}

export function parseOsu(text: string): Chart | null {
  const version = Number(/osu file format v(\d+)/.exec(text.slice(0, 200))?.[1] ?? 14)
  const offset = version < 5 ? EARLY_VERSION_OFFSET : 0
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
    const time = Number(parts[2]) + offset
    const type = Number(parts[3])
    if (!Number.isFinite(x) || !Number.isFinite(time)) continue
    const lane = Math.min(keys - 1, Math.max(0, Math.floor((x * keys) / 512)))
    const note: Note = { time, lane, index: notes.length }
    const extras = (parts[5] ?? '').split(':')
    if (type & HOLD) {
      const end = Number(extras.shift()) + offset
      if (Number.isFinite(end) && end > time) note.end = end
    }
    const sounds = Number(parts[4])
    if (sounds > 0) note.sounds = sounds
    if (Number(extras[0]) > 0) note.sampleSet = Number(extras[0])
    if (Number(extras[1]) > 0) note.additionSet = Number(extras[1])
    if (Number(extras[3]) > 0) note.volume = Number(extras[3])
    if (extras[4]) note.sampleFile = extras[4]
    notes.push(note)
  }
  if (notes.length === 0) return null
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane)

  const preview = Number(general.get('PreviewTime'))
  const video = readVideo(sections.get('Events'))
  return {
    format: 'osu',
    title: metadata.get('Title') ?? '',
    artist: metadata.get('Artist') ?? '',
    creator: metadata.get('Creator') ?? '',
    version: metadata.get('Version') ?? '',
    keys,
    audioFile: general.get('AudioFilename') ?? '',
    backgroundFile: readBackground(sections.get('Events')),
    videoFile: video?.file,
    videoOffset: video ? video.offset + offset : undefined,
    breaks: readBreaks(sections.get('Events'), offset),
    previewTime: Number.isFinite(preview) && preview >= 0 ? preview : undefined,
    od: clamp(readNumber(difficulty, 'OverallDifficulty', 5), 0, 10),
    hp: clamp(readNumber(difficulty, 'HPDrainRate', 5), 0, 10),
    scroll: readScroll(sections.get('TimingPoints'), offset),
    samples: readSamples(sections.get('TimingPoints'), offset),
    sampleSet: ['normal', 'soft', 'drum'].indexOf((general.get('SampleSet') ?? '').toLowerCase()) + 1 || 1,
    notes,
    duration: notes.reduce((max, n) => Math.max(max, n.end ?? n.time), 0),
  }
}
