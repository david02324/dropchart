// Scroll positions follow osu!lazer's sequential scroll algorithm (ppy/osu, MIT Licence, Copyright (c) ppy Pty Ltd).
import type { Chart } from '../chart.ts'

const DEFAULT_BEAT_LENGTH = 1000

export function commonBeatLength(chart: Chart): number {
  const points = chart.scroll
  if (points.length === 0) return DEFAULT_BEAT_LENGTH
  const totals = new Map<number, number>()
  points.forEach((point, at) => {
    const from = at === 0 ? 0 : point.time
    const to = at === points.length - 1 ? chart.duration : points[at + 1].time
    const key = Math.round(point.beatLength * 1000) / 1000
    totals.set(key, (totals.get(key) ?? 0) + (point.time > chart.duration ? 0 : to - from))
  })
  let best = 0
  let longest = -Infinity
  for (const [beatLength, total] of totals) {
    if (total > longest) {
      longest = total
      best = beatLength
    }
  }
  if (best === 0) return DEFAULT_BEAT_LENGTH
  const lengths = points.map((point) => point.beatLength)
  return Math.min(Math.max(best, Math.min(...lengths)), Math.max(...lengths))
}

export function scroller(chart: Chart): (time: number) => number {
  const base = commonBeatLength(chart)
  const points = chart.scroll.filter((point) => point.time <= chart.duration)
  if (points.length === 0) return (time) => time
  const times = points.map((point) => point.time)
  const rates = points.map((point) => (point.velocity * base) / point.beatLength)
  const positions = [0]
  for (let at = 1; at < points.length; at++) {
    positions.push(positions[at - 1] + (times[at] - times[at - 1]) * rates[at - 1])
  }
  return (time) => {
    let low = 0
    let high = times.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (times[middle] <= time) low = middle
      else high = middle - 1
    }
    return positions[low] + (time - times[low]) * rates[low]
  }
}
