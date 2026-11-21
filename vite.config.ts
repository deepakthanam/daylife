/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { buildManifest } from './scripts/manifest';

/**
 * Emits manifest.json from a typed template so OAuth client ID and the
 * optional public key come from env instead of being hand-edited.
 * Also enforces release-build safety checks.
 */
function extensionManifest(mode: string, env: Record<string, string>): Plugin {
  return {
    name: 'daylife-manifest',
    buildStart() {
      if (mode === 'production' && env.VITE_APPCHECK_DEBUG_TOKEN) {
        this.error(
          'Refusing to build a production bundle while VITE_APPCHECK_DEBUG_TOKEN is set. ' +
            'Debug tokens must never ship in release builds.',
        );
      }
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: JSON.stringify(buildManifest(env, mode), null, 2),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), extensionManifest(mode, env)],
    base: '',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'chrome120',
      sourcemap: mode === 'development',
      minify: mode === 'production',
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: {
          sidepanel: resolve(__dirname, 'sidepanel.html'),
          background: resolve(__dirname, 'src/background/service-worker.ts'),
        },
        output: {
          entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
    test: {
      environment: 'node',
      include: ['src/tests/**/*.test.ts'],
      setupFiles: ['src/tests/setup.ts'],
    },
  };
});
