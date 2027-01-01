// tools/runtime-baseline.mjs — 本地启动与健康检查基线。
// 只用于开发测量，不参与正式服务器启动路径。
import { startServer } from '../server/index.js';
import { healthCheck, platformInfo } from './baseline-helpers.mjs';

const samples = Number.parseInt(process.env.SP_BASELINE_SAMPLES || '3', 10);
const count = Number.isFinite(samples) && samples > 0 ? Math.min(samples, 20) : 3;

async function measure(assetIndex) {
  const startupMs = [];
  const healthMs = [];
  for (let i = 0; i < count; i++) {
    const started = performance.now();
    const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex });
    startupMs.push(Math.round(performance.now() - started));
    const { response, healthMs: elapsed } = await healthCheck(server);
    healthMs.push(elapsed);
    await server.close();
    if (response.status !== 200) throw new Error(`/healthz returned HTTP ${response.status}`);
  }
  return { assetIndex, startupMs, healthMs };
}

const result = {
  ...platformInfo(),
  samples: count,
  default: await measure(true),
  withoutAssetIndex: await measure(false),
};
console.log(JSON.stringify(result, null, 2));

