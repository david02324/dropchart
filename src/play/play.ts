import { layoutId, type Chart, type ChartSet } from '../chart.ts'
import { parseBms } from '../formats/bms.ts'
import { read } from '../import.ts'
import { byId, say } from '../dom.ts'
import type { Ruleset, Session } from '../rules/ruleset.ts'
import { keyLabel } from './keys.ts'
import { bindingFor, settings } from '../settings.ts'
import { barLines } from './bars.ts'
import { scroller } from './scroll.ts'
import { openVideo, type Backdrop } from './video.ts'
import { openBga, type Bga } from './bga.ts'
import { loadKit, type Kit } from './keysounds.ts'
import { activeSkin, prepare, type Frames, type StageLook } from '../skin.ts'
import { chartOffset, offsetKey } from '../timing.ts'
import { dismiss, introduced, moveCorner, toCentre, toCorner } from '../orb.ts'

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
const PAUSE_COOLDOWN = 1000
const RESUME_DELAY = 200
const RESUME_COUNTDOWN = 2000
const RESUME_COUNT = 3
const FAIL_LENGTH = 2500
const LEAVE = 200
const GAUGE = 300
const INK = '#111'
const STAGE = '#000'
const STAGE_INK = '#f5f5f5'
const STAGE_MUTE = '#9a9a9a'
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
    if (note.kind === 'mine' || note.kind === 'fake') continue
    if (note.kind === 'lift') {
      events.push({ time: note.time - 40, lane: note.lane, down: true })
      events.push({ time: note.time, lane: note.lane, down: false })
      continue
    }
    if (note.kind === 'roll' && note.end !== undefined) {
      const next = chart.notes.find((other) => other.lane === note.lane && other.time > note.time && other.kind !== 'fake')
      for (let time = note.time; time < note.end; time += 200) {
        if (time > note.time && next && next.time - time < 250) break
        events.push({ time, lane: note.lane, down: true })
        events.push({ time: Math.min(note.end, time + 30), lane: note.lane, down: false })
      }
      continue
    }
    events.push({ time: note.time, lane: note.lane, down: true })
    events.push({ time: note.end ?? note.time + (chart.format === 'osu' ? 60 : 30), lane: note.lane, down: false })
  }
  return events.sort((a, b) => a.time - b.time || Number(a.down) - Number(b.down))
}

export async function play(
  set: ChartSet,
  listed: Chart,
  ruleset: Ruleset,
  auto: boolean,
  video: boolean,
  retries: number,
): Promise<Session | 'retry' | null> {
  const sheet = listed.random && listed.file ? set.files.get(listed.file) : undefined
  const rolled = sheet ? parseBms(read(sheet), listed.version) : null
  const chart: Chart = rolled ? { ...rolled, hash: listed.hash, file: listed.file, version: listed.version } : listed
  const binding = bindingFor(layoutId(chart))
  const owner: (string | undefined)[] = []
  const layout = binding?.slice(0, chart.keys)
  const spare = chart.scratch ? binding?.[chart.keys] : undefined
  const modified = binding?.some((code) => /^(Control|Alt)/.test(code)) ?? false
  const pressed = new Set<string>()
  const laneOf = (code: string) => (code === spare ? 0 : (layout?.indexOf(code) ?? -1))
  const TIME_RANGE = TIME_RANGE_BASE / settings.speed
  if (!layout) throw new Error(`No key layout for ${chart.keys}K yet`)
  const keyed = chart.format === 'bms'
  const bytes = set.files.get(chart.audioFile.replace(/\\/g, '/').toLowerCase())
  if (!bytes && !keyed) throw new Error(`Audio file not found: ${chart.audioFile}`)

  const audio = new AudioContext()
  let buffer: AudioBuffer
  let kit: Kit | undefined
  try {
    if (keyed) {
      kit = await loadKit(audio, set, chart, (done, all) => say(`Loading sounds ${Math.floor((done / all) * 100)}%`))
      say('')
      buffer = kit.track
    } else buffer = await audio.decodeAudioData(bytes!.slice().buffer)
  } catch {
    void audio.close()
    throw new Error(keyed ? 'Could not load the key sounds' : `Could not decode ${chart.audioFile}`)
  }
  const endAt = kit ? kit.end : chart.duration
  await audio.resume()
  const skin = await activeSkin()
  const look = skin ? await prepare(skin, chart.keys).catch(() => undefined) : undefined

  let backdrop: Backdrop | undefined
  let notice = ''
  const videoBytes = video && chart.videoFile ? set.files.get(chart.videoFile.replace(/\\/g, '/').toLowerCase()) : undefined
  if (videoBytes) {
    const opened = await openVideo(chart.videoFile!, videoBytes)
    if (typeof opened === 'string') notice = `VIDEO OFF: ${opened.toUpperCase()}`
    else backdrop = opened
  }
  let bga: Bga | undefined
  if (video && chart.bga?.length) {
    const opened = await openBga(set, chart)
    notice = opened.notice
    backdrop = bga = opened.backdrop
  }

  const screen = byId('play')
  const canvas = byId<HTMLCanvasElement>('field')
  const ctx = canvas.getContext('2d')!
  const back = byId<HTMLCanvasElement>('backdrop')
  const backCtx = back.getContext('2d')!
  back.classList.toggle('on', backdrop !== undefined)
  const session = ruleset.start(chart)
  const timing = { errors: [] as number[], total: 0 }
  session.timing = timing
  const tuneKey = offsetKey(set, listed)
  const labels = new Map(ruleset.tiers.map((tier) => [tier.id, tier.label.toUpperCase()]))
  const position = scroller(chart)
  const bars = barLines(chart)
  const held = layout.map(() => false)
  const drawFrom = layout.map(() => 0)
  const script = auto ? autoEvents(chart) : []
  let scriptAt = 0
  const flashAt = layout.map(() => -Infinity)
  const gripped = layout.map(() => false)
  const wasHeld = layout.map(() => false)
  const releasedAt = layout.map(() => -Infinity)
  const grippedAt = layout.map(() => -Infinity)
  const ungrippedAt = layout.map(() => -Infinity)
  let comboAt = -Infinity
  let comboWas = 0
  let judgeTier = ''
  let fps = 0
  let fpsFrames = 0
  let fpsFrom = performance.now()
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

  const voices = new Map<string, AudioBuffer>()
  const noteSounds: string[][][] = layout.map(() => [])
  const noteVolumes: number[][] = layout.map(() => [])
  if (settings.hitsounds && chart.format === 'osu') {
    const SETS = ['normal', 'normal', 'soft', 'drum']
    const ADDITIONS: [number, string][] = [[2, 'whistle'], [4, 'finish'], [8, 'clap']]
    const sources = new Map<string, Uint8Array>()
    const find = (name: string, own: boolean): string | undefined => {
      const key = `${own ? 'map' : 'skin'}:${name}`
      if (sources.has(key)) return key
      const files = own ? set.files : skin?.files
      for (const extension of ['wav', 'ogg', 'mp3']) {
        const bytes = files?.get(`${name}.${extension}`)
        if (bytes && bytes.length > 0) {
          sources.set(key, bytes)
          return key
        }
      }
      return undefined
    }
    const points = chart.samples ?? []
    let at = 0
    for (const note of chart.notes) {
      while (at + 1 < points.length && points[at + 1].time <= note.time) at++
      const point = points.length > 0 && points[at].time <= note.time ? points[at] : points[0]
      const names: string[] = []
      if (note.sampleFile) {
        const file = note.sampleFile.replace(/\\/g, '/').toLowerCase()
        const bytes = set.files.get(file)
        if (bytes) {
          sources.set(`map:${file}`, bytes)
          names.push(`map:${file}`)
        }
      }
      if (names.length === 0) {
        const base = SETS[note.sampleSet || point?.set || chart.sampleSet || 1] ?? 'normal'
        const extra = note.additionSet ? (SETS[note.additionSet] ?? base) : base
        const index = point?.index ?? 0
        const wanted = [`${base}-hitnormal`]
        for (const [bit, name] of ADDITIONS) if ((note.sounds ?? 0) & bit) wanted.push(`${extra}-hit${name}`)
        for (const name of wanted) {
          const found = (index >= 1 ? find(`${name}${index > 1 ? index : ''}`, true) : undefined) ?? find(name, false)
          if (found) names.push(found)
        }
      }
      noteSounds[note.lane]?.push(names)
      noteVolumes[note.lane]?.push((note.volume || point?.volume || 100) / 100)
    }
    const used = new Set(noteSounds.flat(2))
    await Promise.all(
      [...used].map(async (key) => {
        try {
          voices.set(key, await audio.decodeAudioData(sources.get(key)!.slice().buffer as ArrayBuffer))
        } catch {
          return
        }
      }),
    )
  }
  if (kit) {
    for (const [name, voice] of kit.voices) voices.set(name, voice)
    for (const note of chart.notes) {
      noteSounds[note.lane]?.push(note.sound === undefined ? [] : [`bms:${note.sound}`])
      noteVolumes[note.lane]?.push(1)
    }
  }
  const soundFrom = layout.map(() => 0)
  const ringing = new Map<string, AudioBufferSourceNode>()

  function sound(lane: number) {
    if (voices.size === 0) return
    const objects = session.lanes[lane]
    while (soundFrom[lane] < objects.length - 1 && objects[soundFrom[lane]].done) soundFrom[lane]++
    const names = noteSounds[lane][soundFrom[lane]]
    if (!names) return
    for (const name of names) {
      const voice = voices.get(name)
      if (!voice) continue
      const level = audio.createGain()
      level.gain.value = noteVolumes[lane][soundFrom[lane]]
      level.connect(gain)
      const node = audio.createBufferSource()
      node.buffer = voice
      node.connect(level)
      node.start()
      if (!keyed) continue
      ringing.get(name)?.stop()
      ringing.set(name, node)
    }
  }
  await introduced()
  const startAt = audio.currentTime + LEAD / 1000
  source.start(startAt)
  const latency = (audio.outputLatency || audio.baseLatency || 0) * 1000
  let clock = -LEAD
  let clockAt = performance.now()

  let halted = false
  let failedAt: number | undefined
  let failedFrom = 0
  let shownHealth = 1

  function songTime(now: number): number {
    if (failedAt !== undefined) {
      const spent = Math.min(FAIL_LENGTH, now - failedAt)
      return failedFrom + spent - (spent * spent) / (FAIL_LENGTH * 2)
    }
    if (halted) return clock
    const raw = (audio.currentTime - startAt) * 1000 - latency - settings.offset - chartOffset(tuneKey)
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
    ctx.imageSmoothingQuality = 'medium'
    back.width = width
    back.height = height
  }

  const mineSprites = new Map<string, HTMLCanvasElement>()

  function stampMine(cx: number, cy: number, radius: number, line: number, colour: string) {
    const ratio = window.devicePixelRatio || 1
    const key = `${radius.toFixed(2)}/${line.toFixed(2)}/${colour}/${ratio}`
    const half = Math.ceil(radius + line)
    let sprite = mineSprites.get(key)
    if (!sprite) {
      sprite = document.createElement('canvas')
      sprite.width = sprite.height = Math.ceil(half * 2 * ratio)
      const pen = sprite.getContext('2d')!
      pen.scale(ratio, ratio)
      pen.strokeStyle = colour
      pen.lineWidth = line
      pen.beginPath()
      pen.arc(half, half, radius, 0, Math.PI * 2)
      pen.moveTo(half - radius * 0.45, half - radius * 0.45)
      pen.lineTo(half + radius * 0.45, half + radius * 0.45)
      pen.moveTo(half + radius * 0.45, half - radius * 0.45)
      pen.lineTo(half - radius * 0.45, half + radius * 0.45)
      pen.stroke()
      mineSprites.set(key, sprite)
    }
    ctx.drawImage(sprite, cx - half, cy - half, half * 2, half * 2)
  }

  let place = { orbX: 32, orbY: 20, gaugeX: 92, gaugeY: 24, gaugeWidth: GAUGE, textX: 92, textY: 56 }
  let orbAt = ''
  const WARM_FRAMES = 4
  let warmed = 0
  let glow: CanvasGradient | undefined
  let glowKey = ''

  function glowFor(hitY: number, rise: number): CanvasGradient {
    const key = `${hitY}/${rise}`
    if (!glow || glowKey !== key) {
      glow = ctx.createLinearGradient(0, hitY - rise, 0, hitY)
      glow.addColorStop(0, 'rgba(17, 17, 17, 0)')
      glow.addColorStop(1, 'rgba(17, 17, 17, 0.22)')
      glowKey = key
    }
    return glow
  }

  function draw(time: number) {
    if (look) {
      drawSkinned(look, time)
      return
    }
    const special = chart.keys % 2 === 1 ? chart.keys >> 1 : -1
    const units = COLUMN * (chart.keys + (special < 0 ? 0 : 1))
    const stage = chart.scratch ? Math.min(width / 1280, height / 720) : 0
    const stageX = (width - 1280 * stage) / 2
    const stageY = (height - 720 * stage) / 2
    const scale = stage || Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT, (width * 0.9) / units)
    const widths = layout!.map((_, lane) => (stage ? (lane === 0 ? 70 : lane % 2 === 1 ? 50 : 40) * stage : COLUMN * scale * (lane === special ? 2 : 1)))
    const fieldWidth = widths.reduce((sum, value) => sum + value, 0)
    const left = Math.round(stage ? stageX + 20 * stage : (width - fieldWidth) / 2)
    const starts = widths.map((_, lane) => left + widths.slice(0, lane).reduce((sum, value) => sum + value, 0))
    const TALL = stage ? 12 * stage : NOTE_HEIGHT
    const hitY = stage ? Math.round(stageY + 580 * stage) : Math.round(height - Math.max(70, (height * settings.line) / 100))
    if (stage) {
      if (bga) bga.frame = { x: stageX + 440 * stage, y: stageY + 20 * stage, w: 800 * stage, h: 650 * stage }
      place = {
        orbX: stageX + 460 * stage,
        orbY: stageY + 20 * stage + 16,
        gaugeX: left,
        gaugeY: stageY + 672 * stage,
        gaugeWidth: fieldWidth,
        textX: stageX + 460 * stage + 56,
        textY: stageY + 20 * stage + 36,
      }
    }
    const here = position(time)
    const yOf = (at: number) => hitY - ((position(at) - here) / TIME_RANGE) * hitY

    backdrop?.draw(backCtx, width, height, time - (chart.videoOffset ?? 0), halted)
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

    for (const bar of bars) {
      const y = yOf(bar.time)
      if (y < 0 || y > hitY) continue
      const h = Math.max(1, (bar.major ? 1.7 : 1.2) * scale)
      const alpha = bar.major ? 0.5 : 0.2
      ctx.fillStyle = `rgba(17, 17, 17, ${alpha})`
      ctx.fillRect(left, y - h / 2, fieldWidth, h)
      if (!bar.major) continue
      const reach = 10 * scale
      for (const side of [-1, 1]) {
        const edge = side < 0 ? left : left + fieldWidth
        const fade = ctx.createLinearGradient(edge, 0, edge + side * reach, 0)
        fade.addColorStop(0, `rgba(17, 17, 17, ${alpha * 0.3})`)
        fade.addColorStop(1, 'rgba(17, 17, 17, 0)')
        ctx.fillStyle = fade
        ctx.fillRect(side < 0 ? edge - reach : edge, y - h / 2, reach, h)
      }
    }

    for (let lane = 0; lane < chart.keys; lane++) {
      const objects = session.lanes[lane]
      gripped[lane] = false
      const x = starts[lane] + 3
      const w = widths[lane] - 5
      while (drawFrom[lane] < objects.length) {
        const object = objects[drawFrom[lane]]
        if (yOf(object.end ?? object.start) - TALL <= height && !(object.done && object.hit)) break
        drawFrom[lane]++
      }
      for (let at = drawFrom[lane]; at < objects.length; at++) {
        const object = objects[at]
        let y = yOf(object.start)
        if (y < -TALL) break
        if (object.done && object.hit) continue
        ctx.globalAlpha = object.missed ? 0.3 : 1
        if (object.kind === 'mine') {
          const radius = TALL * 0.55
          stampMine(x + w / 2, y - TALL / 2, radius, 2, INK)
          continue
        }
        if (object.kind === 'lift') {
          ctx.strokeStyle = INK
          ctx.lineWidth = 2
          ctx.strokeRect(x + 1, y - TALL + 1, w - 2, TALL - 2)
          continue
        }
        if (object.end !== undefined) {
          if (object.holding && !object.missed) {
            y = Math.min(y, hitY)
            gripped[lane] = true
          }
          const top = Math.min(yOf(object.end), y) - TALL
          ctx.fillStyle = object.holding && !object.missed ? MUTE : BODY
          ctx.fillRect(x + 6, top, w - 12, y - top)
          if (object.kind === 'roll') {
            ctx.fillStyle = PAPER
            for (let line = y - TALL - 8; line > top; line -= 10) ctx.fillRect(x + 6, line, w - 12, 3)
          }
        }
        ctx.fillStyle = INK
        ctx.fillRect(x, y - TALL, w, TALL)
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
      ctx.globalAlpha = 1 - age
      ctx.fillStyle = glowFor(hitY, rise)
      ctx.fillRect(x, hitY - rise, w, rise)
      ctx.globalAlpha = 1
      if (gripped[lane]) continue
      const grow = 14 * scale * (1 - Math.pow(1 - age, 3))
      ctx.globalAlpha = 1 - age
      ctx.strokeStyle = INK
      ctx.lineWidth = 2
      ctx.strokeRect(x - grow, hitY - TALL - grow, w + grow * 2, TALL + grow * 2)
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
      ctx.fillText(lane === 0 && spare ? `${keyLabel(layout![0])} ${keyLabel(spare)}` : keyLabel(layout![lane]), x + widths[lane] / 2, hitY + 28)
    }

    const centre = left + fieldWidth / 2
    if (warmed < WARM_FRAMES) {
      warmed++
      ctx.globalAlpha = 0.01
      ctx.fillStyle = glowFor(hitY, hitY * 0.32)
      ctx.fillRect(starts[0], hitY - hitY * 0.32, widths[0], hitY * 0.32)
      ctx.strokeStyle = INK
      ctx.lineWidth = 2
      ctx.strokeRect(starts[0], hitY - TALL * 2, widths[0], TALL)
      stampMine(centre, hitY - TALL * 2, TALL * 0.55, 2, INK)
      ctx.fillStyle = INK
      ctx.font = `800 ${Math.round(Math.min(72, height * 0.09))}px ${SANS}`
      ctx.fillText('0123456789', centre, height * 0.3)
      ctx.font = `700 14px ${MONO}`
      let line = 0
      for (const label of labels.values()) ctx.fillText(label, centre, height * 0.3 + 20 * ++line)
      ctx.font = `800 36px ${SANS}`
      ctx.fillText('0123456789', centre, height * 0.3 - 60)
      ctx.globalAlpha = 1
    }
    if (session.combo > 0 && !stage) {
      ctx.fillStyle = INK
      ctx.font = `800 ${Math.round(Math.min(72, height * 0.09))}px ${SANS}`
      ctx.fillText(String(session.combo), centre, height * 0.3)
    }
    const fade = 1 - (time - judgeAt) / JUDGE_FADE
    if (fade > 0) {
      ctx.globalAlpha = fade
      ctx.fillStyle = INK
      ctx.font = stage ? `700 ${Math.round(26 * stage)}px ${MONO}` : `700 14px ${MONO}`
      if (stage) ctx.fillText(session.combo > 0 ? `${judgeText} ${session.combo}` : judgeText, centre, stageY + 460 * stage)
      else ctx.fillText(judgeText, centre, height * 0.3 + Math.min(56, height * 0.07))
      ctx.globalAlpha = 1
    }

    hud(time)
  }

  function pick(frames: Frames, age: number, length: number, loop: boolean): ImageBitmap {
    const at = Math.max(0, Math.floor(age / length))
    return frames.images[loop ? at % frames.images.length : Math.min(at, frames.images.length - 1)]
  }

  function drawSkinned(look: StageLook, time: number) {
    const units = look.columns.reduce((sum, column) => sum + column.width + column.gap, 0)
    const scale = Math.min(height / STAGE_HEIGHT, (width * 0.9) / units)
    const fieldWidth = units * scale
    const left = Math.round((width - fieldWidth) / 2)
    const widths = look.columns.map((column) => column.width * scale)
    const starts: number[] = []
    look.columns.reduce((x, column, lane) => {
      starts[lane] = x + column.gap * scale
      return starts[lane] + widths[lane]
    }, left)
    const hitY = Math.round(height - look.hitPosition * scale)
    const centre = left + fieldWidth / 2
    const here = position(time)
    const yOf = (at: number) => hitY - ((position(at) - here) / TIME_RANGE) * hitY
    const noteHeight = (image: ImageBitmap) => (image.height / image.width) * look.noteHeightWidth * scale
    const natural = (frames: Frames, image: ImageBitmap) => image.height * frames.scale * scale

    backdrop?.draw(backCtx, width, height, time - (chart.videoOffset ?? 0), halted)
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = backdrop ? 'rgba(0, 0, 0, 0.7)' : STAGE
    ctx.fillRect(0, 0, width, height)

    for (const [side, frames] of [[-1, look.left], [1, look.right]] as const) {
      if (!frames) continue
      const image = frames.images[0]
      const w = image.width * frames.scale * scale
      ctx.drawImage(image, side < 0 ? left - w : left + fieldWidth, 0, w, height)
    }
    for (let lane = 0; lane < chart.keys; lane++) {
      const column = look.columns[lane]
      ctx.fillStyle = column.background
      const from = Math.round(starts[lane] - (column.gap * scale) / 2)
      const to = Math.round(starts[lane] + widths[lane] + ((look.columns[lane + 1]?.gap ?? 0) * scale) / 2)
      ctx.fillRect(from, 0, to - from, height)
    }
    ctx.fillStyle = look.lineColour
    for (let lane = 0; lane < chart.keys; lane++) {
      const column = look.columns[lane]
      if (column.lineLeft > 0) ctx.fillRect(starts[lane], 0, column.lineLeft * scale, hitY)
      if (column.lineRight > 0) ctx.fillRect(starts[lane] + widths[lane] - column.lineRight * scale, 0, column.lineRight * scale, hitY)
    }
    if (look.barHeight > 0) {
      ctx.fillStyle = look.barColour
      const h = Math.max(1, look.barHeight * scale)
      for (const bar of bars) {
        const y = yOf(bar.time)
        if (y >= 0 && y <= hitY) ctx.fillRect(left, y - h / 2, fieldWidth, h)
      }
    }
    if (look.hint) {
      const image = look.hint.images[0]
      const h = natural(look.hint, image) * 0.9 * 1.6025
      ctx.drawImage(image, left, hitY - h / 2, fieldWidth, h)
    }
    if (look.judgementLine) {
      ctx.globalAlpha = 0.9
      ctx.fillStyle = look.judgementColour
      ctx.fillRect(left, hitY - scale / 2, fieldWidth, Math.max(1, scale))
      ctx.globalAlpha = 1
    }

    for (let lane = 0; lane < chart.keys; lane++) {
      if (held[lane] !== wasHeld[lane]) {
        wasHeld[lane] = held[lane]
        if (!held[lane]) releasedAt[lane] = time
      }
      const light = look.columns[lane].light
      if (!light) continue
      const fall = held[lane] ? 0 : (time - releasedAt[lane]) / 250
      if (fall >= 1 || fall < 0) continue
      const image = pick(light, time, look.lightFrame, true)
      const h = natural(light, image) * (1 - fall)
      ctx.globalAlpha = 1 - fall
      ctx.drawImage(image, starts[lane], height - look.lightPosition * scale - h, widths[lane], h)
      ctx.globalAlpha = 1
    }

    const keys = () => {
      for (let lane = 0; lane < chart.keys; lane++) {
        const column = look.columns[lane]
        const frames = held[lane] ? (column.keyDown ?? column.key) : column.key
        if (!frames) continue
        const image = frames.images[0]
        const h = natural(frames, image)
        ctx.drawImage(image, starts[lane], height - h, widths[lane], h)
      }
    }
    if (look.keysUnderNotes) keys()

    for (let lane = 0; lane < chart.keys; lane++) {
      const objects = session.lanes[lane]
      const column = look.columns[lane]
      const x = starts[lane]
      const w = widths[lane]
      const reach = w * 4
      const wasGripped = gripped[lane]
      gripped[lane] = false
      while (drawFrom[lane] < objects.length) {
        const object = objects[drawFrom[lane]]
        if (yOf(object.end ?? object.start) - reach <= height && !(object.done && object.hit)) break
        drawFrom[lane]++
      }
      for (let at = drawFrom[lane]; at < objects.length; at++) {
        const object = objects[at]
        let y = yOf(object.start)
        if (y < -reach) break
        if (object.done && object.hit) continue
        ctx.globalAlpha = object.missed ? 0.4 : 1
        const stamp = (frames: Frames | undefined, bottom: number, flipped: boolean) => {
          if (!frames) {
            ctx.fillStyle = '#fff'
            ctx.fillRect(x, bottom - NOTE_HEIGHT * scale, w, NOTE_HEIGHT * scale)
            return NOTE_HEIGHT * scale
          }
          const image = pick(frames, time, look.noteFrame, true)
          const h = noteHeight(image)
          if (flipped) {
            ctx.save()
            ctx.translate(0, bottom - h / 2)
            ctx.scale(1, -1)
            ctx.drawImage(image, x, -h / 2, w, h)
            ctx.restore()
          } else ctx.drawImage(image, x, bottom - h, w, h)
          return h
        }
        if (object.kind === 'mine') {
          const radius = Math.min(w, NOTE_HEIGHT * scale * 2) * 0.3
          stampMine(x + w / 2, y - radius, radius, Math.max(2, 2 * scale), '#fff')
          continue
        }
        if (object.end === undefined) {
          stamp(column.note, y, false)
          continue
        }
        const active = object.holding && !object.missed
        if (active) {
          y = Math.min(y, hitY)
          gripped[lane] = true
        }
        const end = Math.min(yOf(object.end), y)
        const headHeight = column.head ? noteHeight(column.head.images[0]) : NOTE_HEIGHT * scale
        const tailHeight = column.tail ? noteHeight(column.tail.images[0]) : NOTE_HEIGHT * scale
        const top = end - tailHeight / 2
        const bottom = y - headHeight / 2
        if (bottom > top) {
          if (!column.body) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.6)'
            ctx.fillRect(x + w * 0.1, top, w * 0.8, bottom - top)
          } else {
            const image = active ? pick(column.body, time, 30, true) : column.body.images[0]
            const tile = image.height * (w / image.width)
            const from = Math.max(top, 0)
            const to = Math.min(bottom, height)
            if (look.stretchBody || tile < 8) ctx.drawImage(image, x, top, w, bottom - top)
            else {
              for (let row = top + Math.floor((from - top) / tile) * tile; row < to; row += tile) {
                const a = Math.max(row, from)
                const b = Math.min(row + tile, to)
                if (b > a) ctx.drawImage(image, 0, ((a - row) / tile) * image.height, image.width, ((b - a) / tile) * image.height, x, a, w, b - a)
              }
            }
          }
        }
        stamp(column.tail, end, true)
        stamp(column.head, y, false)
      }
      ctx.globalAlpha = 1
      if (gripped[lane] && !wasGripped) grippedAt[lane] = time
      if (!gripped[lane] && wasGripped) ungrippedAt[lane] = time
    }

    if (!look.keysUnderNotes) keys()

    ctx.globalCompositeOperation = 'lighter'
    for (let lane = 0; lane < chart.keys; lane++) {
      const column = look.columns[lane]
      const x = starts[lane] + widths[lane] / 2
      const burst = (frames: Frames, image: ImageBitmap, size: number, alpha: number) => {
        const w = image.width * frames.scale * scale * size
        const h = image.height * frames.scale * scale * size
        ctx.globalAlpha = Math.min(1, Math.max(0, alpha))
        ctx.drawImage(image, x - w / 2, hitY - h / 2, w, h)
      }
      if (look.holdLight) {
        const length = Math.max(1000 / 60, 170 / look.holdLight.images.length)
        if (gripped[lane]) {
          const age = time - grippedAt[lane]
          burst(look.holdLight, pick(look.holdLight, age, length, true), column.holdLightScale, age / 80)
        } else {
          const gone = time - ungrippedAt[lane]
          if (gone >= 0 && gone < 120) burst(look.holdLight, pick(look.holdLight, time - grippedAt[lane], length, true), column.holdLightScale, 1 - gone / 120)
        }
      }
      const age = time - flashAt[lane]
      if (look.explosion && age >= 0 && age < 200) {
        const length = Math.max(1000 / 60, 170 / look.explosion.images.length)
        burst(look.explosion, pick(look.explosion, age, length, false), column.explosionScale, age < 80 ? age / 80 : 1 - (age - 80) / 120)
      }
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'

    if (look.bottom) {
      const image = pick(look.bottom, time, look.noteFrame, true)
      const w = image.width * look.bottom.scale * scale * 1.6
      const h = natural(look.bottom, image) * 1.6
      ctx.drawImage(image, centre - w / 2, height - h, w, h)
    }

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const comboY = look.comboPosition * scale
    if (session.combo > 0) {
      const pop = 1 + 0.4 * Math.pow(1 - Math.min(1, Math.max(0, (time - comboAt) / 300)), 3)
      const text = String(session.combo)
      if (look.digits) {
        const digits = [...text].map((digit) => look.digits![Number(digit)])
        const sizes = digits.map((frames) => frames.images[0].width * frames.scale * scale)
        const overlap = look.comboOverlap * scale
        let x = centre - (sizes.reduce((sum, size) => sum + size, 0) - overlap * (digits.length - 1)) / 2
        digits.forEach((frames, at) => {
          const h = natural(frames, frames.images[0]) * pop
          ctx.drawImage(frames.images[0], x, comboY - h / 2, sizes[at], h)
          x += sizes[at] - overlap
        })
      } else {
        ctx.fillStyle = '#fff'
        ctx.font = `800 ${Math.round(48 * scale * pop)}px ${SANS}`
        ctx.fillText(text, centre, comboY)
      }
    }

    const age = time - judgeAt
    if (age >= 0 && age < 220) {
      const frames = look.hits[judgeTier]
      const miss = judgeTier === 'miss'
      const grow = miss
        ? 1 + 0.2 * Math.pow(1 - Math.min(1, age / 100), 2)
        : age < 40
          ? 0.8 + (0.2 * age) / 40
          : age < 80
            ? 0.85 - (0.15 * (age - 40)) / 40
            : age < 180
              ? 0.7
              : 0.7 - (0.3 * Math.pow((age - 180) / 40, 2))
      ctx.globalAlpha = age < 20 ? age / 20 : age < 180 ? 1 : 1 - (age - 180) / 40
      const y = look.scorePosition * scale
      if (frames) {
        const image = pick(frames, age, 50, true)
        const w = image.width * frames.scale * scale * grow
        const h = natural(frames, image) * grow
        ctx.drawImage(image, centre - w / 2, y - h / 2, w, h)
      } else {
        ctx.fillStyle = '#fff'
        ctx.font = `700 ${Math.round(22 * scale * grow)}px ${MONO}`
        ctx.fillText(judgeText, centre, y)
      }
      ctx.globalAlpha = 1
    }

    hud(time)
  }

  function countdown(progress: number, count: number) {
    const x = width / 2
    const y = height / 2
    ctx.globalAlpha = 0.2 + (0.8 * count) / RESUME_COUNT
    ctx.fillStyle = PAPER
    ctx.beginPath()
    ctx.arc(x, y, 100, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = INK
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.arc(x, y, 75, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, Math.max(0, progress)))
    ctx.stroke()
    if (progress >= 0) {
      ctx.fillStyle = INK
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `300 70px ${SANS}`
      ctx.fillText(String(Math.max(1, count)), x, y + 4)
    }
    ctx.globalAlpha = 1
  }

  function hud(time: number) {
    const score = String(session.score).padStart(ruleset.maxScore > 0 ? 7 : 4, '0')
    const lines = [`${chart.title} / ${chart.version}`.toUpperCase(), auto ? 'AUTOPLAY  ESC QUIT' : 'ESC PAUSE']
    if (fps > 0) lines.push(`${fps} FPS`)
    if (notice) lines.push(notice)
    const corner = `${Math.round(place.orbX)}/${Math.round(place.orbY)}`
    if (corner !== orbAt) {
      orbAt = corner
      moveCorner(place.orbX, place.orbY)
    }
    ctx.textBaseline = 'alphabetic'
    const ink = look ? STAGE_INK : INK
    const paper = look ? STAGE : PAPER
    const mute = look ? STAGE_MUTE : MUTE
    if (backdrop) {
      ctx.fillStyle = paper
      ctx.font = `800 36px ${SANS}`
      const scoreWidth = ctx.measureText(score).width
      ctx.fillRect(width - 56 - scoreWidth, 20, scoreWidth + 32, 84)
      ctx.font = `12px ${MONO}`
      const linesWidth = Math.max(...lines.map((line) => ctx.measureText(line).width))
      if (place.textX === place.gaugeX) ctx.fillRect(16, 12, place.gaugeX + Math.max(linesWidth, GAUGE), lines.length * 20 + 36)
      else ctx.fillRect(place.orbX - 12, place.textY - 24, place.textX - place.orbX + linesWidth + 24, Math.max(52, lines.length * 20 + 12))
    }
    ctx.textAlign = 'right'
    ctx.fillStyle = ink
    ctx.font = `800 36px ${SANS}`
    ctx.fillText(score, width - 40, 64)
    ctx.fillStyle = mute
    ctx.font = `12px ${MONO}`
    ctx.fillText(`${(session.accuracy * 100).toFixed(2)}%  ${session.rank}`, width - 40, 88)
    ctx.textAlign = 'left'
    lines.forEach((line, at) => ctx.fillText(line, place.textX, place.textY + at * 20))

    shownHealth += (session.health - shownHealth) * 0.2
    ctx.fillStyle = look ? '#333' : FAINT
    ctx.fillRect(place.gaugeX, place.gaugeY, place.gaugeWidth, 6)
    ctx.fillStyle = ink
    ctx.fillRect(place.gaugeX, place.gaugeY, place.gaugeWidth * Math.min(1, Math.max(0, shownHealth)), 6)
    if (session.border !== undefined) {
      ctx.fillRect(place.gaugeX + place.gaugeWidth * session.border, place.gaugeY - 4, 1, 14)
      ctx.textAlign = 'right'
      ctx.fillStyle = mute
      ctx.fillText(`${Math.floor(session.health * 100)}%`, place.gaugeX + place.gaugeWidth, place.gaugeY - 8)
      ctx.textAlign = 'left'
      ctx.fillStyle = ink
    }

    ctx.fillStyle = ink
    ctx.fillRect(0, 0, width * Math.min(1, Math.max(0, time / (endAt + OUTRO))), 2)
  }

  return new Promise((resolve) => {
    let frame = 0
    let over = false
    let phase: 'play' | 'paused' | 'resuming' | 'failing' | 'failed' = 'play'
    let pausedAt: number | undefined
    let resumeFrom = 0
    let unfocused = false
    let chosen = 0
    const firstNote = chart.notes[0]?.time ?? 0
    const menu = byId('pause')
    const every = [...menu.querySelectorAll<HTMLButtonElement>('.pause-item')]
    let items = every
    const heading = menu.querySelector('h2')!
    const veil = byId('veil')
    const button = byId('orb-pause')
    const info = byId('pause-info')

    function eventTime(event: KeyboardEvent): number {
      const now = performance.now()
      return songTime(now) - (now - event.timeStamp)
    }

    function resting(time: number): boolean {
      if (time < firstNote || time > chart.duration) return true
      return (chart.breaks ?? []).some((rest) => time >= rest.start && time <= rest.end)
    }

    function choose(at: number) {
      chosen = (at + items.length) % items.length
      items.forEach((item, index) => item.classList.toggle('on', index === chosen))
    }

    function progressText(time: number): string {
      const progress = Math.round(Math.min(1, Math.max(0, (time - firstNote) / Math.max(1, chart.duration - firstNote))) * 100)
      return `Retries ${retries} / Song progress ${progress}%`
    }

    function dress(failed: boolean) {
      heading.textContent = failed ? 'Failed' : 'Paused'
      every[0].hidden = failed
      items = failed ? every.slice(1) : every
      choose(0)
    }

    function fail(now: number) {
      drop()
      failedFrom = songTime(now)
      failedAt = now
      phase = 'failing'
      source.playbackRate.setValueAtTime(1, audio.currentTime)
      source.playbackRate.linearRampToValueAtTime(0.01, audio.currentTime + FAIL_LENGTH / 1000)
      gain.gain.setTargetAtTime(0, audio.currentTime + FAIL_LENGTH / 2000, FAIL_LENGTH / 6000)
      screen.classList.add('failing')
    }

    function failed() {
      if (phase !== 'failing') return
      phase = 'failed'
      void audio.suspend()
      info.textContent = progressText(failedFrom)
      dress(true)
      showMenu(true)
    }

    function showMenu(on: boolean) {
      veil.classList.toggle('on', on)
      menu.inert = !on
      screen.classList.toggle('halt', on)
      if (on) toCentre('menu')
      else toCorner(look !== undefined)
    }

    function pause(): boolean {
      if (over || auto || (phase !== 'play' && phase !== 'resuming')) return false
      const time = songTime(performance.now())
      if (phase === 'play' && !resting(time) && pausedAt !== undefined && time < pausedAt + PAUSE_COOLDOWN) return false
      drop()
      clock = time
      halted = true
      phase = 'paused'
      pausedAt = time
      void audio.suspend()
      info.textContent = progressText(time)
      dress(false)
      showMenu(true)
      return true
    }

    function carryOn() {
      void audio.resume().then(() => {
        if (over || phase !== 'resuming') return
        clockAt = performance.now()
        halted = false
        phase = 'play'
        if (unfocused) pause()
      })
    }

    function resume() {
      if (phase !== 'paused') return
      phase = 'resuming'
      showMenu(false)
      resumeFrom = performance.now() + RESUME_DELAY
      if (resting(clock)) {
        resumeFrom = -Infinity
        carryOn()
      }
    }

    function act(name: string | undefined) {
      if (name === 'continue') resume()
      else if (name === 'retry') finish('retry')
      else if (name === 'quit') leave()
    }

    function leave() {
      document.body.classList.add('leaving')
      window.setTimeout(() => document.body.classList.remove('leaving'), LEAVE)
      finish(null, LEAVE)
    }

    function tap() {
      if (auto) finish(null)
      else pause()
    }

    function click(event: MouseEvent) {
      const item = (event.target as HTMLElement).closest<HTMLButtonElement>('.pause-item')
      if (item && (phase === 'paused' || phase === 'failed')) act(item.dataset.act)
    }

    function hover(event: MouseEvent) {
      const at = items.indexOf((event.target as HTMLElement).closest<HTMLButtonElement>('.pause-item')!)
      if (at >= 0) choose(at)
    }

    function down(event: KeyboardEvent) {
      if (event.code === 'Escape') {
        event.preventDefault()
        if (auto) finish(null)
        else if (event.repeat) return
        else if (phase === 'paused') resume()
        else if (phase === 'failing') failed()
        else if (phase === 'failed') leave()
        else pause()
        return
      }
      if (phase === 'paused' || phase === 'failed') {
        if (event.code === 'ArrowUp' || event.code === 'ArrowDown') choose(chosen + (event.code === 'ArrowUp' ? -1 : 1))
        else if (event.code === 'Enter' || event.code === 'NumpadEnter') act(items[chosen].dataset.act)
        else return
        event.preventDefault()
        return
      }
      const lane = laneOf(event.code)
      if (lane < 0 || event.metaKey || ((event.ctrlKey || event.altKey) && !modified)) return
      event.preventDefault()
      if (event.repeat || auto || pressed.has(event.code) || phase !== 'play') return
      const time = eventTime(event)
      pressed.add(event.code)
      held[lane] = true
      session.advance(time)
      sound(lane)
      if (!owner[lane] || !session.lanes[lane][soundFrom[lane]]?.holding) owner[lane] = event.code
      session.press(lane, time)
    }

    function up(event: KeyboardEvent) {
      const lane = laneOf(event.code)
      if (lane < 0 || auto || !pressed.delete(event.code)) return
      const others = [...pressed].some((code) => laneOf(code) === lane)
      if (owner[lane] !== event.code) {
        held[lane] = others
        return
      }
      owner[lane] = undefined
      const time = eventTime(event)
      held[lane] = others
      session.advance(time)
      session.release(lane, time)
    }

    function drop() {
      if (auto) return
      const time = songTime(performance.now())
      pressed.clear()
      held.forEach((isHeld, lane) => {
        if (isHeld) session.release(lane, time)
        held[lane] = false
      })
    }

    function blur() {
      drop()
      unfocused = true
      guard()
    }

    function focus() {
      unfocused = false
    }

    function guard() {
      if (over || !unfocused || auto) return
      if (phase === 'paused' || phase === 'failing' || phase === 'failed') return
      if (phase !== 'play' || resting(songTime(performance.now())) || !pause()) window.setTimeout(guard, 50)
    }

    function finish(result: Session | 'retry' | null, hold = 0) {
      if (over) return
      over = true
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      menu.removeEventListener('click', click)
      menu.removeEventListener('mousemove', hover)
      button.removeEventListener('click', tap)
      veil.classList.remove('on')
      menu.inert = true
      screen.classList.remove('halt')
      if (result === 'retry') toCentre('intro')
      else if (result === null) dismiss(hold)
      window.removeEventListener('resize', resize)
      gain.gain.setTargetAtTime(0, audio.currentTime, FADE / 4000)
      window.setTimeout(() => void audio.close(), FADE)
      if (result === 'retry') {
        screen.classList.remove('failing')
        backdrop?.close()
        resolve(result)
        return
      }
      screen.classList.remove('on')
      window.setTimeout(() => screen.classList.remove('failing'), FADE)
      window.setTimeout(() => {
        backdrop?.close()
        back.classList.remove('on')
      }, FADE)
      resolve(result)
    }

    function tick(now: number) {
      fpsFrames++
      if (now - fpsFrom >= 500) {
        fps = Math.round((fpsFrames * 1000) / (now - fpsFrom))
        fpsFrames = 0
        fpsFrom = now
      }
      const time = songTime(now)
      if (failedAt !== undefined) {
        draw(time)
        if (now - failedAt >= FAIL_LENGTH) failed()
        frame = requestAnimationFrame(tick)
        return
      }
      if (halted) {
        draw(time)
        if (phase === 'resuming') {
          const progress = (now - resumeFrom) / RESUME_COUNTDOWN
          const count = Math.min(RESUME_COUNT, Math.max(0, RESUME_COUNT - Math.floor(Math.max(0, progress) * RESUME_COUNT)))
          if (resumeFrom > 0) {
            if (count === 0) {
              resumeFrom = -Infinity
              carryOn()
            } else countdown(progress, count)
          }
        }
        frame = requestAnimationFrame(tick)
        return
      }
      while (scriptAt < script.length && script[scriptAt].time <= time) {
        const event = script[scriptAt++]
        held[event.lane] = event.down
        session.advance(event.time)
        if (event.down) sound(event.lane)
        if (event.down) session.press(event.lane, event.time)
        else session.release(event.lane, event.time)
      }
      session.advance(time)
      for (const judged of session.drain()) {
        if (judged.timed) timing.errors.push(judged.offset)
        timing.total++
        if (judged.flash ?? judged.tier !== 'miss') flashAt[judged.lane] = time
        if (!judged.quiet && session.combo === 0) bga?.miss(time)
        if (judged.quiet) continue
        judgeText = labels.get(judged.tier) ?? judged.tier
        judgeTier = judged.tier
        judgeAt = time
      }
      if (session.combo !== comboWas) {
        if (session.combo > comboWas) comboAt = time
        comboWas = session.combo
      }
      if (session.failed && !auto) fail(now)
      draw(time)
      if (time > endAt + OUTRO) finish(session)
      else frame = requestAnimationFrame(tick)
    }

    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    menu.addEventListener('click', click)
    menu.addEventListener('mousemove', hover)
    button.addEventListener('click', tap)
    window.addEventListener('resize', resize)
    screen.classList.add('on')
    toCorner(look !== undefined)
    resize()
    frame = requestAnimationFrame(tick)
  })
}
