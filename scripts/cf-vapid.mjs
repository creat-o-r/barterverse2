import { spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';

const isWin = process.platform === 'win32';
const npxCmd = isWin ? 'npx.cmd' : 'npx';
const DEFAULT_SUBJECT = 'mailto:notifications@barterverse.app';

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function parseArgs(argv) {
  let envTarget = 'all';
  let subject = process.env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--env') {
      envTarget = (argv[i + 1] ?? '').trim();
      i++;
    } else if (arg?.startsWith('--env=')) {
      envTarget = arg.slice('--env='.length).trim();
    } else if (arg === '--subject') {
      subject = (argv[i + 1] ?? '').trim();
      i++;
    } else if (arg?.startsWith('--subject=')) {
      subject = arg.slice('--subject='.length).trim();
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (envTarget !== 'all' && envTarget !== 'staging' && envTarget !== 'production') {
    throw new Error(`Invalid --env "${envTarget}". Expected staging, production, or all.`);
  }
  if (!subject.startsWith('mailto:') && !subject.startsWith('https://')) {
    throw new Error('VAPID subject must start with "mailto:" or "https://".');
  }

  const envs = envTarget === 'all' ? ['staging', 'production'] : [envTarget];
  return { envs, subject, dryRun };
}

async function resolveVapidKeyPair() {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim() || '';

  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, generated: false };
  }
  if (envPublic || envPrivate) {
    throw new Error(
      'Both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together (or unset both to auto-generate).'
    );
  }

  const keyPair = await webcrypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const rawPub = new Uint8Array(await webcrypto.subtle.exportKey('raw', keyPair.publicKey));
  const jwkPriv = await webcrypto.subtle.exportKey('jwk', keyPair.privateKey);
  if (!jwkPriv.d) {
    throw new Error('Generated P-256 private key missing JWK d scalar');
  }

  return {
    publicKey: toBase64Url(rawPub),
    privateKey: jwkPriv.d,
    generated: true,
  };
}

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

async function main() {
  const { envs, subject, dryRun } = parseArgs(process.argv.slice(2));
  const { publicKey, privateKey, generated } = await resolveVapidKeyPair();

  console.log(
    `[cf:vapid] ${generated ? 'Generated new' : 'Using provided'} P-256 VAPID key pair.`
  );
  console.log(`[cf:vapid] VAPID_PUBLIC_KEY=${publicKey}`);
  console.log(`[cf:vapid] VAPID_SUBJECT=${subject}`);
  console.log(`[cf:vapid] Target environments: ${envs.join(', ')}`);

  if (dryRun) {
    console.log('[cf:vapid] Dry run enabled — skipped Wrangler secret upload (private key omitted).');
    return;
  }

  for (const envName of envs) {
    console.log(`[cf:vapid] Uploading Web Push VAPID secrets to ${envName}...`);
    runWranglerSecretPut(envName, 'VAPID_PUBLIC_KEY', publicKey);
    runWranglerSecretPut(envName, 'VAPID_PRIVATE_KEY', privateKey);
    runWranglerSecretPut(envName, 'VAPID_SUBJECT', subject);
  }

  console.log(
    `[cf:vapid] Done! Verify webPushConfigured: true at /api/health on: ${envs.join(', ')}.`
  );
}

main().catch((err) => {
  console.error('[cf:vapid] FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
