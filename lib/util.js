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

/**
 * The installed app version, read from service-worker cache names like "aerobic-lab-v12-2026-12-25".
 * Returns the highest version found, or null when none is installed.
 */
export function appVersion(cacheNames) {
  const found = cacheNames.map(n => /^aerobic-lab-v(\d+)(?:-(\d{4}-\d{2}-\d{2}))?$/.exec(n)).filter(Boolean)
    .map(m => ({ version: Number(m[1]), released: m[2] ?? null })).sort((a, b) => b.version - a.version);
  return found[0] ?? null;
}

export function versionLabel(app, plan) {
  const a = app ? `App v${app.version}${app.released ? ` · updated ${app.released}` : ''}` : 'App: no offline copy installed';
  return plan ? `${a} · Plan ${plan.plan_id} v${plan.version}` : a;
}

/**
 * File name for a shared backup. Chrome's share sheet refuses .json files, so
 * shared backups are plain-text JSON named .txt; Restore accepts both.
 */
export function sharedBackupName(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `aerobic-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.txt`;
}
