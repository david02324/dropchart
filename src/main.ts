import { byId, say } from './dom.ts'
import { collect, importFile } from './import.ts'
import { addSet, enter, go } from './select.ts'

const overlay = byId('overlay')
const input = byId<HTMLInputElement>('file')

async function take(files: Iterable<File>) {
  for (const file of files) {
    say(`Reading ${file.name}`)
    try {
      const set = await importFile(file)
      if (set.charts.length === 0) {
        say(`No osu!mania charts in ${file.name}`)
        continue
      }
      addSet(set)
      say(set.skipped ? `Imported. ${set.skipped} non-mania difficulties skipped.` : 'Imported.')
    } catch (error) {
      say(error instanceof Error ? error.message : `Could not read ${file.name}`)
    }
  }
}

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
      if (set.charts.length > 0) addSet(set, true)
    } catch {
      continue
    }
  }
}

void loadBundled()

if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
  void import('./demo.ts').then(async ({ demoSets }) => {
    for (const set of await demoSets()) addSet(set)
    go(3)
  })
}
