import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function parseArgs(argv) {
  let envName = 'staging';
  let skipSmoke = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--env' && argv[i + 1]) {
      envName = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--env=')) {
      envName = arg.slice('--env='.length);
    } else if (arg === '--skip-smoke') {
      skipSmoke = true;
    }
  }
  if (envName !== 'staging' && envName !== 'production') {
    throw new Error(`Unsupported --env "${envName}". Use "staging" or "production".`);
  }
  return { envName, skipSmoke };
}

function runCommand(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    stdio: options.input !== undefined ? ['pipe', 'inherit', 'inherit'] : 'inherit',
    input: options.input,
    env: options.env ?? process.env,
    encoding: 'utf8',
    shell: isWin && cmd.endsWith('.cmd'),
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${result.status}`);
  }
}

async function resolveDatabaseUrl() {
  const existing = process.env.DATABASE_URL?.trim();
  if (existing) return existing;

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question('Enter Neon DATABASE_URL (postgres://...): ');
    const trimmed = answer.trim();
    if (!trimmed) {
      throw new Error('DATABASE_URL is required.');
    }
    return trimmed;
  } finally {
    rl.close();
  }
}

async function main() {
  const { envName, skipSmoke } = parseArgs(process.argv.slice(2));
  const envFlags = envName === 'staging' ? ['--env', 'staging'] : [];
  const workerUrl =
    envName === 'staging'
      ? 'https://barterverse2-staging.tlayenplatform.workers.dev'
      : 'https://barterverse2.tlayenplatform.workers.dev';

  console.log(`[cf:setup] Target environment: ${envName} (${workerUrl})`);

  const databaseUrl = await resolveDatabaseUrl();
  const authSecret =
    process.env.BETTER_AUTH_SECRET?.trim() || randomBytes(32).toString('hex');

  console.log('[cf:setup] 1/4 Building client assets...');
  runCommand(npmCmd, ['run', 'build']);

  console.log(`[cf:setup] 2/4 Deploying Worker (${envName})...`);
  runCommand(npxCmd, ['--yes', 'wrangler', 'deploy', ...envFlags]);

  console.log(`[cf:setup] 3/4 Uploading DATABASE_URL & BETTER_AUTH_SECRET (${envName})...`);
  runCommand(npxCmd, ['--yes', 'wrangler', 'secret', 'put', 'DATABASE_URL', ...envFlags], {
    input: `${databaseUrl}\n`,
  });
  runCommand(npxCmd, ['--yes', 'wrangler', 'secret', 'put', 'BETTER_AUTH_SECRET', ...envFlags], {
    input: `${authSecret}\n`,
  });

  if (!skipSmoke) {
    console.log(`[cf:setup] 4/4 Running smoke check against ${workerUrl}...`);
    runCommand('node', ['scripts/smoke.mjs', workerUrl], {
      env: { ...process.env, SMOKE_BASE_URL: workerUrl },
    });
  } else {
    console.log('[cf:setup] 4/4 Skipped smoke check (--skip-smoke).');
  }

  console.log(`[cf:setup] Done! Live URL: ${workerUrl}`);
}

main().catch((err) => {
  console.error('[cf:setup] FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
