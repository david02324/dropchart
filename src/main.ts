import type { Chart, ChartSet } from './chart.ts'
import { importFile } from './import.ts'

const overlay = document.getElementById('overlay')!
const status = document.getElementById('status')!
const library = document.getElementById('library')!
const sets = document.getElementById('sets')!
const input = document.getElementById('file') as HTMLInputElement

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function clock(ms: number): string {
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function say(message: string) {
  status.textContent = message
  status.classList.toggle('on', message !== '')
}

function chartRow(chart: Chart): HTMLElement {
  const row = el('li', 'chart')
  row.append(
    el('span', 'chart-name', chart.version || 'Untitled'),
    el('span', 'meta', `${chart.keys}K / ${chart.notes.length} notes / ${clock(chart.duration)}`),
  )
  return row
}

function addSet(set: ChartSet) {
  const first = set.charts[0]
  const item = el('li', 'set')
  const charts = el('ul', 'charts')
  charts.append(...set.charts.map(chartRow))
  item.append(
    el('div', 'set-title', first.title || set.source),
    el('div', 'set-artist', first.artist),
    charts,
  )
  sets.prepend(item)
  library.hidden = false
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
