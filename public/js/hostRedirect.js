// A browser on the 备案 review host leaves for the fast play entry before any heavy module / art request. The review
// host itself keeps its 200 reverse proxy (the review is DNS-level; docs/PROJECT-STATE.md). A classic script: it must
// run before the deferred app modules. Keep the host list and origin in step with shared/origins.js MAIN_HOSTS /
// OFFICIAL_ORIGIN (test/server/origins.test.js covers the pure helper).
(function () {
  var host = location.hostname;
  if (host !== 'strongholdprotocolcsym.top' && host !== 'www.strongholdprotocolcsym.top') return;
  location.replace('https://play.strongholdprotocolcsym.top:10785' + location.pathname + location.search + location.hash);
})();
