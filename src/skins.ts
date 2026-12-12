import { byId, el, say } from './dom.ts'
import { definePanel, openPanel, showPanel } from './panel.ts'
import { settings } from './settings.ts'
import { removeSkin, selectSkin } from './skin.ts'

const listeners: (() => void)[] = []
let paint = () => {}

export function onSkins(listener: () => void) {
  listeners.push(listener)
}

export function showSkins() {
  paint()
  for (const listener of listeners) listener()
}

export function startSkins() {
  const root = byId('skins')
  const list = byId('skin-list')
  const toggle = byId('skins-toggle')
  let doomed: number | undefined

  paint = () => {
    const entries: { id: number | undefined; name: string }[] = [{ id: undefined, name: 'Default' }, ...settings.skins]
    list.replaceChildren(
      ...entries.map((entry) => {
        const line = el('li', 'skin-line')
        const name = el('button', entry.id === settings.skin ? 'skin-name on' : 'skin-name', entry.name)
        name.setAttribute('type', 'button')
        name.addEventListener('click', () => {
          doomed = undefined
          say('')
          selectSkin(entry.id)
          showSkins()
        })
        line.append(name)
        if (entry.id !== undefined) {
          const id = entry.id
          const remove = el('button', 'add meta', doomed === id ? 'Click again' : 'Remove')
          remove.setAttribute('type', 'button')
          remove.addEventListener('click', () => {
            if (doomed === id) {
              doomed = undefined
              removeSkin(id)
            } else doomed = id
            say('')
            showSkins()
          })
          line.append(remove)
        }
        return line
      }),
    )
  }

  definePanel('skins', (on) => {
    root.inert = !on
    toggle.textContent = on ? 'Back' : 'Skins'
    toggle.blur()
    doomed = undefined
    if (on) say('')
    paint()
  })
  toggle.addEventListener('click', () => showPanel(openPanel() === 'skins' ? '' : 'skins'))

  window.addEventListener(
    'keydown',
    (event) => {
      if (openPanel() !== 'skins' || event.code !== 'Escape') return
      event.stopImmediatePropagation()
      showPanel('')
    },
    true,
  )
}
