import { validate } from './plan.js';
import { pace } from './util.js';
import { SCORE_KEYS } from './scales.js';

export const DEFAULT_SETTINGS = { vt1: 147, vt1Source: '2023 lab test' };

export const emptyState = () => ({
  tests: [], recovery: [], activities: [], completed: {}, plans: [], plan: null,
  settings: { ...DEFAULT_SETTINGS },
});

/** Fill in keys that older stored states or backups do not have. */
export function withDefaults(s) {
  return { ...emptyState(), ...s, settings: { ...DEFAULT_SETTINGS, ...s?.settings } };
}

/** Check a parsed backup file and return it as a complete state. */
export function validateBackup(s) {
  validate(s?.plan);
  if (!['tests', 'recovery', 'activities', 'plans'].every(k => Array.isArray(s[k]))
    || !s.completed || typeof s.completed !== 'object') {
    throw Error('Invalid backup');
  }
  return withDefaults(s);
}

/** Turn form values (strings) into settings; empty VT1 means "not set". */
export function normalizeSettings(raw) {
  const get = k => (typeof raw.get === 'function' ? raw.get(k) : raw[k]);
  const text = String(get('vt1') ?? '').trim();
  let vt1 = null;
  if (text !== '') {
    vt1 = Number(text);
    if (!Number.isFinite(vt1) || vt1 < 30 || vt1 > 230) throw Error('VT1 must be between 30 and 230 bpm');
  }
  return { vt1, vt1Source: String(get('vt1Source') ?? '').trim() };
}

export const CHECKIN_FIELDS = ['am', 'pm', 'focus', 'sore', 'sleep', 'resthr', 'vo2', 'notes'];

/**
 * Form values for a date's saved check-in (blank strings when nothing is logged).
 * Scores are filled only when saved on the 1–5 scale; `old` lists a day's 0–10 scores still to re-rate.
 */
export function checkinValues(recovery, date) {
  const r = recovery.find(x => x.date === date);
  const values = Object.fromEntries(CHECKIN_FIELDS.map(k => [k, r?.[k] == null ? '' : String(r[k])]));
  const old = {};
  for (const k of SCORE_KEYS) {
    const o = r?.scale === 5 ? r.old10?.[k] : r?.[k];
    if (r?.scale !== 5) values[k] = '';
    if (o != null && (r?.scale !== 5 || r[k] == null)) old[k] = o;
  }
  return { exists: !!r, values, old };
}

/** A check-in record from the form's values, keeping 0–10 scores of an old day that were not re-rated. */
export function checkinRecord(form, previous) {
  const r = { ...form, scale: 5 };
  const carried = {};
  for (const k of SCORE_KEYS) {
    if (r[k] != null) continue;
    const o = previous?.scale === 5 ? previous.old10?.[k] : previous?.[k];
    if (o != null) carried[k] = o;
  }
  if (Object.keys(carried).length) r.old10 = carried;
  return r;
}

/** Form values for a date's saved submax test; actual paces are shown as m:ss. */
export function testValues(tests, date) {
  const t = tests.find(x => x.date === date);
  const show = (k, v) => (v == null || v === '' ? '' : (k === 'pace1' || k === 'pace2') ? pace(v) : String(v));
  const keys = ['pace', 'pace1', 'pace2', 'hr1', 'hr2', 'rpe', 'sensor', 'conditions', 'notes'];
  return { exists: !!t, discount: !!t?.discount, values: Object.fromEntries(keys.map(k => [k, show(k, t?.[k])])) };
}
