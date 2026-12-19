import type { Chart } from '../chart.ts'

export interface Tier {
  id: string
  label: string
}

export interface Judged {
  lane: number
  tier: string
  offset: number
  quiet?: boolean
  flash?: boolean
  timed?: boolean
}

export interface ObjectView {
  start: number
  end?: number
  lane: number
  kind?: string
  hit: boolean
  missed: boolean
  holding: boolean
  done: boolean
}

export interface Session {
  readonly lanes: ObjectView[][]
  readonly counts: Record<string, number>
  score: number
  accuracy: number
  combo: number
  maxCombo: number
  rank: string
  health: number
  failed: boolean
  border?: number
  verdict?: string
  timing?: { errors: number[]; total: number }
  finished: boolean
  press(lane: number, time: number): void
  release(lane: number, time: number): void
  advance(time: number): void
  drain(): Judged[]
}

export interface Ruleset {
  id: string
  name: string
  tiers: Tier[]
  maxScore: number
  stars(chart: Chart): number
  rating(chart: Chart): string
  facts(chart: Chart): string
  start(chart: Chart): Session
}
