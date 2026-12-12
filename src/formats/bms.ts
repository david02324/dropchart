import type { Chart, Note, ScrollPoint } from '../chart.ts'

const DIFFICULTY = ['', 'Beginner', 'Normal', 'Hyper', 'Another', 'Insane']
const RANKS = [25, 50, 75, 100, 125]
const DEFAULT_BPM = 130
const TAIL = /^(.*\S)\s*([[(（【<〜~-].*[\])）】>〜~-])$/

interface Raw {
  measure: number
  channel: string
  data: string
}

interface Segment {
  beat: number
  time: number
  bpm: number
  from?: number
}

export function parseBms(text: string, fallback: string, pick: (count: number) => number = (count) => Math.floor(Math.random() * count) + 1): Chart | null {
  const head = new Map<string, string>()
  const wavs = new Map<number, string>()
  const bmps = new Map<number, string>()
  const tempos = new Map<number, number>()
  const stops = new Map<number, number>()
  const lengths = new Map<number, number>()
  const raws: Raw[] = []
  let random = false
  const open: boolean[] = []
  const rolled: number[] = []
  let last = 0

  for (const row of text.split(/\r?\n/)) {
    const line = row.trim()
    if (!line.startsWith('#')) continue
    const upper = line.toUpperCase()
    if (upper.startsWith('#RANDOM')) {
      const count = Number(line.slice(7).trim())
      if (count > 0) rolled.push(pick(count))
      random = true
      continue
    }
    if (upper.startsWith('#ENDRANDOM')) {
      rolled.pop()
      continue
    }
    if (upper.startsWith('#IF')) {
      open.push(rolled.length > 0 && Number(line.slice(3).trim()) === rolled[rolled.length - 1])
      continue
    }
    if (upper.startsWith('#ELSEIF')) {
      if (open.length) open[open.length - 1] = false
      continue
    }
    if (upper.startsWith('#ELSE')) {
      if (open.length) open[open.length - 1] = !open[open.length - 1]
      continue
    }
    if (upper.startsWith('#ENDIF') || upper.startsWith('#END IF')) {
      open.pop()
      continue
    }
    if (open.includes(false)) continue
    const channel = /^#(\d{3})([0-9A-Z]{2}):(.*)$/i.exec(line)
    if (channel) {
      const measure = Number(channel[1])
      const name = channel[2].toUpperCase()
      const data = channel[3].trim()
      if (name === '02') lengths.set(measure, Number(data) > 0 ? Number(data) : 1)
      else raws.push({ measure, channel: name, data })
      last = Math.max(last, measure)
      continue
    }
    const defined = /^#(WAV|BMP|BPM|STOP)([0-9A-Z]{2})\s+(.+)$/i.exec(line)
    if (defined) {
      const id = parseInt(defined[2], 36)
      const kind = defined[1].toUpperCase()
      const value = defined[3].trim()
      if (kind === 'WAV') wavs.set(id, value)
      else if (kind === 'BMP') bmps.set(id, value)
      else if (kind === 'BPM') tempos.set(id, Number(value))
      else stops.set(id, Number(value))
      continue
    }
    const tag = /^#([A-Z]+)\s+(.*)$/i.exec(line)
    if (tag) head.set(tag[1].toUpperCase(), tag[2].trim())
  }

  const starts: number[] = [0]
  for (let measure = 0; measure <= last + 1; measure++) starts.push(starts[measure] + (lengths.get(measure) ?? 1) * 4)

  interface Item {
    beat: number
    channel: string
    id: number
    order: number
  }
  const items: Item[] = []
  let order = 0
  for (const raw of raws) {
    const count = Math.floor(raw.data.length / 2)
    for (let at = 0; at < count; at++) {
      const pair = raw.data.slice(at * 2, at * 2 + 2)
      const id = parseInt(pair, raw.channel === '03' ? 16 : 36)
      if (!id) continue
      items.push({ beat: starts[raw.measure] + (at / count) * (lengths.get(raw.measure) ?? 1) * 4, channel: raw.channel, id, order: order++ })
    }
  }
  items.sort((a, b) => a.beat - b.beat || a.order - b.order)
  if (items.some((item) => /^[26E][1-9]$/.test(item.channel))) return null

  const first = Number(head.get('BPM')) > 0 ? Number(head.get('BPM')) : DEFAULT_BPM
  const segments: Segment[] = [{ beat: 0, time: 0, bpm: first }]
  const marks = items.filter((item) => item.channel === '03' || item.channel === '08' || item.channel === '09')
  marks.sort((a, b) => a.beat - b.beat || Number(a.channel === '09') - Number(b.channel === '09'))
  for (const mark of marks) {
    const before = segments[segments.length - 1]
    const time = before.time + ((mark.beat - before.beat) * 60000) / before.bpm
    if (mark.channel === '09') {
      const length = stops.get(mark.id) ?? 0
      if (length > 0) segments.push({ beat: mark.beat, time: time + ((length / 48) * 60000) / before.bpm, bpm: before.bpm, from: time })
      continue
    }
    const bpm = mark.channel === '03' ? mark.id : (tempos.get(mark.id) ?? 0)
    if (bpm > 0) segments.push({ beat: mark.beat, time, bpm })
  }
  const timeOf = (beat: number): number => {
    let at = 0
    while (at + 1 < segments.length && segments[at + 1].beat < beat) at++
    return segments[at].time + ((beat - segments[at].beat) * 60000) / segments[at].bpm
  }

  const sounds: string[] = []
  const slots = new Map<number, number>()
  const soundOf = (id: number): number | undefined => {
    const file = wavs.get(id)
    if (file === undefined) return undefined
    if (!slots.has(id)) slots.set(id, sounds.push(file) - 1)
    return slots.get(id)
  }

  const lnobj = parseInt(head.get('LNOBJ') ?? '', 36) || 0
  const laneOf = (digit: string): number => (digit === '6' ? 0 : digit === '8' ? 6 : digit === '9' ? 7 : digit === '7' ? -1 : Number(digit))
  const notes: Note[] = []
  const recent: (Note | undefined)[] = []
  const held: (Note | undefined)[] = []
  const bgm: { time: number; sound: number }[] = []
  const bga: { time: number; layer: number; file: string }[] = []
  let wide = false
  for (const item of items) {
    const time = timeOf(item.beat)
    const kind = item.channel[0]
    if (item.channel === '01') {
      const sound = soundOf(item.id)
      if (sound !== undefined) bgm.push({ time, sound })
      continue
    }
    if (item.channel === '04' || item.channel === '07' || item.channel === '06') {
      const file = bmps.get(item.id)
      if (file) bga.push({ time, layer: item.channel === '04' ? 0 : item.channel === '07' ? 1 : 2, file })
      continue
    }
    if (!/^[15D][1-9]$/.test(item.channel)) continue
    const lane = laneOf(item.channel[1])
    if (lane < 0) continue
    if (lane > 5) wide = true
    if (kind === 'D') {
      notes.push({ time, lane, kind: 'mine', damage: item.id })
      continue
    }
    if (kind === '5') {
      const head = held[lane]
      if (head) {
        if (time > head.time) head.end = time
        held[lane] = undefined
      } else {
        const note: Note = { time, lane, sound: soundOf(item.id) }
        notes.push(note)
        held[lane] = note
        recent[lane] = undefined
      }
      continue
    }
    if (lnobj && item.id === lnobj) {
      const head = recent[lane]
      if (head && time > head.time) head.end = time
      recent[lane] = undefined
      continue
    }
    const note: Note = { time, lane, sound: soundOf(item.id) }
    notes.push(note)
    recent[lane] = note
  }
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane)
  notes.forEach((note, index) => (note.index = index))
  if (!notes.some((note) => note.kind !== 'mine')) return null

  const scroll: ScrollPoint[] = []
  for (const segment of segments) {
    const beatLength = 60000 / segment.bpm
    const origin = segment.time - segment.beat * beatLength
    if (segment.from !== undefined) scroll.push({ time: segment.from, beatLength, velocity: 0, origin: segment.from - segment.beat * beatLength, kiai: false })
    scroll.push({ time: segment.time, beatLength, velocity: 1, origin, kiai: false })
  }

  let title = head.get('TITLE') ?? ''
  let subtitle = head.get('SUBTITLE') ?? ''
  const tail = subtitle ? null : TAIL.exec(title)
  if (tail) {
    title = tail[1]
    subtitle = tail[2]
  }
  const level = Number(head.get('PLAYLEVEL')) || 0
  const named = DIFFICULTY[Number(head.get('DIFFICULTY'))] ?? ''
  const exRank = Number(head.get('DEFEXRANK'))
  const total = Number(head.get('TOTAL'))
  const background = head.get('STAGEFILE') || head.get('BACKBMP') || head.get('BANNER')
  const duration = notes.reduce((max, note) => Math.max(max, note.end ?? note.time), 0)

  return {
    format: 'bms',
    title,
    artist: [head.get('ARTIST'), head.get('SUBARTIST')].filter(Boolean).join(' / '),
    creator: '',
    version: subtitle.replace(/^[[(（【<〜~-]\s*|\s*[\])）】>〜~-]$/g, '') || named || fallback,
    keys: wide ? 8 : 6,
    scratch: true,
    audioFile: '',
    backgroundFile: background,
    od: 0,
    hp: 0,
    scroll,
    notes,
    duration,
    level,
    bars: starts.slice(0, last + 2).map(timeOf),
    sounds,
    bgm,
    bga,
    rank: exRank > 0 ? exRank * 0.75 : (RANKS[head.has('RANK') ? Number(head.get('RANK')) : 2] ?? 75),
    total: total > 0 ? total : undefined,
    random,
  }
}
