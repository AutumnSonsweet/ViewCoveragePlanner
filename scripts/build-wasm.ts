/**
 * Compiles assembly/rays.ts into src/core/rays-wasm.ts: npm run build:wasm. The result is kept in
 * the repository, so that neither Node nor the bundler has to know of WebAssembly files; a test
 * holds it to its source.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileRays } from './wasm.ts';

const out = fileURLToPath(new URL('../src/core/rays-wasm.ts', import.meta.url));
writeFileSync(out, await compileRays());
