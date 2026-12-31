import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { esc, drift, avg, pace, dateLocal } from '../lib/util.js';
import { validate, planStatus, volume } from '../lib/plan.js';
import { view } from '../lib/views.js';
import { withDefaults, validateBackup, normalizeSettings, emptyState, DEFAULT_SETTINGS, checkinValues, testValues } from '../lib/state.js';
import { testsCsv, planIcs } from '../lib/exports.js';
import { windowStats } from '../fit.js';

const plan = JSON.parse(readFileSync(new URL('../plan.json', import.meta.url)));

test('util', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(drift({ hr1: 140, hr2: 147 }), 5);
  assert.equal(avg({ hr1: 140, hr2: 150 }), 145);
  assert.equal(pace(345), '5:45');
  assert.equal(pace(359.6), '6:00'); // used to render 5:60
  assert.equal(dateLocal(new Date(2026, 11, 5)), '2026-12-05');
});

test('plan.json is valid', () => {
  assert.equal(validate(plan), plan);
  assert.equal(plan.days.length, 56);
});

test('validate rejects malformed plans', () => {
  assert.throws(() => validate(null), /schema/);
  assert.throws(() => validate({ ...plan, version: '2' }), /schema/);
  assert.throws(() => validate({ ...plan, days: [] }), /schema/);
  const dup = { ...plan, days: [plan.days[0], plan.days[0]] };
  assert.throws(() => validate(dup), /workout/);
  assert.throws(() => validate({ ...plan, days: [{ ...plan.days[0], km: -1 }] }), /workout/);
});

test('planStatus', () => {
  const v = n => ({ plan_id: 'a', version: n });
  assert.equal(planStatus(v(1), v(2)), 'newer');
  assert.equal(planStatus(v(2), v(2)), 'current');
  assert.equal(planStatus(v(3), v(2)), 'current');
  assert.equal(planStatus(v(1), { plan_id: 'b', version: 9 }), 'other');
  assert.equal(planStatus(null, v(1)), 'other');
});

test('submaximal test schedule is weeks 1, 4 and 8 on Wednesdays', () => {
  const tests = plan.days.filter(d => /submaximal test/i.test(d.title));
  assert.deepEqual(tests.map(d => [d.week, d.date]), [[1, '2026-12-16'], [4, '2027-01-06'], [8, '2027-02-03']]);
  for (const d of tests) assert.equal(new Date(d.date + 'T00:00:00Z').getUTCDay(), 3);
});

test('parkrun rotates on a 4-week cycle starting 2026-12-19', () => {
  const cycle = ['Aerobic progression', 'Controlled threshold', 'Competitive 5K', 'Easy social run'];
  const runs = plan.days.filter(d => d.title.startsWith('Parkrun'));
  assert.equal(runs.length, 8);
  runs.forEach((d, i) => {
    assert.ok(d.title.includes(cycle[i % 4]), `${d.date} ${d.title}`);
    assert.equal(new Date(d.date + 'T00:00:00Z').getUTCDay(), 6);
  });
  assert.equal(runs[0].date, '2026-12-19');
});

test('withDefaults fills settings for old states and backups', () => {
  const old = { tests: [], recovery: [], activities: [], completed: {}, plans: [], plan };
  assert.deepEqual(withDefaults(old).settings, DEFAULT_SETTINGS);
  assert.equal(withDefaults({ ...old, settings: { vt1: 150 } }).settings.vt1, 150);
  assert.equal(validateBackup(old).settings.vt1, 147);
  assert.throws(() => validateBackup({ ...old, tests: null }), /Invalid backup/);
  assert.throws(() => validateBackup({ ...old, plan: null }), /schema/);
  assert.equal(emptyState().settings.vt1, 147);
});

test('normalizeSettings', () => {
  assert.deepEqual(normalizeSettings({ vt1: '152', vt1Source: ' lab ' }), { vt1: 152, vt1Source: 'lab' });
  assert.deepEqual(normalizeSettings(new Map([['vt1', ''], ['vt1Source', '']])), { vt1: null, vt1Source: '' });
  assert.throws(() => normalizeSettings({ vt1: '12' }), /between/);
  assert.throws(() => normalizeSettings({ vt1: 'abc' }), /between/);
});

test('exports', () => {
  const csv = testsCsv([{ date: '2026-12-16', pace: '5:45', hr1: 140, hr2: 147, rpe: 4, notes: 'say "hi"' }]);
  assert.match(csv.split('\n')[1], /"143.5","5"/);
  assert.match(csv, /"say ""hi"""/);
  const ics = planIcs({ plan_id: 'p', days: [plan.days[0]] }, new Date('2026-12-17T10:00:00Z'));
  assert.match(ics, /DTSTART;VALUE=DATE:20261214\r\nDTEND;VALUE=DATE:20261215/);
  assert.match(ics, /DTSTAMP:20261217T100000Z/);
});

test('windowStats computes halves and drift, rejects gaps', () => {
  const mk = hr => Array.from({ length: 46 * 60 }, (_, i) => ({ t: 1000 + i, hr: hr(i), speed: 3 }));
  const s = windowStats(mk(i => (i < 30 * 60 ? 140 : 147)), 15, 30);
  assert.equal(s.hr1, 140);
  assert.equal(s.hr2, 147);
  assert.equal(drift(s), 5);
  assert.equal(s.pace, 333);
  assert.equal(s.pace1, 333);
  assert.equal(s.pace2, 333);
  assert.throws(() => windowStats(mk(() => 140), 15, 40), /exceeds/);
  const gappy = mk(() => 140).filter(r => (r.t - 1000) % 60 < 5 || (r.t - 1000) < 900);
  assert.throws(() => windowStats(gappy, 15, 30), /coverage/);
});

test('swim sessions: weekly A/B/easy rotation on Tuesdays with sets, yd and 0 km', () => {
  const swims = plan.days.filter(d => d.sets);
  assert.deepEqual(swims.map(d => [d.date, d.title.split(' ')[1], d.yd]), [
    ['2026-12-22', 'A:', 1100], ['2026-12-29', 'B:', 1300], ['2027-01-05', 'swim', 1000], ['2027-01-12', 'A:', 1100],
    ['2027-01-19', 'B:', 1500], ['2027-01-26', 'A:', 1100], ['2027-02-02', 'swim', 1000]]);
  for (const d of swims) {
    assert.equal(new Date(d.date + 'T00:00:00Z').getUTCDay(), 2);
    assert.equal(d.km, 0);
  }
  // the easy swims fall the day before the submaximal tests
  const tests = plan.days.filter(d => /submaximal test/i.test(d.title)).map(d => d.date);
  for (const d of swims.filter(x => x.title.startsWith('Easy swim'))) {
    const next = new Date(Date.parse(d.date) + 86400000).toISOString().slice(0, 10);
    assert.ok(tests.includes(next), d.date);
  }
});

test('validate accepts optional yd and sets, rejects malformed ones', () => {
  const day = { ...plan.days[0] };
  const one = extra => ({ ...plan, days: [{ ...day, ...extra }] });
  assert.ok(validate(one({ yd: 1100, sets: [{ name: 'Main', dist: '6 × 100 yd' }] })));
  assert.throws(() => validate(one({ yd: -1 })), /swim distance/);
  assert.throws(() => validate(one({ sets: 'x' })), /sets/);
  assert.throws(() => validate(one({ sets: [{ name: 'Main' }] })), /sets/);
  assert.throws(() => validate(one({ sets: [{ name: 'Main', dist: '1', note: 3 }] })), /sets/);
});

test('volume and set tables in the Plan tab and calendar', () => {
  assert.equal(volume({ km: 5 }), '5 km');
  assert.equal(volume({ km: 0, yd: 1100 }), '1,100 yd');
  assert.equal(volume({ km: 3, yd: 500 }), '500 yd + 3 km');
  const st = { tests: [], recovery: [], activities: [], completed: {}, plans: [], plan, settings: { vt1: 147 } };
  const wk2 = view('Plan', st, 2);
  assert.match(wk2, /Swim A: speed &amp; technique \(baseline\) \+ yoga · 1,100 yd/);
  assert.match(wk2, /<table class="sets">[\s\S]*Main set<\/th><td>6 × 100 yd<\/td><td>1:55–2:00 each, leave every 2:30/);
  assert.match(view('Plan', st, 1), /Swim \+ yoga · 0 km/); // completed week keeps the old session
  const ics = planIcs({ plan_id: 'p', days: [plan.days.find(d => d.date === '2026-12-22')] }, new Date('2026-12-22T00:00:00Z'));
  assert.match(ics, /SUMMARY:Swim A: speed & technique \(baseline\) \+ yoga 1\\,100 yd/);
  assert.match(ics, /Main set: 6 × 100 yd — 1:55–2:00 each\\, leave every 2:30/);
});

test('checkinValues loads a saved day, blanks otherwise', () => {
  const rec = [{ date: '2026-12-22', am: 7, pm: 5, focus: 6, sore: 3, sleep: 7.5, resthr: null, notes: 'cold run felt heavy' }];
  const hit = checkinValues(rec, '2026-12-22');
  assert.equal(hit.exists, true);
  assert.equal(hit.values.am, ''); // a 0–10 day is re-rated on the 1–5 scale
  assert.deepEqual(hit.old, { am: 7, pm: 5, focus: 6, sore: 3 });
  assert.equal(checkinValues([{ ...rec[0], scale: 5, am: 4 }], '2026-12-22').values.am, '4');
  assert.equal(hit.values.sleep, '7.5');
  assert.equal(hit.values.resthr, '');
  assert.equal(hit.values.vo2, '');
  assert.equal(hit.values.notes, 'cold run felt heavy');
  const miss = checkinValues(rec, '2026-12-23');
  assert.equal(miss.exists, false);
  assert.ok(Object.values(miss.values).every(v => v === ''));
});

test('windowStats gives each half its own pace', () => {
  const rows = Array.from({ length: 46 * 60 }, (_, i) => ({ t: 1000 + i, hr: 140, speed: i < 30 * 60 ? 3 : 2.5 }));
  const s = windowStats(rows, 15, 30);
  assert.equal(s.pace1, 333);
  assert.equal(s.pace2, 400);
  const noSpeed = rows.map(r => ({ ...r, speed: null }));
  assert.equal(windowStats(noSpeed, 15, 30).pace1, null);
});

test('testValues shows actual paces as m:ss and keeps the discount flag', () => {
  const tests = [{ date: '2026-12-16', pace: '5:35', pace1: 333, pace2: 340, hr1: 140, hr2: 146, rpe: 4, discount: true, notes: 'cold' }];
  const v = testValues(tests, '2026-12-16');
  assert.equal(v.exists, true);
  assert.equal(v.discount, true);
  assert.equal(v.values.pace1, '5:33');
  assert.equal(v.values.pace2, '5:40');
  assert.equal(v.values.hr2, '146');
  assert.equal(testValues(tests, '2027-01-06').exists, false);
  assert.equal(testValues([{ date: 'x', pace: '5:35', hr1: 1, hr2: 2 }], 'x').values.pace1, '');
});

test('shared backup file is a dated .txt that Restore accepts', async () => {
  const { sharedBackupName } = await import('../lib/util.js');
  assert.equal(sharedBackupName(new Date(2026, 11, 30, 23, 59)), 'aerobic-backup-2026-12-30.txt');
  const { view } = await import('../lib/views.js');
  const { emptyState } = await import('../lib/state.js');
  const html = view('Admin', emptyState(), 1);
  assert.match(html, /id="sharebackup" hidden/);
  assert.match(html, /id="restore"[^>]*accept="[^"]*\.txt/);
});

test('check-in form allows a partial entry and missing values show as dashes', async () => {
  const { view } = await import('../lib/views.js');
  const { emptyState, checkinValues } = await import('../lib/state.js');
  const st = emptyState();
  const form = view('Record', st, 1, 'pm', 'checkin');
  const formHtml = form.slice(form.indexOf('<form id="recform">'), form.indexOf('</form>'));
  assert.doesNotMatch(formHtml.replace(/id="date"[^>]*>/, ''), /required/);
  const today = new Date(); const p = n => String(n).padStart(2, '0');
  const d = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
  st.recovery = [{ date: d, scale: 5, am: 4, pm: null, focus: null, sore: null, sleep: null, notes: '' }];
  assert.equal(checkinValues(st.recovery, d).values.am, '4');
  assert.equal(checkinValues(st.recovery, d).values.pm, '');
  const trends = view('Trends', st, 1, 'am', 'checkin', { weeks: 3, offset: 0, table: 'checkins' });
  assert.match(trends, /<td>4<\/td><td>—<\/td><td>—<\/td><td>—<\/td>/);
  assert.doesNotMatch(trends, />null</);
  assert.doesNotMatch(view('Home', st, 1), /null\/10/);
});
