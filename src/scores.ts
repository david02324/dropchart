import { run } from './library.ts'

const STORE = 'scores'

export interface Score {
  chart: string
  score: number
  accuracy: number
  maxCombo: number
  rank: string
  counts: Record<string, number>
  at: number
}

const byChart = new Map<string, Score[]>()

function keep(score: Score) {
  const list = byChart.get(score.chart)
  if (list) list.push(score)
  else byChart.set(score.chart, [score])
}

export async function loadScores(): Promise<void> {
  try {
    for (const score of (await run(STORE, 'readonly', (store) => store.getAll())) as Score[]) keep(score)
  } catch {
    return
  }
}

export function plays(chart: string | undefined): number {
  return (chart && byChart.get(chart)?.length) || 0
}

export function best(chart: string | undefined): Score | undefined {
  const list = chart ? byChart.get(chart) : undefined
  return list?.reduce((top, score) => (score.score > top.score ? score : top))
}

export function saveScore(score: Score) {
  keep(score)
  void run(STORE, 'readwrite', (store) => store.add(score)).catch(() => undefined)
}
