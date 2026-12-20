// Settings row for the persistent plugin cache (pluginCache.js) and the background plugin prefetch
// (pluginPrefetch.js): what is stored, which backend holds it, the prefetch switch / status, 立即预下载 and 清除插件缓存.

import { useState, useEffect } from '../../vendor/hooks.module.js';
import { html, Button, MicroLabel } from './components.js';
import { t, tc } from '../../../shared/i18n.js';
import { toast } from './toasts.js';
import { useStore } from '../store.js';
import {
  pluginCacheBackend, cacheStats, clearPluginCache, pluginPrefetchEnabled, setPluginPrefetchEnabled,
} from '../pluginCache.js';
import { pluginPrefetch, startPluginPrefetch, resetPluginPrefetch } from '../pluginPrefetch.js';
import { formatBytes } from './assetMode.js';

const BACKEND_NAMES = { cache: 'Cache Storage', idb: 'IndexedDB', none: '' };

function Toggle({ label, micro, value, onChange }) {
  return html`<div class="set-row">
    <span class="set-row__label">${label}<${MicroLabel}>${micro}<//></span>
    <button type="button" class=${`set-toggle${value ? ' is-on' : ''}`} role="switch" aria-checked=${value ? 'true' : 'false'}
      onClick=${() => onChange(!value)}><i></i><span>${value ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
  </div>`;
}

/** The 设置 row: persistent plugin cache usage / cap, prefetch status, 立即预下载 / 清除插件缓存. */
export function PluginCacheSection() {
  const backend = pluginCacheBackend();
  const supported = backend !== 'none';
  const [stats, setStats] = useState(() => cacheStats());
  const [prefetchOn, setPrefetchOn] = useState(() => pluginPrefetchEnabled());
  const pf = useStore(undefined, undefined, pluginPrefetch);
  const refresh = () => setStats(cacheStats());
  const runs = pf.status === 'running';
  useEffect(() => { refresh(); }, [pf.at, pf.status]);
  useEffect(() => {
    if (!runs) return undefined;
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, [runs]);
  const toggle = (v) => {
    setPluginPrefetchEnabled(v);
    setPrefetchOn(v);
    if (v) void startPluginPrefetch().catch(() => {});
    else if (!runs) resetPluginPrefetch();
  };
  const runNow = () => {
    if (!supported) { toast(t('此浏览器不支持本地缓存')); return; }
    if (!pluginPrefetchEnabled()) { setPluginPrefetchEnabled(true); setPrefetchOn(true); }
    void startPluginPrefetch({ force: true }).catch(() => {});
    toast(t('已开始预下载插件'));
  };
  const clear = () => {
    if (runs) return;
    void clearPluginCache().then(() => { refresh(); toast(t('已清除插件缓存')); });
  };
  let stateLine;
  if (pf.status === 'running') stateLine = t('正在预下载插件… 已处理 {size}', { size: formatBytes(pf.loaded) });
  else if (pf.status === 'done') stateLine = t('插件已全部预下载');
  else if (pf.status === 'failed') stateLine = t('预下载有 {n} 个文件未完成', { n: pf.failed });
  else if (pf.status === 'off' || !prefetchOn) stateLine = t('后台预下载已关闭');
  else stateLine = t('等待后台预下载');
  const usageLine = stats.files
    ? t('已缓存 {size}（{n} 个文件）', { size: formatBytes(stats.bytes), n: stats.files })
    : t('未缓存');
  return html`<div class="set-asset" data-testid="plugin-cache">
    <div class="set-row">
      <span class="set-row__label">${t('插件缓存')}<${MicroLabel}>PLUGIN CACHE<//></span>
      <span class="set-hint">${BACKEND_NAMES[backend]}</span>
    </div>
    ${!supported
      ? html`<p class="set-hint">${t('此浏览器不支持本地缓存')}</p>`
      : html`<p class="set-hint">${usageLine} · ${t('缓存上限 {size}，超出后自动清理最久未用的插件', { size: formatBytes(stats.cap) })}<br/>${t('位置：浏览器站点数据（默认在系统盘）')}</p>
        <p class="set-hint" data-testid="plugin-prefetch-status">${stateLine}</p>
        <${Toggle} label=${t('后台自动预下载全部插件内容')} micro="PREFETCH" value=${prefetchOn} onChange=${toggle} />
        <div class="set-row set-row--actions">
          <${Button} variant="secondary" size="sm" onClick=${runNow}>${t('立即预下载')}<//>
          <${Button} variant="secondary" size="sm" onClick=${clear}>${t('清除插件缓存')}<//>
        </div>`}
  </div>`;
}
