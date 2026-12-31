import { esc, dateLocal, avg, pace } from './util.js';
import { runsByDay, runEffort } from './runs.js';
import { SCALES, SCORE_KEYS, scoreOf, scoreText, scoreShort, switchDate } from './scales.js';
import { volume } from './plan.js';
import { testMetrics, GRADES } from './testmetrics.js';

export const TABS = ['Home', 'Plan', 'Record', 'Trends', 'Admin'];

const metric = (label, val) => `<div class="metric"><small>${label}</small><strong>${esc(val)}</strong></div>`;
const field = (name, label, type = 'number', value = '', attrs = '') =>
  `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`;
const score = (name, label, required = true) => field(name, label, 'number', '', `min="0" max="10"${required ? ' required' : ''}`);
/** Tap-to-rate 1–5 buttons, each tied to a feeling; tapping the chosen one again clears it. */
const rating = (key, label) => `<fieldset class="rate" data-rate="${key}"><legend>${label}</legend><div class="opts">`
  + SCALES[key].map(([w], i) => `<label><input type="radio" name="${key}" value="${i + 1}"><span><b>${i + 1}</b>${w}</span></label>`).join('')
  + `</div><p class="rate-desc small muted" id="${key}-desc">Not rated</p></fieldset>`;
const notes = () => '<label for="notes">Notes</label><textarea id="notes" name="notes"></textarea>';
/** A planned session's sets as a compact table (swims). */
const setsTable = sets => (sets?.length
  ? `<table class="sets"><tbody>${sets.map(x => `<tr><th scope="row">${esc(x.name)}</th><td>${esc(x.dist)}</td><td>${esc(x.note ?? '')}</td></tr>`).join('')}</tbody></table>`
  : '');
const dateField = () => field('date', 'Date', 'date', dateLocal(), 'required');

const latestDecoupling = t => {
  const m = testMetrics(t);
  return `${m.decoupling ?? m.drift}% ${GRADES[m.grade].mark}`;
};

export function nav(tab) {
  return TABS.map(t => `<button class="${t === tab ? 'active' : ''}" data-tab="${t}">${t}</button>`).join('');
}

function home(state) {
  const p = state.plan, now = dateLocal(), last = state.tests.at(-1), r = [...state.recovery].filter(x => scoreOf(x, 'pm')).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const next = p?.days.find(d => d.date >= now && !state.completed[d.date]);
  const { vt1, vt1Source } = state.settings;
  const vt1Label = 'VT1 HR' + (vt1Source ? ' · ' + esc(vt1Source) : '');
  return `<p id="backup-reminder" class="nudge" hidden><span id="backup-age">Backup due</span> · <button type="button" class="linkish" data-tab="Admin">Back up</button></p><section><h2>${next ? 'Next planned session' : 'Training overview'}</h2>${next
    ? `<p class="muted">${esc(next.date)}</p><h3>${esc(next.title)} · ${volume(next)}</h3><p>${esc(next.detail)}</p>${setsTable(next.sets)}`
    : '<p>No upcoming session.</p>'}<div class="grid">${metric(vt1Label, vt1 ? vt1 + ' bpm' : 'Not set')}${metric('Latest test HR', last ? avg(last).toFixed(1) + ' bpm' : '—')}${metric('Latest test decoupling', last ? latestDecoupling(last) : '—')}${metric('Latest afternoon energy', r ? scoreText(scoreOf(r, 'pm')) : '—')}</div></section><section><h2>Quick start</h2><p>Record a standardized test, log daily energy, or review the current schedule. No records are uploaded.</p><div class="actions"><button data-tab="Record" data-record="checkin">Check-in</button><button data-tab="Record" data-record="runs">Runs</button><button data-tab="Record" data-record="test">Submax test</button><button data-tab="Plan">Plan</button><button data-tab="Admin">Admin</button></div></section>`;
}

function planTab(state, week) {
  const p = state.plan, ds = p?.days.filter(d => d.week === week) || [];
  const max = Math.max(1, ...(p?.days.map(d => d.week) || []));
  const rows = ds.map(d => {
    const done = state.completed[d.date], x = done?.prescription || d;
    return `<div class="day"><small>${esc(d.date.slice(5))}</small><div><strong>${esc(x.title)} · ${volume(x)}</strong><p>${esc(x.detail)}</p>${setsTable(x.sets)}<details><summary>Recovery alternative</summary><p>${esc(x.alternative)}</p></details></div><input type="checkbox" aria-label="Complete ${esc(d.title)}" data-done="${d.date}" ${done ? 'checked' : ''}></div>`;
  }).join('');
  return `<section><div class="row between"><button id="prev" ${week <= 1 ? 'disabled' : ''}>←</button><h2>Week ${week} / ${max}</h2><button id="next" ${week >= max ? 'disabled' : ''}>→</button></div><p class="muted">${esc(p?.title)} · v${p?.version ?? '—'}</p><div class="grid">${metric('Planned distance', ds.reduce((a, d) => a + d.km, 0) + ' km')}${metric('Completed sessions', ds.filter(d => state.completed[d.date]).length + '/' + ds.length)}</div>${rows}<p class="notice">Do not make up missed sessions. Unusual breathlessness, illness or persistent fatigue override the plan.</p></section>`;
}

function testSection(state) {
  const target = state.tests.at(-1)?.pace || '5:45';
  const paceAttrs = 'pattern="[0-9]{1,2}:[0-5][0-9]" placeholder="m:ss" inputmode="numeric"';
  return `<h2>Submaximal running test</h2><p>15 min easy warm-up + 30 min at one constant easy pace. Keep the same target pace, route and chest strap for every test in a block.</p>`
    + `<label>Import Garmin FIT or ZIP (optional)</label><input id="fit" type="file" accept=".fit,.zip"><div class="grid">${field('offset', 'Warm-up / start offset (min)', 'number', 15, 'min="0" step="0.5"')}${field('duration', 'Test duration (min)', 'number', 30, 'min="1" step="1"')}</div>`
    + `<button id="calculate">Fill HR and pace from imported test window</button><p id="importstatus" class="muted"></p>`
    + `<form id="testform">${dateField()}<p id="teststatus" class="muted" aria-live="polite"></p><div class="grid">`
    + field('pace', 'Target pace (m:ss/km)', 'text', target, paceAttrs + ' required')
    + field('pace1', 'Actual pace, 1st half', 'text', '', paceAttrs)
    + field('pace2', 'Actual pace, 2nd half', 'text', '', paceAttrs)
    + field('hr1', 'First-half mean HR', 'number', '', 'min="30" max="230" step="0.1" required')
    + field('hr2', 'Second-half mean HR', 'number', '', 'min="30" max="230" step="0.1" required')
    + score('rpe', 'Perceived effort (0–10)')
    + `</div><label>HR sensor</label><select id="sensor" name="sensor"><option>Chest strap</option><option>Wrist optical</option><option>Unknown</option></select>${field('conditions', 'Route / temperature / fueling', 'text')}`
    + `<label class="check"><input id="discount" name="discount" type="checkbox"> Unwell, or unusually hot or cold: don't compare this test</label>`
    + `${notes()}<p id="testsummary" class="muted" aria-live="polite">Drift, decoupling and grade appear here.</p><button id="testsave" class="primary">Save test</button></form>`;
}

/**
 * One small chart of a test measure. Points: { date, v, solid }. Hollow points are tests that
 * should not steer the trend (not comparable or unverified). `ref` draws a dashed reference line.
 */
export function testChart(points, title, { ref, unit = '' } = {}) {
  if (!points.length) return `<p class="muted">${title}: no data yet.</p>`;
  const vs = points.map(p => p.v).concat(ref ?? []);
  const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo) * 0.15 || 1;
  const min = lo - pad, max = hi + pad, y = v => 130 - (v - min) / (max - min) * 110;
  const x = i => 40 + (points.length === 1 ? 140 : i * 280 / (points.length - 1));
  const fmt = v => (Math.abs(max - min) < 1 ? v.toFixed(2) : v.toFixed(1));
  let svg = `<h3>${title}</h3><svg viewBox="0 0 350 158" role="img" aria-label="${esc(title)}: ${points.map(p => `${p.date} ${p.v}${unit}`).join(', ')}">`
    + '<path d="M40 15V130H320" fill="none" stroke="#a5b8af"/>'
    + `<text x="3" y="22" font-size="10">${fmt(max)}</text><text x="3" y="130" font-size="10">${fmt(min)}</text>`;
  if (ref != null) svg += `<line x1="40" x2="320" y1="${y(ref)}" y2="${y(ref)}" stroke="#7d8a84" stroke-dasharray="4 3"/><text x="318" y="${y(ref) - 4}" text-anchor="end" font-size="10" fill="#4d5c56">${ref}${unit}</text>`;
  if (points.length > 1) svg += `<polyline points="${points.map((p, i) => `${x(i)},${y(p.v)}`).join(' ')}" stroke="#21634e" stroke-width="2" fill="none"/>`;
  svg += points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="4.5" fill="${p.solid ? '#21634e' : '#ffffff'}" stroke="#21634e" stroke-width="2"><title>${esc(p.date)}: ${p.v}${unit}</title></circle>`).join('');
  svg += `<text x="40" y="150" font-size="10">${esc(points[0].date)}</text>`
    + (points.length > 1 ? `<text x="320" y="150" text-anchor="end" font-size="10">${esc(points.at(-1).date)}</text>` : '');
  return svg + '</svg>';
}

const signed = x => (x == null ? '—' : (x > 0 ? '+' : '') + x + '%');

function testsTrend(tests) {
  const rows = tests.map(t => ({ t, m: testMetrics(t) }));
  const solid = m => m.grade === 'comparable' || m.grade === 'care';
  const efPts = rows.filter(r => r.m.ef != null).map(r => ({ date: r.t.date, v: r.m.ef, solid: solid(r.m) }));
  const decPts = rows.map(r => ({ date: r.t.date, v: r.m.decoupling ?? r.m.drift, solid: solid(r.m) }));
  const actual = (t, m) => (t.pace1 && t.pace2 ? `${pace(t.pace1)} → ${pace(t.pace2)}<br><small>${signed(m.paceDev)} vs target</small>` : '—');
  const table = `<div class="scroll"><table class="tests"><tr><th>Date</th><th>Grade</th><th>Decoupling</th><th>Efficiency</th><th>Target</th><th>Actual (halves)</th><th>HR (halves)</th><th>HR drift</th></tr>`
    + rows.map(({ t, m }) => `<tr><td>${esc(t.date)}</td><td>${GRADES[m.grade].mark} ${GRADES[m.grade].label}</td><td>${m.decoupling == null ? '—' : m.decoupling + '%'}</td><td>${m.ef ?? '—'}</td><td>${esc(t.pace)}</td><td>${actual(t, m)}</td><td>${t.hr1} → ${t.hr2}</td><td>${m.drift}%</td></tr>`
      + (t.notes || t.conditions ? `<tr class="note"><td colspan="8">${esc([t.conditions, t.notes].filter(Boolean).join(' · '))}</td></tr>` : '')).join('')
    + '</table></div>';
  return `<section><h2>Standardized tests</h2>`
    + `<details class="explain"><summary>What efficiency, decoupling and the grades mean</summary>`
    + `<p><strong>Efficiency</strong> = metres per minute per heartbeat. Higher means the same pace costs your heart less.</p>`
    + `<p><strong>Decoupling</strong> = how much efficiency fell from the 1st to the 2nd half. It equals HR drift when the pace is steady and corrects for it when it isn't. Under 5% is a well-developed aerobic base.</p>`
    + `<p><strong>Grades.</strong> ✓ Comparable: pace within ±3% of target and halves within ±2%. ~ Use with care: within ±6% / ±4%; compare decoupling and efficiency, not raw HR. ✗ Not comparable: off pace, or marked unwell / unusual weather. ? Unverified: no actual pace recorded.</p>`
    + `<p>Hollow points are tests graded not comparable or unverified, so they don't steer the trend. Where a test has no actual pace, its HR drift is plotted instead.</p></details>`
    + testChart(efPts, 'Efficiency (m/min per bpm)')
    + testChart(decPts, 'Decoupling (%)', { ref: 5, unit: '%' })

    + table
    + '</section>';
}

/** Last 3 weeks of check-ins, newest first, each with its note; tapping one loads it into the form. */
export function recentCheckins(recovery, today = dateLocal()) {
  const from = fromDayNum(dayNum(today) - 20);
  const rs = recovery.filter(r => r.date >= from && r.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  if (!rs.length) return '<h3>Recent check-ins</h3><p class="muted">None in the last 3 weeks.</p>';
  const v = (r, k) => scoreText(scoreOf(r, k));
  return `<h3>Recent check-ins</h3><p class="muted small">Tap one to edit it.</p><ul class="checkins">`
    + rs.map(r => `<li><button type="button" data-editday="${esc(r.date)}"><strong>${weekday(r.date)} ${esc(r.date.slice(5))}</strong> · AM ${v(r, 'am')} · PM ${v(r, 'pm')} · Focus ${v(r, 'focus')} · Sore ${v(r, 'sore')}${r.sleep != null ? ` · Sleep ${r.sleep} h` : ''}`
      + (r.notes ? `<span class="note">${esc(r.notes)}</span>` : '') + '</button></li>').join('')
    + '</ul>';
}

export const RECORD_SECTIONS = [{ key: 'checkin', label: 'Check-in' }, { key: 'runs', label: 'Runs' }, { key: 'test', label: 'Submax test' }];

function record(state, section = 'checkin') {
  const sec = RECORD_SECTIONS.some(x => x.key === section) ? section : 'checkin';
  const picker = RECORD_SECTIONS.map(x => `<button type="button" class="${x.key === sec ? 'active' : ''}" aria-pressed="${x.key === sec}" data-record="${x.key}">${x.label}</button>`).join('');
  const body = sec === 'test' ? testSection(state) : sec === 'checkin'
    ? `<h2>Daily check-in</h2><form id="recform">${dateField()}<p id="checkinstatus" class="muted" aria-live="polite"></p><p class="muted small">Rate how you feel right now; 10 am and 3 pm energy use the same scale. Fill in what you have and save; come back later the same day to add the rest.</p>${rating('am', '10 am energy')}${rating('pm', '3 pm energy')}${rating('focus', 'Focus')}${rating('sore', 'Muscle soreness')}<div class="grid">${field('sleep', 'Sleep hours', 'number', '', 'min="0" max="24" step="0.1"')}${field('resthr', 'Resting HR (optional)', 'number', '', 'min="25" max="130"')}${field('vo2', 'Garmin VO₂max (optional)', 'number', '', 'min="10" max="100" step="0.1"')}</div>${notes()}<button id="recsave" class="primary">Save daily record</button></form>${recentCheckins(state.recovery)}`
    : `<h2>Runs</h2><p id="status" aria-live="polite"></p><p class="muted">On the phone: Garmin Connect app → open a run → export the original file (FIT or ZIP), then pick one or more here. On a computer: Garmin Connect website → Activities → filter Running → Export CSV. A run imported both ways is kept once. Imported runs replace manual runs on the same day (their RPE and notes are kept). Re-importing refreshes runs already imported.</p><label for="garmincsv">Import Garmin runs (CSV, FIT or ZIP; several files at once)</label><input id="garmincsv" type="file" accept=".csv,text/csv,.fit,.zip" multiple><h3>Add a run manually</h3><form id="activityform">${dateField()}<div class="grid">${field('km', 'Distance (km)', 'number', '', 'min="0" step="0.01" required')}${field('minutes', 'Duration (min)', 'number', '', 'min="0" step="0.1" required')}${score('rpe', 'Effort (0–10)')}${field('avgHr', 'Average HR (optional)', 'number', '', 'min="30" max="230"')}</div>${notes()}<button class="primary">Save run</button></form><div class="scroll"><table><tr><th>Date</th><th>km</th><th>min</th><th>Avg HR</th><th>Source</th></tr>${[...state.activities].sort((a, b) => b.date.localeCompare(a.date)).map(a => `<tr><td>${esc(a.date)}</td><td>${a.km}</td><td>${a.minutes == null ? '—' : Math.round(a.minutes)}</td><td>${a.avgHr ?? '—'}</td><td>${a.source === 'garmin' ? 'Garmin' : 'Manual'} <button type="button" class="del" data-delrun="${state.activities.indexOf(a)}" aria-label="Delete run on ${esc(a.date)}, ${a.km} km">✕</button></td></tr>${a.notes ? `<tr class="note"><td colspan="5">${esc(a.notes)}</td></tr>` : ''}`).join('')}</table></div>`;
  return `<section><div class="actions seg">${picker}</div>${body}</section>`;
}

const DAY = 86400000;
const dayNum = d => Date.parse(d + 'T00:00:00Z') / DAY;
const fromDayNum = n => new Date(n * DAY).toISOString().slice(0, 10);
const weekday = d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T00:00:00Z').getUTCDay()];
export const EFFORT_STYLE = {
  easy: { fill: '#5f9a83', stroke: 'none', label: 'Easy' },
  hard: { fill: '#1d4f3f', stroke: 'none', label: 'Harder' },
  unknown: { fill: '#ffffff', stroke: '#7d8a84', label: 'Effort unknown' },
};

/**
 * Two panels on one date axis: daily energy (0–10 line) above, run distance (bars, shaded by effort) below.
 * Every day with data gets a tap target that fills #daydetail.
 */
export function energyRunsChart(recovery, activities, metric, vt1, range) {
  const inRange = d => !range || (d >= range.start && d <= range.end);
  const energy = recovery.filter(r => inRange(r.date)).map(r => ({ date: r.date, s: scoreOf(r, metric.key) })).filter(e => e.s)
    .map(e => ({ date: e.date, v: e.s.v, s: e.s })).sort((a, b) => a.date.localeCompare(b.date));
  const switched = switchDate(recovery);
  const days = runsByDay(activities.filter(a => inRange(a?.date)), vt1);
  if (!range && !energy.length && !days.length) return `<p class="muted">${metric.title}: no data yet.</p>`;
  const all = [...energy.map(e => e.date), ...days.map(d => d.date)].map(dayNum);
  const start = range ? dayNum(range.start) : Math.min(...all), end = range ? dayNum(range.end) : Math.max(...all);
  const slots = end - start + 1; // one slot per calendar day; marks sit in the middle of their slot
  const L = 40, W = 290, x = d => L + (dayNum(d) - start + 0.5) / slots * W, edge = n => L + (n - start) / slots * W;
  const eTop = 22, eBot = 112, yE = v => eBot - (v - 1) / 4 * (eBot - eTop);
  const rTop = 148, rBot = 218, maxKm = Math.max(5, ...days.map(d => d.km));
  const yR = km => rBot - km / maxKm * (rBot - rTop);
  const bw = Math.max(2, Math.min(12, W / slots * 0.7));
  const ink = '#587267', grid = '#e4ebe6';
  let svg = `<svg viewBox="0 0 350 250" role="img" aria-label="${esc(metric.title)} and run distance by date">`;
  // panel titles and gridlines
  svg += `<text x="${L}" y="12" font-size="10" font-weight="600" fill="#18332e">${esc(metric.title)}</text>`;
  for (const v of [1, 2, 3, 4, 5]) svg += `<line x1="${L}" x2="${L + W}" y1="${yE(v)}" y2="${yE(v)}" stroke="${grid}"/><text x="${L - 6}" y="${yE(v) + 3}" font-size="9" text-anchor="end" fill="${ink}">${v}</text>`;
  svg += `<text x="${L}" y="${rTop - 10}" font-size="10" font-weight="600" fill="#18332e">Runs (km per day)</text>`;
  for (const km of [0, Math.round(maxKm)]) svg += `<line x1="${L}" x2="${L + W}" y1="${yR(km)}" y2="${yR(km)}" stroke="${grid}"/><text x="${L - 6}" y="${yR(km) + 3}" font-size="9" text-anchor="end" fill="${ink}">${km}</text>`;
  // week ticks on Mondays, labelled as often as fits
  const mondays = [];
  for (let n = start; n <= end; n++) if (new Date(n * DAY).getUTCDay() === 1) mondays.push(n);
  const every = Math.max(1, Math.ceil(mondays.length * 44 / W));
  mondays.forEach((n, i) => {
    const d = fromDayNum(n), xx = edge(n);
    for (const [a, b] of [[eTop, eBot], [rTop, rBot]]) svg += `<line x1="${xx}" x2="${xx}" y1="${a}" y2="${b}" stroke="${grid}" stroke-dasharray="2 3"/>`;
    if (i % every === 0) svg += `<text x="${xx}" y="${rBot + 14}" font-size="9" text-anchor="middle" fill="${ink}">${d.slice(5)}</text>`;
  });
  if (!mondays.length) svg += `<text x="${L}" y="${rBot + 14}" font-size="9" fill="${ink}">${fromDayNum(start).slice(5)}</text>`;
  // the day check-ins moved from 0–10 to 1–5: earlier points are rescaled 0–10 values
  if (switched && energy.some(e => e.s.old != null) && dayNum(switched) > start && dayNum(switched) <= end) {
    const xs = edge(dayNum(switched));
    const nearRight = xs > L + W - 50;
    svg += `<line x1="${xs}" x2="${xs}" y1="${eTop - 4}" y2="${eBot + 4}" stroke="${ink}" stroke-dasharray="4 3"/><text x="${nearRight ? xs - 3 : xs + 3}" y="${eBot + 12}" font-size="8" text-anchor="${nearRight ? 'end' : 'start'}" fill="${ink}">${nearRight ? '0–10 | 1–5' : '← 0–10 | 1–5 →'}</text>`;
  }
  // run bars: rounded top, flat on the baseline
  for (const d of days) {
    const st = EFFORT_STYLE[d.effort], xx = x(d.date) - bw / 2, top = yR(d.km), h = rBot - top, r = Math.min(2, bw / 2, h);
    svg += `<path d="M${xx} ${rBot}V${top + r}Q${xx} ${top} ${xx + r} ${top}H${xx + bw - r}Q${xx + bw} ${top} ${xx + bw} ${top + r}V${rBot}Z" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${st.stroke === 'none' ? 0 : 1}"/>`;
  }
  // energy line, broken across gaps of more than 2 days so missing days are not drawn as data
  let seg = [];
  const flush = () => { if (seg.length > 1) svg += `<polyline points="${seg.join(' ')}" fill="none" stroke="#21634e" stroke-width="2" stroke-linejoin="round"/>`; seg = []; };
  energy.forEach((e, i) => {
    if (i && dayNum(e.date) - dayNum(energy[i - 1].date) > 2) flush();
    seg.push(`${x(e.date)},${yE(e.v)}`);
  });
  flush();
  // full-size markers when days are wide enough, small plain dots when they would overlap (8-week view)
  const roomy = W / slots >= 10;
  // rescaled 0–10 values are hollow so they read as approximate
  for (const e of energy) svg += e.s.old != null
    ? `<circle cx="${x(e.date)}" cy="${yE(e.v)}" r="${roomy ? 3.5 : 1.8}" fill="#fff" stroke="#21634e" stroke-width="1.5"/>`
    : roomy
      ? `<circle cx="${x(e.date)}" cy="${yE(e.v)}" r="4" fill="#21634e" stroke="#fff" stroke-width="2"/>`
      : `<circle cx="${x(e.date)}" cy="${yE(e.v)}" r="1.8" fill="#21634e"/>`;
  // tap targets
  const eByDate = new Map(energy.map(e => [e.date, e.s])), rByDate = new Map(days.map(d => [d.date, d]));
  const noteByDate = new Map(recovery.filter(r => r.notes && inRange(r.date)).map(r => [r.date, r.notes]));
  const dates = [...new Set([...eByDate.keys(), ...rByDate.keys()])].sort();
  const hitW = W / slots;
  for (const d of dates) {
    const parts = [`${weekday(d)} ${d}`];
    const nm = metric.name || metric.label;
    const sc = eByDate.get(d);
    parts.push(sc ? (sc.old != null ? `${nm} ${sc.old}/10 (old scale)` : `${nm} ${sc.v} – ${sc.word}`) : `no ${nm.toLowerCase()} logged`);
    const run = rByDate.get(d);
    if (run) {
      for (const a of run.runs) {
        const bits = [`${a.km} km`];
        if (a.minutes) bits.push(`${Math.round(a.minutes)} min`);
        if (a.avgHr) bits.push(`avg HR ${a.avgHr}`);
        if (a.rpe != null) bits.push(`RPE ${a.rpe}`);
        parts.push(`${a.title || 'Run'}: ${bits.join(', ')} (${EFFORT_STYLE[runEffort(a, vt1)].label.toLowerCase()})` + (a.notes ? ` — “${a.notes}”` : ''));
      }
    } else parts.push('no run');
    if (noteByDate.get(d)) parts.push(`Note: “${noteByDate.get(d)}”`);
    const text = parts.join(' · ');
    svg += `<rect class="hit" x="${edge(dayNum(d))}" y="${eTop - 6}" width="${hitW}" height="${rBot - eTop + 6}" data-day="${esc(text)}"><title>${esc(text)}</title></rect>`;
  }
  if (!energy.length && !days.length) svg += `<text x="${L + W / 2}" y="${eBot - 40}" font-size="10" text-anchor="middle" fill="${ink}">No check-ins or runs in this period</text>`;
  svg += '</svg>';
  const vtNote = vt1 ? `HR ≤ ${vt1}` : 'set VT1 in Admin';
  const anyUnknown = days.some(d => d.effort === 'unknown');
  const swatch = k => `<span class="swatch" style="background:${EFFORT_STYLE[k].fill};border-color:${EFFORT_STYLE[k].stroke === 'none' ? EFFORT_STYLE[k].fill : EFFORT_STYLE[k].stroke}"></span>`;
  return `${svg}<p class="legend"><span>${swatch('easy')}Easy (${vtNote})</span><span>${swatch('hard')}Harder</span>${anyUnknown ? `<span>${swatch('unknown')}No HR</span>` : ''}</p><p id="daydetail" class="muted" aria-live="polite">Tap a day for details.</p>`;
}

/** Trends windows: weeks shown, and how many weeks one tap of ← / → moves. */
export const TREND_RANGES = [{ weeks: 3, step: 1 }, { weeks: 8, step: 4 }];

/** Whole Monday–Sunday weeks ending with the current week, moved back offsetWeeks weeks. */
export function trendWindow(today, weeks, offsetWeeks = 0) {
  const t = dayNum(today), mondayBased = (new Date(t * DAY).getUTCDay() + 6) % 7;
  const end = t + (6 - mondayBased) - 7 * offsetWeeks;
  return { start: fromDayNum(end - 7 * weeks + 1), end: fromDayNum(end) };
}

const shortDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export const ENERGY_METRICS = [
  // label: the Trends button; name: used in the tap-a-day details.
  { key: 'am', label: '10 am', name: '10 am energy', title: 'Morning energy (1 drained – 5 fresh)' },
  { key: 'pm', label: '3 pm', name: '3 pm energy', title: 'Afternoon energy (1 drained – 5 fresh)' },
  { key: 'focus', label: 'Focus', name: 'Focus', title: 'Focus (1 foggy – 5 locked in)' },
  { key: 'sore', label: 'Soreness', name: 'Soreness', title: 'Muscle soreness (1 none – 5 severe)' },
];

export const TREND_TABLES = [{ key: 'checkins', label: 'Check-ins' }, { key: 'runs', label: 'Runs' }];

function runsTable(activities, win, vt1) {
  const rs = activities.filter(a => a.date >= win.start && a.date <= win.end).sort((a, b) => b.date.localeCompare(a.date));
  if (!rs.length) return '<p class="muted">No runs in this window.</p>';
  return `<table><tr><th>Date</th><th>km</th><th>min</th><th>Avg HR</th><th>Effort</th></tr>${rs.map(a => `<tr><td>${esc(a.date)}</td><td>${a.km}</td><td>${a.minutes == null ? '—' : Math.round(a.minutes)}</td><td>${a.avgHr ?? '—'}</td><td>${runEffort(a, vt1) === 'unknown' ? '—' : EFFORT_STYLE[runEffort(a, vt1)].label}</td></tr>`
    + `<tr class="note"><td colspan="5">${esc(a.title || (a.source === 'garmin' ? 'Garmin run' : 'Manual run'))}${a.notes ? ` — ${esc(a.notes)}` : ''}</td></tr>`).join('')}</table>`;
}

function trends(state, metric = 'pm', weeks = 3, offset = 0, table = 'checkins') {
  const m = ENERGY_METRICS.find(x => x.key === metric) || ENERGY_METRICS[1];
  const picker = ENERGY_METRICS.map(x => `<button type="button" class="${x.key === m.key ? 'active' : ''}" aria-pressed="${x.key === m.key}" data-metric="${x.key}">${x.label}</button>`).join('');
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const ts = [...state.tests].sort(byDate);
  const r = TREND_RANGES.find(x => x.weeks === weeks) || TREND_RANGES[0];
  const win = trendWindow(dateLocal(), r.weeks, offset);
  const rs = state.recovery.filter(x => x.date >= win.start && x.date <= win.end).sort(byDate);
  const first = [...state.recovery, ...state.activities].map(x => x?.date).filter(Boolean).sort()[0];
  const canBack = first != null && first < win.start, canFwd = offset > 0;
  const stepLabel = r.step === 1 ? '1 week' : `${r.step} weeks`, stepShort = `${r.step} wk`;
  const rangeBar = `<div class="actions seg">${TREND_RANGES.map(x => `<button type="button" class="${x.weeks === r.weeks ? 'active' : ''}" aria-pressed="${x.weeks === r.weeks}" data-range="${x.weeks}">${x.weeks} weeks</button>`).join('')}</div>`
    + `<div class="row between window"><button type="button" data-shift="1" ${canBack ? '' : 'disabled'} aria-label="Earlier by ${stepLabel}">← ${stepShort}</button><strong>${shortDate(win.start)} – ${shortDate(win.end)}</strong><button type="button" data-shift="-1" ${canFwd ? '' : 'disabled'} aria-label="Later by ${stepLabel}">${stepShort} →</button></div>`;
  return `${testsTrend(ts)}<section><h2>Workday energy and runs</h2>${rangeBar}<div class="actions seg metrics">${picker}</div>${energyRunsChart(rs, state.activities, m, state.settings.vt1, win)}<div class="actions seg">${TREND_TABLES.map(x => `<button type="button" class="${x.key === table ? 'active' : ''}" aria-pressed="${x.key === table}" data-trendtable="${x.key}">${x.label}</button>`).join('')}</div>`
    + `<div class="scroll">${table === 'runs' ? runsTable(state.activities, win, state.settings.vt1)
      : `${rs.some(r => SCORE_KEYS.some(k => scoreOf(r, k)?.old != null)) ? '<p class="muted small">Ratings are 1–5; “6/10” marks a day rated on the old 0–10 scale.</p>' : ''}<table><tr><th>Date</th><th>AM</th><th>PM</th><th>Focus</th><th>Sore</th></tr>${[...rs].reverse().map(r => `<tr><td>${esc(r.date)}</td>${SCORE_KEYS.map(k => `<td>${scoreShort(scoreOf(r, k))}</td>`).join('')}</tr>${r.notes ? `<tr class="note"><td colspan="5">${esc(r.notes)}</td></tr>` : ''}`).join('')}</table>`}</div></section>`;
}

function admin(state) {
  const s = state.settings;
  return `<section><h2>Plan updates and backups</h2><p class="muted" data-appver>App version: checking…</p><p id="last-backup" class="muted"></p><p id="status" aria-live="polite"></p><div class="actions"><button id="update">Check GitHub plan</button><button id="backup">Backup JSON</button><button id="sharebackup" hidden>Share backup…</button><button id="csv">Export tests CSV</button><button id="review">Review report (Markdown)</button><button id="ics">Export calendar</button></div><label>Import revised plan JSON</label><input id="newplan" type="file" accept=".json"><label>Restore full backup (replaces local records)</label><input id="restore" type="file" accept=".json,.txt,application/json,text/plain"><p class="muted">${state.tests.length} tests · ${state.recovery.length} daily records · ${state.plans.length} archived plans. Browser storage can be cleared; keep backups.</p></section><section><h2>Settings</h2><form id="settingsform">${field('vt1', 'VT1 heart rate (bpm, leave empty if unknown)', 'number', s.vt1 ?? '', 'min="30" max="230" step="1"')}${field('vt1Source', 'VT1 source', 'text', s.vt1Source)}<button class="primary">Save settings</button></form></section></section>`;
}

export function view(tab, state, week, metric, recordSection, trend = {}) {
  switch (tab) {
    case 'Home': return home(state);
    case 'Plan': return planTab(state, week);
    case 'Record': return record(state, recordSection);
    case 'Trends': return trends(state, metric, trend.weeks, trend.offset, trend.table);
    case 'Admin': return admin(state);
    default: return '';
  }
}
