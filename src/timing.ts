import type { Chart, ChartSet } from './chart.ts'
import { save, settings } from './settings.ts'

export interface Timing {
  errors: number[]
  total: number
}

export const SIDE = 50
export const ENOUGH = 50
export const CHART_RANGE = 50
export const GLOBAL_RANGE = 200

const UR_CUTOFF = 90
const UR_FACTOR = -0.0116
const HISTORY = 50

export function average(errors: number[]): number | undefined {
  if (!errors.length) return undefined
  let sum = 0
  for (const error of errors) sum += error
  return sum / errors.length
}

export function median(errors: number[]): number | undefined {
  if (!errors.length) return undefined
  const sorted = [...errors].sort((a, b) => a - b)
  const centre = sorted.length >> 1
  return sorted.length % 2 === 0 ? (sorted[centre - 1] + sorted[centre]) / 2 : sorted[centre]
}

export function unstableRate(errors: number[]): number | undefined {
  const mean = average(errors)
  if (mean === undefined) return undefined
  let squares = 0
  for (const error of errors) squares += (error - mean) * (error - mean)
  return 10 * Math.sqrt(squares / errors.length)
}

export function distribution(errors: number[]): { bins: number[]; size: number } {
  const bins = new Array<number>(SIDE * 2 + 1).fill(0)
  let widest = 0
  for (const error of errors) widest = Math.max(widest, Math.abs(error))
  const size = Math.max(1, Math.ceil(widest / SIDE))
  let up = true
  for (const error of errors) {
    let at = error / size
    if (Math.abs(at - Math.trunc(at)) === 0.5) {
      at = Math.trunc(at) + Math.sign(at) * (up ? 1 : 0)
      up = !up
    }
    const index = SIDE + Math.sign(at) * Math.round(Math.abs(at))
    if (index >= 0 && index < bins.length) bins[index]++
  }
  return { bins, size }
}

export function suggest(errors: number[], from: number): number | undefined {
  const middle = median(errors)
  const rate = unstableRate(errors)
  if (middle === undefined || rate === undefined) return undefined
  const change = rate >= UR_CUTOFF ? middle * Math.exp(UR_FACTOR * (rate - UR_CUTOFF)) : middle
  return Math.round(Math.min(CHART_RANGE, Math.max(-CHART_RANGE, from + change)) * 10) / 10
}

export function offsetKey(set: ChartSet, chart: Chart): string {
  return `${set.mark ?? set.id}|${chart.audioFile.toLowerCase()}`
}

export function chartOffset(key: string): number {
  return settings.offsets[key] ?? 0
}

export function setChartOffset(key: string, value: number) {
  const next = Math.round(Math.min(CHART_RANGE, Math.max(-CHART_RANGE, value)) * 10) / 10
  if (next) settings.offsets[key] = next
  else delete settings.offsets[key]
  save()
}

const history: number[] = []

export function track(timing: Timing) {
  if (timing.total < ENOUGH) return
  const middle = median(timing.errors)
  if (middle === undefined) return
  if (history.length >= HISTORY) history.shift()
  history.push(settings.offset + middle)
}

export function suggestion(): { plays: number; value: number } | undefined {
  const value = average(history)
  if (value === undefined) return undefined
  return { plays: history.length, value: Math.round(Math.min(GLOBAL_RANGE, Math.max(-GLOBAL_RANGE, value))) }
}

export function clearHistory() {
  history.length = 0
}

export function signed(value: number, digits = 0): string {
  const text = value.toFixed(digits)
  return `${value > 0 ? '+' : ''}${Number(text) === 0 ? (0).toFixed(digits) : text} ms`
}
