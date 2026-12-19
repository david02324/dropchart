import type { Chart } from '../chart.ts'
import type { Judged, ObjectView, Ruleset, Session, Tier } from './ruleset.ts'

const IDS = ['pg', 'gr', 'gd', 'bd', 'pr']
const TIERS: Tier[] = [
  { id: 'pg', label: 'PGreat' },
  { id: 'gr', label: 'Great' },
  { id: 'gd', label: 'Good' },
  { id: 'bd', label: 'Bad' },
  { id: 'pr', label: 'Poor' },
  { id: 'ms', label: 'Empty Poor' },
]
const NOTE: Record<number, number[][]> = {
  5: [[20, 20], [50, 50], [100, 100], [150, 150]],
  7: [[20, 20], [60, 60], [150, 150], [280, 220]],
}
const TAIL: Record<number, number[][]> = {
  5: [[120, 120], [150, 150], [200, 200], [250, 250]],
  7: [[120, 120], [160, 160], [200, 200], [280, 220]],
}
const SCRATCH_EXTRA = 10
const EMPTY_LATE = 150
const EMPTY_EARLY = 500
const START = 20
const FLOOR = 2
const BORDER: Record<number, number> = { 5: 50, 7: 60 }
const LOSS = [0, 0, 0, -1.5, -3]
const EMPTY_LOSS = -0.5
const GRADES: [number, string][] = [[8, 'AAA'], [7, 'AA'], [6, 'A'], [5, 'B'], [4, 'C'], [3, 'D'], [2, 'E'], [-Infinity, 'F']]

interface Obj extends ObjectView {
  tier: number
  head: number
  early: number
  damage: number
}

function start(chart: Chart): Session {
  const keys = chart.keys - 1 > 5 ? 7 : 5
  const rate = (chart.rank ?? 75) / 100
  const windows = (table: number[][], lane: number) => table.map(([late, early]) => [(late + (lane === 0 ? SCRATCH_EXTRA : 0)) * rate, (early + (lane === 0 ? SCRATCH_EXTRA : 0)) * rate])
  const lanes: Obj[][] = Array.from({ length: chart.keys }, () => [])
  let amount = 0
  for (const note of chart.notes) {
    lanes[note.lane]?.push({
      start: note.time,
      end: note.end,
      lane: note.lane,
      kind: note.kind,
      hit: false,
      missed: false,
      holding: false,
      done: false,
      tier: -1,
      head: -1,
      early: -1,
      damage: note.damage ?? 0,
    })
    if (note.kind !== 'mine') amount++
  }
  const total = chart.total ?? Math.max(260, (7.605 * amount) / (0.01 * amount + 6.5))
  const gain = amount > 0 ? total / amount : 0
  const noteWindows = lanes.map((_, lane) => windows(NOTE[keys], lane))
  const tailWindows = lanes.map((_, lane) => windows(TAIL[keys], lane))
  const emptyLate = lanes.map((_, lane) => EMPTY_LATE + (lane === 0 && keys === 7 ? SCRATCH_EXTRA : 0))
  const counts: Record<string, number> = { pg: 0, gr: 0, gd: 0, bd: 0, pr: 0, ms: 0 }
  const events: Judged[] = []
  const down = lanes.map(() => false)
  const first = lanes.map(() => 0)
  const crossed = lanes.map(() => 0)
  const scan = lanes.map(() => 0)
  const reach = Math.max(...noteWindows.map((table) => table[3][0]), ...emptyLate)
  const active: (Obj | undefined)[] = lanes.map(() => undefined)
  let gauge = START
  let judged = 0
  let now = -Infinity

  function grade(table: number[][], early: number): number {
    const at = table.findIndex(([late, soon]) => early >= -late && early <= soon)
    return at < 0 ? 4 : at
  }

  function fill(delta: number) {
    gauge = Math.min(100, Math.max(FLOOR, gauge + delta))
    session.health = gauge / 100
    session.verdict = gauge >= BORDER[keys] ? 'Clear' : 'Failed'
  }

  function settle(obj: Obj, tier: number, early: number, timed = false) {
    obj.tier = tier
    obj.done = true
    obj.holding = false
    obj.hit = tier < 4 && (obj.end === undefined || tier < 3)
    obj.missed = !obj.hit
    counts[IDS[tier]]++
    judged++
    if (tier < 3) session.combo++
    else session.combo = 0
    session.maxCombo = Math.max(session.maxCombo, session.combo)
    session.score += tier === 0 ? 2 : tier === 1 ? 1 : 0
    session.accuracy = session.score / (judged * 2)
    session.rank = GRADES.find(([least]) => session.accuracy * 9 >= least)![1]
    fill(tier < 2 ? gain : tier === 2 ? gain / 2 : LOSS[tier])
    events.push({ lane: obj.lane, tier: IDS[tier], offset: -early, flash: tier < 3, timed })
  }

  const session: Session = {
    lanes,
    counts,
    score: 0,
    accuracy: 0,
    combo: 0,
    maxCombo: 0,
    rank: 'F',
    health: START / 100,
    border: BORDER[keys] / 100,
    verdict: 'Failed',
    failed: false,
    finished: amount === 0,

    press(laneIndex, time) {
      const lane = lanes[laneIndex]
      if (!lane) return
      down[laneIndex] = true
      const holding = active[laneIndex]
      if (holding) {
        holding.early = -1
        holding.holding = true
        return
      }
      const table = noteWindows[laneIndex]
      const blank = (early: number) => early >= -emptyLate[laneIndex] && early <= EMPTY_EARLY
      while (scan[laneIndex] < lane.length && lane[scan[laneIndex]].start < time - reach - 1000) scan[laneIndex]++
      let target: Obj | undefined
      let tier = 6
      for (let at = scan[laneIndex]; at < lane.length; at++) {
        const obj = lane[at]
        const early = obj.start - time
        if (early >= EMPTY_EARLY) break
        if (early < -reach || obj.kind === 'mine') continue
        const later = target !== undefined && obj.tier < 0 && target.start < time - table[2][0] && obj.start <= time + table[2][1]
        if (target && target.tier < 0 && !later) continue
        if (obj.tier >= 0) tier = blank(early) ? 5 : 6
        else {
          tier = grade(table, early)
          if (tier === 4) tier = blank(early) ? 5 : 6
        }
        if (tier === 6) target = undefined
        else if (tier < 4 || !target || Math.abs(target.start - time) > Math.abs(early)) target = obj
      }
      if (!target) return
      if (tier === 5) {
        counts.ms++
        if (keys === 5) session.combo = 0
        fill(EMPTY_LOSS)
        events.push({ lane: laneIndex, tier: 'pr', offset: 0, flash: false })
        return
      }
      const early = target.start - time
      if (target.end === undefined) {
        settle(target, tier, early, true)
        return
      }
      target.head = tier
      target.holding = true
      active[laneIndex] = target
      events.push({ lane: laneIndex, tier: IDS[tier], offset: -early, quiet: true, flash: true, timed: true })
    },

    release(laneIndex, time) {
      down[laneIndex] = false
      const obj = active[laneIndex]
      if (!obj || obj.end === undefined) return
      const early = obj.end - time
      const tier = Math.max(grade(tailWindows[laneIndex], early), obj.head)
      if (tier >= 3) {
        active[laneIndex] = undefined
        settle(obj, 3, early)
        return
      }
      obj.early = tier
      obj.holding = false
    },

    advance(time) {
      if (time < now) return
      now = time
      let open = false
      for (let laneIndex = 0; laneIndex < lanes.length; laneIndex++) {
        const lane = lanes[laneIndex]
        const late = noteWindows[laneIndex][3][0]
        const obj = active[laneIndex]
        if (obj && time >= obj.end!) {
          active[laneIndex] = undefined
          settle(obj, obj.early >= 0 ? obj.early : obj.head, 0)
        }
        for (; crossed[laneIndex] < lane.length && lane[crossed[laneIndex]].start <= time; crossed[laneIndex]++) {
          const mine = lane[crossed[laneIndex]]
          if (mine.kind !== 'mine' || !down[laneIndex]) continue
          mine.tier = 4
          mine.hit = true
          mine.done = true
          fill(-mine.damage)
          events.push({ lane: laneIndex, tier: 'pr', offset: 0, quiet: true, flash: false })
        }
        for (let at = first[laneIndex]; at < lane.length; at++) {
          const next = lane[at]
          if (next.start >= time - late) break
          if (next.done || next === active[laneIndex]) continue
          if (next.kind === 'mine') next.done = true
          else settle(next, 4, next.start - time)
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

export const bms: Ruleset = {
  id: 'bms',
  name: 'BMS',
  tiers: TIERS,
  maxScore: 0,
  stars: (chart) => chart.level ?? 0,
  rating: (chart) => String(chart.level ?? 0),
  facts: (chart) => {
    const mines = chart.notes.filter((note) => note.kind === 'mine').length
    return `Level ${chart.level ?? 0} / Rank ${Math.round(chart.rank ?? 75)}%${mines > 0 ? ` / ${mines.toLocaleString('en-US')} mine${mines === 1 ? '' : 's'}` : ''}`
  },
  start,
}
