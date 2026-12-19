import type { Chart } from './chart.ts'
import { byId, el } from './dom.ts'
import { fromArc, toArc } from './orb.ts'
import type { Ruleset, Session } from './rules/ruleset.ts'
import { ENOUGH, SIDE, average, chartOffset, distribution, setChartOffset, signed, suggest, unstableRate } from './timing.ts'

const AXIS = 5
const two = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function showTiming(errors: number[], total: number, key: string | undefined): (event: KeyboardEvent) => boolean {
  const { bins, size } = distribution(errors)
  const most = Math.max(1, ...bins)
  const graph = byId('result-graph')
  const bars = bins.map((count) => el('i', count ? '' : 'none'))
  graph.replaceChildren(...bars)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      bars.forEach((bar, at) => {
        bar.style.height = `${2 + (98 * bins[at]) / most}%`
      })
    }),
  )
  const labels = [el('span', '', '0')]
  labels[0].style.left = '50%'
  for (let point = 1; point <= AXIS; point++) {
    const value = (point * SIDE * size) / AXIS
    for (const side of [-1, 1]) {
      const label = el('span', '', `${side < 0 ? '-' : '+'}${Math.round(value)}`)
      label.style.left = `${50 + (side * 50 * point) / AXIS}%`
      label.style.opacity = String(1 - (point / AXIS) * 0.8)
      labels.push(label)
    }
  }
  byId('result-axis').replaceChildren(...labels)
  const mean = average(errors)
  const rate = unstableRate(errors)
  byId('result-error').textContent = mean === undefined ? '(not available)' : `${two(Math.abs(mean))} ms ${mean < 0 ? 'early' : 'late'}`
  byId('result-ur').textContent = rate === undefined ? '(not available)' : two(rate)

  const calibrate = byId<HTMLButtonElement>('result-calibrate')
  const note = byId('result-note')
  const usable = key !== undefined && errors.length >= ENOUGH
  byId('result-tune').classList.toggle('gone', key === undefined)
  calibrate.parentElement!.classList.toggle('gone', !usable)
  note.textContent =
    key === undefined
      ? ''
      : !usable
        ? 'Play too short to use for calibration.'
        : total >= ENOUGH
          ? '+ and - keys adjust. A higher offset makes notes arrive later. Settings has a suggested offset for every song.'
          : ''
  if (key === undefined) return () => false
  const target = usable ? suggest(errors, chartOffset(key)) : undefined
  const paint = () => {
    const now = chartOffset(key)
    byId('result-offset').textContent = signed(now, 1)
    calibrate.disabled = target === undefined || Math.abs(target - now) < 0.05
  }
  const move = (by: number) => {
    setChartOffset(key, chartOffset(key) + by)
    paint()
  }
  byId('result-lower').onclick = () => move(-1)
  byId('result-raise').onclick = () => move(1)
  calibrate.onclick = () => {
    if (target !== undefined) setChartOffset(key, target)
    paint()
  }
  paint()
  return (event) => {
    const by = event.code === 'Equal' || event.code === 'NumpadAdd' ? 1 : event.code === 'Minus' || event.code === 'NumpadSubtract' ? -1 : 0
    if (by) move(by)
    return by !== 0
  }
}

export function showResult(chart: Chart, ruleset: Ruleset, session: Session, before?: number, tune?: string): Promise<void> {
  const screen = byId('result')
  const rank = byId('result-rank')
  rank.textContent = session.rank
  rank.style.fontSize = `calc(${Math.min(30, 52 / Math.max(1, session.rank.length)).toFixed(1)} * var(--u))`
  byId('result-title').textContent = chart.title
  byId('result-chart').textContent = `${chart.artist} / ${chart.version} / ${ruleset.name} rules${session.verdict ? ` / ${session.verdict}` : ''}`
  byId('result-score').textContent = session.score.toLocaleString('en-US')
  byId('result-best').textContent =
    before === undefined
      ? 'First play'
      : session.score > before
        ? `New best / was ${before.toLocaleString('en-US')}`
        : `Best ${before.toLocaleString('en-US')}`
  byId('result-accuracy').textContent = `${(session.accuracy * 100).toFixed(2)}%`
  byId('result-combo').textContent = `${session.maxCombo}x`
  byId('result-counts').replaceChildren(
    ...ruleset.tiers.map((tier) => {
      const row = el('li', 'count')
      row.append(el('span', 'meta', tier.label), el('span', 'count-value', String(session.counts[tier.id] ?? 0)))
      return row
    }),
  )
  const nudge = showTiming(session.timing?.errors ?? [], session.timing?.total ?? 0, tune)
  screen.classList.add('on')
  toArc()
  return new Promise((resolve) => {
    function close(event: Event) {
      if (event instanceof KeyboardEvent && nudge(event)) {
        event.preventDefault()
        return
      }
      if (event instanceof KeyboardEvent && event.code !== 'Enter' && event.code !== 'Escape') return
      if (!(event instanceof KeyboardEvent) && event.target instanceof Element && event.target.closest('button')) return
      event.preventDefault()
      window.removeEventListener('keydown', close, true)
      screen.removeEventListener('click', close)
      screen.classList.remove('on')
      fromArc()
      resolve()
    }
    window.addEventListener('keydown', close, true)
    screen.addEventListener('click', close)
  })
}
