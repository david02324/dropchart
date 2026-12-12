// Bar lines follow osu!lazer's BarLineGenerator (ppy/osu, MIT Licence, Copyright (c) ppy Pty Ltd).
import type { Chart } from '../chart.ts'

export interface Bar {
  time: number
  major: boolean
}

export function barLines(chart: Chart): Bar[] {
  const bars: Bar[] = []
  if (chart.bars) return chart.bars.map((time) => ({ time, major: false }))
  if (chart.notes.length === 0) return bars
  const points = chart.scroll.filter((point) => point.meter !== undefined)
  if (points.length === 0) return bars
  const first = chart.notes[0].time
  const last = 1 + chart.duration
  const from = Math.min(0, first)
  points.forEach((point, at) => {
    const meter = point.meter!
    const length = point.beatLength * meter
    const end = at < points.length - 1 ? points[at + 1].time : last + length
    let start = point.time > from ? point.time : point.time + Math.ceil((from - point.time) / length) * length
    if (point.omit) start += length
    let beat = 0
    for (let time = start; end > time - 1e-3; time += length, beat++) {
      const rounded = Math.sign(time) * Math.floor(Math.abs(time) + 0.5)
      if (Math.abs(time - rounded) <= 1e-7) time = rounded
      bars.push({ time, major: beat % meter === 0 })
    }
  })
  return bars
}
