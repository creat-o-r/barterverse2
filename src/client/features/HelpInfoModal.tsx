import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Compass,
  FolderKanban,
  Gift,
  HelpCircle,
  Info,
  Layers,
  MapPin,
  MessageSquare,
  Plus,
  Repeat,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { ModalDialog } from '../components/ModalDialog';

export type HelpInfoTab = 'about' | 'matching' | 'listing' | 'faq';

export interface HelpInfoModalProps {
  open: boolean;
  activeTab: HelpInfoTab;
  onSelectTab: (tab: HelpInfoTab) => void;
  onClose: () => void;
  userSignedIn: boolean;
  onOpenQuickList: () => void;
  onOpenSingleList: () => void;
  onOpenMatches: () => void;
  onOpenProfile: () => void;
}

const TABS: Array<{ id: HelpInfoTab; label: string; Icon: typeof Info }> = [
  { id: 'about', label: 'About', Icon: Info },
  { id: 'matching', label: 'How Matching Works', Icon: Repeat },
  { id: 'listing', label: 'List Many Wants & Offers', Icon: Layers },
  { id: 'faq', label: 'Help & FAQ', Icon: HelpCircle },
];

const FAQ_ITEMS: Array<{ id: string; question: string; answer: string }> = [
  {
    id: 'few-matches',
    question: 'Why am I not seeing many matches yet?',
    answer:
      'Matches work best when BarterVerse knows both what you can offer and what you would happily receive. Try adding more Wants or linked return-wants, expanding your max distance in Profile & Preferences, relaxing Match Flexibility from "strict" to "category" or "any", or lowering your minimum match score preset (for example to Exploratory).',
  },
  {
    id: 'list-many',
    question: 'Why does listing many wants and many offers help so much?',
    answer:
      'Direct swaps and 3-way barter loops are built from links between traders. If you only post one offer with no wants, the matcher cannot tell what makes a swap worthwhile for you. Adding 5 to 10+ wants (specific items, everyday needs, or skills) alongside multiple offers gives the matcher far more chances to connect you directly or through a 3-way loop — and you are never committed until you accept a proposal.',
  },
  {
    id: 'three-way',
    question: 'How does a 3-way barter loop work once proposed?',
    answer:
      'When Trader A gives to B, B gives to C, and C gives to A, everyone gets something they wanted even without a direct 1:1 match. Everyone joins a shared 3-party trade chat room to confirm pickup, delivery, or shipping details. Items stay available while waiting for signatures; only when the final participant accepts does BarterVerse lock all items together and move the trade to Accepted.',
  },
  {
    id: 'skills-digital',
    question: 'Can I swap skills, favors, or digital work instead of physical items?',
    answer:
      'Yes. Choose "Skill / Service" or "Digital" when listing. Remote services and digital work automatically bypass physical distance limits, so you can match with traders anywhere while keeping local pickup or meetup filters focused on physical goods.',
  },
  {
    id: 'no-response',
    question: 'What happens if someone doesn’t respond to a pending proposal?',
    answer:
      'Your items remain "available" while a proposal is still collecting signatures, so one unresponsive participant never freezes your inventory or blocks other opportunities. Proposals also carry an expiration window, and any participant can cancel or reject prior to completion.',
  },
  {
    id: 'general-projects',
    question: 'What are General Listings, Sub-Listings, and Projects / Community Pools?',
    answer:
      'A General Listing acts as an umbrella for a collection, shelf, or flexible skill (for example "Studio Gear" or "Board Games"). You can attach specific Sub-Listings beneath it so traders can propose full or partial swaps. Projects & Community Pools let you group related Offers and Wants privately or open a shared swap pool with friends, neighbors, or a local group.',
  },
  {
    id: 'experiments-prefs',
    question: 'What is the "Experiments" toggle in the footer, and where do I change my preferences?',
    answer:
      'Regular mode keeps the interface calm and focused on core bartering. Switching to Experiments unlocks optional preview features such as Open Lab & Network tools (Co-Design, Roles, Test Lab, Federation), embedded Messages/Q&A threads, the My Listings hub, and Search-to-AI shortcuts. You can toggle back anytime, and manage saved locations, distance limits, 3-way trade opt-in, minimum match score, theme, and optional BYO-AI inside Profile & Settings.',
  },
];

export function HelpInfoModal({
  open,
  activeTab,
  onSelectTab,
  onClose,
  userSignedIn,
  onOpenQuickList,
  onOpenSingleList,
  onOpenMatches,
  onOpenProfile,
}: HelpInfoModalProps) {
  const baseId = useId();
  const tabRefs = useRef<Record<HelpInfoTab, HTMLButtonElement | null>>({
    about: null,
    matching: null,
    listing: null,
    faq: null,
  });
  const panelRefs = useRef<Record<HelpInfoTab, HTMLDivElement | null>>({
    about: null,
    matching: null,
    listing: null,
    faq: null,
  });
  const faqRefs = useRef<Array<HTMLDetailsElement | null>>([]);
  const [allFaqOpen, setAllFaqOpen] = useState(false);

  // Sync tab selection when find-in-page reveals a hidden="until-found" panel
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const tab of TABS) {
      const el = panelRefs.current[tab.id];
      if (!el) continue;
      const handleBeforeMatch = () => onSelectTab(tab.id);
      el.addEventListener('beforematch', handleBeforeMatch);
      cleanups.push(() => el.removeEventListener('beforematch', handleBeforeMatch));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [open, onSelectTab]);

  // Keep the selected tab visible inside the horizontal tablist
  useEffect(() => {
    if (!open) return;
    const activeEl = tabRefs.current[activeTab];
    if (!activeEl) return;
    try {
      activeEl.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        container: 'nearest',
      } as ScrollIntoViewOptions);
    } catch {
      activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [open, activeTab]);

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;

    if (nextIdx === null) return;
    e.preventDefault();
    const targetTab = TABS[nextIdx]!;
    onSelectTab(targetTab.id);
    tabRefs.current[targetTab.id]?.focus();
  }

  function syncAllFaqState() {
    const nodes = faqRefs.current.filter((n): n is HTMLDetailsElement => Boolean(n));
    setAllFaqOpen(nodes.length > 0 && nodes.every((n) => n.open));
  }

  function handleToggleAllFaq() {
    const nextOpen = !allFaqOpen;
    for (const el of faqRefs.current) {
      if (el) el.open = nextOpen;
    }
    setAllFaqOpen(nextOpen);
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      size="lg"
      title="About & Barter Guide"
      subtitle="How cashless matching works, listing tips, and answers to common questions"
    >
      <div>
        <div
          role="tablist"
          aria-label="About and help sections"
          className="bv-collab-tablist bv-info-tablist"
        >
          {TABS.map((tab, idx) => {
            const selected = activeTab === tab.id;
            const Icon = tab.Icon;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`${baseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                data-testid={`help-tab-${tab.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelectTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className="bv-collab-tab"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Panel 1: About */}
        <div
          ref={(el) => {
            panelRefs.current.about = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-about`}
          hidden={activeTab === 'about' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'about' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            <div className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-soft)]/30 p-4 space-y-1.5">
              <h2 className="text-sm font-bold text-[var(--text-primary)] m-0">
                Cashless trading built around real community needs
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">
                BarterVerse helps neighbors, makers, and communities exchange physical items,
                skills/services, digital work, and free gifts with no money required. Instead of
                only hoping for a lucky 1-to-1 trade, the matcher finds both direct swaps and
                3-way barter loops so more useful things find a new home.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1.5">
                <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]">
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                </div>
                <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">Offer to Trade</h3>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  List spare gear, tools, creative work, or skills you would gladly swap for
                  something you need more right now.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1.5">
                <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-indigo-soft)] text-[var(--accent-indigo)]">
                  <Search className="h-4 w-4" aria-hidden="true" />
                </div>
                <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                  Looking For (Wants)
                </h3>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Share specific items, helpful skills, or broad categories you want. Wants power
                  direct matches and unlock 3-way chains.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1.5">
                <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]">
                  <Gift className="h-4 w-4" aria-hidden="true" />
                </div>
                <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                  Free Gift (Gift It Forward)
                </h3>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Pass along things freely with no return expected. Direct matches between a Want
                  and a Free Gift get automatic priority.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Compass className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                    What You Can Trade
                  </h3>
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Swap physical goods using pickup, public meetup, local delivery, or shipping.
                  List remote skills/services or digital items to skip physical distance limits
                  automatically and match with traders farther away.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                    Built for Trust &amp; Fairness
                  </h3>
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Post-trade ratings, completed swap counts, and &ldquo;New Trader&rdquo; badges
                  help you trade confidently. Live trade chat, blocking/reporting, Community Pools,
                  and atomic consensus locking keep items available until every participant accepts.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => onSelectTab('matching')}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                <span>How Matching Works</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('listing')}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List Many Wants &amp; Offers</span>
              </button>
              <button
                type="button"
                onClick={onOpenQuickList}
                className="bv-btn bv-btn-ghost text-xs"
              >
                <Zap className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>{userSignedIn ? 'Open Quick-List (AI)' : 'Sign In & Quick-List'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenMatches}
                className="bv-btn bv-btn-ghost text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View Matches</span>
              </button>
            </div>
          </div>
        </div>

        {/* Panel 2: How Matching Works */}
        <div
          ref={(el) => {
            panelRefs.current.matching = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-matching`}
          hidden={activeTab === 'matching' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'matching' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-2">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--brand-soft-fg)]">
                  <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                  <span>1:1 Direct Swap</span>
                </div>
                <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                  You &harr; Trader B
                </p>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  You offer what Trader B wants, and B offers what you want (matching against your
                  Wants or linked return-wants).
                </p>
              </div>

              <div className="rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-soft)]/20 p-3.5 space-y-2">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-indigo-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--accent-indigo)]">
                  <Repeat className="h-3 w-3" aria-hidden="true" />
                  <span>3-Way Barter Loop</span>
                </div>
                <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                  You &rarr; B &rarr; C &rarr; You
                </p>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Solves the double coincidence of wants! Even when B has nothing you need,
                  BarterVerse finds trader C so everyone gives once and receives something wanted.
                  Toggle &ldquo;Open to 3-way trades&rdquo; in Profile &amp; Preferences.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-2">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-emerald-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--accent-emerald)]">
                  <Gift className="h-3 w-3" aria-hidden="true" />
                  <span>Free Gifts &amp; Partial Swaps</span>
                </div>
                <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                  Flexible exchange paths
                </p>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Direct <strong>Want &harr; Free Gift</strong> matches get automatic priority.
                  General Listings and Sub-Listings also let traders propose partial swaps on part
                  of a bundle or community pool.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-4 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                How Every Match Is Scored (4 Steps)
              </h2>

              <ol className="list-none p-0 m-0 space-y-2.5">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px] font-bold text-[var(--brand-primary)]">
                    1
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <MapPin className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                      <span>Eligibility &amp; Logistics</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                      Checks that listings are available, intents are compatible, delivery methods
                      overlap, distance fits across your saved locations (digital and remote
                      services skip physical distance), and date windows line up.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px] font-bold text-[var(--brand-primary)]">
                    2
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <Search className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                      <span>Meaning + Keyword Recall</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                      Blends semantic meaning with keyword/fuzzy search plus category and spec
                      overlap, so searching &ldquo;mirrorless camera&rdquo; can still surface
                      &ldquo;Sony A7&rdquo; even when the wording differs.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px] font-bold text-[var(--brand-primary)]">
                    3
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                      <span>Fit, Fairness &amp; Flexibility</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                      Evaluates whether the offer satisfies the want&rsquo;s condition and specs,
                      checks balanced non-monetary parity, and respects your Match Flexibility
                      setting (<code>strict</code>, <code>category</code>, or <code>any</code>).
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] text-[11px] font-bold text-[var(--brand-primary)]">
                    4
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                      <span>Your Preferences &amp; Optional AI</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                      Filter by minimum match score (Exploratory, Good, or Strong), adjust your max
                      distance, dismiss mismatches with a quick reason to sharpen future results, or
                      connect optional Zero-Vault BYO-AI inside Profile &amp; Settings.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={onOpenMatches}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View Matches</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('listing')}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List Many Wants &amp; Offers</span>
              </button>
              <button
                type="button"
                onClick={onOpenProfile}
                className="bv-btn bv-btn-ghost text-xs"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{userSignedIn ? 'Matching Preferences' : 'Sign In for Preferences'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Panel 3: List Many Wants & Offers */}
        <div
          ref={(el) => {
            panelRefs.current.listing = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-listing`}
          hidden={activeTab === 'listing' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'listing' ? 0 : undefined}
        >
          <div className="pt-4 space-y-4">
            <div className="rounded-xl border border-[var(--brand-primary)]/35 bg-[var(--brand-soft)]/30 p-4 space-y-1">
              <h2 className="text-sm font-bold text-[var(--text-primary)] m-0">
                List Many Wants &amp; Many Offers &mdash; The #1 Way to Unlock Great Swaps
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">
                Every offer and want you publish adds new edges to the community barter graph. Even
                when you don&rsquo;t need something urgently, sharing a rich wish list and your
                spare items or skills multiplies both direct swaps and 3-way barter loops.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1.5">
                <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                  List Many Wants (5&ndash;10+)
                </h3>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Offer-only accounts starve 2-way and 3-way matches because the matcher cannot tell
                  what would make you say yes. Mix specific wish-list items with everyday needs or
                  skills: bike tune-up, espresso grinder, design feedback, or camping gear.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1.5">
                <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                  List Many Offers (Items + Skills)
                </h3>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Every unused item, spare tool, or hour of a skill creates a new bridge into direct
                  swaps and 3-way loops &mdash; even smaller offers can complete a multi-party
                  chain for someone else.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1.5">
                <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                  Zero Risk to List Generously
                </h3>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                  Listing lots of offers and wants commits you to nothing. Items stay available
                  until every participant explicitly accepts a trade, and you can edit, pause, or
                  archive listings anytime.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                4 Fast Ways to Build Your List
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                      1. Quick-List (AI) &mdash; Batch Many at Once
                    </h3>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                    Type a natural paragraph mixing offers and wants &mdash; e.g.{' '}
                    <em>
                      &ldquo;Offering a mechanical keyboard, guitar pedal, and 2 hrs of web design;
                      looking for a camping tent, espresso grinder, bike tune-up, or studio
                      mic&rdquo;
                    </em>{' '}
                    &mdash; or drop multiple photos. AI splits them into draft cards you can refine
                    in chat and publish together.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <ArrowRight className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                      2. Linked Return-Wants on Single Offers
                    </h3>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                    When posting a single Offer, fill in <strong>&ldquo;What would you take in
                    return?&rdquo;</strong> and add up to 5 linked return-want cards plus desired
                    categories in one step so your offer immediately connects to matching traders.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <FolderKanban className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                      3. General Listings &amp; Sub-Listings
                    </h3>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                    Post a broad collection or flexible skill as a <strong>General</strong> listing
                    (for example &ldquo;Board Game Shelf&rdquo; or &ldquo;Studio Gear&rdquo;) and
                    attach individual <strong>Sub-Listings</strong> so traders can propose full or
                    partial swaps.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-bold text-[var(--text-primary)] m-0">
                      4. Multiple Locations &amp; Flexibility
                    </h3>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] m-0">
                    Save multiple places (such as Home and Work) so distance matching checks the
                    closest spot automatically. Pick <code>category</code> or <code>any</code>{' '}
                    flexibility when you are open to creative swap ideas.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-default)]">
              <button
                type="button"
                data-testid="help-cta-quick-list"
                onClick={onOpenQuickList}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Quick-List (AI)</span>
              </button>
              <button
                type="button"
                onClick={onOpenSingleList}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List a Single Item</span>
              </button>
              <button
                type="button"
                onClick={onOpenMatches}
                className="bv-btn bv-btn-ghost text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View Matches</span>
              </button>
            </div>
          </div>
        </div>

        {/* Panel 4: Help & FAQ */}
        <div
          ref={(el) => {
            panelRefs.current.faq = el;
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-faq`}
          hidden={activeTab === 'faq' ? undefined : ('until-found' as unknown as boolean)}
          tabIndex={activeTab === 'faq' ? 0 : undefined}
        >
          <div className="pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id={`${baseId}-faq-heading`}
                className="text-sm font-bold text-[var(--text-primary)] m-0"
              >
                Frequently Asked Questions
              </h2>
              <button
                type="button"
                data-testid="help-faq-toggle-all"
                aria-expanded={allFaqOpen}
                onClick={handleToggleAllFaq}
                className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
              >
                {allFaqOpen ? 'Collapse all' : 'Expand all'}
              </button>
            </div>

            <div className="bv-faq-accordion" aria-labelledby={`${baseId}-faq-heading`}>
              {FAQ_ITEMS.map((item, idx) => (
                <details
                  key={item.id}
                  ref={(el) => {
                    faqRefs.current[idx] = el;
                  }}
                  onToggle={syncAllFaqState}
                  className="bv-faq-item"
                >
                  <summary className="bv-faq-summary">{item.question}</summary>
                  <div className="bv-faq-body">
                    <p className="m-0">{item.answer}</p>
                  </div>
                </details>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-3 text-[11px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="h-4 w-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                <span>
                  Still stuck? Open a trade chat room to coordinate swaps, or adjust your match
                  settings in Profile &amp; Preferences.
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenProfile}
                className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5 shrink-0"
              >
                {userSignedIn ? 'Open Preferences' : 'Sign In'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
