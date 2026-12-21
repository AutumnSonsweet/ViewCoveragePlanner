import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * What the built page may load: its own files. Models never leave the machine. The dev server
 * injects inline scripts and styles, so it goes without.
 */
const CONTENT_POLICY = [
  "default-src 'none'",
  // WebAssembly: the ray queries, and the decoders of compressed models.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  // Textures and buffers of the model that is open, read from memory.
  "connect-src 'self' blob: data:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function contentPolicy(): Plugin {
  return {
    name: 'vcp-csp',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, { server }) =>
        html.replace(
          '<!--csp-->',
          server ? '' : `<meta http-equiv="Content-Security-Policy" content="${CONTENT_POLICY}" />`,
        ),
    },
  };
}

/** THIRD_PARTY_NOTICES.md next to the page, as text, for the link under 关于. */
function notices(): Plugin {
  const name = 'third-party-notices.txt';
  const source = () => readFileSync(new URL('./THIRD_PARTY_NOTICES.md', import.meta.url));
  return {
    name: 'vcp-notices',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: name, source: source() });
    },
    configureServer(server) {
      server.middlewares.use(`/${name}`, (_request, response) => {
        response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        response.end(source());
      });
    },
  };
}

/**
 * draco3d has one decoder for Node and browsers alike. Only under Node does it read its files
 * with node:fs, and the page hands it the bytes, so in the page node:fs is an empty module.
 */
function dracoInBrowsers(): Plugin {
  const empty = '\0vcp-no-fs';
  return {
    name: 'vcp-draco',
    enforce: 'pre',
    resolveId: (id, importer) =>
      id === 'node:fs' && importer?.replaceAll('\\', '/').endsWith('/draco_decoder_nodejs.js')
        ? empty
        : null,
    load: (id) => (id === empty ? 'export {};' : null),
  };
}

/**
 * Cross-origin isolation lets the ray threads share one copy of the model. Static hosts mostly
 * cannot send these headers, so the page is served without them, as it will be there;
 * VCP_ISOLATION=on turns them on to compare.
 */
const ISOLATION =
  process.env.VCP_ISOLATION !== 'on'
    ? {}
    : {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      };

export default defineConfig({
  // Relative, so the built page works from any folder or path.
  base: './',
  plugins: [contentPolicy(), notices(), dracoInBrowsers()],
  worker: { format: 'es', plugins: () => [dracoInBrowsers()] },
  build: {
    target: ['es2022', 'safari16.4', 'chrome113', 'firefox115', 'edge113'],
    cssTarget: ['safari16.4', 'chrome113', 'firefox115', 'edge113'],
    // The polyfill would fetch() modules, which the content policy has no reason to allow.
    modulePreload: { polyfill: false },
    // The page's own chunk is about 800 kB, three.js 613 kB of it, all needed for the first view.
    chunkSizeWarningLimit: 820,
  },
  server: { headers: ISOLATION },
  preview: { headers: ISOLATION },
});
