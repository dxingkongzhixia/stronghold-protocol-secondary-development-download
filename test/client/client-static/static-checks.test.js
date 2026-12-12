// Split from test/client/client-static/ (2026-12-12): static-checks.

import { test, describe, assert, readFileSync, existsSync, path, pathToFileURL, ROOT, PUBLIC, HTML_PAGES, OPTIONAL_PREFIXES, urlPathToFile, fileToUrlPath, checkModuleSyntax, parseImportMap, inlineModules, htmlRefs, staticImports, exportedNames, importedNames, JS_FILES } from './harness.js';


describe('shared modules', () => {
  test('constants.js and protocol.js import in Node', async () => {
    const c = await import(pathToFileURL(path.join(ROOT, 'shared/constants.js')).href);
    const p = await import(pathToFileURL(path.join(ROOT, 'shared/protocol.js')).href);
    assert.equal(typeof c.PROTOCOL_VERSION, 'number');
    for (const d of c.DIFFICULTIES) {
      assert.ok(c.DIFFICULTY_NAMES[d], `name for ${d}`);
      assert.match(c.DIFFICULTY_COLORS[d], /^#[0-9a-f]{6}$/i);
    }
    for (const code of Object.keys(c.ERR)) assert.ok(c.ERR_TEXT[code], `ERR_TEXT.${code}`);
    for (const ph of Object.keys(c.PHASE)) assert.ok(c.PHASE_NAMES[ph], `PHASE_NAMES.${ph}`);
    assert.equal(typeof p.validateC2S, 'function');
    assert.equal(p.validateC2S({ t: 'room.create', mode: 'coop', difficulty: 'HARD' }), null);
    assert.ok(Array.isArray(p.S2C) && p.S2C.includes('room.state'));
  });
});



describe('client modules parse as ES modules', () => {
  test('found client modules', () => {
    for (const f of ['main.js', 'net.js', 'store.js', 'data.js', 'ui/components.js', 'ui/toasts.js',
      'screens/title.js', 'screens/lobby.js', 'screens/room.js', 'screens/game.js']) {
      assert.ok(existsSync(path.join(PUBLIC, 'js', f)), `public/js/${f} exists`);
    }
  });
  for (const file of JS_FILES) {
    test(path.relative(ROOT, file), () => {
      const err = checkModuleSyntax(readFileSync(file, 'utf8'));
      assert.equal(err, null, err || '');
    });
  }
  for (const page of HTML_PAGES) {
    test(`inline modules of public/${page}`, () => {
      const src = readFileSync(path.join(PUBLIC, page), 'utf8');
      for (const mod of inlineModules(src)) {
        const err = checkModuleSyntax(mod);
        assert.equal(err, null, err || '');
      }
    });
  }
});

describe('HTML pages reference existing files', () => {
  for (const page of HTML_PAGES) {
    test(`public/${page}`, (t) => {
      const src = readFileSync(path.join(PUBLIC, page), 'utf8');
      const pageUrl = new URL(`http://host/${page}`);
      const imports = parseImportMap(src);
      assert.ok(imports.preact && imports['preact/hooks'] && imports.htm, 'import map has preact, preact/hooks, htm');
      const refs = [...htmlRefs(src), ...Object.values(imports)];
      for (const ref of refs) {
        const urlPath = new URL(ref, pageUrl).pathname;
        const file = urlPathToFile(urlPath);
        if (!existsSync(file)) {
          if (OPTIONAL_PREFIXES.some((p) => urlPath.startsWith(p))) t.diagnostic(`optional asset missing: ${urlPath}`);
          else assert.fail(`${page} references missing ${urlPath}`);
        }
      }
    });
  }
  test('index.html boots main.js as a module and has the rotate hint', () => {
    const src = readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
    assert.match(src, /<script type="module" src="\/js\/main\.js"[^>]*><\/script>/);
    assert.match(src, /class="rotate-hint"/);
    assert.match(src, /fonts\.googleapis\.com\/css2\?family=Noto\+Sans\+SC/);
    assert.match(src, /href="\/fonts\/fonts\.css"/);
  });
});

describe('static import graph resolves', () => {
  const importMap = parseImportMap(readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'));
  const exportsCache = new Map();
  const exportsOf = (file) => {
    if (!exportsCache.has(file)) exportsCache.set(file, exportedNames(readFileSync(file, 'utf8')));
    return exportsCache.get(file);
  };

  function checkSource(label, src, baseUrl) {
    for (const { spec, clause } of staticImports(src)) {
      let urlPath;
      if (/^(\.{1,2}\/|\/)/.test(spec)) urlPath = new URL(spec, baseUrl).pathname;
      else {
        assert.ok(importMap[spec], `${label}: bare specifier '${spec}' is not in the import map`);
        urlPath = importMap[spec];
      }
      const file = urlPathToFile(urlPath);
      assert.ok(existsSync(file), `${label}: '${spec}' → ${urlPath} does not exist`);
      const names = exportsOf(file);
      if (names.has('*')) continue;
      for (const n of importedNames(clause)) {
        assert.ok(names.has(n), `${label}: '${n}' is not exported by ${urlPath}`);
      }
    }
  }

  for (const file of JS_FILES) {
    test(path.relative(ROOT, file), () => {
      checkSource(path.relative(ROOT, file), readFileSync(file, 'utf8'), new URL(`http://host${fileToUrlPath(file)}`));
    });
  }
  test('dev/uikit.html inline module', () => {
    const src = readFileSync(path.join(PUBLIC, 'dev/uikit.html'), 'utf8');
    for (const mod of inlineModules(src)) checkSource('uikit.html', mod, new URL('http://host/dev/uikit.html'));
  });
  test('client modules never import Node built-ins', () => {
    for (const file of JS_FILES) {
      const src = readFileSync(file, 'utf8');
      assert.doesNotMatch(src, /from\s+['"]node:/, `${path.relative(ROOT, file)} imports a node: module`);
    }
  });
  // The other direction (a module CALLING a shared helper it never imported) — the class of bug behind the lobby
  // crash: the 公开同盟/正在模拟 tooltips called `roleLabel(...)` while the file imported only `roleName`, so the
  // lobby threw `roleLabel is not defined` whenever a public room existed. Exported functions of the two shared
  // helper homes (shared/constants.js, ui/components.js) must be imported (or declared locally) wherever they run.
  test('client modules call no shared helper they did not import', () => {
    const exportedFns = [];
    for (const file of [path.join(ROOT, 'shared', 'constants.js'), path.join(PUBLIC, 'js', 'ui', 'components.js')]) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) exportedFns.push(m[1]);
      // helpers exported as arrow / function consts (roleLabel, roman, secondsLeft …)
      for (const m of src.matchAll(/export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\()/g)) exportedFns.push(m[1]);
    }
    const bad = [];
    for (const file of JS_FILES) {
      const src = readFileSync(file, 'utf8');
      const imported = new Set();
      for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
        for (const part of m[1].split(',')) {
          const name = part.trim().split(/\s+as\s+/)[0].trim();
          if (/^[A-Za-z_$][\w$]*$/.test(name)) imported.add(name);
        }
      }
      const local = new Set();
      for (const m of src.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) local.add(m[1]);
      for (const name of exportedFns) {
        if (imported.has(name) || local.has(name)) continue;
        if (new RegExp(`\\b${name}\\s*\\(`).test(src)) bad.push(`${path.relative(ROOT, file)} calls ${name}()`);
      }
    }
    assert.deepEqual(bad, []);
  });
});

// ---- unit: store ------------------------------------------------------------------------------------------
