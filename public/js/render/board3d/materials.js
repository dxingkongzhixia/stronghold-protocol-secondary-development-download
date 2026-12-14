// render/board3d/materials.js — three.js materials of the official board scene (DESIGN §15). THREE is injected
// (the renderer loads /vendor/three.module.js; Node tests pass the npm package).
//
//   MT_autochess        → MeshStandardMaterial: albedo TX_autochessi_D (sRGB), normal TX_autochessi_N (BC5 / DXT5nm →
//                         RGB, tools/local-extract DERIVED), roughness 1 − smoothness of TX_autochessi_M (DERIVED), metal 0,
//                         emission TX_autochessi_E (_EmissionColor white), vertex colours = baked AO / tints
//   MT_autochess_common → device plates of TX_autochessi_common_D, alpha test 0.408, emission _E × 0.559
//   MT_autochessi_BG    → unlit TX_autochessi_BG × 0.713 (Torappu/Unlit/Texture, _Color)
//   MT_wind_device      → unlit TX_wind_device (the blower mesh)
//   [opt]start_end_add / _ab → the gate / objective boxes: Torappu/Particles/Additive (2 · tint · tex) / AlphaBlend
//   the materials of an official battlefield scene (load.js loadScenePack) → sceneMaterial / sceneWaterMaterial:
//                         albedo × _Color (blended with _Color2 by the vertex colour), the lightmap, the key light with
//                         the material's normal map (DERIVED RGB), a roughness sheen and its emission
// Every lit material gets the "focus" spotlight: fragments outside the camera's field rect fade towards `dim`
// (a soft world-space falloff), so the active field reads like the original's lit board without re-building
// geometry when the camera moves.

import { ORIGINIUM } from '../style.js';

/** Shared focus uniforms (one object for every lit material). */
export function focusUniforms(THREE) {
  return {
    uFocus: { value: new THREE.Vector4(0, 9, 10, 12) },  // x0, y0, x1, y1 (world)
    uFocusDim: { value: 0.72 },
    uFocusSoft: { value: 2.2 },
    // glossy "arena light" sheen: smooth surfaces (glass hatches, steel, plate centres; smoothness from TX_…_M) pick
    // up a bright reflection like the official baked reflections — added as sheen · smoothness²
    uSheen: { value: new THREE.Color(0.4, 0.45, 0.52) },
  };
}

/** Inject the focus falloff into a built-in material (onBeforeCompile). */
export function addFocus(material, uniforms) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (typeof prev === 'function') prev(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFocusWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFocusWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      // tinted (dark) blocks glow less: emission follows the vertex tint
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#if defined( USE_COLOR )\n  { float ek = (vColor.r + vColor.g + vColor.b) / 3.0; totalEmissiveRadiance *= ek * ek; }\n#endif')
      .replace('#include <common>', '#include <common>\nvarying vec3 vFocusWorld;\nuniform vec4 uFocus;\nuniform float uFocusDim;\nuniform float uFocusSoft;\nuniform vec3 uSheen;')
      .replace('#include <opaque_fragment>', [
        '#ifdef USE_ROUGHNESSMAP',
        '  { float sm = clamp(1.0 - texelRoughness.g, 0.0, 1.0); float tintk = 1.0;',
        '    #if defined( USE_COLOR )',
        '      tintk = (vColor.r + vColor.g + vColor.b) / 3.0; tintk *= tintk;',
        '    #endif',
        '    outgoingLight += uSheen * sm * sm * tintk * diffuseColor.a; }',
        '#endif',
        '{',
        '  vec2 fq = vFocusWorld.xy;',
        '  vec2 fd = max(vec2(0.0), max(uFocus.xy - fq, fq - uFocus.zw));',
        '  float fm = 1.0 - smoothstep(0.0, uFocusSoft, length(fd));',
        '  outgoingLight *= mix(uFocusDim, 1.0, fm);',
        '}',
        '#include <opaque_fragment>',
      ].join('\n'));
  };
  material.customProgramCacheKey = () => 'sp-focus';
  return material;
}

/** Texture from a loaded image (sRGB colour maps; linear data maps), mipmapped, anisotropic. */
export function makeTexture(THREE, image, { srgb = true, aniso = 1, repeat = false, flipY = true } = {}) {
  if (!image) return null;
  const t = new THREE.Texture(image);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.max(1, aniso | 0);
  t.flipY = flipY;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** MT_autochess (see header). `tex` = { D, N?, R?, E? } textures. */
export function boardMaterial(THREE, tex, focus, opts = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: tex.D, vertexColors: true,
    normalMap: tex.N || null,
    roughnessMap: tex.R || null, roughness: tex.R ? (opts.roughness ?? 0.78) : 0.78, metalness: 0,
    emissiveMap: tex.E || null, emissive: tex.E ? new THREE.Color(1, 1, 1) : new THREE.Color(0, 0, 0),
    emissiveIntensity: opts.emissive ?? 1,
  });
  if (tex.N) m.normalScale = new THREE.Vector2(opts.normalScale ?? 1, opts.normalScale ?? 1);
  return addFocus(m, focus);
}

/**
 * The enemy preview pen's glass hatches (official look: glossy panes in a hazard frame reflecting a cloudy sky, not the
 * stripes under the glass): MT_autochess with the hatch's pane (the inner square of every tile, tile-local so the
 * random rotation does not matter; the hazard frame and the plate rim stay as they are) re-shaded as sky-lit glass: a
 * soft cloud reflection (T_noise_clouds_01 in world space), a faint trace of the pattern below, low roughness for the
 * key light's glint. Same UVs / atlas as the board.
 */
export function glassMaterial(THREE, tex, focus, opts = {}) {
  const m = boardMaterial(THREE, tex, focus, opts);
  const prev = m.onBeforeCompile;
  const uniforms = {
    uCloud: { value: tex.noise || null },
    uSkyLow: { value: new THREE.Color(0.4, 0.47, 0.54) },
    uSkyHigh: { value: new THREE.Color(0.72, 0.77, 0.82) },
  };
  m.userData.glass = uniforms;
  m.onBeforeCompile = (shader, renderer) => {
    if (typeof prev === 'function') prev(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uCloud;\nuniform vec3 uSkyLow;\nuniform vec3 uSkyHigh;')
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        '{',
        // the pane: the inner square of the hatch (tile-local, any rotation), inside the hazard frame
        '  vec2 gq = abs(fract(vFocusWorld.xy + 0.5) - 0.5);',
        '  float glassK = 1.0 - smoothstep(0.355, 0.375, max(gq.x, gq.y));',
        '    float cl = texture2D(uCloud, vFocusWorld.xy * 0.06 + vec2(0.13, 0.41), 3.0).r * 0.7 + texture2D(uCloud, vFocusWorld.xy * 0.17, 2.0).r * 0.3;',
        '    vec3 sky = mix(uSkyLow, uSkyHigh, smoothstep(0.2, 0.8, cl));',
        '    vec3 under = diffuseColor.rgb;',
        '    diffuseColor.rgb = mix(under, sky + (under - vec3(0.35)) * 0.08, glassK);',
        '  roughnessFactor = mix(roughnessFactor, 0.22, glassK);',
        '  #ifdef USE_ROUGHNESSMAP',
        '    texelRoughness.g = mix(texelRoughness.g, 0.4, glassK);',   // the sheen (addFocus) sees an even pane
        '  #endif',
        '}',
      ].join('\n'));
  };
  m.customProgramCacheKey = () => 'sp-glass';
  return m;
}

/** MT_autochess_common: alpha-tested device plates (drawn slightly above the tops). */
export function decalMaterial(THREE, tex, focus) {
  const m = new THREE.MeshStandardMaterial({
    map: tex.common, alphaTest: 0.408, roughness: 0.7, metalness: 0,
    emissiveMap: tex.commonE || null, emissive: tex.commonE ? new THREE.Color(0.559, 0.559, 0.559) : new THREE.Color(0, 0, 0),
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  return addFocus(m, focus);
}

/** Orange tubular fence railings. */
export function pipeMaterial(THREE, focus) {
  return addFocus(new THREE.MeshStandardMaterial({ color: 0xf0922b, roughness: 0.42, metalness: 0.35 }), focus);
}

/** Unlit textured material (Torappu/Unlit/Texture): background plane, wind device. */
export function unlitMaterial(THREE, map, color = 0xffffff, opts = {}) {
  return new THREE.MeshBasicMaterial({ map, color, fog: opts.fog ?? true, side: opts.side ?? THREE.FrontSide });
}

/**
 * Gate / objective box material, after the client's Torappu/Particles/Additive and /AlphaBlend (GLES source in
 * [uc]shaders.ab): colour = 2 · vertex colour · _TintColor · tex, alpha clamped to [0, 1]; Additive blends SrcAlpha One,
 * AlphaBlend SrcAlpha OneMinusSrcAlpha. The client renders in gamma space, so this works on the texture's stored
 * (display) values: `map` must be a non-sRGB texture, and the result is written without a colour-space conversion.
 * `tint` = _TintColor.rgb, `uniforms.uAlpha` = _TintColor.a (animated by the box's clip). The box meshes carry no
 * vertex colours.
 * [ASSUMED] a mesh without vertex colours reads them as white (1, 1, 1, 1).
 */
export function gateMaterial(THREE, map, { additive = true, tint = [1, 1, 1] } = {}) {
  const uniforms = { map: { value: map }, uTint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) }, uAlpha: { value: 1 }, uFlash: { value: new THREE.Color(0, 0, 0) } };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: [
      'varying vec2 vUv;',
      '#include <common>',
      '#include <fog_pars_vertex>',
      'void main() {',
      '  vUv = uv;',
      '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mvPosition;',
      '  #include <fog_vertex>',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D map;',
      'uniform vec3 uTint;',
      'uniform float uAlpha;',
      'uniform vec3 uFlash;',
      'varying vec2 vUv;',
      '#include <common>',
      '#include <fog_pars_fragment>',
      'void main() {',
      '  vec4 t = texture2D(map, vUv);',
      '  vec3 c = 2.0 * uTint * t.rgb;',
      '  float a = clamp(2.0 * uAlpha * t.a, 0.0, 1.0);',
      '  c = mix(c, uFlash * max(max(t.r, t.g), t.b) * 1.6, clamp(length(uFlash), 0.0, 1.0));',
      additive ? '  gl_FragColor = vec4(c * a, 1.0);' : '  gl_FragColor = vec4(c, a);',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
  m.userData.additive = additive;
  return m;
}

/** Additive emissive strips (the cyan field edge); `map` = a dash pattern (alpha). */
export function glowMaterial(THREE, map, color = 0x39d6ff) {
  return new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
}

// ---- animated special terrain (ShaderMaterials, own cheap lighting) -------------------------------------------

const TERRAIN_VERT = [
  'varying vec2 vUv;',
  'varying vec3 vWorld;',
  '#include <common>',
  'void main() {',
  '  vUv = uv;',
  '  vec4 w = modelMatrix * vec4(position, 1.0);',
  '  vWorld = w.xyz;',
  '  gl_Position = projectionMatrix * viewMatrix * w;',
  '}',
].join('\n');

const FOCUS_GLSL = [
  'uniform vec4 uFocus; uniform float uFocusDim; uniform float uFocusSoft;',
  'float focusMask(vec2 q) { vec2 d = max(vec2(0.0), max(uFocus.xy - q, q - uFocus.zw)); return mix(uFocusDim, 1.0, 1.0 - smoothstep(0.0, uFocusSoft, length(d))); }',
].join('\n');

/**
 * The per-map water parameters as plain values (upstream `waterParams`' idea): `colors._WaterSpeed` [x, y] drives the two
 * normal-map layers; `floats._CausticsSpeed` / `_CausticsTiling` / `_CausticsBrightness` (with `_WaterColorIntensity`)
 * the caustics and the tint; `colors._DeepWaterColor` / `_ShallowWaterColor` the body. Every value falls back to this
 * project's own tuned constant, so a record without them (or none at all) renders exactly as before.
 */
function waterParamValues(info) {
  const flt = (k, d) => (info && info.floats && typeof info.floats[k] === 'number' && Number.isFinite(info.floats[k]) ? info.floats[k] : d);
  const sp = colorOf(info, '_WaterSpeed', [0, 0, 0, 0]);
  const sx = Number.isFinite(sp[0]) && sp[0] !== 0 ? sp[0] : 0.03;
  const sy = Number.isFinite(sp[1]) && sp[1] !== 0 ? sp[1] : 0.021;
  return {
    deep: colorOf(info, '_DeepWaterColor', [0.03, 0.2, 0.27, 0.7]),
    shallow: colorOf(info, '_ShallowWaterColor', [0.09, 0.46, 0.55, 0.5]),
    waterSpeed: [sx, sy], flowSpeed: [-sx * 0.83, sy * 0.81],
    causticsTiling: flt('_CausticsTiling', 0.6), causticsSpeed: flt('_CausticsSpeed', 0.02),
    // their tuning factor (the "no decoded cubemap" branch, upstream WATER_TUNING.causticsGain 0.35):
    // keeps the official brightness proportional instead of 5–7× brighter.
    causticsGain: flt('_CausticsBrightness', 0.05 / 0.35) * 0.35,
    colorIntensity: flt('_WaterColorIntensity', 1),
  };
}

/**
 * Re-point an existing water material at another record's parameters: the board's water tiles follow the official scene's
 * own water (`scene.js`, once the pack's water material is known), so both are "the same water" (upstream 0.3.0).
 */
export function applyWaterParams(material, info) {
  const u = material && material.uniforms;
  if (!u || !u.uWaterSpeed) return material;
  const v = waterParamValues(info);
  u.uDeep.value.set(...v.deep); u.uShallow.value.set(...v.shallow);
  u.uWaterSpeed.value.set(...v.waterSpeed); u.uFlowSpeed.value.set(...v.flowSpeed);
  u.uCausticsTiling.value = v.causticsTiling; u.uCausticsSpeed.value = v.causticsSpeed;
  u.uCausticsGain.value = v.causticsGain; u.uColorIntensity.value = v.colorIntensity;
  return material;
}

/** Deep sea: teal water with the official water normal map (two scrolling layers) and caustics. */
export function waterMaterial(THREE, tex, focus, info = null) {
  const v = waterParamValues(info);
  const uniforms = {
    uTime: { value: 0 }, uNormal: { value: tex.waterN || null }, uCaustics: { value: tex.caustics || null }, ...focus,
    uDeep: { value: new THREE.Vector4(...v.deep) }, uShallow: { value: new THREE.Vector4(...v.shallow) },
    uWaterSpeed: { value: new THREE.Vector2(...v.waterSpeed) }, uFlowSpeed: { value: new THREE.Vector2(...v.flowSpeed) },
    uCausticsTiling: { value: v.causticsTiling }, uCausticsSpeed: { value: v.causticsSpeed },
    uCausticsGain: { value: v.causticsGain }, uColorIntensity: { value: v.colorIntensity },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TERRAIN_VERT,
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uNormal; uniform sampler2D uCaustics; uniform vec4 uDeep; uniform vec4 uShallow;',
      'uniform vec2 uWaterSpeed; uniform vec2 uFlowSpeed; uniform float uCausticsTiling; uniform float uCausticsSpeed; uniform float uCausticsGain; uniform float uColorIntensity;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vWorld;',
      'void main() {',
      '  vec2 p = vWorld.xy * 0.45;',
      '  vec3 n1 = texture2D(uNormal, p + uTime * uWaterSpeed).xyz * 2.0 - 1.0;',
      '  vec3 n2 = texture2D(uNormal, p * 1.7 + uTime * uFlowSpeed).xyz * 2.0 - 1.0;',
      '  vec3 n = normalize(vec3(n1.xy + n2.xy, 2.2));',
      '  vec3 L = normalize(vec3(-0.45, -0.3, 0.84));',
      '  float diff = clamp(dot(n, L), 0.0, 1.0);',
      '  vec3 V = normalize(vec3(0.0, -0.5, 0.866));',
      '  float spec = pow(clamp(dot(reflect(-L, n), V), 0.0, 1.0), 40.0);',
      '  float ca = texture2D(uCaustics, vWorld.xy * uCausticsTiling + n.xy * 0.08 + vec2(uTime * uCausticsSpeed, 0.0)).r;',
      // the tint keeps this material's own (0.18, 0.32, 0.34) at the default gain, so a record-less board is untouched
      '  vec3 c = mix(uDeep.rgb, uShallow.rgb, 0.35 + 0.45 * diff) + ca * uCausticsGain * vec3(3.6, 6.4, 6.8) + spec * vec3(0.8, 0.95, 1.0);',
      '  c *= uColorIntensity * focusMask(vWorld.xy);',
      '  gl_FragColor = vec4(c, 0.9);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false,
  });
}

/** Mire: slow brown-green sludge (cloud noise), sticky bubbles. */
export function mireMaterial(THREE, tex, focus) {
  const uniforms = { uTime: { value: 0 }, uNoise: { value: tex.noise || null }, ...focus };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TERRAIN_VERT,
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uNoise;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vWorld;',
      'void main() {',
      '  vec2 p = vWorld.xy * 0.35;',
      '  float a = texture2D(uNoise, p + vec2(uTime * 0.012, uTime * 0.008)).r;',
      '  float b = texture2D(uNoise, p * 2.3 - vec2(uTime * 0.01, -uTime * 0.014)).r;',
      '  float m = smoothstep(0.25, 0.75, a * 0.65 + b * 0.5);',
      '  vec3 c = mix(vec3(0.16, 0.19, 0.08), vec3(0.37, 0.4, 0.17), m);',
      '  float bub = smoothstep(0.82, 0.9, b) * (0.5 + 0.5 * sin(uTime * 3.0 + a * 20.0));',
      '  c += bub * vec3(0.35, 0.4, 0.2);',
      '  vec2 e = min(vUv, 1.0 - vUv);',
      '  float edge = smoothstep(0.0, 0.12, min(e.x, e.y));',
      '  c *= focusMask(vWorld.xy);',
      '  gl_FragColor = vec4(c, 0.86 * edge);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false,
  });
}

/**
 * 活性源石 (infection): dark originium crust patches with glowing, pulsing orange veins over the concrete. The palette
 * (`style.js ORIGINIUM`) and the recipe are the ones `render/textures.js originiumOverlay` draws on the 2D board —
 * two octaves of noise for the crust, the ridge of the fine one for the veins, a third for the crystal grains — so both
 * boards show ONE material (GitHub #184).
 * The noise is world-space, so the crust carries on into the neighbouring tile: there is deliberately NO per-tile edge
 * fade (the old `edge` term faded every tile out at its own border, which made a field of 活性源石 read as separate
 * patches instead of one floor).
 */
const V3 = (c) => `vec3(${c.map((v) => Number(v).toFixed(3)).join(', ')})`;

export function infectionMaterial(THREE, tex, focus) {
  const uniforms = { uTime: { value: 0 }, uNoise: { value: tex.noise || null }, ...focus };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TERRAIN_VERT,
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uNoise;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vWorld;',
      'void main() {',
      '  float n = texture2D(uNoise, vWorld.xy * 0.55).r;',
      '  float n2 = texture2D(uNoise, vWorld.xy * 1.3 + 0.37).r;',
      '  float n3 = texture2D(uNoise, vWorld.xy * 3.1 + 0.11).r;',
      '  float crust = smoothstep(0.38, 0.62, n * 0.7 + n2 * 0.45);',
      '  float vein = smoothstep(0.86, 0.98, 1.0 - abs(n2 * 2.0 - 1.0)) * (0.35 + 0.65 * crust);',
      '  float grain = smoothstep(0.93, 1.0, n3) * crust;',
      '  float pulse = 0.6 + 0.4 * sin(uTime * 2.2 + n * 9.0);',
      `  vec3 base = mix(${V3(ORIGINIUM.base)}, ${V3(ORIGINIUM.crust)}, n2);`,
      `  vec3 glow = ${V3(ORIGINIUM.vein)} * (1.2 + 0.8 * pulse);`,
      '  vec3 c = mix(base, glow, vein);',
      `  c = mix(c, ${V3(ORIGINIUM.spec)} * (1.0 + 0.6 * pulse), grain);`,
      '  c *= focusMask(vWorld.xy);',
      '  float a = clamp(crust * 0.72 + vein, 0.0, 1.0);',
      '  gl_FragColor = vec4(c, a);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false,
  });
}

/** Smog: drifting exhaust haze (vertical billboards over the grilles). */
export function smogMaterial(THREE, tex, focus) {
  const uniforms = { uTime: { value: 0 }, uNoise: { value: tex.noise || null }, ...focus };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TERRAIN_VERT,
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uNoise;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vWorld;',
      'void main() {',
      '  vec2 p = vec2(vUv.x * 0.8 + vWorld.x * 0.13, vUv.y * 0.7 - uTime * 0.12);',
      '  float n = texture2D(uNoise, p).r * 0.7 + texture2D(uNoise, p * 2.1 + vec2(uTime * 0.03, 0.0)).r * 0.5;',
      '  float fade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y)) * smoothstep(0.0, 0.2, vUv.x) * (1.0 - smoothstep(0.8, 1.0, vUv.x));',
      '  float a = smoothstep(0.3, 0.9, n) * fade * 0.8;',
      '  vec3 c = vec3(0.74, 0.79, 0.78) * focusMask(vWorld.xy);',
      '  gl_FragColor = vec4(c, a);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

/**
 * Tuning of the official scene materials (sceneMaterial). The official shader (Torappu/Scene/StandardRealtimeShadow) is
 * not reproduced: the albedo is lit by the baked indirect light of the scene's lightmap plus the scene's key light
 * masked by its baked shadow, in linear light (Unity's Shadowmask lighting mode). `range` — the linear light a lightmap
 * texel of 1.0 stands for when scene.json has no lightRange; `ambient` — a small neutral fill every material gets (the
 * scene's sky / probe light; it is what lifts the baked ground towards the official's light sandstone instead of the
 * flat albedo); `direct` / `indirect` — gains of the two terms, 1 = the scene's own values (the extractor already
 * applies the lightmap's range, so an indirect gain below 1 just darkens the official bake).
 */
export const SCENE_LIGHT = Object.freeze({ range: 8.0, ambient: 0.12, direct: 1.0, indirect: 1.0, sheen: 0 });

const colorOf = (info, key, fallback = [1, 1, 1, 1]) => {
  const c = info && info.colors && Array.isArray(info.colors[key]) ? info.colors[key] : fallback;
  return [0, 1, 2, 3].map((i) => (Number.isFinite(c[i]) ? c[i] : fallback[i]));
};
const floatOf = (info, key, fallback) => (info && info.floats && Number.isFinite(info.floats[key]) ? info.floats[key] : fallback);
const hasKeyword = (info, kw) => !!(info && Array.isArray(info.keywords) && info.keywords.includes(kw));

/** Blend class of a scene material record (scene.json materials[name]): 'opaque' | 'cutout' | 'blend'. */
export function sceneBlend(info) {
  if (hasKeyword(info, '_ALPHABLEND_ON') || hasKeyword(info, '_ALPHAPREMULTIPLY_ON')) return 'blend';
  return hasKeyword(info, '_ALPHATEST_ON') ? 'cutout' : 'opaque';
}

/**
 * A lit material of an official scene: albedo (`map`, × _Color) × (the lightmap's baked light + key light · N·L ·
 * baked shadow (lightmap A, by _ShadowStrength)), plus the material's normal (`_BumpMap`, a derived RGB map), a sheen
 * from its roughness (`_MetallicGlossMap`, a derived map) and its emission (`_EmissionMap` × _EmissionColor, when
 * `_EMISSION`). Alpha test / blend by the keywords, the focus falloff of the other board materials. `map` /
 * `emissionMap` are sRGB textures, `normalMap` / `roughnessMap` linear data maps; `lightMap` holds
 * (light / lightRange)^(1/2.2) in RGB (no colour space). The `_HG_VERTEX_COLOR_BLEND_ON` tint is NOT applied: the
 * material's `_Color2` is a dark red-brown and blending the field's vertex colours towards it red-shifted the board,
 * where the official's ground is a pale neutral sandstone (the vertex colours are the terrain/AO channel, not a tint).
 * Geometry attributes: position, normal, uv, aLm (lightmap uv), aColor (kept for the client's attribute layout), and —
 * with a normal map — tangent (four.tangents, handedness in w).
 * @param {{ map?: any, lightMap?: any, normalMap?: any, roughnessMap?: any, emissionMap?: any, info?: object,
 *   lightRange?: number, light?: { dir: number[], color: number[], intensity: number } }} o
 */
export function sceneMaterial(THREE, o, focus) {
  const info = o.info || null;
  const blend = sceneBlend(info);
  const L = o.light || { dir: [0.36, 0.45, 0.82], color: [1, 1, 1], intensity: 1 };
  const lin = (v) => Math.pow(Math.max(0, v), 2.2);   // the scene's colours are authored in gamma space
  const col = colorOf(info, '_Color');
  // #658: new scene records say how the lightmap page is encoded; the v1 pages this fork shipped are gamma-encoded
  // display values read with a 2.2 decode below (the theme grading was tuned on them).
  const gamma = o.lightEncoding === 'gamma';
  const emis = colorOf(info, '_EmissionColor', [0, 0, 0, 0]);
  const theme = o.theme || null;
  const tint = theme?.tint || [1, 1, 1];
  // the scene's key light: its own intensity, × the global direct gain, × the theme's sun gain (the owner's official
  // boards show a strong sun — bright lit sides against dark shaded ones — so a theme can push the sun term up).
  const k = (Number.isFinite(L.intensity) ? L.intensity : 1) * SCENE_LIGHT.direct * (Number.isFinite(theme?.sun) ? theme.sun : 1);
  // A per-theme linear gain on the scene's final colour. The official board renders through the game's own Unity HDR
  // post FX; our materials do not run three's tone mapping, so `theme.exposure` (renderer.toneMappingExposure) is inert
  // and the lightmap term dominates. A theme that measured darker than its official screenshot is scaled here instead —
  // it is a pure multiply, so the shadow/highlight RATIOS stay exactly as measured. Absent = 1: every other theme and
  // every procedural board is untouched.
  const gain = Number.isFinite(theme?.gain) && theme.gain > 0 ? theme.gain : 1;
  const normalMap = o.normalMap || null, roughMap = o.roughnessMap || null, emisMap = o.emissionMap || null;
  // #658: the raw metallic-gloss map (linear, images.data). Its alpha is smoothness; the old extraction shipped a
  // pre-derived roughness map the renderer reads as 1 - g.
  const glossMap = o.glossMap || null;
  const uniforms = Object.assign({}, THREE.UniformsLib.lights, {
    uMap: { value: o.map || null }, uLm: { value: o.lightMap || null },
    uColor: { value: new THREE.Vector4(lin(col[0]) * (tint[0] ?? 1), lin(col[1]) * (tint[1] ?? 1), lin(col[2]) * (tint[2] ?? 1), col[3]) },
    uCutoff: { value: blend === 'cutout' ? floatOf(info, '_Cutoff', 0.5) : 0 },
    uLmScale: { value: o.lightMap ? (o.lightRange > 0 ? o.lightRange : SCENE_LIGHT.range) * SCENE_LIGHT.indirect : 0 },
    uAmbient: { value: theme ? theme.ambient : SCENE_LIGHT.ambient },
    uShadow: { value: floatOf(info, '_ShadowStrength', 1) },
    uLightDir: { value: new THREE.Vector3(...L.dir).normalize() },
    uLightColor: { value: new THREE.Vector3(lin(L.color[0]) * k, lin(L.color[1]) * k, lin(L.color[2]) * k) },
    uNormalMap: { value: normalMap }, uNormalScale: { value: floatOf(info, '_BumpScale', 1) },
    uGlossMap: { value: glossMap }, uGlossScale: { value: floatOf(info, '_GlossMapScale', 1) },
    uRoughMap: { value: roughMap },
    uEmisMap: { value: emisMap }, uEmisColor: { value: new THREE.Vector3(lin(emis[0]), lin(emis[1]), lin(emis[2])) },
    uSaturate: { value: Number.isFinite(theme?.saturate) ? theme.saturate : 1 },
    uGain: { value: gain },
    ...focus,
    // The procedural sheen is off for official scenes (SCENE_LIGHT.sheen): `addFocus` adds `sheen × smoothness²` to a
    // material as the port's stand-in for the official's baked reflections, but an official scene's lightmap already
    // carries its gloss — on top, every smooth pixel of its props picked up a bright, slightly cool highlight, which is
    // the owner's 白线 along the crates' metal straps. The procedural board keeps the sheen.
    uSheen: { value: new THREE.Vector3().setScalar(SCENE_LIGHT.sheen) },
  });
  const defines = {
    ...(o.map ? { SCENE_MAP: 1 } : {}), ...(o.lightMap ? { SCENE_LM: 1 } : {}),
    ...(normalMap ? { SCENE_NORMAL: 1 } : {}),
    ...(roughMap ? { SCENE_ROUGH: 1 } : {}), ...(emisMap ? { SCENE_EMIS: 1 } : {}),
    ...(glossMap ? { SCENE_GLOSS: 1 } : {}), ...(gamma && o.lightMap ? { SCENE_LM_GAMMA: 1 } : {}),
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    defines,
    lights: true,
    vertexShader: [
      '#include <common>',
      'attribute vec2 aLm;',
      '#ifdef SCENE_NORMAL',
      'attribute vec4 tangent;',
      '#endif',
      'varying vec2 vUv; varying vec2 vLm; varying vec3 vN; varying vec3 vWorld;',
      '#ifdef SCENE_NORMAL',
      'varying vec3 vT; varying vec3 vB;',
      '#endif',
      '#include <shadowmap_pars_vertex>',
      'void main() {',
      '  vUv = uv; vLm = aLm;',
      '  vec3 n = normalize(mat3(modelMatrix) * normal);',
      '  vN = n;',
      '#ifdef SCENE_NORMAL',
      '  vec3 t = normalize(mat3(modelMatrix) * tangent.xyz);',
      '  vT = t;',
      '  vB = cross(n, t) * (tangent.w < 0.0 ? -1.0 : 1.0);',
      '#endif',
      '  vec4 w = modelMatrix * vec4(position, 1.0);',
      '  vWorld = w.xyz;',
      '  vec4 worldPosition = w;',
      '  vec3 transformedNormal = n;',
      '  #include <shadowmap_vertex>',
      '  gl_Position = projectionMatrix * viewMatrix * w;',
      '}',
    ].join('\n'),
    fragmentShader: [
      '#include <common>',
      '#include <packing>',
      '#include <shadowmap_pars_fragment>',
      'uniform sampler2D uMap; uniform sampler2D uLm; uniform vec4 uColor; uniform float uCutoff;',
      'uniform float uLmScale; uniform float uAmbient; uniform float uShadow; uniform vec3 uLightDir; uniform vec3 uLightColor;',
      'uniform sampler2D uNormalMap; uniform float uNormalScale; uniform sampler2D uRoughMap;',
      'uniform sampler2D uEmisMap; uniform vec3 uEmisColor; uniform sampler2D uGlossMap; uniform float uGlossScale;',
      'uniform vec3 uSheen; uniform float uSaturate; uniform float uGain;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec2 vLm; varying vec3 vN; varying vec3 vWorld;',
      '#ifdef SCENE_NORMAL',
      'varying vec3 vT; varying vec3 vB;',
      '#endif',
      'void main() {',
      '  vec4 a = uColor;',
      '  #ifdef SCENE_MAP',
      '    a *= texture2D(uMap, vUv);',
      '  #endif',
      '  if (a.a < uCutoff) discard;',
      '  vec3 light = vec3(uAmbient); float shade = 1.0;',
      '  #ifdef SCENE_LM',
      '    vec4 lm = texture2D(uLm, vLm);',
      '    #ifdef SCENE_LM_GAMMA',
      '      light += lm.rgb * uLmScale;',
      '    #else',
      '      light += pow(lm.rgb, vec3(2.2)) * uLmScale;',
      '    #endif',
      '    shade = mix(1.0, lm.a, uShadow);',
      '  #endif',
      '  #ifdef SCENE_NORMAL',
      '    vec3 nm = texture2D(uNormalMap, vUv).rgb * 2.0 - 1.0;',
      '    nm.xy *= uNormalScale;',
      '    vec3 n = normalize(vT * nm.x + vB * nm.y + vN * nm.z);',
      '  #else',
      '    vec3 n = normalize(gl_FrontFacing ? vN : -vN);',
      '  #endif',
      '  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0',
      '    float sceneShadow = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, 1.0, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);',
      '  #else',
      '    float sceneShadow = 1.0;',
      '  #endif',
      '  light += uLightColor * max(dot(n, uLightDir), 0.0) * shade * sceneShadow;',
      '  vec3 c = a.rgb * light;',
      '  #ifdef SCENE_GLOSS',
      '    float sm = texture2D(uGlossMap, vUv).a * uGlossScale;',
      '    c += uSheen * sm * sm;',
      '  #elif defined(SCENE_ROUGH)',
      '    float sm = 1.0 - texture2D(uRoughMap, vUv).g;',
      '    c += uSheen * sm * sm;',
      '  #endif',
      '  #ifdef SCENE_EMIS',
      '    c += uEmisColor * texture2D(uEmisMap, vUv).rgb;',
      '  #endif',
      '  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturate);',
      '  gl_FragColor = vec4(c * uGain * focusMask(vWorld.xy), a.a);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: blend === 'blend', depthWrite: blend !== 'blend',
  });
  m.userData.blend = blend;
  m.userData.normalMap = !!normalMap;
  m.userData.glossMap = !!glossMap;
  m.userData.lightEncoding = gamma ? 'gamma' : 'v1';
  return m;
}

/**
 * The official device shader (Torappu/Scene/Trap/Shadow — 射击台 and 阻隔工事, trap_1106_achplat / trap_1105_accrate):
 * albedo × (_Ambient + _Diffuse · N·L) in display values, so the model reads nearly flat-lit like in the client.
 * `info` is the material record (mesh/trap_110/materials.json), `lightDir` the key light direction in board space
 * (an official scene's own light when it is drawn). [ASSUMED] the formula, inferred from the material's two lighting
 * parameters (the shader program was not read); the client's realtime shadow on the model is not reproduced.
 */
export function trapMaterial(THREE, map, focus, info = null, lightDir = [0.36, 0.45, 0.82]) {
  const uniforms = {
    uMap: { value: map || null },
    uOpacity: { value: 1 },
    uAmbient: { value: floatOf(info, '_Ambient', 0.9) }, uDiffuse: { value: floatOf(info, '_Diffuse', 0.2) },
    uLightDir: { value: new THREE.Vector3(...lightDir).normalize() },
    ...focus,
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: [
      'varying vec2 vUv; varying vec3 vN; varying vec3 vWorld;',
      'void main() {',
      '  vUv = uv;',
      '  vN = normalize(mat3(modelMatrix) * normal);',
      '  vec4 w = modelMatrix * vec4(position, 1.0);',
      '  vWorld = w.xyz;',
      '  gl_Position = projectionMatrix * viewMatrix * w;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D uMap; uniform float uOpacity; uniform float uAmbient; uniform float uDiffuse; uniform vec3 uLightDir;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vN; varying vec3 vWorld;',
      'vec3 toDisplay(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }',
      'vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }',
      'void main() {',
      '  vec3 a = toDisplay(texture2D(uMap, vUv).rgb);',
      '  vec3 n = normalize(gl_FrontFacing ? vN : -vN);',
      '  vec3 lit = a * (uAmbient + uDiffuse * max(dot(n, uLightDir), 0.0));',
      '  gl_FragColor = vec4(toLinear(clamp(lit, 0.0, 1.0)) * focusMask(vWorld.xy), uOpacity);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  });
}

/**
 * A water surface of an official scene (Torappu/Scene/StylizedWater): the board's water shader in the material's
 * colours AND the map's own flow — `colors._WaterSpeed` [x, y] drives the two normal-map layers and
 * `floats._CausticsSpeed` / `_CausticsTiling` / `_CausticsBrightness` (with `_WaterColorIntensity`) the caustics and
 * the tint. This is the 0.3.0 upstream idea in our own material ("水面按这张图自己的水材质参数绘制"): the extracted
 * `scene.json` of every battlefield carries them. Each value falls back to this project's own tuned constant, so a
 * scene record without them (or none at all) renders exactly as before.
 */
export function sceneWaterMaterial(THREE, tex, focus, info, theme) {
  // the theme's linear scene gain (see sceneMaterial): keeps the water in the same exposure as the scene's land.
  const gain = Number.isFinite(theme?.gain) && theme.gain > 0 ? theme.gain : 1;
  const v = waterParamValues(info);
  const uniforms = {
    uTime: { value: 0 }, uNormal: { value: tex.waterN || null }, uCaustics: { value: tex.caustics || null },
    uDeep: { value: new THREE.Vector4(...v.deep) }, uShallow: { value: new THREE.Vector4(...v.shallow) }, ...focus,
    uGain: { value: gain },
    // the map's own flow: layer 1 follows _WaterSpeed, layer 2 drifts the other way (as this shader always has)
    uWaterSpeed: { value: new THREE.Vector2(...v.waterSpeed) },
    uFlowSpeed: { value: new THREE.Vector2(...v.flowSpeed) },
    uCausticsTiling: { value: v.causticsTiling },
    uCausticsSpeed: { value: v.causticsSpeed },
    uCausticsGain: { value: v.causticsGain },
    uColorIntensity: { value: v.colorIntensity },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    defines: tex.waterN && tex.caustics ? { WATER_MAPS: 1 } : {},
    vertexShader: TERRAIN_VERT,
    fragmentShader: [
      'uniform float uTime; uniform sampler2D uNormal; uniform sampler2D uCaustics; uniform vec4 uDeep; uniform vec4 uShallow; uniform float uGain;',
      'uniform vec2 uWaterSpeed; uniform vec2 uFlowSpeed; uniform float uCausticsTiling; uniform float uCausticsSpeed; uniform float uCausticsGain; uniform float uColorIntensity;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vWorld;',
      'void main() {',
      '  float diff = 0.5, spec = 0.0, ca = 0.0;',
      '  #ifdef WATER_MAPS',
      '    vec2 p = vWorld.xy * 0.45;',
      '    vec3 n1 = texture2D(uNormal, p + uTime * uWaterSpeed).xyz * 2.0 - 1.0;',
      '    vec3 n2 = texture2D(uNormal, p * 1.7 + uTime * uFlowSpeed).xyz * 2.0 - 1.0;',
      '    vec3 n = normalize(vec3(n1.xy + n2.xy, 2.2));',
      '    vec3 L = normalize(vec3(-0.45, -0.3, 0.84));',
      '    diff = clamp(dot(n, L), 0.0, 1.0);',
      '    spec = pow(clamp(dot(reflect(-L, n), normalize(vec3(0.0, -0.5, 0.866))), 0.0, 1.0), 40.0);',
      '    ca = texture2D(uCaustics, vWorld.xy * uCausticsTiling + n.xy * 0.08 + vec2(uTime * uCausticsSpeed, 0.0)).r;',
      '  #endif',
      '  vec4 w = mix(uDeep, uShallow, 0.08 + 0.2 * diff);',
      '  vec3 c = pow(w.rgb * uColorIntensity, vec3(2.2)) + ca * uCausticsGain * vec3(0.6, 1.0, 1.0) + spec * vec3(0.5, 0.6, 0.65);',
      '  gl_FragColor = vec4(c * uGain * focusMask(vWorld.xy), clamp(w.a + 0.2, 0.0, 1.0));',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false,
  });
}

/**
 * A deep-water cell overlay of an official scene (Torappu/Scene/DynamicWaterTile): the client's own tile decal
 * (`MT_Dosshore_UI` on the shore battlefields, `_MainTex` fangkuai_06 — a white cell frame), tinted by `_Color`
 * (green, alpha 0.478) and scrolled by `_IntensityU` / `_IntensityV` over the material's `_MainTex` ST. It is a
 * transparent decal over the official water surface (not a surface water body: `load.js isSceneWater` excludes it),
 * so it draws after the scene, writes no depth and fades with the focus rect.
 */
export function dynamicWaterTileMaterial(THREE, map, focus, info, theme) {
  const gain = Number.isFinite(theme?.gain) && theme.gain > 0 ? theme.gain : 1;
  const lin = (v) => Math.pow(Math.max(0, v), 2.2);
  const col = colorOf(info, '_Color');
  const em = floatOf(info, '_EmissionIntensity', 1);
  const st = info?.textures?._MainTex || {};
  const sc = Array.isArray(st.scale) ? st.scale : [1, 1];
  const off = Array.isArray(st.offset) ? st.offset : [0, 0];
  const uniforms = {
    uMap: { value: map || null },
    uColor: { value: new THREE.Vector4(lin(col[0]) * em, lin(col[1]) * em, lin(col[2]) * em, col[3]) },
    uTime: { value: 0 },
    uUvST: { value: new THREE.Vector4(sc[0] ?? 1, sc[1] ?? 1, off[0] ?? 0, off[1] ?? 0) },
    uScroll: { value: new THREE.Vector2(floatOf(info, '_IntensityU', 0.03), floatOf(info, '_IntensityV', 0.03)) },
    uGain: { value: gain }, ...focus,
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    defines: map ? { DECAL_MAP: 1 } : {},
    vertexShader: TERRAIN_VERT,
    fragmentShader: [
      'uniform sampler2D uMap; uniform vec4 uColor; uniform float uTime; uniform vec4 uUvST; uniform vec2 uScroll; uniform float uGain;',
      FOCUS_GLSL,
      'varying vec2 vUv; varying vec3 vWorld;',
      'void main() {',
      '  #ifdef DECAL_MAP',
      '    vec4 t = texture2D(uMap, vUv * uUvST.xy + uUvST.zw + uTime * uScroll);',
      '  #else',
      '    vec4 t = vec4(1.0);',
      '  #endif',
      '  gl_FragColor = vec4(t.rgb * uColor.rgb * uGain * focusMask(vWorld.xy), t.a * uColor.a);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  m.userData.blend = 'blend';
  return m;
}

/**
 * Soft studio environment for image-based light (PMREM of a canvas equirect: bright sky with light panels above the
 * horizon, dark void below): gives the glass hatches, steel and gold frames their sheen and fills the shadows.
 * Y-up equirect — the scene rotates it to the board's z-up (scene.environmentRotation).
 */
export function environmentMap(THREE, renderer) {
  if (typeof document === 'undefined' || !renderer) return null;
  const W = 256, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#dfe7ef'); grad.addColorStop(0.32, '#b9c3cc'); grad.addColorStop(0.5, '#6d757d');
  grad.addColorStop(0.56, '#262b30'); grad.addColorStop(1, '#0c0e10');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // overhead light panels (the arena's floodlights) for crisp highlights
  g.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 6; i++) g.fillRect(8 + i * 42, 14 + (i % 2) * 8, 26, 7);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromEquirectangular(tex);
  pm.dispose();
  tex.dispose();
  // The PMREM result lives in a WebGLRenderTarget whose framebuffer/depth renderbuffer must be disposed alongside the
  // texture (three.js only frees them on the RT's own dispose). Stash it so BoardScene can dispose both.
  rt.texture.__rt = rt;
  return rt.texture;
}

/** Canvas texture of a dash pattern (cyan field edge). */
export function dashTexture(THREE) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 8;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 8);
  const grad = g.createLinearGradient(0, 0, 0, 8);
  grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(0.5, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  for (let x = 2; x < 128; x += 32) g.fillRect(x, 0, 26, 8);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft radial falloff texture (contact shadow of the island on the background, glow cards). */
export function softTexture(THREE, size = 64) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
