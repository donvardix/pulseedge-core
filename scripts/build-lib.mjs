import { rmSync } from 'node:fs';
import { build } from 'esbuild';

async function main() {
  for (const dir of ['dist/shared', 'dist/tracker', 'dist/worker', 'dist/cli']) {
    rmSync(dir, { recursive: true, force: true });
  }
  await build({
    entryPoints: ['src/shared/index.ts'],
    outfile: 'dist/shared/index.js',
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    sourcemap: true,
    packages: 'external',
  });

  await build({
    entryPoints: ['src/tracker/index.ts'],
    outfile: 'dist/tracker/index.js',
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    sourcemap: true,
    packages: 'external',
  });

  await build({
    entryPoints: ['src/worker/index.ts'],
    outfile: 'dist/worker/index.js',
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2022',
    sourcemap: true,
    external: ['cloudflare:*', 'hono', 'hono/*', 'drizzle-orm', 'drizzle-orm/*', 'zod'],
  });

  await build({
    entryPoints: ['src/cli/index.ts'],
    outfile: 'dist/cli/index.js',
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    banner: {
      js: '#!/usr/bin/env node',
    },
    packages: 'external',
  });

  console.log('[pulseedge-core] built dist/shared, dist/tracker, dist/worker, dist/cli');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
