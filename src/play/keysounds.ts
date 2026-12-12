import type { Chart, ChartSet } from '../chart.ts'

const AUDIO = ['wav', 'ogg', 'mp3', 'flac', 'm4a', 'opus']
const WORKERS = 6
const TAIL_LIMIT = 5000
const CLIP = 20000
const CLIP_LEAD = 3000
const CLIP_RATE = 44100
const CLIP_FADE = 400
const CLIP_GAIN = 0.7
const KEPT = 4

interface Hit {
  time: number
  sound: number
}

export interface Kit {
  track: AudioBuffer
  voices: Map<string, AudioBuffer>
  end: number
}

export function locate(files: Map<string, Uint8Array>, name: string, extensions: string[]): [string, Uint8Array] | undefined {
  const clean = name.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
  const exact = files.get(clean)
  if (exact && exact.length > 0) return [clean, exact]
  const dot = clean.lastIndexOf('.')
  const base = dot > clean.lastIndexOf('/') ? clean.slice(0, dot) : clean
  for (const extension of extensions) {
    const bytes = files.get(`${base}.${extension}`)
    if (bytes && bytes.length > 0) return [`${base}.${extension}`, bytes]
  }
  return undefined
}

async function decode(context: BaseAudioContext, set: ChartSet, chart: Chart, wanted: Set<number>, progress?: (done: number, all: number) => void): Promise<Map<number, AudioBuffer>> {
  const buffers = new Map<number, AudioBuffer>()
  const queue = [...wanted]
  let done = 0
  const work = async () => {
    for (;;) {
      const sound = queue.pop()
      if (sound === undefined) return
      const found = locate(set.files, chart.sounds?.[sound] ?? '', AUDIO)
      if (found) {
        try {
          buffers.set(sound, await context.decodeAudioData(found[1].slice().buffer as ArrayBuffer))
        } catch {
          buffers.delete(sound)
        }
      }
      progress?.(++done, wanted.size)
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, work))
  return buffers
}

function mix(context: OfflineAudioContext, hits: Hit[], buffers: Map<number, AudioBuffer>, from: number, level: number): Promise<AudioBuffer> {
  const out = context.createGain()
  out.gain.value = level
  out.connect(context.destination)
  const last = new Map<number, AudioBufferSourceNode>()
  for (const hit of [...hits].sort((a, b) => a.time - b.time)) {
    const buffer = buffers.get(hit.sound)
    if (!buffer) continue
    const at = (hit.time - from) / 1000
    if (at < 0 && -at >= buffer.duration) continue
    const node = context.createBufferSource()
    node.buffer = buffer
    node.connect(out)
    if (at >= 0) node.start(at)
    else node.start(0, -at)
    last.get(hit.sound)?.stop(Math.max(0, at))
    last.set(hit.sound, node)
  }
  return context.startRendering()
}

function played(chart: Chart): Hit[] {
  return chart.notes.flatMap((note) => (note.sound === undefined ? [] : [{ time: note.time, sound: note.sound }]))
}

let kept: { key: string; rate: number; kit: Kit } | undefined

export async function loadKit(audio: AudioContext, set: ChartSet, chart: Chart, progress: (done: number, all: number) => void): Promise<Kit> {
  const key = `${set.id}/${chart.hash}`
  if (kept && kept.key === key && kept.rate === audio.sampleRate) return kept.kit
  kept = undefined
  const backing = chart.bgm ?? []
  const keyed = played(chart)
  const buffers = await decode(audio, set, chart, new Set([...backing, ...keyed].map((hit) => hit.sound)), progress)
  let lastHit = chart.duration
  let lastSound = 0
  for (const hit of [...backing, ...keyed]) {
    lastHit = Math.max(lastHit, hit.time)
    lastSound = Math.max(lastSound, hit.time + (buffers.get(hit.sound)?.duration ?? 0) * 1000)
  }
  const end = Math.max(chart.duration, Math.min(lastSound, lastHit + TAIL_LIMIT))
  const frames = Math.ceil(((end + 1000) / 1000) * audio.sampleRate)
  const track = await mix(new OfflineAudioContext(2, frames, audio.sampleRate), backing, buffers, 0, 1)
  const voices = new Map<string, AudioBuffer>()
  for (const hit of keyed) {
    const buffer = buffers.get(hit.sound)
    if (buffer) voices.set(`bms:${hit.sound}`, buffer)
  }
  const kit = { track, voices, end }
  kept = { key, rate: audio.sampleRate, kit }
  return kit
}

function wave(buffer: AudioBuffer): Blob {
  const frames = buffer.length
  const data = new DataView(new ArrayBuffer(44 + frames * 4))
  const text = (at: number, value: string) => [...value].forEach((letter, index) => data.setUint8(at + index, letter.charCodeAt(0)))
  text(0, 'RIFF')
  data.setUint32(4, 36 + frames * 4, true)
  text(8, 'WAVEfmt ')
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, 2, true)
  data.setUint32(24, buffer.sampleRate, true)
  data.setUint32(28, buffer.sampleRate * 4, true)
  data.setUint16(32, 4, true)
  data.setUint16(34, 16, true)
  text(36, 'data')
  data.setUint32(40, frames * 4, true)
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  const edge = (CLIP_FADE / 1000) * buffer.sampleRate
  for (let at = 0; at < frames; at++) {
    const fade = Math.min(1, at / edge, (frames - 1 - at) / edge)
    data.setInt16(44 + at * 4, Math.max(-1, Math.min(1, left[at] * fade)) * 32767, true)
    data.setInt16(46 + at * 4, Math.max(-1, Math.min(1, right[at] * fade)) * 32767, true)
  }
  return new Blob([data.buffer], { type: 'audio/wav' })
}

const clips = new Map<string, { blob: Blob; from: number }>()

export async function renderClip(set: ChartSet, chart: Chart): Promise<{ blob: Blob; from: number }> {
  const key = `${set.id}/${chart.hash}`
  const ready = clips.get(key)
  if (ready) return ready
  const first = chart.notes[0]?.time ?? 0
  const from = Math.max(0, Math.min(first + (chart.duration - first) * 0.4, chart.duration - CLIP))
  const hits = [...(chart.bgm ?? []), ...played(chart)].filter((hit) => hit.time >= from - CLIP_LEAD && hit.time < from + CLIP)
  const context = new OfflineAudioContext(2, (CLIP / 1000) * CLIP_RATE, CLIP_RATE)
  const buffers = await decode(context, set, chart, new Set(hits.map((hit) => hit.sound)))
  const clip = { blob: wave(await mix(context, hits, buffers, from, CLIP_GAIN)), from }
  clips.set(key, clip)
  if (clips.size > KEPT) clips.delete(clips.keys().next().value!)
  return clip
}
