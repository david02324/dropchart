export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

export function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function say(message: string) {
  for (const status of document.querySelectorAll('.status')) {
    status.textContent = message
    status.classList.toggle('on', message !== '')
  }
}
