import type { Chart, ChartSet } from './chart.ts'
import { byId, el, say } from './dom.ts'
import { play } from './play/play.ts'
import { showResult } from './result.ts'
import { osuMania } from './rules/osu.ts'
import type { Ruleset } from './rules/ruleset.ts'
import { save, settings } from './settings.ts'

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
}
const FALLOFF = [1, 1, 0.6, 0.25]
const SWAP = 140
const WHEEL_STEP = 50
const WHEEL_GAP = 70
const RULES: Record<Chart['format'], Ruleset> = { osu: osuMania }
const AUTO = import.meta.env.DEV && new URLSearchParams(location.search).has('auto')

interface Entry {
  set: ChartSet
  chart: number
  node: HTMLElement
  art: Map<string, string>
}

const root = byId('select')
const stage = byId('stage')
const wheel = byId('wheel')
const jacket = byId('jacket')
const art = byId<HTMLImageElement>('art')
const text = byId('text')
const title = byId('title')
const artist = byId('artist')
const creator = byId('creator')
const diffs = byId('diffs')
const stats = byId('stats')
const count = byId('count')

const entries: Entry[] = []
let index = 0
let swap = 0
let scrolled = 0
let scrollAt = 0
let busy = false

function clock(ms: number): string {
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function current(entry: Entry): Chart {
  return entry.set.charts[entry.chart]
}

function artUrl(entry: Entry): string | undefined {
  const name = current(entry).backgroundFile?.replace(/\\/g, '/').toLowerCase()
  if (!name) return undefined
  const cached = entry.art.get(name)
  if (cached) return cached
  const bytes = entry.set.files.get(name)
  if (!bytes) return undefined
  const type = MIME[name.slice(name.lastIndexOf('.') + 1)] ?? ''
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  entry.art.set(name, url)
  return url
}

function paint() {
  const entry = entries[index]
  if (!entry) return
  const chart = current(entry)
  const url = artUrl(entry)
  jacket.classList.toggle('empty', !url)
  if (url) art.src = url
  else art.removeAttribute('src')
  title.textContent = chart.title || entry.set.source
  artist.textContent = chart.artist
  creator.textContent = chart.creator ? `Charted by ${chart.creator}` : ''
  stats.textContent = `${chart.keys}K / ${chart.notes.length.toLocaleString('en-US')} notes / ${clock(chart.duration)}`
  diffs.replaceChildren(
    ...entry.set.charts.map((item, at) => {
      const chip = el('li', at === entry.chart ? 'diff on' : 'diff', item.version || 'Untitled')
      chip.addEventListener('click', () => pick(at))
      return chip
    }),
  )
}

function refresh(fade: boolean) {
  window.clearTimeout(swap)
  if (!fade) {
    paint()
    return
  }
  jacket.classList.add('out')
  text.classList.add('out')
  swap = window.setTimeout(() => {
    paint()
    jacket.classList.remove('out')
    text.classList.remove('out')
  }, SWAP)
}

function layout() {
  const height = stage.clientHeight
  const unit = Math.min(1.3, Math.max(0.7, height / 900))
  const left = height * 0.52 + 56 * unit
  const span = Math.max(0, root.clientWidth - left - 40)
  entries.forEach((entry, at) => {
    const offset = at - index
    const far = Math.abs(offset)
    const y = far === 0 ? 0 : Math.sign(offset) * (110 + (far - 1) * 92) * unit
    const style = entry.node.style
    style.height = `${(far === 0 ? 112 : 76) * unit}px`
    style.left = `${left + span * 0.34 * (1 - 1 / (1 + 0.7 * far))}px`
    style.transform = `translateY(calc(-50% + ${y}px))`
    style.opacity = String(FALLOFF[far] ?? 0)
    entry.node.classList.toggle('on', far === 0)
    entry.node.classList.toggle('far', far >= FALLOFF.length)
  })
}

export function go(to: number) {
  const next = Math.min(entries.length - 1, Math.max(0, to))
  if (next === index) return
  index = next
  layout()
  refresh(true)
}

function pick(chart: number) {
  const entry = entries[index]
  if (!entry) return
  const next = Math.min(entry.set.charts.length - 1, Math.max(0, chart))
  if (next === entry.chart) return
  const before = artUrl(entry)
  entry.chart = next
  refresh(artUrl(entry) !== before)
}

async function begin() {
  const entry = entries[index]
  if (!entry || busy) return
  busy = true
  const chart = current(entry)
  const rules = RULES[chart.format]
  say('')
  try {
    const session = await play(entry.set, chart, rules, AUTO, settings.video)
    if (session) await showResult(chart, rules, session)
  } catch (error) {
    say(error instanceof Error ? error.message : 'Could not start')
  }
  busy = false
}

function songRow(set: ChartSet): HTMLElement {
  const first = set.charts[0]
  const keys = [...new Set(set.charts.map((chart) => `${chart.keys}K`))].join(' ')
  const row = el('li', 'song')
  const name = el('div', 'song-name')
  name.append(
    el('span', 'song-title', first.title || set.source),
    el('span', 'song-artist', first.artist),
  )
  const amount = set.charts.length === 1 ? '1 chart' : `${set.charts.length} charts`
  row.append(name, el('span', 'meta', `${keys} / ${amount}`))
  return row
}

export function addSet(set: ChartSet) {
  const entry: Entry = { set, chart: 0, node: songRow(set), art: new Map() }
  entry.node.style.opacity = '0'
  entry.node.addEventListener('click', () => {
    if (entries[index] === entry) void begin()
    else go(entries.indexOf(entry))
  })
  entries.push(entry)
  wheel.append(entry.node)
  count.textContent = entries.length === 1 ? '1 song' : `${entries.length} songs`
  index = entries.length - 1
  if (entries.length === 1) {
    document.body.classList.add('library')
    root.removeAttribute('aria-hidden')
    byId('landing').inert = true
  }
  entry.node.getBoundingClientRect()
  layout()
  refresh(entries.length > 1)
}

const videoToggle = byId('video-toggle')

function showVideoSetting() {
  videoToggle.textContent = settings.video ? 'Video on' : 'Video off'
  videoToggle.setAttribute('aria-pressed', String(settings.video))
}

videoToggle.addEventListener('click', () => {
  settings.video = !settings.video
  save()
  showVideoSetting()
  videoToggle.blur()
})
showVideoSetting()

window.addEventListener('resize', layout)

window.addEventListener('keydown', (event) => {
  if (entries.length === 0 || busy || event.metaKey || event.ctrlKey || event.altKey) return
  const entry = entries[index]
  if (event.key === 'ArrowUp') go(index - 1)
  else if (event.key === 'ArrowDown') go(index + 1)
  else if (event.key === 'ArrowLeft') pick(entry.chart - 1)
  else if (event.key === 'ArrowRight') pick(entry.chart + 1)
  else if (event.key === 'Enter') void begin()
  else return
  event.preventDefault()
})

root.addEventListener(
  'wheel',
  (event) => {
    if (busy) return
    scrolled += event.deltaY
    if (Math.abs(scrolled) < WHEEL_STEP || event.timeStamp - scrollAt < WHEEL_GAP) return
    go(index + Math.sign(scrolled))
    scrolled = 0
    scrollAt = event.timeStamp
  },
  { passive: true },
)
