import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, FolderPlus, Send, Sparkles, Trash2, Zap } from 'lucide-react';
import {
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
} from '../../core/domain/types';
import {
  QUICK_LIST_JSON_SCHEMA,
  QUICK_LIST_SYSTEM_PROMPT,
  normalizeQuickListResponse,
  parseQuickListHeuristic,
  type RawQuickListAiResponse,
} from '../../core/quick-list';
import { ListingImagePicker } from '../components/ListingImagePicker';
import { api, type QuickListDraftItem, type UserProfileDTO } from '../lib/api';
import { completeByoJson } from '../lib/byo-ai/runtime';
import type { ByoAiConnection } from '../lib/byo-ai/types';

const CONDITION_LABELS: Record<ItemCondition, string> = {
  new: 'Brand New',
  like_new: 'Like New',
  good: 'Good',
  fair: 'Fair',
  for_parts: 'For Parts',
  not_applicable: 'N/A',
};

interface QuickListViewProps {
  user: UserProfileDTO | null;
  byoConnection: ByoAiConnection | null;
  initialPrompt?: { id: number; text: string } | null;
  onConsumeInitialPrompt?: () => void;
  onCommitted: () => void;
  onRequireAuth: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export function QuickListView({
  user,
  byoConnection,
  initialPrompt,
  onConsumeInitialPrompt,
  onCommitted,
  onRequireAuth,
  onNotify,
}: QuickListViewProps) {
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      content:
        'Describe what you have to offer, gift, or want—all in one sentence! Example: "I have a Fujifilm X-T4 camera and want a gravel bike or studio monitors; also gifting away an extra tripod."',
    },
  ]);
  const [drafts, setDrafts] = useState<QuickListDraftItem[]>([]);
  const [saveAsProject, setSaveAsProject] = useState(true);
  const [projectName, setProjectName] = useState('');
  const [projectVisibility, setProjectVisibility] = useState<'private' | 'shared'>('private');
  const [useByoAi, setUseByoAi] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;
  const lastConsumedPromptIdRef = useRef<number | null>(null);

  const runParse = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      const currentMessages = messagesRef.current;
      const nextHistory: ChatTurn[] = [...currentMessages, { role: 'user', content: text }];
      messagesRef.current = nextHistory;
      setMessages(nextHistory);
      setParsing(true);

      try {
        if (useByoAi && byoConnection) {
          const rawParsed = await completeByoJson<RawQuickListAiResponse>(byoConnection, {
            system: QUICK_LIST_SYSTEM_PROMPT,
            prompt: `Conversation:\n${nextHistory.map((m) => `${m.role}: ${m.content}`).join('\n')}`,
            jsonSchema: QUICK_LIST_JSON_SCHEMA,
            activity: {
              kind: 'quick_list',
              label: 'Quick-List Extract',
              detail: text.slice(0, 48),
            },
          });
          const parsed = normalizeQuickListResponse(rawParsed, text) ?? parseQuickListHeuristic(text);
          setMessages((p) => [...p, { role: 'assistant', content: parsed.assistantReply }]);
          if (parsed.extractedItems?.length) {
            setDrafts((p) => [...p, ...parsed.extractedItems]);
          }
          if (parsed.suggestedProjectName && !projectNameRef.current) {
            setProjectName(parsed.suggestedProjectName);
          }
        } else {
          const res = await api.parseQuickList(text, currentMessages);
          setMessages((p) => [...p, { role: 'assistant', content: res.assistantReply }]);
          if (res.extractedItems.length > 0) {
            setDrafts((p) => [...p, ...res.extractedItems]);
          }
          if (res.suggestedProjectName && !projectNameRef.current) {
            setProjectName(res.suggestedProjectName);
          }
        }
      } catch (err) {
        onNotify('error', 'Quick-List parse error', err instanceof Error ? err.message : undefined);
      } finally {
        setParsing(false);
      }
    },
    [byoConnection, onNotify, useByoAi]
  );

  useEffect(() => {
    const trimmed = initialPrompt?.text.trim();
    if (!initialPrompt || !trimmed) return;
    if (lastConsumedPromptIdRef.current === initialPrompt.id) return;

    lastConsumedPromptIdRef.current = initialPrompt.id;
    onConsumeInitialPrompt?.();
    void runParse(trimmed);
  }, [initialPrompt, onConsumeInitialPrompt, runParse]);

  function handleParse(e: React.FormEvent) {
    e.preventDefault();
    const text = prompt.trim();
    if (!text || parsing) return;
    setPrompt('');
    void runParse(text);
  }

  async function handleCommit() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (drafts.length === 0) return;

    setCommitting(true);
    try {
      const res = await api.commitQuickList({
        items: drafts,
        saveAsProject,
        projectName: projectName.trim() || `Quick-List Bundle (${new Date().toLocaleDateString()})`,
        projectVisibility,
      });
      onNotify(
        'success',
        `Created ${res.createdItems.length} listing(s)`,
        res.project ? `Grouped into project "${res.project.name}"` : undefined
      );
      setDrafts([]);
      onCommitted();
    } catch (err) {
      onNotify('error', 'Failed to commit Quick-List', err instanceof Error ? err.message : undefined);
    } finally {
      setCommitting(false);
    }
  }

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Conversational Input */}
      <div className="lg:col-span-5 bv-card p-4 sm:p-5 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--text-primary)] inline-flex items-center gap-2">
                <Zap className="w-5 h-5 text-[var(--brand-primary)]" />
                Conversational Quick-List
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Turn natural language into structured offers, gifts, and linked return-wants.
              </p>
            </div>
          </div>

          {byoConnection ? (
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={useByoAi}
                onChange={(e) => setUseByoAi(e.target.checked)}
              />
              <span>
                Parse with connected BYO-AI (<strong>{byoConnection.label}</strong>)
              </span>
            </label>
          ) : null}

          <div className="space-y-2.5 max-h-[24rem] overflow-y-auto pr-1">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-6 bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'mr-6 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                }`}
              >
                {m.content}
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleParse} className="space-y-2 border-t border-[var(--border-default)] pt-3">
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Tell me what you're offering, gifting, or looking for…"
            className="bv-textarea text-xs"
          />
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setPrompt(
                  'Offering a Keychron Q1 mechanical keyboard (like new) and looking for an ergonomic mouse or USB-C audio interface. Also gifting an old desk lamp.'
                )
              }
              className="bv-btn bv-btn-ghost text-xs py-1 px-2"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fill Example
            </button>
            <button type="submit" disabled={parsing || !prompt.trim()} className="bv-btn bv-btn-primary text-xs">
              <Send className="w-3.5 h-3.5" />
              <span>{parsing ? 'Extracting…' : 'Extract Cards'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Extracted Cards & Save as Project */}
      <div className="lg:col-span-7 bv-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Extracted Listing Cards ({drafts.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Review &amp; edit intents, categories, and details before committing to Postgres.
            </p>
          </div>
          {drafts.length > 0 ? (
            <button
              type="button"
              onClick={() => setDrafts([])}
              className="bv-btn bv-btn-ghost text-xs"
            >
              Clear All
            </button>
          ) : null}
        </div>

        {drafts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center text-xs text-[var(--text-muted)]">
            Send a message on the left to extract editable offer, gift, and want cards here.
          </div>
        ) : (
          <div className="space-y-3">
            {drafts.map((card, idx) => (
              <div key={idx} className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--brand-primary)]">
                    Card #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDrafts((p) => p.filter((_, i) => i !== idx))}
                    className="bv-btn bv-btn-ghost p-1 text-[var(--accent-rose)]"
                    aria-label="Remove extracted card"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={card.name}
                    onChange={(e) =>
                      setDrafts((p) =>
                        p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                      )
                    }
                    className="bv-input sm:col-span-2 text-xs font-semibold"
                    placeholder="Item name"
                  />
                  <select
                    value={card.intent}
                    onChange={(e) =>
                      setDrafts((p) =>
                        p.map((x, i) =>
                          i === idx ? { ...x, intent: e.target.value as ItemIntent } : x
                        )
                      )
                    }
                    className="bv-select text-xs"
                  >
                    {ITEM_INTENTS.map((it) => (
                      <option key={it} value={it}>
                        {it}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor={`draft-category-${idx}`}
                      className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5"
                    >
                      Category
                    </label>
                    <input
                      id={`draft-category-${idx}`}
                      type="text"
                      value={card.category}
                      onChange={(e) =>
                        setDrafts((p) =>
                          p.map((x, i) => (i === idx ? { ...x, category: e.target.value } : x))
                        )
                      }
                      className="bv-input text-xs"
                      placeholder="Category"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`draft-kind-${idx}`}
                      className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5"
                    >
                      Kind
                    </label>
                    <select
                      id={`draft-kind-${idx}`}
                      value={card.itemKind}
                      onChange={(e) =>
                        setDrafts((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, itemKind: e.target.value as ItemKind } : x
                          )
                        )
                      }
                      className="bv-select text-xs"
                    >
                      {ITEM_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`draft-condition-${idx}`}
                      className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5"
                    >
                      Condition
                    </label>
                    <select
                      id={`draft-condition-${idx}`}
                      value={card.condition}
                      onChange={(e) =>
                        setDrafts((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, condition: e.target.value as ItemCondition } : x
                          )
                        )
                      }
                      className="bv-select text-xs"
                    >
                      {ITEM_CONDITIONS.map((cond) => (
                        <option key={cond} value={cond}>
                          {CONDITION_LABELS[cond]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={card.description}
                  onChange={(e) =>
                    setDrafts((p) =>
                      p.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                    )
                  }
                  className="bv-textarea text-xs"
                />
                <ListingImagePicker
                  compact
                  images={card.imageUrls ?? []}
                  onChange={(nextUrls) =>
                    setDrafts((p) =>
                      p.map((x, i) => (i === idx ? { ...x, imageUrls: nextUrls } : x))
                    )
                  }
                  onNotify={onNotify}
                  testIdPrefix={`quick-list-card-${idx}`}
                />
                {Object.keys(card.specifications ?? {}).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {Object.entries(card.specifications).map(([specKey, specVal]) => (
                      <span
                        key={specKey}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-default)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                      >
                        <span>
                          <strong className="font-semibold text-[var(--text-primary)]">{specKey}:</strong>{' '}
                          {specVal}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${specKey} specification`}
                          onClick={() =>
                            setDrafts((p) =>
                              p.map((x, i) => {
                                if (i !== idx) return x;
                                const nextSpecs = { ...(x.specifications ?? {}) };
                                delete nextSpecs[specKey];
                                return { ...x, specifications: nextSpecs };
                              })
                            )
                          }
                          className="text-[var(--text-muted)] hover:text-[var(--accent-rose)] leading-none"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
                {card.returnWants?.length ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Linked return-wants: {card.returnWants.map((w) => w.name).join(', ')}
                  </p>
                ) : null}
              </div>
            ))}

            {/* Save Chat as Project */}
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsProject}
                  onChange={(e) => setSaveAsProject(e.target.checked)}
                />
                <FolderPlus className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Save Chat as Project</span>
              </label>

              {saveAsProject ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="Project title (e.g. Studio Desk Refresh)"
                    className="bv-input sm:col-span-2 text-xs"
                  />
                  <select
                    value={projectVisibility}
                    onChange={(e) =>
                      setProjectVisibility(e.target.value as 'private' | 'shared')
                    }
                    className="bv-select text-xs"
                  >
                    <option value="private">Private Project</option>
                    <option value="shared">Shared Community Project</option>
                  </select>
                </div>
              ) : null}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={committing}
                onClick={handleCommit}
                className="bv-btn bv-btn-primary"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {committing
                    ? 'Publishing…'
                    : `Publish ${drafts.length} Item${drafts.length > 1 ? 's' : ''}`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
