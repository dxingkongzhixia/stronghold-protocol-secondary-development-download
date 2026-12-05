// public/js/ui/bandAim.js — the drag aim shared by the 规程 band skill (ui/bandSkill.js): the official chevron arrow
// from the skill button to the pointer, and the point-in-tile test used to resolve a dragged map tile. Pure helpers;
// the caller owns the DOM layer and the board highlights.
import { localAsset } from '../data.js';

/** CSS px between two chevrons of the aiming arrow. */
export const AIM_STEP = 26;

/**
 * The aiming arrow's chevrons: a quadratic curve from the button's centre (sx, sy) to the pointer (tx, ty), bowed
 * up-screen by a fifth of its length (at most 160 px); one chevron every AIM_STEP px, the last at the pointer, each
 * turned along the curve (`a`, radians, 0 = pointing right). [] for a pointer on the button.
 * @returns {{ x: number, y: number, a: number }[]}
 */
export function aimPath(sx, sy, tx, ty, step = AIM_STEP) {
  const dx = tx - sx, dy = ty - sy, len = Math.hypot(dx, dy);
  if (!(len > 8)) return [];
  const bow = Math.min(160, len * 0.2);
  let nx = -dy / len, ny = dx / len;
  if (ny > 0) { nx = -nx; ny = -ny; }
  const cx = (sx + tx) / 2 + nx * bow, cy = (sy + ty) / 2 + ny * bow;
  const n = Math.max(2, Math.round(len / step));
  const out = [];
  for (let i = 1; i <= n; i++) {
    const k = i / n, u = 1 - k;
    out.push({
      x: u * u * sx + 2 * u * k * cx + k * k * tx,
      y: u * u * sy + 2 * u * k * cy + k * k * ty,
      a: Math.atan2(2 * u * (cy - sy) + 2 * k * (ty - cy), 2 * u * (cx - sx) + 2 * k * (tx - cx)),
    });
  }
  return out;
}

/** A fixed full-screen layer holding the arrow's chevrons; the official drag piece when the client has it. */
export function aimLayer() {
  const el = document.createElement('div');
  el.className = 'cmd-aim';
  el.setAttribute('aria-hidden', 'true');
  const url = localAsset('ui/battle', 'fx_arrow');
  if (url) el.style.setProperty('--cmd-aim-art', `url("${url}")`);
  else el.classList.add('is-plain');
  document.body.appendChild(el);
  return el;
}

/** Draw (or hide) one curve on the layer; `on` = over a valid target (orange). */
export function drawAim(el, from, to, on) {
  const pts = aimPath(from.x, from.y, to.x, to.y);
  while (el.childElementCount < pts.length) el.appendChild(document.createElement('i'));
  while (el.childElementCount > pts.length) el.lastElementChild.remove();
  pts.forEach((p, i) => {
    const c = /** @type {HTMLElement} */ (el.children[i]);
    c.className = i === pts.length - 1 ? 'cmd-aim__c is-tip' : 'cmd-aim__c';
    c.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${(p.a + Math.PI / 2).toFixed(3)}rad)`;
  });
  el.classList.toggle('is-on', !!on);
}

/** Ray-cast point in a polygon (`[[x,y] × 4]`, the tile's screen corners). */
export function insidePoly(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[i], [c, d] = poly[j];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) hit = !hit;
  }
  return hit;
}
