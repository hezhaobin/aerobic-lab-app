import { parseFIT, unzipFIT, windowStats } from './fit.js';
import { dateLocal, pace, appVersion, versionLabel, sharedBackupName } from './lib/util.js';
import { parsePace, testMetrics, GRADES } from './lib/testmetrics.js';
import { validate, planStatus } from './lib/plan.js';
import { emptyState, withDefaults, validateBackup, normalizeSettings, checkinValues, checkinRecord, testValues } from './lib/state.js';
import { SCALES, SCORE_KEYS } from './lib/scales.js';
import { openDB, loadState, saveState } from './lib/db.js';
import { testsCsv, reviewMarkdown, planIcs } from './lib/exports.js';
import { nav, view, TREND_RANGES } from './lib/views.js';
import { garminRuns, mergeRuns, deleteRun, fitRun } from './lib/runs.js';

const $ = s => document.querySelector(s);
const val = (f, n) => f.get(n);
const num = (f, n) => Number(f.get(n));
const backupReminderInterval = 14 * 24 * 60 * 60 * 1000; // Home shows a one-line nudge after 2 weeks without a backup

let state = emptyState();
let tab = 'Home';
let week = 1;
let metric = 'pm'; // Trends chart: am | pm | focus | sore
let recordSection = 'checkin'; // Record tab: checkin | runs | test
const trend = { weeks: 3, offset: 0, table: 'checkins' }; // Trends window: weeks shown, weeks back from the current week, table shown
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
    const age = $('#backup-age');
    if (age) age.textContent = hasBackup ? `Last backup ${Math.floor((now - lastBackup) / 86400000)} days ago` : 'No backup yet';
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

/** Can this browser share a file through the system share sheet (Android → Drive)? */
function canShareFiles() {
  try {
    return !!navigator.canShare && navigator.canShare({ files: [new File(['{}'], sharedBackupName(), { type: 'text/plain' })] });
  } catch { return false; }
}

async function shareBackup(event) {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const lastBackupAt = new Date().toISOString();
    const file = new File([JSON.stringify({ ...state, lastBackupAt }, null, 2)], sharedBackupName(), { type: 'text/plain' });
    await navigator.share({ files: [file], title: 'Aerobic Lab backup' });
    state.lastBackupAt = lastBackupAt;
    updateBackupStatus();
    await save();
    if (button.isConnected) message(`Shared ${file.name}. In Drive, pick your backup folder and save.`);
  } catch (error) {
    if (button.isConnected) message(error.name === 'AbortError' ? 'Share cancelled; no backup saved.' : 'Could not share the backup: ' + error.message);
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
  showVersion();
  bind();
  updateBackupStatus();
}

/** Live summary under the test form: drift, decoupling, pace vs target and grade. */
function testSummary() {
  const hr1 = Number($('#hr1').value), hr2 = Number($('#hr2').value);
  if (!hr1 || !hr2) { $('#testsummary').textContent = 'Drift, decoupling and grade appear here.'; return; }
  const m = testMetrics({ pace: $('#pace').value, pace1: parsePace($('#pace1').value), pace2: parsePace($('#pace2').value), hr1, hr2, discount: $('#discount').checked });
  const sign = x => (x > 0 ? '+' : '') + x;
  const bits = [`HR drift ${m.drift}%`];
  if (m.decoupling != null) bits.push(`decoupling ${m.decoupling}%`, `pace ${sign(m.paceDev)}% vs target`, `2nd half ${sign(m.split)}%`);
  bits.push(`${GRADES[m.grade].mark} ${GRADES[m.grade].label}`);
  $('#testsummary').textContent = bits.join(' · ');
}

let installedApp; // undefined until read; null when no offline copy is installed
async function readAppVersion() {
  try { installedApp = 'caches' in self ? appVersion(await caches.keys()) : null; } catch { installedApp = null; }
  showVersion();
}
function showVersion() {
  if (installedApp === undefined) return;
  const text = versionLabel(installedApp, state?.plan);
  document.querySelectorAll('[data-appver]').forEach(el => { el.textContent = text; });
}

function bind() {
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
  document.querySelectorAll('[data-record]').forEach(b => b.onclick = () => {
    recordSection = b.dataset.record;
    if (b.dataset.tab) tab = b.dataset.tab;
    render();
  });
  document.querySelectorAll('[data-range]').forEach(b => b.onclick = () => { trend.weeks = Number(b.dataset.range); render(); });
  document.querySelectorAll('[data-trendtable]').forEach(b => b.onclick = () => { trend.table = b.dataset.trendtable; render(); });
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
      $('#pace1').value = s.pace1 ? pace(s.pace1) : '';
      $('#pace2').value = s.pace2 ? pace(s.pace2) : '';
      $('#importstatus').textContent = s.pace1 && s.pace2
        ? `Filled from the FIT file: ${pace(s.pace1)} then ${pace(s.pace2)} /km. Check the target pace and sensor.`
        : 'Filled HR from the FIT file; it has no usable speed data, so enter the actual paces by hand.';
      testSummary();
    } catch (e) {
      $('#importstatus').textContent = e.message;
    }
  };
  if ($('#testform')) {
    $('#testform').oninput = testSummary;
    const fillTest = () => {
      const date = $('#date').value, { exists, discount, values } = testValues(state.tests, date);
      if (exists) for (const [k, v] of Object.entries(values)) $('#' + k).value = v;
      else for (const k of ['pace1', 'pace2', 'hr1', 'hr2', 'rpe', 'conditions', 'notes']) $('#' + k).value = '';
      $('#discount').checked = discount;
      $('#teststatus').textContent = exists ? `Editing the saved test for ${date}. Saving replaces it.` : '';
      $('#testsave').textContent = exists ? 'Update test' : 'Save test';
      testSummary();
    };
    $('#date').onchange = fillTest;
    fillTest();
    $('#testform').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target), t = {
        date: val(f, 'date'), pace: val(f, 'pace'), pace1: parsePace(val(f, 'pace1')), pace2: parsePace(val(f, 'pace2')),
        hr1: num(f, 'hr1'), hr2: num(f, 'hr2'), rpe: num(f, 'rpe'), discount: f.has('discount'),
        sensor: val(f, 'sensor'), conditions: val(f, 'conditions'), notes: val(f, 'notes'),
        offset: Number($('#offset').value), duration: Number($('#duration').value),
      };
      state.tests = state.tests.filter(x => x.date !== t.date);
      state.tests.push(t);
      state.tests.sort((x, y) => x.date.localeCompare(y.date));
      await save();
      tab = 'Trends';
      render();
    };
  }
  if ($('#recform')) {
    const describe = key => {
      const picked = document.querySelector(`input[name="${key}"]:checked`);
      const [word, desc] = picked ? SCALES[key][picked.value - 1] : [];
      $(`#${key}-desc`).textContent = picked ? `${word}: ${desc}` : 'Not rated';
      document.querySelectorAll(`input[name="${key}"]`).forEach(i => { i.dataset.was = i.checked ? '1' : ''; });
    };
    document.querySelectorAll('.rate input').forEach(i => i.onclick = () => {
      if (i.dataset.was === '1') i.checked = false; // tap the chosen rating again to clear it
      describe(i.name);
    });
    const fillCheckin = () => {
      const date = $('#date').value, { exists, values, old } = checkinValues(state.recovery, date);
      for (const [k, v] of Object.entries(values)) {
        if (SCORE_KEYS.includes(k)) {
          document.querySelectorAll(`input[name="${k}"]`).forEach(i => { i.checked = i.value === v; });
          describe(k);
        } else $('#' + k).value = v;
      }
      const oldText = Object.entries(old).map(([k, v]) => `${{ am: '10 am', pm: '3 pm', focus: 'focus', sore: 'soreness' }[k]} ${v}/10`).join(', ');
      $('#checkinstatus').textContent = !exists ? (date ? `No check-in saved for ${date} yet.` : '')
        : `Editing the saved check-in for ${date}. Saving replaces it.`
          + (oldText ? ` Rated on the old 0–10 scale: ${oldText}. Rate again on the new scale; anything left unrated keeps its old value.` : '');
      $('#recsave').textContent = exists ? 'Update daily record' : 'Save daily record';
    };
    $('#date').onchange = fillCheckin;
    fillCheckin();
    document.querySelectorAll('[data-editday]').forEach(b => b.onclick = () => {
      $('#date').value = b.dataset.editday;
      fillCheckin();
      $('#recform').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  if ($('#recform')) $('#recform').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), form = { date: val(f, 'date'), notes: val(f, 'notes') };
    const fields = ['am', 'pm', 'focus', 'sore', 'sleep', 'resthr', 'vo2'];
    for (const n of fields) form[n] = val(f, n) == null || val(f, n) === '' ? null : num(f, n); // unrated radios are absent
    if (fields.every(n => form[n] == null) && !form.notes) {
      $('#checkinstatus').textContent = 'Enter at least one value before saving.';
      return;
    }
    const r = checkinRecord(form, state.recovery.find(x => x.date === form.date));
    state.recovery = state.recovery.filter(x => x.date !== r.date);
    state.recovery.push(r);
    await save();
    render();
    // render() reloads today's record into the form; say what was saved and what is still open
    $('#date').value = r.date;
    $('#date').dispatchEvent(new Event('change'));
    const missing = [['am', '10 am'], ['pm', '3 pm'], ['focus', 'focus'], ['sore', 'soreness'], ['sleep', 'sleep']].filter(([k]) => r[k] == null && r.old10?.[k] == null).map(([, l]) => l);
    $('#checkinstatus').textContent = `Saved the check-in for ${r.date}.` + (missing.length ? ` Still to fill in: ${missing.join(', ')}.` : '');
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
  document.querySelectorAll('[data-delrun]').forEach(b => b.onclick = async () => {
    const run = state.activities[Number(b.dataset.delrun)];
    const garmin = run?.source === 'garmin';
    if (!run || !confirm(`Delete the ${garmin ? 'Garmin' : 'manual'} run on ${run.date} (${run.km} km)? This can't be undone.`
      + (garmin ? ' It will come back if you import a Garmin file that includes it.' : ''))) return;
    try {
      state.activities = deleteRun(state.activities, Number(b.dataset.delrun)).activities;
      await save();
      render();
      message(`Deleted the ${garmin ? 'Garmin' : 'manual'} run on ${run.date} (${run.km} km).`);
    } catch (err) {
      message(err.message);
    }
  });
  if ($('#garmincsv')) $('#garmincsv').onchange = async e => {
    const runs = [], skipped = [];
    for (const file of e.target.files) {
      try {
        const name = file.name.toLowerCase(), buf = await file.arrayBuffer();
        if (name.endsWith('.csv')) {
          const rs = garminRuns(new TextDecoder().decode(buf));
          if (!rs.length) throw Error('no running activities with a date and distance');
          runs.push(...rs);
        } else if (name.endsWith('.zip') || name.endsWith('.fit')) {
          runs.push(fitRun(parseFIT(name.endsWith('.zip') ? await unzipFIT(buf) : buf)));
        } else throw Error('not a CSV, FIT or ZIP file');
      } catch (err) {
        skipped.push(`${file.name}: ${err.message}`);
      }
    }
    if (!runs.length) { message(`Nothing imported. ${skipped.join('; ')}`); return; }
    const { activities, added, updated, replaced, duplicates } = mergeRuns(state.activities, runs);
    state.activities = activities;
    await save();
    render();
    message(`Imported ${added} new run${added === 1 ? '' : 's'}; ${updated} already imported and refreshed`
      + (replaced ? `; ${replaced} manual run${replaced === 1 ? '' : 's'} replaced by Garmin data` : '')
      + (duplicates ? `; ${duplicates} duplicate run${duplicates === 1 ? '' : 's'} merged` : '')
      + (skipped.length ? `. Skipped ${skipped.join('; ')}.` : '.'));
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
  if ($('#sharebackup') && canShareFiles()) { $('#sharebackup').hidden = false; $('#sharebackup').onclick = shareBackup; }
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
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(console.warn);
    navigator.serviceWorker.ready.then(readAppVersion);
    navigator.serviceWorker.addEventListener('controllerchange', readAppVersion);
  }
  readAppVersion();
  checkPlanAtLaunch();
} catch (e) {
  $('#main').textContent = 'Unable to initialize: ' + e.message + ' — serve this app over localhost or HTTPS.';
}
