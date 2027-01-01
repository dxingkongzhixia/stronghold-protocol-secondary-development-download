// Shared helpers for local baseline tools. This module is development-only and is not part of the server runtime.

export function platformInfo() {
  return { node: process.version, platform: `${process.platform}-${process.arch}` };
}

export async function healthCheck(server) {
  const started = performance.now();
  const response = await fetch(`http://127.0.0.1:${server.port}/healthz`);
  return { response, healthMs: Math.round(performance.now() - started) };
}
