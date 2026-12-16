import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import * as schema from '../db/schema';
import type { AppPorts } from './ports';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 32 * 1024 * 1024;

/**
 * Hashes a password with native C++ scryptSync (N=16384, r=8, p=1) in `${saltHex}:${keyHex}`
 * format so hashing completes in <4 ms CPU on Cloudflare Workers (`nodejs_compat`), Node, and Bun.
 */
export async function hashPasswordScrypt(password: string): Promise<string> {
  const normalized = password.normalize('NFKC');
  const saltHex = randomBytes(16).toString('hex');
  const key = scryptSync(normalized, saltHex, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `${saltHex}:${key.toString('hex')}`;
}

/**
 * Constant-time password verification against a `${saltHex}:${keyHex}` scrypt hash.
 */
export async function verifyPasswordScrypt({
  hash,
  password,
}: {
  hash: string;
  password: string;
}): Promise<boolean> {
  const parts = hash.split(':');
  if (parts.length !== 2) return false;
  const [saltHex, keyHex] = parts;
  if (!saltHex || !keyHex || keyHex.length !== SCRYPT_KEYLEN * 2) return false;

  let storedKey: Buffer;
  try {
    storedKey = Buffer.from(keyHex, 'hex');
  } catch {
    return false;
  }
  if (storedKey.length !== SCRYPT_KEYLEN) return false;

  const normalized = password.normalize('NFKC');
  const derivedFast = scryptSync(normalized, saltHex, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });

  if (storedKey.length === derivedFast.length && timingSafeEqual(storedKey, derivedFast)) {
    return true;
  }

  // Fallback for seeded/legacy hashes generated with Better Auth's default r=16
  const derivedLegacy = scryptSync(normalized, saltHex, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: 16,
    p: SCRYPT_P,
    maxmem: 128 * SCRYPT_N * 16 * 2,
  });

  return storedKey.length === derivedLegacy.length && timingSafeEqual(storedKey, derivedLegacy);
}

export function createAuth(ports: AppPorts) {
  const baseUrl = ports.baseUrl ?? 'http://localhost:5173';
  const trustedOrigins = Array.from(
    new Set([
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      baseUrl,
    ])
  );

  const hasGoogleOAuth = Boolean(
    ports.googleClientId &&
      ports.googleClientId.trim().length > 0 &&
      ports.googleClientSecret &&
      ports.googleClientSecret.trim().length > 0
  );
  const isProductionEnv = !ports.isDev && ports.environment === 'production';

  return betterAuth({
    appName: 'BarterVerse',
    baseURL: baseUrl,
    secret: ports.authSecret ?? 'barterverse-dev-secret-change-in-production-32chars',
    trustedOrigins,
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'],
      },
    },
    rateLimit: {
      enabled: isProductionEnv,
    },
    database: drizzleAdapter(ports.db.drizzle, {
      provider: 'pg',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      password: {
        hash: hashPasswordScrypt,
        verify: verifyPasswordScrypt,
      },
    },
    ...(ports.sendEmail
      ? {
          emailVerification: {
            sendOnSignUp: true,
            autoSignInAfterVerification: true,
            sendVerificationEmail: async ({ user: u, url }) => {
              await ports.sendEmail!({
                to: u.email,
                subject: 'Verify your BarterVerse email',
                html: `<p>Welcome to BarterVerse, ${u.name || 'Trader'}!</p><p><a href="${url}">Click here to verify your email address</a></p>`,
              });
            },
          },
        }
      : {}),
    databaseHooks: {
      user: {
        create: {
          before: async (u) => ({
            data: {
              ...u,
              emailVerified:
                Boolean(u.emailVerified) ||
                (!ports.isDev && !ports.emailDeliveryConfigured),
            },
          }),
        },
      },
    },
    ...(hasGoogleOAuth
      ? {
          socialProviders: {
            google: {
              clientId: ports.googleClientId!,
              clientSecret: ports.googleClientSecret!,
            },
          },
        }
      : {}),
  });
}

export type AppAuth = ReturnType<typeof createAuth>;
