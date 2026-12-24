// tools/alphaark/fork-training.mjs — compatibility shim (the implementation lives in training/tools/fork-training.mjs).
// Running this path directly keeps working: it invokes the relocated CLI's main() just like `node training/tools/fork-training.mjs`.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../training/tools/fork-training.mjs';

export * from '../../training/tools/fork-training.mjs';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
