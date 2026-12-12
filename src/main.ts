import { byId, say } from './dom.ts'
import { collect, importBytes } from './import.ts'
import { known, storeFile, storedFile, storedIds } from './library.ts'
import { definePanel, openPanel, showPanel } from './panel.ts'
import { addSet, enter, go, hush, resume } from './select.ts'
import { loadScores } from './scores.ts'
import { settings } from './settings.ts'

const overlay = byId('overlay')
const input = byId<HTMLInputElement>('file')

async function take(files: Iterable<File>) {
  for (const file of files) {
    say(`Reading ${file.name}`)
    try {
      const data = new Uint8Array(await file.arrayBuffer())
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

byId('landing').addEventListener('click', enter)

window.addEventListener('keydown', (event) => {
  if (event.code === 'Enter' || event.code === 'Space') enter()
})

input.addEventListener('change', () => {
  if (input.files?.length) void take([...input.files])
  input.value = ''
})

const BUNDLED = ['null-function']

async function loadBundled() {
  for (const name of BUNDLED) {
    try {
      const base = `${import.meta.env.BASE_URL}songs/${name}/`
      const files = ['chart.osu', 'audio.mp3']
      const loaded = await Promise.all(
        files.map(async (file): Promise<[string, Uint8Array]> => {
          const response = await fetch(base + file)
          if (!response.ok) throw new Error(file)
          return [file, new Uint8Array(await response.arrayBuffer())]
        }),
      )
      const set = collect(name, loaded)
      set.bundled = true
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
  if (first !== undefined) await restore(first)
  resume()
  for (const id of await storedIds()) if (id !== first) await restore(id)
}

void start()

if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
  void import('./demo.ts').then(async ({ demoSets }) => {
    for (const set of await demoSets()) addSet(set)
    go(3)
  })
}
