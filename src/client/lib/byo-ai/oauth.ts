import type { ByoAiConnection, ByoAiProvider } from './types';

const PKCE_SESSION_KEY = 'barterverse.byo_ai.pkce.v1';

interface PkcePendingState {
  provider: Extract<ByoAiProvider, 'openrouter_pkce' | 'chatgpt_oauth' | 'huggingface_oauth'>;
  state: string;
  codeVerifier: string;
  redirectUri: string;
  clientId?: string;
  model: string;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const random = new Uint8Array(48);
  crypto.getRandomValues(random);
  const verifier = base64UrlEncode(random);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

function getCallbackUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export async function startOpenRouterPkce(model: string): Promise<void> {
  const { verifier, challenge } = await generatePkcePair();
  const state = crypto.randomUUID();
  const redirectUri = getCallbackUrl();

  const pending: PkcePendingState = {
    provider: 'openrouter_pkce',
    state,
    codeVerifier: verifier,
    redirectUri,
    model,
  };
  sessionStorage.setItem(PKCE_SESSION_KEY, JSON.stringify(pending));

  const authUrl = new URL('https://openrouter.ai/auth');
  authUrl.searchParams.set('callback_url', redirectUri);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);
  window.location.assign(authUrl.toString());
}

export async function startChatGptPkce(opts: {
  model: string;
  clientId?: string;
}): Promise<void> {
  const { verifier, challenge } = await generatePkcePair();
  const state = crypto.randomUUID();
  const redirectUri = getCallbackUrl();
  const clientId = opts.clientId?.trim() || 'app_EMoamEEZ73f0CkXaXp7hrann';

  const pending: PkcePendingState = {
    provider: 'chatgpt_oauth',
    state,
    codeVerifier: verifier,
    redirectUri,
    clientId,
    model: opts.model,
  };
  sessionStorage.setItem(PKCE_SESSION_KEY, JSON.stringify(pending));

  const authUrl = new URL('https://auth.openai.com/oauth/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'openid profile email chatgpt.tokens.use.direct');
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);
  window.location.assign(authUrl.toString());
}

export async function startHuggingFacePkce(opts: {
  model: string;
  clientId: string;
}): Promise<void> {
  const { verifier, challenge } = await generatePkcePair();
  const state = crypto.randomUUID();
  const redirectUri = getCallbackUrl();

  const pending: PkcePendingState = {
    provider: 'huggingface_oauth',
    state,
    codeVerifier: verifier,
    redirectUri,
    clientId: opts.clientId.trim(),
    model: opts.model,
  };
  sessionStorage.setItem(PKCE_SESSION_KEY, JSON.stringify(pending));

  const authUrl = new URL('https://huggingface.co/oauth/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', opts.clientId.trim());
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'openid profile inference-api');
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);
  window.location.assign(authUrl.toString());
}

export async function consumeOAuthCallback(): Promise<{
  connection?: ByoAiConnection;
  error?: string;
} | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const oauthError = url.searchParams.get('error');
  const returnedState = url.searchParams.get('state');

  if (!code && !oauthError) {
    return null;
  }

  const rawPending = sessionStorage.getItem(PKCE_SESSION_KEY);
  sessionStorage.removeItem(PKCE_SESSION_KEY);

  // Clean URL query params cleanly without reloading
  url.searchParams.delete('code');
  url.searchParams.delete('state');
  url.searchParams.delete('error');
  url.searchParams.delete('error_description');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);

  if (oauthError) {
    return { error: `OAuth error: ${oauthError}` };
  }

  if (!rawPending || !code) {
    return { error: 'OAuth callback missing pending PKCE state.' };
  }

  let pending: PkcePendingState;
  try {
    pending = JSON.parse(rawPending) as PkcePendingState;
  } catch {
    return { error: 'Corrupted PKCE session state.' };
  }

  if (returnedState && returnedState !== pending.state) {
    return { error: 'OAuth state mismatch. Please retry.' };
  }

  try {
    if (pending.provider === 'openrouter_pkce') {
      const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          code_verifier: pending.codeVerifier,
          code_challenge_method: 'S256',
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        return { error: `OpenRouter key exchange failed (${res.status}): ${msg}` };
      }
      const data = (await res.json()) as { key?: string };
      if (!data.key) {
        return { error: 'OpenRouter did not return an API key.' };
      }
      return {
        connection: {
          provider: 'openrouter_pkce',
          label: 'OpenRouter (PKCE)',
          model: pending.model,
          apiKey: data.key,
          connectedAt: new Date().toISOString(),
        },
      };
    }

    if (pending.provider === 'chatgpt_oauth') {
      const res = await fetch('https://auth.openai.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: pending.clientId ?? '',
          code,
          code_verifier: pending.codeVerifier,
          redirect_uri: pending.redirectUri,
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        return { error: `ChatGPT OAuth token exchange failed (${res.status}): ${msg}` };
      }
      const data = (await res.json()) as { access_token?: string };
      if (!data.access_token) {
        return { error: 'ChatGPT OAuth did not return an access_token.' };
      }
      return {
        connection: {
          provider: 'chatgpt_oauth',
          label: 'ChatGPT OAuth',
          model: pending.model,
          accessToken: data.access_token,
          connectedAt: new Date().toISOString(),
        },
      };
    }

    if (pending.provider === 'huggingface_oauth') {
      const res = await fetch('https://huggingface.co/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: pending.clientId ?? '',
          code,
          code_verifier: pending.codeVerifier,
          redirect_uri: pending.redirectUri,
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        return { error: `Hugging Face OAuth failed (${res.status}): ${msg}` };
      }
      const data = (await res.json()) as { access_token?: string };
      if (!data.access_token) {
        return { error: 'Hugging Face OAuth did not return an access_token.' };
      }
      return {
        connection: {
          provider: 'huggingface_oauth',
          label: 'Hugging Face OAuth',
          model: pending.model,
          accessToken: data.access_token,
          connectedAt: new Date().toISOString(),
        },
      };
    }
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'OAuth token exchange failed.',
    };
  }

  return null;
}
