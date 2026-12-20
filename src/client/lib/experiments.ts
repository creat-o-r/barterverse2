const EXPERIMENTS_STORAGE_KEY = 'bv2_ui_experiments';
const OFFER_LABEL_EXPERIMENT_KEY = 'bv2_exp_offer_labels';

export type OfferLabelExperiment = 'offer_proposal' | 'for_trade' | 'offering_swap' | 'minimal';

export const OFFER_LABEL_EXPERIMENTS: ReadonlyArray<{
  id: OfferLabelExperiment;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'offer_proposal',
    label: 'Offer + Make Proposal',
    shortLabel: 'Offer · Proposal',
    description: 'Offer / Wanted / Free Gift badges paired with Make Proposal / Claim.',
  },
  {
    id: 'for_trade',
    label: 'For Trade + Make Offer',
    shortLabel: 'For Trade',
    description: 'For Trade / Wanted / Free Gift badges paired with Make Offer / Claim.',
  },
  {
    id: 'offering_swap',
    label: 'Offering + Propose Swap',
    shortLabel: 'Offering · Swap',
    description: 'Offering / Looking For / Free Gift badges paired with Propose Swap / I Have This / Claim.',
  },
  {
    id: 'minimal',
    label: 'Minimal (No Offer Badge)',
    shortLabel: 'Minimal',
    description: 'Hide the badge on default Offer cards in Browse so Make Proposal is the sole focal button.',
  },
];

function isValidOfferLabelExperiment(value: string | null): value is OfferLabelExperiment {
  return (
    value === 'offer_proposal' ||
    value === 'for_trade' ||
    value === 'offering_swap' ||
    value === 'minimal'
  );
}

export function getStoredOfferLabelExperiment(): OfferLabelExperiment {
  if (typeof window === 'undefined') return 'offer_proposal';
  try {
    const params = new URLSearchParams(window.location.search);
    const paramVal = params.get('offerLabels');
    if (isValidOfferLabelExperiment(paramVal)) {
      window.localStorage.setItem(OFFER_LABEL_EXPERIMENT_KEY, paramVal);
      return paramVal;
    }
    const stored = window.localStorage.getItem(OFFER_LABEL_EXPERIMENT_KEY);
    return isValidOfferLabelExperiment(stored) ? stored : 'offer_proposal';
  } catch {
    return 'offer_proposal';
  }
}

export function saveOfferLabelExperiment(variant: OfferLabelExperiment): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFER_LABEL_EXPERIMENT_KEY, variant);
  } catch {
    // Ignore storage failures
  }
}

export function getStoredExperimentsMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const paramVal = params.get('experiments');
    if (paramVal === '1' || paramVal === 'true') {
      window.localStorage.setItem(EXPERIMENTS_STORAGE_KEY, 'true');
      return true;
    }
    if (paramVal === '0' || paramVal === 'false') {
      window.localStorage.removeItem(EXPERIMENTS_STORAGE_KEY);
      return false;
    }
    return window.localStorage.getItem(EXPERIMENTS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveExperimentsMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(EXPERIMENTS_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(EXPERIMENTS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}
