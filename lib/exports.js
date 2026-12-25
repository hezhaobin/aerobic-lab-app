import { avg, drift, pace } from './util.js';
import { testMetrics } from './testmetrics.js';
import { volume } from './plan.js';

export function testsCsv(tests) {
  const keys = ['date', 'pace', 'pace1', 'pace2', 'hr1', 'hr2', 'mean_hr', 'drift_pct', 'decoupling_pct', 'efficiency', 'grade', 'discount', 'rpe', 'sensor', 'conditions', 'notes'];
  const quote = x => '"' + String(x ?? '').replaceAll('"', '""') + '"';
  const derived = t => {
    const m = testMetrics(t);
    return { mean_hr: avg(t), drift_pct: drift(t), decoupling_pct: m.decoupling, efficiency: m.ef, grade: m.grade,
      pace1: t.pace1 ? pace(t.pace1) : '', pace2: t.pace2 ? pace(t.pace2) : '', discount: t.discount ? 'yes' : '' };
  };
  return [keys.join(','), ...tests.map(t => { const d = derived(t); return keys.map(k => quote(k in d ? d[k] : t[k])).join(','); })].join('\n');
}

export function reviewMarkdown(state) {
  const weeks = [...new Set(state.plan.days.map(d => d.week))].map(w => {
    const ds = state.plan.days.filter(d => d.week === w);
    const a = state.activities.filter(x => ds.some(d => d.date === x.date));
    return `- Week ${w}: ${a.reduce((s, x) => s + x.km, 0).toFixed(1)} km recorded / ${ds.reduce((s, x) => s + x.km, 0)} km planned`;
  });
  return `# Aerobic Lab review\n\n## Weekly actual mileage\n${weeks.join('\n')}\n\n## Records\n\n`
    + '```json\n' + JSON.stringify(state, null, 2) + '\n```\n';
}

export function planIcs(plan, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aerobic Lab//Training//EN'];
  const fmt = s => s.replace(/-/g, '');
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  for (const d of plan.days) {
    const next = new Date(d.date + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    lines.push('BEGIN:VEVENT', `UID:${d.date}-${plan.plan_id}@aerobic-lab`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${fmt(d.date)}`, `DTEND;VALUE=DATE:${fmt(next.toISOString().slice(0, 10))}`,
      `SUMMARY:${esc(d.title + ' ' + volume(d))}`,
      `DESCRIPTION:${esc([d.detail, ...(d.sets || []).map(x => `${x.name}: ${x.dist}${x.note ? ' — ' + x.note : ''}`)].join('\n'))}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
