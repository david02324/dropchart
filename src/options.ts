import { byId, el } from './dom.ts'
import { keyLabel, layoutFor } from './play/keys.ts'
import { applyVolume } from './preview.ts'
import { exportAll, readBackup, restore, type Backup } from './backup.ts'
import { usage } from './library.ts'
import { definePanel, openPanel, showPanel } from './panel.ts'
import { bindingFor, save, settings } from './settings.ts'
import { onSkins } from './skins.ts'
import { clearHistory, signed, suggestion } from './timing.ts'

const COUNTS: (number | string)[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, '5S', '7S']

function row(label: string, control: HTMLElement, value?: HTMLElement): HTMLElement {
  const line = el('div', 'option')
  line.append(el('span', 'meta', label), control)
  if (value) line.append(value)
  return line
}

function slider(min: number, max: number, step: number, start: number, show: (value: number) => string, change: (value: number) => void) {
  const input = document.createElement('input')
  input.type = 'range'
  input.min = String(min)
  input.max = String(max)
  input.step = String(step)
  input.value = String(start)
  const value = el('span', 'meta option-value', show(start))
  input.addEventListener('input', () => {
    const next = Number(input.value)
    value.textContent = show(next)
    change(next)
    save()
  })
  return { input, value }
}

export function startOptions() {
  const root = byId('options')
  const toggle = byId('settings-toggle')
  let count: number | string = 4
  let waiting = -1

  const volume = slider(0, 100, 1, Math.round(settings.volume * 100), (value) => `${value}%`, (value) => {
    settings.volume = value / 100
    applyVolume()
  })
  const speed = slider(1, 40, 1, settings.speed, (value) => String(value), (value) => {
    settings.speed = value
  })
  const offset = slider(-200, 200, 1, settings.offset, (value) => signed(value), (value) => {
    settings.offset = value
  })
  const offsetNote = el('p', 'meta option-note', '')
  const applyOffset = el('button', 'add meta', 'Apply suggested offset')
  applyOffset.setAttribute('type', 'button')
  const several = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  function paintOffset() {
    const hint = suggestion()
    const close = hint !== undefined && Math.abs(hint.value - settings.offset) < 1
    applyOffset.classList.toggle('gone', !hint || close)
    const text = !hint
      ? 'Hitting late? Raise the offset. Hitting early? Lower it. Play a few charts to receive a suggested offset.'
      : close
        ? `Based on the last ${several(hint.plays, 'play')}, your offset is set correctly.`
        : `Based on the last ${several(hint.plays, 'play')}, the suggested offset is ${signed(hint.value)}.`
    offsetNote.replaceChildren(text, ' ', applyOffset)
  }
  offset.input.addEventListener('input', paintOffset)
  applyOffset.addEventListener('click', () => {
    const hint = suggestion()
    if (hint) {
      settings.offset = hint.value
      offset.input.value = String(hint.value)
      offset.value.textContent = signed(hint.value)
      save()
    }
    clearHistory()
    paintOffset()
  })
  const line = slider(8, 45, 1, settings.line, (value) => `${value}%`, (value) => {
    settings.line = value
  })
  const video = el('button', 'add meta', '')
  video.setAttribute('type', 'button')
  const showVideo = () => {
    video.textContent = settings.video ? 'On' : 'Off'
  }
  video.addEventListener('click', () => {
    settings.video = !settings.video
    save()
    showVideo()
  })
  showVideo()

  const skinName = el('button', 'add meta', '')
  skinName.setAttribute('type', 'button')
  const sounds = el('button', 'add meta', '')
  sounds.setAttribute('type', 'button')
  const paintSkins = () => {
    skinName.textContent = settings.skins.find((skin) => skin.id === settings.skin)?.name ?? 'Default'
    sounds.textContent = settings.hitsounds ? 'On' : 'Off'
  }
  skinName.addEventListener('click', () => showPanel('skins'))
  sounds.addEventListener('click', () => {
    settings.hitsounds = !settings.hitsounds
    save()
    paintSkins()
  })
  onSkins(paintSkins)
  paintSkins()

  const fewer = el('button', 'add meta', 'Fewer')
  const more = el('button', 'add meta', 'More')
  const countLabel = el('span', 'meta option-value', '')
  const reset = el('button', 'add meta', 'Reset')
  const slots = el('div', 'slots')
  const picker = el('div', 'option-keys')
  picker.append(fewer, countLabel, more, reset)

  function paintKeys() {
    countLabel.textContent = typeof count === 'string' ? `${count[0]}K + scratch (first and last)` : `${count}K`
    const binding = bindingFor(count) ?? []
    slots.replaceChildren(
      ...binding.map((code, lane) => {
        const slot = el('button', lane === waiting ? 'slot on' : 'slot', lane === waiting ? 'Press' : keyLabel(code))
        slot.setAttribute('type', 'button')
        slot.addEventListener('click', () => {
          waiting = waiting === lane ? -1 : lane
          paintKeys()
        })
        return slot
      }),
    )
  }

  function step(by: number) {
    const at = COUNTS.indexOf(count) + by
    if (at < 0 || at >= COUNTS.length) return
    count = COUNTS[at]
    waiting = -1
    paintKeys()
  }
  fewer.addEventListener('click', () => step(-1))
  more.addEventListener('click', () => step(1))
  reset.addEventListener('click', () => {
    delete settings.keys[count]
    waiting = -1
    save()
    paintKeys()
  })

  const library = el('span', 'meta option-wide', '')
  const libraryNote = el('p', 'meta option-note', '')
  const size = (bytes: number) =>
    bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : `${Math.round(bytes / 2 ** 20)} MB`
  async function showLibrary() {
    const now = await usage()
    library.textContent = now ? `${size(now.used)} of ${size(now.quota)}` : 'Not available'
    libraryNote.textContent = !now
      ? 'This browser cannot keep your charts between visits.'
      : now.persistent
        ? 'Charts you add are kept in this browser.'
        : 'Charts you add are kept in this browser, but it may clear them when disk space runs low.'
  }

  const exporter = el('button', 'add meta', 'Export')
  const importer = el('button', 'add meta', 'Import')
  const backupNote = el('p', 'meta option-note', '')
  const backupRow = el('div', 'option-keys')
  const chooser = document.createElement('input')
  chooser.type = 'file'
  chooser.accept = '.dcb'
  chooser.hidden = true
  exporter.setAttribute('type', 'button')
  importer.setAttribute('type', 'button')
  backupRow.append(exporter, importer, chooser)
  let pending: Backup | undefined
  let busy = false
  const summary = (files: number, scores: number, skins: number) => `${several(files, 'chart file')}, ${several(scores, 'play')}, ${several(skins, 'skin')}`
  function resetBackup(note: string) {
    pending = undefined
    importer.textContent = 'Import'
    backupNote.textContent = note
  }
  exporter.addEventListener('click', async () => {
    if (busy) return
    busy = true
    resetBackup('Packing...')
    try {
      const done = await exportAll()
      resetBackup(`Exported ${summary(done.files, done.scores, done.skins)} and your settings.`)
    } catch {
      resetBackup('Export failed.')
    }
    busy = false
  })
  importer.addEventListener('click', async () => {
    if (busy) return
    if (!pending) {
      chooser.value = ''
      chooser.click()
      return
    }
    busy = true
    backupNote.textContent = 'Restoring...'
    try {
      await restore(pending)
      location.reload()
    } catch {
      resetBackup('Import failed. Nothing was changed.')
      busy = false
    }
  })
  chooser.addEventListener('change', async () => {
    const file = chooser.files?.[0]
    if (!file || busy) return
    busy = true
    resetBackup('Reading...')
    try {
      pending = await readBackup(file)
      importer.textContent = 'Replace everything'
      backupNote.textContent = `${file.name}: ${summary(pending.manifest.files.length, pending.scores.length, pending.manifest.skins.length)}. Replaces everything here.`
    } catch {
      resetBackup('That file is not a Dropchart backup.')
    }
    busy = false
  })

  root.append(
    el('h2', '', 'Settings'),
    row('Volume', volume.input, volume.value),
    row('Scroll speed', speed.input, speed.value),
    row('Judgement line', line.input, line.value),
    row('Audio offset', offset.input, offset.value),
    offsetNote,
    row('Background video', video),
    row('Skin', skinName),
    row('Hit sounds', sounds),
    row('Keys', picker),
    slots,
    el('p', 'meta option-note', 'Click a key, then press the new one. Esc back'),
    row('Library', library),
    libraryNote,
    row('Backup', backupRow),
    backupNote,
  )
  paintKeys()

  definePanel('settings', (on) => {
    toggle.textContent = on ? 'Back' : 'Settings'
    root.inert = !on
    waiting = -1
    paintKeys()
    if (on) void showLibrary()
    if (on) paintOffset()
    if (!busy) resetBackup('')
    paintSkins()
    toggle.blur()
  })
  toggle.addEventListener('click', () => showPanel(openPanel() === 'settings' ? '' : 'settings'))

  window.addEventListener(
    'keydown',
    (event) => {
      if (openPanel() !== 'settings') return
      if (waiting >= 0) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.code !== 'Escape') {
          const binding = [...(bindingFor(count) ?? layoutFor(count) ?? [])]
          const taken = binding.indexOf(event.code)
          if (taken >= 0) binding[taken] = binding[waiting]
          binding[waiting] = event.code
          settings.keys[count] = binding
          save()
        }
        waiting = -1
        paintKeys()
        return
      }
      if (event.code === 'Escape') {
        event.stopImmediatePropagation()
        showPanel('')
      }
    },
    true,
  )
}
