import { dismiss, introduce } from './orb.ts'
import { keyName, type Brief, type Chart, type ChartSet } from './chart.ts'
import type { Outline } from './cache.ts'
import { byId, el, say } from './dom.ts'
import { forgetFile, known } from './library.ts'
import { openPanel } from './panel.ts'
import { play } from './play/play.ts'
import { commonBeatLength } from './play/scroll.ts'
import { preview, stopPreview } from './preview.ts'
import { startOptions } from './options.ts'
import { startPulse } from './pulse.ts'
import { showResult } from './result.ts'
import { chartOffset, offsetKey, signed, track } from './timing.ts'
import { osuMania } from './rules/osu.ts'
import { stepMania } from './rules/stepmania.ts'
import { bms } from './rules/bms.ts'
import type { Ruleset } from './rules/ruleset.ts'
import { best, plays, saveScore } from './scores.ts'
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
const RULES: Record<Chart['format'], Ruleset> = { osu: osuMania, sm: stepMania, bms }
const AUTO = import.meta.env.DEV && new URLSearchParams(location.search).has('auto')

interface Entry {
  set: ChartSet
  chart: number
  node: HTMLElement
  art: Map<string, string>
  hay: string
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
const seek = byId<HTMLInputElement>('seek')
const games = byId('games')

const all: Entry[] = []
let entries: Entry[] = []
let only: Chart['format'] | '' = ''
let stray: Entry | undefined
let index = 0
let swap = 0
let scrolled = 0
let scrollAt = 0
let busy = false

function plural(value: number, unit: string): string {
  return `${value.toLocaleString('en-US')} ${unit}${value === 1 ? '' : 's'}`
}

function roundEven(value: number): number {
  const down = Math.floor(value)
  if (value - down !== 0.5) return Math.round(value)
  return down % 2 === 0 ? down : down + 1
}

function tempo(chart: Chart): string {
  const lengths = chart.scroll.map((point) => point.beatLength)
  if (lengths.length === 0) lengths.push(1000)
  const low = roundEven(60000 / Math.max(...lengths))
  const high = roundEven(60000 / Math.min(...lengths))
  if (low === high) return String(low)
  return `${low}-${high} (mostly ${roundEven(60000 / commonBeatLength(chart))})`
}

function clock(ms: number): string {
  const total = Math.floor(ms / 1000)
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, '0')
  const seconds = String(total % 60).padStart(2, '0')
  return total >= 3600 ? `${String(Math.floor(total / 3600)).padStart(2, '0')}:${minutes}:${seconds}` : `${minutes}:${seconds}`
}

function current(entry: Entry): Chart {
  return entry.set.charts[entry.chart]
}

function brief(chart: Chart): Brief {
  if (chart.brief) return chart.brief
  return {
    taps: chart.notes.filter((note) => note.end === undefined && note.kind !== 'mine' && note.kind !== 'fake').length,
    holds: chart.notes.filter((note) => note.end !== undefined && note.kind !== 'fake').length,
    length: chart.notes.length ? chart.duration - chart.notes[0].time : 0,
    tempo: tempo(chart),
    facts: RULES[chart.format].facts(chart),
    rating: RULES[chart.format].rating(chart),
  }
}

export function prepare(set: ChartSet) {
  for (const chart of set.charts) chart.stars = RULES[chart.format].stars(chart)
  set.charts.sort((a, b) => a.keys - b.keys || (a.stars ?? 0) - (b.stars ?? 0))
}

export function outline(set: ChartSet): Outline {
  return {
    folder: set.folder,
    source: set.source,
    skipped: set.skipped,
    charts: set.charts.map((chart) => ({
      format: chart.format,
      title: chart.title,
      artist: chart.artist,
      creator: chart.creator,
      version: chart.version,
      keys: chart.keys,
      scratch: chart.scratch,
      audioFile: chart.audioFile,
      od: chart.od,
      hp: chart.hp,
      duration: chart.duration,
      stars: chart.stars,
      level: chart.level,
      hash: chart.hash,
      file: chart.file,
      random: chart.random,
      scroll: [],
      notes: [],
      brief: brief(chart),
    })),
  }
}

let loader: ((stored: number) => Promise<ChartSet[]>) | undefined
const loading = new Map<number, Promise<void>>()

export function onLoad(load: (stored: number) => Promise<ChartSet[]>) {
  loader = load
}

function ensure(entry: Entry): Promise<void> {
  const id = entry.set.stored
  if (!entry.set.lite || id === undefined || !loader) return Promise.resolve()
  let job = loading.get(id)
  if (!job) {
    job = loader(id)
      .then((sets) => {
        for (const other of all) {
          if (other.set.stored !== id || !other.set.lite) continue
          const full = sets.find((set) => set.mark === other.set.mark)
          if (!full) continue
          const was = current(other)
          other.set = full
          other.chart = Math.max(0, full.charts.findIndex((chart) => chart.hash === was.hash && chart.version === was.version))
        }
      })
      .finally(() => loading.delete(id))
    loading.set(id, job)
  }
  return job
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
  const lite = entry.set.lite === true
  if (lite) {
    ensure(entry).then(
      () => {
        if (entries[index] !== entry) return
        if (entry.set.lite) say(`Could not read ${entry.set.source}`)
        else refresh(false)
      },
      () => {
        if (entries[index] === entry) say(`Could not read ${entry.set.source}`)
      },
    )
  } else {
    const url = artUrl(entry)
    jacket.classList.toggle('empty', !url)
    if (url) art.src = url
    else art.removeAttribute('src')
  }
  title.textContent = chart.title || entry.set.source
  artist.textContent = chart.artist
  creator.textContent = chart.creator ? `Charted by ${chart.creator}` : ''
  if (!busy && !quiet && !lite) preview(entry.set, chart)
  showRemove()
  const about = brief(chart)
  const facts = [
    RULES[chart.format].name,
    `${keyName(chart)} / ${plural(about.taps, 'note')} / ${plural(about.holds, 'hold')}`,
    `${clock(Math.round(about.length))} / ${about.tempo} BPM`,
    about.facts,
  ]
  const top = best(chart.hash)
  facts.push(
    top
      ? `Best ${top.rank} / ${top.score.toLocaleString('en-US')} / ${(top.accuracy * 100).toFixed(2)}% / ${plural(plays(chart.hash), 'play')}`
      : 'No plays yet',
  )
  const tuned = chartOffset(offsetKey(entry.set, chart))
  if (tuned) facts.push(`Offset ${signed(tuned, 1)}`)
  stats.textContent = facts.join('\n')
  diffs.replaceChildren(
    ...entry.set.charts.map((item, at) => {
      const chip = el('li', at === entry.chart ? 'diff on' : 'diff', item.version || 'Untitled')
      chip.append(el('span', '', brief(item).rating))
      const record = best(item.hash)
      if (record) chip.append(el('span', 'diff-rank', record.rank))
      chip.addEventListener('click', () => pick(at))
      return chip
    }),
  )
  const on = diffs.querySelector<HTMLElement>('.on')
  if (on) {
    if (on.offsetTop < diffs.scrollTop) diffs.scrollTop = on.offsetTop
    else if (on.offsetTop + on.offsetHeight > diffs.scrollTop + diffs.clientHeight) diffs.scrollTop = on.offsetTop + on.offsetHeight - diffs.clientHeight
  }
}

function refresh(fade: boolean) {
  window.clearTimeout(swap)
  const show = () => {
    paint()
    jacket.classList.toggle('out', entries[index]?.set.lite === true)
    text.classList.remove('out')
  }
  if (!fade) {
    show()
    return
  }
  jacket.classList.add('out')
  text.classList.add('out')
  swap = window.setTimeout(show, SWAP)
}

function paintGames() {
  const present = [...new Set(all.map((entry) => entry.set.charts[0].format))]
  if (only && !present.includes(only)) only = ''
  const chip = (label: string, value: Chart['format'] | '') => {
    const node = el('button', value === only ? 'game meta on' : 'game meta', label)
    node.setAttribute('type', 'button')
    node.addEventListener('click', () => {
      node.blur()
      if (only === value) return
      only = value
      filter()
    })
    return node
  }
  games.replaceChildren(...(present.length > 1 ? [chip('All', ''), ...present.map((format) => chip(RULES[format].name, format))] : []))
}

function sift(keep = entries[index] ?? stray): boolean {
  stray = keep
  const terms = seek.value.toLowerCase().split(/\s+/).filter(Boolean)
  paintGames()
  entries = all.filter((entry) => (!only || entry.set.charts[0].format === only) && terms.every((term) => entry.hay.includes(term)))
  const kept = new Set(entries)
  for (const entry of all) {
    if (kept.has(entry)) continue
    entry.node.style.opacity = '0'
    entry.node.classList.add('far')
    entry.node.classList.remove('on')
  }
  const at = keep ? entries.indexOf(keep) : -1
  index = Math.max(0, at)
  const total = all.length === 1 ? '1 song' : `${all.length} songs`
  count.textContent = entries.length === all.length ? total : `${entries.length} of ${total}`
  root.classList.toggle('nomatch', entries.length === 0 && all.length > 0)
  layout()
  return at >= 0
}

function filter() {
  if (sift()) return
  moved = true
  refresh(true)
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
  moved = true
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
  say('')
  seek.blur()
  await ensure(entry).catch(() => undefined)
  if (entry.set.lite) {
    say(`Could not read ${entry.set.source}`)
    busy = false
    return
  }
  const chart = current(entry)
  const rules = RULES[chart.format]
  stopPreview()
  if (entry.set.mark) {
    settings.last = { mark: entry.set.mark, version: chart.version, stored: entry.set.stored }
    save()
  }
  introduce({
    title: chart.title || entry.set.source,
    artist: chart.artist,
    version: chart.version || 'Untitled',
    rating: rules.rating(chart),
    facts: `${rules.name} / ${keyName(chart)} / ${tempo(chart)} BPM`,
    art: artUrl(entry),
  })
  try {
    let retries = 0
    let outcome = await play(entry.set, chart, rules, AUTO, settings.video, retries)
    while (outcome === 'retry') outcome = await play(entry.set, chart, rules, AUTO, settings.video, ++retries)
    const session = outcome
    if (session) {
      const before = best(chart.hash)
      if (chart.hash && !AUTO) {
        saveScore({
          chart: chart.hash,
          score: session.score,
          accuracy: session.accuracy,
          maxCombo: session.maxCombo,
          rank: session.rank,
          counts: { ...session.counts },
          at: Date.now(),
        })
      }
      if (!AUTO && session.timing) track(session.timing)
      await showResult(chart, rules, session, before?.score, AUTO ? undefined : offsetKey(entry.set, chart))
    }
  } catch (error) {
    dismiss()
    byId('play').classList.remove('on')
    say(error instanceof Error ? error.message : 'Could not start')
  }
  await new Promise((done) => window.setTimeout(done))
  busy = false
  refresh(false)
}

function songRow(set: ChartSet): HTMLElement {
  const first = set.charts[0]
  const keys = [...new Set(set.charts.map((chart) => keyName(chart)))].join(' ')
  const row = el('li', 'song')
  const name = el('div', 'song-name')
  name.append(
    el('span', 'song-title', first.title || set.source),
    el('span', 'song-artist', first.artist),
  )
  const amount = set.charts.length === 1 ? '1 chart' : `${set.charts.length} charts`
  row.append(name, el('span', 'meta', `${RULES[first.format].name} / ${keys} / ${amount}`))
  return row
}

function started(): boolean {
  return document.body.classList.contains('library') && !openPanel()
}

export function enter() {
  if (document.body.classList.contains('library')) return
  document.body.classList.add('library')
  document.body.classList.remove('loading', 'asleep')
  byId('landing').inert = true
}

let quiet = false
let moved = false

export function hush() {
  quiet = true
}

export function resume() {
  quiet = false
  const last = settings.last
  const at = last ? entries.findIndex((entry) => entry.set.mark === last.mark) : -1
  if (at >= 0 && !moved) {
    index = at
    const chart = entries[at].set.charts.findIndex((item) => item.version === last?.version)
    if (chart >= 0) entries[at].chart = chart
  }
  layout()
  refresh(false)
}

function leave() {
  document.body.classList.remove('library')
  byId('landing').inert = false
}

function place(set: ChartSet, select: boolean): Entry {
  if (!set.lite) prepare(set)
  const hay = [set.source, ...set.charts.flatMap((chart) => [chart.title, chart.artist, chart.creator])].join('\n').toLowerCase()
  const entry: Entry = { set, chart: 0, node: songRow(set), art: new Map(), hay }
  entry.node.style.opacity = '0'
  entry.node.addEventListener('click', () => {
    if (entries[index] === entry) void begin()
    else if (entries.includes(entry)) go(entries.indexOf(entry))
  })
  let at = all.length
  const id = set.stored
  if (!select && id !== undefined) {
    const later = all.findIndex((other) => other.set.stored !== undefined && other.set.stored > id)
    if (later >= 0) at = later
  }
  all.splice(at, 0, entry)
  wheel.append(entry.node)
  return entry
}

export function addSets(sets: ChartSet[]) {
  if (sets.length === 0) return
  const added = sets.map((set) => place(set, false))
  document.body.classList.add('filled')
  byId('empty').inert = true
  added[0].node.getBoundingClientRect()
  const chosen = entries[index]
  sift(chosen ?? added[0])
  if (!chosen) refresh(false)
}

export function addSet(set: ChartSet, stay = false, select = true) {
  const entry = place(set, select)
  if (select) {
    seek.value = ''
    only = ''
  }
  document.body.classList.add('filled')
  byId('empty').inert = true
  if (!stay) enter()
  entry.node.getBoundingClientRect()
  sift(select || all.length === 1 ? entry : entries[index])
  if (entries[index] === entry) refresh(select && all.length > 1)
}

const removeButton = byId('remove')
let armed = false

function showRemove() {
  const entry = entries[index]
  armed = false
  removeButton.textContent = 'Remove'
  removeButton.classList.toggle('gone', !entry || entry.set.bundled === true)
}

removeButton.addEventListener('click', () => {
  const entry = entries[index]
  removeButton.blur()
  if (!entry || entry.set.bundled || busy) return
  const stored = entry.set.stored
  const victims = stored === undefined ? [entry] : all.filter((other) => other.set.stored === stored)
  if (!armed) {
    armed = true
    removeButton.textContent = victims.length > 1 ? `Click again to remove all ${victims.length} songs from this file` : 'Click again to remove'
    return
  }
  if (stored !== undefined) void forgetFile(stored)
  known.delete(entry.set.origin ?? entry.set.mark ?? '')
  const left = entries.filter((other) => !victims.includes(other))
  const next = entries.slice(index).find((other) => !victims.includes(other)) ?? left[left.length - 1]
  for (const victim of victims) {
    for (const url of victim.art.values()) URL.revokeObjectURL(url)
    all.splice(all.indexOf(victim), 1)
    victim.node.style.opacity = '0'
    window.setTimeout(() => victim.node.remove(), 320)
  }
  sift(next)
  if (all.length === 0) {
    stopPreview()
    document.body.classList.remove('filled')
    byId('empty').inert = false
    return
  }
  layout()
  refresh(true)
})

seek.addEventListener('input', filter)

window.addEventListener('resize', layout)

diffs.addEventListener(
  'wheel',
  (event) => {
    if (diffs.scrollHeight > diffs.clientHeight) event.stopPropagation()
  },
  { passive: true },
)

window.addEventListener('keydown', (event) => {
  if (busy || !started() || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key === 'Escape') {
    if (seek.value) {
      seek.value = ''
      filter()
    } else {
      seek.blur()
      leave()
    }
    return
  }
  if (event.key.length === 1 && all.length > 0) {
    if (document.activeElement !== seek && (event.key !== ' ' || seek.value)) seek.focus()
    return
  }
  const entry = entries[index]
  if (!entry) return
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
    if (busy || !started()) return
    scrolled += event.deltaY
    if (Math.abs(scrolled) < WHEEL_STEP || event.timeStamp - scrollAt < WHEEL_GAP) return
    go(index + Math.sign(scrolled))
    scrolled = 0
    scrollAt = event.timeStamp
  },
  { passive: true },
)

startPulse()
startOptions()
