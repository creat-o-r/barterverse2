import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, KeyRound, Sparkles } from 'lucide-react';
import { ModalDialog } from '../components/ModalDialog';
import { api, ApiError } from '../lib/api';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => Promise<void> | void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const DEMO_TRADERS = [
  { label: 'Alice', slug: 'alice', role: 'Photographer · Cameras' },
  { label: 'Ben', slug: 'ben', role: 'Audio & Cycling' },
  { label: 'Chloe', slug: 'chloe', role: 'Designer · Digital' },
  { label: 'Diego', slug: 'diego', role: 'Maker · Tools' },
  { label: 'Admin', slug: 'admin', role: 'Moderator & Learning' },
] as const;

export function AuthModal({ open, onClose, onAuthenticated, onNotify }: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [alias, setAlias] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: () => api.getHealth(),
    enabled: open,
    staleTime: 60_000,
    retry: false,
  });
  const googleEnabled = Boolean(healthQuery.data?.googleOAuthEnabled);
  const demoEnabled = Boolean(healthQuery.data?.demoLoginEnabled);

  async function handleGoogleSignIn() {
    setError(null);
    setGoogleLoading(true);
    try {
      const res = await api.signInGoogle(window.location.origin);
      if (!res?.url) {
        setError('Google OAuth did not return a redirect URL.');
        setGoogleLoading(false);
        return;
      }
      window.location.assign(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await api.signInEmail(email.trim(), password);
      } else {
        await api.signUpEmail(alias.trim(), email.trim(), password);
      }
      await onAuthenticated();
      onNotify(
        'success',
        mode === 'signin' ? 'Signed in' : 'Account created',
        `Welcome to BarterVerse v2, ${mode === 'signup' ? alias.trim() : email.trim()}`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoLogin(slug: string, label: string) {
    setError(null);
    setDemoLoading(slug);
    const candidates = [
      `${slug}@barter.local`,
      `${slug}@barterverse.local`,
      `${slug}@barterverse.app`,
      `${slug}@example.com`,
    ];

    try {
      let lastErr: unknown = null;
      for (const candidateEmail of candidates) {
        try {
          await api.signInEmail(candidateEmail, 'barter1234');
          await onAuthenticated();
          onNotify('success', `Signed in as ${label}`, candidateEmail);
          onClose();
          return;
        } catch (err) {
          lastErr = err;
          if (!(err instanceof ApiError && (err.status === 400 || err.status === 401 || err.status === 404))) {
            break;
          }
        }
      }
      setError(
        lastErr instanceof Error
          ? `${lastErr.message} (Ensure demo traders are seeded.)`
          : 'Demo login failed.'
      );
    } finally {
      setDemoLoading(null);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={mode === 'signin' ? 'Sign in to BarterVerse' : 'Create your BarterVerse account'}
      subtitle="Zero-fee multi-party barter & AI matching"
      size="sm"
    >
      <div className="space-y-5">
        <div className="flex rounded-xl p-1 bg-[var(--bg-subtle)]">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className={`flex-1 bv-btn text-xs py-1.5 ${
              mode === 'signin' ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm' : 'bv-btn-ghost'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 bv-btn text-xs py-1.5 ${
              mode === 'signup' ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm' : 'bv-btn-ghost'
            }`}
          >
            Create Account
          </button>
        </div>

        {googleEnabled ? (
          <div className="space-y-3">
            <button
              type="button"
              disabled={googleLoading || submitting}
              onClick={() => void handleGoogleSignIn()}
              className="bv-btn bv-btn-secondary w-full py-2.5 justify-center font-semibold"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{googleLoading ? 'Redirecting to Google…' : 'Continue with Google'}</span>
            </button>
            <p className="text-[11px] text-center text-[var(--text-muted)]">
              Uses your Google email only — assigns an alias you can edit anytime.
            </p>
            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span className="h-px flex-1 bg-[var(--border-default)]" />
              <span>or</span>
              <span className="h-px flex-1 bg-[var(--border-default)]" />
            </div>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' ? (
            <div>
              <label
                htmlFor="auth-alias"
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
              >
                Alias
              </label>
              <input
                id="auth-alias"
                name="alias"
                type="text"
                autoComplete="nickname"
                required
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="e.g. cedar-fox or Maker42"
                aria-describedby="auth-alias-hint"
                className="bv-input"
                enterKeyHint="next"
              />
              <p
                id="auth-alias-hint"
                className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]"
              >
                Public alias shown to other traders. Pick any handle you like.
              </p>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
            >
              Email
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              required
              autoFocus={mode === 'signin'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="trader@example.com"
              className="bv-input"
              enterKeyHint="next"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() => setShowPw((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-primary)] bg-transparent border-0 cursor-pointer p-0"
                aria-pressed={showPw}
              >
                {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPw ? 'Hide password' : 'Show password'}</span>
              </button>
            </div>
            <input
              id="auth-password"
              name="password"
              type={showPw ? 'text' : 'password'}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="bv-input"
              enterKeyHint="done"
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-lg px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--accent-rose-soft)',
                color: 'var(--accent-rose)',
              }}
            >
              {error}
            </p>
          ) : null}

          <button type="submit" disabled={submitting} className="bv-btn bv-btn-primary w-full py-2.5">
            <KeyRound className="w-4 h-4" />
            <span>
              {submitting
                ? 'Please wait…'
                : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
            </span>
          </button>
        </form>

        {demoEnabled ? (
          <div className="border-t border-[var(--border-default)] pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                1-Click Demo Trader Quick-Login
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">pw: barter1234</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {DEMO_TRADERS.map((trader) => (
                <button
                  key={trader.slug}
                  type="button"
                  disabled={demoLoading !== null}
                  onClick={() => handleDemoLogin(trader.slug, trader.label)}
                  className="bv-btn bv-btn-secondary flex-col items-start text-left px-2.5 py-2 gap-0.5"
                >
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {demoLoading === trader.slug ? 'Signing in…' : trader.label}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)] truncate w-full">
                    {trader.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </ModalDialog>
  );
}
