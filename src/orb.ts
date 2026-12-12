import { byId } from './dom.ts'

const TRAVEL = 600
const INTRO = 1800
const SETTLE = 200
const RETURN = 240

const orb = byId('orb')
let shown: Promise<void> = Promise.resolve()
let timer = 0

export interface Card {
  title: string
  artist: string
  version: string
  rating: string
  facts: string
  art?: string
}

function snap(change: () => void) {
  orb.classList.add('snap')
  change()
  void orb.offsetWidth
  orb.classList.remove('snap')
}

export function introduce(card: Card) {
  window.clearTimeout(timer)
  byId('orb-title').textContent = card.title
  byId('orb-artist').textContent = card.artist
  byId('orb-version').textContent = card.version
  byId('orb-rating').textContent = card.rating
  byId('orb-facts').textContent = card.facts
  byId('orb-jacket').classList.toggle('empty', !card.art)
  if (card.art) byId<HTMLImageElement>('orb-art').src = card.art
  else byId('orb-art').removeAttribute('src')
  snap(() => orb.classList.remove('on', 'corner', 'dark', 'arc'))
  orb.dataset.show = ''
  document.body.classList.add('starting')
  shown = new Promise((done) => {
    timer = window.setTimeout(() => {
      snap(() => orb.classList.add('on'))
      orb.dataset.show = 'intro'
      timer = window.setTimeout(done, INTRO - TRAVEL)
    }, TRAVEL)
  })
}

export function introduced(): Promise<void> {
  return shown
}

export function toCorner(dark: boolean) {
  orb.classList.remove('arc')
  orb.classList.add('on', 'corner')
  orb.classList.toggle('dark', dark)
  orb.dataset.show = 'glyph'
  window.setTimeout(() => document.body.classList.remove('starting'), SETTLE)
}

export function toCentre(show: 'menu' | 'intro') {
  orb.classList.remove('corner', 'dark', 'arc')
  orb.dataset.show = show
}

export function toArc() {
  orb.classList.remove('corner', 'dark')
  orb.classList.add('on', 'arc')
  orb.dataset.show = 'result'
}

export function fromArc() {
  document.body.classList.add('returning')
  orb.dataset.show = ''
  window.setTimeout(() => {
    snap(() => orb.classList.remove('on', 'arc'))
    document.body.classList.remove('returning')
  }, RETURN)
}

export function moveCorner(x: number, y: number) {
  orb.style.setProperty('--orb-x', `${Math.round(x)}px`)
  orb.style.setProperty('--orb-y', `${Math.round(y)}px`)
}

export function dismiss(hold = 0) {
  window.clearTimeout(timer)
  document.body.classList.remove('starting')
  orb.dataset.show = ''
  if (hold > 0) window.setTimeout(() => snap(() => orb.classList.remove('on')), hold)
  else orb.classList.remove('on')
}
