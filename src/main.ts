import { byId } from './dom.ts'
import { importFile } from './import.ts'
import { addSet, go } from './select.ts'

const overlay = byId('overlay')
const input = byId<HTMLInputElement>('file')
const statuses = document.querySelectorAll('.status')

function say(message: string) {
  for (const status of statuses) {
    status.textContent = message
    status.classList.toggle('on', message !== '')
  }
}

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
  if (event.dataTransfer?.files.length) void take(event.dataTransfer.files)
})

input.addEventListener('change', () => {
  if (input.files?.length) void take(input.files)
  input.value = ''
})

if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
  void import('./demo.ts').then(async ({ demoSets }) => {
    for (const set of await demoSets()) addSet(set)
    go(3)
  })
}
