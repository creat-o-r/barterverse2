import { ArrowLeftRight, Gift, Repeat, Sparkles, Zap } from 'lucide-react';
import { ModalDialog } from '../components/ModalDialog';

export interface HelpInfoModalProps {
  open: boolean;
  onClose: () => void;
  userSignedIn: boolean;
  onOpenQuickList: () => void;
  onOpenMatches: () => void;
}

const FAQ_ITEMS = [
  {
    id: 'few-matches',
    question: "Why aren't I seeing many matches yet?",
    answer:
      'Add a few more wants (5+ helps a lot), widen your max distance in Profile, or set Match Flexibility to "category" or "any".',
  },
  {
    id: 'no-reply',
    question: "What if someone doesn't reply to a trade proposal?",
    answer:
      'Your items stay available until every trader accepts, and you can cancel anytime.',
  },
  {
    id: 'partial',
    question: 'Can I trade part of a collection or bundle?',
    answer:
      'Yes — mark it as a General Listing (and optionally add Sub-Listings) so traders can propose partial swaps.',
  },
  {
    id: 'settings',
    question: 'Where do I change distance, 3-way swaps, or theme?',
    answer: 'Open your account menu in the top-right and pick Profile & Locations.',
  },
];

export function HelpInfoModal({
  open,
  onClose,
  userSignedIn,
  onOpenQuickList,
  onOpenMatches,
}: HelpInfoModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      size="md"
      title="How BarterVerse Works"
      subtitle="Trade items, skills, or gifts — no money needed"
    >
      <div className="space-y-5">
        {/* Top tip banner */}
        <div className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-soft)]/30 px-4 py-3 space-y-1">
          <h2 className="text-sm font-bold text-[var(--text-primary)] m-0">
            List lots of wants &amp; lots of offers
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">
            The more offers and wants you post, the easier it is to find a match &mdash; including
            3-way swaps. Nothing is locked until everyone says yes.
          </p>
        </div>

        {/* How matching works */}
        <section className="space-y-2">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
            How matching works
          </h2>
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)]">
            <div className="flex items-start gap-3 px-3.5 py-2.5">
              <ArrowLeftRight
                className="h-4 w-4 text-[var(--brand-primary)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">
                <strong className="text-[var(--text-primary)]">1:1 Swap (You &harr; Sam)</strong>{' '}
                &mdash; You have what they want, and they have what you want.
              </p>
            </div>
            <div className="flex items-start gap-3 px-3.5 py-2.5">
              <Repeat
                className="h-4 w-4 text-[var(--accent-indigo)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">
                <strong className="text-[var(--text-primary)]">
                  3-Way Loop (You &rarr; Sam &rarr; Jo &rarr; You)
                </strong>{' '}
                &mdash; No direct match needed: you give to Sam, Sam gives to Jo, and Jo gives to
                you.
              </p>
            </div>
            <div className="flex items-start gap-3 px-3.5 py-2.5">
              <Gift
                className="h-4 w-4 text-[var(--accent-emerald)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">
                <strong className="text-[var(--text-primary)]">Free Gifts</strong> &mdash; Pass
                things along freely with <em>Gift It Forward</em> &mdash; wants match gifts
                automatically.
              </p>
            </div>
          </div>
        </section>

        {/* 3 quick tips */}
        <section className="space-y-2">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
            Quick tips
          </h2>
          <ul className="list-disc pl-5 m-0 space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            <li>
              <strong className="text-[var(--text-primary)]">Post many at once:</strong> Use{' '}
              <strong>Quick-List (AI)</strong> to type a quick list or drop photos of several
              offers and wants together.
            </li>
            <li>
              <strong className="text-[var(--text-primary)]">Swap skills &amp; digital work:</strong>{' '}
              Services and digital listings match across any distance.
            </li>
            <li>
              <strong className="text-[var(--text-primary)]">Stay flexible:</strong> Pick{' '}
              <em>category</em> or <em>any</em> flexibility (or use General Listings) for creative
              and partial swaps.
            </li>
          </ul>
        </section>

        {/* Quick answers */}
        <section className="space-y-2">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
            Quick answers
          </h2>
          <div className="bv-faq-accordion">
            {FAQ_ITEMS.map((item) => (
              <details key={item.id} className="bv-faq-item">
                <summary className="bv-faq-summary">{item.question}</summary>
                <div className="bv-faq-body">
                  <p className="m-0">{item.answer}</p>
                </div>
              </details>
            ))}
          </div>
        </section>

        {/* Simple footer actions */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-default)]">
          <button
            type="button"
            data-testid="help-cta-quick-list"
            onClick={onOpenQuickList}
            className="bv-btn bv-btn-primary text-xs"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{userSignedIn ? 'Quick-List (AI)' : 'Sign In & Quick-List'}</span>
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
    </ModalDialog>
  );
}
