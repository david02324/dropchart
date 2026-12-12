import { byId } from './dom.ts'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const WIDTH = 1920
const HEIGHT = 1080

function sizeWindow() {
  if (!window.matchMedia('(display-mode: standalone)').matches) return
  const width = Math.min(screen.availWidth, WIDTH + window.outerWidth - window.innerWidth)
  const height = Math.min(screen.availHeight, HEIGHT + window.outerHeight - window.innerHeight)
  const origin = { availLeft: 0, availTop: 0, ...(screen as unknown as { availLeft?: number; availTop?: number }) }
  try {
    window.resizeTo(width, height)
    window.moveTo(
      origin.availLeft + Math.round((screen.availWidth - width) / 2),
      origin.availTop + Math.round((screen.availHeight - height) / 2),
    )
  } catch {
    return
  }
}

export function startInstall() {
  sizeWindow()
  const button = byId('install')
  let pending: InstallPrompt | undefined

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    pending = event as InstallPrompt
    button.classList.remove('gone')
  })

  window.addEventListener('appinstalled', () => {
    pending = undefined
    button.classList.add('gone')
  })

  button.addEventListener('click', async () => {
    button.blur()
    if (!pending) return
    const prompt = pending
    pending = undefined
    await prompt.prompt()
    const choice = await prompt.userChoice
    if (choice.outcome === 'accepted') button.classList.add('gone')
    else pending = prompt
  })

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then(keepOffline)
      .catch(() => undefined)
  }
}

export function keepOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  void navigator.serviceWorker.ready
    .then((registration) => {
      const cache = [location.href, ...performance.getEntriesByType('resource').map((entry) => entry.name)].filter(
        (url) => url.startsWith(location.origin),
      )
      registration.active?.postMessage({ cache })
    })
    .catch(() => undefined)
}
