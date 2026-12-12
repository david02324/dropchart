// Simfile parsing and timing follow StepMania 5.1 (stepmania/stepmania, see THIRD_PARTY_NOTICES.md): MsdFile, NotesLoaderSM, NotesLoaderSSC, NoteDataUtil and TimingData.
import type { Chart, Note, ScrollPoint, TimingPiece } from '../chart.ts'

const ROWS_PER_BEAT = 48
const FAST_BPM_WARP = 9999999
const GLOBAL_OFFSET = 0.008
const SPLIT_TIMING = 0.7
const VIDEO = /\.(avi|mpg|mpeg|mp4|m4v|mov|flv|webm|mkv|wmv|ogv)$/i
const STYLES: Record<string, [number, string]> = {
  'dance-single': [4, ''],
  'dance-double': [8, 'Double '],
  'dance-solo': [6, 'Solo '],
  'dance-threepanel': [3, '3-Panel '],
}
const OWN = new Set(['BPMS', 'STOPS', 'DELAYS', 'WARPS', 'SCROLLS', 'FAKES', 'OFFSET'])
const DIFFICULTIES: Record<string, string> = {
  beginner: 'Novice',
  easy: 'Easy',
  basic: 'Easy',
  light: 'Easy',
  medium: 'Medium',
  another: 'Medium',
  trick: 'Medium',
  standard: 'Medium',
  difficult: 'Medium',
  hard: 'Hard',
  ssr: 'Hard',
  maniac: 'Hard',
  heavy: 'Hard',
  smaniac: 'Expert',
  challenge: 'Expert',
  expert: 'Expert',
  oni: 'Expert',
  edit: 'Edit',
}

type Pair = [number, number]

interface Segments {
  offset: number
  bpms: Pair[]
  stops: Pair[]
  delays: Pair[]
  warps: Pair[]
  scrolls: Pair[]
  fakes: Pair[]
}

function readMsd(text: string): string[][] {
  const values: string[][] = []
  let reading = false
  let current = ''
  let at = 0
  const length = text.length
  const close = () => values[values.length - 1].push(current)
  while (at < length) {
    const char = text[at]
    if (char === '/' && text[at + 1] === '/') {
      while (at < length && text[at] !== '\n') at++
      continue
    }
    if (reading && char === '#') {
      const line = current.slice(Math.max(current.lastIndexOf('\n'), current.lastIndexOf('\r')) + 1)
      if (line.trim() !== '') {
        current += char
        at++
        continue
      }
      current = current.slice(0, current.length - line.length).replace(/[\r\n\t ]+$/, '')
      close()
      current = ''
      reading = false
    }
    if (!reading && char === '#') {
      values.push([])
      reading = true
    }
    if (!reading) {
      at += char === '\\' ? 2 : 1
      continue
    }
    if (char === ':' || char === ';') close()
    if (char === '#' || char === ':') {
      at++
      current = ''
      continue
    }
    if (char === ';') {
      reading = false
      at++
      continue
    }
    if (char === '\\') at++
    if (at < length) current += text[at++]
  }
  if (reading) close()
  return values
}

function toRow(beat: number): number {
  return Math.round(beat * ROWS_PER_BEAT)
}

function readPairs(text: string): Pair[] {
  const pairs: Pair[] = []
  for (const part of text.split(',')) {
    const sides = part.split('=')
    if (sides.length !== 2) continue
    const beat = parseFloat(sides[0])
    const value = parseFloat(sides[1])
    if (Number.isFinite(beat) && Number.isFinite(value)) pairs.push([beat, value])
  }
  return pairs
}

function legacyTiming(bpmList: Pair[], stopList: Pair[], into: Segments) {
  const bpms = bpmList.filter((pair) => pair[1] !== 0).sort((a, b) => a[0] - b[0])
  const stops = stopList.filter((pair) => pair[1] !== 0).sort((a, b) => a[0] - b[0])
  let bpm = 0
  let previous = 0
  let warpStart = -1
  let before = 0
  let drift = 0
  let nextStop = 0
  let nextBpm = 0
  for (; nextStop < stops.length && stops[nextStop][0] < 0; nextStop++) into.offset -= stops[nextStop][1]
  for (; nextBpm < bpms.length && bpms[nextBpm][0] <= 0; nextBpm++) bpm = bpms[nextBpm][1]
  if (bpm === 0) {
    if (nextBpm === bpms.length) bpm = 60
    else bpm = bpms[nextBpm++][1]
  }
  if (bpm > 0 && bpm <= FAST_BPM_WARP) into.bpms.push([0, bpm])
  while (nextBpm < bpms.length || nextStop < stops.length) {
    const isBpm = nextStop === stops.length || (nextBpm < bpms.length && bpms[nextBpm][0] <= stops[nextStop][0])
    const change = isBpm ? bpms[nextBpm] : stops[nextStop]
    if (bpm <= FAST_BPM_WARP) {
      drift += ((change[0] - previous) * 60) / bpm
      if (warpStart >= 0 && bpm > 0 && drift > 0) {
        const end = change[0] - (drift * bpm) / 60
        into.warps.push([warpStart, end - warpStart])
        if (bpm !== before) into.bpms.push([warpStart, bpm])
        warpStart = -1
      }
    }
    previous = change[0]
    if (isBpm) {
      if (warpStart < 0 && (change[1] < 0 || change[1] > FAST_BPM_WARP)) {
        warpStart = change[0]
        before = bpm
        drift = 0
      } else if (warpStart < 0) into.bpms.push([change[0], change[1]])
      bpm = change[1]
      nextBpm++
    } else {
      if (warpStart < 0 && change[1] < 0) {
        warpStart = change[0]
        before = bpm
        drift = change[1]
      } else if (warpStart < 0) into.stops.push([change[0], change[1]])
      else {
        drift += change[1]
        if (change[1] > 0 && drift > 0) {
          into.warps.push([warpStart, change[0] - warpStart])
          into.stops.push([change[0], drift])
          if (bpm < 0 || bpm > FAST_BPM_WARP) {
            warpStart = change[0]
            drift = 0
          } else {
            if (bpm !== before) into.bpms.push([warpStart, bpm])
            warpStart = -1
          }
        }
      }
      nextStop++
    }
  }
  if (warpStart >= 0) {
    const end = bpm < 0 || bpm > FAST_BPM_WARP ? 99999999 : previous - (drift * bpm) / 60
    into.warps.push([warpStart, end - warpStart])
    if (bpm !== before) into.bpms.push([warpStart, bpm])
  }
}

interface Event {
  row: number
  value: number
}

function byRow(pairs: Pair[]): Event[] {
  const rows = new Map<number, number>()
  for (const [beat, value] of pairs) rows.set(toRow(beat), value)
  return [...rows].map(([row, value]) => ({ row, value })).sort((a, b) => a.row - b.row)
}

export class Timing {
  readonly pieces: TimingPiece[] = []
  private readonly warps: { row: number; beat: number; length: number }[]
  private readonly fakes: { row: number; beat: number; length: number }[]
  private readonly stopRows = new Set<number>()
  private readonly pauses: boolean
  readonly scrolls: Event[]

  constructor(segments: Segments) {
    const bpms = byRow(segments.bpms.filter((pair) => pair[1] > 0))
    if (bpms.length === 0) bpms.push({ row: 0, value: 60 })
    bpms[0].row = 0
    bpms.sort((a, b) => a.row - b.row)
    const stops = byRow(segments.stops.filter((pair) => pair[1] > 0))
    const delays = byRow(segments.delays.filter((pair) => pair[1] > 0))
    const warps = byRow(segments.warps.filter((pair) => pair[1] > 0))
    this.warps = warps.map((warp) => ({ row: warp.row, beat: warp.row / ROWS_PER_BEAT, length: warp.value }))
    this.fakes = byRow(segments.fakes.filter((pair) => pair[1] > 0)).map((fake) => ({ row: fake.row, beat: fake.row / ROWS_PER_BEAT, length: fake.value }))
    this.scrolls = byRow(segments.scrolls)
    if (this.scrolls.length === 0 || this.scrolls[0].row > 0) this.scrolls.unshift({ row: 0, value: 1 })
    for (const stop of stops) this.stopRows.add(stop.row)
    for (const delay of delays) this.stopRows.add(delay.row)
    this.pauses = stops.length > 0 || delays.length > 0

    let bpmAt = 0
    let stopAt = 0
    let delayAt = 0
    let warpAt = 0
    let warping = false
    let destination = -Infinity
    let lastRow = 0
    let lastTime = -segments.offset
    let bps = bpms[0].value / 60
    let piece: TimingPiece | undefined
    for (;;) {
      let row = Infinity
      let type = ''
      if (warping && toRow(destination) < row) {
        row = toRow(destination)
        type = 'arrive'
      }
      if (bpmAt < bpms.length && bpms[bpmAt].row < row) {
        row = bpms[bpmAt].row
        type = 'bpm'
      }
      if (delayAt < delays.length && delays[delayAt].row < row) {
        row = delays[delayAt].row
        type = 'delay'
      }
      if (stopAt < stops.length && stops[stopAt].row < row) {
        row = stops[stopAt].row
        type = 'stop'
      }
      if (warpAt < warps.length && warps[warpAt].row < row) {
        row = warps[warpAt].row
        type = 'warp'
      }
      if (type === '') break
      lastTime += warping ? 0 : (row - lastRow) / ROWS_PER_BEAT / bps
      if (!piece || piece.row !== row) {
        piece = { row, arrive: lastTime, time: lastTime, after: lastTime, bps, warping }
        this.pieces.push(piece)
      }
      const reached = lastTime
      if (type === 'arrive') warping = false
      else if (type === 'bpm') bps = bpms[bpmAt++].value / 60
      else if (type === 'delay') lastTime += delays[delayAt++].value
      else if (type === 'stop') lastTime += stops[stopAt++].value
      else {
        warping = true
        destination = Math.max(destination, warps[warpAt].row / ROWS_PER_BEAT + warps[warpAt].value)
        warpAt++
      }
      if (type === 'delay') piece.time = lastTime
      else if (type === 'arrive' || type === 'bpm') piece.time = reached
      piece.after = lastTime
      piece.bps = bps
      piece.warping = warping
      lastRow = row
    }
  }

  private pieceAt(row: number): TimingPiece {
    const pieces = this.pieces
    let low = 0
    let high = pieces.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (pieces[middle].row <= row) low = middle
      else high = middle - 1
    }
    return pieces[low]
  }

  arrival(row: number): number {
    const piece = this.pieceAt(row)
    if (piece.row === row) return piece.arrive
    return this.seconds(row)
  }

  seconds(row: number): number {
    const piece = this.pieceAt(row)
    if (piece.row === row) return piece.time
    if (row < piece.row) return piece.arrive + (row - piece.row) / ROWS_PER_BEAT / piece.bps
    return piece.after + (piece.warping ? 0 : (row - piece.row) / ROWS_PER_BEAT / piece.bps)
  }

  leaving(row: number): number {
    const piece = this.pieceAt(row)
    if (piece.row === row) return piece.after
    return this.seconds(row)
  }

  bpsAt(row: number): number {
    return this.pieceAt(row).bps
  }

  private within(list: { row: number; beat: number; length: number }[], row: number): boolean {
    let found: { row: number; beat: number; length: number } | undefined
    for (const item of list) {
      if (item.row > row) break
      found = item
    }
    if (!found) return false
    const beat = row / ROWS_PER_BEAT
    return found.beat <= beat && beat < found.beat + found.length
  }

  warped(row: number): boolean {
    if (!this.within(this.warps, row)) return false
    if (!this.pauses) return true
    return !this.stopRows.has(row)
  }

  faked(row: number): boolean {
    return this.within(this.fakes, row)
  }

  scrollPoints(): ScrollPoint[] {
    const rows = new Set<number>()
    for (const piece of this.pieces) rows.add(piece.row)
    for (const scroll of this.scrolls) rows.add(scroll.row)
    const points: ScrollPoint[] = []
    let scrollAt = 0
    for (const row of [...rows].sort((a, b) => a - b)) {
      while (scrollAt + 1 < this.scrolls.length && this.scrolls[scrollAt + 1].row <= row) scrollAt++
      const ratio = this.scrolls[scrollAt].row <= row ? this.scrolls[scrollAt].value : 1
      const piece = this.pieceAt(row)
      const beatLength = 60000 / (piece.bps * 60)
      const arrive = (this.arrival(row) + GLOBAL_OFFSET) * 1000
      const after = (this.leaving(row) + GLOBAL_OFFSET) * 1000
      const origin = after - (row / ROWS_PER_BEAT) * beatLength
      if (after > arrive) points.push({ time: arrive, beatLength, velocity: 0, origin: arrive - (row / ROWS_PER_BEAT) * beatLength, kiai: false })
      points.push({ time: after, beatLength, velocity: piece.row === row && piece.warping ? 0 : ratio, origin, kiai: false })
    }
    return points
  }
}

export function beatAt(pieces: TimingPiece[], seconds: number): number {
  let low = 0
  let high = pieces.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (pieces[middle].arrive <= seconds) low = middle
    else high = middle - 1
  }
  const piece = pieces[low]
  if (seconds < piece.arrive) return piece.row / ROWS_PER_BEAT + (seconds - piece.arrive) * piece.bps
  if (seconds < piece.after || piece.warping) return piece.row / ROWS_PER_BEAT
  return piece.row / ROWS_PER_BEAT + (seconds - piece.after) * piece.bps
}

interface Steps {
  type: string
  description: string
  chartName: string
  difficulty: string
  meter: string
  credit: string
  data: string
  timing?: Segments
}

function emptySegments(): Segments {
  return { offset: 0, bpms: [], stops: [], delays: [], warps: [], scrolls: [], fakes: [] }
}

function readNotes(data: string, keys: number, timing: Timing): Note[] {
  const cleaned = data.replace(/\/\/[^\n]*/g, '')
  const heads = new Map<number, Note>()
  const notes: Note[] = []
  const measures = cleaned.split(',').filter((measure) => measure.trim() !== '')
  measures.forEach((measure, m) => {
    const lines = measure
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    lines.forEach((line, l) => {
      const row = toRow((m + l / lines.length) * 4)
      let at = 0
      for (let lane = 0; lane < keys && at < line.length; lane++) {
        const char = line[at++]
        if (line[at] === '[') {
          while (at < line.length && line[at++] !== ']') continue
        }
        if (char === '3') {
          const head = heads.get(lane)
          if (head && head.row! < row) {
            head.endRow = row
            heads.delete(lane)
          }
          continue
        }
        if (char !== '1' && char !== '2' && char !== '4' && char !== 'M' && char !== 'L' && char !== 'F') continue
        const note: Note = { time: 0, lane, row }
        if (char === 'M') note.kind = 'mine'
        else if (char === 'L') note.kind = 'lift'
        else if (char === 'F') note.kind = 'fake'
        else if (char === '4') note.kind = 'roll'
        if (char === '2' || char === '4') {
          const open = heads.get(lane)
          if (open) notes.splice(notes.indexOf(open), 1)
          heads.set(lane, note)
        }
        notes.push(note)
      }
    })
  })
  for (const open of heads.values()) notes.splice(notes.indexOf(open), 1)
  const kept: Note[] = []
  for (const note of notes) {
    const row = note.row!
    if (timing.warped(row)) continue
    if (timing.faked(row)) {
      if (note.kind === 'mine') continue
      note.kind = 'fake'
    }
    note.time = (timing.seconds(row) + GLOBAL_OFFSET) * 1000
    if (note.endRow !== undefined) note.end = (timing.seconds(note.endRow) + GLOBAL_OFFSET) * 1000
    kept.push(note)
  }
  kept.forEach((note, index) => (note.index = index))
  return kept.sort((a, b) => a.row! - b.row! || a.lane - b.lane)
}

function readVideo(changes: string[], timing: Timing): { file: string; offset: number } | undefined {
  for (const text of changes) {
    for (const change of text.replace(/[\r\n]/g, '').split(',')) {
      const parts = change.split('=')
      if (parts.length < 2 || !VIDEO.test(parts[1].trim())) continue
      const beat = parseFloat(parts[0])
      if (!Number.isFinite(beat)) continue
      return { file: parts[1].trim(), offset: (timing.seconds(toRow(beat)) + GLOBAL_OFFSET) * 1000 }
    }
  }
  return undefined
}

export function parseSm(text: string, ssc: boolean): { charts: Chart[]; skipped: number } {
  const song = emptySegments()
  const tags = new Map<string, string>()
  const legacyBpms: Pair[] = []
  const legacyStops: Pair[] = []
  const changes: string[] = []
  const all: Steps[] = []
  let version = 0
  let steps: Steps | undefined
  for (const params of readMsd(text.replace(/^﻿/, ''))) {
    const name = (params[0] ?? '').trim().toUpperCase()
    const value = params[1] ?? ''
    if (name === 'VERSION') version = parseFloat(value) || 0
    if (name === 'NOTEDATA') {
      steps = { type: '', description: '', chartName: '', difficulty: '', meter: '', credit: '', data: '' }
      all.push(steps)
      continue
    }
    if (name === 'NOTES' || name === 'NOTES2') {
      if (ssc && steps) {
        steps.data = value
        steps = undefined
      } else if (params.length >= 7) {
        all.push({ type: params[1], description: params[2], chartName: '', difficulty: params[3], meter: params[4], credit: '', data: params[6] })
      }
      continue
    }
    if (steps) {
      if (name === 'STEPSTYPE') steps.type = value
      else if (name === 'DESCRIPTION') steps.description = value
      else if (name === 'CHARTNAME') steps.chartName = value
      else if (name === 'DIFFICULTY') steps.difficulty = value
      else if (name === 'METER') steps.meter = value
      else if (name === 'CREDIT') steps.credit = value
      else if (version >= SPLIT_TIMING && OWN.has(name)) {
        const own = (steps.timing ??= emptySegments())
        if (name === 'BPMS') own.bpms.push(...readPairs(value).filter((pair) => pair[0] >= 0))
        else if (name === 'STOPS') own.stops.push(...readPairs(value).filter((pair) => pair[0] >= 0))
        else if (name === 'DELAYS') own.delays.push(...readPairs(value))
        else if (name === 'WARPS') own.warps.push(...readPairs(value))
        else if (name === 'SCROLLS') own.scrolls.push(...readPairs(value))
        else if (name === 'FAKES') own.fakes.push(...readPairs(value))
        else if (name === 'OFFSET') own.offset = parseFloat(value) || 0
      }
      continue
    }
    if (name === 'OFFSET') song.offset = parseFloat(value) || 0
    else if (name === 'BPMS') {
      if (ssc) song.bpms.push(...readPairs(value).filter((pair) => pair[0] >= 0))
      else legacyBpms.push(...readPairs(value))
    } else if (name === 'STOPS' || name === 'FREEZES') {
      if (ssc) song.stops.push(...readPairs(value).filter((pair) => pair[0] >= 0))
      else legacyStops.push(...readPairs(value))
    } else if (name === 'DELAYS') song.delays.push(...readPairs(value))
    else if (name === 'WARPS' && ssc) {
      for (const [beat, to] of readPairs(value)) song.warps.push([beat, version < SPLIT_TIMING && to > beat ? to - beat : to])
    } else if (name === 'SCROLLS' && ssc) song.scrolls.push(...readPairs(value))
    else if (name === 'FAKES' && ssc) song.fakes.push(...readPairs(value))
    else if (name.startsWith('BGCHANGES') || name === 'ANIMATIONS') changes.push(params.slice(1).join(':'))
    else if (!tags.has(name)) tags.set(name, value.trim())
  }
  if (!ssc) legacyTiming(legacyBpms, legacyStops, song)

  const songTiming = new Timing(song)
  const title = [tags.get('TITLE'), tags.get('SUBTITLE')].filter(Boolean).join(' ')
  const preview = parseFloat(tags.get('SAMPLESTART') ?? '')
  const video = readVideo(changes, songTiming)
  const charts: Chart[] = []
  let skipped = 0
  all.forEach((item, at) => {
    const type = item.type.trim().toLowerCase()
    const style = STYLES[type]
    if (!style) {
      skipped++
      return
    }
    const own = item.timing
    const timing = own && [own.bpms, own.stops, own.delays, own.warps, own.scrolls, own.fakes].some((list) => list.length > 0) ? new Timing(own) : songTiming
    const notes = readNotes(item.data, style[0], timing)
    if (!notes.some((note) => note.kind !== 'mine' && note.kind !== 'fake')) return
    const difficulty = DIFFICULTIES[item.difficulty.trim().toLowerCase()] ?? 'Edit'
    const description = item.description.trim()
    const expert = difficulty === 'Hard' && /^(smaniac|challenge)$/i.test(description)
    const label = expert ? 'Expert' : difficulty
    const named = item.chartName.trim() || (label === 'Edit' ? description : '')
    const level = Math.trunc(Number(item.meter.trim() || '1')) || 0
    charts.push({
      format: 'sm',
      title,
      artist: tags.get('ARTIST') ?? '',
      creator: item.credit.trim() || tags.get('CREDIT') || (label === 'Edit' ? '' : description),
      version: `${style[1]}${label}${named ? ` ${named}` : ''}`,
      keys: style[0],
      audioFile: tags.get('MUSIC') ?? '',
      backgroundFile: tags.get('BACKGROUND') || tags.get('JACKET') || tags.get('BANNER') || undefined,
      videoFile: video?.file,
      videoOffset: video?.offset,
      previewTime: Number.isFinite(preview) && preview >= 0 ? preview * 1000 : undefined,
      od: 0,
      hp: 0,
      scroll: timing.scrollPoints(),
      notes,
      duration: notes.reduce((max, note) => Math.max(max, note.end ?? note.time), 0),
      level,
      timing: timing.pieces.map((piece) => ({ ...piece, arrive: piece.arrive + GLOBAL_OFFSET, time: piece.time + GLOBAL_OFFSET, after: piece.after + GLOBAL_OFFSET })),
      hash: `${at}/${type}/${item.difficulty.trim().toLowerCase()}`,
    })
  })
  return { charts, skipped }
}
