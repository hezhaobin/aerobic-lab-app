# Aerobic Lab — prototype 0.1

Mobile-first, local-data PWA. No external dependencies, accounts, analytics or server-side health-data storage. Intended for Chrome on Android and modern desktop browsers. This is a training diary, not a medical device.

## Preview on your Mac

Extract the ZIP in `~/Documents/www/`, then:

```sh
cd ~/Documents/www/aerobic-lab
python3 -m http.server 8000
```

Open http://localhost:8000 in Chrome. Do not open index.html directly with file://; modules, IndexedDB and service workers need an appropriate origin. Stop the server with Ctrl-C.

## Publish to GitHub Pages

Create an empty public GitHub repository named `aerobic-lab` (do not add a README). Then:

```sh
cd ~/Documents/www/aerobic-lab
git init -b main
git add .
git commit -m 'Initial Aerobic Lab prototype'
git remote add origin https://github.com/YOUR_USERNAME/aerobic-lab.git
git push -u origin main
```

In GitHub Settings → Pages, choose Deploy from a branch, main, / (root), Save. Open `https://YOUR_USERNAME.github.io/aerobic-lab/` on your Pixel using Chrome. Once loaded, use Chrome's menu to install the app or add it to your home screen. The app caches its shell and plan for offline use after successful loading and service worker installation. Test offline mode before relying on it. No Mac server is needed after deployment. Public GitHub Pages exposes the plan and source code; never commit your backups, FIT files or personal logs.

## Training plan

`plan.json` is the initial eight-week schedule, starting Monday December 14, 2026. Weekly distances: 32, 35, 37, 30, 36, 38, 39, 32 km. Wednesday quality, Friday easy medium run, Saturday parkrun (4-week rotation: aerobic progression, controlled threshold, competitive 5K, easy social run; week 1 = 2026-12-19), Sunday rest. Tuesday swim and gentle yoga. PT strength optional, subject to recovery. Test weeks use approximately 45 minutes including warm-up; distance is flexible. Hard parkrun only when well recovered. The plan is provisional, with RPE/talk test rather than a fixed HR ceiling. Do not compensate for missed mileage.

To revise: keep plan_id for revisions of the same block, increment integer version, edit future dates, retain original dates for completed workouts, and push plan.json. The app checks for a newer version of the same block at launch, or use Admin → Check GitHub plan. Manual JSON import also accepts a new block ID. Completed prescriptions are retained by date and previous plans archived in backups. Future schedules are not automatically adapted. No background push notifications. A new block can be loaded manually or via Check GitHub plan. If app code changes, bump the cache name in sw.js; close/reopen tabs if an old service worker remains active.

## Check-in scales

Energy (10 am and 3 pm, one absolute scale), focus and muscle soreness are rated 1–5, each step tied to a feeling: tap a word, and its description shows underneath; tap it again to clear. A check-in can be saved partly filled and completed later the same day. Days recorded before the switch hold 0–10 numbers: they are kept as entered (shown as "6/10") and drawn on the 1–5 charts as hollow points at 1 + value × 0.4, with a dashed line on the switch date. Re-saving an old day on the new scale keeps any score left unrated. Home shows a one-line backup nudge after 14 days without a backup.

## Runs

Record → Runs takes Garmin files, several at once: FIT or ZIP files exported one by one from the Garmin Connect phone app (open a run → export the original), or the Activities CSV from the Garmin Connect website (filter Running → Export CSV). A FIT file gives date, start time, distance, moving time (gaps over 15 s count as pauses) and average and maximum HR, but no title. The same activity imported both ways is kept once: runs match by start time to the minute (however it is formatted), or by date and distance within 2% / 0.15 km, and an import merges any stored copies of one run. Track Running distances, which Garmin gives in metres, are converted to km. Imported runs replace manual runs on the same day and keep their RPE and notes. Any run can be deleted (✕); a deleted Garmin run comes back if a later import includes it. RPE is entered only for manual runs and is not shown in the Runs table.

## Submaximal tests

Use 15 minutes easy warm-up and 30 minutes at a repeatable comfortable pace. Import a Garmin FIT or ZIP and select the elapsed-time offset and duration. Press Fill HR, verify pace, date and sensor manually, then save. The app calculates time-weighted mean HR for each half, ignoring gaps longer than 15 seconds, and rejects windows with less than 80% HR coverage in either half. Pauses can still bias results; use an uninterrupted test. Drift = 100 × (second-half HR − first-half HR)/first-half HR. This is not a diagnostic threshold test.

Each test keeps the target pace (defaulting to the previous test's, so it stays fixed for the block) separately from the actual pace of each half, which Fill HR and pace takes from the FIT speed data or you enter by hand. Trends then shows, per test: efficiency (metres per minute per bpm; higher is better), decoupling (the drop in efficiency from the first to the second half, which equals HR drift when pace is steady and corrects for it when it isn't; under 5% is good) and a grade. Comparable: average pace within ±3% of target and halves within ±2%. Use with care: within ±6% / ±4%. Not comparable: further off, or marked unwell / unusual weather. Unverified: no actual pace. Tests graded not comparable or unverified are drawn as hollow points. Picking the date of a saved test (or check-in) loads it for editing; saving replaces it. The parser handles common FIT activity record fields and ZIP stored/deflate entries, not all FIT message types, CRC validation, ZIP64 or arbitrary archives. It does not retain the raw file. Older Android browsers may lack deflate-raw support; use extracted FIT or manual entry instead.

## Local data

IndexedDB is scoped to each browser profile and origin. Localhost and GitHub Pages are separate; Mac and Pixel are separate. Transfer via JSON backup and restore. On Android, Admin → Share backup… opens the share sheet: pick Drive and a folder to keep a copy there. Shared backups are named aerobic-backup-YYYY-MM-DD.txt (Chrome won't share .json files) and Restore accepts them as they are. Restore replaces all current local data. Back up regularly; storage may be removed by browser cleanup. The Record tab holds the daily check-in (energy at 10 am and 3 pm, focus, soreness, sleep), runs (Garmin Connect CSV import or manual entry) and the submaximal test. Trends shows 10 am or 3 pm energy, focus or soreness above daily run distance for the last 3 weeks (step 1 week) or 8 weeks (step 4 weeks). The app also provides test charts, CSV test export, Markdown review (includes full JSON), calendar ICS and JSON backup. No automatic Garmin Connect sync or full activity analysis. Do not publish exported records. Calendar updates are manual reimports and may duplicate entries depending on calendar software.

## Prototype status

JavaScript syntax checked with Node 22. FIT and ZIP decoding checked on four user-provided activity files (not included here); the coverage guard correctly rejected one interrupted sample window. Full UI, service worker, storage and installation have not been tested end-to-end on Android hardware. Use noncritical sample records first and verify backups. No automated coaching, advanced lagged statistics, native Android package or automatic cross-device sync in this version.

## Code layout and tests

`app.js` is the entry point (events, rendering glue). `lib/` holds pure helpers (`util`, `plan`, `state`, `exports`, `runs`, `testmetrics`), the IndexedDB wrapper (`db`) and HTML templates (`views`). `fit.js` is the FIT/ZIP parser. `sw.js` precaches the files listed in its `ASSETS` array and caches nothing else; bump `VERSION` and set `RELEASED` to the release date in `sw.js`, and add any new file to `ASSETS`, whenever you change cached files. The footer and Admin show the installed app version and date (read from the cache name) and the plan version. Run `npm test` (Node 20+, no dependencies) to check the plan schedule, parsing, exports and service-worker caching rules. VT1 heart rate is editable under Admin → Settings and stored locally.
