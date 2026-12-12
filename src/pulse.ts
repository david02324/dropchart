import type { Chart } from './chart.ts'
import { byId } from './dom.ts'
import { previewEnergy, previewSilent, previewState } from './preview.ts'

const SWELL = 0.012
const ATTACK = 0.08
const SPREAD = 0.78
const BURST = 9
const TRICKLE = 2
const LOUD_FLOOR = 0.3
const BASS_FLOOR = 0.2
const HOLD = 0.9995
const LIFE = 900
const INK = '17, 17, 17'

interface Spark {
  angle: number
  distance: number
  speed: number
  size: number
  turn: number
  spin: number
  born: number
}

function beatAt(chart: Chart, time: number): { beat: number; kiai: boolean } | undefined {
  const points = chart.scroll
  if (points.length === 0) return undefined
  let low = 0
  let high = points.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (points[middle].time <= time) low = middle
    else high = middle - 1
  }
  const point = points[low]
  return { beat: (time - point.origin) / point.beatLength, kiai: point.kiai && point.time <= time }
}

function arc(): boolean {
  const state = document.body.classList
  return state.contains('library') && !state.contains('settings') && !state.contains('adding') && !state.contains('skins') && !state.contains('about')
}

export function startPulse() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const stage = byId('stage')
  const disc = byId('disc')
  const play = byId('play')
  const canvas = byId<HTMLCanvasElement>('sparks')
  const ctx = canvas.getContext('2d')!
  const sparks: Spark[] = []
  let lastBeat = 0
  let lastTime = 0
  let lastChart: Chart | undefined
  let dirty = false
  let loud = 0
  let loudPeak = 0
  let punch = 0
  let bassPeak = 0

  function fit(): number {
    const ratio = window.devicePixelRatio || 1
    const width = Math.round(stage.clientWidth * ratio)
    const height = Math.round(stage.clientHeight * ratio)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    return stage.clientHeight / 100
  }

  function frame(now: number) {
    requestAnimationFrame(frame)
    if (play.classList.contains('on')) {
      if (sparks.length === 0 && !dirty) return
      sparks.length = 0
      dirty = false
      disc.style.transform = ''
      ctx.clearRect(0, 0, stage.clientWidth, stage.clientHeight)
      return
    }
    const state = previewSilent() ? undefined : previewState()
    const found = state && beatAt(state.chart, state.time)
    let swell = 0
    if (state && found) {
      const index = Math.floor(found.beat)
      const part = found.beat - index
      const shape = part < ATTACK ? part / ATTACK : Math.pow((1 - part) / (1 - ATTACK), 3)
      if (state.chart !== lastChart) loud = loudPeak = punch = bassPeak = 0
      const energy = previewEnergy()
      let amount = found.kiai ? BURST : TRICKLE
      let pace = 1
      swell = shape * state.level
      if (energy) {
        loud += (energy.loud - loud) * 0.08
        loudPeak = Math.max(loudPeak * HOLD, loud)
        punch = Math.max(energy.bass, punch * 0.9)
        bassPeak = Math.max(bassPeak * HOLD, punch)
        const level = Math.min(1, loud / Math.max(LOUD_FLOOR, loudPeak))
        const kick = Math.min(1, punch / Math.max(BASS_FLOOR, bassPeak))
        swell *= 0.45 + 0.95 * kick
        amount = Math.round(7 * level * level) + (found.kiai ? 3 : 0)
        pace = 0.6 + 0.9 * level
      }
      const forward = state.time - lastTime
      const stepped = state.chart === lastChart && index !== lastBeat && forward > 0 && forward < 500
      if (stepped && state.level > 0.5) {
        for (let n = 0; n < amount; n++) {
          sparks.push({
            angle: (Math.random() * 2 - 1) * (arc() ? SPREAD : Math.PI),
            distance: 0.6 + Math.random() * 1.2,
            speed: (5 + Math.random() * 9) * pace,
            size: 0.3 + Math.random() * 0.45,
            turn: Math.random() * Math.PI,
            spin: (Math.random() * 2 - 1) * 1.6,
            born: now,
          })
        }
      }
      lastBeat = index
      lastTime = state.time
      lastChart = state.chart
    }
    disc.style.transform = swell > 0.001 ? `scale(${1 + SWELL * swell})` : ''
    if (sparks.length === 0 && !dirty) return
    const unit = fit()
    ctx.clearRect(0, 0, stage.clientWidth, stage.clientHeight)
    dirty = sparks.length > 0
    const radius = disc.offsetWidth / 2
    const centreX = disc.offsetLeft + radius
    const centreY = disc.offsetTop + radius
    for (let at = sparks.length - 1; at >= 0; at--) {
      const spark = sparks[at]
      const age = (now - spark.born) / LIFE
      if (age >= 1) {
        sparks.splice(at, 1)
        continue
      }
      const travelled = spark.speed * (1 - Math.pow(1 - age, 2)) * (LIFE / 1000) * 0.6
      const reach = radius + (spark.distance + travelled) * unit
      const side = spark.size * unit
      ctx.fillStyle = `rgba(${INK}, ${(1 - age) * Math.min(1, age * 8)})`
      ctx.save()
      ctx.translate(centreX + Math.cos(spark.angle) * reach, centreY + Math.sin(spark.angle) * reach)
      ctx.rotate(spark.turn + spark.spin * age)
      ctx.fillRect(-side / 2, -side / 2, side, side)
      ctx.restore()
    }
  }
  requestAnimationFrame(frame)
}
