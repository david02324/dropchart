// Judgement, hold, mine, scoring, grade and life rules follow StepMania 5.1's dance game with default preferences and the default theme's metrics (stepmania/stepmania, see THIRD_PARTY_NOTICES.md): Player, ScoreKeeperNormal, LifeMeterBar and PlayerStageStats.
import type { Chart } from '../chart.ts'
import { beatAt } from '../formats/sm.ts'
import type { Judged, ObjectView, Ruleset, Session, Tier } from './ruleset.ts'

type Tap = 'w1' | 'w2' | 'w3' | 'w4' | 'w5' | 'miss'

const ROWS_PER_BEAT = 48
const ORDER: Tap[] = ['w1', 'w2', 'w3', 'w4', 'w5']
const WINDOW: Record<string, number> = { w1: 22.5, w2: 45, w3: 90, w4: 135, w5: 180 }
const MINE_WINDOW = 90
const HOLD_WINDOW = 250
const ROLL_WINDOW = 500
const MISS_AFTER = 500
const SEARCH = 1000
const RANK: Record<Tap, number> = { w1: 5, w2: 4, w3: 3, w4: 2, w5: 1, miss: 0 }
const PERCENT: Record<string, number> = { w1: 3, w2: 2, w3: 1, w4: 0, w5: 0, miss: 0, held: 3, letgo: 0, mine: -2 }
const GRADE: Record<string, number> = { w1: 2, w2: 2, w3: 1, w4: 0, w5: -4, miss: -8, held: 6, letgo: 0, mine: -8 }
const LIFE: Record<string, number> = { w1: 0.008, w2: 0.008, w3: 0.004, w4: 0, w5: -0.04, miss: -0.08, mine: -0.16, held: 0.008, letgo: -0.08, missed: 0 }
const POINTS: Record<string, number> = { w1: 10, w2: 9, w3: 5 }
const MAX_SCORE = 100000000
const INITIAL_LIFE = 0.5
const HOT_PENALTY = -0.1
const REGAIN = 5
const GRADES: [number, string][] = [
  [1, 'AAAA'],
  [1, 'AAA'],
  [0.98, 'AA+'],
  [0.96, 'AA'],
  [0.94, 'AA-'],
  [0.92, 'A+'],
  [0.89, 'A'],
  [0.86, 'A-'],
  [0.83, 'B+'],
  [0.8, 'B'],
  [0.76, 'B-'],
  [0.72, 'C+'],
  [0.68, 'C'],
  [0.64, 'C-'],
  [0.6, 'D+'],
  [0.55, 'D'],
  [-Infinity, 'D-'],
]
const TIERS: Tier[] = [
  { id: 'w1', label: 'Flawless' },
  { id: 'w2', label: 'Perfect' },
  { id: 'w3', label: 'Great' },
  { id: 'w4', label: 'Good' },
  { id: 'w5', label: 'Bad' },
  { id: 'miss', label: 'Miss' },
  { id: 'held', label: 'OK' },
  { id: 'letgo', label: 'NG' },
  { id: 'mine', label: 'Hit Mine' },
]

interface Obj extends ObjectView {
  row: number
  tap: Tap | 'mine' | 'avoid' | null
  offset: number
  hold: 'held' | 'letgo' | 'missed' | null
  life: number
  lifeAt: number
  group?: Group
}

interface Group {
  notes: Obj[]
  judged: boolean
}

function start(chart: Chart): Session {
  const pieces = chart.timing ?? []
  const lanes: Obj[][] = Array.from({ length: chart.keys }, () => [])
  const groups = new Map<number, Group>()
  let holds = 0
  for (const note of chart.notes) {
    const obj: Obj = {
      start: note.time,
      end: note.end,
      lane: note.lane,
      kind: note.kind,
      hit: false,
      missed: false,
      holding: false,
      done: false,
      row: note.row ?? 0,
      tap: null,
      offset: 0,
      hold: null,
      life: 1,
      lifeAt: note.time,
    }
    lanes[note.lane].push(obj)
    if (note.kind === 'mine' || note.kind === 'fake') continue
    let group = groups.get(obj.row)
    if (!group) groups.set(obj.row, (group = { notes: [], judged: false }))
    group.notes.push(obj)
    obj.group = group
    if (note.end !== undefined) holds++
  }
  const total = groups.size + holds
  const sum = (total * (total + 1)) / 2
  const base = MAX_SCORE / 10
  const possiblePercent = groups.size * PERCENT.w1 + holds * PERCENT.held
  const possibleGrade = groups.size * GRADE.w1 + holds * GRADE.held
  let bonus = MAX_SCORE
  for (let hit = 1; hit <= total; hit++) bonus -= Math.floor((10 * hit * base) / sum)

  const counts: Record<string, number> = { w1: 0, w2: 0, w3: 0, w4: 0, w5: 0, miss: 0, held: 0, letgo: 0, mine: 0 }
  const events: Judged[] = []
  const down = lanes.map(() => false)
  const first = lanes.map(() => 0)
  const crossed = lanes.map(() => 0)
  let hits = 0
  let percent = 0
  let grade = 0
  let regain = 0
  let now = -Infinity

  function rowAt(time: number): number {
    return Math.round(beatAt(pieces, time / 1000) * ROWS_PER_BEAT)
  }

  function changeLife(delta: number, hold: boolean) {
    if (session.health >= 1 && delta < 0) delta = hold ? HOT_PENALTY : Math.min(delta, HOT_PENALTY)
    if (delta >= 0) {
      regain = Math.max(regain - 1, 0)
      if (regain > 0) delta = 0
    } else regain = Math.max(regain, Math.min(REGAIN, regain + REGAIN))
    if (session.failed) return
    session.health = Math.min(1, Math.max(0, session.health + delta))
    if (session.health <= 0) session.failed = true
  }

  function addScore(tier: string) {
    hits++
    if (session.failed) return
    session.score += Math.floor(((POINTS[tier] ?? 0) * hits * base) / sum)
    if (hits === total && (tier === 'w1' || tier === 'w2')) session.score += bonus
  }

  function fullCombo(least: number): boolean {
    if (counts.letgo > 0) return false
    for (const tier of ['miss', ...ORDER] as Tap[]) if (RANK[tier] < least && counts[tier] > 0) return false
    return ORDER.some((tier) => RANK[tier] >= least && counts[tier] > 0)
  }

  function tally(tier: string) {
    counts[tier]++
    if (!session.failed) percent += PERCENT[tier]
    grade += GRADE[tier]
    const ratio = possiblePercent === 0 ? 0 : percent === possiblePercent ? 1 : Math.max(0, percent / possiblePercent)
    session.accuracy = ratio === 1 ? 1 : Math.floor((ratio + 0.000001) * 10000) / 10000
    if (session.failed) {
      session.rank = 'F'
      return
    }
    if (fullCombo(RANK.w1)) session.rank = GRADES[0][1]
    else if (fullCombo(RANK.w2)) session.rank = GRADES[1][1]
    else {
      const share = possibleGrade === 0 ? 0 : grade / possibleGrade
      session.rank = GRADES.slice(2).find(([least]) => share >= least)![1]
    }
  }

  function judgeGroup(group: Group) {
    if (group.judged || group.notes.some((note) => note.tap === null)) return
    group.judged = true
    let last = group.notes[0]
    let late = -Infinity
    for (const note of group.notes) {
      if (note.tap === 'miss') {
        last = note
        break
      }
      if (note.offset < late) continue
      late = note.offset
      last = note
    }
    const tier = last.tap as Tap
    if (RANK[tier] >= RANK.w3) session.combo += group.notes.length
    else session.combo = 0
    session.maxCombo = Math.max(session.maxCombo, session.combo)
    addScore(tier)
    changeLife(LIFE[tier], false)
    tally(tier)
    for (const note of group.notes) {
      const shown = RANK[tier] >= RANK.w3 && note.tap !== 'miss'
      if (note.end === undefined) {
        note.hit = shown
        note.missed = !shown
        note.done = true
      } else if (note.tap === 'miss') note.missed = true
      events.push({ lane: note.lane, tier, offset: note.offset, flash: shown, timed: note.tap !== 'miss' })
    }
  }

  function judgeHold(obj: Obj, result: 'held' | 'letgo' | 'missed') {
    obj.hold = result
    obj.holding = false
    obj.done = true
    obj.hit = result === 'held'
    obj.missed = result !== 'held'
    if (result !== 'missed') {
      addScore(result === 'held' ? 'w1' : 'w4')
      tally(result)
    }
    changeLife(LIFE[result], result === 'letgo')
    if (result === 'held') events.push({ lane: obj.lane, tier: 'held', offset: 0, quiet: true })
    else if (result === 'letgo') events.push({ lane: obj.lane, tier: 'letgo', offset: 0, flash: false })
  }

  function hitMine(obj: Obj) {
    obj.tap = 'mine'
    obj.hit = true
    obj.done = true
    changeLife(LIFE.mine, false)
    tally('mine')
    events.push({ lane: obj.lane, tier: 'mine', offset: 0, flash: false })
  }

  function updateHold(obj: Obj, time: number) {
    if (obj.hold !== null || obj.end === undefined || obj.tap === null || time < obj.start) return
    if (obj.tap === 'miss') {
      if (time >= obj.end) judgeHold(obj, 'missed')
      return
    }
    const until = Math.min(time, obj.end)
    const from = Math.max(obj.lifeAt, obj.start)
    const roll = obj.kind === 'roll'
    if (!roll && down[obj.lane]) obj.life = 1
    else obj.life = Math.max(0, obj.life - Math.max(0, until - from) / (roll ? ROLL_WINDOW : HOLD_WINDOW))
    obj.lifeAt = until
    obj.holding = obj.life > 0 && (roll || down[obj.lane])
    if (obj.life <= 0) judgeHold(obj, 'letgo')
    else if (time >= obj.end) judgeHold(obj, 'held')
  }

  function closest(laneIndex: number, time: number): Obj | undefined {
    const lane = lanes[laneIndex]
    const row = rowAt(time)
    const reach = Math.max(rowAt(time + SEARCH) - row, row - rowAt(time - SEARCH)) + ROWS_PER_BEAT
    let next: Obj | undefined
    let previous: Obj | undefined
    for (let at = first[laneIndex]; at < lane.length; at++) {
      const obj = lane[at]
      if (obj.row >= row + reach) break
      if (obj.tap !== null || obj.kind === 'fake') continue
      if (obj.row >= row) {
        next = obj
        break
      }
      if (obj.row >= row - reach) previous = obj
    }
    if (!next || !previous) return next ?? previous
    return Math.abs(row - next.row) > Math.abs(row - previous.row) ? previous : next
  }

  function step(laneIndex: number, time: number, release: boolean) {
    const obj = closest(laneIndex, time)
    if (!obj) return
    const offset = time - obj.start
    const distance = Math.abs(offset)
    if (obj.kind === 'mine') {
      if (!release && distance <= MINE_WINDOW) hitMine(obj)
      return
    }
    if ((obj.kind === 'lift') !== release) return
    const tier = ORDER.find((name) => distance <= WINDOW[name])
    if (!tier) return
    obj.tap = tier
    obj.offset = offset
    if (obj.end !== undefined) {
      obj.life = 1
      obj.lifeAt = Math.max(time, obj.start)
    }
    if (obj.group) judgeGroup(obj.group)
  }

  const session: Session = {
    lanes,
    counts,
    score: 0,
    accuracy: 0,
    combo: 0,
    maxCombo: 0,
    rank: GRADES[GRADES.length - 1][1],
    health: INITIAL_LIFE,
    failed: false,
    finished: total === 0,

    press(laneIndex, time) {
      const lane = lanes[laneIndex]
      if (!lane) return
      for (let at = first[laneIndex]; at < lane.length; at++) {
        const obj = lane[at]
        if (obj.start > time) break
        updateHold(obj, time)
        if (obj.kind === 'roll' && obj.hold === null && obj.tap !== null && obj.tap !== 'miss') {
          obj.life = 1
          obj.lifeAt = time
        }
      }
      down[laneIndex] = true
      for (let at = first[laneIndex]; at < lane.length; at++) {
        if (lane[at].start > time) break
        updateHold(lane[at], time)
      }
      step(laneIndex, time, false)
    },

    release(laneIndex, time) {
      const lane = lanes[laneIndex]
      if (!lane) return
      for (let at = first[laneIndex]; at < lane.length; at++) {
        if (lane[at].start > time) break
        updateHold(lane[at], time)
      }
      down[laneIndex] = false
      step(laneIndex, time, true)
    },

    advance(time) {
      if (time < now) return
      now = time
      let open = false
      for (let laneIndex = 0; laneIndex < lanes.length; laneIndex++) {
        const lane = lanes[laneIndex]
        for (; crossed[laneIndex] < lane.length && lane[crossed[laneIndex]].start <= time; crossed[laneIndex]++) {
          const obj = lane[crossed[laneIndex]]
          if (obj.kind === 'mine' && obj.tap === null && down[laneIndex]) hitMine(obj)
        }
        for (let at = first[laneIndex]; at < lane.length; at++) {
          const obj = lane[at]
          if (obj.start > time) break
          if (obj.kind === 'fake') {
            obj.done = time - obj.start > MISS_AFTER
            continue
          }
          if (obj.tap === null && time - obj.start > MISS_AFTER) {
            if (obj.kind === 'mine') {
              obj.tap = 'avoid'
              obj.done = true
            } else {
              obj.tap = 'miss'
              if (obj.group) judgeGroup(obj.group)
            }
          }
          updateHold(obj, time)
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

export const stepMania: Ruleset = {
  id: 'sm',
  name: 'StepMania',
  tiers: TIERS,
  maxScore: MAX_SCORE,
  stars: (chart) => chart.level ?? 0,
  rating: (chart) => String(chart.level ?? 0),
  facts: (chart) => {
    const mines = chart.notes.filter((note) => note.kind === 'mine').length
    return `Level ${chart.level ?? 0}${mines > 0 ? ` / ${mines.toLocaleString('en-US')} mine${mines === 1 ? '' : 's'}` : ''}`
  },
  start,
}
