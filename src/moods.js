import { token, rgb } from './lib/util.js';
import { parseOklch, rgbToLab, mixLab } from './lib/color.js';

/**
 * The colour story. Each chapter has a mood: a ground, three glows (a, b, c), an accent tint and a display
 * colour for the giant word. They live as oklch() tokens in tokens.css, are read once here, and blend in
 * OKLab as the scroll hands over from one chapter to the next. Chapter 4 takes its mood from the finish that
 * is selected, and the finish also leans on the key glow of every other chapter.
 */

const KEYS = ['ground', 'a', 'b', 'c', 'accent', 'display'];
const lab = (name) => parseOklch(token(name)) || rgbToLab(rgb(token(name)));

/** Readers for the tokens. finishIds: the finish names in the order the picker lists them. */
export function readMoods(finishIds) {
  const chapter = (i) => Object.fromEntries(KEYS.map((k) => [k, lab(`--m${i}-${k}`)]));
  const finish = (id) => Object.fromEntries(KEYS.map((k) => [k, lab(k === 'ground' ? `--${id}-ground` : `--mf-${id}-${k}`)]));
  return {
    // Chapter 4 has no mood of its own: it is whichever finish is chosen.
    chapters: [chapter(0), chapter(1), chapter(2), chapter(3), null, chapter(5)],
    finishes: finishIds.map(finish)
  };
}

export const mixMood = (a, b, t) => Object.fromEntries(KEYS.map((k) => [k, mixLab(a[k], b[k], t)]));

/** The mood at chapter position ci. fin is the (already smoothed) mood of the selected finish. */
export function moodAt(moods, ci, fin) {
  const n = moods.chapters.length;
  const i = Math.min(Math.floor(ci), n - 1);
  const f = ci - i;
  // The finish shows a little in every chapter's key glow, and in full in the finishes chapter.
  const get = (j) => {
    if (j === 4) return fin;
    const m = moods.chapters[j];
    return { ...m, a: mixLab(m.a, fin.a, 0.3) };
  };
  const a = get(i);
  return f === 0 || i === n - 1 ? a : mixMood(a, get(i + 1), f);
}
