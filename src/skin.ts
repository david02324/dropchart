import { unzip } from 'fflate'
import { run } from './library.ts'
import { save, settings } from './settings.ts'

const UNIT = 1.6
const DEFAULT_WIDTH = 30 * UNIT
const STORE = 'skins'

export interface Frames {
  images: ImageBitmap[]
  scale: number
}

export interface ColumnLook {
  width: number
  gap: number
  note?: Frames
  head?: Frames
  tail?: Frames
  body?: Frames
  key?: Frames
  keyDown?: Frames
  light?: Frames
  background: string
  lineLeft: number
  lineRight: number
  explosionScale: number
  holdLightScale: number
}

export interface StageLook {
  keys: number
  columns: ColumnLook[]
  hitPosition: number
  lightPosition: number
  comboPosition: number
  scorePosition: number
  noteHeightWidth: number
  judgementLine: boolean
  keysUnderNotes: boolean
  stretchBody: boolean
  lineColour: string
  barColour: string
  barHeight: number
  judgementColour: string
  lightFrame: number
  noteFrame: number
  comboOverlap: number
  left?: Frames
  right?: Frames
  bottom?: Frames
  hint?: Frames
  explosion?: Frames
  holdLight?: Frames
  hits: Record<string, Frames | undefined>
  digits?: Frames[]
}

interface Mania {
  keys: number
  columnWidth: number[]
  columnSpacing: number[]
  columnLineWidth: number[]
  explosionWidth: number[]
  holdLightWidth: number[]
  barHeight: number
  hitPosition: number
  lightPosition: number
  comboPosition: number
  scorePosition: number
  noteHeightWidth: number
  judgementLine: boolean
  keysUnderNotes: boolean
  lightFramePerSecond: number
  bodyStyle?: number
  colours: Map<string, number[]>
  images: Map<string, string>
}

export interface Skin {
  id: number
  name: string
  files: Map<string, Uint8Array>
  version: number
  framerate: number
  comboPrefix: string
  comboOverlap: number
  cursorCentre: boolean
  mania: Map<number, Mania>
  looks: Map<number, Promise<StageLook>>
  bitmaps: Map<string, Promise<{ image: ImageBitmap; scale: number } | undefined>>
}

function blank(keys: number): Mania {
  return {
    keys,
    columnWidth: new Array(keys).fill(DEFAULT_WIDTH),
    columnSpacing: new Array(Math.max(0, keys - 1)).fill(0),
    columnLineWidth: new Array(keys + 1).fill(2),
    explosionWidth: new Array(keys).fill(0),
    holdLightWidth: new Array(keys).fill(0),
    hitPosition: (480 - 402) * UNIT,
    barHeight: 1.2,
    lightPosition: (480 - 413) * UNIT,
    comboPosition: 111 * UNIT,
    scorePosition: 300 * UNIT,
    noteHeightWidth: 0,
    judgementLine: true,
    keysUnderNotes: false,
    lightFramePerSecond: 60,
    colours: new Map(),
    images: new Map(),
  }
}

function fill(text: string, into: number[], scale: number) {
  text.split(',').forEach((part, at) => {
    if (at >= into.length) return
    const value = Number(part)
    into[at] = (Number.isFinite(value) ? value : 0) * scale
  })
}

function applyMania(config: Mania, key: string, value: string) {
  const number = Number(value)
  if (key === 'ColumnLineWidth') fill(value, config.columnLineWidth, 1)
  else if (key === 'ColumnSpacing') fill(value, config.columnSpacing, UNIT)
  else if (key === 'ColumnWidth') fill(value, config.columnWidth, UNIT)
  else if (key === 'LightingNWidth') fill(value, config.explosionWidth, UNIT)
  else if (key === 'LightingLWidth') fill(value, config.holdLightWidth, UNIT)
  else if (key === 'HitPosition') config.hitPosition = (480 - Math.min(480, Math.max(240, number))) * UNIT
  else if (key === 'BarlineHeight') config.barHeight = Number.isFinite(number) ? number : 1.2
  else if (key === 'LightPosition') config.lightPosition = (480 - number) * UNIT
  else if (key === 'ComboPosition') config.comboPosition = number * UNIT
  else if (key === 'ScorePosition') config.scorePosition = number * UNIT
  else if (key === 'JudgementLine') config.judgementLine = value === '1'
  else if (key === 'KeysUnderNotes') config.keysUnderNotes = value === '1'
  else if (key === 'NoteBodyStyle') config.bodyStyle = number
  else if (key === 'WidthForNoteHeightScale') config.noteHeightWidth = number * UNIT
  else if (key === 'LightFramePerSecond') config.lightFramePerSecond = number > 0 ? number : 24
  else if (key.startsWith('Colour')) config.colours.set(key, value.split(',').map(Number))
  else if (/^(NoteImage|KeyImage|Hit|Stage|Lighting)/.test(key)) config.images.set(key, value)
}

function readIni(text: string, skin: Skin) {
  let section = ''
  let block: [string, string][] = []
  const flush = () => {
    if (section !== 'Mania') return
    const keys = Number(block.find(([key]) => key === 'Keys')?.[1])
    if (!Number.isInteger(keys) || keys < 1 || keys > 20 || skin.mania.has(keys)) return
    const config = blank(keys)
    for (const [key, value] of block) if (Number.isFinite(config.keys)) applyMania(config, key, value)
    skin.mania.set(keys, config)
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('//')) continue
    const header = /^\[(\w+)\]$/.exec(line)
    if (header) {
      flush()
      section = header[1]
      block = []
      continue
    }
    const at = line.indexOf(':')
    if (at <= 0) continue
    const key = line.slice(0, at).trim()
    const value = line.slice(at + 1).split('//')[0].trim()
    if (section === 'Mania') block.push([key, value])
    else if (section === 'General' && key === 'Version') skin.version = value === 'latest' ? 99 : Number(value) || 1
    else if (section === 'General' && key === 'AnimationFramerate') skin.framerate = Number(value) || 0
    else if (section === 'General' && key === 'Name' && value) skin.name = value
    else if (section === 'General' && key === 'CursorCentre') skin.cursorCentre = value !== '0'
    else if (section === 'Fonts' && key === 'ComboPrefix' && value) skin.comboPrefix = value
    else if (section === 'Fonts' && key === 'ComboOverlap') skin.comboOverlap = Number(value) || 0
  }
  flush()
}

export async function parseSkin(name: string, data: Uint8Array, id: number): Promise<Skin> {
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(data, (error, files) => (error ? reject(error) : resolve(files)))
  })
  const names = Object.keys(entries)
  const ini = names.filter((path) => /(^|\/)skin\.ini$/i.test(path)).sort((a, b) => a.length - b.length)[0]
  const root = ini ? ini.slice(0, ini.length - 'skin.ini'.length) : ''
  const files = new Map<string, Uint8Array>()
  for (const path of names) {
    if (path.startsWith(root) && entries[path].length > 0) files.set(path.slice(root.length).toLowerCase(), entries[path])
  }
  const skin: Skin = {
    id,
    name: name.replace(/\.(osk|zip)$/i, ''),
    files,
    version: ini ? 1 : 99,
    framerate: 0,
    comboPrefix: 'score',
    comboOverlap: 0,
    cursorCentre: true,
    mania: new Map(),
    looks: new Map(),
    bitmaps: new Map(),
  }
  if (ini) readIni(new TextDecoder('utf-8').decode(entries[ini]), skin)
  if (![...files.keys()].some((path) => path.endsWith('.png'))) throw new Error(`No images in ${name}`)
  return skin
}

const TIFF_ROWS = 8192

async function tiff(bytes: Uint8Array): Promise<ImageBitmap | undefined> {
  if (bytes.length < 16 || bytes[0] !== 0x49 || bytes[1] !== 0x49 || bytes[2] !== 42) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    const directory = view.getUint32(4, true)
    const tags = new Map<number, { type: number; count: number; at: number }>()
    for (let entry = 0; entry < view.getUint16(directory, true); entry++) {
      const at = directory + 2 + entry * 12
      tags.set(view.getUint16(at, true), { type: view.getUint16(at + 2, true), count: view.getUint32(at + 4, true), at: at + 8 })
    }
    const value = (tag: number, fallback: number) => {
      const found = tags.get(tag)
      if (!found) return fallback
      const inline = found.count * (found.type === 3 ? 2 : 4) <= 4
      const at = inline ? found.at : view.getUint32(found.at, true)
      return found.type === 3 ? view.getUint16(at, true) : view.getUint32(at, true)
    }
    const width = value(256, 0)
    const height = Math.min(value(257, 0), TIFF_ROWS)
    const samples = value(277, 1)
    const strips = tags.get(273)
    if (!strips || strips.count !== 1 || value(259, 1) !== 1 || value(258, 8) !== 8 || samples < 3 || width < 1 || height < 1) return undefined
    const start = value(273, 0)
    if (start + width * height * samples > bytes.length) return undefined
    const associated = value(338, 0) === 1
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let at = 0, from = start; at < pixels.length; at += 4, from += samples) {
      const alpha = samples >= 4 ? bytes[from + 3] : 255
      const lift = associated && alpha > 0 ? 255 / alpha : 1
      pixels[at] = bytes[from] * lift
      pixels[at + 1] = bytes[from + 1] * lift
      pixels[at + 2] = bytes[from + 2] * lift
      pixels[at + 3] = alpha
    }
    return await createImageBitmap(new ImageData(pixels, width, height))
  } catch {
    return undefined
  }
}

function bitmap(skin: Skin, path: string): Promise<{ image: ImageBitmap; scale: number } | undefined> {
  let found = skin.bitmaps.get(path)
  if (!found) {
    found = (async () => {
      for (const [suffix, scale] of [['@2x', 0.5], ['', 1]] as const) {
        const bytes = skin.files.get(`${path}${suffix}.png`)
        if (!bytes) continue
        try {
          return { image: await createImageBitmap(new Blob([bytes as BlobPart])), scale }
        } catch {
          const image = await tiff(bytes)
          if (image) return { image, scale }
        }
      }
      return undefined
    })()
    skin.bitmaps.set(path, found)
  }
  return found
}

async function frames(skin: Skin, name: string | undefined, animated: boolean): Promise<Frames | undefined> {
  if (!name) return undefined
  const path = name.replace(/\\/g, '/').toLowerCase().replace(/\.png$/, '').trim()
  if (animated) {
    const first = await bitmap(skin, `${path}-0`)
    if (first) {
      const images = [first.image]
      for (let at = 1; at < 240; at++) {
        const next = await bitmap(skin, `${path}-${at}`)
        if (!next) break
        images.push(next.image)
      }
      return { images, scale: first.scale }
    }
  }
  const single = await bitmap(skin, path)
  return single ? { images: [single.image], scale: single.scale } : undefined
}

function css(colour: number[] | undefined, fallback: number[], squared: boolean): string {
  const [r, g, b, a = 255] = colour && colour.length >= 3 && colour.every(Number.isFinite) ? colour : fallback
  const alpha = a === 0 ? 1 : a / 255
  return `rgba(${r}, ${g}, ${b}, ${squared ? alpha * alpha : alpha})`
}

function tint(source: Frames | undefined, colour: number[] | undefined): Frames | undefined {
  if (!source || !colour || colour.length < 3 || colour.slice(0, 3).every((part) => part === 255)) return source
  const images = source.images.map((image) => {
    const canvas = new OffscreenCanvas(image.width, image.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = `rgb(${colour[0]}, ${colour[1]}, ${colour[2]})`
    ctx.fillRect(0, 0, image.width, image.height)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(image, 0, 0)
    return canvas.transferToImageBitmap()
  })
  return { images, scale: source.scale }
}

async function build(skin: Skin, keys: number): Promise<StageLook> {
  const config = skin.mania.get(keys) ?? blank(keys)
  const image = (key: string, fallback: string, animated: boolean) =>
    frames(skin, config.images.get(key) ?? fallback, animated)
  const modern = skin.version >= 2.5
  const stageLight = await image('StageLight', 'mania-stage-light', true)
  const columns: ColumnLook[] = []
  for (let lane = 0; lane < keys; lane++) {
    const edge = Math.min(lane, keys - 1 - lane)
    const kind = keys % 2 === 1 && lane === keys >> 1 ? 'S' : edge % 2 === 0 ? '1' : '2'
    const note = await image(`NoteImage${lane}`, `mania-note${kind}`, true)
    const head = (await image(`NoteImage${lane}H`, `mania-note${kind}H`, true)) ?? note
    const width = config.columnWidth[lane] || DEFAULT_WIDTH
    columns.push({
      width,
      gap: lane === 0 ? 0 : config.columnSpacing[lane - 1] || 0,
      note,
      head,
      tail: (await image(`NoteImage${lane}T`, `mania-note${kind}T`, true)) ?? head,
      body: await image(`NoteImage${lane}L`, `mania-note${kind}L`, true),
      key: await image(`KeyImage${lane}`, `mania-key${kind}`, false),
      keyDown: await image(`KeyImage${lane}D`, `mania-key${kind}D`, false),
      light: tint(stageLight, config.colours.get(`ColourLight${lane + 1}`)),
      background: css(config.colours.get(`Colour${lane + 1}`), [0, 0, 0, 255], true),
      lineLeft: config.columnLineWidth[lane] > 0 ? config.columnLineWidth[lane] * 0.74 : 0,
      lineRight:
        (config.columnLineWidth[lane + 1] > 0 && skin.version >= 2.4) || lane === keys - 1
          ? Math.max(0, config.columnLineWidth[lane + 1]) * 0.74
          : 0,
      explosionScale: modern ? (config.explosionWidth[lane] || width) / DEFAULT_WIDTH : 1,
      holdLightScale: modern ? (config.holdLightWidth[lane] || width) / DEFAULT_WIDTH : 1,
    })
  }
  const digits: Frames[] = []
  for (let digit = 0; digit < 10; digit++) {
    const found = await frames(skin, `${skin.comboPrefix}-${digit}`, false)
    if (found) digits.push(found)
  }
  const noteFrames = Math.max(1, ...columns.map((column) => column.note?.images.length ?? 1))
  return {
    keys,
    columns,
    hitPosition: config.hitPosition,
    lightPosition: config.lightPosition,
    comboPosition: config.comboPosition,
    scorePosition: config.scorePosition,
    noteHeightWidth: config.noteHeightWidth > 0 ? config.noteHeightWidth : Math.min(...columns.map((column) => column.width)),
    judgementLine: config.judgementLine,
    keysUnderNotes: config.keysUnderNotes,
    stretchBody: (config.bodyStyle ?? (modern ? 3 : 0)) === 0,
    lineColour: css(config.colours.get('ColourColumnLine'), [255, 255, 255, 255], true),
    barColour: css(config.colours.get('ColourBarline'), [255, 255, 255, 255], false),
    barHeight: config.barHeight,
    judgementColour: css(config.colours.get('ColourJudgementLine'), [255, 255, 255, 255], false),
    lightFrame: 1000 / config.lightFramePerSecond,
    noteFrame: skin.framerate > 0 ? 1000 / skin.framerate : 1000 / noteFrames,
    comboOverlap: skin.comboOverlap,
    left: await image('StageLeft', 'mania-stage-left', false),
    right: await image('StageRight', 'mania-stage-right', false),
    bottom: await image('StageBottom', 'mania-stage-bottom', true),
    hint: await image('StageHint', 'mania-stage-hint', false),
    explosion: await image('LightingN', 'lightingN', true),
    holdLight: await image('LightingL', 'lightingL', true),
    hits: {
      perfect: await image('Hit300g', 'mania-hit300g', true),
      great: await image('Hit300', 'mania-hit300', true),
      good: await image('Hit200', 'mania-hit200', true),
      ok: await image('Hit100', 'mania-hit100', true),
      meh: await image('Hit50', 'mania-hit50', true),
      miss: await image('Hit0', 'mania-hit0', true),
    },
    digits: digits.length === 10 ? digits : undefined,
  }
}

export function prepare(skin: Skin, keys: number): Promise<StageLook> {
  let look = skin.looks.get(keys)
  if (!look) {
    look = build(skin, keys)
    skin.looks.set(keys, look)
  }
  return look
}

let current: Skin | undefined
let session = 0

export async function addSkin(name: string, data: Uint8Array): Promise<Skin | undefined> {
  const mark = `${name}/${data.length}`
  const had = settings.skins.find((skin) => skin.mark === mark)
  if (had) {
    selectSkin(had.id)
    return undefined
  }
  const parsed = await parseSkin(name, data, 0)
  try {
    parsed.id = Number(await run(STORE, 'readwrite', (store) => store.add({ name, bytes: data })))
    settings.skins.push({ id: parsed.id, name: parsed.name, mark })
  } catch {
    parsed.id = --session
  }
  current = parsed
  settings.skin = parsed.id
  save()
  void applyCursor()
  return parsed
}

export async function activeSkin(): Promise<Skin | undefined> {
  const id = settings.skin
  if (id === undefined) return undefined
  if (current?.id === id) return current
  try {
    const stored = (await run(STORE, 'readonly', (store) => store.get(id))) as
      | { name: string; bytes: Uint8Array }
      | undefined
    if (!stored) return undefined
    current = await parseSkin(stored.name, stored.bytes, id)
    return current
  } catch {
    return undefined
  }
}

export function selectSkin(id: number | undefined) {
  settings.skin = id
  save()
  void applyCursor()
}

export function removeSkin(id: number) {
  settings.skins = settings.skins.filter((skin) => skin.id !== id)
  if (settings.skin === id) settings.skin = undefined
  if (current?.id === id) current = undefined
  save()
  void applyCursor()
  void run(STORE, 'readwrite', (store) => store.delete(id)).catch(() => undefined)
}

const CURSOR_MAX = 128

export async function applyCursor() {
  const root = document.documentElement
  const wanted = settings.skin
  const skin = await activeSkin()
  const found = skin ? await bitmap(skin, 'cursor') : undefined
  if (settings.skin !== wanted) return
  root.classList.remove('skinned')
  if (!skin || !found) return
  const { image, scale } = found
  const probe = new OffscreenCanvas(image.width, image.height)
  const probeCtx = probe.getContext('2d')!
  probeCtx.drawImage(image, 0, 0)
  const pixels = probeCtx.getImageData(0, 0, image.width, image.height).data
  const centre = skin.cursorCentre
  const cx = centre ? image.width / 2 : 0
  const cy = centre ? image.height / 2 : 0
  let reachX = 0
  let reachY = 0
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (pixels[(y * image.width + x) * 4 + 3] < 8) continue
      reachX = Math.max(reachX, Math.abs(x + 0.5 - cx) + 0.5)
      reachY = Math.max(reachY, Math.abs(y + 0.5 - cy) + 0.5)
    }
  }
  if (reachX < 1 || reachY < 1) return
  const left = centre ? cx - reachX : 0
  const top = centre ? cy - reachY : 0
  const cropWidth = centre ? reachX * 2 : reachX
  const cropHeight = centre ? reachY * 2 : reachY
  const shrink = Math.min(1, CURSOR_MAX / (Math.max(cropWidth, cropHeight) * scale))
  const width = Math.max(1, Math.round(cropWidth * scale * shrink))
  const height = Math.max(1, Math.round(cropHeight * scale * shrink))
  const canvas = document.createElement('canvas')
  canvas.width = width * 2
  canvas.height = height * 2
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
  const spot = centre ? `${Math.floor(width / 2)} ${Math.floor(height / 2)}` : '0 0'
  root.style.setProperty('--cursor', `image-set(url(${canvas.toDataURL('image/png')}) 2x) ${spot}, auto`)
  root.classList.add('skinned')
}
