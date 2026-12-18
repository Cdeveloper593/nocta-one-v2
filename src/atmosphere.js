import { clamp, lerp } from './lib/util.js';

/**
 * Everything behind the product that is not type: soft drifting glows, a faint dust field and two thin rings
 * that echo the light on the ear cup. Two canvases, both pointer-transparent:
 *
 *  - aurora: the glows. They are soft, so it draws at about a sixth of the screen and the browser scales it up
 *    (a blur for free, and a few thousand pixels to fill per frame instead of a million). Redrawn at 30 fps.
 *  - fx: the dust, the bokeh and the rings. Crisp, so it draws at the screen's pixel density, capped at 1.5.
 *
 * Under prefers-reduced-motion nothing moves by itself: time is frozen and a frame is only redrawn when the
 * scroll has changed the colours or the screen has changed size.
 */

const TAU = Math.PI * 2;
const AURORA_SCALE = 0.17;
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;
const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** A small seeded generator, so the dust sits in the same places on every load. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Atmosphere {
  constructor(auroraEl, fxEl, { reduced = false, phone = false } = {}) {
    this.reduced = reduced;
    this.w = 1;
    this.h = 1;
    this.aurora = { el: auroraEl, ctx: auroraEl.getContext('2d') };
    this.fx = { el: fxEl, ctx: fxEl.getContext('2d'), dpr: 1 };
    const r = rng(7);
    // Counts are capped: this is atmosphere, not a particle demo.
    this.dust = Array.from({ length: phone ? 22 : 48 }, () => ({ x: r(), y: r(), z: 0.2 + 0.8 * r() ** 1.6, ph: r() * TAU, sp: 0.5 + r() }));
    this.bokeh = Array.from({ length: phone ? 3 : 5 }, (_, i) => ({ x: r(), y: r(), s: 30 + r() * 56, ph: r() * TAU, sp: 0.4 + r() * 0.6, c: i % 2 ? 'b' : 'c' }));
    this.since = 1;
    this.sig = '';
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.aurora.el.width = Math.max(48, Math.round(w * AURORA_SCALE));
    this.aurora.el.height = Math.max(48, Math.round(h * AURORA_SCALE));
    this.fx.dpr = Math.min(dpr, 1.5);
    this.fx.el.width = Math.round(w * this.fx.dpr);
    this.fx.el.height = Math.round(h * this.fx.dpr);
    this.sig = '';
    this.since = 1;
  }

  /**
   * s: { t, dt, ci, scroll, mood: {a,b,c,accent} as rgb, ink, product: {x,y,r}, glow, ringW, dustW, clip }
   * clip is {top, bottom} on phones: the rings never cross the copy block under the product.
   */
  draw(s) {
    this.since += s.dt;
    if (this.reduced) {
      const m = s.mood;
      const sig = [s.ci.toFixed(3), s.product.x | 0, s.product.y | 0, s.product.r | 0, s.ringW.toFixed(2), m.a.map(Math.round), m.b.map(Math.round), m.c.map(Math.round), m.accent.map(Math.round)].join('|');
      if (sig === this.sig) return;
      this.sig = sig;
      this.drawAurora(s);
      this.drawFx(s);
      return;
    }
    if (this.since >= 1 / 30) {
      this.since = 0;
      this.drawAurora(s);
    }
    this.drawFx(s);
  }

  drawAurora(s) {
    const { ctx, el } = this.aurora;
    const { w, h } = this;
    const { t, ci, mood, product, glow } = s;
    const k = el.width / w;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const S = Math.max(w, h * 0.9);

    // A soft ellipse that fades to nothing. Several stops make the falloff smooth rather than a cone.
    const blob = (x, y, rx, ry, rot, col, alpha) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, rgba(col, alpha));
      g.addColorStop(0.3, rgba(col, alpha * 0.7));
      g.addColorStop(0.6, rgba(col, alpha * 0.28));
      g.addColorStop(0.85, rgba(col, alpha * 0.07));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    };

    // The compositions below drift with time and, more slowly, with the chapter, so they never snap.
    const kr = Math.max(product.r * 2.3, h * 0.5);
    blob(product.x, product.y, kr, kr * 0.92, 0, mood.a, 0.62 * glow);
    blob(w * (0.2 + 0.16 * Math.sin(t * 0.05 + ci * 0.9)), h * (0.2 + 0.07 * Math.sin(t * 0.07 + 1 + ci * 0.6)), S * 0.58, S * 0.14, -0.32 + 0.1 * Math.sin(t * 0.04 + ci), mood.b, 0.34 * glow);
    blob(w * (0.8 - 0.14 * Math.sin(t * 0.045 + 2 - ci * 0.8)), h * (0.74 + 0.08 * Math.sin(t * 0.06 + ci * 0.5)), S * 0.52, S * 0.17, 0.28 + 0.08 * Math.sin(t * 0.05), mood.c, 0.36 * glow);
    blob(w * (0.5 + 0.12 * Math.sin(t * 0.03 + ci * 0.4)), h * 1.05, S * 0.7, h * 0.3, 0, mixRgb(mood.a, mood.c, 0.4), 0.3 * glow);
    const orb1 = h * 0.17;
    blob(w * (0.13 + 0.09 * Math.sin(t * 0.09 + 0.8 + ci * 0.5)), h * (0.58 + 0.1 * Math.cos(t * 0.07 + ci * 0.3)), orb1, orb1, 0, mood.c, 0.36 * glow);
    const orb2 = h * 0.13;
    blob(w * (0.9 - 0.07 * Math.sin(t * 0.08 + ci * 0.6)), h * (0.3 + 0.1 * Math.sin(t * 0.06 + 2.2)), orb2, orb2, 0, mood.b, 0.34 * glow);
  }

  drawFx(s) {
    const { ctx, dpr } = this.fx;
    const { w, h } = this;
    const { t, scroll, mood, ink, product, ringW, dustW } = s;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);

    // Two thin rings around the product, each with a short comet riding it, like the light on the cup.
    if (ringW > 0.01 && typeof ctx.createConicGradient === 'function') {
      ctx.save();
      if (s.clip) {
        ctx.beginPath();
        ctx.rect(0, s.clip.top, w, Math.max(0, s.clip.bottom - s.clip.top));
        ctx.clip();
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 1;
      const col = mixRgb(mood.accent, ink, 0.25);
      const rings = [
        { R: product.r * 1.08, sp: 0.16, a: 0.8, ph: 0.6 },
        { R: product.r * 1.34, sp: -0.1, a: 0.5, ph: 3.1 }
      ];
      for (const { R, sp, a, ph } of rings) {
        ctx.strokeStyle = rgba(col, 0.08 * ringW);
        ctx.beginPath();
        ctx.arc(product.x, product.y, R, 0, TAU);
        ctx.stroke();
        const a0 = t * sp + ph;
        const g = ctx.createConicGradient(a0, product.x, product.y);
        const alpha = a * ringW;
        if (sp > 0) {
          g.addColorStop(0, rgba(col, 0));
          g.addColorStop(0.64, rgba(col, 0));
          g.addColorStop(0.985, rgba(col, alpha));
          g.addColorStop(1, rgba(col, 0));
        } else {
          g.addColorStop(0, rgba(col, 0));
          g.addColorStop(0.015, rgba(col, alpha));
          g.addColorStop(0.36, rgba(col, 0));
          g.addColorStop(1, rgba(col, 0));
        }
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(product.x, product.y, R, 0, TAU);
        ctx.stroke();
        // The head of the comet.
        const ang = a0 + TAU * (sp > 0 ? 0.985 : 0.015);
        const hx = product.x + Math.cos(ang) * R;
        const hy = product.y + Math.sin(ang) * R;
        const halo = ctx.createRadialGradient(hx, hy, 0, hx, hy, 7);
        halo.addColorStop(0, rgba(col, 0.55 * alpha));
        halo.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(hx, hy, 7, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // Keep the rings off the copy: on a wide screen the copy sits to the left of the product, so the left side of the
    // rings fades out. (Phones clip to the space above the copy instead.)
    if (ringW > 0.01 && !s.clip && typeof ctx.createConicGradient === 'function') {
      const k = Math.PI / 180;
      const e = ctx.createConicGradient(105 * k, product.x, product.y);
      e.addColorStop(0, 'rgba(0,0,0,0)');
      e.addColorStop(30 / 360, 'rgba(0,0,0,1)');
      e.addColorStop(120 / 360, 'rgba(0,0,0,1)');
      e.addColorStop(150 / 360, 'rgba(0,0,0,0)');
      e.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = e;
      ctx.fillRect(0, 0, w, h);
    }

    // Out-of-focus discs, far behind everything. Added to the light, never over it.
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.bokeh) {
      const x = (((b.x + Math.sin(t * 0.03 * b.sp + b.ph) * 0.05) % 1) + 1) % 1 * w;
      const y = (((b.y - t * 0.0016 * b.sp - scroll * 0.07 * b.sp) % 1) + 1) % 1 * h;
      const r = b.s * (0.9 + 0.1 * Math.sin(t * 0.2 * b.sp + b.ph));
      const col = mood[b.c];
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(col, 0.04 * dustW));
      g.addColorStop(0.8, rgba(col, 0.08 * dustW));
      g.addColorStop(0.94, rgba(col, 0.1 * dustW));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }

    // Dust: tiny, slow, a few brighter ones in front. Each drifts up and sideways, and the near ones follow the scroll.
    ctx.globalCompositeOperation = 'source-over';
    const dc = mixRgb(ink, mood.b, 0.4);
    for (const p of this.dust) {
      const yy = (((p.y - t * 0.0035 * p.z - scroll * 0.18 * p.z) % 1) + 1) % 1;
      const xx = p.x + Math.sin(t * 0.12 * p.sp + p.ph) * 0.008;
      const tw = 0.6 + 0.4 * Math.sin(t * 0.9 * p.sp + p.ph);
      const edge = Math.min(1, yy / 0.08, (1 - yy) / 0.08);
      const a = (0.1 + 0.42 * p.z) * tw * edge * dustW;
      if (a < 0.01) continue;
      ctx.fillStyle = rgba(dc, a);
      ctx.beginPath();
      ctx.arc(xx * w, yy * h, 0.5 + 1.2 * p.z, 0, TAU);
      ctx.fill();
    }
  }
}

export const weightAt = (table, ci) => {
  const i = clamp(Math.floor(ci), 0, table.length - 1);
  return lerp(table[i], table[Math.min(i + 1, table.length - 1)], clamp(ci - i));
};
