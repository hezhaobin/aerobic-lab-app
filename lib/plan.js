/** Throws if the object is not a usable plan; returns it otherwise. */
export function validate(p) {
  if (!p || typeof p.plan_id !== 'string' || !Number.isInteger(p.version) || !Array.isArray(p.days) || !p.days.length) {
    throw Error('Invalid plan schema');
  }
  const seen = new Set();
  for (const d of p.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || seen.has(d.date) || !Number.isInteger(d.week) || d.week < 1
      || typeof d.title !== 'string' || typeof d.detail !== 'string' || !Number.isFinite(d.km) || d.km < 0) {
      throw Error('Invalid workout');
    }
    seen.add(d.date);
  }
  return p;
}

/**
 * Compare an incoming plan with the installed one.
 *  'newer'   same plan_id, higher version (safe to auto-apply)
 *  'current' same plan_id, same or lower version (nothing to do)
 *  'other'   different plan_id, or nothing installed (manual decision)
 */
export function planStatus(current, incoming) {
  if (!current || current.plan_id !== incoming.plan_id) return 'other';
  return incoming.version > current.version ? 'newer' : 'current';
}
