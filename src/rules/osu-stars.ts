// Star rating follows osu!lazer's mania difficulty calculator (ppy/osu, MIT Licence, Copyright (c) ppy Pty Ltd).
import type { Chart, Note } from '../chart.ts'

const SECTION = 400
const DECAY_WEIGHT = 0.9
const INDIVIDUAL_DECAY = 0.125
const OVERALL_DECAY = 0.3
const RELEASE_THRESHOLD = 30
const MULTIPLIER = 0.018
const DEPTH_LIMIT = 32

interface Item {
  start: number
  end: number
  lane: number
  delta: number
  laneDelta: number
  previous: (Item | undefined)[]
}

type Compare<T> = (a: T, b: T) => number

function swapIfGreater<T>(keys: T[], compare: Compare<T>, a: number, b: number) {
  if (a !== b && compare(keys[a], keys[b]) > 0) [keys[a], keys[b]] = [keys[b], keys[a]]
}

function downHeap<T>(keys: T[], from: number, size: number, low: number, compare: Compare<T>) {
  let at = from
  const held = keys[low + at - 1]
  while (at <= size >> 1) {
    let child = 2 * at
    if (child < size && compare(keys[low + child - 1], keys[low + child]) < 0) child++
    if (!(compare(held, keys[low + child - 1]) < 0)) break
    keys[low + at - 1] = keys[low + child - 1]
    at = child
  }
  keys[low + at - 1] = held
}

function heapSort<T>(keys: T[], low: number, high: number, compare: Compare<T>) {
  const size = high - low + 1
  for (let at = size >> 1; at >= 1; at--) downHeap(keys, at, size, low, compare)
  for (let at = size; at > 1; at--) {
    const last = low + at - 1
    if (last !== low) [keys[low], keys[last]] = [keys[last], keys[low]]
    downHeap(keys, 1, at - 1, low, compare)
  }
}

function legacySort<T>(keys: T[], from: number, to: number, compare: Compare<T>, depth: number) {
  let left = from
  let right = to
  let limit = depth
  do {
    if (limit === 0) {
      heapSort(keys, left, right, compare)
      return
    }
    let i = left
    let j = right
    const middle = i + ((j - i) >> 1)
    swapIfGreater(keys, compare, i, middle)
    swapIfGreater(keys, compare, i, j)
    swapIfGreater(keys, compare, middle, j)
    const pivot = keys[middle]
    do {
      while (compare(keys[i], pivot) < 0) i++
      while (compare(pivot, keys[j]) < 0) j--
      if (i > j) break
      if (i < j) [keys[i], keys[j]] = [keys[j], keys[i]]
      i++
      j--
    } while (i <= j)
    limit--
    if (j - left <= right - i) {
      if (left < j) legacySort(keys, left, j, compare, limit)
      left = i
    } else {
      if (i < right) legacySort(keys, i, right, compare, limit)
      right = j
    }
  } while (left < right)
}

function items(chart: Chart): Item[] {
  const sorted: Note[] = chart.notes.slice()
  if (sorted.length > 0) {
    legacySort(sorted, 0, sorted.length - 1, (a, b) => Math.round(a.time) - Math.round(b.time), DEPTH_LIMIT)
  }
  const list: Item[] = []
  const lastInLane: (Item | undefined)[] = new Array(chart.keys).fill(undefined)
  for (let at = 1; at < sorted.length; at++) {
    const note = sorted[at]
    const before = list[list.length - 1]
    const previous = before ? before.previous.slice() : new Array<Item | undefined>(chart.keys).fill(undefined)
    if (before) previous[before.lane] = before
    const same = lastInLane[note.lane]
    const item: Item = {
      start: note.time,
      end: note.end ?? note.time,
      lane: note.lane,
      delta: note.time - sorted[at - 1].time,
      laneDelta: same ? note.time - same.start : note.time,
      previous,
    }
    list.push(item)
    lastInLane[note.lane] = item
  }
  return list
}

function individual(item: Item): number {
  for (const other of item.previous) {
    if (other && other.end - 1 > item.end && item.start - 1 > other.start) return 2.5
  }
  return 2
}

function overall(item: Item): number {
  let overlapping = false
  let closest = Math.abs(item.end - item.start)
  let holdFactor = 1
  for (const other of item.previous) {
    if (!other) continue
    if (other.end - 1 > item.start && item.end - 1 > other.end && item.start - 1 > other.start) overlapping = true
    if (other.end - 1 > item.end && item.start - 1 > other.start) holdFactor = 1.25
    closest = Math.min(closest, Math.abs(item.end - other.end))
  }
  const addition = overlapping ? 1 / (1 + Math.exp(0.27 * (RELEASE_THRESHOLD - closest))) : 0
  return (1 + addition) * holdFactor
}

function decay(value: number, time: number, base: number): number {
  return value * Math.pow(base, time / 1000)
}

export function osuStars(chart: Chart): number {
  const list = items(chart)
  const lanes = new Array<number>(chart.keys).fill(0)
  const peaks: number[] = []
  let highest = 0
  let total = 1
  let strain = 0
  let peak = 0
  let sectionEnd = 0
  list.forEach((item, at) => {
    if (at === 0) sectionEnd = Math.ceil(item.start / SECTION) * SECTION
    while (item.start > sectionEnd) {
      const since = sectionEnd - list[at - 1].start
      peaks.push(peak)
      peak = decay(highest, since, INDIVIDUAL_DECAY) + decay(total, since, OVERALL_DECAY)
      sectionEnd += SECTION
    }
    lanes[item.lane] = decay(lanes[item.lane], item.laneDelta, INDIVIDUAL_DECAY) + individual(item)
    highest = item.delta <= 1 ? Math.max(highest, lanes[item.lane]) : lanes[item.lane]
    total = decay(total, item.delta, OVERALL_DECAY) + overall(item)
    strain += highest + total - strain
    peak = Math.max(strain, peak)
  })
  peaks.push(peak)
  let difficulty = 0
  let weight = 1
  for (const value of peaks.filter((value) => value > 0).sort((a, b) => b - a)) {
    difficulty += value * weight
    weight *= DECAY_WEIGHT
  }
  return difficulty * MULTIPLIER
}
