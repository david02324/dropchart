import type { Chart } from './chart.ts'
import { byId, el } from './dom.ts'
import { fromArc, toArc } from './orb.ts'
import type { Ruleset, Session } from './rules/ruleset.ts'

export function showResult(chart: Chart, ruleset: Ruleset, session: Session, before?: number): Promise<void> {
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
  screen.classList.add('on')
  toArc()
  return new Promise((resolve) => {
    function close(event: Event) {
      if (event instanceof KeyboardEvent && event.code !== 'Enter' && event.code !== 'Escape') return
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
