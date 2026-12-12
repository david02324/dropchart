import type { Chart, ChartSet } from './chart.ts'
import { renderClip } from './play/keysounds.ts'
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

let away = false

export function previewSilent(): boolean {
  return settings.muted || away
}

function level(): number {
  return previewSilent() ? 0 : settings.volume
}

let player: HTMLAudioElement | undefined
let source: Chart | undefined
let playing = ''
let shift = 0
let timer = 0
let listener: (state: 'playing' | 'blocked') => void = () => undefined

export function onPreview(next: (state: 'playing' | 'blocked') => void) {
  listener = next
}
let context: AudioContext | undefined
let analyser: AnalyserNode | undefined
let wave = new Float32Array(0)
let spectrum = new Float32Array(0)
const wired = new WeakSet<HTMLAudioElement>()

function wire(element: HTMLAudioElement | undefined) {
  try {
    context ??= new AudioContext()
    if (context.state !== 'running') {
      void context.resume().catch(() => undefined)
      return
    }
    if (!element || wired.has(element)) return
    if (!analyser) {
      analyser = context.createAnalyser()
      analyser.fftSize = 2048
      analyser.smoothingTimeConstant = 0
      analyser.connect(context.destination)
      wave = new Float32Array(analyser.fftSize)
      spectrum = new Float32Array(analyser.frequencyBinCount)
    }
    context.createMediaElementSource(element).connect(analyser)
    wired.add(element)
  } catch {
    return
  }
}

window.addEventListener('pointerdown', () => wire(player), true)
window.addEventListener('keydown', () => wire(player), true)

export function previewEnergy(): { loud: number; bass: number } | undefined {
  if (!player || player.paused || !analyser || !context || !wired.has(player)) return undefined
  if (context.state !== 'running' || player.volume < 0.02) return undefined
  analyser.getFloatTimeDomainData(wave)
  let sum = 0
  for (const sample of wave) sum += sample * sample
  analyser.getFloatFrequencyData(spectrum)
  const last = Math.max(2, Math.round(150 / (context.sampleRate / analyser.fftSize)))
  let low = 0
  for (let bin = 1; bin <= last; bin++) low += Math.pow(10, spectrum[bin] / 20)
  return { loud: Math.sqrt(sum / wave.length) / player.volume, bass: low / player.volume }
}

const fades = new WeakMap<HTMLAudioElement, number>()

function fade(element: HTMLAudioElement, to: number, done?: () => void) {
  const from = element.volume
  const started = performance.now()
  const turn = (fades.get(element) ?? 0) + 1
  fades.set(element, turn)
  function step(now: number) {
    if (fades.get(element) !== turn) return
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
  return { chart: source, time: shift + player.currentTime * 1000, level: settings.volume > 0 ? Math.min(1, player.volume / settings.volume) : 1 }
}

export function applyVolume() {
  if (player && !player.paused) player.volume = level()
}

export function applyMute() {
  if (player && !player.paused) fade(player, level())
}

window.addEventListener('blur', () => {
  away = true
  applyMute()
})
window.addEventListener('focus', () => {
  away = false
  applyMute()
})

export function stopPreview() {
  window.clearTimeout(timer)
  playing = ''
  release()
}

export function preview(set: ChartSet, chart: Chart) {
  const name = chart.audioFile.replace(/\\/g, '/').toLowerCase()
  const keyed = chart.format === 'bms'
  const key = `${set.id}/${keyed ? 'bms' : name}/${chart.previewTime ?? -1}`
  if (key === playing) return
  stopPreview()
  playing = key
  const bytes = set.files.get(name)
  if (!bytes && !keyed) return
  timer = window.setTimeout(async () => {
    const type = TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? ''
    const clip = keyed ? await renderClip(set, chart).catch(() => undefined) : undefined
    if (playing !== key || (keyed && !clip)) return
    const element = new Audio(URL.createObjectURL(clip?.blob ?? new Blob([bytes as BlobPart], { type })))
    let point = 0
    player = element
    shift = clip?.from ?? 0
    source = chart
    element.volume = 0
    element.addEventListener(
      'loadedmetadata',
      () => {
        const wanted = (chart.previewTime ?? -1) / 1000
        point = clip ? 0 : wanted < 0 || wanted > element.duration ? 0.4 * element.duration : wanted
        element.currentTime = point
        if (player !== element) return
        const begin = () => {
          if (player !== element) return Promise.resolve()
          wire(element)
          return element.play().then(() => {
            if (player !== element) return
            listener('playing')
            fade(element, level())
          })
        }
        const unlock = () => {
          window.removeEventListener('pointerdown', unlock, true)
          window.removeEventListener('keydown', unlock, true)
          void begin().catch(() => undefined)
        }
        void begin().catch(() => {
          listener('blocked')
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
