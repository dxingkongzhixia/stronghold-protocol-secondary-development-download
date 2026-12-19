// public/js/ui/shopChibi.js — the official shop fold mascot drawn over the money column (收起 button).
// The client prefab panel_shop_main mounts `fold_mask_spine` (Spine skeleton `trap_1096_acshopup`, Idle loop,
// timeScale .5). Its JSON skeleton, atlas and page picture come straight from the ac_n_initial variant bundle
// (ui/autochess/autochessvariantskin/[uc]ac_n_initial) and live under public/assets/local/ui/shop/trap_1096_acshopup/.
// PIXI + pixi-spine 4 load on demand like ui/themeCharacter.js; the .json skeleton goes through PIXI.Assets, whose
// pixi-spine loader reads the sibling .atlas + page PNG and version-dispatches the 3.8 parser. Any failure (no WebGL,
// missing files) mounts nothing and the PNG/CSS shop bar stays usable. The canvas is pointer-events:none, below the 收起 button.
// PIXI.Assets keeps the tiny skeleton/texture cached across collapse/expand; each mount only builds a Spine instance.

import { ensurePixi } from '../render/app/pixi.js';

const SKEL = '/assets/local/ui/shop/trap_1096_acshopup/trap_1096_acshopup.json';

/** Load the Spine data once (PIXI.Assets caches it; a failed load is retried on the next mount). */
async function loadSpine(P) {
  const res = await P.Assets.load(SKEL);
  const data = res && (res.spineData || res);
  if (!data || !Array.isArray(data.animations) || !data.animations.length) throw new Error('shop chibi: bad spine data');
  return data;
}

/**
 * Mount the official shop chibi inside `host` and play its Idle clip on a loop.
 * @param {Element|null} host
 * @param {{ idle?: string }} [opts]
 * @returns {{ ready: Promise<void>, destroy: () => void }}
 */
export function mountShopChibi(host, opts = {}) {
  const noop = { ready: Promise.resolve(), destroy() {} };
  if (typeof document === 'undefined' || !host) return noop;
  let dead = false;
  let live = null;

  const ready = (async () => {
    try {
      const P = await ensurePixi();
      if (dead) return;
      const data = await loadSpine(P);
      if (dead) return;
      const spine = new P.spine.Spine(data);
      const app = new P.Application({
        backgroundAlpha: 0, antialias: true, autoDensity: true, resizeTo: host,
        resolution: Math.min(2, globalThis.devicePixelRatio || 1),
      });
      app.view.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
      app.view.setAttribute('aria-hidden', 'true');
      host.appendChild(app.view);
      app.stage.addChild(spine);

      // Place the skeleton exactly like panel_shop_main.prefab: child `spine` has scale .45, anchored top-left
      // of the 174x196 fold_mask_spine box at (118.8, -224.2) with pivot bottom-centre, and initialFlipX=1
      // (paper on the left, fist on the right). The host is 174 wide and 224 tall (1.74rem x 2.24rem) so the
      // bottom 28px of the skeleton sits below the host box and is clipped by the money column (.funds),
      // matching the live client where the legs run off the bottom edge of the panel.
      const box = spine.getLocalBounds();
      const bw = Math.max(1, Number(box.width) || 398.5);
      const bh = Math.max(1, Number(box.height) || 402);
      const flipX = opts.flipX !== false;
      const fit = () => {
        const w = host.clientWidth || 174;
        const h = host.clientHeight || 224;
        const u = w / 174; // prefab pixels -> host layout pixels
        // live 184422 capture: the skeleton sits ~1.11x the raw prefab .45 scale, left of centre by ~22px,
        // and its legs are clipped by the money column bottom (prefab box y 224.2 -> 234.2 design px).
        const s = 0.48 * u;
        if (flipX) {
          spine.scale.set(-s, s);
          spine.x = 96.7 * u + s * (box.x + bw / 2);
        } else {
          spine.scale.set(s);
          spine.x = 96.7 * u - s * (box.x + bw / 2);
        }
        spine.y = 234.2 * u - s * (box.y + bh);
      };
      fit();
      const want = opts.idle || 'Idle';
      const anim = spine.spineData.findAnimation(want) || spine.spineData.animations.find((a) => /^idle$/i.test(a.name)) || spine.spineData.animations[0];
      if (anim) spine.state.setAnimation(0, anim.name, true);
      try { spine.state.timeScale = 0.5; } catch { /* prefab fold_mask_spine timeScale .5 */ }

      const onResize = () => {
        if (dead) return;
        try { app.renderer.resize(host.clientWidth || 174, host.clientHeight || 196); fit(); } catch { /* ignore */ }
      };
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
      if (ro) { try { ro.observe(host); } catch { /* ignore */ } }
      globalThis.addEventListener?.('resize', onResize);
      live = { app, spine, ro, onResize };
      document.documentElement.dataset.shopChibi = 'spine';
    } catch {
      /* keep the static PNG shop bar when PIXI / Spine cannot load */
    }
  })();

  return {
    ready,
    destroy() {
      dead = true;
      if (typeof document !== 'undefined' && document.documentElement.dataset.shopChibi === 'spine') delete document.documentElement.dataset.shopChibi;
      if (!live) return;
      const { app, spine, ro, onResize } = live;
      live = null;
      try { ro?.disconnect(); } catch { /* ignore */ }
      try { globalThis.removeEventListener?.('resize', onResize); } catch { /* ignore */ }
      try { spine?.destroy?.({ children: true }); } catch { /* ignore */ }
      try { app?.destroy?.(true, { children: true, texture: false, baseTexture: false }); } catch { /* ignore */ }
      try { app?.view?.remove(); } catch { /* ignore */ }
    },
  };
}
