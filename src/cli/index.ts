import { existsSync, mkdirSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PACKAGE_ROOT = resolve(__dirname, '../..');

interface CliArgs {
  command: 'init' | 'sync' | 'help';
  dir: string;
  basePath: string;
  force: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const commandRaw = argv[0];
  const command: CliArgs['command'] =
    commandRaw === 'init' || commandRaw === 'sync' ? commandRaw : 'help';

  let dir = 'modules/analytics';
  let basePath = '/pulseedge-analytics';
  let force = false;

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) {
      dir = argv[++i];
    } else if (arg === '--base-path' && argv[i + 1]) {
      basePath = argv[++i];
    } else if (arg === '--force') {
      force = true;
    }
  }

  return { command, dir, basePath, force };
}

function syncDrizzleMigrations(targetDir: string): string[] {
  const srcDrizzle = join(PACKAGE_ROOT, 'drizzle');
  const dstDrizzle = join(targetDir, 'drizzle');
  const dstMeta = join(dstDrizzle, 'meta');
  mkdirSync(dstMeta, { recursive: true });

  const copied: string[] = [];
  for (const entry of readdirSync(srcDrizzle)) {
    if (entry.endsWith('.sql')) {
      copyFileSync(join(srcDrizzle, entry), join(dstDrizzle, entry));
      copied.push(`drizzle/${entry}`);
    }
  }

  const srcMeta = join(srcDrizzle, 'meta');
  if (existsSync(srcMeta)) {
    for (const entry of readdirSync(srcMeta)) {
      copyFileSync(join(srcMeta, entry), join(dstMeta, entry));
      copied.push(`drizzle/meta/${entry}`);
    }
  }

  return copied;
}

function syncAgentGuide(targetDir: string): void {
  const srcGuide = join(PACKAGE_ROOT, 'ai', 'AGENT_GUIDE.md');
  const dstGuide = join(targetDir, 'AGENTS.md');
  copyFileSync(srcGuide, dstGuide);
}

function writeIfMissing(filePath: string, content: string, force: boolean): boolean {
  if (existsSync(filePath) && !force) {
    return false;
  }
  writeFileSync(filePath, content, 'utf8');
  return true;
}

function runInit(targetDir: string, displayDir: string, basePath: string, force: boolean): void {
  mkdirSync(targetDir, { recursive: true });

  const cleanBase = basePath.startsWith('/') ? basePath : `/${basePath}`;

  const indexTs = `import {
  createPulseEdge,
  SiteTrackerDO,
  type PulseEdgeEnv,
} from 'pulseedge-core/worker';
import { customPages } from './custom-pages';

export { SiteTrackerDO };

export const pulseedge = createPulseEdge({
  basePath: '${cleanBase}',
  planMode: 'free',
  defaultSite: {
    name: 'My Site',
    domain: 'example.com',
    allowLocalhost: true,
  },
  customPages,
});

export async function runAnalyticsCron(env: PulseEdgeEnv, ctx: ExecutionContext): Promise<void> {
  await pulseedge.cron(env, ctx);
}
`;

  const eventsTs = `import type { EventMap } from 'pulseedge-core/shared';

export interface SiteEvents extends EventMap {
  cta_clicked: { location: string };
}
`;

  const customPagesTs = `import type { CustomPageDefinition } from 'pulseedge-core/worker';

// Define custom sidebar pages here using defineCustomPage(), statStrip(), dataTable(), areaChart(), barChart(), etc.
// See modules/analytics/AGENTS.md (Recipe 3) for complete examples.
export const customPages: CustomPageDefinition[] = [];
`;

  writeIfMissing(join(targetDir, 'index.ts'), indexTs, force);
  writeIfMissing(join(targetDir, 'events.ts'), eventsTs, force);
  writeIfMissing(join(targetDir, 'custom-pages.ts'), customPagesTs, force);

  const syncedMigrations = syncDrizzleMigrations(targetDir);
  syncAgentGuide(targetDir);

  console.log(`[pulseedge-core] initialized analytics module in ${targetDir}`);
  console.log(`  - synced migrations: ${syncedMigrations.join(', ')}`);
  console.log('  - synced AGENTS.md');
  console.log('');
  console.log('Next steps:');
  console.log('  1. Add bindings to wrangler.jsonc:');
  console.log('     - d1_databases: { binding: "ANALYTICS_DB", database_name: "analytics-db", migrations_dir: "' + displayDir.replace(/\\/g, '/') + '/drizzle" }');
  console.log('     - durable_objects.bindings: { name: "ANALYTICS_DO", class_name: "SiteTrackerDO" }');
  console.log('     - migrations: [{ tag: "v1", new_sqlite_classes: ["SiteTrackerDO"] }]');
  console.log('     - triggers.crons: ["0 3 * * *"]');
  console.log(`     - assets.run_worker_first (if using Static Assets): true (for zero-HTML-edit wrap() injection on static HTML) or ["${cleanBase}", "${cleanBase}/*"]`);
  console.log('  2. Wire your Worker entrypoint with pulseedge.wrap(request, env, ctx, handler), runAnalyticsCron, and export { SiteTrackerDO }.');
  console.log('  3. Set secrets in .dev.vars / Cloudflare Secrets:');
  console.log('     PULSEEDGE_ADMIN_USER=admin');
  console.log('     PULSEEDGE_ADMIN_PASSWORD=your-strong-password');
  console.log('     PULSEEDGE_JWT_SECRET=your-random-hex-secret');
  console.log('  4. Apply migrations locally:');
  console.log('     npx wrangler d1 migrations apply ANALYTICS_DB --local');
}

function runSync(targetDir: string): void {
  if (!existsSync(targetDir)) {
    console.error(`ERROR: directory "${targetDir}" does not exist. Run "npx pulseedge-core init" first.`);
    process.exit(1);
  }
  const syncedMigrations = syncDrizzleMigrations(targetDir);
  syncAgentGuide(targetDir);
  console.log(`[pulseedge-core] synced ${targetDir}:`);
  console.log(`  - migrations: ${syncedMigrations.join(', ')}`);
  console.log('  - AGENTS.md updated');
}

function printHelp(): void {
  console.log(`pulseedge-core CLI

Usage:
  npx pulseedge-core init [--dir modules/analytics] [--base-path /pulseedge-analytics] [--force]
  npx pulseedge-core sync [--dir modules/analytics]
`);
}

const args = parseArgs(process.argv.slice(2));
const resolvedDir = resolve(process.cwd(), args.dir);

if (args.command === 'init') {
  runInit(resolvedDir, args.dir, args.basePath, args.force);
} else if (args.command === 'sync') {
  runSync(resolvedDir);
} else {
  printHelp();
}
