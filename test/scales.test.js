import test from 'node:test';
import assert from 'node:assert/strict';
import { SCALES, scoreOf, scoreText, scoreShort, switchDate, rescale10 } from '../lib/scales.js';
import { checkinRecord, checkinValues } from '../lib/state.js';
import { view, energyRunsChart, ENERGY_METRICS } from '../lib/views.js';
import { emptyState } from '../lib/state.js';

test('every scale has five described steps; 10 am and 3 pm share one', () => {
  for (const k of ['am', 'pm', 'focus', 'sore']) {
    assert.equal(SCALES[k].length, 5);
    for (const [w, d] of SCALES[k]) assert.ok(w && d);
  }
  assert.equal(SCALES.am, SCALES.pm);
});

test('old 0–10 values are kept and shown by proportional rescale', () => {
  assert.equal(rescale10(0), 1);
  assert.equal(rescale10(5), 3);
  assert.equal(rescale10(6), 3.4);
  assert.equal(rescale10(10), 5);
  const old = { date: '2026-12-20', am: 6, pm: 5, focus: null, sore: 2 };
  assert.deepEqual(scoreOf(old, 'am'), { v: 3.4, old: 6 });
  assert.equal(scoreOf(old, 'focus'), null);
  assert.equal(scoreText(scoreOf(old, 'am')), '6/10');
  const now = { date: '2026-12-31', scale: 5, am: 4, pm: null };
  assert.deepEqual(scoreOf(now, 'am'), { v: 4, word: 'Good' });
  assert.equal(scoreText(scoreOf(now, 'am')), 'Good');
  assert.equal(scoreShort(scoreOf(now, 'am')), '4');
  assert.equal(scoreText(scoreOf(now, 'pm')), '—');
  assert.equal(switchDate([old, now]), '2026-12-31');
});

test('re-saving an old day on the new scale keeps scores left unrated', () => {
  const prev = { date: '2026-12-20', am: 6, pm: 5, focus: 7, sore: 2, notes: 'x' };
  assert.deepEqual(checkinValues([prev], prev.date).old, { am: 6, pm: 5, focus: 7, sore: 2 });
  const r = checkinRecord({ date: prev.date, am: 3, pm: null, focus: 4, sore: null, sleep: 7, notes: 'x' }, prev);
  assert.equal(r.scale, 5);
  assert.deepEqual(r.old10, { pm: 5, sore: 2 });
  assert.equal(scoreText(scoreOf(r, 'pm')), '5/10');
  assert.equal(scoreText(scoreOf(r, 'am')), 'Flat');
  // the form then lists only what is still on the old scale
  assert.deepEqual(checkinValues([r], r.date).old, { pm: 5, sore: 2 });
  // rating the rest later clears old10
  const later = checkinRecord({ date: r.date, am: 3, pm: 2, focus: 4, sore: 1, sleep: 7, notes: 'x' }, r);
  assert.equal(later.old10, undefined);
  // a brand-new day carries nothing over
  assert.equal(checkinRecord({ date: '2026-12-31', am: 4, pm: null, focus: null, sore: null }, undefined).old10, undefined);
});

test('check-in form has tap-to-rate buttons; chart runs 1–5 with old days hollow and a switch line', () => {
  const st = emptyState();
  const form = view('Record', st, 1, 'pm', 'checkin');
  assert.match(form, /<fieldset class="rate" data-rate="am">/);
  assert.equal((form.match(/name="pm" value="\d"/g) || []).length, 5);
  assert.match(form, /<b>5<\/b>Locked in/);
  const rec = [
    { date: '2026-12-21', am: 6, pm: 5, focus: 6, sore: 2 },
    { date: '2026-12-29', scale: 5, am: 4, pm: 3, focus: 4, sore: 2 },
  ];
  const svg = energyRunsChart(rec, [], ENERGY_METRICS.find(m => m.key === 'pm'), 147, { start: '2026-12-14', end: '2027-01-03' });
  assert.match(svg, /1 drained – 5 fresh/);
  assert.match(svg, /0–10 \| 1–5/);
  assert.match(svg, /fill="#fff" stroke="#21634e"/); // hollow old point
  assert.match(svg, /3 pm energy 5\/10 \(old scale\)/);
  assert.match(svg, /3 pm energy 3 – Flat/);
});
