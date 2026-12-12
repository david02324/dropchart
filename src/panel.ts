const hooks: Record<string, (on: boolean) => void> = {}
let current = ''

export function definePanel(name: string, hook: (on: boolean) => void) {
  hooks[name] = hook
  hook(false)
}

export function showPanel(name: string) {
  if (current === name) return
  if (current) {
    document.body.classList.remove(current)
    hooks[current](false)
  }
  current = name
  if (name) {
    document.body.classList.add(name)
    hooks[name](true)
  }
}

export function openPanel(): string {
  return current
}
