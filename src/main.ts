import { byId, say } from './dom.ts'
import type { ChartSet } from './chart.ts'
import { bundle, collect, importBytes } from './import.ts'
import { known, storeFile, storedFile, storedIds } from './library.ts'
import { keepOffline, startInstall } from './install.ts'
import { applyMute, onPreview } from './preview.ts'
import { definePanel, openPanel, showPanel } from './panel.ts'
import { addSet, addSets, enter, go, hush, onLoad, outline, prepare, resume } from './select.ts'
import { CACHE, forget, listings, remember, revive } from './cache.ts'
import { loadScores } from './scores.ts'
import { save, settings } from './settings.ts'
import { addSkin, applyCursor } from './skin.ts'
import { showSkins, startSkins } from './skins.ts'

import notices from '../THIRD_PARTY_NOTICES.md?raw'

byId<HTMLAnchorElement>('licences').href = URL.createObjectURL(new Blob([notices], { type: 'text/plain;charset=utf-8' }))

const overlay = byId('overlay')
const input = byId<HTMLInputElement>('file')

const PACKED = /\.(osz|zip|osk)$/i
const SIMFILE = /\.(sm|ssc|bms|bme|bml)$/i

interface Dropped {
  path: string
  file: File
}

function adopt(mark: string, sets: ChartSet[], stored: number | undefined): ChartSet[] {
  const playable = sets.filter((set) => set.charts.length > 0)
  for (const set of playable) {
    set.origin = mark
    set.mark = set.folder ? `${mark}#${set.folder}` : mark
    set.stored = stored
  }
  return playable
}

function note(id: number | undefined, name: string, size: number, sets: ChartSet[]) {
  if (id !== undefined) remember({ id, version: CACHE, name, size, sets: sets.map(outline) })
}

async function takeChart(name: string, data: Uint8Array) {
  const mark = `${name}/${data.length}`
  if (known.has(mark)) {
    say(`${name} is already in the library`)
    return
  }
  const sets = await importBytes(name, data)
  const skipped = sets.reduce((sum, set) => sum + set.skipped, 0)
  if (!sets.some((set) => set.charts.length > 0)) {
    say(skipped ? `No playable charts in ${name}. ${skipped} in unsupported modes.` : `No playable charts in ${name}`)
    return
  }
  known.add(mark)
  const playable = adopt(mark, sets, await storeFile(name, data))
  playable.forEach((set, at) => addSet(set, false, at === 0))
  note(playable[0].stored, name, data.length, playable)
  showPanel('')
  const amount = playable.length > 1 ? `Imported ${playable.length} songs.` : 'Imported.'
  if (playable[0].stored === undefined) say('Imported for this session only. The browser would not save it.')
  else say(skipped ? `${amount} ${skipped} charts in unsupported modes skipped.` : amount)
}

async function take(dropped: Dropped[]) {
  const folders = new Map<string, Dropped[]>()
  const loose: Dropped[] = []
  for (const item of dropped) {
    const cut = item.path.indexOf('/')
    if (cut < 0) loose.push(item)
    else folders.set(item.path.slice(0, cut), [...(folders.get(item.path.slice(0, cut)) ?? []), item])
  }
  const simfile = loose.find((item) => SIMFILE.test(item.path))
  const groups: [string, Dropped[]][] = [...folders].map(([name, items]) => [`${name}.zip`, items.map((item) => ({ path: item.path.slice(name.length + 1), file: item.file }))])
  const single = loose.filter((item) => !simfile || PACKED.test(item.path))
  if (simfile) groups.push([`${simfile.path.replace(SIMFILE, '')}.zip`, loose.filter((item) => !PACKED.test(item.path))])
  for (const [name, items] of groups) {
    say(`Reading ${name.replace(/\.zip$/, '')}`)
    try {
      const files = await Promise.all(items.map(async (item): Promise<[string, Uint8Array]> => [item.path, new Uint8Array(await item.file.arrayBuffer())]))
      await takeChart(name, bundle(files))
    } catch (error) {
      say(error instanceof Error ? error.message : `Could not read ${name}`)
    }
  }
  for (const { file } of single) {
    say(`Reading ${file.name}`)
    try {
      const data = new Uint8Array(await file.arrayBuffer())
      if (/\.osk$/i.test(file.name)) {
        const skin = await addSkin(file.name, data)
        showSkins()
        showPanel('skins')
        say(!skin ? `${file.name} is already here. It is on now.` : skin.id < 0 ? `${skin.name} is on for this session only. The browser would not save it.` : `${skin.name} is on.`)
        continue
      }
      await takeChart(file.name, data)
    } catch (error) {
      say(error instanceof Error ? error.message : `Could not read ${file.name}`)
    }
  }
}

function walk(entry: FileSystemEntry, into: Promise<Dropped>[], pending: Promise<void>[]) {
  if (entry.isFile) {
    into.push(new Promise((resolve, reject) => (entry as FileSystemFileEntry).file((file) => resolve({ path: entry.fullPath.replace(/^\//, ''), file }), reject)))
    return
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const more = (): Promise<void> =>
    new Promise((resolve, reject) =>
      reader.readEntries((found) => {
        if (found.length === 0) {
          resolve()
          return
        }
        for (const child of found) walk(child, into, pending)
        more().then(resolve, reject)
      }, reject),
    )
  pending.push(more())
}

async function dropped(items: DataTransferItemList): Promise<Dropped[]> {
  const files: Promise<Dropped>[] = []
  const pending: Promise<void>[] = []
  for (const item of items) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry()
    const file = entry ? null : item.getAsFile()
    if (entry) walk(entry, files, pending)
    else if (file) files.push(Promise.resolve({ path: file.name, file }))
  }
  for (let at = 0; at < pending.length; at++) await pending[at]
  return Promise.all(files)
}

const adder = byId('adder')
const addToggle = byId('add-toggle')

definePanel('adding', (on) => {
  adder.inert = !on
  addToggle.textContent = on ? 'Back' : 'Add files'
  addToggle.blur()
  if (on) say('')
})

startSkins()

const mute = byId<HTMLButtonElement>('mute-toggle')

function showMute() {
  mute.setAttribute('aria-label', settings.muted ? 'Unmute' : 'Mute')
  mute.title = settings.muted ? 'Unmute' : 'Mute'
  mute.setAttribute('aria-pressed', String(settings.muted))
}

mute.addEventListener('click', () => {
  settings.muted = !settings.muted
  save()
  showMute()
  applyMute()
  mute.blur()
})
showMute()

const about = byId('about')

definePanel('about', (on) => {
  about.inert = !on
})

byId('about-back').addEventListener('click', () => showPanel(''))
byId('about-open').addEventListener('click', (event) => {
  event.stopPropagation()
  enter()
  showPanel('about')
})

window.addEventListener(
  'keydown',
  (event) => {
    if (openPanel() !== 'about' || event.code !== 'Escape') return
    event.stopImmediatePropagation()
    showPanel('')
  },
  true,
)

addToggle.addEventListener('click', () => showPanel(openPanel() === 'adding' ? '' : 'adding'))

window.addEventListener(
  'keydown',
  (event) => {
    if (openPanel() !== 'adding' || event.code !== 'Escape') return
    event.stopImmediatePropagation()
    showPanel('')
  },
  true,
)

let depth = 0

window.addEventListener('dragenter', (event) => {
  event.preventDefault()
  depth++
  overlay.classList.add('on')
})

window.addEventListener('dragover', (event) => event.preventDefault())

window.addEventListener('dragleave', () => {
  depth = Math.max(0, depth - 1)
  if (depth === 0) overlay.classList.remove('on')
})

window.addEventListener('drop', (event) => {
  event.preventDefault()
  depth = 0
  overlay.classList.remove('on')
  const items = event.dataTransfer?.items
  if (items?.length) void dropped(items).then(take, () => say('Could not read the dropped files'))
})

const state = document.body.classList

function ready() {
  state.remove('loading')
}

let waking = 0

function wake() {
  if (state.contains('asleep')) waking = performance.now()
}

window.addEventListener('pointerdown', wake, true)
window.addEventListener('keydown', wake, true)

function advance() {
  if (state.contains('loading')) return
  if (state.contains('asleep') || performance.now() - waking < 1000) {
    waking = 0
    state.remove('asleep')
    return
  }
  enter()
}

onPreview((now) => {
  ready()
  state.toggle('asleep', now === 'blocked' && !state.contains('library'))
})

window.setTimeout(ready, 10000)

byId('landing').addEventListener('click', advance)

window.addEventListener('keydown', (event) => {
  if (event.code === 'Enter' || event.code === 'Space') advance()
})

input.addEventListener('change', () => {
  if (input.files?.length) void take([...input.files].map((file) => ({ path: file.name, file })))
  input.value = ''
})

const BUNDLED = ['null-function']

async function drain(response: Response): Promise<Uint8Array> {
  const total = Number(response.headers.get('content-length'))
  const reader = response.body?.getReader()
  if (!reader || !total) return new Uint8Array(await response.arrayBuffer())
  const label = byId('loading')
  const parts: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.length
    label.textContent = `Loading ${Math.min(99, Math.floor((got / total) * 100))}%`
  }
  const data = new Uint8Array(got)
  let at = 0
  for (const part of parts) {
    data.set(part, at)
    at += part.length
  }
  return data
}

async function loadBundled() {
  for (const name of BUNDLED) {
    try {
      const base = `${import.meta.env.BASE_URL}songs/${name}/`
      const files = ['chart.osu', 'audio.mp3', 'jacket.png']
      const loaded = await Promise.all(
        files.map(async (file): Promise<[string, Uint8Array]> => {
          const response = await fetch(base + file)
          if (!response.ok) throw new Error(file)
          return [file, file === 'audio.mp3' ? await drain(response) : new Uint8Array(await response.arrayBuffer())]
        }),
      )
      const set = collect(name, loaded)
      set.bundled = true
      for (const chart of set.charts) chart.backgroundFile ??= 'jacket.png'
      set.mark = `bundled/${name}`
      if (set.charts.length > 0) addSet(set, true)
    } catch {
      continue
    }
  }
}

async function restore(id: number) {
  const file = await storedFile(id)
  if (!file) return
  try {
    const mark = `${file.name}/${file.bytes.length}`
    const sets = adopt(mark, await importBytes(file.name, file.bytes), file.id)
    if (sets.length === 0) return
    known.add(mark)
    for (const set of sets) addSet(set, true, false)
    note(id, file.name, file.bytes.length, sets)
  } catch {
    return
  }
}

onLoad(async (id) => {
  const file = await storedFile(id)
  if (!file) throw new Error('missing')
  const sets = adopt(`${file.name}/${file.bytes.length}`, await importBytes(file.name, file.bytes), file.id)
  for (const set of sets) prepare(set)
  note(id, file.name, file.bytes.length, sets)
  return sets
})

const CALM = 900
let calmAt = 0

let seen = document.body.className

new MutationObserver(() => {
  if (document.body.className === seen) return
  seen = document.body.className
  calmAt = performance.now() + CALM
}).observe(document.body, { attributes: true, attributeFilter: ['class'] })

function idle(): Promise<void> {
  const play = byId('play')
  return new Promise((resolve) => {
    const check = () => {
      const wait = play.classList.contains('on') ? 500 : calmAt - performance.now()
      if (wait > 0) window.setTimeout(check, wait)
      else resolve()
    }
    check()
  })
}

async function start() {
  const first = settings.last?.stored
  if (first !== undefined) hush()
  await loadScores()
  await loadBundled()
  keepOffline()
  const ids = await storedIds()
  const listed = new Map((await listings()).map((listing) => [listing.id, listing]))
  const cached = ids.flatMap((id) => listed.get(id) ?? [])
  for (const listing of cached) known.add(`${listing.name}/${listing.size}`)
  addSets(cached.flatMap(revive))
  if (first !== undefined && !listed.has(first)) await restore(first)
  resume()
  if (document.querySelectorAll('#wheel .song').length === 0) ready()
  for (const id of ids) {
    if (id === first || listed.has(id)) continue
    await idle()
    await restore(id)
  }
  for (const id of listed.keys()) if (!ids.includes(id)) forget(id)
}

if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
  state.add('mobile')
  state.remove('loading')
} else {
  void start()
  startInstall()
  void applyCursor()
}

if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
  void import('./demo.ts').then(async ({ demoSets }) => {
    for (const set of await demoSets()) addSet(set)
    go(3)
  })
}
