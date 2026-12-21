/** Compiles the AssemblyScript to the text of src/core/rays-wasm.ts. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What is used of the compiler. Its own types declare a `console` and more for everyone. */
interface Compiler {
  main(
    options: string[],
    files: {
      readFile: (name: string) => string | null;
      writeFile: (name: string, contents: string | Uint8Array) => void;
      listFiles: () => string[];
    },
  ): Promise<{ error: Error | null; stderr: { toString(): string } }>;
}
const COMPILER: string = 'assemblyscript/asc';

const SOURCE = fileURLToPath(new URL('../assembly/rays.ts', import.meta.url));

export async function compileRays(): Promise<string> {
  const asc = ((await import(COMPILER)) as { default: Compiler }).default;
  let binary: Uint8Array | null = null;
  const { error, stderr } = await asc.main(
    'rays.ts -O3 --converge --noAssert --runtime stub --enable simd --outFile rays.wasm'.split(' '),
    {
      readFile: (name) => (name === 'rays.ts' ? readFileSync(SOURCE, 'utf8') : null),
      writeFile: (name, contents) => {
        if (name === 'rays.wasm') binary = contents as Uint8Array;
      },
      listFiles: () => [],
    },
  );
  if (error || !binary) throw new Error(`rays.ts does not compile: ${stderr.toString()}`);
  const base64 = Buffer.from(binary).toString('base64');
  return `/** assembly/rays.ts, compiled by scripts/build-wasm.ts: do not edit. */\nexport const RAYS_WASM =\n  '${base64}';\n`;
}
