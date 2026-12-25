import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePace, testMetrics, GRADES } from '../lib/testmetrics.js';
import { testsCsv } from '../lib/exports.js';
import { view } from '../lib/views.js';
import { emptyState } from '../lib/state.js';

test('parsePace reads m:ss only', () => {
  assert.equal(parsePace('5:35'), 335);
  assert.equal(parsePace(' 10:05 '), 605);
  for (const bad of ['', '5:6', '5:60', '535', null, undefined]) assert.equal(parsePace(bad), null);
});

test('steady pace on target: decoupling equals HR drift, graded comparable', () => {
  const m = testMetrics({ pace: '5:35', pace1: 335, pace2: 335, hr1: 140, hr2: 147 });
  assert.equal(m.drift, 5);
  // EF1/EF2 = hr2/hr1 when pace is constant, so decoupling = 1 - 140/147.
  assert.equal(m.decoupling, 4.8);
  assert.equal(m.paceDev, 0);
  assert.equal(m.split, 0);
  assert.equal(m.grade, 'comparable');
  assert.equal(m.ef, +((1000 / 335) * 60 / 143.5).toFixed(2));
});

test('a faster second half inflates drift; decoupling corrects for it', () => {
  // HR rises 5% but the second half is ~3% faster: efficiency barely changes.
  const m = testMetrics({ pace: '5:35', pace1: 340, pace2: 330, hr1: 140, hr2: 147 });
  assert.equal(m.drift, 5);
  assert.ok(m.decoupling < 2.5, `decoupling ${m.decoupling}`);
  assert.equal(m.grade, 'care'); // split ≈ -2.9%: outside ±2, inside ±4
});

test('grades: off target, discounted, no actual pace', () => {
  assert.equal(testMetrics({ pace: '5:35', pace1: 310, pace2: 312, hr1: 140, hr2: 143 }).grade, 'not'); // ~7% fast
  assert.equal(testMetrics({ pace: '5:35', pace1: 350, pace2: 352, hr1: 140, hr2: 143 }).grade, 'care'); // ~4.8% slow
  assert.equal(testMetrics({ pace: '5:35', pace1: 335, pace2: 335, hr1: 140, hr2: 143, discount: true }).grade, 'not');
  const u = testMetrics({ pace: '5:45', hr1: 140, hr2: 143 });
  assert.equal(u.grade, 'unverified');
  assert.equal(u.decoupling, null);
  assert.equal(u.ef, null);
  assert.equal(u.drift, 2.1);
  assert.ok(Object.keys(GRADES).includes(u.grade));
});

test('tests CSV carries actual paces and derived measures', () => {
  const csv = testsCsv([{ date: '2026-12-16', pace: '5:35', pace1: 333, pace2: 340, hr1: 140, hr2: 146, rpe: 4 }]).split('\n');
  assert.match(csv[0], /pace1,pace2,.*decoupling_pct,efficiency,grade/);
  assert.match(csv[1], /"5:33","5:40"/);
  assert.match(csv[1], /"care"/);
});

test('Trends shows target vs actual, grades and hollow points for unverified tests', () => {
  const st = emptyState();
  st.settings = { vt1: 147 };
  st.tests = [
    { date: '2026-12-16', pace: '5:45', hr1: 141, hr2: 148, rpe: 4, notes: 'below freezing' },
    { date: '2027-01-06', pace: '5:45', pace1: 345, pace2: 346, hr1: 136, hr2: 140, rpe: 4 },
  ];
  const html = view('Trends', st, 1, 'pm', 'checkin', { weeks: 3, offset: 0 });
  assert.match(html, /Efficiency \(m\/min per bpm\)/);
  assert.match(html, /Decoupling \(%\)/);
  assert.match(html, /\? Unverified/);
  assert.match(html, /✓ Comparable/);
  assert.match(html, /5:45 → 5:46/);
  assert.match(html, /below freezing/);
  assert.match(html, /fill="#ffffff" stroke="#21634e"/); // hollow point for the unverified test
  assert.match(html, /stroke-dasharray="4 3"/); // 5% reference line
});

test('Record test form defaults the target to the last test and offers the discount box', () => {
  const st = emptyState();
  st.tests = [{ date: '2026-12-16', pace: '5:35', hr1: 140, hr2: 146 }];
  const html = view('Record', st, 1, 'pm', 'test', { weeks: 3, offset: 0 });
  assert.match(html, /id="pace" name="pace" type="text" value="5:35"/);
  assert.match(html, /id="pace1"/);
  assert.match(html, /id="discount"/);
});
