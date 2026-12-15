import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const isWin = process.platform === 'win32';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function runWranglerSecretPut(envName, secretName, secretValue) {
  const envFlags = envName === 'staging' ? ['--env', 'staging'] : [];
  const result = spawnSync(
    npxCmd,
    ['--yes', 'wrangler', 'secret', 'put', secretName, ...envFlags],
    {
      stdio: ['pipe', 'inherit', 'inherit'],
      input: `${secretValue}\n`,
      env: process.env,
      encoding: 'utf8',
      shell: isWin,
    }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`wrangler secret put ${secretName} (${envName}) exited with ${result.status}`);
  }
}

async function resolveSecret(envKey, promptLabel) {
  const fromEnv = process.env[envKey]?.trim();
  if (fromEnv) return fromEnv;

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(promptLabel);
    const trimmed = answer.trim();
    if (!trimmed) {
      throw new Error(`${envKey} is required.`);
    }
    return trimmed;
  } finally {
    rl.close();
  }
}

async function main() {
  const clientId = await resolveSecret('GOOGLE_CLIENT_ID', 'Enter GOOGLE_CLIENT_ID: ');
  const clientSecret = await resolveSecret(
    'GOOGLE_CLIENT_SECRET',
    'Enter GOOGLE_CLIENT_SECRET: '
  );

  for (const envName of ['staging', 'production']) {
    console.log(`[cf:google-oauth] Uploading Google OAuth secrets to ${envName}...`);
    runWranglerSecretPut(envName, 'GOOGLE_CLIENT_ID', clientId);
    runWranglerSecretPut(envName, 'GOOGLE_CLIENT_SECRET', clientSecret);
  }

  console.log('[cf:google-oauth] Done! Google OAuth is now enabled on staging and production.');
}

main().catch((err) => {
  console.error('[cf:google-oauth] FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
