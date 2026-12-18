export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function dateLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Percent change from first-half to second-half mean HR. */
export const drift = t => 100 * (t.hr2 - t.hr1) / t.hr1;
export const avg = t => (t.hr1 + t.hr2) / 2;

/** Seconds per km -> "m:ss". */
export function pace(n) {
  const s = Math.round(n);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
