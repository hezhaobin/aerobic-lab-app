// Check-in scales: 1–5, each step tied to a feeling. 10 am and 3 pm energy share one absolute scale.
//
// Days saved before the switch (no `scale: 5` on the record) hold 0–10 numbers. They are kept as
// entered and shown on 1–5 by proportional rescale, 1 + value × 0.4, so 5 vs 6 stay apart (3 vs 3.4).
// When an old day is re-saved on the new scale, any score left unrated keeps its 0–10 value in `old10`.

export const SCORE_KEYS = ['am', 'pm', 'focus', 'sore'];

const ENERGY = [
  ['Drained', "Can't keep working; you need rest or a nap"],
  ['Low', 'Dragging; tasks feel effortful and you want to stop'],
  ['Flat', 'Getting by, but would like a coffee or a break to stay on task'],
  ['Good', 'Normal working energy; keeping going takes no effort'],
  ['Fresh', 'Eager; could take on hard thinking or a hard workout'],
];

export const SCALES = {
  am: ENERGY,
  pm: ENERGY,
  focus: [
    ['Foggy', "Demanding thinking isn't possible"],
    ['Scattered', "Rereading things; you can't hold a thread"],
    ['Patchy', 'Staying on task takes effort; you keep switching'],
    ['Steady', 'You drift now and then but come back easily'],
    ['Locked in', 'Deep work for an hour or more without drifting'],
  ],
  sore: [
    ['None', 'Nothing to notice'],
    ['Aware', 'Only when you press on the muscle or stretch'],
    ['Mild', 'Noticeable on stairs or first steps; gone once warmed up'],
    ['Moderate', 'Still there during an easy run, or changes how you run'],
    ['Severe', "Walking hurts; you'd skip the run"],
  ],
};

export const rescale10 = v => Math.round((1 + v * 0.4) * 10) / 10;

/**
 * One score of a day's check-in on the 1–5 range, or null when not rated.
 * { v: number on 1–5, word: label for a 1–5 rating, old: original 0–10 value when rescaled }
 */
export function scoreOf(r, key) {
  if (!r) return null;
  if (r.scale === 5) {
    if (r[key] != null) return { v: r[key], word: SCALES[key][r[key] - 1]?.[0] ?? '' };
    const o = r.old10?.[key];
    return o != null ? { v: rescale10(o), old: o } : null;
  }
  return r[key] != null ? { v: rescale10(r[key]), old: r[key] } : null;
}

/** Short text for a score: the word for a 1–5 rating, "6/10" for an old one, — when missing. */
export const scoreText = s => (!s ? '—' : s.old != null ? `${s.old}/10` : s.word);
/** Compact text for narrow tables: the 1–5 number, "6/10" for an old one, — when missing. */
export const scoreShort = s => (!s ? '—' : s.old != null ? `${s.old}/10` : String(s.v));

/** The first date saved on the 1–5 scale, or null. */
export const switchDate = recovery => recovery.filter(r => r.scale === 5).map(r => r.date).sort()[0] ?? null;
