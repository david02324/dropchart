const LAYOUTS: Record<string, string[]> = {
  1: ['Space'],
  2: ['KeyF', 'KeyJ'],
  3: ['KeyF', 'Space', 'KeyJ'],
  4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  5: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'],
  6: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
  7: ['KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL'],
  8: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  9: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  '5S': ['ShiftLeft', 'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'ControlLeft'],
  '7S': ['ShiftLeft', 'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyF', 'KeyV', 'ControlLeft'],
  10: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyV', 'KeyN', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
}

export function layoutFor(keys: number | string): string[] | undefined {
  return LAYOUTS[keys]
}

export function keyLabel(code: string): string {
  if (code === 'Space') return 'SPC'
  if (code.startsWith('Control')) return 'CTRL'
  if (code === 'Semicolon') return ';'
  if (code === 'Comma') return ','
  if (code === 'Period') return '.'
  if (code === 'Slash') return '/'
  if (code === 'Quote') return "'"
  return code.replace(/^(Key|Digit|Arrow)/, '').slice(0, 5).toUpperCase()
}
