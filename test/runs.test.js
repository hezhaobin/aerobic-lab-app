import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, garminRuns, mergeRuns, runEffort, runsByDay } from '../lib/runs.js';
import { energyRunsChart, view, TABS, trendWindow, TREND_RANGES } from '../lib/views.js';

// Synthetic rows in Garmin Connect's "Activities → Export CSV" layout (not real data).
const FULL = [
  'Activity Type,Date,Favorite,Title,Distance,Calories,Time,Avg HR,Max HR,Steps,Total Descent',
  'Running,2026-01-10 07:00:00,false,"Town - Easy Run","6.00","400","00:33:00","140","155","5,900","--"',
  'Cycling,2026-01-10 12:00:00,false,"Bike","20.00","500","01:00:00","120","140","0","3"',
  'Running,2026-01-11 08:00:00,false,"Town, ""Tempo""","8.50","600","00:40:30","155","175","7,800","12"',
  'Treadmill Running,2026-01-11 18:00:00,false,"Cool-down","2.00","100","00:12:00","--","--","1,900","0"',
  '',
].join('\r\n');
const DISTANCE_ONLY = 'Date,Distance\n2026-01-12 06:00:00,5.25\n2026-01-13 06:00:00,--\n';

test('parseCsv handles quotes, doubled quotes, commas and CRLF', () => {
  assert.deepEqual(parseCsv('a,"b,c","d ""e"""\r\n1,2,3\r\n'), [['a', 'b,c', 'd "e"'], ['1', '2', '3']]);
});

test('garminRuns reads a full export and keeps only running', () => {
  const runs = garminRuns('\uFEFF' + FULL);
  assert.equal(runs.length, 3);
  assert.deepEqual(runs[0], { id: 'garmin:2026-01-10 07:00:00', source: 'garmin', date: '2026-01-10', km: 6, minutes: 33,
    avgHr: 140, maxHr: 155, title: 'Town - Easy Run', rpe: null, notes: '' });
  assert.equal(runs[1].title, 'Town, "Tempo"');
  assert.equal(runs[1].minutes, 40.5);
  assert.equal(runs[2].avgHr, null);
});

test('garminRuns reads a distance-only export and rejects unrelated files', () => {
  const runs = garminRuns(DISTANCE_ONLY);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].km, 5.25);
  assert.equal(runs[0].minutes, null);
  assert.throws(() => garminRuns('Name,Value\nx,1\n'), /Date and Distance/);
});

test('mergeRuns adds new runs, refreshes re-imports, keeps other-day manual entries and app-added RPE', () => {
  const manual = { source: 'manual', date: '2026-01-09', km: 4, minutes: 25, rpe: 2, notes: 'treadmill' };
  const first = mergeRuns([manual], garminRuns(FULL));
  assert.equal(first.added, 3);
  first.activities[1].rpe = 3; // user rates the easy run in the app
  const again = mergeRuns(first.activities, garminRuns(FULL.replace('"6.00"', '"6.10"')));
  assert.equal(again.added, 0);
  assert.equal(again.updated, 3);
  assert.equal(again.activities.length, 4);
  assert.deepEqual(again.activities[0], manual);
  assert.equal(again.activities[1].km, 6.1);
  assert.equal(again.activities[1].rpe, 3);
});

test('effort uses avg HR vs VT1, then RPE, else unknown', () => {
  assert.equal(runEffort({ avgHr: 147 }, 147), 'easy');
  assert.equal(runEffort({ avgHr: 148, rpe: 2 }, 147), 'hard');
  assert.equal(runEffort({ avgHr: 148, rpe: 2 }, null), 'easy');
  assert.equal(runEffort({ rpe: 5 }, 147), 'hard');
  assert.equal(runEffort({}, 147), 'unknown');
});

test('runsByDay sums distance and keeps the hardest effort', () => {
  const days = runsByDay(garminRuns(FULL), 147);
  assert.deepEqual(days.map(d => [d.date, d.km, d.effort]), [['2026-01-10', 6, 'easy'], ['2026-01-11', 10.5, 'hard']]);
});

test('energyRunsChart draws one bar per run day and one tap target per day with data', () => {
  const recovery = [{ date: '2026-01-09', am: 6 }, { date: '2026-01-10', am: 7 }, { date: '2026-01-11', am: null }];
  const svg = energyRunsChart(recovery, garminRuns(FULL), { key: 'am', label: '10 am energy', title: 'Morning energy /10' }, 147);
  assert.equal((svg.match(/class="hit"/g) || []).length, 3);
  assert.equal((svg.match(/<path d="M/g) || []).length, 2);
  assert.match(svg, /Sun 2026-01-11 · no 10 am energy logged · Town, &quot;Tempo&quot;: 8.5 km, 41 min, avg HR 155 \(harder\) · Cool-down: 2 km, 12 min \(effort unknown\)/);
  assert.match(energyRunsChart([], [], { key: 'am', title: 'X' }, 147), /no data yet/);
});

test('tabs: check-in, runs and the submax test live under Record, admin has no data entry', () => {
  assert.deepEqual(TABS, ['Home', 'Plan', 'Record', 'Trends', 'Admin']);
  const st = { tests: [], recovery: [], activities: [], completed: {}, plans: [], plan: { days: [], title: 'x', version: 1 }, settings: { vt1: 147 } };
  assert.match(view('Record', st, 1, 'pm'), /id="recform"/);
  assert.match(view('Record', st, 1, 'pm', 'runs'), /id="garmincsv"[\s\S]*id="activityform"/);
  assert.match(view('Record', st, 1, 'pm', 'bogus'), /id="recform"/);
  assert.match(view('Record', st, 1, 'pm', 'test'), /id="fit"[\s\S]*id="calculate"[\s\S]*id="testform"/);
  assert.match(view('Home', st, 1), /data-tab="Record" data-record="test"/);
  assert.doesNotMatch(view('Admin', st, 1), /garmincsv|activityform|recform|testform/);
  assert.match(view('Admin', st, 1), /id="settingsform"/);
  assert.match(view('Home', st, 1), /class="linkish" data-tab="Admin">Back up/);
});

test('imported runs override manual runs on the same day, keeping their RPE and notes', () => {
  const manual = [
    { source: 'manual', date: '2026-01-11', km: 8, minutes: 40, rpe: 6, avgHr: null, notes: 'windy tempo' },
    { source: 'manual', date: '2026-01-11', km: 2, minutes: 12, rpe: 1, avgHr: null, notes: '' },
    { date: '2026-01-10', km: 5.5, minutes: 30, rpe: 2, notes: 'older entry without source' },
    { source: 'manual', date: '2026-01-15', km: 3, minutes: 20, rpe: 2, notes: 'no Garmin run this day' },
  ];
  const r = mergeRuns(manual, garminRuns(FULL));
  assert.equal(r.replaced, 3);
  assert.equal(r.added, 3);
  assert.deepEqual(r.activities.map(a => [a.date, a.source, a.km]).sort(),
    [['2026-01-10', 'garmin', 6], ['2026-01-11', 'garmin', 2], ['2026-01-11', 'garmin', 8.5], ['2026-01-15', 'manual', 3]]);
  const tempo = r.activities.find(a => a.km === 8.5), cool = r.activities.find(a => a.km === 2);
  assert.deepEqual([tempo.rpe, tempo.notes], [6, 'windy tempo']);
  assert.deepEqual([cool.rpe, cool.notes], [1, '']);
  assert.equal(r.activities.find(a => a.date === '2026-01-10').rpe, 2);
  // importing again changes nothing further
  const again = mergeRuns(r.activities, garminRuns(FULL));
  assert.deepEqual([again.added, again.updated, again.replaced], [0, 3, 0]);
  assert.equal(again.activities.find(a => a.km === 8.5).rpe, 6);
});

test('trendWindow covers whole Monday–Sunday weeks ending this week', () => {
  assert.deepEqual(trendWindow('2026-12-21', 3), { start: '2026-12-07', end: '2026-12-27' }); // Monday
  assert.deepEqual(trendWindow('2026-12-27', 3), { start: '2026-12-07', end: '2026-12-27' }); // Sunday
  assert.deepEqual(trendWindow('2026-12-21', 3, 1), { start: '2026-11-30', end: '2026-12-20' });
  assert.deepEqual(trendWindow('2026-12-21', 8), { start: '2026-11-02', end: '2026-12-27' });
  assert.deepEqual(trendWindow('2026-12-21', 8, 4), { start: '2026-10-05', end: '2026-11-29' });
  assert.deepEqual(TREND_RANGES, [{ weeks: 3, step: 1 }, { weeks: 8, step: 4 }]);
});

test('energyRunsChart limited to a window: one tap slot per day with data, empty windows still draw', () => {
  const recovery = [{ date: '2026-01-04', am: 6 }, { date: '2026-01-10', am: 7 }];
  const m = { key: 'am', label: '10 am energy', title: 'Morning energy /10' };
  const svg = energyRunsChart(recovery, garminRuns(FULL), m, 147, { start: '2026-01-05', end: '2026-01-11' });
  assert.equal((svg.match(/class="hit"/g) || []).length, 2); // 01-10 and 01-11; 01-04 is outside
  assert.doesNotMatch(svg, /2026-01-04/);
  const empty = energyRunsChart([], [], m, 147, { start: '2025-01-06', end: '2025-01-26' });
  assert.match(empty, /No check-ins or runs in this period/);
  assert.equal((empty.match(/stroke-dasharray/g) || []).length, 6); // 3 Mondays × 2 panels
});

test('notes are visible: recent check-ins, runs table and tap-a-day details', async () => {
  const { recentCheckins, energyRunsChart, ENERGY_METRICS } = await import('../lib/views.js');
  const rec = [
    { date: '2026-12-22', am: 7, pm: 5, focus: 6, sore: 3, sleep: 7.5, notes: 'cold run felt heavy' },
    { date: '2026-12-01', am: 6, pm: 6, focus: 6, sore: 2, notes: 'too old to list' },
  ];
  const list = recentCheckins(rec, '2026-12-25');
  assert.match(list, /data-editday="2026-12-22"/);
  assert.match(list, /cold run felt heavy/);
  assert.doesNotMatch(list, /too old to list/);
  assert.match(recentCheckins([], '2026-12-25'), /None in the last 3 weeks/);
  const runs = [{ id: 'm1', source: 'manual', date: '2026-12-22', km: 6, minutes: 34, avgHr: 140, rpe: 3, notes: 'windy' }];
  const svg = energyRunsChart(rec, runs, ENERGY_METRICS.find(m => m.key === 'pm'), 147, { start: '2026-12-07', end: '2026-12-27' });
  assert.match(svg, /Note: “cold run felt heavy”/);
  assert.match(svg, /— “windy”/);
  const { view } = await import('../lib/views.js');
  const { emptyState } = await import('../lib/state.js');
  const st = emptyState();
  st.activities = runs;
  assert.match(view('Record', st, 1, 'pm', 'runs'), /<tr class="note"><td colspan="5">windy<\/td><\/tr>/);
});

test('any run can be deleted, and every row in the Runs table has a delete button', async () => {
  const { deleteRun } = await import('../lib/runs.js');
  const { view } = await import('../lib/views.js');
  const { emptyState } = await import('../lib/state.js');
  const acts = [
    { id: 'garmin:1', source: 'garmin', date: '2026-12-21', km: 5.3 },
    { source: 'manual', date: '2026-12-21', km: 4, rpe: 2 },
    { date: '2026-12-20', km: 3 }, // older manual entry without a source
  ];
  assert.deepEqual(deleteRun(acts, 1).activities.map(a => a.km), [5.3, 3]);
  assert.deepEqual(deleteRun(acts, 0).activities.map(a => a.km), [4, 3]);
  assert.throws(() => deleteRun(acts, 9), /no longer there/);
  const st = emptyState();
  st.activities = acts;
  const html = view('Record', st, 1, 'pm', 'runs');
  assert.equal((html.match(/data-delrun=/g) || []).length, 3);
  assert.match(html, /data-delrun="0" aria-label="Delete run on 2026-12-21, 5.3 km"/);
  assert.doesNotMatch(html, /<th>RPE<\/th>/);
});

test('re-import merges the same run stored under differently formatted start times', async () => {
  const { garminRuns, mergeRuns, startKey } = await import('../lib/runs.js');
  assert.equal(startKey({ id: 'garmin:2026-12-23 7:23:33' }), '2026-12-23 07:23');
  assert.equal(startKey({ id: 'garmin:2026-12-23 07:23' }), '2026-12-23 07:23');
  const stored = [
    { id: 'garmin:2026-12-23 7:23:33', source: 'garmin', date: '2026-12-23', km: 10.13, title: 'Iowa City - Speed Repeats', rpe: null, notes: '' },
    { id: 'garmin:2026-12-23 07:23:33', source: 'garmin', date: '2026-12-23', km: 10130, title: 'Run', rpe: null, notes: 'speed workout' },
    { id: 'garmin:2026-12-25 8:46:42', source: 'garmin', date: '2026-12-25', km: 7.98, title: 'Easy', rpe: 4, notes: '' },
  ];
  const csv = 'Activity Type,Date,Title,Distance,Time,Avg HR,Max HR\n'
    + 'Track Running,2026-12-23 7:23:33,Iowa City - Speed Repeats,"10,130",0:56:24,146,169\n'
    + 'Running,2026-12-25 8:46:42,Easy,7.98,0:45:00,136,151\n';
  const r = mergeRuns(stored, garminRuns(csv));
  assert.equal(r.duplicates, 1);
  assert.equal(r.added, 0);
  assert.equal(r.activities.length, 2);
  const track = r.activities.find(a => a.date === '2026-12-23');
  assert.equal(track.km, 10.13);
  assert.equal(track.notes, 'speed workout');
  assert.equal(track.title, 'Iowa City - Speed Repeats');
  assert.equal(r.activities.find(a => a.date === '2026-12-25').rpe, 4);
});

test('fitRun summarises FIT records: local start, distance, moving time, HR', async () => {
  const { fitRun } = await import('../lib/runs.js');
  // 2026-12-26 14:33:57 UTC as a FIT timestamp; 20 min at 3 m/s, a 5-minute pause, then 10 min more.
  const t0 = Date.UTC(2026, 11, 26, 14, 33, 57) / 1000 - 631065600;
  const rows = [];
  for (let i = 0; i <= 1200; i += 5) rows.push({ t: t0 + i, hr: 140, km: i * 3 / 1000, speed: 3 });
  for (let i = 1500; i <= 2100; i += 5) rows.push({ t: t0 + i, hr: 160, km: (i - 300) * 3 / 1000, speed: 3 });
  rows.push({ t: t0 + 2101, hr: 175, km: 5.4, speed: 3 });
  const r = fitRun(rows, -360); // US Central: UTC-6
  assert.equal(r.id, 'garmin:2026-12-26 08:33:57');
  assert.equal(r.date, '2026-12-26');
  assert.equal(r.km, 5.4);
  assert.equal(r.minutes, 30); // the 300 s gap is a pause
  assert.equal(r.avgHr, 147); // time-weighted: 20 min at 140, 10 min at 160
  assert.equal(r.maxHr, 175);
  assert.equal(r.source, 'garmin');
  // Late-evening runs keep their local date.
  assert.equal(fitRun([{ t: t0 + 9 * 3600, km: 0 }, { t: t0 + 9 * 3600 + 5, km: 0.2 }], -360).date, '2026-12-26');
  assert.throws(() => fitRun([{ t: t0, hr: 120 }, { t: t0 + 5, hr: 121 }], -360), /No distance/);
});

test('a CSV row and a FIT file of one activity merge into one run, in either order', async () => {
  const { mergeRuns } = await import('../lib/runs.js');
  const csvRun = { id: 'garmin:2026-12-26 08:33:57', source: 'garmin', date: '2026-12-26', km: 9.07, minutes: 46.6, avgHr: 155, title: 'Goal Pace Repeats', rpe: null, notes: '' };
  const warmup = { id: 'garmin:2026-12-26 08:15:34', source: 'garmin', date: '2026-12-26', km: 2.31, minutes: 16.5, title: 'Easy', rpe: null, notes: '' };
  // FIT start stamp a second off, distance a hair different: still the same run.
  const fit = { id: 'garmin:2026-12-26 08:33:58', source: 'garmin', date: '2026-12-26', km: 9.1, minutes: 46.3, avgHr: 155, title: 'Run', rpe: null, notes: '' };
  const a = mergeRuns(mergeRuns([], [csvRun, warmup]).activities.map(x => (x.km === 9.07 ? { ...x, rpe: 7 } : x)), [fit]);
  assert.equal(a.added, 0);
  assert.equal(a.updated, 1);
  assert.equal(a.activities.length, 2);
  const main = a.activities.find(x => x.km > 9);
  assert.equal(main.title, 'Goal Pace Repeats');
  assert.equal(main.rpe, 7);
  assert.equal(main.id, csvRun.id);
  const b = mergeRuns(mergeRuns([], [fit]).activities, [csvRun, warmup]);
  assert.equal(b.activities.length, 2);
  assert.equal(b.activities.find(x => x.km > 9).title, 'Goal Pace Repeats');
  // Two equal runs in one file stay two.
  const twin = { ...csvRun, id: 'garmin:2026-12-26 17:00:00' };
  assert.equal(mergeRuns([], [csvRun, twin]).activities.length, 2);
});

test('the Runs import takes CSV, FIT and ZIP, several at once', async () => {
  const { view } = await import('../lib/views.js');
  const { emptyState } = await import('../lib/state.js');
  assert.match(view('Record', emptyState(), 1, 'pm', 'runs'), /id="garmincsv" type="file" accept="\.csv,text\/csv,\.fit,\.zip" multiple/);
});

test('Track Running distance in metres is read as km', async () => {
  const { garminRuns, mergeRuns } = await import('../lib/runs.js');
  const csv = 'Activity Type,Date,Title,Distance,Time,Avg HR,Max HR\n'
    + 'Track Running,2026-12-23 7:23:33,Speed Repeats,"10,130",0:56:24,146,169\n'
    + 'Running,2026-12-25 8:46:42,Easy Run,7.98,0:45:00,136,151\n'
    + 'Running,2026-12-26 8:00:00,Odd,"5,000",0:30:00,140,150\n';
  const runs = garminRuns(csv);
  assert.deepEqual(runs.map(r => r.km), [10.13, 7.98, 5]);
  // re-importing corrects a run already stored with the bad distance, keeping RPE and notes
  const bad = [{ ...runs[0], km: 10130, rpe: 6, notes: 'track' }];
  const { activities } = mergeRuns(bad, runs);
  const fixed = activities.find(a => a.id === runs[0].id);
  assert.equal(fixed.km, 10.13);
  assert.equal(fixed.rpe, 6);
  assert.equal(fixed.notes, 'track');
});

test('Trends buttons read 10 am, 3 pm, Focus, Soreness', async () => {
  const { view, ENERGY_METRICS } = await import('../lib/views.js');
  const { emptyState } = await import('../lib/state.js');
  assert.deepEqual(ENERGY_METRICS.map(m => m.label), ['10 am', '3 pm', 'Focus', 'Soreness']);
  const st = emptyState();
  st.recovery = [{ date: '2026-12-29', am: 7, pm: 6, focus: 5, sore: 3 }];
  const html = view('Trends', st, 1, 'sore', 'checkin', { weeks: 3, offset: 0 });
  assert.match(html, /data-metric="sore"/);
  assert.match(html, /aria-pressed="true" data-metric="sore">Soreness/);
});

test('Trends: one-line run legend and a Check-ins / Runs table switch', async () => {
  const { view } = await import('../lib/views.js');
  const { emptyState } = await import('../lib/state.js');
  const st = emptyState();
  const today = new Date(); const p = n => String(n).padStart(2, '0');
  const d = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
  st.recovery = [{ date: d, am: 7, pm: 6, focus: 5, sore: 3, notes: 'tired' }];
  st.activities = [{ id: 'garmin:x', source: 'garmin', date: d, km: 7.2, minutes: 39.2, avgHr: 137, title: 'Easy Run', notes: 'cold' }];
  const checkins = view('Trends', st, 1, 'pm', 'checkin', { weeks: 3, offset: 0, table: 'checkins' });
  assert.match(checkins, /Easy \(HR ≤ 147\)/);
  assert.doesNotMatch(checkins, /RPE ≤ 3|Effort unknown|No HR/);
  assert.match(checkins, /aria-pressed="true" data-trendtable="checkins"/);
  assert.match(checkins, /<td colspan="5">tired<\/td>/);
  const runs = view('Trends', st, 1, 'pm', 'checkin', { weeks: 3, offset: 0, table: 'runs' });
  assert.match(runs, /aria-pressed="true" data-trendtable="runs"/);
  assert.match(runs, /<th>Effort<\/th>/);
  assert.match(runs, /<td>7.2<\/td><td>39<\/td><td>137<\/td><td>Easy<\/td>/);
  assert.match(runs, /Easy Run — cold/);
});
