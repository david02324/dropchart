import { byId, el } from './dom.ts'
import { keyLabel, layoutFor } from './play/keys.ts'
import { applyVolume } from './preview.ts'
import { usage } from './library.ts'
import { definePanel, openPanel, showPanel } from './panel.ts'
import { bindingFor, save, settings } from './settings.ts'
import { removeSkin, selectSkin } from './skin.ts'

let paintSkins = () => {}

export function showSkins() {
  paintSkins()
}

const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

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
  let count = 4
  let waiting = -1

  const volume = slider(0, 100, 1, Math.round(settings.volume * 100), (value) => `${value}%`, (value) => {
    settings.volume = value / 100
    applyVolume()
  })
  const speed = slider(1, 40, 1, settings.speed, (value) => String(value), (value) => {
    settings.speed = value
  })
  const offset = slider(-200, 200, 1, settings.offset, (value) => `${value > 0 ? '+' : ''}${value} ms`, (value) => {
    settings.offset = value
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
  const skinRemove = el('button', 'add meta', 'Remove')
  const skinNote = el('p', 'meta option-note', '')
  const skinRow = el('div', 'option-keys')
  skinRow.append(skinName, skinRemove)
  const sounds = el('button', 'add meta', '')
  sounds.setAttribute('type', 'button')
  paintSkins = () => {
    const active = settings.skins.find((skin) => skin.id === settings.skin)
    skinName.textContent = active ? active.name : 'Default'
    skinRemove.classList.toggle('gone', !active)
    sounds.textContent = settings.hitsounds ? 'On' : 'Off'
    skinNote.textContent = active
      ? 'The skin sets lane width and line height.'
      : settings.skins.length > 0
        ? 'Click the name to switch skins.'
        : 'Add an .osk file to use an osu!mania skin.'
  }
  skinName.addEventListener('click', () => {
    const order: (number | undefined)[] = [undefined, ...settings.skins.map((skin) => skin.id)]
    selectSkin(order[(order.indexOf(settings.skin) + 1) % order.length])
    paintSkins()
  })
  skinRemove.addEventListener('click', () => {
    if (settings.skin !== undefined) removeSkin(settings.skin)
    paintSkins()
  })
  sounds.addEventListener('click', () => {
    settings.hitsounds = !settings.hitsounds
    save()
    paintSkins()
  })
  paintSkins()

  const fewer = el('button', 'add meta', 'Fewer')
  const more = el('button', 'add meta', 'More')
  const countLabel = el('span', 'meta option-value', '')
  const reset = el('button', 'add meta', 'Reset')
  const slots = el('div', 'slots')
  const picker = el('div', 'option-keys')
  picker.append(fewer, countLabel, more, reset)

  function paintKeys() {
    countLabel.textContent = `${count}K`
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

  root.append(
    el('h2', '', 'Settings'),
    row('Volume', volume.input, volume.value),
    row('Scroll speed', speed.input, speed.value),
    row('Judgement line', line.input, line.value),
    row('Audio offset', offset.input, offset.value),
    el('p', 'meta option-note', 'Hitting late? Raise the offset. Hitting early? Lower it.'),
    row('Background video', video),
    row('Skin', skinRow),
    skinNote,
    row('Hit sounds', sounds),
    row('Keys', picker),
    slots,
    el('p', 'meta option-note', 'Click a key, then press the new one. Esc back'),
    row('Library', library),
    libraryNote,
  )
  paintKeys()

  definePanel('settings', (on) => {
    toggle.textContent = on ? 'Back' : 'Settings'
    root.inert = !on
    waiting = -1
    paintKeys()
    if (on) void showLibrary()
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
