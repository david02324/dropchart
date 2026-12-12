import type { Chart, ChartSet } from '../chart.ts'
import { byId } from '../dom.ts'
import type { Ruleset, Session } from '../rules/ruleset.ts'
import { keyLabel } from './keys.ts'
import { bindingFor, settings } from '../settings.ts'
import { scroller } from './scroll.ts'
import { openVideo, type Backdrop } from './video.ts'

const LEAD = 1500
const OUTRO = 1500
const FADE = 300
const TIME_RANGE_BASE = 11485
const NOTE_HEIGHT = 22
const STAGE_WIDTH = 1024
const STAGE_HEIGHT = 768
const COLUMN = 60
const JUDGE_FADE = 500
const FLASH = 240
const INK = '#111'
const PAPER = '#f5f5f5'
const MUTE = '#6b6b6b'
const FAINT = '#dcdcdc'
const BODY = '#b4b4b4'
const SANS = '"Inter Variable", ui-sans-serif, system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'
const MONO = '"JetBrains Mono Variable", ui-monospace, "SF Mono", Menlo, Consolas, monospace'

interface AutoEvent {
  time: number
  lane: number
  down: boolean
}

function autoEvents(chart: Chart): AutoEvent[] {
  const events: AutoEvent[] = []
  for (const note of chart.notes) {
    events.push({ time: note.time, lane: note.lane, down: true })
    events.push({ time: note.end ?? note.time + 60, lane: note.lane, down: false })
  }
  return events.sort((a, b) => a.time - b.time || Number(a.down) - Number(b.down))
}

export async function play(
  set: ChartSet,
  chart: Chart,
  ruleset: Ruleset,
  auto: boolean,
  video: boolean,
): Promise<Session | null> {
  const layout = bindingFor(chart.keys)
  const TIME_RANGE = TIME_RANGE_BASE / settings.speed
  if (!layout) throw new Error(`No key layout for ${chart.keys}K yet`)
  const bytes = set.files.get(chart.audioFile.replace(/\\/g, '/').toLowerCase())
  if (!bytes) throw new Error(`Audio file not found: ${chart.audioFile}`)

  const audio = new AudioContext()
  let buffer: AudioBuffer
  try {
    buffer = await audio.decodeAudioData(bytes.slice().buffer)
  } catch {
    void audio.close()
    throw new Error(`Could not decode ${chart.audioFile}`)
  }
  await audio.resume()

  let backdrop: Backdrop | undefined
  let notice = ''
  const videoBytes = video && chart.videoFile ? set.files.get(chart.videoFile.replace(/\\/g, '/').toLowerCase()) : undefined
  if (videoBytes) {
    const opened = await openVideo(chart.videoFile!, videoBytes)
    if (typeof opened === 'string') notice = `VIDEO OFF: ${opened.toUpperCase()}`
    else backdrop = opened
  }

  const screen = byId('play')
  const canvas = byId<HTMLCanvasElement>('field')
  const ctx = canvas.getContext('2d')!
  const back = byId<HTMLCanvasElement>('backdrop')
  const backCtx = back.getContext('2d')!
  back.classList.toggle('on', backdrop !== undefined)
  const session = ruleset.start(chart)
  const labels = new Map(ruleset.tiers.map((tier) => [tier.id, tier.label.toUpperCase()]))
  const position = scroller(chart)
  const held = layout.map(() => false)
  const drawFrom = layout.map(() => 0)
  const script = auto ? autoEvents(chart) : []
  let scriptAt = 0
  const flashAt = layout.map(() => -Infinity)
  const gripped = layout.map(() => false)
  let judgeText = ''
  let judgeAt = -Infinity
  let width = 0
  let height = 0

  const gain = audio.createGain()
  gain.gain.value = settings.volume
  gain.connect(audio.destination)
  const source = audio.createBufferSource()
  source.buffer = buffer
  source.connect(gain)
  const startAt = audio.currentTime + LEAD / 1000
  source.start(startAt)
  const latency = (audio.outputLatency || audio.baseLatency || 0) * 1000
  let clock = -LEAD
  let clockAt = performance.now()

  function songTime(now: number): number {
    const raw = (audio.currentTime - startAt) * 1000 - latency - settings.offset
    const guess = clock + (now - clockAt)
    clock = Math.abs(raw - guess) > 12 ? raw : guess + (raw - guess) * 0.05
    clockAt = now
    return clock
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    back.width = width
    back.height = height
  }

  function draw(time: number) {
    const special = chart.keys % 2 === 1 ? chart.keys >> 1 : -1
    const units = COLUMN * (chart.keys + (special < 0 ? 0 : 1))
    const scale = Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT, (width * 0.9) / units)
    const fieldWidth = units * scale
    const left = Math.round((width - fieldWidth) / 2)
    const widths = layout!.map((_, lane) => COLUMN * scale * (lane === special ? 2 : 1))
    const starts = widths.map((_, lane) => left + widths.slice(0, lane).reduce((sum, value) => sum + value, 0))
    const hitY = Math.round(height - Math.max(70, (height * settings.line) / 100))
    const here = position(time)
    const yOf = (at: number) => hitY - ((position(at) - here) / TIME_RANGE) * hitY

    backdrop?.draw(backCtx, width, height, time - (chart.videoOffset ?? 0))
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = PAPER
    ctx.fillRect(left, 0, fieldWidth, height)

    for (let lane = 0; lane < chart.keys; lane++) {
      const x = starts[lane]
      if (held[lane]) {
        ctx.fillStyle = '#e6e6e6'
        ctx.fillRect(x, 0, widths[lane], hitY)
      }
      if (lane > 0) {
        ctx.fillStyle = FAINT
        ctx.fillRect(x, 0, 1, hitY)
      }
    }

    for (let lane = 0; lane < chart.keys; lane++) {
      const objects = session.lanes[lane]
      gripped[lane] = false
      const x = starts[lane] + 3
      const w = widths[lane] - 5
      while (drawFrom[lane] < objects.length) {
        const object = objects[drawFrom[lane]]
        if (yOf(object.end ?? object.start) - NOTE_HEIGHT <= height && !(object.done && object.hit)) break
        drawFrom[lane]++
      }
      for (let at = drawFrom[lane]; at < objects.length; at++) {
        const object = objects[at]
        let y = yOf(object.start)
        if (y < -NOTE_HEIGHT) break
        if (object.done && object.hit) continue
        ctx.globalAlpha = object.missed ? 0.3 : 1
        if (object.end !== undefined) {
          if (object.holding && !object.missed) {
            y = Math.min(y, hitY)
            gripped[lane] = true
          }
          const top = Math.min(yOf(object.end), y) - NOTE_HEIGHT
          ctx.fillStyle = object.holding && !object.missed ? MUTE : BODY
          ctx.fillRect(x + 6, top, w - 12, y - top)
        }
        ctx.fillStyle = INK
        ctx.fillRect(x, y - NOTE_HEIGHT, w, NOTE_HEIGHT)
      }
      ctx.globalAlpha = 1
    }

    ctx.fillStyle = PAPER
    ctx.fillRect(left, hitY, fieldWidth, height - hitY)
    ctx.fillStyle = INK
    ctx.fillRect(left, hitY - 1, fieldWidth, 2)
    ctx.fillRect(left - 1, 0, 1, height)
    ctx.fillRect(left + fieldWidth, 0, 1, height)

    for (let lane = 0; lane < chart.keys; lane++) {
      const age = gripped[lane] ? 0.35 : (time - flashAt[lane]) / FLASH
      if (age < 0 || age >= 1) continue
      const x = starts[lane] + 3
      const w = widths[lane] - 5
      const rise = hitY * 0.32
      const glow = ctx.createLinearGradient(0, hitY - rise, 0, hitY)
      glow.addColorStop(0, 'rgba(17, 17, 17, 0)')
      glow.addColorStop(1, `rgba(17, 17, 17, ${0.22 * (1 - age)})`)
      ctx.fillStyle = glow
      ctx.fillRect(x, hitY - rise, w, rise)
      if (gripped[lane]) continue
      const grow = 14 * scale * (1 - Math.pow(1 - age, 3))
      ctx.globalAlpha = 1 - age
      ctx.strokeStyle = INK
      ctx.lineWidth = 2
      ctx.strokeRect(x - grow, hitY - NOTE_HEIGHT - grow, w + grow * 2, NOTE_HEIGHT + grow * 2)
      ctx.globalAlpha = 1
    }

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `12px ${MONO}`
    for (let lane = 0; lane < chart.keys; lane++) {
      const x = starts[lane]
      if (held[lane]) {
        ctx.fillStyle = INK
        ctx.fillRect(x + 3, hitY + 8, widths[lane] - 5, 40)
      }
      ctx.fillStyle = held[lane] ? PAPER : MUTE
      ctx.fillText(keyLabel(layout![lane]), x + widths[lane] / 2, hitY + 28)
    }

    const centre = left + fieldWidth / 2
    if (session.combo > 0) {
      ctx.fillStyle = INK
      ctx.font = `800 ${Math.round(Math.min(72, height * 0.09))}px ${SANS}`
      ctx.fillText(String(session.combo), centre, height * 0.3)
    }
    const fade = 1 - (time - judgeAt) / JUDGE_FADE
    if (fade > 0) {
      ctx.globalAlpha = fade
      ctx.fillStyle = INK
      ctx.font = `700 14px ${MONO}`
      ctx.fillText(judgeText, centre, height * 0.3 + Math.min(56, height * 0.07))
      ctx.globalAlpha = 1
    }

    const score = String(session.score).padStart(7, '0')
    const lines = [`${chart.title} / ${chart.version}`.toUpperCase(), auto ? 'AUTOPLAY  ESC QUIT' : 'ESC QUIT']
    if (notice) lines.push(notice)
    ctx.textBaseline = 'alphabetic'
    if (backdrop) {
      ctx.fillStyle = PAPER
      ctx.font = `800 36px ${SANS}`
      const scoreWidth = ctx.measureText(score).width
      ctx.fillRect(width - 56 - scoreWidth, 20, scoreWidth + 32, 84)
      ctx.font = `12px ${MONO}`
      const linesWidth = Math.max(...lines.map((line) => ctx.measureText(line).width))
      ctx.fillRect(16, 16, linesWidth + 32, lines.length * 20 + 16)
    }
    ctx.textAlign = 'right'
    ctx.fillStyle = INK
    ctx.font = `800 36px ${SANS}`
    ctx.fillText(score, width - 40, 64)
    ctx.fillStyle = MUTE
    ctx.font = `12px ${MONO}`
    ctx.fillText(`${(session.accuracy * 100).toFixed(2)}%  ${session.rank}`, width - 40, 88)
    ctx.textAlign = 'left'
    lines.forEach((line, at) => ctx.fillText(line, 32, 40 + at * 20))

    ctx.fillStyle = INK
    ctx.fillRect(0, 0, width * Math.min(1, Math.max(0, time / (chart.duration + OUTRO))), 2)
  }

  return new Promise((resolve) => {
    let frame = 0
    let over = false

    function eventTime(event: KeyboardEvent): number {
      const now = performance.now()
      return songTime(now) - (now - event.timeStamp)
    }

    function down(event: KeyboardEvent) {
      if (event.code === 'Escape') {
        event.preventDefault()
        finish(null)
        return
      }
      const lane = layout!.indexOf(event.code)
      if (lane < 0 || event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      if (event.repeat || auto || held[lane]) return
      const time = eventTime(event)
      held[lane] = true
      session.advance(time)
      session.press(lane, time)
    }

    function up(event: KeyboardEvent) {
      const lane = layout!.indexOf(event.code)
      if (lane < 0 || auto || !held[lane]) return
      const time = eventTime(event)
      held[lane] = false
      session.advance(time)
      session.release(lane, time)
    }

    function drop() {
      if (auto) return
      const time = songTime(performance.now())
      held.forEach((isHeld, lane) => {
        if (isHeld) session.release(lane, time)
        held[lane] = false
      })
    }

    function finish(result: Session | null) {
      if (over) return
      over = true
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', drop)
      window.removeEventListener('resize', resize)
      gain.gain.setTargetAtTime(0, audio.currentTime, FADE / 4000)
      window.setTimeout(() => void audio.close(), FADE)
      screen.classList.remove('on')
      window.setTimeout(() => {
        backdrop?.close()
        back.classList.remove('on')
      }, FADE)
      resolve(result)
    }

    function tick(now: number) {
      const time = songTime(now)
      while (scriptAt < script.length && script[scriptAt].time <= time) {
        const event = script[scriptAt++]
        held[event.lane] = event.down
        session.advance(event.time)
        if (event.down) session.press(event.lane, event.time)
        else session.release(event.lane, event.time)
      }
      session.advance(time)
      for (const judged of session.drain()) {
        judgeText = labels.get(judged.tier) ?? judged.tier
        if (judged.tier !== 'miss') flashAt[judged.lane] = time
        judgeAt = time
      }
      draw(time)
      if (time > chart.duration + OUTRO) finish(session)
      else frame = requestAnimationFrame(tick)
    }

    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', drop)
    window.addEventListener('resize', resize)
    screen.classList.add('on')
    resize()
    frame = requestAnimationFrame(tick)
  })
}
