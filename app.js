import { parseFIT, unzipFIT, windowStats } from './fit.js';
import { dateLocal, drift, pace } from './lib/util.js';
import { validate, planStatus } from './lib/plan.js';
import { emptyState, withDefaults, validateBackup, normalizeSettings, checkinValues } from './lib/state.js';
import { openDB, loadState, saveState } from './lib/db.js';
import { testsCsv, reviewMarkdown, planIcs } from './lib/exports.js';
import { nav, view, TREND_RANGES } from './lib/views.js';
import { garminRuns, mergeRuns } from './lib/runs.js';

const $ = s => document.querySelector(s);
const val = (f, n) => f.get(n);
const num = (f, n) => Number(f.get(n));
const backupReminderInterval = 7 * 24 * 60 * 60 * 1000;

let state = emptyState();
let tab = 'Home';
let week = 1;
let metric = 'pm'; // Trends chart: am | pm | focus
let recordSection = 'checkin'; // Record tab: checkin | runs | test
const trend = { weeks: 3, offset: 0 }; // Trends window: weeks shown, weeks back from the current week
let rows = null; // imported FIT records

const save = () => saveState(state);

function download(name, data, type = 'text/plain') {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([data], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Status line on the Admin tab or Record → Runs, falling back to an alert elsewhere. */
function message(s) {
  const e = $('#status');
  if (e) e.textContent = s;
  else alert(s);
}

/** Banner that survives re-renders; tap to dismiss. */
function toast(s) {
  const t = $('#toast');
  t.textContent = s;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 10000);
}

/**
 * Install a plan unless it is the same block at the same or an older version.
 * Returns 'current' (nothing changed) or the status that was applied.
 */
async function applyPlan(p) {
  validate(p);
  const status = planStatus(state.plan, p);
  if (status === 'current') return status;
  if (state.plan) state.plans.push(state.plan);
  state.plan = p;
  await save();
  render();
  return status;
}

async function fetchPlan() {
  const r = await fetch('./plan.json', { cache: 'no-store' });
  if (!r.ok) throw Error(`Plan fetch failed (HTTP ${r.status})`);
  return r.json();
}

/** Launch-time check: apply a newer version of the same plan and say so. Offline is silent. */
async function checkPlanAtLaunch() {
  let r;
  try { r = await fetch('./plan.json', { cache: 'no-store' }); } catch { return; }
  try {
    if (!r.ok) throw Error(`HTTP ${r.status}`);
    const p = validate(await r.json());
    if (planStatus(state.plan, p) === 'newer') {
      await applyPlan(p);
      toast(`Plan updated to v${p.version}. Completed sessions keep their original prescriptions.`);
    }
  } catch (e) {
    toast('Plan update check failed: ' + e.message);
  }
}

function updateBackupStatus() {
  const now = Date.now();
  const lastBackup = typeof state.lastBackupAt === 'string' ? Date.parse(state.lastBackupAt) : NaN;
  const hasBackup = Number.isFinite(lastBackup) && lastBackup <= now;
  const status = $('#last-backup');
  if (status) {
    status.textContent = hasBackup
      ? 'Last backup export: ' + new Date(lastBackup).toLocaleDateString(undefined, { dateStyle: 'medium' })
      : 'Last backup export: none recorded';
  }
  const reminder = $('#backup-reminder');
  if (reminder) {
    const hasRecords = state.tests.length || state.recovery.length || state.activities.length
      || Object.keys(state.completed).length;
    reminder.hidden = !hasRecords || (hasBackup && now - lastBackup < backupReminderInterval);
  }
}

async function exportBackup(event) {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const lastBackupAt = new Date().toISOString();
    download('aerobic-backup.json', JSON.stringify({ ...state, lastBackupAt }, null, 2), 'application/json');
    state.lastBackupAt = lastBackupAt;
    updateBackupStatus();
    try {
      await save();
      if (button.isConnected) message('Download requested. Check Downloads for aerobic-backup.json.');
    } catch {
      if (button.isConnected) message('Download requested, but the backup date could not be saved.');
    }
  } catch (error) {
    if (button.isConnected) message('Could not start backup: ' + error.message);
  } finally {
    button.disabled = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateBackupStatus();
});

function render() {
  $('#nav').innerHTML = nav(tab);
  $('#main').innerHTML = view(tab, state, week, metric, recordSection, trend);
  bind();
  updateBackupStatus();
}

function bind() {
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  document.querySelectorAll('[data-record]').forEach(b => b.onclick = () => {
    recordSection = b.dataset.record;
    if (b.dataset.tab) tab = b.dataset.tab;
    render();
  });
  document.querySelectorAll('[data-range]').forEach(b => b.onclick = () => { trend.weeks = Number(b.dataset.range); render(); });
  document.querySelectorAll('[data-shift]').forEach(b => b.onclick = () => {
    const step = TREND_RANGES.find(r => r.weeks === trend.weeks)?.step || 1;
    trend.offset = Math.max(0, trend.offset + Number(b.dataset.shift) * step);
    render();
  });
  document.querySelectorAll('[data-metric]').forEach(b => b.onclick = () => { metric = b.dataset.metric; render(); });
  if ($('#prev')) $('#prev').onclick = () => { week--; render(); };
  if ($('#next')) $('#next').onclick = () => { week++; render(); };
  document.querySelectorAll('[data-done]').forEach(b => b.onchange = async () => {
    const date = b.dataset.done;
    if (b.checked) state.completed[date] = { prescription: state.plan.days.find(d => d.date === date), version: state.plan.version };
    else delete state.completed[date];
    await save();
    render();
  });

  if ($('#fit')) $('#fit').onchange = async e => {
    try {
      const f = e.target.files[0], buf = await f.arrayBuffer();
      rows = parseFIT(/\.zip$/i.test(f.name) ? await unzipFIT(buf) : buf);
      $('#importstatus').textContent = `Loaded ${rows.length} records; elapsed ${((rows.at(-1).t - rows[0].t) / 60).toFixed(1)} min. Select test window.`;
    } catch (err) {
      rows = null;
      $('#importstatus').textContent = err.message;
    }
  };
  if ($('#calculate')) $('#calculate').onclick = () => {
    try {
      if (!rows) throw Error('Import FIT first');
      const s = windowStats(rows, Number($('#offset').value), Number($('#duration').value));
      $('#hr1').value = s.hr1;
      $('#hr2').value = s.hr2;
      $('#importstatus').textContent = `Recorded mean pace approximately ${s.pace ? pace(s.pace) : 'unknown'}/km; verify target pace and sensor.`;
      $('#drift').textContent = `HR drift: ${drift(s).toFixed(1)}%`;
    } catch (e) {
      $('#importstatus').textContent = e.message;
    }
  };
  if ($('#testform')) {
    $('#testform').oninput = () => {
      const a = Number($('#hr1').value), b = Number($('#hr2').value);
      if (a && b) $('#drift').textContent = `HR drift: ${drift({ hr1: a, hr2: b }).toFixed(1)}%`;
    };
    $('#testform').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      state.tests.push({
        date: val(f, 'date'), pace: val(f, 'pace'), hr1: num(f, 'hr1'), hr2: num(f, 'hr2'), rpe: num(f, 'rpe'),
        sensor: val(f, 'sensor'), conditions: val(f, 'conditions'), notes: val(f, 'notes'),
        offset: Number($('#offset').value), duration: Number($('#duration').value),
      });
      await save();
      tab = 'Trends';
      render();
    };
  }
  if ($('#recform')) {
    const fillCheckin = () => {
      const date = $('#date').value, { exists, values } = checkinValues(state.recovery, date);
      for (const [k, v] of Object.entries(values)) $('#' + k).value = v;
      $('#checkinstatus').textContent = exists ? `Editing the saved check-in for ${date}. Saving replaces it.` : (date ? `No check-in saved for ${date} yet.` : '');
      $('#recsave').textContent = exists ? 'Update daily record' : 'Save daily record';
    };
    $('#date').onchange = fillCheckin;
    fillCheckin();
  }
  if ($('#recform')) $('#recform').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), r = { date: val(f, 'date'), notes: val(f, 'notes') };
    for (const n of ['am', 'pm', 'focus', 'sore', 'sleep', 'resthr', 'vo2']) r[n] = val(f, n) === '' ? null : num(f, n);
    state.recovery = state.recovery.filter(x => x.date !== r.date);
    state.recovery.push(r);
    await save();
    tab = 'Trends';
    render();
  };
  if ($('#activityform')) $('#activityform').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    state.activities.push({
      source: 'manual', date: val(f, 'date'), km: num(f, 'km'), minutes: num(f, 'minutes'), rpe: num(f, 'rpe'),
      avgHr: val(f, 'avgHr') === '' ? null : num(f, 'avgHr'), notes: val(f, 'notes'),
    });
    await save();
    render();
  };
  if ($('#garmincsv')) $('#garmincsv').onchange = async e => {
    try {
      const runs = garminRuns(await e.target.files[0].text());
      if (!runs.length) throw Error('No running activities with a date and distance found in that file.');
      const { activities, added, updated, replaced } = mergeRuns(state.activities, runs);
      state.activities = activities;
      await save();
      render();
      message(`Imported ${added} new run${added === 1 ? '' : 's'}; ${updated} already imported and refreshed`
        + (replaced ? `; ${replaced} manual run${replaced === 1 ? '' : 's'} replaced by Garmin data.` : '.'));
    } catch (err) {
      message(err.message);
    }
  };
  document.querySelectorAll('[data-day]').forEach(r => r.onclick = () => {
    document.querySelectorAll('.hit.sel').forEach(x => x.classList.remove('sel'));
    r.classList.add('sel');
    $('#daydetail').textContent = r.dataset.day;
  });
  if ($('#settingsform')) $('#settingsform').onsubmit = async e => {
    e.preventDefault();
    try {
      state.settings = normalizeSettings(new FormData(e.target));
      await save();
      render();
      message('Settings saved.');
    } catch (err) {
      message(err.message);
    }
  };

  if ($('#update')) $('#update').onclick = async () => {
    try {
      const status = await applyPlan(await fetchPlan());
      message(status === 'current'
        ? `Up to date (v${state.plan.version}).`
        : `Plan updated to v${state.plan.version}. Completed prescriptions archived.`);
    } catch (e) {
      message(e.message);
    }
  };
  if ($('#newplan')) $('#newplan').onchange = async e => {
    try {
      const status = await applyPlan(JSON.parse(await e.target.files[0].text()));
      message(status === 'current' ? `Not imported: that file is not newer than v${state.plan.version}.` : 'Plan imported.');
    } catch (err) {
      message(err.message);
    }
  };
  if ($('#backup')) $('#backup').onclick = exportBackup;
  if ($('#restore')) $('#restore').onchange = async e => {
    try {
      const s = validateBackup(JSON.parse(await e.target.files[0].text()));
      if (confirm('Replace all local records with this backup?')) {
        state = s;
        await save();
        render();
        message('Restored');
      }
    } catch (err) {
      message(err.message);
    }
  };
  if ($('#csv')) $('#csv').onclick = () => download('tests.csv', testsCsv(state.tests), 'text/csv');
  if ($('#review')) $('#review').onclick = () => download('training-review.md', reviewMarkdown(state));
  if ($('#ics')) $('#ics').onclick = () => download('training.ics', planIcs(state.plan), 'text/calendar');
}

$('#toast').onclick = () => { $('#toast').hidden = true; };

try {
  await openDB();
  state = withDefaults(await loadState());
  if (!state.plan) {
    state.plan = validate(await fetchPlan());
    await save();
  }
  week = state.plan.days.find(d => d.date === dateLocal())?.week || 1;
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);
  checkPlanAtLaunch();
} catch (e) {
  $('#main').textContent = 'Unable to initialize: ' + e.message + ' — serve this app over localhost or HTTPS.';
}
