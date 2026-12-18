import { webcrypto } from 'node:crypto';

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function main() {
  const keyPair = await webcrypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const rawPub = new Uint8Array(await webcrypto.subtle.exportKey('raw', keyPair.publicKey));
  const jwkPriv = await webcrypto.subtle.exportKey('jwk', keyPair.privateKey);
  if (!jwkPriv.d) {
    throw new Error('Exported private key missing d scalar');
  }

  console.log('# Add these to .env / .dev.vars / Cloudflare Worker secrets:');
  console.log(`VAPID_PUBLIC_KEY=${toBase64Url(rawPub)}`);
  console.log(`VAPID_PRIVATE_KEY=${jwkPriv.d}`);
  console.log('VAPID_SUBJECT=mailto:notifications@barterverse.app');
}

main().catch((err) => {
  console.error('[pwa:vapid] failed:', err);
  process.exit(1);
});
