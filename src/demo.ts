import type { Chart, ChartSet, Note } from './chart.ts'

const SONGS: [title: string, artist: string, keys: number[], art: boolean][] = [
  ['Paper Lanterns', 'Mono Harbor', [4, 4, 4], true],
  ['Glass Staircase', 'Nine Volt Choir', [4, 4, 7], true],
  ['Slow Weather', 'Ilse Varga', [4], false],
  ['Tin Constellation', 'Halfway Radio', [4, 4, 4, 4], true],
  ['A Very Long Title That Keeps Going Past The Edge Of The Row', 'Low Tide Ensemble', [7, 7], true],
  ['Kettle', 'Odd Numbers', [4, 6], true],
  ['Northbound', 'Mono Harbor', [4, 4], true],
  ['Chalk Outline Waltz', 'Pell & Marrow', [5], true],
  ['Static Garden', 'Halfway Radio', [4, 4, 4], true],
]
const NAMES = ['Easy', 'Normal', 'Hard', 'Insane']

function picture(seed: number): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = `hsl(${seed * 47}, 55%, 78%)`
  ctx.fillRect(0, 0, 640, 360)
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = `hsl(${seed * 47 + i * 23}, 60%, ${30 + ((i * 17 + seed * 7) % 45)}%)`
    ctx.beginPath()
    ctx.arc((i * 151 + seed * 89) % 640, (i * 97 + seed * 53) % 360, 40 + ((i * 31) % 90), 0, 7)
    ctx.fill()
  }
  return new Promise((resolve) =>
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())), 'image/png'),
  )
}

const BEAT = 500
const RATE = 22050

function clickTrack(duration: number): Uint8Array {
  const samples = Math.ceil((duration / 1000) * RATE)
  const bytes = new Uint8Array(44 + samples * 2)
  const view = new DataView(bytes.buffer)
  const tag = (at: number, text: string) =>
    [...text].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)))
  tag(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, samples * 2, true)
  const perBeat = (BEAT / 1000) * RATE
  for (let i = 0; i < samples; i++) {
    const beat = Math.floor(i / perBeat)
    const t = (i - beat * perBeat) / RATE
    const pitch = beat % 4 === 0 ? 1320 : 880
    view.setInt16(44 + i * 2, Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t * 60) * 20000, true)
  }
  return bytes
}

function pattern(keys: number, level: number, seed: number, duration: number): Note[] {
  const notes: Note[] = []
  const step = BEAT / [1, 2, 2, 4][level]
  let lane = seed % keys
  for (let time = 2000, at = 0; time < duration - 1000; time += step, at++) {
    lane = (lane + 1 + ((at * 7 + seed) % (keys - 1 || 1))) % keys
    if (level === 2 && at % 3 === 2) continue
    const note: Note = { time, lane }
    if (at % 8 === 5) note.end = time + BEAT
    if (!notes.some((other) => other.lane === lane && (other.end ?? other.time) >= time)) notes.push(note)
  }
  return notes
}

export async function demoSets(): Promise<ChartSet[]> {
  return Promise.all(
    SONGS.map(async ([title, artist, keys, art], at) => {
      const duration = 20000 + at * 6000
      const charts: Chart[] = keys.map((count, level) => {
        const notes = pattern(count, level, at, duration)
        return {
          format: 'osu',
          title,
          artist,
          creator: 'demo',
          version: NAMES[level],
          keys: count,
          audioFile: 'audio.wav',
          backgroundFile: art ? 'bg.png' : undefined,
          od: 8,
          hp: 8,
          scroll: [{ time: 0, beatLength: BEAT, velocity: 1, origin: 0, kiai: true, meter: 4 }],
          notes,
          duration: notes.reduce((max, note) => Math.max(max, note.end ?? note.time), 0),
        }
      })
      const files = new Map<string, Uint8Array>([['audio.wav', clickTrack(duration)]])
      if (art) files.set('bg.png', await picture(at + 1))
      return { id: `demo-${at}`, source: `${title}.osz`, charts, skipped: 0, files }
    }),
  )
}
