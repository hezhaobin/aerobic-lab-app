/**
 * Submaximal test interpretation: target vs actual pace, drift, decoupling, efficiency, grade.
 *
 * A test stores `pace` (target, "m:ss"), optional `pace1`/`pace2` (actual seconds per km in each
 * half), `hr1`/`hr2` (mean HR in each half) and optional `discount` (unwell / unusual weather).
 */
import { drift } from './util.js';

/** "5:35" -> 335 seconds per km; anything else -> null. */
export function parsePace(s) {
  const m = /^\s*(\d{1,2}):([0-5]\d)\s*$/.exec(String(s ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Grade thresholds, in percent. */
export const GRADE_LIMITS = { comparable: { target: 3, split: 2 }, care: { target: 6, split: 4 } };

export const GRADES = {
  comparable: { mark: '✓', label: 'Comparable' },
  care: { mark: '~', label: 'Use with care' },
  not: { mark: '✗', label: 'Not comparable' },
  unverified: { mark: '?', label: 'Unverified' },
};

const round = (x, d = 1) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(d));

export function testMetrics(t) {
  const target = parsePace(t.pace);
  const p1 = Number(t.pace1) || null, p2 = Number(t.pace2) || null;
  const hasActual = p1 != null && p2 != null;
  // Halves are equal in time, so the mean speed is the average of the two speeds.
  const speed = hasActual ? (1000 / p1 + 1000 / p2) / 2 : null; // m/s
  const actual = speed ? 1000 / speed : null; // s/km
  const paceDev = actual && target ? 100 * (actual / target - 1) : null; // + = slower than target
  const split = hasActual ? 100 * (p2 / p1 - 1) : null; // + = second half slower
  const ef1 = hasActual ? (1000 / p1) * 60 / t.hr1 : null; // m/min per bpm
  const ef2 = hasActual ? (1000 / p2) * 60 / t.hr2 : null;
  const decoupling = hasActual ? 100 * (ef1 - ef2) / ef1 : null;
  const ef = speed ? speed * 60 / ((t.hr1 + t.hr2) / 2) : null;
  let grade;
  if (t.discount) grade = 'not';
  else if (!hasActual || target == null) grade = 'unverified';
  else {
    const fits = lim => Math.abs(paceDev) <= lim.target && Math.abs(split) <= lim.split;
    grade = fits(GRADE_LIMITS.comparable) ? 'comparable' : fits(GRADE_LIMITS.care) ? 'care' : 'not';
  }
  return {
    target, actual: round(actual, 0), paceDev: round(paceDev), split: round(split),
    drift: round(drift(t)), decoupling: round(decoupling), ef: round(ef, 2), grade,
  };
}
