import type { Chart, ChartSet } from './chart.ts'
import { settings } from './settings.ts'

const DELAY = 300
const FADE = 400
const TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
}

let player: HTMLAudioElement | undefined
let source: Chart | undefined
let playing = ''
let timer = 0

function fade(element: HTMLAudioElement, to: number, done?: () => void) {
  const from = element.volume
  const started = performance.now()
  function step(now: number) {
    const progress = Math.min(1, Math.max(0, (now - started) / FADE))
    element.volume = Math.min(1, Math.max(0, from + (to - from) * progress))
    if (progress < 1) requestAnimationFrame(step)
    else done?.()
  }
  requestAnimationFrame(step)
}

function release() {
  const old = player
  if (!old) return
  player = undefined
  fade(old, 0, () => {
    old.pause()
    URL.revokeObjectURL(old.src)
  })
}

export function previewState(): { chart: Chart; time: number; level: number } | undefined {
  if (!player || !source || player.paused) return undefined
  return { chart: source, time: player.currentTime * 1000, level: settings.volume > 0 ? Math.min(1, player.volume / settings.volume) : 1 }
}

export function applyVolume() {
  if (player && !player.paused) player.volume = settings.volume
}

export function stopPreview() {
  window.clearTimeout(timer)
  playing = ''
  release()
}

export function preview(set: ChartSet, chart: Chart) {
  const name = chart.audioFile.replace(/\\/g, '/').toLowerCase()
  const key = `${set.id}/${name}/${chart.previewTime ?? -1}`
  if (key === playing) return
  stopPreview()
  playing = key
  const bytes = set.files.get(name)
  if (!bytes) return
  timer = window.setTimeout(() => {
    const type = TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? ''
    const element = new Audio(URL.createObjectURL(new Blob([bytes as BlobPart], { type })))
    let point = 0
    player = element
    source = chart
    element.volume = 0
    element.addEventListener(
      'loadedmetadata',
      () => {
        const wanted = (chart.previewTime ?? -1) / 1000
        point = wanted < 0 || wanted > element.duration ? 0.4 * element.duration : wanted
        element.currentTime = point
        if (player !== element) return
        const begin = () => {
          if (player !== element) return Promise.resolve()
          return element.play().then(() => {
            if (player === element) fade(element, settings.volume)
          })
        }
        const unlock = () => {
          window.removeEventListener('pointerdown', unlock, true)
          window.removeEventListener('keydown', unlock, true)
          void begin().catch(() => undefined)
        }
        void begin().catch(() => {
          window.addEventListener('pointerdown', unlock, true)
          window.addEventListener('keydown', unlock, true)
        })
      },
      { once: true },
    )
    element.addEventListener('ended', () => {
      if (player !== element) return
      element.currentTime = point
      void element.play().catch(() => undefined)
    })
  }, DELAY)
}
