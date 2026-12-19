import type {
  DeliveryMethod,
  Flexibility,
  ItemCondition,
  ItemIntent,
  ItemKind,
  ItemLocationEntry,
  ListingScope,
  ReturnWantDraft,
  SubListingDraft,
} from '../../core/domain/types';
import type { QuickListChangeDTO, QuickListDraftItem } from './api';

export interface StoredQuickListChatTurn {
  role: 'user' | 'assistant';
  content: string;
  imageUrls?: string[];
  changes?: QuickListChangeDTO[];
}

export interface StoredQuickListSession {
  prompt: string;
  messages: StoredQuickListChatTurn[];
  drafts: QuickListDraftItem[];
  projectMode: 'none' | 'existing' | 'new';
  selectedProjectId: string;
  projectName: string;
  projectVisibility: 'private' | 'shared';
  savedAt: string;
}

export interface StoredSingleItemDraft {
  editingDraftId: string | null;
  intent: ItemIntent;
  listingScope: ListingScope;
  parentItemId: string;
  subListings: SubListingDraft[];
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  deliveryMethods: DeliveryMethod[];
  locations: ItemLocationEntry[];
  logisticsNotes: string;
  availableFrom: string;
  availableUntil: string;
  imageUrls: string[];
  specs: Array<{ key: string; val: string }>;
  desiredSummary: string;
  desiredCategories: string[];
  returnWants: ReturnWantDraft[];
  savedAt: string;
}

const QUICK_LIST_PREFIX = 'bv_quick_list_session_v1:';
const SINGLE_ITEM_PREFIX = 'bv_single_item_draft_v1:';

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasMeaningfulQuickListSession(
  state: Omit<StoredQuickListSession, 'savedAt'>
): boolean {
  return (
    state.drafts.length > 0 ||
    state.prompt.trim().length > 0 ||
    state.projectName.trim().length > 0 ||
    state.messages.length > 1
  );
}

export function loadQuickListSession(userId: string | null | undefined): StoredQuickListSession | null {
  if (!userId) return null;
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${QUICK_LIST_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredQuickListSession>;
    if (!parsed || typeof parsed !== 'object') return null;
    const session: StoredQuickListSession = {
      prompt: typeof parsed.prompt === 'string' ? parsed.prompt : '',
      messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-40) : [],
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
      projectMode:
        parsed.projectMode === 'existing' || parsed.projectMode === 'new'
          ? parsed.projectMode
          : 'none',
      selectedProjectId:
        typeof parsed.selectedProjectId === 'string' ? parsed.selectedProjectId : '',
      projectName: typeof parsed.projectName === 'string' ? parsed.projectName : '',
      projectVisibility: parsed.projectVisibility === 'shared' ? 'shared' : 'private',
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
    if (!hasMeaningfulQuickListSession(session)) return null;
    return session;
  } catch {
    return null;
  }
}

export function saveQuickListSession(
  userId: string | null | undefined,
  state: Omit<StoredQuickListSession, 'savedAt'>
): void {
  if (!userId) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    const key = `${QUICK_LIST_PREFIX}${userId}`;
    if (!hasMeaningfulQuickListSession(state)) {
      storage.removeItem(key);
      return;
    }
    const payload: StoredQuickListSession = {
      ...state,
      messages: state.messages.slice(-40),
      savedAt: new Date().toISOString(),
    };
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore quota/private-mode errors
  }
}

export function clearQuickListSession(userId: string | null | undefined): void {
  if (!userId) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${QUICK_LIST_PREFIX}${userId}`);
  } catch {
    // Ignore storage errors
  }
}

export function hasMeaningfulSingleItemDraft(
  state: Omit<StoredSingleItemDraft, 'savedAt'>
): boolean {
  if (state.editingDraftId) return true;
  if (state.name.trim().length > 0) return true;
  if (state.description.trim().length > 0) return true;
  if (state.imageUrls.length > 0) return true;
  if (state.desiredSummary.trim().length > 0) return true;
  if (state.desiredCategories.length > 0) return true;
  if (state.subListings.some((s) => s.name.trim().length > 0 || (s.description ?? '').trim().length > 0)) {
    return true;
  }
  if (state.specs.some((s) => s.key.trim().length > 0 || s.val.trim().length > 0)) {
    return true;
  }
  if (state.returnWants.some((rw) => rw.name.trim().length > 0)) {
    return true;
  }
  if (state.availableFrom.trim().length > 0 || state.availableUntil.trim().length > 0) {
    return true;
  }
  return false;
}

export function loadSingleItemDraft(userId: string | null | undefined): StoredSingleItemDraft | null {
  if (!userId) return null;
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${SINGLE_ITEM_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSingleItemDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.name !== 'string' || typeof parsed.description !== 'string') return null;
    const draft: StoredSingleItemDraft = {
      editingDraftId: typeof parsed.editingDraftId === 'string' ? parsed.editingDraftId : null,
      intent:
        parsed.intent === 'offer_gift' || parsed.intent === 'want' || parsed.intent === 'offer_trade'
          ? parsed.intent
          : 'offer_trade',
      listingScope: parsed.listingScope === 'general' ? 'general' : 'specific',
      parentItemId: typeof parsed.parentItemId === 'string' ? parsed.parentItemId : '',
      subListings: Array.isArray(parsed.subListings) ? parsed.subListings : [],
      itemKind:
        parsed.itemKind === 'service' || parsed.itemKind === 'digital' || parsed.itemKind === 'physical'
          ? parsed.itemKind
          : 'physical',
      flexibility:
        parsed.flexibility === 'strict' || parsed.flexibility === 'any' || parsed.flexibility === 'category'
          ? parsed.flexibility
          : 'category',
      condition:
        parsed.condition === 'new' ||
        parsed.condition === 'like_new' ||
        parsed.condition === 'good' ||
        parsed.condition === 'fair' ||
        parsed.condition === 'for_parts' ||
        parsed.condition === 'not_applicable'
          ? parsed.condition
          : 'good',
      category: typeof parsed.category === 'string' && parsed.category ? parsed.category : 'Electronics',
      name: parsed.name,
      description: parsed.description,
      deliveryMethods:
        Array.isArray(parsed.deliveryMethods) && parsed.deliveryMethods.length > 0
          ? parsed.deliveryMethods
          : ['public_meetup'],
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      logisticsNotes: typeof parsed.logisticsNotes === 'string' ? parsed.logisticsNotes : '',
      availableFrom: typeof parsed.availableFrom === 'string' ? parsed.availableFrom : '',
      availableUntil: typeof parsed.availableUntil === 'string' ? parsed.availableUntil : '',
      imageUrls: Array.isArray(parsed.imageUrls) ? parsed.imageUrls : [],
      specs: Array.isArray(parsed.specs) ? parsed.specs : [],
      desiredSummary: typeof parsed.desiredSummary === 'string' ? parsed.desiredSummary : '',
      desiredCategories: Array.isArray(parsed.desiredCategories) ? parsed.desiredCategories : [],
      returnWants: Array.isArray(parsed.returnWants) ? parsed.returnWants : [],
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
    if (!hasMeaningfulSingleItemDraft(draft)) return null;
    return draft;
  } catch {
    return null;
  }
}

export function saveSingleItemDraft(
  userId: string | null | undefined,
  state: Omit<StoredSingleItemDraft, 'savedAt'>
): void {
  if (!userId) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    const key = `${SINGLE_ITEM_PREFIX}${userId}`;
    if (!hasMeaningfulSingleItemDraft(state)) {
      storage.removeItem(key);
      return;
    }
    const payload: StoredSingleItemDraft = {
      ...state,
      savedAt: new Date().toISOString(),
    };
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore quota/private-mode errors
  }
}

export function clearSingleItemDraft(userId: string | null | undefined): void {
  if (!userId) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${SINGLE_ITEM_PREFIX}${userId}`);
  } catch {
    // Ignore storage errors
  }
}
