import type { Chart, ChartSet } from './chart.ts'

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

export async function demoSets(): Promise<ChartSet[]> {
  return Promise.all(
    SONGS.map(async ([title, artist, keys, art], at) => {
      const duration = 95000 + at * 17000
      const charts: Chart[] = keys.map((count, level) => ({
        format: 'osu',
        title,
        artist,
        creator: 'demo',
        version: NAMES[level],
        keys: count,
        audioFile: 'audio.mp3',
        backgroundFile: art ? 'bg.png' : undefined,
        notes: Array.from({ length: 300 + level * 420 + at * 37 }, (_, i) => ({
          time: i * 100,
          lane: i % count,
        })),
        duration,
      }))
      const files = new Map<string, Uint8Array>()
      if (art) files.set('bg.png', await picture(at + 1))
      return { id: `demo-${at}`, source: `${title}.osz`, charts, skipped: 0, files }
    }),
  )
}
