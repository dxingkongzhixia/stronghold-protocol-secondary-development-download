// Browser/Worker engine loader. Workers receive data and never fetch it (DESIGN §32.11).
export const SIM_DATA_FILES = Object.freeze(['chess', 'enemies', 'tokens', 'stages', 'waves', 'bonds', 'items', 'garrisons', 'bands', 'effects', 'backups']);

function deepFreeze(root) {
  const stack = [root];
  while (stack.length) {
    const o = stack.pop();
    if (o === null || typeof o !== 'object' || Object.isFrozen(o)) continue;
    Object.freeze(o);
    for (const v of Object.values(o)) if (v !== null && typeof v === 'object') stack.push(v);
  }
  return root;
}

/**
 * Browser sim loader: the /sim/ modules + the data files (own frozen copies — the server's data is frozen too, so a
 * content bug that writes into a record fails identically on both sides). `raw` is that frozen data: the rehearsal
 * worker (battle/rehearsal.js) is handed the page's official copy once instead of fetching the files again. `data`
 * (DESIGN §32.6): the files of a room's content set the page checked (public/js/content.js) instead of fetching
 * /data/; `cs` names what was loaded; `bounds` its official-bounds snapshot (installSimBounds). `reuse(name)`: a file
 * of the original content the page already parsed (public/js/data.js `getRaw` — the match UI has ten of the eleven),
 * adopted instead of fetched and parsed again. `reuseOwner()` says what the page's store holds right now (data.js
 * `contentId`: null = the original): files are adopted only while it is null, so a content set that is already in the
 * store, or adopted while this load is in flight, is never handed to a simulation of the original content — the loader
 * fetches instead, exactly as before.
 */
let loadedScripts = false, loadedTraits = false, traitInstaller = null;
export async function loadBrowserSim({ base = '/sim/', dataBase = '/data/', fetchFn = (...a) => globalThis.fetch(...a), data = null, cs = null, bounds = null, version = null,
  scripts = [], keel = null, hashInput = null, nativeVerified = false, deferScripts = false, traitRuntimeVerified = null, reuse = null,
  reuseOwner = null } = {}) {
  // The page's store holds the original content only while `reuseOwner()` returns null: a room's content set may
  // already be in it when a vanilla simulation starts, or be adopted while this load is in flight (content.js).
  // `original()` is checked around every retrieval, so either case falls back to fetching — the behaviour before reuse.
  const original = reuse && reuseOwner ? () => reuseOwner() === null : null;
  const [spec, simdata, support] = await Promise.all([
    import(`${base}spec.js`), import(`${base}simdata.js`), import(`${base}content/support/index.js`),
  ]);
  const fetchOnce = async (n) => {
    try {
      const res = await fetchFn(`${dataBase}${n}.json`, { cache: 'no-cache' });
      return res && res.ok ? await res.json() : null;
    } catch { return null; }
  };
  // (a content set's data: structured copies, frozen below like downloaded files)
  const files = data ? SIM_DATA_FILES.map((n) => (data[n] && typeof data[n] === 'object' ? structuredClone(data[n]) : null))
    : await Promise.all(SIM_DATA_FILES.map(async (n) => {
      // `reuse(n)`: a file the page already parsed (public/js/data.js — the match UI loads ten of these eleven on
      // entering a room), adopted as it is instead of fetched and parsed a second time: one object graph per page
      // instead of two (about 8 MiB of heap and a 5 MB parse at the first battle). The adopted copies are the page's own
      // objects; the `deepFreeze` below is what keeps the sim's guarantee (a content bug that writes into a record fails
      // here too). Checked before and after the retrieval: the store can change hands while the load is in flight, or
      // during the retrieval itself — an object from a content set is thrown away and the file fetched instead.
      let local = reuse && (!original || original()) ? reuse(n) : null;
      if (local && original && !original()) local = null;
      if (local && typeof local === 'object') return local;
      return (await fetchOnce(n)) ?? fetchOnce(n);
    }));
  // a battle simulated without part of the data would still produce a plausible result the server accepts: never run
  // one — the loader fails (the next b.start retries it; meanwhile the server's deadline takes the field over)
  const missing = SIM_DATA_FILES.filter((n, i) => !files[i] || typeof files[i] !== 'object');
  if (missing.length) throw new Error(`simulation data unavailable: ${missing.join(', ')}`);
  const raw = {};
  SIM_DATA_FILES.forEach((n, i) => { raw[n] = deepFreeze(files[i]); });
  // `config` is not one of the sim's own files, but the content modules detect another official version's build by
  // `config.version` (shared/versions.js isVersionData) — and act3 reuses chess ids for other operators, so without
  // that flag every BROWSER battle of 规程 resolved the default version's tier kit (灰喉 ran 普罗旺斯's passive kit,
  // 陨星 ran 深靛's charge kit: wrong skills, wrong skill windows, so the official skill/attack effects never played).
  // A room's content set carries its config among the checked values; the default page's /data/config.json has no
  // `version`, which keeps the default content exactly as before.
  // A content set's `contentFor` carries the version id beside its values (public/js/content.js), while the checked
  // values themselves may not list `config.json`: keep the flag from either. (The sandbox passes the full config, a
  // real version room only needs the id — the sim's version detection reads no other field.)
  const vid = (data && typeof data.version === 'string' && data.version) || (typeof version === 'string' && version ? version : null);
  const config = data && typeof data.config === 'object' ? structuredClone(data.config)
    : (vid ? { version: { id: vid } } : await fetchOnce('config'));
  if (config && typeof config === 'object') raw.config = deepFreeze(config);
  simdata.setSimData(raw);
  if (typeof support.setGameData === 'function') support.setGameData(null); // re-read through the injected data
  await installSimBounds(base, raw, data ? bounds : undefined);
  let extensions = null;
  if (!deferScripts && scripts.length) {
    const sdkUrl = /^file:/i.test(base) ? new URL('../../shared/plugins/sdk.js',base).href : new URL('/shared/plugins/sdk.js',globalThis.location.href).href;
    const {loadScripts} = await import(new URL('scriptLoad.js',sdkUrl).href);
    const loaded = await loadScripts(scripts,{hashInput,sdkUrl,extensionsUrl:base+'content/extensions.js',cs,nativeVerified});
    extensions = loaded?.registry ?? null;
  } else if (loadedScripts) (await import(base+'content/extensions.js')).resetExtensions();
  if (Object.values(raw.garrisons ?? {}).some(g => g.operatorTrait) || loadedTraits) {
    if (/^file:/i.test(base)) {
      const { installServerOperatorTraits } = await import(new URL('../../../server/plugins/operatorTraits.js', import.meta.url).href);
      await installServerOperatorTraits(raw, base);
    } else {
      const expected = traitRuntimeHash(raw);
      if (expected && traitRuntimeVerified !== expected) {
        if (deferScripts) throw new Error('operator trait runtime was not checked by the page');
        await checkOperatorTraitRuntime(raw, fetchFn);
      }
      if (!expected && traitInstaller) await traitInstaller(raw, base);
      else {
        const { installOperatorTraits } = await import(new URL('./operatorTraits.js?v=' + expected, import.meta.url).href);
        if (traitInstaller && traitInstaller !== installOperatorTraits) await traitInstaller({}, base);
        await installOperatorTraits(raw, base);
        traitInstaller = installOperatorTraits;
      }
    }
    loadedTraits = Object.values(raw.garrisons ?? {}).some(g => g.operatorTrait);
  }
  loadedScripts = !deferScripts && scripts.length > 0;
  // Native Keel modules a room's content set carried (already checked against its cs by content.js): compile the exact
  // sources in SES (keelSandbox.js), then attach the Keel runtime to each battle with the battle's own seed. No room
  // module is imported into this page or Worker as host code.
  let keelAttach = null;
  if (keel?.plugins?.length) {
    const [{ createRng, deriveSeed }, { attachBattleKeel }, { loadKeelPlugins }] = await Promise.all([
      import(`${base}rng.js`), import('./keelAttach.js'), import('./keelSandbox.js'),
    ]);
    const plugins = await loadKeelPlugins(keel.plugins, { base });
    keelAttach = (battle) => {
      for (const p of plugins) attachBattleKeel(battle, { ...p, seed: battle.seed, rng: createRng, deriveSeed });
    };
  }
  const ds = new simdata.DataSource(raw, null);
  if (extensions) ds.extensions = extensions;
  return { spec, ds, cs, raw, ...(extensions ? { extensions } : {}), ...(keelAttach ? { keel: { attach: keelAttach } } : {}) };
}

/**
 * The official-bounds table of the engine's plugin caps (shared/plugins/officialBounds.js, DESIGN §32.5): the original
 * content's page scans the data it loaded (no request); a room's content set installs the snapshot its index lists
 * (public/js/content.js loads and checks it beside the data files) — the one the server validated against and its match
 * host installs too, so both simulate a modded battle with the same caps. A content set without one runs on the floor,
 * never on a scan of its own tables (a bomb would raise its own cap). `bounds` undefined: the original content.
 * @param {string} base @param {Record<string, any>} raw @param {any} [bounds]
 */
async function installSimBounds(base, raw, bounds) {
  let boundsMod;
  try {
    const spec = /^https?:|^file:/i.test(String(base))
      ? new URL('../../shared/plugins/officialBounds.js', base).href
      : '/shared/plugins/officialBounds.js';
    boundsMod = await import(spec);
  } catch { return; }
  if (bounds === undefined) boundsMod.rememberOfficialBounds(raw);
  else boundsMod.installOfficialBounds(bounds && bounds.v === 1 ? bounds : null);
}


function traitRuntimeHash(raw) {
  const hashes = Object.values(raw.garrisons ?? {}).filter(g => g.operatorTrait).map(g => g.operatorTrait.runtime);
  if (!hashes.length) return null;
  if (hashes.some(h => typeof h !== 'string' || !/^[a-f0-9]{64}$/.test(h) || h !== hashes[0])) throw new Error('operator trait runtime pins differ');
  return hashes[0];
}
/** Verify on the page; the simulation Worker's connect-src remains none. */
export async function checkOperatorTraitRuntime(raw, fetchFn = (...args) => globalThis.fetch(...args)) {
  const expected = traitRuntimeHash(raw);
  if (!expected) return null;
  const source = await fetchFn(new URL('./operatorTraits.js?v=' + expected, import.meta.url).href, { cache: 'no-cache' });
  if (!source?.ok) throw new Error('operator trait runtime unavailable');
  const { sha256Hex } = await import('../../../shared/sha256.js');
  if (sha256Hex(new Uint8Array(await source.arrayBuffer())) !== expected) throw new Error('operator trait runtime hash mismatch');
  return expected;
}
