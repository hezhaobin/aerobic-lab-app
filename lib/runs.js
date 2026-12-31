// Run records: Garmin Connect CSV import, merging with manual entries, and effort classes.

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

const number = s => {
  const t = String(s ?? '').trim().replace(/,/g, '');
  if (t === '' || t === '--') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** "hh:mm:ss", "mm:ss" or "hh:mm:ss.s" -> minutes. */
const minutes = s => {
  const t = String(s ?? '').trim();
  if (!/^\d+(:\d+){1,2}(\.\d+)?$/.test(t)) return null;
  const parts = t.split(':').map(Number);
  const [h, m, sec] = parts.length === 3 ? parts : [0, ...parts];
  return +(h * 60 + m + sec / 60).toFixed(2);
};

/**
 * Garmin Connect "Activities" CSV -> run records.
 * Needs Date and Distance columns; Time, Avg HR, Max HR, Title, Activity Type are used when present.
 * Distance is taken as km (Garmin exports in the account's unit setting).
 */
export function garminRuns(text) {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!header) throw Error('Empty CSV');
  const col = name => header.findIndex(h => h.trim().toLowerCase() === name.toLowerCase());
  const c = { type: col('Activity Type'), date: col('Date'), dist: col('Distance'), time: col('Time'),
    hr: col('Avg HR'), max: col('Max HR'), title: col('Title') };
  if (c.date < 0 || c.dist < 0) throw Error('CSV needs Date and Distance columns (Garmin Connect → Activities → Export CSV)');
  const out = [];
  for (const r of rows) {
    if (c.type >= 0 && !/run/i.test(r[c.type] ?? '')) continue;
    const stamp = (r[c.date] ?? '').trim();
    // Garmin exports Track Running distance in metres ("10,130"); other runs in km.
    // Backstop: no single run is over 100 km, so a larger figure is metres too.
    const raw = number(r[c.dist]);
    const metres = raw != null && (/track/i.test(r[c.type] ?? '') || raw > 100);
    const km = raw == null ? null : metres ? Math.round(raw) / 1000 : raw;
    if (!/^\d{4}-\d{2}-\d{2}/.test(stamp) || km == null) continue;
    out.push({
      id: 'garmin:' + stamp.replace(/^(\d{4}-\d{2}-\d{2}) (\d):/, '$1 0$2:'), source: 'garmin', date: stamp.slice(0, 10), km,
      minutes: c.time >= 0 ? minutes(r[c.time]) : null,
      avgHr: c.hr >= 0 ? number(r[c.hr]) : null,
      maxHr: c.max >= 0 ? number(r[c.max]) : null,
      title: c.title >= 0 ? (r[c.title] ?? '').trim() : '',
      rpe: null, notes: '',
    });
  }
  return out;
}

/**
 * Add imported runs to existing activities.
 * - A run already imported (same id) is refreshed from the file, keeping RPE or notes added in the app.
 * - Imported data overrides manual entries: every manual run on a date that has an imported run is removed.
 *   Its RPE and notes move to the imported run of closest distance that day, if that run has none,
 *   because Garmin's export carries no RPE.
 */
/**
 * An imported Garmin run already stored under another id: same date and nearly the same distance
 * (within 2% or 0.15 km). Lets a CSV row and a FIT file of one activity count as one run.
 */
/**
 * Start-time key of a Garmin run, "YYYY-MM-DD HH:MM", whatever the id's format:
 * Garmin's CSV writes "7:23:33", the FIT import "07:23:33", and a spreadsheet may drop seconds.
 */
export function startKey(run) {
  const m = /^garmin:(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/.exec(run?.id ?? '');
  return m ? `${m[1]} ${m[2].padStart(2, '0')}:${m[3]}` : null;
}
// A stored run over 100 km is a track run read in metres before that was fixed.
const plainKm = km => (km > 100 ? km / 1000 : km);

function sameRun(candidates, run) {
  const key = startKey(run);
  return candidates.find(a => a.source === 'garmin' && a.id !== run.id && a.date === run.date
    && ((key && startKey(a) === key) || Math.abs(plainKm(a.km) - run.km) <= Math.max(0.15, 0.02 * run.km))) ?? null;
}

/** Collapse stored Garmin runs that share a start time into one, keeping RPE, notes and a sane distance. */
function collapseDuplicates(activities) {
  const out = [], byKey = new Map();
  let removed = 0;
  for (const a of activities) {
    const key = a.source === 'garmin' ? startKey(a) : null;
    const first = key && byKey.get(key);
    if (!first) { if (key) byKey.set(key, a); out.push(a); continue; }
    const keep = first.km > 100 && a.km <= 100 ? { ...a } : { ...first };
    const other = keep.id === a.id ? first : a;
    keep.rpe = keep.rpe ?? other.rpe ?? null;
    keep.notes = keep.notes || other.notes || '';
    if (!keep.title || keep.title === 'Run') keep.title = other.title || keep.title;
    out[out.indexOf(first)] = keep;
    byKey.set(key, keep);
    removed++;
  }
  return { activities: out, removed };
}

export function mergeRuns(activities, imported) {
  const collapsed = collapseDuplicates(activities);
  activities = collapsed.activities;
  const importedDates = new Set(imported.map(r => r.date));
  const replaced = activities.filter(a => a.source !== 'garmin' && importedDates.has(a.date));
  const next = activities.filter(a => !replaced.includes(a));
  const byId = new Map(next.filter(a => a.id).map(a => [a.id, a]));
  const stored = new Set(next), claimed = new Set();
  let added = 0, updated = 0;
  for (const run of imported) {
    // Only runs stored before this import qualify, each at most once, so two equal runs in one file stay two.
    const old = byId.get(run.id) ?? sameRun(next.filter(a => stored.has(a) && !claimed.has(a)), run);
    if (old) claimed.add(old);
    if (!old) { next.push(run); byId.set(run.id, run); added++; continue; }
    // Keep the first id seen and the more descriptive title (a FIT file carries none).
    const merged = { ...run, id: old.id ?? run.id, title: run.title && run.title !== 'Run' ? run.title : old.title || run.title,
      rpe: old.rpe ?? run.rpe, notes: old.notes || run.notes };
    next[next.indexOf(old)] = merged;
    byId.set(run.id, merged);
    updated++;
  }
  for (const m of replaced) {
    const sameDay = next.filter(a => a.source === 'garmin' && a.date === m.date);
    const target = sameDay.reduce((best, a) => (Math.abs(a.km - m.km) < Math.abs(best.km - m.km) ? a : best));
    const i = next.indexOf(target);
    next[i] = { ...target, rpe: target.rpe ?? m.rpe ?? null, notes: target.notes || m.notes || '' };
  }
  return { activities: next, added, updated, replaced: replaced.length, duplicates: collapsed.removed };
}

export const EFFORT_RANK = { unknown: 0, easy: 1, hard: 2 };

/** 'easy' | 'hard' | 'unknown': average HR against VT1 when both exist, else RPE (≤3 easy). */
export function runEffort(run, vt1) {
  if (run.avgHr != null && vt1) return run.avgHr <= vt1 ? 'easy' : 'hard';
  if (run.rpe != null && Number.isFinite(run.rpe)) return run.rpe <= 3 ? 'easy' : 'hard';
  return 'unknown';
}

/** Runs grouped by date: total km and the hardest effort of the day. */
export function runsByDay(activities, vt1) {
  const days = new Map();
  for (const a of activities) {
    if (!a?.date || !Number.isFinite(a.km)) continue;
    const d = days.get(a.date) || { date: a.date, km: 0, effort: 'unknown', runs: [] };
    d.km = +(d.km + a.km).toFixed(2);
    const e = runEffort(a, vt1);
    if (EFFORT_RANK[e] > EFFORT_RANK[d.effort]) d.effort = e;
    d.runs.push(a);
    days.set(a.date, d);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Remove the manual run at `index`; imported runs are not deletable (the next import would restore them). */
/** Delete any run. A Garmin run comes back if a later import includes it. */
export function deleteRun(activities, index) {
  const run = activities[index];
  if (!run) throw Error('That run is no longer there.');
  return { activities: activities.filter((_, i) => i !== index), run };
}

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in Unix seconds

/**
 * One run summary from parsed FIT records ({ t, hr, km, speed }), shaped like a CSV-imported run.
 * Gaps over 15 s count as pauses. `offsetMin` is the local UTC offset (default: this device's).
 */
export function fitRun(rows, offsetMin) {
  if (!rows?.length) throw Error('No activity records in the file.');
  const startMs = (rows[0].t + FIT_EPOCH) * 1000;
  const off = offsetMin ?? -new Date(startMs).getTimezoneOffset();
  const stamp = new Date(startMs + off * 60000).toISOString().slice(0, 19).replace('T', ' ');
  let moving = 0, hrSecs = 0, hrSum = 0, speedDist = 0, maxHr = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.hr != null) maxHr = Math.max(maxHr ?? 0, r.hr);
    const next = rows[i + 1];
    if (!next) break;
    const dt = next.t - r.t;
    if (dt <= 0 || dt > 15) continue;
    moving += dt;
    if (r.hr != null) { hrSum += r.hr * dt; hrSecs += dt; }
    if (r.speed != null) speedDist += r.speed * dt;
  }
  const kms = rows.map(r => r.km).filter(x => x != null);
  const km = kms.length ? Math.max(...kms) - Math.min(...kms) : speedDist / 1000;
  if (!(km >= 0.1)) throw Error('No distance recorded in the file.');
  return {
    id: 'garmin:' + stamp, source: 'garmin', date: stamp.slice(0, 10), km: +km.toFixed(2),
    minutes: +(moving / 60).toFixed(1), avgHr: hrSecs ? Math.round(hrSum / hrSecs) : null, maxHr,
    title: 'Run', rpe: null, notes: '',
  };
}
