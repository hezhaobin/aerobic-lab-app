import { esc, dateLocal, drift, avg } from './util.js';

export const TABS = ['Home', 'Plan', 'Test', 'Recovery', 'Trends', 'Data'];

const metric = (label, val) => `<div class="metric"><small>${label}</small><strong>${esc(val)}</strong></div>`;
const field = (name, label, type = 'number', value = '', attrs = '') =>
  `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`;
const score = (name, label) => field(name, label, 'number', '', 'min="0" max="10" required');
const notes = () => '<label for="notes">Notes</label><textarea id="notes" name="notes"></textarea>';
const dateField = () => field('date', 'Date', 'date', dateLocal(), 'required');

export function nav(tab) {
  return TABS.map(t => `<button class="${t === tab ? 'active' : ''}" data-tab="${t}">${t}</button>`).join('');
}

export function chart(a, title, bounds) {
  if (!a.length) return `<p class="muted">${title}: no data yet.</p>`;
  const min = bounds?.[0] ?? Math.min(...a.map(x => x[1])) - 1;
  const max = bounds?.[1] ?? Math.max(...a.map(x => x[1])) + 1;
  const pts = a.map((x, i) => [40 + (a.length === 1 ? 140 : i * 280 / (a.length - 1)), 130 - (x[1] - min) / (max - min) * 110]);
  return `<h3>${title}</h3><svg viewBox="0 0 350 158" role="img" aria-label="${title}">`
    + '<path d="M40 15V130H320" fill="none" stroke="#a5b8af"/>'
    + `<text x="3" y="22" font-size="10">${max.toFixed(1)}</text><text x="3" y="130" font-size="10">${min.toFixed(1)}</text>`
    + `<polyline points="${pts.map(p => p.join(',')).join(' ')}" stroke="#21634e" stroke-width="2" fill="none"/>`
    + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#21634e"/>`).join('')
    + `<text x="40" y="150" font-size="10">${esc(a[0][0])}</text>`
    + (a.length > 1 ? `<text x="320" y="150" text-anchor="end" font-size="10">${esc(a.at(-1)[0])}</text>` : '')
    + '</svg>';
}

function home(state) {
  const p = state.plan, now = dateLocal(), last = state.tests.at(-1), r = state.recovery.at(-1);
  const next = p?.days.find(d => d.date >= now && !state.completed[d.date]);
  const { vt1, vt1Source } = state.settings;
  const vt1Label = 'VT1 HR' + (vt1Source ? ' · ' + esc(vt1Source) : '');
  return `<section id="backup-reminder" class="notice" hidden>
  <div class="row between">
    <span>Backup due. Export your records and keep a copy off this device.</span>
    <button type="button" data-tab="Data">Go to backups</button>
  </div>
</section><section><h2>${next ? 'Next planned session' : 'Training overview'}</h2>${next
    ? `<p class="muted">${esc(next.date)}</p><h3>${esc(next.title)} · ${next.km} km</h3><p>${esc(next.detail)}</p>`
    : '<p>No upcoming session.</p>'}<div class="grid">${metric(vt1Label, vt1 ? vt1 + ' bpm' : 'Not set')}${metric('Latest test HR', last ? avg(last).toFixed(1) + ' bpm' : '—')}${metric('Latest HR drift', last ? drift(last).toFixed(1) + '%' : '—')}${metric('Latest afternoon energy', r ? r.pm + '/10' : '—')}</div></section><section><h2>Quick start</h2><p>Record a standardized test, log daily energy, or review the current schedule. No records are uploaded.</p><div class="actions">${['Test', 'Recovery', 'Plan', 'Data'].map(t => `<button data-tab="${t}">${t}</button>`).join('')}</div></section>`;
}

function planTab(state, week) {
  const p = state.plan, ds = p?.days.filter(d => d.week === week) || [];
  const max = Math.max(1, ...(p?.days.map(d => d.week) || []));
  const rows = ds.map(d => {
    const done = state.completed[d.date], x = done?.prescription || d;
    return `<div class="day"><small>${esc(d.date.slice(5))}</small><div><strong>${esc(x.title)} · ${x.km} km</strong><p>${esc(x.detail)}</p><details><summary>Recovery alternative</summary><p>${esc(x.alternative)}</p></details></div><input type="checkbox" aria-label="Complete ${esc(d.title)}" data-done="${d.date}" ${done ? 'checked' : ''}></div>`;
  }).join('');
  return `<section><div class="row between"><button id="prev" ${week <= 1 ? 'disabled' : ''}>←</button><h2>Week ${week} / ${max}</h2><button id="next" ${week >= max ? 'disabled' : ''}>→</button></div><p class="muted">${esc(p?.title)} · v${p?.version ?? '—'}</p><div class="grid">${metric('Planned distance', ds.reduce((a, d) => a + d.km, 0) + ' km')}${metric('Completed sessions', ds.filter(d => state.completed[d.date]).length + '/' + ds.length)}</div>${rows}<p class="notice">Do not make up missed sessions. Unusual breathlessness, illness or persistent fatigue override the plan.</p></section>`;
}

function testTab() {
  return `<section><h2>Submaximal running test</h2><p>15 min easy warm-up + 30 min constant comfortable pace. Use the same route, conditions and chest strap when possible.</p><label>Import Garmin FIT or ZIP (optional)</label><input id="fit" type="file" accept=".fit,.zip"><div class="grid">${field('offset', 'Warm-up / start offset (min)', 'number', 15, 'min="0" step="0.5"')}${field('duration', 'Test duration (min)', 'number', 30, 'min="1" step="1"')}</div><button id="calculate">Fill HR from imported test window</button><p id="importstatus" class="muted"></p><form id="testform">${dateField()}<div class="grid">${field('pace', 'Target pace (min:sec/km)', 'text', '5:45', 'pattern="[0-9]+:[0-5][0-9]" required')}${field('hr1', 'First-half mean HR', 'number', '', 'min="30" max="230" step="0.1" required')}${field('hr2', 'Second-half mean HR', 'number', '', 'min="30" max="230" step="0.1" required')}${score('rpe', 'Perceived effort (0–10)')}</div><label>HR sensor</label><select name="sensor"><option>Chest strap</option><option>Wrist optical</option><option>Unknown</option></select>${field('conditions', 'Route / temperature / fueling', 'text')}${notes()}<p id="drift" class="muted">HR drift calculated from the two halves.</p><button class="primary">Save test</button></form></section>`;
}

function recoveryTab() {
  return `<section><h2>Daily recovery</h2><form id="recform">${dateField()}<div class="grid">${score('am', '10 am energy')}${score('pm', '3 pm energy')}${score('focus', 'Concentration')}${score('sore', 'Muscle soreness')}${field('sleep', 'Sleep hours', 'number', '', 'min="0" max="24" step="0.1" required')}${field('resthr', 'Resting HR (optional)', 'number', '', 'min="25" max="130"')}${field('vo2', 'Garmin VO₂max (optional)', 'number', '', 'min="10" max="100" step="0.1"')}</div>${notes()}<button class="primary">Save daily record</button></form></section>`;
}

export const ENERGY_METRICS = [
  { key: 'am', label: '10 am energy', title: 'Morning energy /10' },
  { key: 'pm', label: '3 pm energy', title: 'Afternoon energy /10' },
  { key: 'focus', label: 'Concentration', title: 'Concentration /10' },
];

function trends(state, metric = 'pm') {
  const m = ENERGY_METRICS.find(x => x.key === metric) || ENERGY_METRICS[1];
  const picker = ENERGY_METRICS.map(x => `<button type="button" class="${x.key === m.key ? 'active' : ''}" aria-pressed="${x.key === m.key}" data-metric="${x.key}">${x.label}</button>`).join('');
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const ts = [...state.tests].sort(byDate), rs = [...state.recovery].sort(byDate);
  return `<section><h2>Standardized tests</h2><p class="muted">Compare only tests at similar pace and conditions. Drift is not a direct measure of VT1.</p>${chart(ts.map(t => [t.date, avg(t)]), 'Mean HR (bpm)')}${chart(ts.map(t => [t.date, drift(t)]), 'HR drift (%)')}<div class="scroll"><table><tr><th>Date</th><th>Pace</th><th>HR</th><th>Drift</th><th>RPE</th></tr>${ts.map(t => `<tr><td>${esc(t.date)}</td><td>${esc(t.pace)}</td><td>${avg(t).toFixed(1)}</td><td>${drift(t).toFixed(1)}%</td><td>${t.rpe}</td></tr>`).join('')}</table></div></section><section><h2>Workday energy</h2><div class="actions seg">${picker}</div>${chart(rs.map(r => [r.date, r[m.key]]), m.title, [0, 10])}<div class="scroll"><table><tr><th>Date</th><th>AM</th><th>PM</th><th>Focus</th><th>Sore</th></tr>${rs.map(r => `<tr><td>${esc(r.date)}</td><td>${r.am}</td><td>${r.pm}</td><td>${r.focus}</td><td>${r.sore}</td></tr>`).join('')}</table></div></section>`;
}

function data(state) {
  const s = state.settings;
  return `<section><h2>Data and plan updates</h2><p id="last-backup" class="muted"></p><p id="status" aria-live="polite"></p><div class="actions"><button id="update">Check GitHub plan</button><button id="backup">Backup JSON</button><button id="csv">Export tests CSV</button><button id="review">Review report (Markdown)</button><button id="ics">Export calendar</button></div><label>Import revised plan JSON</label><input id="newplan" type="file" accept=".json"><label>Restore full backup (replaces local records)</label><input id="restore" type="file" accept=".json"><p class="muted">${state.tests.length} tests · ${state.recovery.length} daily records · ${state.plans.length} archived plans. Browser storage can be cleared; keep backups.</p></section><section><h2>Settings</h2><form id="settingsform">${field('vt1', 'VT1 heart rate (bpm, leave empty if unknown)', 'number', s.vt1 ?? '', 'min="30" max="230" step="1"')}${field('vt1Source', 'VT1 source', 'text', s.vt1Source)}<button class="primary">Save settings</button></form></section><section><h2>Actual running activity</h2><form id="activityform">${dateField()}${field('km', 'Distance (km)', 'number', '', 'min="0" step="0.01" required')}${field('minutes', 'Duration (min)', 'number', '', 'min="0" step="0.1" required')}${score('rpe', 'Effort (0–10)')}${notes()}<button class="primary">Save activity</button></form><div class="scroll"><table><tr><th>Date</th><th>km</th><th>min</th><th>RPE</th></tr>${state.activities.map(a => `<tr><td>${esc(a.date)}</td><td>${a.km}</td><td>${a.minutes}</td><td>${a.rpe}</td></tr>`).join('')}</table></div></section>`;
}

export function view(tab, state, week, metric) {
  switch (tab) {
    case 'Home': return home(state);
    case 'Plan': return planTab(state, week);
    case 'Test': return testTab();
    case 'Recovery': return recoveryTab();
    case 'Trends': return trends(state, metric);
    case 'Data': return data(state);
    default: return '';
  }
}
