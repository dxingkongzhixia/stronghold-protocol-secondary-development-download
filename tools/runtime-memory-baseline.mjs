// tools/runtime-memory-baseline.mjs — 每个配置独立进程的启动内存基线。
// 通过子进程隔离模块缓存和 V8 堆，避免连续启动服务器污染样本。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { healthCheck, platformInfo } from './baseline-helpers.mjs';

const cases = [
  ['default', {}],
  ['legacy', { SP_BOT_STRATEGY: 'legacy' }],
  ['minimal', { SP_BOT_STRATEGY: 'legacy', SP_STUDIO: 'off', SP_ASSET_INDEX: '0' }],
  ['training', { SP_BOT_STRATEGY: 'legacy', SP_STUDIO: 'off', SP_ASSET_INDEX: '0', SP_TRAINING: 'on' }],
];

if (process.env.SP_MEMORY_CHILD === '1') {
  const { startServer } = await import('../server/index.js');
  globalThis.gc?.();
  const before = process.memoryUsage();
  const started = performance.now();
  const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
  const startupMs = Math.round(performance.now() - started);
  const { response, healthMs } = await healthCheck(server);
  globalThis.gc?.();
  const after = process.memoryUsage();
  console.log(JSON.stringify({
    startupMs,
    healthMs,
    healthStatus: response.status,
    heapUsedMB: +(after.heapUsed / 1048576).toFixed(1),
    rssMB: +(after.rss / 1048576).toFixed(1),
    externalMB: +(after.external / 1048576).toFixed(1),
    deltaHeapMB: +((after.heapUsed - before.heapUsed) / 1048576).toFixed(1),
  }));
  await server.close();
} else {
  const results = [];
  for (const [name, env] of cases) {
    const childEnv = { ...process.env, ...env, SP_MEMORY_CHILD: '1' };
    const result = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url)], {
      env: childEnv,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    if (result.status !== 0) throw new Error(`${name}: ${result.stderr || result.stdout}`);
    results.push({ name, ...JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)) });
  }
  console.log(JSON.stringify({ ...platformInfo(), results }, null, 2));
}

