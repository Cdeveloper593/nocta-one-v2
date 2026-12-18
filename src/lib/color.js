/* OKLab helpers. The chapter moods are written as oklch() tokens and blended here, so a hand-over
   between two hues (blue into violet, teal into amber) stays clean instead of going through grey. */

import { lerp } from './util.js';

const TO_RAD = Math.PI / 180;

/** "oklch(48% 0.19 262)" to [L, a, b], or null when it is not an oklch() string. */
export function parseOklch(str) {
  const m = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i.exec(str || '');
  if (!m) return null;
  const L = parseFloat(m[1]) / (m[2] ? 100 : 1);
  const C = parseFloat(m[3]);
  const h = parseFloat(m[4]) * TO_RAD;
  return [L, C * Math.cos(h), C * Math.sin(h)];
}

const encode = (x) => {
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, v * 255));
};
const decode = (v) => {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
};

/** [L, a, b] to [r, g, b] in sRGB 0..255 (clipped to the gamut). */
export function labToRgb([L, a, b]) {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  return [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  ];
}

/** [r, g, b] in sRGB 0..255 to [L, a, b]. */
export function rgbToLab([r, g, b]) {
  const R = decode(r);
  const G = decode(g);
  const B = decode(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

export const mixLab = (x, y, t) => [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)];
