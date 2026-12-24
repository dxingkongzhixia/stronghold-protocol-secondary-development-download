// tools/alphaark/act2-teacher.mjs — compatibility shim (the implementation lives in training/tools/act2-teacher.mjs).
// Running this path directly keeps working; worker threads are spawned by the relocated module itself.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { runAct2TeacherCli } from '../../training/tools/act2-teacher.mjs';

export * from '../../training/tools/act2-teacher.mjs';

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runAct2TeacherCli();
