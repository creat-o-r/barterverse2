import { useEffect, useId, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Key,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ModalDialog } from '../components/ModalDialog';
import { checkNanoAvailability } from '../lib/byo-ai/browser-nano';
import { discoverByoModels } from '../lib/byo-ai/models';
import {
  startChatGptPkce,
  startHuggingFacePkce,
  startOpenRouterPkce,
} from '../lib/byo-ai/oauth';
import { connectPuterPopup, testByoConnection } from '../lib/byo-ai/runtime';
import {
  BYO_PROVIDER_META,
  type ByoAiConnection,
  type ByoAiProvider,
  type NanoAvailabilityResult,
} from '../lib/byo-ai/types';

export interface ByoAiSettingsPanelProps {
  active: boolean;
  connection: ByoAiConnection | null;
  onSaveConnection: (conn: ByoAiConnection | null) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
  onCancel?: () => void;
  onDone?: () => void;
}

interface ConnectAIModalProps {
  open: boolean;
  onClose: () => void;
  connection: ByoAiConnection | null;
  onSaveConnection: (conn: ByoAiConnection | null) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const PROVIDER_ORDER: ByoAiProvider[] = [
  'openrouter_pkce',
  'chatgpt_oauth',
  'huggingface_oauth',
  'puter_js',
  'chrome_nano',
  'ollama_local',
  'openai_key',
  'anthropic_key',
  'gemini_key',
  'groq_key',
];

export function ByoAiSettingsPanel({
  active,
  connection,
  onSaveConnection,
  onNotify,
  onCancel,
  onDone,
}: ByoAiSettingsPanelProps) {
  const [selected, setSelected] = useState<ByoAiProvider>(
    connection?.provider ?? 'openrouter_pkce'
  );
  const [model, setModel] = useState(
    connection?.model ?? BYO_PROVIDER_META['openrouter_pkce'].defaultModel
  );
  const [apiKey, setApiKey] = useState(connection?.apiKey ?? '');
  const [endpointUrl, setEndpointUrl] = useState(
    connection?.endpointUrl ?? 'http://localhost:11434'
  );
  const [oauthClientId, setOauthClientId] = useState('');
  const [useProxy, setUseProxy] = useState(Boolean(connection?.useProxy));
  const [nanoStatus, setNanoStatus] = useState<NanoAvailabilityResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<string[] | null>(null);
  const [discoverySource, setDiscoverySource] = useState<'live' | 'fallback' | null>(null);
  const [discoveryNote, setDiscoveryNote] = useState<string | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const idPrefix = useId();
  const datalistId = `${idPrefix}-models`;

  useEffect(() => {
    if (!active) return;
    void checkNanoAvailability().then(setNanoStatus);
  }, [active]);

  async function refreshModelsFor(
    provider: ByoAiProvider,
    overrides?: { apiKey?: string; endpointUrl?: string; useProxy?: boolean }
  ) {
    const providerMeta = BYO_PROVIDER_META[provider];
    if (!providerMeta.supportsLiveModelDiscovery) {
      setDiscoveredModels(null);
      setDiscoverySource(null);
      setDiscoveryNote(null);
      return;
    }

    setFetchingModels(true);
    setDiscoveryNote(null);
    try {
      const res = await discoverByoModels({
        provider,
        apiKey: overrides?.apiKey ?? (connection?.provider === provider ? connection.apiKey : apiKey),
        accessToken: connection?.provider === provider ? connection.accessToken : undefined,
        endpointUrl: overrides?.endpointUrl ?? endpointUrl,
        useProxy: overrides?.useProxy ?? useProxy,
      });
      setDiscoveredModels(res.models);
      setDiscoverySource(res.source);
      setDiscoveryNote(res.note ?? null);
    } finally {
      setFetchingModels(false);
    }
  }

  useEffect(() => {
    if (!active) return;
    const providerMeta = BYO_PROVIDER_META[selected];
    const hasCreds =
      selected === 'openrouter_pkce' ||
      selected === 'ollama_local' ||
      Boolean(apiKey.trim()) ||
      Boolean(connection?.provider === selected && (connection.apiKey || connection.accessToken));
    if (providerMeta.supportsLiveModelDiscovery && hasCreds) {
      void refreshModelsFor(selected);
    } else {
      setDiscoveredModels(null);
      setDiscoverySource(null);
      setDiscoveryNote(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, selected]);

  function handleSelectProvider(provider: ByoAiProvider) {
    setSelected(provider);
    setModel(
      connection?.provider === provider
        ? connection.model
        : BYO_PROVIDER_META[provider].defaultModel
    );
    setTestResult(null);
    setDiscoveredModels(null);
    setDiscoverySource(null);
    setDiscoveryNote(null);
  }

  async function handleConnect() {
    setBusy(true);
    setTestResult(null);
    const meta = BYO_PROVIDER_META[selected];
    try {
      if (selected === 'openrouter_pkce') {
        await startOpenRouterPkce(model.trim() || meta.defaultModel);
        return;
      }
      if (selected === 'chatgpt_oauth') {
        await startChatGptPkce({
          model: model.trim() || meta.defaultModel,
          clientId: oauthClientId,
        });
        return;
      }
      if (selected === 'huggingface_oauth') {
        if (!oauthClientId.trim()) {
          throw new Error('Enter your Hugging Face OAuth Client ID before launching PKCE.');
        }
        await startHuggingFacePkce({
          model: model.trim() || meta.defaultModel,
          clientId: oauthClientId,
        });
        return;
      }
      if (selected === 'puter_js') {
        const conn = await connectPuterPopup(model.trim() || meta.defaultModel);
        onSaveConnection(conn);
        onNotify('success', 'Connected Puter.js', `Active model: ${conn.model}`);
        onDone?.();
        return;
      }
      if (selected === 'chrome_nano') {
        const status = await checkNanoAvailability();
        setNanoStatus(status);
        if (!status.available) {
          setTestResult({ ok: false, message: status.reason });
          return;
        }
        const conn: ByoAiConnection = {
          provider: 'chrome_nano',
          label: meta.shortName,
          model: 'gemini-nano',
          connectedAt: new Date().toISOString(),
        };
        onSaveConnection(conn);
        onNotify('success', 'Chrome Gemini Nano enabled', status.reason);
        onDone?.();
        return;
      }
      if (selected === 'ollama_local') {
        const conn: ByoAiConnection = {
          provider: 'ollama_local',
          label: meta.shortName,
          model: model.trim() || meta.defaultModel,
          endpointUrl: endpointUrl.trim() || 'http://localhost:11434',
          useProxy,
          connectedAt: new Date().toISOString(),
        };
        onSaveConnection(conn);
        onNotify('success', 'Local Ollama saved', `${conn.endpointUrl} (${conn.model})`);
        onDone?.();
        return;
      }

      // Direct BYO API keys
      if (!apiKey.trim()) {
        throw new Error('Please paste your API key.');
      }
      const conn: ByoAiConnection = {
        provider: selected,
        label: meta.shortName,
        model: model.trim() || meta.defaultModel,
        apiKey: apiKey.trim(),
        useProxy,
        connectedAt: new Date().toISOString(),
      };
      onSaveConnection(conn);
      onNotify('success', `${meta.shortName} connected`, 'Stored strictly in browser localStorage.');
      onDone?.();
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to connect provider.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestActive() {
    if (!connection) return;
    setBusy(true);
    try {
      const res = await testByoConnection(connection);
      setTestResult(res);
    } finally {
      setBusy(false);
    }
  }

  const meta = BYO_PROVIDER_META[selected];
  const modelSuggestions = discoveredModels?.length ? discoveredModels : meta.suggestedModels;
  const chipModels = modelSuggestions.slice(0, 8);

  return (
      <div className="space-y-5">
        {connection ? (
          <div
            className="rounded-xl p-3.5 border flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--accent-emerald-soft)',
              borderColor: 'color-mix(in srgb, var(--accent-emerald) 35%, transparent)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-5 h-5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                  Active: {connection.label} ({connection.model})
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Powers Deep Match Rerank, Quick-List Assist &amp; Personal Rationales
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleTestActive}
                className="bv-btn bv-btn-secondary text-xs py-1.5"
              >
                <PlugZap className="w-3.5 h-3.5" />
                <span>Test</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveConnection(null);
                  setTestResult(null);
                  onNotify('info', 'BYO-AI disconnected', 'Cleared from browser localStorage.');
                }}
                className="bv-btn bv-btn-danger text-xs py-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Provider list */}
          <div className="md:col-span-5 space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Choose AI Provider
            </p>
            {PROVIDER_ORDER.map((id) => {
              const p = BYO_PROVIDER_META[id];
              const isSelected = selected === id;
              const isActive = connection?.provider === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectProvider(id)}
                  className={`w-full text-left rounded-xl px-3 py-2 border transition cursor-pointer flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] capitalize">
                      {p.authKind === 'oauth'
                        ? 'PKCE OAuth'
                        : p.authKind === 'device'
                          ? 'On-device / Local'
                          : p.authKind === 'popup'
                            ? 'Lazy popup'
                            : 'Browser API key'}
                    </div>
                  </div>
                  {isActive ? (
                    <span
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: 'var(--accent-emerald-soft)',
                        color: 'var(--accent-emerald)',
                      }}
                    >
                      Active
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Configuration panel */}
          <div className="md:col-span-7 bv-card p-4 space-y-4">
            <div className="flex items-start gap-2.5">
              <Brain className="w-5 h-5 text-[var(--brand-primary)] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">{meta.name}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{meta.description}</p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor={`${idPrefix}-model`}
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Model ID (any newer or custom ID accepted)
                </label>
                {meta.supportsLiveModelDiscovery ? (
                  <button
                    type="button"
                    disabled={fetchingModels}
                    onClick={() => void refreshModelsFor(selected)}
                    className="bv-btn bv-btn-ghost text-[11px] px-2 py-0.5"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${fetchingModels ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {fetchingModels
                        ? 'Fetching…'
                        : discoverySource === 'live' && discoveredModels
                          ? `Live (${discoveredModels.length})`
                          : 'Fetch Latest Models'}
                    </span>
                  </button>
                ) : null}
              </div>
              <input
                id={`${idPrefix}-model`}
                type="text"
                list={datalistId}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="bv-input font-mono text-xs"
              />
              <datalist id={datalistId}>
                {modelSuggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {chipModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModel(m)}
                    className={`text-[11px] px-2 py-0.5 rounded-full border cursor-pointer ${
                      model === m
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] font-semibold'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {discoveryNote ? (
                <p className="text-[11px] text-[var(--text-muted)] mt-1.5">{discoveryNote}</p>
              ) : null}
            </div>

            {selected === 'chrome_nano' && nanoStatus ? (
              <div
                className="rounded-lg p-3 text-xs flex items-start gap-2"
                style={{
                  backgroundColor: nanoStatus.available
                    ? 'var(--accent-emerald-soft)'
                    : 'var(--accent-amber-soft)',
                  color: nanoStatus.available ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                }}
              >
                <Cpu className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    {nanoStatus.available ? 'Gemini Nano Available' : 'Gemini Nano Unavailable'}
                  </p>
                  <p className="mt-0.5 opacity-90">{nanoStatus.reason}</p>
                </div>
              </div>
            ) : null}

            {selected === 'ollama_local' ? (
              <div>
                <label
                  htmlFor={`${idPrefix}-ollama-url`}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Ollama Endpoint
                </label>
                <input
                  id={`${idPrefix}-ollama-url`}
                  type="url"
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  className="bv-input font-mono text-xs"
                  placeholder="http://localhost:11434"
                />
              </div>
            ) : null}

            {(selected === 'chatgpt_oauth' || selected === 'huggingface_oauth') ? (
              <div>
                <label
                  htmlFor={`${idPrefix}-oauth-client-id`}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  {selected === 'huggingface_oauth'
                    ? 'Hugging Face OAuth Client ID (required)'
                    : 'OpenAI Dynamic Client ID (optional override)'}
                </label>
                <input
                  id={`${idPrefix}-oauth-client-id`}
                  type="text"
                  value={oauthClientId}
                  onChange={(e) => setOauthClientId(e.target.value)}
                  className="bv-input font-mono text-xs"
                  placeholder={
                    selected === 'chatgpt_oauth'
                      ? 'Default public ChatGPT PKCE client'
                      : 'hf_oauth_client_id'
                  }
                />
              </div>
            ) : null}

            {meta.authKind === 'apikey' ? (
              <div>
                <label
                  htmlFor={`${idPrefix}-api-key`}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  API Key (stored only in browser localStorage)
                </label>
                <input
                  id={`${idPrefix}-api-key`}
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="bv-input font-mono text-xs"
                  autoComplete="off"
                />
              </div>
            ) : null}

            {selected !== 'chrome_nano' && selected !== 'puter_js' ? (
              <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useProxy}
                  onChange={(e) => setUseProxy(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">
                    Route via stateless pass-through proxy
                  </strong>{' '}
                  (<code>POST /api/byo-ai/proxy</code> — useful if an upstream endpoint blocks
                  browser CORS; zero logging/persistence).
                </span>
              </label>
            ) : null}

            <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5 text-[11px] text-[var(--text-muted)] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
              <span>
                <strong>Trust Boundary:</strong> Client BYO-AI scores save exclusively to your
                private <code>user_match_overrides</code> — never shared global{' '}
                <code>match_edges</code>. Never proxy consumer Claude.ai session tokens.
              </span>
            </div>

            {testResult ? (
              <p
                className="rounded-lg px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: testResult.ok
                    ? 'var(--accent-emerald-soft)'
                    : 'var(--accent-rose-soft)',
                  color: testResult.ok ? 'var(--accent-emerald)' : 'var(--accent-rose)',
                }}
              >
                {testResult.message}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              {onCancel ? (
                <button type="button" onClick={onCancel} className="bv-btn bv-btn-secondary">
                  Cancel
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={handleConnect}
                className="bv-btn bv-btn-primary"
              >
                {meta.authKind === 'oauth' ? (
                  <ExternalLink className="w-4 h-4" />
                ) : (
                  <Key className="w-4 h-4" />
                )}
                <span>
                  {busy
                    ? 'Connecting…'
                    : meta.authKind === 'oauth'
                      ? `Continue with ${meta.shortName}`
                      : `Save & Connect ${meta.shortName}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
  );
}

export function ConnectAIModal({
  open,
  onClose,
  connection,
  onSaveConnection,
  onNotify,
}: ConnectAIModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Zero-Vault Client BYO-AI"
      subtitle="Keys & OAuth tokens live strictly in your browser (localStorage). Server stores zero user keys."
      size="lg"
    >
      <ByoAiSettingsPanel
        active={open}
        connection={connection}
        onSaveConnection={onSaveConnection}
        onNotify={onNotify}
        onCancel={onClose}
        onDone={onClose}
      />
    </ModalDialog>
  );
}
