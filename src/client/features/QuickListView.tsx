import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  CheckCircle2,
  FileEdit,
  FolderPlus,
  ImagePlus,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import {
  DELIVERY_METHODS,
  FLEXIBILITIES,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  LISTING_SCOPES,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ItemLocationEntry,
  type ListingScope,
} from '../../core/domain/types';
import {
  QUICK_LIST_JSON_SCHEMA,
  QUICK_LIST_SYSTEM_PROMPT,
  buildQuickListUserPrompt,
  normalizeQuickListDraft,
  parseOrRefineQuickListHeuristic,
  reconcileQuickListResult,
  type QuickListDraft,
  type QuickListUserDefaults,
  type RawQuickListAiResponse,
} from '../../core/quick-list';
import { GeneralListingImageGenerator } from '../components/GeneralListingImageGenerator';
import { ListingImagePicker } from '../components/ListingImagePicker';
import { ListingLocationsEditor } from '../components/ListingLocationsEditor';
import {
  api,
  type ItemDTO,
  type QuickListChangeDTO,
  type QuickListDraftItem,
  type UserProfileDTO,
} from '../lib/api';
import { completeByoJson } from '../lib/byo-ai/runtime';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import {
  clearQuickListSession,
  hasMeaningfulQuickListSession,
  loadQuickListSession,
  saveQuickListSession,
} from '../lib/draft-storage';
import { uploadAndPrepareImages, type PreparedListingImage } from '../lib/image-vision';

const CONDITION_LABELS: Record<ItemCondition, string> = {
  new: 'Brand New',
  like_new: 'Like New',
  good: 'Good',
  fair: 'Fair',
  for_parts: 'For Parts',
  not_applicable: 'N/A',
};

const INTENT_LABELS: Record<ItemIntent, string> = {
  offer_trade: 'Offering to Trade',
  offer_gift: 'Free Gift',
  want: 'Looking For',
};

const KIND_LABELS: Record<ItemKind, string> = {
  physical: 'Physical Item',
  service: 'Skill / Service',
  digital: 'Digital',
};

const REFINE_SUGGESTION_CHIPS = [
  'Add shipping to all',
  'Make #1 like new',
  'Switch #1 to gift',
  'Remove last card',
] as const;

export interface QuickListInitialImages {
  id: number;
  files: File[];
  text?: string;
}

export interface QuickListSessionState {
  busy: boolean;
  draftCount: number;
  hasPendingImages: boolean;
}

interface QuickListViewProps {
  user: UserProfileDTO | null;
  byoConnection: ByoAiConnection | null;
  experimentsMode?: boolean;
  isActive?: boolean;
  onSessionChange?: (state: QuickListSessionState) => void;
  initialPrompt?: { id: number; text: string } | null;
  onConsumeInitialPrompt?: () => void;
  initialImages?: QuickListInitialImages | null;
  onConsumeInitialImages?: () => void;
  initialRefineItem?: ItemDTO | null;
  onConsumeInitialRefineItem?: () => void;
  onSavedDraft?: () => void;
  onCommitted: (committedItems?: ItemDTO[]) => void;
  onRequireAuth: () => void;
  onUserUpdated?: () => Promise<void> | void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  imageUrls?: string[];
  changes?: QuickListChangeDTO[];
}

function itemDtoToDraft(item: ItemDTO): QuickListDraftItem {
  const locations =
    item.locations && item.locations.length > 0
      ? item.locations.map((l) => ({ ...l }))
      : item.displayArea
        ? [
            {
              locationId: item.locationId,
              label: null,
              displayArea: item.displayArea,
              lat: item.lat,
              lng: item.lng,
            },
          ]
        : [];
  return {
    clientId: crypto.randomUUID(),
    existingItemId: item.id,
    existingStatus: item.status,
    intent: item.intent,
    listingScope: item.listingScope ?? 'specific',
    parentItemId: item.parentItemId ?? null,
    itemKind: item.itemKind,
    flexibility: item.flexibility,
    condition: item.condition,
    category: item.category,
    name: item.name,
    description: item.description,
    imageUrls: [...(item.imageUrls ?? [])],
    locations,
    estimatedValueTier: item.estimatedValueTier,
    deliveryMethods: item.deliveryMethods?.length ? [...item.deliveryMethods] : ['public_meetup'],
    specifications: { ...(item.specifications ?? {}) },
    desiredCategories: [],
    desiredSummary: undefined,
    returnWants: [],
    subListings: (item.subListings ?? []).map((s) => ({
      name: s.name,
      category: s.category,
      description: s.description,
      itemKind: s.itemKind,
      flexibility: s.flexibility,
      condition: s.condition,
      specifications: s.specifications ?? {},
      estimatedValueTier: s.estimatedValueTier,
    })),
  };
}

function toCoreDraft(draft: QuickListDraftItem): QuickListDraft {
  return normalizeQuickListDraft(draft as unknown as Record<string, unknown>, '');
}

export function QuickListView({
  user,
  byoConnection,
  experimentsMode = false,
  isActive = true,
  onSessionChange,
  initialPrompt,
  onConsumeInitialPrompt,
  initialImages,
  onConsumeInitialImages,
  initialRefineItem,
  onConsumeInitialRefineItem,
  onSavedDraft,
  onCommitted,
  onRequireAuth,
  onUserUpdated,
  onNotify,
}: QuickListViewProps) {
  const qc = useQueryClient();
  const initialSessionRef = useRef(loadQuickListSession(user?.id));
  const defaultMessages: ChatTurn[] = [
    {
      role: 'assistant',
      content:
        'Describe what you have to offer, gift, or want—or upload photo(s) to auto-list—then keep chatting to refine any detail!',
    },
  ];
  const [prompt, setPrompt] = useState(() => initialSessionRef.current?.prompt ?? '');
  const [messages, setMessages] = useState<ChatTurn[]>(() =>
    initialSessionRef.current?.messages?.length
      ? (initialSessionRef.current.messages as ChatTurn[])
      : defaultMessages
  );
  const [drafts, setDrafts] = useState<QuickListDraftItem[]>(
    () => initialSessionRef.current?.drafts ?? []
  );
  const [undoStack, setUndoStack] = useState<QuickListDraftItem[][]>([]);
  const [cardChangeBadges, setCardChangeBadges] = useState<Record<string, 'added' | 'updated'>>({});
  const [pendingImages, setPendingImages] = useState<PreparedListingImage[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [draggingPhotos, setDraggingPhotos] = useState(false);
  const [projectMode, setProjectMode] = useState<'none' | 'existing' | 'new'>(
    () => initialSessionRef.current?.projectMode ?? 'none'
  );
  const [selectedProjectId, setSelectedProjectId] = useState(
    () => initialSessionRef.current?.selectedProjectId ?? ''
  );
  const [projectName, setProjectName] = useState(
    () => initialSessionRef.current?.projectName ?? ''
  );
  const [projectVisibility, setProjectVisibility] = useState<'private' | 'shared'>(
    () => initialSessionRef.current?.projectVisibility ?? 'private'
  );
  const [useByoAi, setUseByoAi] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [committingMode, setCommittingMode] = useState<'publish' | 'draft' | null>(null);
  const [autosaved, setAutosaved] = useState(() => Boolean(initialSessionRef.current));
  const [showLoadExisting, setShowLoadExisting] = useState(false);
  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [standaloneWantName, setStandaloneWantName] = useState('');

  const committing = committingMode !== null;

  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const pendingImagesRef = useRef(pendingImages);
  pendingImagesRef.current = pendingImages;
  const promptRef = useRef(prompt);
  promptRef.current = prompt;
  const projectModeRef = useRef(projectMode);
  projectModeRef.current = projectMode;
  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;
  const projectVisibilityRef = useRef(projectVisibility);
  projectVisibilityRef.current = projectVisibility;
  const skipNextAutosaveFlushRef = useRef(false);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const onSessionChangeRef = useRef(onSessionChange);
  onSessionChangeRef.current = onSessionChange;
  const lastConsumedPromptIdRef = useRef<number | null>(null);
  const lastConsumedImagesIdRef = useRef<number | null>(null);
  const lastLoadedRefineItemIdRef = useRef<string | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const myItemsQuery = useQuery({
    queryKey: ['my-quick-list-items', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user?.id,
        limit: 50,
      }),
    enabled: Boolean(user),
  });

  const projectsQuery = useQuery({
    queryKey: ['quick-list-projects', user?.id],
    queryFn: () => api.listProjects(),
    enabled: Boolean(user),
  });
  const eligibleProjects = (projectsQuery.data?.projects ?? []).filter(
    (p) => p.visibility === 'shared' || p.ownerId === user?.id
  );
  const activeProjectId =
    selectedProjectId && eligibleProjects.some((p) => p.id === selectedProjectId)
      ? selectedProjectId
      : eligibleProjects[0]?.id ?? '';

  useEffect(() => {
    const el = chatLogRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  // Debounced session autosave to localStorage
  useEffect(() => {
    if (!user?.id) return;
    skipNextAutosaveFlushRef.current = false;
    const snapshot = {
      prompt,
      messages,
      drafts,
      projectMode,
      selectedProjectId,
      projectName,
      projectVisibility,
    };
    const timer = window.setTimeout(() => {
      const meaningful = hasMeaningfulQuickListSession(snapshot);
      saveQuickListSession(user.id, snapshot);
      setAutosaved(meaningful);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    user?.id,
    prompt,
    messages,
    drafts,
    projectMode,
    selectedProjectId,
    projectName,
    projectVisibility,
  ]);

  // Synchronous flush on unmount so quick tab switches never lose state
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    return () => {
      if (skipNextAutosaveFlushRef.current) return;
      saveQuickListSession(userId, {
        prompt: promptRef.current,
        messages: messagesRef.current,
        drafts: draftsRef.current,
        projectMode: projectModeRef.current,
        selectedProjectId: selectedProjectIdRef.current,
        projectName: projectNameRef.current,
        projectVisibility: projectVisibilityRef.current,
      });
    };
  }, [user?.id]);

  // Report live busy/draft state to App shell so navigating away never drops active extractions
  useEffect(() => {
    onSessionChangeRef.current?.({
      busy: parsing || uploadingPhotos,
      draftCount: drafts.length,
      hasPendingImages: pendingImages.length > 0,
    });
  }, [parsing, uploadingPhotos, drafts.length, pendingImages.length]);

  // Reset reported session only when QuickListView actually unmounts
  useEffect(() => {
    return () => {
      onSessionChangeRef.current?.({
        busy: false,
        draftCount: 0,
        hasPendingImages: false,
      });
    };
  }, []);

  const pushUndoSnapshot = useCallback((prevDrafts: QuickListDraftItem[]) => {
    setUndoStack((stack) => [...stack.slice(-9), prevDrafts]);
  }, []);

  const applyParseResult = useCallback(
    (res: {
      assistantReply: string;
      extractedItems: QuickListDraftItem[];
      mode?: 'replace' | 'append';
      changes?: QuickListChangeDTO[];
      suggestedProjectName?: string;
      suggestedProjectVisibility?: 'private' | 'shared';
    }) => {
      const currentDrafts = draftsRef.current;
      const defaultLoc = user?.locations?.find((l) => l.isDefault) ?? user?.locations?.[0];
      const nextItems = (res.extractedItems ?? []).map((item) => {
        const isExistingDraft = currentDrafts.some((d) => d.clientId === item.clientId);
        if (
          !isExistingDraft &&
          !item.existingItemId &&
          item.itemKind !== 'digital' &&
          (!item.locations || item.locations.length === 0) &&
          defaultLoc
        ) {
          return {
            ...item,
            locations: [
              {
                locationId: defaultLoc.id,
                label: defaultLoc.label,
                displayArea: defaultLoc.displayArea,
                lat: defaultLoc.lat ?? null,
                lng: defaultLoc.lng ?? null,
              },
            ],
          };
        }
        return item;
      });
      const shouldReplace = res.mode === 'replace' || currentDrafts.length > 0;
      const nextList = shouldReplace ? nextItems : [...currentDrafts, ...nextItems];

      const listChanged =
        (res.changes && res.changes.length > 0) ||
        JSON.stringify(currentDrafts) !== JSON.stringify(nextList);

      if (listChanged && currentDrafts.length > 0) {
        pushUndoSnapshot(currentDrafts);
      }

      draftsRef.current = nextList;
      setDrafts(nextList);

      const nextBadges: Record<string, 'added' | 'updated'> = {};
      for (const ch of res.changes ?? []) {
        if (ch.clientId && (ch.kind === 'added' || ch.kind === 'updated')) {
          nextBadges[ch.clientId] = ch.kind;
        }
      }
      setCardChangeBadges(nextBadges);

      const nextAssistantTurn: ChatTurn = {
        role: 'assistant',
        content: res.assistantReply,
        changes: res.changes,
      };
      messagesRef.current = [...messagesRef.current, nextAssistantTurn];
      setMessages(messagesRef.current);

      if (projectModeRef.current === 'new') {
        if (
          res.suggestedProjectName &&
          (!projectNameRef.current || res.suggestedProjectName !== projectNameRef.current)
        ) {
          projectNameRef.current = res.suggestedProjectName;
          setProjectName(res.suggestedProjectName);
        }
        if (res.suggestedProjectVisibility) {
          projectVisibilityRef.current = res.suggestedProjectVisibility;
          setProjectVisibility(res.suggestedProjectVisibility);
        }
      }

      if (!isActiveRef.current && nextList.length > 0) {
        onNotify(
          'success',
          'Quick-List ready',
          `${nextList.length} listing card${nextList.length === 1 ? '' : 's'} extracted — open Quick-List to review.`
        );
      }
    },
    [onNotify, pushUndoSnapshot, user?.locations]
  );

  const loadItemIntoDrafts = useCallback(
    async (seed: ItemDTO) => {
      setLoadingExisting(true);
      try {
        let fullItem = seed;
        try {
          const res = await api.getItem(seed.id);
          if (res.item) fullItem = res.item;
        } catch {
          // Fallback to list item DTO if detail fetch fails
        }

        if (draftsRef.current.some((d) => d.existingItemId === fullItem.id)) {
          onNotify('info', 'Listing already loaded', fullItem.name);
          return;
        }

        const nextDraft = itemDtoToDraft(fullItem);
        const nextList = [...draftsRef.current, nextDraft];
        draftsRef.current = nextList;
        setDrafts(nextList);

        setCardChangeBadges((prev) => ({
          ...prev,
          ...(nextDraft.clientId ? { [nextDraft.clientId]: 'added' as const } : {}),
        }));
        const infoTurn: ChatTurn = {
          role: 'assistant',
          content: `Loaded your live listing "${fullItem.name}" for refinement. Tell me what to adjust in chat, or edit its fields on the right.`,
        };
        messagesRef.current = [...messagesRef.current, infoTurn];
        setMessages(messagesRef.current);
        setShowLoadExisting(false);
      } finally {
        setLoadingExisting(false);
      }
    },
    [onNotify]
  );

  const runParse = useCallback(
    async (rawText: string, explicitImages?: PreparedListingImage[]) => {
      const text = rawText.trim();
      const imagesToSend = explicitImages ?? pendingImagesRef.current;
      if (!text && imagesToSend.length === 0) return;

      const attachments = imagesToSend.map((p) => p.attachment);
      const imageUrls = attachments.map((a) => a.url);
      const userDisplayText =
        text ||
        `Auto-list from ${attachments.length} uploaded photo${attachments.length > 1 ? 's' : ''}`;

      const currentMessages = messagesRef.current.map(({ role, content }) => ({ role, content }));
      const nextHistory: ChatTurn[] = [
        ...messagesRef.current,
        {
          role: 'user',
          content: userDisplayText,
          ...(imageUrls.length > 0 ? { imageUrls } : {}),
        },
      ];
      messagesRef.current = nextHistory;
      setMessages(nextHistory);
      if (!explicitImages) {
        pendingImagesRef.current = [];
        setPendingImages([]);
      }
      setParsing(true);

      try {
        const currentDrafts = draftsRef.current;
        const currentCoreDrafts = currentDrafts.map(toCoreDraft);

        if (useByoAi && byoConnection) {
          const savedLocations: ItemLocationEntry[] = (user?.locations ?? []).map((l) => ({
            locationId: l.id,
            label: l.label,
            displayArea: l.displayArea,
            lat: l.lat ?? null,
            lng: l.lng ?? null,
          }));
          const defaultLocRow = user?.locations?.find((l) => l.isDefault) ?? user?.locations?.[0];
          const defaultLocation: ItemLocationEntry | null = defaultLocRow
            ? {
                locationId: defaultLocRow.id,
                label: defaultLocRow.label,
                displayArea: defaultLocRow.displayArea,
                lat: defaultLocRow.lat ?? null,
                lng: defaultLocRow.lng ?? null,
              }
            : null;
          const userDefaults: QuickListUserDefaults | undefined = user
            ? {
                defaultDeliveryMethods: user.logisticsPreferences?.defaultDeliveryMethods,
                locationSensitive: user.logisticsPreferences?.locationSensitive,
                maxDistanceKm: user.logisticsPreferences?.maxDistanceKm,
                locationNotes: user.logisticsPreferences?.locationNotes,
                tradeTiming: user.preferences?.tradeTiming,
                motivations: user.preferences?.motivations,
                openToThirdParty: user.preferences?.openToThirdParty,
                openToChainDelivery: user.preferences?.openToChainDelivery,
                defaultLocation,
                savedLocations,
              }
            : undefined;
          const visionImages = imagesToSend
            .map((p) => p.visionImage)
            .filter((v): v is NonNullable<typeof v> => Boolean(v));
          const rawParsed = await completeByoJson<RawQuickListAiResponse>(byoConnection, {
            system: QUICK_LIST_SYSTEM_PROMPT,
            prompt: buildQuickListUserPrompt({
              text,
              history: nextHistory.map(({ role, content }) => ({ role, content })),
              currentDrafts: currentCoreDrafts,
              images: attachments,
              projectName:
                projectModeRef.current === 'new'
                  ? projectNameRef.current.trim() || undefined
                  : undefined,
              projectVisibility:
                projectModeRef.current === 'new' ? projectVisibilityRef.current : undefined,
              userDefaults,
            }),
            jsonSchema: QUICK_LIST_JSON_SCHEMA,
            maxTokens: 1600,
            ...(visionImages.length > 0 ? { images: visionImages } : {}),
            activity: {
              kind: 'quick_list',
              label:
                attachments.length > 0
                  ? 'Auto-List from Photo'
                  : currentCoreDrafts.length > 0
                    ? 'Quick-List Refine'
                    : 'Quick-List Extract',
              detail: (text || `${attachments.length} photo(s)`).slice(0, 48),
            },
          });
          const parsed =
            reconcileQuickListResult(
              currentCoreDrafts,
              rawParsed,
              text,
              attachments,
              userDefaults
            ) ??
            parseOrRefineQuickListHeuristic(text, currentCoreDrafts, {
              projectName:
                projectModeRef.current === 'new'
                  ? projectNameRef.current.trim() || undefined
                  : undefined,
              projectVisibility:
                projectModeRef.current === 'new' ? projectVisibilityRef.current : undefined,
              attachedImages: attachments,
              userDefaults,
            });
          applyParseResult(parsed);
        } else {
          const res = await api.parseQuickList(text, currentMessages, {
            currentDrafts,
            images: attachments.length > 0 ? attachments : undefined,
            projectName:
              projectModeRef.current === 'new'
                ? projectNameRef.current.trim() || undefined
                : undefined,
            projectVisibility:
              projectModeRef.current === 'new' ? projectVisibilityRef.current : undefined,
          });
          applyParseResult(res);
        }
      } catch (err) {
        onNotify('error', 'Quick-List parse error', err instanceof Error ? err.message : undefined);
      } finally {
        setParsing(false);
      }
    },
    [applyParseResult, byoConnection, onNotify, useByoAi, user]
  );

  const handlePhotoFiles = useCallback(
    async (rawFiles: File[], overrideText?: string) => {
      if (!user) {
        onRequireAuth();
        return;
      }
      if (rawFiles.length === 0 || uploadingPhotos || parsing) return;

      const slots = Math.max(0, 5 - pendingImagesRef.current.length);
      if (slots === 0) {
        onNotify('info', 'Maximum 5 photos can be queued at once');
        return;
      }

      setUploadingPhotos(true);
      try {
        const prepared = await uploadAndPrepareImages(rawFiles, {
          includeBase64: Boolean(useByoAi && byoConnection),
          maxCount: slots,
        });
        if (prepared.attachments.length === 0) {
          onNotify('info', 'Please select PNG, JPG, WebP, or GIF image files');
          return;
        }
        const items: PreparedListingImage[] = prepared.attachments.map((att, idx) => ({
          attachment: att,
          visionImage: prepared.visionImages[idx],
        }));

        const textToUse = overrideText !== undefined ? overrideText : promptRef.current;
        if ((overrideText !== undefined || !textToUse.trim()) && pendingImagesRef.current.length === 0) {
          if (overrideText !== undefined) {
            setPrompt('');
          }
          await runParse(textToUse, items);
        } else {
          const merged = [...pendingImagesRef.current, ...items].slice(0, 5);
          pendingImagesRef.current = merged;
          setPendingImages(merged);
          onNotify(
            'info',
            `Attached ${items.length} photo${items.length > 1 ? 's' : ''}`,
            'Add a note or press Extract Cards to auto-list.'
          );
        }
      } catch (err) {
        onNotify('error', 'Photo upload failed', err instanceof Error ? err.message : undefined);
      } finally {
        setUploadingPhotos(false);
      }
    },
    [byoConnection, onNotify, onRequireAuth, parsing, runParse, uploadingPhotos, useByoAi, user]
  );

  useEffect(() => {
    const trimmed = initialPrompt?.text.trim();
    if (!initialPrompt || !trimmed) return;
    if (lastConsumedPromptIdRef.current === initialPrompt.id) return;

    lastConsumedPromptIdRef.current = initialPrompt.id;
    onConsumeInitialPrompt?.();
    if (draftsRef.current.some((d) => Boolean(d.existingItemId))) {
      pushUndoSnapshot(draftsRef.current);
      draftsRef.current = [];
      setDrafts([]);
      setCardChangeBadges({});
    }
    void runParse(trimmed);
  }, [initialPrompt, onConsumeInitialPrompt, pushUndoSnapshot, runParse]);

  useEffect(() => {
    if (!initialImages || initialImages.files.length === 0) return;
    if (lastConsumedImagesIdRef.current === initialImages.id) return;

    lastConsumedImagesIdRef.current = initialImages.id;
    onConsumeInitialImages?.();
    if (draftsRef.current.some((d) => Boolean(d.existingItemId))) {
      pushUndoSnapshot(draftsRef.current);
      draftsRef.current = [];
      setDrafts([]);
      setCardChangeBadges({});
    }
    void handlePhotoFiles(initialImages.files, initialImages.text ?? '');
  }, [handlePhotoFiles, initialImages, onConsumeInitialImages, pushUndoSnapshot]);

  useEffect(() => {
    if (!initialRefineItem) {
      lastLoadedRefineItemIdRef.current = null;
      return;
    }
    if (lastLoadedRefineItemIdRef.current === initialRefineItem.id) return;
    lastLoadedRefineItemIdRef.current = initialRefineItem.id;
    onConsumeInitialRefineItem?.();
    void loadItemIntoDrafts(initialRefineItem);
  }, [initialRefineItem, loadItemIntoDrafts, onConsumeInitialRefineItem]);

  function handleUndo() {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    draftsRef.current = previous;
    setDrafts(previous);
    setCardChangeBadges({});
    const undoTurn: ChatTurn = {
      role: 'assistant',
      content: 'Reverted your cards to the previous state.',
    };
    messagesRef.current = [...messagesRef.current, undoTurn];
    setMessages(messagesRef.current);
  }

  function handleParse(e: React.FormEvent) {
    e.preventDefault();
    const text = prompt.trim();
    if ((!text && pendingImages.length === 0) || parsing || uploadingPhotos) return;
    setPrompt('');
    void runParse(text);
  }

  function handleTextareaKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) {
        return;
      }
      formRef.current?.requestSubmit();
    }
  }

  function toggleDeliveryMethod(cardIndex: number, method: DeliveryMethod) {
    setDrafts((prev) =>
      prev.map((card, i) => {
        if (i !== cardIndex) return card;
        const exists = card.deliveryMethods.includes(method);
        if (exists && card.deliveryMethods.length <= 1) {
          return card;
        }
        const nextMethods = exists
          ? card.deliveryMethods.filter((m) => m !== method)
          : [...card.deliveryMethods, method];
        return { ...card, deliveryMethods: nextMethods };
      })
    );
  }

  function handleAddStandaloneWantCard() {
    const raw = standaloneWantName.trim();
    if (raw.length < 2) return;
    if (drafts.length >= 6) {
      onNotify('info', 'Maximum 6 draft cards at once', 'Publish or remove a card to add another Want.');
      return;
    }
    const refOffer = drafts.find((d) => d.intent === 'offer_trade') ?? drafts[0];
    const cleanName = raw.charAt(0).toUpperCase() + raw.slice(1);
    const lowerName = cleanName.toLowerCase();
    if (drafts.some((d) => d.intent === 'want' && d.name.trim().toLowerCase() === lowerName)) {
      onNotify('info', 'Already in your Want cards', cleanName);
      setStandaloneWantName('');
      return;
    }
    const inferredCategory = (() => {
      const l = lowerName;
      if (/\b(lens|camera|tripod|fuji|sony|canon|nikon)\b/.test(l)) return 'Photography';
      if (/\b(mic|microphone|headphone|monitor|synth|guitar|speaker|audio|interface)\b/.test(l)) {
        return 'Music & Audio';
      }
      if (/\b(bike|bicycle|gravel|tent|kayak|camp|ski|board|backpack)\b/.test(l)) {
        return 'Sports & Outdoors';
      }
      if (/\b(drill|saw|wrench|tool|sander|workbench)\b/.test(l)) return 'Tools & DIY';
      if (/\b(lamp|desk|chair|table|espresso|coffee|sofa|blender)\b/.test(l)) {
        return 'Home & Furniture';
      }
      if (/\b(laptop|macbook|keyboard|mouse|iphone|ipad|tablet|usb|ssd|gpu|monitor)\b/.test(l)) {
        return 'Electronics';
      }
      return refOffer?.category || 'General';
    })();
    const defaultMethods = user?.logisticsPreferences?.defaultDeliveryMethods;
    const deliveryMethods: DeliveryMethod[] = refOffer?.deliveryMethods?.length
      ? [...refOffer.deliveryMethods]
      : defaultMethods?.length
        ? [...defaultMethods]
        : ['public_meetup'];
    const defLoc = user?.locations?.find((l) => l.isDefault) ?? user?.locations?.[0];
    const locations = refOffer?.locations?.length
      ? refOffer.locations.map((l) => ({ ...l }))
      : defLoc
        ? [
            {
              locationId: defLoc.id,
              label: defLoc.label,
              displayArea: defLoc.displayArea,
              lat: defLoc.lat ?? null,
              lng: defLoc.lng ?? null,
            },
          ]
        : undefined;
    const newClientId = crypto.randomUUID();
    const newCard: QuickListDraftItem = {
      clientId: newClientId,
      intent: 'want',
      listingScope: 'specific',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: inferredCategory,
      name: cleanName,
      description: `Looking for ${cleanName} to trade.`,
      ...(locations ? { locations } : {}),
      estimatedValueTier: 3,
      deliveryMethods,
      specifications: {},
      desiredCategories: [],
      returnWants: [],
    };
    pushUndoSnapshot(drafts);
    setDrafts((prev) => [...prev, newCard]);
    setCardChangeBadges((prev) => ({ ...prev, [newClientId]: 'added' }));
    setStandaloneWantName('');
  }

  async function handleCommit(publishMode: 'publish' | 'draft' = 'publish') {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (drafts.length === 0) return;

    const selectedExistingProj =
      projectMode === 'existing'
        ? eligibleProjects.find((p) => p.id === activeProjectId) ?? null
        : null;

    if (
      publishMode === 'publish' ||
      (projectMode === 'new' && projectVisibility === 'private')
    ) {
      if (projectMode === 'new' && projectName.trim().length < 2) {
        onNotify(
          'info',
          'Project required',
          'Enter a title for the new project, or uncheck "Add to a project".'
        );
        return;
      }
    }
    if (publishMode === 'publish' && projectMode === 'existing' && !activeProjectId) {
      onNotify(
        'info',
        'Select a project',
        'Pick an existing project, switch to New project, or uncheck "Add to a project".'
      );
      return;
    }

    const isSharedProjectSelected =
      (projectMode === 'new' && projectVisibility === 'shared') ||
      (projectMode === 'existing' && selectedExistingProj?.visibility === 'shared');
    if (publishMode === 'draft' && isSharedProjectSelected) {
      onNotify(
        'info',
        'Saved drafts without linking shared project',
        'Shared projects require published listings. Choose a Private project to group drafts.'
      );
    }

    setCommittingMode(publishMode);
    try {
      const basePayload =
        publishMode === 'draft' && isSharedProjectSelected
          ? { items: drafts, publishMode, saveAsProject: false }
          : projectMode === 'existing' && activeProjectId
            ? { items: drafts, publishMode, saveAsProject: false, projectId: activeProjectId }
            : projectMode === 'new' && projectName.trim().length >= 2
              ? {
                  items: drafts,
                  publishMode,
                  saveAsProject: true,
                  projectName: projectName.trim(),
                  projectVisibility,
                }
              : { items: drafts, publishMode, saveAsProject: false };
      const res = await api.commitQuickList(basePayload);
      const createdCount = res.createdItems?.length ?? 0;
      const updatedCount = res.updatedItems?.length ?? 0;
      const summaryParts: string[] = [];
      if (publishMode === 'draft') {
        if (createdCount > 0) {
          summaryParts.push(`Saved ${createdCount} draft${createdCount > 1 ? 's' : ''}`);
        }
        if (updatedCount > 0) {
          summaryParts.push(`Updated ${updatedCount} listing${updatedCount > 1 ? 's' : ''}`);
        }
      } else {
        if (createdCount > 0) {
          summaryParts.push(`Created ${createdCount} listing${createdCount > 1 ? 's' : ''}`);
        }
        if (updatedCount > 0) {
          summaryParts.push(`Updated ${updatedCount} listing${updatedCount > 1 ? 's' : ''}`);
        }
      }

      onNotify(
        'success',
        summaryParts.join(' & ') || (publishMode === 'draft' ? 'Saved Drafts' : 'Saved Quick-List'),
        res.project
          ? `Added to project "${res.project.name}"`
          : publishMode === 'draft'
            ? 'You can resume or publish anytime from Saved Drafts.'
            : undefined
      );
      skipNextAutosaveFlushRef.current = true;
      clearQuickListSession(user.id);
      setAutosaved(false);
      draftsRef.current = [];
      setDrafts([]);
      setPrompt('');
      promptRef.current = '';
      setMessages(defaultMessages);
      messagesRef.current = defaultMessages;
      setProjectMode('none');
      projectModeRef.current = 'none';
      setSelectedProjectId('');
      selectedProjectIdRef.current = '';
      setProjectName('');
      projectNameRef.current = '';
      setUndoStack([]);
      setCardChangeBadges({});
      void qc.invalidateQueries({ queryKey: ['my-quick-list-items'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: ['quick-list-projects'] });
      void qc.invalidateQueries({ queryKey: ['my-drafts'] });
      if (publishMode === 'draft') {
        onSavedDraft?.();
      } else {
        onCommitted([...(res.createdItems ?? []), ...(res.updatedItems ?? [])]);
      }
    } catch (err) {
      onNotify(
        'error',
        publishMode === 'draft' ? 'Failed to save drafts' : 'Failed to commit Quick-List',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setCommittingMode(null);
    }
  }

  const loadedExistingIds = new Set(
    drafts.map((d) => d.existingItemId).filter((id): id is string => Boolean(id))
  );
  const availableExistingItems = (myItemsQuery.data?.items ?? []).filter(
    (it) => it.status !== 'draft' && !loadedExistingIds.has(it.id)
  );
  const activeExistingId =
    selectedExistingId && availableExistingItems.some((it) => it.id === selectedExistingId)
      ? selectedExistingId
      : availableExistingItems[0]?.id ?? '';

  const publishableCount = drafts.filter(
    (d) => !d.existingItemId || d.existingStatus === 'draft'
  ).length;
  const liveUpdateCount = drafts.filter(
    (d) => Boolean(d.existingItemId) && d.existingStatus !== 'draft'
  ).length;
  const commitLabel =
    liveUpdateCount > 0 && publishableCount === 0
      ? `Save Updates to ${liveUpdateCount} Listing${liveUpdateCount > 1 ? 's' : ''}`
      : liveUpdateCount > 0 && publishableCount > 0
        ? `Publish ${publishableCount} & Update ${liveUpdateCount}`
        : `Publish ${publishableCount} Item${publishableCount > 1 ? 's' : ''}`;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Conversational & Photo Input */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploadingPhotos && !parsing) setDraggingPhotos(true);
        }}
        onDragLeave={() => setDraggingPhotos(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingPhotos(false);
          const files = Array.from(e.dataTransfer.files ?? []);
          if (files.length > 0) void handlePhotoFiles(files);
        }}
        onPaste={(e) => {
          const files: File[] = [];
          for (const item of Array.from(e.clipboardData.items ?? [])) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
              const f = item.getAsFile();
              if (f) files.push(f);
            }
          }
          if (files.length > 0) {
            e.preventDefault();
            void handlePhotoFiles(files);
          }
        }}
        className={`lg:col-span-5 bv-card p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
          draggingPhotos ? 'ring-2 ring-[var(--brand-primary)] bg-[var(--brand-soft)]/15' : ''
        }`}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--text-primary)] inline-flex items-center gap-2">
                <Zap className="w-5 h-5 text-[var(--brand-primary)]" />
                Conversational Quick-List
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Turn natural language into structured offers, gifts, and wants—then chat to refine any detail.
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

          <div
            ref={chatLogRef}
            role="log"
            aria-live="polite"
            aria-label="Quick-List conversation"
            className="space-y-2.5 max-h-[24rem] overflow-y-auto pr-1"
          >
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-6 bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'mr-6 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                }`}
              >
                <p className="m-0">{m.content}</p>
                {m.imageUrls && m.imageUrls.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {m.imageUrls.map((url, imgIdx) => (
                      <img
                        key={`${url}-${imgIdx}`}
                        src={url}
                        alt={`Uploaded item ${imgIdx + 1}`}
                        className="h-12 w-12 rounded-lg object-cover border border-white/20"
                      />
                    ))}
                  </div>
                ) : null}
                {m.role === 'assistant' && m.changes && m.changes.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {m.changes.map((ch, cIdx) => (
                      <span
                        key={cIdx}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          ch.kind === 'removed'
                            ? 'bg-[var(--accent-rose-soft)] text-[var(--accent-rose)]'
                            : ch.kind === 'added'
                              ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                              : 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                        }`}
                      >
                        {ch.kind === 'removed'
                          ? `Removed: ${ch.itemName}`
                          : ch.kind === 'added'
                            ? `Added: ${ch.itemName}`
                            : `${ch.itemName}${ch.detail ? ` · ${ch.detail}` : ''}`}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <form
          ref={formRef}
          onSubmit={handleParse}
          className="space-y-2 border-t border-[var(--border-default)] pt-3"
        >
          {drafts.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" aria-label="Quick refinement suggestions">
              {REFINE_SUGGESTION_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setPrompt(chip);
                    textareaRef.current?.focus();
                  }}
                  className="bv-btn bv-btn-secondary text-[11px] py-1 px-2 rounded-full"
                >
                  {chip}
                </button>
              ))}
            </div>
          ) : null}

          <input
            ref={photoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            data-testid="quick-list-photo-input"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length > 0) void handlePhotoFiles(files);
            }}
            className="sr-only"
          />

          {pendingImages.length > 0 ? (
            <div
              data-testid="quick-list-pending-photos"
              className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-2"
            >
              {pendingImages.map((img, i) => (
                <div
                  key={`${img.attachment.url}-${i}`}
                  className="relative rounded-lg overflow-hidden border border-[var(--border-default)] shrink-0"
                >
                  <img
                    src={img.attachment.url}
                    alt={img.attachment.name || `Queued photo ${i + 1}`}
                    className="h-12 w-12 object-cover block"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingImages((prev) => prev.filter((_, idx) => idx !== i))
                    }
                    aria-label="Remove queued photo"
                    className="absolute top-0.5 right-0.5 rounded-full bg-[var(--accent-rose)] text-white p-0.5 border-0 cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
              <span className="text-[11px] text-[var(--text-muted)] px-1">
                Ready for vision extract
              </span>
            </div>
          ) : null}

          <label htmlFor="quick-list-chat-input" className="visually-hidden">
            Quick-List chat prompt
          </label>
          <textarea
            id="quick-list-chat-input"
            ref={textareaRef}
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            placeholder={
              drafts.length > 0
                ? 'Refine cards in chat (e.g. "Change #1 to Keychron Q1 Pro, add shipping, remove #2")…'
                : "Describe items, or drop/pick a photo to auto-list…"
            }
            className="bv-textarea text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="quick-list-photo-button"
                disabled={uploadingPhotos || parsing}
                onClick={() => photoInputRef.current?.click()}
                className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
              >
                {uploadingPhotos ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                )}
                <span>{uploadingPhotos ? 'Uploading…' : 'Photo'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrompt(
                    'Offering a Keychron Q1 mechanical keyboard (like new) and looking for an ergonomic mouse or USB-C audio interface. Also gifting an old desk lamp.'
                  );
                  textareaRef.current?.focus();
                }}
                className="bv-btn bv-btn-ghost text-xs py-1 px-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Fill Example
              </button>
            </div>
            <button
              type="submit"
              disabled={parsing || uploadingPhotos || (!prompt.trim() && pendingImages.length === 0)}
              className="bv-btn bv-btn-primary text-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {parsing
                  ? drafts.length > 0
                    ? 'Refining…'
                    : 'Extracting…'
                  : drafts.length > 0
                    ? 'Refine Cards'
                    : 'Extract Cards'}
              </span>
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
              Refine via chat or edit intents, categories, delivery, and condition before saving.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {autosaved ? (
              <span
                data-testid="quick-list-autosave-status"
                className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]"
              >
                Session autosaved
              </span>
            ) : null}
            {user && availableExistingItems.length > 0 ? (
              <button
                type="button"
                data-testid="quick-list-toggle-load-existing"
                aria-expanded={showLoadExisting}
                onClick={() => setShowLoadExisting((prev) => !prev)}
                className="bv-btn bv-btn-ghost text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Load existing</span>
              </button>
            ) : null}
            {undoStack.length > 0 ? (
              <button
                type="button"
                onClick={handleUndo}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            ) : null}
            {drafts.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  pushUndoSnapshot(drafts);
                  draftsRef.current = [];
                  setDrafts([]);
                  setCardChangeBadges({});
                  if (user?.id) {
                    skipNextAutosaveFlushRef.current = true;
                    clearQuickListSession(user.id);
                    setAutosaved(false);
                  }
                }}
                className="bv-btn bv-btn-ghost text-xs"
              >
                Clear All
              </button>
            ) : null}
          </div>
        </div>

        {/* Collapsible existing listing loader (tucked away so new listings stay front-and-center) */}
        {showLoadExisting && user && availableExistingItems.length > 0 ? (
          <div
            data-testid="quick-list-load-existing-panel"
            className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl bg-[var(--bg-subtle)] p-2.5"
          >
            <label
              htmlFor="quick-list-load-existing"
              className="text-[11px] font-semibold text-[var(--text-secondary)] shrink-0"
            >
              Load Existing Listing:
            </label>
            <select
              id="quick-list-load-existing"
              value={activeExistingId}
              onChange={(e) => setSelectedExistingId(e.target.value)}
              className="bv-select text-xs flex-1"
            >
              {availableExistingItems.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} ({it.intent.replace('_', ' ')} · {CONDITION_LABELS[it.condition]})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!activeExistingId || loadingExisting}
              onClick={() => {
                const target = availableExistingItems.find((it) => it.id === activeExistingId);
                if (target) void loadItemIntoDrafts(target);
              }}
              className="bv-btn bv-btn-secondary text-xs py-1.5 px-3 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{loadingExisting ? 'Loading…' : 'Load Listing'}</span>
            </button>
            <button
              type="button"
              aria-label="Close load existing listing panel"
              onClick={() => setShowLoadExisting(false)}
              className="bv-btn bv-btn-ghost text-xs p-1.5 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        {drafts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center space-y-3 text-xs text-[var(--text-muted)]">
            <p>
              Describe your items on the left, drop a photo anywhere in the composer, or pick a photo
              below to auto-generate a listing card.
            </p>
            <button
              type="button"
              disabled={uploadingPhotos || parsing}
              onClick={() => photoInputRef.current?.click()}
              className="bv-btn bv-btn-secondary text-xs py-1.5 px-3"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>Pick Photo to Auto-List</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {drafts.map((card, idx) => {
              const changeBadge = card.clientId ? cardChangeBadges[card.clientId] : undefined;
              const expCardAccent = experimentsMode
                ? card.intent === 'want'
                  ? 'border-dashed border-[var(--accent-indigo)]/60 bg-[var(--accent-indigo-soft)]/10'
                  : card.intent === 'offer_gift'
                    ? 'border-[var(--border-default)] border-t-[3px] border-t-[var(--accent-emerald)]'
                    : 'border-[var(--border-default)] border-t-[3px] border-t-[var(--brand-primary)]'
                : 'border-[var(--border-default)]';
              return (
                <div
                  key={card.clientId || idx}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${expCardAccent}`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[var(--brand-primary)]">
                        Card #{idx + 1}
                      </span>
                      {experimentsMode ? (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                          style={
                            card.intent === 'want'
                              ? {
                                  backgroundColor: 'var(--accent-indigo-soft)',
                                  color: 'var(--accent-indigo)',
                                }
                              : card.intent === 'offer_gift'
                                ? {
                                    backgroundColor: 'var(--accent-emerald-soft)',
                                    color: 'var(--accent-emerald)',
                                  }
                                : {
                                    backgroundColor: 'var(--brand-soft)',
                                    color: 'var(--brand-soft-fg)',
                                  }
                          }
                        >
                          {INTENT_LABELS[card.intent]}
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          card.existingItemId
                            ? card.existingStatus === 'draft'
                              ? 'bg-[var(--bg-subtle)] text-[var(--accent-amber)]'
                              : 'bg-[var(--accent-indigo-soft)] text-[var(--accent-indigo)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {card.existingItemId
                          ? card.existingStatus === 'draft'
                            ? 'Saved Draft'
                            : 'Live Listing'
                          : 'New Draft'}
                      </span>
                      {(card.listingScope ?? 'specific') === 'general' ? (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                          style={{
                            backgroundColor: 'var(--accent-indigo-soft)',
                            color: 'var(--accent-indigo)',
                          }}
                        >
                          General
                        </span>
                      ) : null}
                      {changeBadge ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            changeBadge === 'added'
                              ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                              : 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                          }`}
                        >
                          {changeBadge === 'added' ? 'New' : 'Updated'}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot(drafts);
                        setDrafts((p) => p.filter((_, i) => i !== idx));
                      }}
                      className="bv-btn bv-btn-ghost p-1 text-[var(--accent-rose)]"
                      aria-label={`Remove Card #${idx + 1}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      aria-label={`Card #${idx + 1} item`}
                      value={card.name}
                      onChange={(e) =>
                        setDrafts((p) =>
                          p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                        )
                      }
                      className="bv-input sm:col-span-2 text-xs font-semibold"
                      placeholder="Item"
                    />
                    <select
                      aria-label={`Card #${idx + 1} intent`}
                      value={card.intent}
                      onChange={(e) => {
                        const nextIntent = e.target.value as ItemIntent;
                        setDrafts((p) =>
                          p.map((x, i) =>
                            i === idx
                              ? {
                                  ...x,
                                  intent: nextIntent,
                                  ...(nextIntent === 'offer_gift'
                                    ? {
                                        flexibility: 'any',
                                        desiredCategories: [],
                                        desiredSummary: undefined,
                                        returnWants: [],
                                      }
                                    : {}),
                                }
                              : x
                          )
                        );
                      }}
                      className="bv-select text-xs"
                    >
                      {ITEM_INTENTS.map((it) => (
                        <option key={it} value={it}>
                          {experimentsMode ? INTENT_LABELS[it] : it}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    <div>
                      <label
                        htmlFor={`draft-scope-${idx}`}
                        className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5"
                      >
                        Scope
                      </label>
                      <select
                        id={`draft-scope-${idx}`}
                        aria-label={`Card #${idx + 1} scope`}
                        value={card.listingScope ?? 'specific'}
                        onChange={(e) => {
                          const nextScope = e.target.value as ListingScope;
                          setDrafts((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    listingScope: nextScope,
                                    ...(nextScope === 'general'
                                      ? { parentItemId: null }
                                      : { subListings: undefined }),
                                  }
                                : x
                            )
                          );
                        }}
                        className="bv-select text-xs"
                      >
                        {LISTING_SCOPES.map((sc) => (
                          <option key={sc} value={sc}>
                            {sc === 'general' ? 'General' : 'Specific'}
                          </option>
                        ))}
                      </select>
                    </div>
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
                            {experimentsMode ? KIND_LABELS[k] : k}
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
                    <div>
                      <label
                        htmlFor={`draft-flexibility-${idx}`}
                        className="block text-[10px] font-semibold text-[var(--text-muted)] mb-0.5"
                      >
                        Match Flexibility
                      </label>
                      <select
                        id={`draft-flexibility-${idx}`}
                        value={card.flexibility}
                        onChange={(e) =>
                          setDrafts((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, flexibility: e.target.value as Flexibility } : x
                            )
                          )
                        }
                        className="bv-select text-xs"
                      >
                        {FLEXIBILITIES.map((flex) => (
                          <option key={flex} value={flex}>
                            {flex}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <span className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                      Delivery Methods
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {DELIVERY_METHODS.map((method) => {
                        const active = card.deliveryMethods.includes(method);
                        return (
                          <button
                            key={method}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleDeliveryMethod(idx, method)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition cursor-pointer ${
                              active
                                ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-default)]'
                            }`}
                          >
                            {method.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    aria-label={`Card #${idx + 1} description`}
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

                  {(card.listingScope ?? 'specific') === 'general' ? (
                    <GeneralListingImageGenerator
                      compact
                      title={card.name}
                      description={card.description}
                      category={card.category}
                      intent={card.intent}
                      itemKind={card.itemKind}
                      subListingNames={(card.subListings ?? []).map((s) => s.name)}
                      existingImageCount={(card.imageUrls ?? []).length}
                      testIdPrefix={`quick-list-${idx}`}
                      onAddImages={(urls) =>
                        setDrafts((p) =>
                          p.map((x, i) =>
                            i === idx
                              ? { ...x, imageUrls: [...(x.imageUrls ?? []), ...urls].slice(0, 5) }
                              : x
                          )
                        )
                      }
                      onNotify={onNotify}
                    />
                  ) : null}

                  {card.itemKind !== 'digital' ? (
                    <ListingLocationsEditor
                      compact
                      locations={card.locations ?? []}
                      onChange={(nextLocs) =>
                        setDrafts((p) =>
                          p.map((x, i) => (i === idx ? { ...x, locations: nextLocs } : x))
                        )
                      }
                      savedLocations={user?.locations ?? []}
                      onLocationCreated={onUserUpdated}
                      onNotify={onNotify}
                      testIdPrefix={`quick-list-card-${idx}-locations`}
                    />
                  ) : null}

                  {Object.keys(card.specifications ?? {}).length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {Object.entries(card.specifications).map(([specKey, specVal]) => (
                        <span
                          key={specKey}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-default)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                        >
                          <span>
                            <strong className="font-semibold text-[var(--text-primary)]">
                              {specKey}:
                            </strong>{' '}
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
                </div>
              );
            })}

            {/* Standalone Want-Listing prompt when offers have no separate Want card yet */}
            {drafts.some((d) => d.intent === 'offer_trade') && !drafts.some((d) => d.intent === 'want') ? (
              <div
                data-testid="quick-list-want-prompt"
                className="rounded-xl border p-3.5 space-y-2"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-indigo-soft) 45%, var(--bg-surface))',
                  borderColor: 'color-mix(in srgb, var(--accent-indigo) 30%, var(--border-default))',
                }}
              >
                <div className="space-y-0.5">
                  <h3 className="text-xs font-extrabold text-[var(--text-primary)] m-0">
                    What would you take in return?
                  </h3>
                  <p className="text-[11px] text-[var(--text-secondary)] m-0">
                    Add separate Want listing(s) so BarterVerse can match your offers into direct swaps &amp; 3-way loops.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    data-testid="quick-list-add-want-input"
                    aria-label="Add standalone want listing"
                    value={standaloneWantName}
                    onChange={(e) => setStandaloneWantName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!e.nativeEvent.isComposing && e.keyCode !== 229) {
                          handleAddStandaloneWantCard();
                        }
                      }
                    }}
                    placeholder="e.g. Studio headphones, gravel bike…"
                    className="bv-input text-xs py-1.5"
                  />
                  <button
                    type="button"
                    data-testid="quick-list-add-want-btn"
                    onClick={handleAddStandaloneWantCard}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-3 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Want Card</span>
                  </button>
                </div>
              </div>
            ) : null}

            {/* Optional: Add listings to an existing or properly named project */}
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="quick-list-project-toggle"
                  checked={projectMode !== 'none'}
                  onChange={(e) => {
                    if (!e.target.checked) {
                      setProjectMode('none');
                    } else {
                      setProjectMode(eligibleProjects.length > 0 ? 'existing' : 'new');
                    }
                  }}
                />
                <FolderPlus className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Add to a project (optional)</span>
              </label>

              {projectMode !== 'none' ? (
                <div className="space-y-2">
                  {eligibleProjects.length > 0 ? (
                    <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5">
                      <button
                        type="button"
                        data-testid="quick-list-project-mode-existing"
                        aria-pressed={projectMode === 'existing'}
                        onClick={() => setProjectMode('existing')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          projectMode === 'existing'
                            ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Existing project
                      </button>
                      <button
                        type="button"
                        data-testid="quick-list-project-mode-new"
                        aria-pressed={projectMode === 'new'}
                        onClick={() => setProjectMode('new')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          projectMode === 'new'
                            ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        New project
                      </button>
                    </div>
                  ) : null}

                  {projectMode === 'existing' && eligibleProjects.length > 0 ? (
                    <select
                      aria-label="Select existing project"
                      data-testid="quick-list-existing-project-select"
                      value={activeProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      className="bv-select text-xs w-full"
                    >
                      {eligibleProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.visibility === 'shared' ? 'Shared' : 'Private'})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-1">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          aria-label="Project title"
                          data-testid="quick-list-new-project-name"
                          value={projectName}
                          onChange={(e) => setProjectName(e.target.value)}
                          placeholder="Project (required)"
                          className="bv-input sm:col-span-2 text-xs"
                        />
                        <select
                          aria-label="Project visibility"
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
                      {projectName.trim().length < 2 ? (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Enter at least 2 characters for the project.
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {((projectMode === 'new' && projectVisibility === 'shared') ||
              (projectMode === 'existing' &&
                eligibleProjects.find((p) => p.id === activeProjectId)?.visibility === 'shared')) ? (
              <p className="text-[11px] text-[var(--accent-amber)] m-0">
                Shared projects require published listings. Choose a Private project if saving as drafts.
              </p>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              {publishableCount > 0 ? (
                <button
                  type="button"
                  data-testid="quick-list-save-draft"
                  disabled={
                    committing ||
                    (projectMode === 'new' &&
                      projectVisibility === 'private' &&
                      projectName.trim().length < 2)
                  }
                  onClick={() => void handleCommit('draft')}
                  className="bv-btn bv-btn-secondary"
                >
                  <FileEdit className="w-4 h-4" />
                  <span>{committingMode === 'draft' ? 'Saving Draft…' : 'Save as Draft'}</span>
                </button>
              ) : null}
              <button
                type="button"
                disabled={committing || (projectMode === 'new' && projectName.trim().length < 2)}
                onClick={() => void handleCommit('publish')}
                className="bv-btn bv-btn-primary"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{committingMode === 'publish' ? 'Saving…' : commitLabel}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
