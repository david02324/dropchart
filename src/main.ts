import { byId, say } from './dom.ts'
import { collect, importBytes } from './import.ts'
import { known, storeFile, storedFile, storedIds } from './library.ts'
import { keepOffline, startInstall } from './install.ts'
import { applyMute, onPreview } from './preview.ts'
import { definePanel, openPanel, showPanel } from './panel.ts'
import { addSet, enter, go, hush, resume } from './select.ts'
import { loadScores } from './scores.ts'
import { save, settings } from './settings.ts'
import { addSkin, applyCursor } from './skin.ts'
import { showSkins, startSkins } from './skins.ts'

import notices from '../THIRD_PARTY_NOTICES.md?raw'

byId<HTMLAnchorElement>('licences').href = URL.createObjectURL(new Blob([notices], { type: 'text/plain;charset=utf-8' }))

const overlay = byId('overlay')
const input = byId<HTMLInputElement>('file')

async function take(files: Iterable<File>) {
  for (const file of files) {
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
      const mark = `${file.name}/${data.length}`
      if (known.has(mark)) {
        say(`${file.name} is already in the library`)
        continue
      }
      const set = await importBytes(file.name, data)
      if (set.charts.length === 0) {
        say(`No osu!mania charts in ${file.name}`)
        continue
      }
      known.add(mark)
      set.mark = mark
      set.stored = await storeFile(file.name, data)
      addSet(set)
      showPanel('')
      if (set.stored === undefined) say('Imported for this session only. The browser would not save it.')
      else say(set.skipped ? `Imported. ${set.skipped} non-mania difficulties skipped.` : 'Imported.')
    } catch (error) {
      say(error instanceof Error ? error.message : `Could not read ${file.name}`)
    }
  }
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

byId('about-toggle').addEventListener('click', () => showPanel('about'))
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
  if (event.dataTransfer?.files.length) void take([...event.dataTransfer.files])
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
  if (input.files?.length) void take([...input.files])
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
    const set = await importBytes(file.name, file.bytes)
    if (set.charts.length === 0) return
    set.mark = `${file.name}/${file.bytes.length}`
    known.add(set.mark)
    set.stored = file.id
    addSet(set, true, false)
  } catch {
    return
  }
}

async function start() {
  const first = settings.last?.stored
  if (first !== undefined) hush()
  await loadScores()
  await loadBundled()
  keepOffline()
  if (first !== undefined) await restore(first)
  resume()
  if (document.querySelectorAll('#wheel .song').length === 0) ready()
  for (const id of await storedIds()) if (id !== first) await restore(id)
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
