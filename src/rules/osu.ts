// Scoring and judgement rules follow osu!lazer's osu!mania ruleset (ppy/osu, MIT Licence, Copyright (c) ppy Pty Ltd).
import { osuStars } from './osu-stars.ts'
import type { Chart } from '../chart.ts'
import type { Judged, ObjectView, Ruleset, Session, Tier } from './ruleset.ts'

type Result = 'perfect' | 'great' | 'good' | 'ok' | 'meh' | 'miss'

const ORDER: Result[] = ['perfect', 'great', 'good', 'ok', 'meh', 'miss']
const RANGES: Record<Result, [number, number, number]> = {
  perfect: [22.4, 19.4, 13.9],
  great: [64, 49, 34],
  good: [97, 82, 67],
  ok: [127, 112, 97],
  meh: [151, 136, 121],
  miss: [188, 173, 158],
}
const ACCURACY: Record<Result, number> = { perfect: 305, great: 300, good: 200, ok: 100, meh: 50, miss: 0 }
const COMBO: Record<Result, number> = { perfect: 300, great: 300, good: 200, ok: 100, meh: 50, miss: 0 }
const COMBO_BASE = 4
const COMBO_CAP = Math.log(400) / Math.log(COMBO_BASE)
const RELEASE_LENIENCE = 1.5
const TIERS: Tier[] = [
  { id: 'perfect', label: 'Perfect' },
  { id: 'great', label: 'Great' },
  { id: 'good', label: 'Good' },
  { id: 'ok', label: 'Ok' },
  { id: 'meh', label: 'Meh' },
  { id: 'miss', label: 'Miss' },
]

interface Obj extends ObjectView {
  head: Result | null
  tail: Result | null
  body: 'held' | 'broken' | null
}

export function hitWindows(od: number): Record<Result, number> {
  const windows = {} as Record<Result, number>
  for (const tier of ORDER) {
    const [min, mid, max] = RANGES[tier]
    const scale = (od - 5) / 5
    const value = od > 5 ? mid + (max - mid) * scale : od < 5 ? mid + (mid - min) * scale : mid
    windows[tier] = Math.floor(value) + 0.5
  }
  return windows
}

function comboFactor(combo: number): number {
  return Math.min(Math.max(0.5, Math.log(combo) / Math.log(COMBO_BASE)), COMBO_CAP)
}

function start(chart: Chart): Session {
  const windows = hitWindows(chart.od)
  const lanes: Obj[][] = Array.from({ length: chart.keys }, () => [])
  for (const note of chart.notes) {
    lanes[note.lane].push({
      start: note.time,
      end: note.end,
      lane: note.lane,
      hit: false,
      missed: false,
      holding: false,
      done: false,
      head: null,
      tail: null,
      body: null,
    })
  }
  const first = lanes.map(() => 0)
  const total = chart.notes.reduce((sum, note) => sum + (note.end === undefined ? 1 : 2), 0)
  let maxComboPortion = 0
  for (let combo = 1; combo <= total; combo++) maxComboPortion += COMBO.perfect * comboFactor(combo)

  const counts: Record<string, number> = { perfect: 0, great: 0, good: 0, ok: 0, meh: 0, miss: 0 }
  const events: Judged[] = []
  let baseScore = 0
  let maxBaseScore = 0
  let judged = 0
  let comboPortion = 0

  function resultFor(offset: number): Result | null {
    const distance = Math.abs(offset)
    for (const tier of ORDER) if (distance <= windows[tier]) return tier
    return null
  }

  function rank(): string {
    const accuracy = session.accuracy
    if (accuracy === 1) return 'SS'
    if (accuracy >= 0.95) return counts.good + counts.ok + counts.meh + counts.miss > 0 ? 'S' : 'SS'
    if (accuracy >= 0.9) return 'A'
    if (accuracy >= 0.8) return 'B'
    if (accuracy >= 0.7) return 'C'
    return 'D'
  }

  function apply(obj: Obj, result: Result, offset: number) {
    counts[result]++
    session.combo = result === 'miss' ? 0 : session.combo + 1
    session.maxCombo = Math.max(session.maxCombo, session.combo)
    maxBaseScore += ACCURACY.perfect
    baseScore += ACCURACY[result]
    judged++
    comboPortion += COMBO[result] * comboFactor(session.combo)
    const accuracy = baseScore / maxBaseScore
    session.accuracy = accuracy
    session.score = Math.round(
      (150000 * comboPortion) / maxComboPortion +
        (850000 * Math.pow(accuracy, 2 + 2 * accuracy) * judged) / total,
    )
    session.rank = rank()
    events.push({ lane: obj.lane, tier: result, offset })
  }

  function settle(obj: Obj) {
    if (obj.end === undefined) {
      obj.hit = obj.head !== 'miss'
      obj.missed = !obj.hit
      obj.done = true
      return
    }
    obj.missed = obj.head === 'miss' || obj.body === 'broken' || obj.tail === 'miss'
    if (obj.tail === null) return
    if (obj.body === null) breakBody(obj, obj.tail !== 'miss')
    obj.missed = obj.head === 'miss' || obj.body === 'broken' || obj.tail === 'miss'
    obj.hit = obj.tail !== 'miss'
    obj.holding = false
    obj.done = true
  }

  function breakBody(obj: Obj, held: boolean) {
    if (obj.body !== null) return
    obj.body = held ? 'held' : 'broken'
    if (!held) session.combo = 0
  }

  function judgeHead(obj: Obj, result: Result, offset: number) {
    obj.head = result
    apply(obj, result, offset)
    settle(obj)
  }

  function judgeTail(obj: Obj, result: Result, offset: number) {
    obj.tail = result
    apply(obj, result, offset)
    settle(obj)
  }

  function forceMiss(obj: Obj) {
    if (obj.head === null) judgeHead(obj, 'miss', 0)
    if (obj.end !== undefined && obj.tail === null) {
      breakBody(obj, false)
      judgeTail(obj, 'miss', 0)
    }
  }

  function missEarlier(lane: Obj[], from: number, target: number) {
    for (let at = from; at < lane.length; at++) {
      const obj = lane[at]
      if ((obj.end ?? obj.start) >= target) break
      if (!obj.done) forceMiss(obj)
    }
  }

  const session: Session = {
    lanes,
    counts,
    score: 0,
    accuracy: 1,
    combo: 0,
    maxCombo: 0,
    rank: 'SS',
    finished: total === 0,

    press(laneIndex, time) {
      const lane = lanes[laneIndex]
      if (!lane) return
      for (let at = first[laneIndex]; at < lane.length; at++) {
        const obj = lane[at]
        if (obj.start - time > windows.miss) break
        if (obj.done) continue
        const next = lane[at + 1]
        if (next && time >= next.start) continue
        if (obj.end !== undefined) {
          if (time > obj.end && time - obj.end > windows.meh) continue
          obj.holding = true
          if (obj.head !== null) continue
        }
        const result = resultFor(time - obj.start)
        if (result === null) continue
        judgeHead(obj, result, time - obj.start)
        if (result !== 'miss') missEarlier(lane, first[laneIndex], obj.start)
        return
      }
    },

    release(laneIndex, time) {
      const lane = lanes[laneIndex]
      if (!lane) return
      for (let at = first[laneIndex]; at < lane.length; at++) {
        const obj = lane[at]
        if (obj.start - time > windows.miss) break
        if (obj.done || obj.end === undefined || !obj.holding) continue
        obj.holding = false
        if (obj.tail === null) {
          const offset = time - obj.end
          let result = resultFor(offset / RELEASE_LENIENCE)
          if (result !== null) {
            const broken = obj.head === null || obj.head === 'miss' || obj.body === 'broken'
            if (broken && result !== 'miss') result = 'meh'
            breakBody(obj, result !== 'miss')
            judgeTail(obj, result, offset)
            if (result !== 'miss') missEarlier(lane, first[laneIndex], obj.end)
            continue
          }
        }
        breakBody(obj, false)
        settle(obj)
      }
    },

    advance(time) {
      let open = false
      for (let laneIndex = 0; laneIndex < lanes.length; laneIndex++) {
        const lane = lanes[laneIndex]
        for (let at = first[laneIndex]; at < lane.length; at++) {
          const obj = lane[at]
          if (obj.start > time) break
          if (obj.done) continue
          if (obj.head === null && time - obj.start > windows.meh) judgeHead(obj, 'miss', 0)
          if (obj.end !== undefined && obj.tail === null && (time - obj.end) / RELEASE_LENIENCE > windows.meh) {
            breakBody(obj, false)
            judgeTail(obj, 'miss', 0)
          }
        }
        while (first[laneIndex] < lane.length && lane[first[laneIndex]].done) first[laneIndex]++
        if (first[laneIndex] < lane.length) open = true
      }
      session.finished = !open
    },

    drain() {
      return events.splice(0)
    },
  }
  return session
}

export const osuMania: Ruleset = {
  id: 'osu',
  name: 'osu!mania',
  tiers: TIERS,
  maxScore: 1000000,
  stars: osuStars,
  start,
}
