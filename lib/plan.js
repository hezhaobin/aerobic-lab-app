/**
 * Throws if the object is not a usable plan; returns it otherwise.
 * Optional per day: yd (swim distance) and sets: [{ name, dist, note? }] shown as a table.
 */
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
    if (d.yd !== undefined && (!Number.isFinite(d.yd) || d.yd < 0)) throw Error(`Invalid swim distance on ${d.date}`);
    if (d.sets !== undefined && (!Array.isArray(d.sets) || !d.sets.every(x => x && typeof x.name === 'string'
      && typeof x.dist === 'string' && (x.note === undefined || typeof x.note === 'string')))) {
      throw Error(`Invalid sets on ${d.date}`);
    }
    seen.add(d.date);
  }
  return p;
}

/** "5 km", "1,100 yd", or "1,100 yd + 3 km" for a plan day. */
export const volume = d => (d.yd ? `${d.yd.toLocaleString('en-US')} yd` + (d.km ? ` + ${d.km} km` : '') : `${d.km} km`);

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
