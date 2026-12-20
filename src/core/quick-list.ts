import {
  DELIVERY_METHODS,
  FLEXIBILITIES,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  LISTING_SCOPES,
  inferEstimatedValueTier,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ItemLocationEntry,
  type ListingScope,
  type Motivation,
  type TradeTiming,
} from './domain/types';

export interface QuickListUserDefaults {
  defaultDeliveryMethods?: DeliveryMethod[];
  locationSensitive?: boolean;
  maxDistanceKm?: number;
  locationNotes?: string;
  tradeTiming?: TradeTiming;
  motivations?: Motivation[];
  openToThirdParty?: boolean;
  openToChainDelivery?: boolean;
  defaultLocation?: ItemLocationEntry | null;
  savedLocations?: ItemLocationEntry[];
}

export interface QuickListReturnWant {
  name: string;
  category: string;
  description?: string;
  flexibility?: Flexibility;
  estimatedValueTier?: number;
}

export interface QuickListSubListing {
  name: string;
  category?: string;
  description?: string;
  itemKind?: ItemKind;
  flexibility?: Flexibility;
  condition?: ItemCondition;
  specifications?: Record<string, string>;
  estimatedValueTier?: number;
}

export interface QuickListImageAttachment {
  url: string;
  key?: string;
  name?: string;
  mimeType?: string;
}

export interface QuickListDraft {
  clientId: string;
  existingItemId?: string | null;
  intent: ItemIntent;
  listingScope?: ListingScope;
  parentItemId?: string | null;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  imageUrls?: string[];
  locations?: ItemLocationEntry[];
  estimatedValueTier: number;
  deliveryMethods: DeliveryMethod[];
  specifications: Record<string, string>;
  desiredCategories: string[];
  desiredSummary?: string;
  returnWants: QuickListReturnWant[];
  subListings?: QuickListSubListing[];
}

export interface QuickListChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface QuickListChange {
  kind: 'added' | 'updated' | 'removed';
  clientId?: string;
  itemName: string;
  detail?: string;
}

export interface QuickListParseResult {
  assistantReply: string;
  extractedItems: QuickListDraft[];
  mode?: 'replace' | 'append';
  changes?: QuickListChange[];
  suggestedProjectName?: string;
  suggestedProjectVisibility?: 'private' | 'shared';
}

export interface RawQuickListAiResponse {
  assistantReply?: string;
  action?: 'replace_all' | 'append' | 'no_change';
  extractedItems?: Array<Record<string, unknown>>;
  suggestedProjectName?: string;
  suggestedProjectVisibility?: 'private' | 'shared';
}

export const QUICK_LIST_SYSTEM_PROMPT = `You are BarterVerse's Conversational Quick-List assistant.
You extract 1 to 6 structured, ready-to-publish barter listings from messy, shorthand, or typo-filled user text and/or uploaded photos, AND iteratively refine existing draft cards or loaded live listings across multi-turn chat.

Rules:
1. Silently correct obvious typos and expand shorthand in "name" and "description" (for example, "xtra large" -> "XL" / "Extra Large", "brokenm" -> "broken").
2. When currentDrafts is non-empty, treat the user's message as conversational refinement on currentDrafts (editing name, description, category, intent, itemKind, flexibility, condition, deliveryMethods, specifications; adding new cards; removing cards; splitting/merging cards; or updating suggestedProjectName / suggestedProjectVisibility). Return the COMPLETE updated list in "extractedItems", preserving each untouched or edited card's exact "clientId" and "existingItemId". Set "action" to "replace_all" (default), "append" (only if emitting newly added cards), or "no_change" (ONLY if currentDrafts is non-empty and no card changed).
3. Output exact canonical enums:
   - intent: "offer_trade" | "offer_gift" | "want" (default to "offer_trade" unless the user clearly states giving away / gifting or wanting / looking for)
   - listingScope: "specific" | "general" (use "general" when the user describes an umbrella/general pool, broad ongoing service, or multi-item bundle open to partial swaps; default "specific")
   - itemKind: "physical" | "service" | "digital"
   - flexibility: "strict" | "category" | "any" (MUST be "any" when intent is "offer_gift")
   - condition: "new" | "like_new" | "good" | "fair" | "for_parts" | "not_applicable" (use "for_parts" for broken/damaged/non-working/needs-repair physical items; use "not_applicable" for service or digital items)
   - deliveryMethods: non-empty array from "pickup" | "ship" | "local_delivery" | "public_meetup" | "digital"
4. Prefer canonical categories: "Sports & Outdoors", "Electronics", "Photography", "Music & Audio", "Home & Furniture", "Tools & DIY", "Garden & Outdoors", "Food & Grocery", "Books & Media", "Vehicles & Parts", "Services", "Digital", "Clothing & Gear", "General".
5. Keep "name" concise and clean (2–8 words, no leading "Offering a" / "Looking for" filler). Populate "specifications" as a flat key-value string map only with real item attributes like brand, model, clothing/frame size, mount, capacity, or color (for example, {"brand":"Trek","size":"XL"}). NEVER extract clothing sizes like "size":"L" from generic adjectives such as "large bags" or "small scratch".
6. Invariant for gifts: when intent is "offer_gift", set flexibility to "any", returnWants to [], desiredCategories to [], and omit desiredSummary.
7. Silently estimate an internal "estimatedValueTier" integer from 1 to 5 (lower for "for_parts" or "fair", 1 for "offer_gift"). NEVER mention dollar amounts, currency, or value tier numbers in "assistantReply", "name", or "description".
8. Keep "assistantReply" concise and ask 1 or 2 helpful follow-up questions when critical info is missing (for example, what specifically is broken for "for_parts" items, or asking what they would take in return when an "offer_trade" has no standalone "want" card yet so we can add Want listing(s) to create matches).
9. When images are attached ("attachedImages" metadata and vision inputs) and currentDrafts is empty, ALWAYS visually inspect the photos and emit at least 1 concrete listing card in "extractedItems" — NEVER return an empty "extractedItems" array or action "no_change", even when userMessage has no extra notes. Always give each photographed item a specific, descriptive "name" and "description" based on what is visible (never generic placeholders like "Photographed Item"), along with brand, model, category, visible condition, specs (such as color, size, quantity, material, or mount), and accessories. If a detail is ambiguous (such as exact contents or container vs. contents), create the best-effort draft card anyway and ask a concise clarifying question in "assistantReply". When "existingDraftImages" is present during refinement of an existing card, use the vision inputs to inspect and update that card's details. Set "imageIndices" (0-based array of indices into "attachedImages") on each extracted card so the right photos remain attached (group multiple angles of the same item on one card, or split distinct items into separate cards).
10. When listingScope is "general" and the user mentions specific sub-items inside it, optionally include them in "subListings" (array of { name, category, description, condition }).
11. When "userDefaultPreferences" is provided, default "deliveryMethods" to userDefaultPreferences.defaultDeliveryMethods for physical/service items unless the user explicitly specifies different delivery preferences in their message (always include "digital" for digital items). Respect their tradeTiming, locationSensitive, and savedLocations context without overriding explicit user instructions.
12. NEVER embed return preferences inside "offer_trade" cards: always set returnWants to [], desiredCategories to [], and omit desiredSummary. Whenever the user mentions items or services they want in return, emit each as its own standalone card with intent: "want" (respecting the 6-card cap).`;

export const QUICK_LIST_JSON_SCHEMA = {
  type: 'object',
  properties: {
    assistantReply: { type: 'string' },
    action: { type: 'string', enum: ['replace_all', 'append', 'no_change'] },
    suggestedProjectName: { type: 'string' },
    suggestedProjectVisibility: { type: 'string', enum: ['private', 'shared'] },
    extractedItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          clientId: { type: 'string' },
          existingItemId: { type: ['string', 'null'] },
          intent: { type: 'string', enum: [...ITEM_INTENTS] },
          listingScope: { type: 'string', enum: [...LISTING_SCOPES] },
          parentItemId: { type: ['string', 'null'] },
          itemKind: { type: 'string', enum: [...ITEM_KINDS] },
          flexibility: { type: 'string', enum: [...FLEXIBILITIES] },
          condition: { type: 'string', enum: [...ITEM_CONDITIONS] },
          category: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          estimatedValueTier: { type: 'integer', minimum: 1, maximum: 5 },
          deliveryMethods: {
            type: 'array',
            items: { type: 'string', enum: [...DELIVERY_METHODS] },
          },
          specifications: { type: 'object' },
          desiredCategories: { type: 'array', items: { type: 'string' } },
          desiredSummary: { type: 'string' },
          imageIndices: {
            type: 'array',
            items: { type: 'integer', minimum: 0 },
          },
          returnWants: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                category: { type: 'string' },
                description: { type: 'string' },
                flexibility: { type: 'string', enum: [...FLEXIBILITIES] },
                estimatedValueTier: { type: 'integer', minimum: 1, maximum: 5 },
              },
              required: ['name', 'category'],
            },
          },
          subListings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                category: { type: 'string' },
                description: { type: 'string' },
                condition: { type: 'string', enum: [...ITEM_CONDITIONS] },
              },
              required: ['name'],
            },
          },
        },
        required: ['intent', 'category', 'name', 'description'],
      },
    },
  },
  required: ['assistantReply', 'extractedItems'],
} as const;

function serializeUserDefaultsForPrompt(
  defaults?: QuickListUserDefaults
): Record<string, unknown> | null {
  if (!defaults) return null;
  const out: Record<string, unknown> = {};
  if (defaults.defaultDeliveryMethods?.length) {
    out.defaultDeliveryMethods = defaults.defaultDeliveryMethods;
  }
  if (typeof defaults.locationSensitive === 'boolean') {
    out.locationSensitive = defaults.locationSensitive;
  }
  if (typeof defaults.maxDistanceKm === 'number' && Number.isFinite(defaults.maxDistanceKm)) {
    out.maxDistanceKm = defaults.maxDistanceKm;
  }
  if (defaults.locationNotes?.trim()) {
    out.locationNotes = defaults.locationNotes.trim();
  }
  if (defaults.tradeTiming) {
    out.tradeTiming = defaults.tradeTiming;
  }
  if (defaults.motivations?.length) {
    out.motivations = defaults.motivations;
  }
  if (defaults.savedLocations?.length) {
    out.savedLocations = defaults.savedLocations.map((loc) => ({
      ...(loc.label ? { label: loc.label } : {}),
      displayArea: loc.displayArea,
    }));
  } else if (defaults.defaultLocation) {
    out.savedLocations = [
      {
        ...(defaults.defaultLocation.label ? { label: defaults.defaultLocation.label } : {}),
        displayArea: defaults.defaultLocation.displayArea,
      },
    ];
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function buildQuickListUserPrompt(input: {
  text: string;
  history?: QuickListChatTurn[];
  currentDrafts?: QuickListDraft[];
  images?: QuickListImageAttachment[];
  existingDraftImages?: Array<{ index: number; cardNumber: number; url?: string }>;
  userDefaults?: QuickListUserDefaults;
  projectName?: string;
  projectVisibility?: 'private' | 'shared';
}): string {
  const trimmedText = input.text.trim();
  const resolvedUserMessage =
    trimmedText ||
    (input.images?.length && (input.currentDrafts?.length ?? 0) === 0
      ? 'Inspect the attached photo(s) and create concrete barter listing draft card(s) for the visible item(s).'
      : input.text);
  const serializedDefaults = serializeUserDefaultsForPrompt(input.userDefaults);

  return JSON.stringify({
    userMessage: resolvedUserMessage,
    ...(serializedDefaults ? { userDefaultPreferences: serializedDefaults } : {}),
    ...(input.images?.length
      ? {
          attachedImages: input.images.map((img, index) => ({
            index,
            name: img.name ?? `photo-${index + 1}`,
          })),
        }
      : {}),
    ...(input.existingDraftImages?.length
      ? { existingDraftImages: input.existingDraftImages }
      : {}),
    currentDrafts: (input.currentDrafts ?? []).map((draft, index) => ({
      cardNumber: index + 1,
      ...draft,
    })),
    currentProject: {
      name: input.projectName ?? '',
      visibility: input.projectVisibility ?? 'private',
    },
    recentHistory: (input.history ?? []).slice(-10),
  });
}

const KNOWN_BRANDS: Array<[RegExp, string]> = [
  [/\btrek\b/i, 'Trek'],
  [/\bspecialized\b/i, 'Specialized'],
  [/\bgiant\b/i, 'Giant'],
  [/\bcannondale\b/i, 'Cannondale'],
  [/\bsanta\s+cruz\b/i, 'Santa Cruz'],
  [/\bshimano\b/i, 'Shimano'],
  [/\bsram\b/i, 'SRAM'],
  [/\bpatagonia\b/i, 'Patagonia'],
  [/\brei\b/i, 'REI'],
  [/\byeti\b/i, 'Yeti'],
  [/\bgarmin\b/i, 'Garmin'],
  [/\bosprey\b/i, 'Osprey'],
  [/\bsony\b/i, 'Sony'],
  [/\bcanon\b/i, 'Canon'],
  [/\bnikon\b/i, 'Nikon'],
  [/\bfujifilm\b|\bfuji\b/i, 'Fujifilm'],
  [/\bleica\b/i, 'Leica'],
  [/\bsigma\b/i, 'Sigma'],
  [/\btamron\b/i, 'Tamron'],
  [/\bgopro\b/i, 'GoPro'],
  [/\bdji\b/i, 'DJI'],
  [/\bapple\b/i, 'Apple'],
  [/\bmacbook\b/i, 'Apple'],
  [/\bipad\b/i, 'Apple'],
  [/\bdell\b/i, 'Dell'],
  [/\blenovo\b|\bthinkpad\b/i, 'Lenovo'],
  [/\bsamsung\b/i, 'Samsung'],
  [/\blg\b/i, 'LG'],
  [/\bkeychron\b/i, 'Keychron'],
  [/\blogitech\b/i, 'Logitech'],
  [/\bnintendo\b/i, 'Nintendo'],
  [/\bplaystation\b/i, 'PlayStation'],
  [/\bxbox\b/i, 'Xbox'],
  [/\bfender\b/i, 'Fender'],
  [/\bgibson\b/i, 'Gibson'],
  [/\byamaha\b/i, 'Yamaha'],
  [/\broland\b/i, 'Roland'],
  [/\bkorg\b/i, 'Korg'],
  [/\bshure\b/i, 'Shure'],
  [/\bfocusrite\b/i, 'Focusrite'],
  [/\baudio[- ]technica\b/i, 'Audio-Technica'],
  [/\bsennheiser\b/i, 'Sennheiser'],
  [/\bbose\b/i, 'Bose'],
  [/\bmoog\b/i, 'Moog'],
  [/\bmakita\b/i, 'Makita'],
  [/\bdewalt\b/i, 'DeWalt'],
  [/\bmilwaukee\b/i, 'Milwaukee'],
  [/\bbosch\b/i, 'Bosch'],
  [/\bryobi\b/i, 'Ryobi'],
  [/\bbreville\b/i, 'Breville'],
  [/\bdyson\b/i, 'Dyson'],
  [/\bkitchenaid\b/i, 'KitchenAid'],
  [/\bikea\b/i, 'IKEA'],
  [/\bherman\s+miller\b/i, 'Herman Miller'],
];

const FOR_PARTS_REGEX =
  /(?:^|[\s,;/(-])(for\s*parts|broken[a-z]?|brokn|borken|non[- ]?working|not\s+working|needs\s+repair|damaged?|busted|defective|salvage)(?=$|[\s,;/).!?-])/i;

function generateClientId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `ql_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function isEnumValue<T extends readonly string[]>(
  allowed: T,
  val: unknown
): val is T[number] {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val);
}

/**
 * Infers one of the canonical BarterVerse categories from free-form text.
 */
export function inferCategoryFromText(text: string): string {
  const t = text.toLowerCase();
  if (/\b(camera|lens|sony|canon|nikon|fujifilm|fuji|tripod|dslr|mirrorless|gopro|dji)\b/.test(t)) {
    return 'Photography';
  }
  if (
    /\b(guitar|amp|synth|turntable|vinyl|piano|microphone|audio interface|studio monitor|headphone|focusrite|fender|shure)\b/.test(
      t
    )
  ) {
    return 'Music & Audio';
  }
  if (
    /\b(laptop|macbook|ipad|tablet|monitor|keyboard|mouse|gpu|ram|ddr|router|phone|console|nintendo|playstation|xbox)\b/.test(
      t
    )
  ) {
    return 'Electronics';
  }
  if (/\b(couch|sofa|chair|desk|table|lamp|espresso|coffee|blender|kitchen|shelf|breville|ikea)\b/.test(t)) {
    return 'Home & Furniture';
  }
  if (/\b(drill|saw|wrench|makita|dewalt|milwaukee|bosch|ryobi|tool|ladder)\b/.test(t)) {
    return 'Tools & DIY';
  }
  if (
    /\b(bike|bicycle|gravel|mtb|trek|specialized|cannondale|tent|camping|backpack|kayak|ski|snowboard|fitness)\b/.test(
      t
    )
  ) {
    return 'Sports & Outdoors';
  }
  if (
    /\b(produce|fruit|fruits|vegetable|vegetables|veggies|hazelnut|hazelnuts|nuts|berries|apples|tomatoes|eggs|honey|sourdough|jam|food|groceries|grocery|herbs|citrus|avocado|avocados)\b/.test(
      t
    )
  ) {
    return 'Food & Grocery';
  }
  if (
    /\b(firewood|mulch|compost|soil|woodchips|wood\s+chips|logs|seedlings|seeds|plants|potting|garden|gardening|lawn\s*mower|hedger|planter|greenhouse|fertilizer)\b/.test(
      t
    )
  ) {
    return 'Garden & Outdoors';
  }
  if (
    /\b(book|books|novel|textbook|comic|comics|manga|board\s+game|blu-?ray|dvd|audiobook)\b/.test(t)
  ) {
    return 'Books & Media';
  }
  if (
    /\b(trailer|car\s+parts|auto\s+parts|motorcycle|scooter|moped|tire|tires|tyre|tyres|car\s+rack|roof\s+rack|tow\s+bar)\b/.test(
      t
    )
  ) {
    return 'Vehicles & Parts';
  }
  if (/\b(jacket|coat|boots|shoes|helmet|gloves|backpack|apparel|clothing|hoodie|jeans)\b/.test(t)) {
    return 'Clothing & Gear';
  }
  if (/\b(tutor|tutoring|lesson|lessons|electrician|wiring|carpentry|repair|design|cleaning|moving)\b/.test(t)) {
    return 'Services';
  }
  if (/\b(figma|ebook|pdf|course|template|software|plugin|sample pack|preset|digital)\b/.test(t)) {
    return 'Digital';
  }
  return 'General';
}

/**
 * Extracts normalized flat specifications (brand, size, mount/interface) from natural text.
 */
export function extractSpecificationsFromText(text: string): Record<string, string> {
  const specs: Record<string, string> = {};

  for (const [pattern, canonical] of KNOWN_BRANDS) {
    if (pattern.test(text)) {
      specs.brand = canonical;
      break;
    }
  }

  const hasSizeContext =
    /\b(jacket|shirt|hoodie|coat|helmet|gloves|bike|bicycle|frame|jersey|pants|shorts|boots|shoes|vest|backpack|wetsuit|apparel|clothing|jeans|sweater)\b/i.test(
      text
    );
  const wheelOrFrameMatch = text.match(/\b(29er|27\.5\s*(?:"|in)?|5[0-9]\s*cm|6[0-2]\s*cm)\b/i);
  if (/\b(?:xx-?large|2xl|xxl)\b/i.test(text)) {
    specs.size = 'XXL';
  } else if (/\b(?:e?xtra[- ]?large|x-?large|xlarge|xl)\b/i.test(text)) {
    specs.size = 'XL';
  } else if (/\b(?:e?xtra[- ]?small|x-?small|xsmall|xs)\b/i.test(text)) {
    specs.size = 'XS';
  } else if (
    /\bsize\s*[:=-]?\s*(?:small|s)\b/i.test(text) ||
    (hasSizeContext && /\bsmall\b/i.test(text))
  ) {
    specs.size = 'S';
  } else if (
    /\bsize\s*[:=-]?\s*(?:medium|m)\b/i.test(text) ||
    (hasSizeContext && /\bmedium\b/i.test(text))
  ) {
    specs.size = 'M';
  } else if (
    /\bsize\s*[:=-]?\s*(?:large|l)\b/i.test(text) ||
    (hasSizeContext && /\blarge\b/i.test(text))
  ) {
    specs.size = 'L';
  } else if (wheelOrFrameMatch) {
    specs.size = wheelOrFrameMatch[1].replace(/\s+/g, '');
  }

  const mountMatch = text.match(
    /\b(sony\s*e-?mount|e-?mount|canon\s*rf|canon\s*ef|nikon\s*z|micro\s*four\s*thirds|mft|usb-?c|thunderbolt)\b/i
  );
  if (mountMatch) {
    specs.mount = mountMatch[1].replace(/\s+/g, ' ').trim();
  }

  return specs;
}

/**
 * Infers canonical item condition from free-form text, tolerating common typos like "brokenm".
 */
export function inferConditionFromText(text: string, itemKind: ItemKind): ItemCondition {
  if (itemKind !== 'physical') {
    return 'not_applicable';
  }
  if (FOR_PARTS_REGEX.test(text)) {
    return 'for_parts';
  }
  if (/\b(brand\s+new|sealed|unused|bnib|nib)\b/i.test(text)) {
    return 'new';
  }
  if (/\b(like\s+new|mint|barely\s+used|excellent\s+condition)\b/i.test(text)) {
    return 'like_new';
  }
  if (/\b(fair|worn|scuffed|beat\s+up|cosmetic\s+wear)\b/i.test(text)) {
    return 'fair';
  }
  return 'good';
}

function normalizeListingScopeValue(val: unknown): ListingScope | undefined {
  if (isEnumValue(LISTING_SCOPES, val)) return val;
  if (typeof val !== 'string') return undefined;
  const s = val.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['general', 'umbrella', 'pool', 'broad', 'partial'].includes(s)) return 'general';
  if (['specific', 'exact', 'single', 'sub_listing'].includes(s)) return 'specific';
  return undefined;
}

function inferListingScopeFromText(text: string): ListingScope {
  if (
    /\b(general\s+listing|general\s+offer|general\s+want|gear\s+pool|various|assorted|ongoing\s+services?|open\s+to\s+partial|bulk\b|selection\s+of|assortment\s+of|fresh\s+(?:produce|fruits?|vegetables?|veggies?|herbs?))\b/i.test(
      text
    )
  ) {
    return 'general';
  }
  return 'specific';
}

function normalizeIntentValue(val: unknown): ItemIntent | undefined {
  if (isEnumValue(ITEM_INTENTS, val)) return val;
  if (typeof val !== 'string') return undefined;
  const s = val.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['trade', 'offer', 'swap', 'offering', 'barter', 'offer_trade'].includes(s)) {
    return 'offer_trade';
  }
  if (['gift', 'free', 'giveaway', 'giving_away', 'donate', 'offer_gift'].includes(s)) {
    return 'offer_gift';
  }
  if (['want', 'wanted', 'looking_for', 'seeking', 'iso', 'wtb', 'request'].includes(s)) {
    return 'want';
  }
  return undefined;
}

function normalizeItemKindValue(val: unknown): ItemKind | undefined {
  if (isEnumValue(ITEM_KINDS, val)) return val;
  if (typeof val !== 'string') return undefined;
  const s = val.trim().toLowerCase();
  if (['physical', 'item', 'good', 'goods', 'product', 'hardware'].includes(s)) {
    return 'physical';
  }
  if (['service', 'services', 'labor', 'help', 'skill', 'tutoring'].includes(s)) {
    return 'service';
  }
  if (['digital', 'software', 'file', 'virtual', 'online', 'download'].includes(s)) {
    return 'digital';
  }
  return undefined;
}

function normalizeFlexibilityValue(val: unknown): Flexibility | undefined {
  if (isEnumValue(FLEXIBILITIES, val)) return val;
  if (typeof val !== 'string') return undefined;
  const s = val.trim().toLowerCase();
  if (s === 'exact' || s === 'strict') return 'strict';
  if (s === 'category' || s === 'similar') return 'category';
  if (s === 'any' || s === 'open' || s === 'flexible') return 'any';
  return undefined;
}

function normalizeConditionValue(val: unknown): ItemCondition | undefined {
  if (isEnumValue(ITEM_CONDITIONS, val)) return val;
  if (typeof val !== 'string') return undefined;
  const s = val.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'new' || s === 'brand_new' || s === 'sealed' || s === 'unused') return 'new';
  if (s === 'like_new' || s === 'mint' || s === 'excellent') return 'like_new';
  if (s === 'good' || s === 'very_good' || s === 'working') return 'good';
  if (s === 'fair' || s === 'worn' || s === 'ok' || s === 'used') return 'fair';
  if (
    s === 'for_parts' ||
    s === 'parts' ||
    s === 'broken' ||
    s === 'brokenm' ||
    s === 'damaged' ||
    s === 'non_working' ||
    s === 'not_working' ||
    s === 'needs_repair' ||
    s === 'salvage'
  ) {
    return 'for_parts';
  }
  if (s === 'not_applicable' || s === 'n/a' || s === 'na' || s === 'none') {
    return 'not_applicable';
  }
  return undefined;
}

/**
 * Extracts explicitly requested delivery methods from free-form text, or null when unmentioned.
 */
export function extractExplicitDeliveryMethodsFromText(text: string): DeliveryMethod[] | null {
  const lower = text.toLowerCase();
  if (!lower.trim()) return null;

  const methods: DeliveryMethod[] = [];
  const shipNegated =
    /\b(?:no\s+ship(?:ping)?|won'?t\s+ship|cannot\s+ship|can'?t\s+ship|pickup\s+only|pick\s+up\s+only|local\s+only)\b/i.test(
      lower
    );
  const pickupOnly = /\b(?:pickup\s+only|pick[- ]?up\s+only)\b/i.test(lower);

  if (/\b(?:pick[- ]?up|local\s+pick[- ]?up|collect|collection)\b/i.test(lower)) {
    methods.push('pickup');
  }
  if (
    !shipNegated &&
    /\b(?:ship|shipping|shippable|mail|postage|courier|can\s+ship|will\s+ship)\b/i.test(lower)
  ) {
    methods.push('ship');
  }
  if (/\b(?:local\s+delivery|can\s+deliver|will\s+deliver|drop[- ]?off)\b/i.test(lower)) {
    methods.push('local_delivery');
  }
  if (/\b(?:meet[- ]?up|public\s+meet|in[- ]?person)\b/i.test(lower)) {
    methods.push('public_meetup');
  }
  if (
    /\b(?:digital\s+delivery|online\s+only|remote\s+only|download|email\s+delivery)\b/i.test(lower)
  ) {
    methods.push('digital');
  }

  if (pickupOnly && methods.every((m) => m === 'pickup')) {
    return ['pickup'];
  }
  const deduped = Array.from(new Set(methods));
  return deduped.length > 0 ? deduped : null;
}

function resolveValidatedDefaultDeliveryMethods(
  defaults?: QuickListUserDefaults
): DeliveryMethod[] | undefined {
  if (!defaults?.defaultDeliveryMethods?.length) return undefined;
  const valid = Array.from(
    new Set(defaults.defaultDeliveryMethods.filter((m) => isEnumValue(DELIVERY_METHODS, m)))
  );
  return valid.length > 0 ? valid : undefined;
}

function resolveLocationsFromDefaults(
  sourceText: string,
  itemKind: ItemKind,
  userDefaults?: QuickListUserDefaults
): ItemLocationEntry[] | undefined {
  if (itemKind === 'digital' || !userDefaults) return undefined;
  const lower = sourceText.toLowerCase();
  const saved = userDefaults.savedLocations ?? [];
  if (lower.trim() && saved.length > 0) {
    const matched = saved
      .filter((loc) => {
        const area = loc.displayArea?.trim().toLowerCase() ?? '';
        const label = loc.label?.trim().toLowerCase() ?? '';
        return (
          (area.length >= 3 && lower.includes(area)) ||
          (label.length >= 3 && lower.includes(label))
        );
      })
      .slice(0, 5)
      .map((loc) => ({ ...loc }));
    if (matched.length > 0) return matched;
  }
  if (userDefaults.defaultLocation) {
    return [{ ...userDefaults.defaultLocation }];
  }
  return undefined;
}

function normalizeDeliveryMethodsValue(
  val: unknown,
  itemKind: ItemKind,
  defaultMethods?: DeliveryMethod[]
): DeliveryMethod[] {
  const mapped: DeliveryMethod[] = [];
  if (Array.isArray(val)) {
    for (const rawEntry of val) {
      if (isEnumValue(DELIVERY_METHODS, rawEntry)) {
        mapped.push(rawEntry);
        continue;
      }
      if (typeof rawEntry !== 'string') continue;
      const s = rawEntry.trim().toLowerCase().replace(/[\s-]+/g, '_');
      if (s === 'pickup' || s === 'local_pickup' || s === 'pick_up') {
        mapped.push('pickup');
      } else if (s === 'ship' || s === 'shipping' || s === 'mail' || s === 'post' || s === 'courier') {
        mapped.push('ship');
      } else if (s === 'local_delivery' || s === 'delivery' || s === 'dropoff' || s === 'drop_off') {
        mapped.push('local_delivery');
      } else if (s === 'public_meetup' || s === 'meetup' || s === 'in_person' || s === 'meet_up') {
        mapped.push('public_meetup');
      } else if (s === 'digital' || s === 'online' || s === 'download' || s === 'email' || s === 'remote') {
        mapped.push('digital');
      }
    }
  }

  const deduped = Array.from(new Set(mapped));
  if (itemKind === 'digital') {
    if (!deduped.includes('digital')) deduped.unshift('digital');
    return deduped;
  }
  if (deduped.length > 0) return deduped;
  if (defaultMethods?.length) {
    const validDefaults = Array.from(
      new Set(defaultMethods.filter((m) => isEnumValue(DELIVERY_METHODS, m)))
    );
    if (validDefaults.length > 0) return validDefaults;
  }
  return ['public_meetup', 'pickup'];
}

function clampTier(val: unknown): number | null {
  const n = typeof val === 'number' ? val : typeof val === 'string' && val.trim() ? Number(val) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(5, Math.max(1, Math.round(n)));
}

function cleanTypoPhrase(input: string): string {
  return input
    .replace(/\bxtra\b/gi, 'extra')
    .replace(/\bbroken[a-z]\b/gi, 'broken')
    .replace(/\bbrokn\b|\bborken\b/gi, 'broken')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sanitizes a single raw Quick-List draft object (from platform AI, BYO-AI, or fallback)
 * into a schema-safe QuickListDraft with deterministic spec/condition backfill.
 */
export function normalizeQuickListDraft(
  raw: Record<string, unknown>,
  sourceText = '',
  fallbackDraft?: QuickListDraft,
  userDefaults?: QuickListUserDefaults
): QuickListDraft {
  const rawName = typeof raw.name === 'string' ? cleanTypoPhrase(raw.name) : '';
  const rawDesc = typeof raw.description === 'string' ? cleanTypoPhrase(raw.description) : '';
  const combinedText = fallbackDraft
    ? `${rawName || fallbackDraft.name} ${rawDesc || fallbackDraft.description}`.trim()
    : `${rawName} ${rawDesc} ${sourceText}`.trim();

  const itemKind = normalizeItemKindValue(raw.itemKind) ?? fallbackDraft?.itemKind ?? 'physical';
  const intent = normalizeIntentValue(raw.intent) ?? fallbackDraft?.intent ?? 'offer_trade';
  const listingScope =
    normalizeListingScopeValue(raw.listingScope) ??
    fallbackDraft?.listingScope ??
    inferListingScopeFromText(`${rawName} ${rawDesc} ${sourceText}`);
  const parentItemId =
    listingScope === 'general'
      ? null
      : raw.parentItemId === null
        ? null
        : typeof raw.parentItemId === 'string' && raw.parentItemId.trim()
          ? raw.parentItemId.trim()
          : fallbackDraft?.parentItemId ?? null;

  let condition = normalizeConditionValue(raw.condition);
  if (itemKind !== 'physical') {
    condition = 'not_applicable';
  } else if (!condition || condition === 'not_applicable') {
    condition =
      fallbackDraft && fallbackDraft.condition !== 'not_applicable'
        ? fallbackDraft.condition
        : inferConditionFromText(combinedText, itemKind);
  }

  const flexibility: Flexibility =
    intent === 'offer_gift'
      ? 'any'
      : normalizeFlexibilityValue(raw.flexibility) ?? fallbackDraft?.flexibility ?? 'category';

  const rawCategory = typeof raw.category === 'string' ? raw.category.trim() : '';
  const category =
    rawCategory && rawCategory.toLowerCase() !== 'general'
      ? rawCategory.slice(0, 80)
      : fallbackDraft?.category || inferCategoryFromText(combinedText);

  const name = (
    rawName.length >= 2
      ? rawName
      : fallbackDraft?.name || cleanTypoPhrase(sourceText) || 'Barter Item'
  ).slice(0, 180);

  const specifications: Record<string, string> = {};
  const hasExplicitSpecs =
    raw.specifications !== undefined &&
    raw.specifications !== null &&
    typeof raw.specifications === 'object' &&
    !Array.isArray(raw.specifications);

  if (hasExplicitSpecs) {
    for (const [k, v] of Object.entries(raw.specifications as Record<string, unknown>)) {
      const key = k.trim();
      if (!key || v === null || v === undefined) continue;
      const val = String(v).trim();
      if (val) specifications[key] = val;
    }
  } else if (fallbackDraft) {
    Object.assign(specifications, fallbackDraft.specifications);
  }

  if (!fallbackDraft) {
    const inferredSpecs = extractSpecificationsFromText(combinedText);
    for (const [k, v] of Object.entries(inferredSpecs)) {
      if (!specifications[k]) {
        specifications[k] = v;
      }
    }
  }

  const descriptionBase =
    rawDesc.length >= 3
      ? rawDesc
      : fallbackDraft?.description && fallbackDraft.description.length >= 3
        ? fallbackDraft.description
        : condition === 'for_parts'
          ? `${name} listed in broken / for parts condition.`
          : `${name} available for barter.`;
  const description = descriptionBase.slice(0, 4000);

  const inferredTier = inferEstimatedValueTier({
    name,
    description,
    category,
    itemKind,
    condition,
    intent,
  });
  let estimatedValueTier =
    clampTier(raw.estimatedValueTier) ?? fallbackDraft?.estimatedValueTier ?? inferredTier;
  if (intent === 'offer_gift') {
    estimatedValueTier = 1;
  } else if (condition === 'for_parts' && estimatedValueTier >= 4) {
    estimatedValueTier = Math.max(1, estimatedValueTier - 1);
  }

  const defaultMethods = resolveValidatedDefaultDeliveryMethods(userDefaults);
  const explicitTextDelivery = !fallbackDraft
    ? extractExplicitDeliveryMethodsFromText(sourceText)
    : null;
  let deliveryMethods: DeliveryMethod[];
  if (!fallbackDraft) {
    if (itemKind === 'digital') {
      deliveryMethods = normalizeDeliveryMethodsValue(raw.deliveryMethods, itemKind, defaultMethods);
    } else if (explicitTextDelivery) {
      deliveryMethods = normalizeDeliveryMethodsValue(
        explicitTextDelivery,
        itemKind,
        defaultMethods
      );
    } else if (defaultMethods?.length) {
      deliveryMethods = normalizeDeliveryMethodsValue(defaultMethods, itemKind, defaultMethods);
    } else {
      deliveryMethods = normalizeDeliveryMethodsValue(raw.deliveryMethods, itemKind);
    }
  } else {
    deliveryMethods =
      Array.isArray(raw.deliveryMethods) && raw.deliveryMethods.length > 0
        ? normalizeDeliveryMethodsValue(raw.deliveryMethods, itemKind, defaultMethods)
        : fallbackDraft.deliveryMethods?.length
          ? normalizeDeliveryMethodsValue(fallbackDraft.deliveryMethods, itemKind, defaultMethods)
          : normalizeDeliveryMethodsValue(undefined, itemKind, defaultMethods);
  }

  const desiredCategories =
    intent === 'offer_gift'
      ? []
      : Array.isArray(raw.desiredCategories)
        ? Array.from(
            new Set(
              raw.desiredCategories
                .map((c) => (typeof c === 'string' ? c.trim() : ''))
                .filter((c) => c.length > 0 && c.length <= 80)
            )
          )
        : fallbackDraft?.desiredCategories
          ? [...fallbackDraft.desiredCategories]
          : [];

  const desiredSummary =
    intent === 'offer_gift'
      ? undefined
      : typeof raw.desiredSummary === 'string'
        ? raw.desiredSummary.trim().slice(0, 1000) || undefined
        : raw.desiredSummary === null
          ? undefined
          : fallbackDraft?.desiredSummary;

  const returnWants: QuickListReturnWant[] = [];
  if (intent === 'offer_trade') {
    const srcWants = Array.isArray(raw.returnWants)
      ? raw.returnWants
      : fallbackDraft?.returnWants ?? [];
    for (const rw of srcWants.slice(0, 5)) {
      if (!rw || typeof rw !== 'object') continue;
      const rec = rw as Record<string, unknown>;
      const rwName = typeof rec.name === 'string' ? rec.name.trim() : '';
      if (rwName.length < 2) continue;
      const rwCat =
        typeof rec.category === 'string' && rec.category.trim()
          ? rec.category.trim().slice(0, 80)
          : inferCategoryFromText(rwName);
      const rwDesc =
        typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim().slice(0, 2000)
          : undefined;
      const rwFlex = normalizeFlexibilityValue(rec.flexibility) ?? 'category';
      const rwTier = clampTier(rec.estimatedValueTier);
      returnWants.push({
        name: rwName.slice(0, 160),
        category: rwCat,
        ...(rwDesc ? { description: rwDesc } : {}),
        flexibility: rwFlex,
        ...(rwTier !== null ? { estimatedValueTier: rwTier } : {}),
      });
    }
  }

  const existingItemId =
    raw.existingItemId === null
      ? null
      : typeof raw.existingItemId === 'string' && raw.existingItemId.trim()
        ? raw.existingItemId.trim()
        : fallbackDraft?.existingItemId ?? null;

  const imageUrls = Array.isArray(raw.imageUrls)
    ? raw.imageUrls
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u) => u.length > 0 && u.length <= 500)
        .slice(0, 5)
    : fallbackDraft?.imageUrls
      ? [...fallbackDraft.imageUrls]
      : undefined;

  const parsedLocations: ItemLocationEntry[] | undefined = Array.isArray(raw.locations)
    ? raw.locations
        .filter((loc): loc is Record<string, unknown> => Boolean(loc && typeof loc === 'object'))
        .map((loc) => {
          const displayArea = typeof loc.displayArea === 'string' ? loc.displayArea.trim().slice(0, 120) : '';
          if (!displayArea) return null;
          const locationId = typeof loc.locationId === 'string' && loc.locationId.trim() ? loc.locationId.trim() : null;
          const label = typeof loc.label === 'string' && loc.label.trim() ? loc.label.trim().slice(0, 80) : null;
          const lat = typeof loc.lat === 'number' && Number.isFinite(loc.lat) ? loc.lat : null;
          const lng = typeof loc.lng === 'number' && Number.isFinite(loc.lng) ? loc.lng : null;
          return {
            locationId,
            label,
            displayArea,
            lat: lat !== null && lng !== null ? lat : null,
            lng: lat !== null && lng !== null ? lng : null,
          };
        })
        .filter((loc): loc is NonNullable<typeof loc> => loc !== null)
        .slice(0, 5)
    : fallbackDraft?.locations
      ? fallbackDraft.locations.map((loc) => ({ ...loc }))
      : undefined;
  const locations =
    !fallbackDraft && itemKind !== 'digital' && (!parsedLocations || parsedLocations.length === 0)
      ? resolveLocationsFromDefaults(sourceText, itemKind, userDefaults) ?? parsedLocations
      : parsedLocations;

  const subListings: QuickListSubListing[] = [];
  if (listingScope === 'general') {
    const srcSubs = Array.isArray(raw.subListings)
      ? raw.subListings
      : fallbackDraft?.subListings ?? [];
    for (const sub of srcSubs.slice(0, 10)) {
      if (!sub || typeof sub !== 'object') continue;
      const rec = sub as Record<string, unknown>;
      const sName = typeof rec.name === 'string' ? rec.name.trim() : '';
      if (sName.length < 2) continue;
      const sCat =
        typeof rec.category === 'string' && rec.category.trim()
          ? rec.category.trim().slice(0, 80)
          : category;
      const sDesc =
        typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim().slice(0, 4000)
          : undefined;
      const sCond = normalizeConditionValue(rec.condition);
      subListings.push({
        name: sName.slice(0, 180),
        category: sCat,
        ...(sDesc ? { description: sDesc } : {}),
        ...(sCond ? { condition: sCond } : {}),
      });
    }
  }

  return {
    clientId:
      typeof raw.clientId === 'string' && raw.clientId.trim()
        ? raw.clientId.trim()
        : fallbackDraft?.clientId || generateClientId(),
    ...(existingItemId ? { existingItemId } : {}),
    intent,
    listingScope,
    ...(parentItemId ? { parentItemId } : {}),
    itemKind,
    flexibility,
    condition,
    category,
    name,
    description,
    ...(imageUrls !== undefined ? { imageUrls } : {}),
    ...(locations !== undefined ? { locations } : {}),
    estimatedValueTier,
    deliveryMethods,
    specifications,
    desiredCategories,
    ...(desiredSummary ? { desiredSummary } : {}),
    returnWants,
    ...(subListings.length > 0 ? { subListings } : {}),
  };
}

export function stripForbiddenValueCopy(reply: string): string {
  return reply
    .replace(/\b(?:estimated\s*)?(?:value\s*)?tier\s*[1-5]\b/gi, 'swap band')
    .replace(/\$\s*\d+(?:[.,]\d+)?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferItemKindFromText(text: string): ItemKind {
  const lower = text.toLowerCase();
  if (/\b(figma|ebook|pdf|template|software|license|sample\s+pack|digital|preset)\b/i.test(lower)) {
    return 'digital';
  }
  if (
    /\b(tutoring|lessons|wiring|electrician|carpentry|repair\s+service|photography\s+session|hours\s+of|service)\b/i.test(
      lower
    )
  ) {
    return 'service';
  }
  return 'physical';
}

function buildStandaloneWantDraft(input: {
  name: string;
  category?: string;
  description?: string;
  flexibility?: Flexibility;
  estimatedValueTier?: number;
  deliveryMethods?: DeliveryMethod[];
  locations?: ItemLocationEntry[];
  userDefaults?: QuickListUserDefaults;
}): QuickListDraft {
  const cleanName = cleanTypoPhrase(input.name)
    .replace(/^(?:a|an|some)\s+/i, '')
    .replace(/[.!?,;:\s]+$/g, '')
    .trim()
    .slice(0, 120);
  const titledName = cleanName
    ? cleanName
        .split(/\s+/)
        .map((word) => {
          if (word.length <= 3 && word === word.toUpperCase()) return word;
          if (/^(?:q1|usb-?c|xl|xxl|xs|4k|rf|ef)$/i.test(word)) return word.toUpperCase();
          return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(' ')
    : 'Desired Item';
  const itemKind = inferItemKindFromText(titledName);
  const category = input.category?.trim() || inferCategoryFromText(titledName);
  const condition: ItemCondition = itemKind === 'physical' ? 'good' : 'not_applicable';
  const defaultMethods = resolveValidatedDefaultDeliveryMethods(input.userDefaults);
  const deliveryMethods: DeliveryMethod[] =
    itemKind === 'digital'
      ? ['digital']
      : input.deliveryMethods?.length
        ? [...input.deliveryMethods]
        : defaultMethods?.length
          ? [...defaultMethods]
          : ['public_meetup', 'pickup'];
  const locations =
    itemKind === 'digital'
      ? undefined
      : input.locations?.length
        ? input.locations.map((l) => ({ ...l }))
        : resolveLocationsFromDefaults('', itemKind, input.userDefaults);

  return {
    clientId: generateClientId(),
    intent: 'want',
    listingScope: 'specific',
    itemKind,
    flexibility: input.flexibility ?? 'category',
    condition,
    category,
    name: titledName,
    description: input.description?.trim() || `Looking for ${titledName} to trade.`,
    ...(locations ? { locations } : {}),
    estimatedValueTier:
      input.estimatedValueTier ??
      inferEstimatedValueTier({
        name: titledName,
        category,
        itemKind,
        condition,
        intent: 'want',
      }),
    deliveryMethods,
    specifications: extractSpecificationsFromText(titledName),
    desiredCategories: [],
    returnWants: [],
  };
}

/**
 * Promotes any legacy embedded returnWants on offer_trade cards into standalone intent: 'want'
 * cards, and clears returnWants / desiredCategories / desiredSummary on every returned card.
 * Gift cards drop any returnWants without promoting them (preserving the gift invariant).
 */
export function promoteReturnWantsToStandaloneCards(
  items: QuickListDraft[],
  userDefaults?: QuickListUserDefaults,
  maxCards = 6
): QuickListDraft[] {
  const existingWantNames = new Set(
    items
      .filter((it) => it.intent === 'want')
      .map((it) => it.name.trim().toLowerCase())
  );

  const promoted: QuickListDraft[] = [];
  for (const item of items) {
    const cleanedItem: QuickListDraft = {
      ...item,
      desiredCategories: [],
      desiredSummary: undefined,
      returnWants: [],
    };
    promoted.push(cleanedItem);

    if (item.intent === 'offer_trade' && item.returnWants.length > 0) {
      for (const rw of item.returnWants) {
        if (promoted.length >= maxCards) break;
        const rwName = rw.name.trim();
        if (rwName.length < 2) continue;
        const key = rwName.toLowerCase();
        if (existingWantNames.has(key)) continue;
        existingWantNames.add(key);
        promoted.push(
          buildStandaloneWantDraft({
            name: rwName,
            category: rw.category,
            description: rw.description,
            flexibility: rw.flexibility,
            estimatedValueTier: rw.estimatedValueTier,
            deliveryMethods: item.deliveryMethods,
            locations: item.locations,
            userDefaults,
          })
        );
      }
    }
  }

  return promoted.slice(0, maxCards);
}

/**
 * Builds a concise assistant reply with targeted follow-up questions when details are sparse.
 */
export function buildFollowUpReply(
  extractedItems: QuickListDraft[],
  existingReply?: string
): string {
  const partsItem = extractedItems.find((it) => it.condition === 'for_parts');
  const hasWant = extractedItems.some((it) => it.intent === 'want');
  const openOffer = !hasWant ? extractedItems.find((it) => it.intent === 'offer_trade') : undefined;

  let followUp = '';
  if (partsItem && openOffer) {
    followUp = `What specifically is broken or missing on "${partsItem.name}", and what would you take in return so I can add Want listing(s) for matches (or gift it)?`;
  } else if (partsItem) {
    followUp = `What specifically is broken or missing on "${partsItem.name}"? Adding that helps repair traders and parts seekers match accurately.`;
  } else if (openOffer) {
    followUp = `What would you take in return? Tell me and I'll add separate Want listing(s) to create matches, or let me know if you'd rather gift it.`;
  }

  const cleanedExisting = existingReply ? stripForbiddenValueCopy(existingReply) : '';
  if (cleanedExisting) {
    if (!cleanedExisting.includes('?') && followUp) {
      return `${cleanedExisting} ${followUp}`;
    }
    return cleanedExisting;
  }

  const summary =
    extractedItems.length > 1
      ? `Drafted ${extractedItems.length} listings (${extractedItems.map((i) => i.name).join(', ')}).`
      : `Drafted "${extractedItems[0]?.name ?? 'Barter Item'}" (${extractedItems[0]?.category ?? 'General'}${
          extractedItems[0]?.condition === 'for_parts' ? ', For Parts' : ''
        }).`;

  return followUp ? `${summary} ${followUp}` : `${summary} Review or tweak the cards below before publishing.`;
}

/**
 * Normalizes a full AI JSON response into a schema-safe QuickListParseResult.
 * Returns null if no valid items were extracted so callers can fall back deterministically.
 */
export function normalizeQuickListResponse(
  raw: RawQuickListAiResponse | null | undefined,
  sourceText: string,
  userDefaults?: QuickListUserDefaults
): QuickListParseResult | null {
  if (!raw || !Array.isArray(raw.extractedItems) || raw.extractedItems.length === 0) {
    return null;
  }

  const rawNormalized = raw.extractedItems
    .slice(0, 6)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => normalizeQuickListDraft(item, sourceText, undefined, userDefaults));

  if (rawNormalized.length === 0) {
    return null;
  }

  const extractedItems = promoteReturnWantsToStandaloneCards(rawNormalized, userDefaults, 6);

  const suggestedProjectName =
    typeof raw.suggestedProjectName === 'string' && raw.suggestedProjectName.trim()
      ? raw.suggestedProjectName.trim().slice(0, 120)
      : undefined;

  return {
    assistantReply: buildFollowUpReply(
      extractedItems,
      typeof raw.assistantReply === 'string' ? raw.assistantReply : undefined
    ),
    extractedItems,
    ...(suggestedProjectName ? { suggestedProjectName } : {}),
  };
}

function buildCleanedHeuristicListing(
  mainPart: string,
  specs: Record<string, string>,
  condition: ItemCondition
): { name: string; description: string } {
  const withoutLead = mainPart
    .replace(
      /^(?:also\s+)?(?:i['’]?ve\s+got|i\s+have\s+got|i['’]?m\s+offering|im\s+offering|looking\s+to\s+trade|want\s+to\s+swap|free\s*:|for\s+free|i\s+have|offering|trading|gifting|giving\s+away|donating|looking\s+for|in\s+search\s+of|wanting|seeking|need|want|wtb|iso)\s+/i,
      ''
    )
    .replace(/^(?:a|an|the)\s+/i, '')
    .trim();

  const normalizedWords = withoutLead
    .replace(/\(\s*(for\s+parts|broken|like\s+new|brand\s+new|mint|fair|good)\s*\)/gi, ' ')
    .replace(
      /(?:^|[\s,;/(-])(for\s*parts|broken[a-z]?|brokn|borken|non[- ]?working|not\s+working|needs\s+repair|damaged?|busted|defective|salvage)(?=$|[\s,;/).!?-])/gi,
      ' '
    )
    .replace(/\b(?:e?xtra[- ]?large|x-?large|xlarge|xl)\b/gi, specs.size === 'XL' ? ' ' : 'XL')
    .replace(/\bxtra\b/gi, 'extra')
    .replace(/[.!?,;:\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const titledBase = (normalizedWords || cleanTypoPhrase(withoutLead) || 'Barter Item')
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 3 && word === word.toUpperCase()) return word;
      if (/^(?:q1|usb-?c|xl|xxl|xs|4k|rf|ef)$/i.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');

  const tags: string[] = [];
  if (specs.size && !new RegExp(`\\b${specs.size}\\b`, 'i').test(titledBase)) {
    tags.push(specs.size);
  }
  if (condition === 'for_parts') {
    tags.push('For Parts');
  }

  const name = (tags.length > 0 ? `${titledBase} (${tags.join(', ')})` : titledBase).slice(0, 120);

  const hadTypoOrFragment =
    /\bxtra\b|\bbroken[a-z]\b|\bbrokn\b|\bborken\b/i.test(mainPart) ||
    (!/[.!]$/.test(mainPart) && mainPart.split(/\s+/).length <= 8);

  let description: string;
  if (hadTypoOrFragment) {
    const specText = specs.size ? ` (size ${specs.size})` : '';
    const condText =
      condition === 'for_parts'
        ? 'listed in broken / for parts condition'
        : condition === 'like_new'
          ? 'in like-new condition'
          : condition === 'new'
            ? 'brand new'
            : condition === 'fair'
              ? 'in fair condition'
              : 'available for trade';
    description = `${titledBase}${specText}, ${condText}.`;
  } else {
    description = cleanTypoPhrase(mainPart);
    if (description.length < 3) {
      description = `${name} available for barter.`;
    }
  }

  return { name, description };
}

/**
 * Typo-tolerant deterministic parser used when platform/BYO AI is unavailable or fails.
 */
export function parseQuickListHeuristic(
  text: string,
  userDefaults?: QuickListUserDefaults
): QuickListParseResult {
  const defaultMethods = resolveValidatedDefaultDeliveryMethods(userDefaults);
  const segments = text
    .split(/\n|;|(?:\s+and\s+also\s+)|(?:\.\s+also\s+)/i)
    .map((s) =>
      s
        .trim()
        .replace(/^(?:[-*•]+|\d+[.)])\s+/, '')
        .replace(/\.+$/, '')
        .trim()
    )
    .filter((s) => s.length >= 3);

  const rawChunks = segments.length > 0 ? segments : [text.trim()];
  const extractedItems: QuickListDraft[] = [];

  for (const chunk of rawChunks.slice(0, 6)) {
    const lower = chunk.toLowerCase();
    let intent: ItemIntent = 'offer_trade';
    if (
      /\b(giving\s+away|gift|gifting|free\s+to\s+good\s+home|for\s+free|donating|offer_gift)\b/i.test(
        lower
      ) ||
      /^\s*free\s*:/i.test(lower)
    ) {
      intent = 'offer_gift';
    } else if (/^\s*(want|wanting|looking\s+for|in\s+search\s+of|seeking|need|wtb|iso)\b/i.test(lower)) {
      intent = 'want';
    }

    const itemKind = inferItemKindFromText(chunk);

    let mainPart = chunk;
    let returnPart = '';
    const returnSplit = chunk.match(
      /^(.*?)\s+(?:(?:and|,)\s+)?(?:in\s+return\s+for|looking\s+for|wanting|open\s+to|for\s+a|for\s+an)\s+(.+)$/i
    );
    if (returnSplit && intent === 'offer_trade') {
      mainPart = returnSplit[1].trim();
      returnPart = returnSplit[2].trim().replace(/[.!?]+$/, '');
    }

    const condition = inferConditionFromText(mainPart, itemKind);
    const listingScope = inferListingScopeFromText(chunk);
    const specifications = extractSpecificationsFromText(mainPart);
    const category = inferCategoryFromText(mainPart);
    const { name, description } = buildCleanedHeuristicListing(mainPart, specifications, condition);

    const explicitDelivery = extractExplicitDeliveryMethodsFromText(chunk);
    const deliveryMethods: DeliveryMethod[] =
      itemKind === 'digital'
        ? ['digital']
        : explicitDelivery
          ? explicitDelivery
          : defaultMethods?.length
            ? [...defaultMethods]
            : ['public_meetup', 'pickup'];
    const locations = resolveLocationsFromDefaults(chunk, itemKind, userDefaults);

    const estimatedValueTier = inferEstimatedValueTier({
      name,
      description,
      category,
      itemKind,
      condition,
      intent,
    });

    extractedItems.push({
      clientId: generateClientId(),
      intent,
      listingScope,
      itemKind,
      flexibility: intent === 'offer_gift' || listingScope === 'general' ? 'any' : 'category',
      condition,
      category,
      name,
      description,
      ...(locations ? { locations } : {}),
      estimatedValueTier,
      deliveryMethods,
      specifications,
      desiredCategories: [],
      returnWants: [],
    });

    if (returnPart && intent === 'offer_trade' && extractedItems.length < 6) {
      const wantPieces = returnPart
        .split(/\s*(?:,|\/|\bor\b)\s*/i)
        .map((p) => p.replace(/^(?:a|an|some)\s+/i, '').replace(/[.!?]+$/, '').trim())
        .filter((p) => p.length >= 2)
        .slice(0, 3);
      for (const wp of wantPieces) {
        if (extractedItems.length >= 6) break;
        const wantDraft = buildStandaloneWantDraft({
          name: wp,
          deliveryMethods,
          locations,
          userDefaults,
        });
        const dup = extractedItems.some(
          (it) => it.intent === 'want' && it.name.toLowerCase() === wantDraft.name.toLowerCase()
        );
        if (!dup) {
          extractedItems.push(wantDraft);
        }
      }
    }
    if (extractedItems.length >= 6) break;
  }

  const categories = Array.from(new Set(extractedItems.map((i) => i.category)));
  const suggestedProjectName =
    extractedItems.length > 1
      ? `${categories[0] ?? 'Community'} Swap Bundle`
      : undefined;

  return {
    assistantReply: buildFollowUpReply(extractedItems),
    extractedItems,
    ...(suggestedProjectName ? { suggestedProjectName } : {}),
  };
}

function describeDraftFieldDiff(prev: QuickListDraft, next: QuickListDraft): string[] {
  const diffs: string[] = [];
  if (prev.name !== next.name) diffs.push(`renamed to "${next.name}"`);
  if (prev.intent !== next.intent) diffs.push(`intent ${prev.intent} -> ${next.intent}`);
  if ((prev.listingScope ?? 'specific') !== (next.listingScope ?? 'specific')) {
    diffs.push(`scope -> ${next.listingScope ?? 'specific'}`);
  }
  if (prev.itemKind !== next.itemKind) diffs.push(`kind ${prev.itemKind} -> ${next.itemKind}`);
  if (prev.category !== next.category) diffs.push(`category -> ${next.category}`);
  if (prev.condition !== next.condition) {
    diffs.push(`condition -> ${next.condition.replace('_', ' ')}`);
  }
  if (prev.flexibility !== next.flexibility) diffs.push(`flexibility -> ${next.flexibility}`);
  if (prev.description !== next.description) diffs.push('description updated');

  const addedDelivery = next.deliveryMethods.filter((d) => !prev.deliveryMethods.includes(d));
  const removedDelivery = prev.deliveryMethods.filter((d) => !next.deliveryMethods.includes(d));
  for (const d of addedDelivery) diffs.push(`+${d.replace('_', ' ')}`);
  for (const d of removedDelivery) diffs.push(`-${d.replace('_', ' ')}`);

  if (JSON.stringify(prev.specifications) !== JSON.stringify(next.specifications)) {
    diffs.push('specs updated');
  }
  if (JSON.stringify(prev.returnWants) !== JSON.stringify(next.returnWants)) {
    diffs.push(`return-wants (${next.returnWants.length})`);
  } else if ((prev.desiredSummary ?? '') !== (next.desiredSummary ?? '')) {
    diffs.push('desired return updated');
  }
  return diffs;
}

/**
 * Computes human-readable card diffs between two Quick-List draft lists without
 * exposing internal value tier numbers or currency.
 */
export function diffQuickListDrafts(
  prev: QuickListDraft[],
  next: QuickListDraft[]
): QuickListChange[] {
  const changes: QuickListChange[] = [];
  const prevByClient = new Map(prev.map((d) => [d.clientId, d]));
  const prevByExisting = new Map(
    prev.filter((d) => Boolean(d.existingItemId)).map((d) => [d.existingItemId!, d])
  );
  const matchedPrevClientIds = new Set<string>();

  for (const item of next) {
    const match =
      prevByClient.get(item.clientId) ??
      (item.existingItemId ? prevByExisting.get(item.existingItemId) : undefined);
    if (!match) {
      changes.push({
        kind: 'added',
        clientId: item.clientId,
        itemName: item.name,
        detail: `${item.intent.replace('_', ' ')} · ${item.category}`,
      });
      continue;
    }

    matchedPrevClientIds.add(match.clientId);
    const diffs = describeDraftFieldDiff(match, item);
    if (diffs.length > 0) {
      changes.push({
        kind: 'updated',
        clientId: item.clientId,
        itemName: item.name,
        detail: diffs.join(', '),
      });
    }
  }

  for (const oldItem of prev) {
    if (!matchedPrevClientIds.has(oldItem.clientId)) {
      changes.push({
        kind: 'removed',
        clientId: oldItem.clientId,
        itemName: oldItem.name,
      });
    }
  }

  return changes;
}

const REMOVAL_INTENT_RE = /\b(remove|delete|drop|clear|reset|discard|scrap)\b/i;
const PURE_ADDITIVE_RE = /^\s*(?:also\s+add|add\s+another|i\s+also\s+have|plus\b|another\b)/i;
const REPLACE_OR_MODIFY_RE =
  /\b(remove|delete|drop|clear|replace|swap out|merge|split|update|change|make|set|rename)\b/i;

const GENERIC_IMAGE_BASENAME_RE =
  /^(?:img|pxl|dsc|dscn|dscf|mvimg|screenshot|photo|picture|pic|image|camera|upload|file|tiny|cover|test|untitled|blob)(?:[-_\s]?\d+)*$/i;

function extractMeaningfulImageHint(rawName?: string): string | null {
  if (!rawName) return null;
  const stem = rawName
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^(?:img|pxl|mvimg|dsc)[_-]?\d{6,}[_-]?/i, '')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '')
    .replace(/\b\d{10,14}\b/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stem || stem.length < 2 || GENERIC_IMAGE_BASENAME_RE.test(stem)) {
    return null;
  }
  return stem;
}

export function attachUploadedImagesToDrafts(
  drafts: QuickListDraft[],
  rawItems: Array<Record<string, unknown>> | undefined,
  attachedImages: QuickListImageAttachment[] | undefined,
  existingClientIds?: Set<string>
): QuickListDraft[] {
  if (!attachedImages?.length || drafts.length === 0) {
    return drafts;
  }

  const allUrls = Array.from(
    new Set(attachedImages.map((img) => img.url).filter((u) => u.length > 0))
  ).slice(0, 5);
  if (allUrls.length === 0) {
    return drafts;
  }

  const targetIndices = drafts
    .map((d, idx) => (!existingClientIds || !existingClientIds.has(d.clientId) ? idx : -1))
    .filter((idx) => idx >= 0);
  const resolvedTargets = targetIndices.length > 0 ? targetIndices : [0];

  const mappedPerTarget = new Map<number, string[]>();
  let anyExplicitMapping = false;

  for (const idx of resolvedTargets) {
    const raw = rawItems?.[idx];
    const indices = Array.isArray(raw?.imageIndices)
      ? raw.imageIndices.filter(
          (n): n is number =>
            typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < attachedImages.length
        )
      : [];
    if (indices.length > 0) {
      anyExplicitMapping = true;
      const urls = Array.from(new Set(indices.map((i) => attachedImages[i].url)));
      mappedPerTarget.set(idx, urls);
    }
  }

  return drafts.map((draft, idx) => {
    if (!resolvedTargets.includes(idx)) {
      return draft;
    }

    let extraUrls: string[] = [];
    const explicit = mappedPerTarget.get(idx);
    if (explicit) {
      extraUrls = explicit;
    } else if (!anyExplicitMapping) {
      if (resolvedTargets.length === 1) {
        extraUrls = allUrls;
      } else if (resolvedTargets.length === attachedImages.length) {
        const targetPos = resolvedTargets.indexOf(idx);
        extraUrls = [attachedImages[targetPos].url];
      } else {
        const targetPos = resolvedTargets.indexOf(idx);
        extraUrls = [attachedImages[targetPos % attachedImages.length].url];
      }
    }

    if (extraUrls.length === 0) {
      return draft;
    }
    const merged = Array.from(new Set([...(draft.imageUrls ?? []), ...extraUrls])).slice(0, 5);
    return {
      ...draft,
      imageUrls: merged,
    };
  });
}

function buildDraftsFromImagesHeuristic(
  images: QuickListImageAttachment[],
  userDefaults?: QuickListUserDefaults
): QuickListDraft[] {
  if (images.length === 0) return [];
  const defaultMethods = resolveValidatedDefaultDeliveryMethods(userDefaults) ?? [
    'public_meetup',
    'pickup',
  ];
  const defaultLocations = resolveLocationsFromDefaults('', 'physical', userDefaults);
  const hints = images.map((img) => extractMeaningfulImageHint(img.name));
  const distinctHints = Array.from(
    new Set(hints.filter((h): h is string => Boolean(h)).map((h) => h.toLowerCase()))
  );

  // Split into separate cards when multiple photos clearly name distinct items;
  // otherwise group angles together onto one card.
  if (images.length > 1 && distinctHints.length > 1) {
    return images.slice(0, 6).map((img, idx) => {
      const hint = hints[idx];
      if (hint) {
        const parsed = parseQuickListHeuristic(hint, userDefaults).extractedItems[0];
        if (parsed) {
          return {
            ...parsed,
            imageUrls: [img.url],
            description: `${parsed.name} shown in uploaded photo. Confirm its title and condition.`,
          };
        }
      }
      const name = `Photographed Item #${idx + 1}`;
      return {
        clientId: generateClientId(),
        intent: 'offer_trade',
        itemKind: 'physical',
        flexibility: 'category',
        condition: 'good',
        category: 'General',
        name,
        description: 'Item shown in uploaded photo. Add title and condition details.',
        imageUrls: [img.url],
        ...(defaultLocations ? { locations: defaultLocations.map((l) => ({ ...l })) } : {}),
        estimatedValueTier: 3,
        deliveryMethods: [...defaultMethods],
        specifications: {},
        desiredCategories: [],
        returnWants: [],
      };
    });
  }

  const primaryHint = hints.find((h): h is string => Boolean(h)) ?? null;
  const imageUrls = Array.from(new Set(images.map((i) => i.url))).slice(0, 5);
  if (primaryHint) {
    const parsed = parseQuickListHeuristic(primaryHint, userDefaults).extractedItems[0];
    if (parsed) {
      return [
        {
          ...parsed,
          imageUrls,
          description: `${parsed.name} from uploaded photo${imageUrls.length > 1 ? 's' : ''}. Add condition notes.`,
        },
      ];
    }
  }

  return [
    {
      clientId: generateClientId(),
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'General',
      name: 'Photographed Item',
      description: `Item shown in uploaded photo${imageUrls.length > 1 ? 's' : ''}. Add the item title and condition details.`,
      imageUrls,
      ...(defaultLocations ? { locations: defaultLocations.map((l) => ({ ...l })) } : {}),
      estimatedValueTier: 3,
      deliveryMethods: [...defaultMethods],
      specifications: {},
      desiredCategories: [],
      returnWants: [],
    },
  ];
}

/**
 * Reconciles AI output against existing Quick-List drafts, preserving client/live IDs
 * and protecting current cards from accidental omission by smaller models.
 */
export function reconcileQuickListResult(
  currentDrafts: QuickListDraft[],
  rawAiResponse: RawQuickListAiResponse | null | undefined,
  userText: string,
  attachedImages?: QuickListImageAttachment[],
  userDefaults?: QuickListUserDefaults
): QuickListParseResult | null {
  const normalizedCurrent = currentDrafts.map((d) =>
    normalizeQuickListDraft(d as unknown as Record<string, unknown>, '', d)
  );

  if (normalizedCurrent.length === 0) {
    const initial = normalizeQuickListResponse(rawAiResponse, userText, userDefaults);
    if (!initial) return null;
    const rawList = Array.isArray(rawAiResponse?.extractedItems)
      ? rawAiResponse.extractedItems.filter(
          (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
        )
      : undefined;
    const withImages = attachUploadedImagesToDrafts(initial.extractedItems, rawList, attachedImages);
    return {
      ...initial,
      extractedItems: withImages,
      mode: 'replace',
      changes: diffQuickListDrafts([], withImages),
    };
  }

  if (
    !rawAiResponse ||
    (!Array.isArray(rawAiResponse.extractedItems) &&
      typeof rawAiResponse.assistantReply !== 'string')
  ) {
    return null;
  }

  const rawItems = Array.isArray(rawAiResponse.extractedItems)
    ? rawAiResponse.extractedItems.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
      )
    : [];

  const byClientId = new Map(normalizedCurrent.map((d) => [d.clientId, d]));
  const byExistingId = new Map(
    normalizedCurrent.filter((d) => d.existingItemId).map((d) => [d.existingItemId!, d])
  );
  const byName = new Map(normalizedCurrent.map((d) => [d.name.trim().toLowerCase(), d]));

  const matchFallback = (raw: Record<string, unknown>): QuickListDraft | undefined => {
    if (typeof raw.clientId === 'string' && byClientId.has(raw.clientId)) {
      return byClientId.get(raw.clientId);
    }
    if (typeof raw.existingItemId === 'string' && byExistingId.has(raw.existingItemId)) {
      return byExistingId.get(raw.existingItemId);
    }
    if (typeof raw.name === 'string') {
      const hit = byName.get(raw.name.trim().toLowerCase());
      if (hit) return hit;
    }
    return undefined;
  };

  let finalItems: QuickListDraft[];
  let anyMatchedExisting = false;
  const action = rawAiResponse.action;

  if (action === 'no_change') {
    finalItems = normalizedCurrent;
  } else if (rawItems.length === 0 && !REMOVAL_INTENT_RE.test(userText)) {
    finalItems = normalizedCurrent;
  } else if (action === 'append') {
    const merged = [...normalizedCurrent];
    for (const rawItem of rawItems) {
      const fallback = matchFallback(rawItem);
      const normalized = normalizeQuickListDraft(rawItem, userText, fallback, userDefaults);
      const existingIdx = merged.findIndex(
        (d) =>
          d.clientId === normalized.clientId ||
          (normalized.existingItemId && d.existingItemId === normalized.existingItemId)
      );
      if (existingIdx >= 0) {
        merged[existingIdx] = normalized;
      } else {
        merged.push(normalized);
      }
    }
    finalItems = merged.slice(0, 10);
  } else {
    const normalizedOutput = rawItems
      .map((rawItem) =>
        normalizeQuickListDraft(rawItem, userText, matchFallback(rawItem), userDefaults)
      )
      .slice(0, 10);

    anyMatchedExisting = normalizedOutput.some(
      (item) =>
        byClientId.has(item.clientId) ||
        (item.existingItemId ? byExistingId.has(item.existingItemId) : false)
    );

    if (
      normalizedOutput.length > 0 &&
      !anyMatchedExisting &&
      PURE_ADDITIVE_RE.test(userText) &&
      !REPLACE_OR_MODIFY_RE.test(userText.replace(PURE_ADDITIVE_RE, ''))
    ) {
      finalItems = [...normalizedCurrent, ...normalizedOutput].slice(0, 10);
    } else {
      finalItems = normalizedOutput;
    }
  }

  const existingClientIds = new Set(normalizedCurrent.map((d) => d.clientId));
  const withAttachedImages = attachUploadedImagesToDrafts(
    finalItems,
    rawItems,
    attachedImages,
    action === 'append' || !anyMatchedExisting ? existingClientIds : undefined
  );

  const promotedItems = promoteReturnWantsToStandaloneCards(withAttachedImages, userDefaults, 10);
  const changes = diffQuickListDrafts(normalizedCurrent, promotedItems);
  const suggestedProjectName =
    typeof rawAiResponse.suggestedProjectName === 'string' &&
    rawAiResponse.suggestedProjectName.trim()
      ? rawAiResponse.suggestedProjectName.trim().slice(0, 120)
      : undefined;
  const suggestedProjectVisibility =
    rawAiResponse.suggestedProjectVisibility === 'private' ||
    rawAiResponse.suggestedProjectVisibility === 'shared'
      ? rawAiResponse.suggestedProjectVisibility
      : undefined;

  const rawReply =
    typeof rawAiResponse.assistantReply === 'string'
      ? stripForbiddenValueCopy(rawAiResponse.assistantReply)
      : '';

  return {
    assistantReply:
      rawReply ||
      (changes.length > 0
        ? `Updated Quick-List (${changes.length} change${changes.length > 1 ? 's' : ''}).`
        : 'Checked your Quick-List cards.'),
    extractedItems: promotedItems,
    mode: 'replace',
    changes,
    ...(suggestedProjectName ? { suggestedProjectName } : {}),
    ...(suggestedProjectVisibility ? { suggestedProjectVisibility } : {}),
  };
}

const ORDINAL_INDEX: Record<string, number> = {
  first: 0,
  '1st': 0,
  second: 1,
  '2nd': 1,
  third: 2,
  '3rd': 2,
  fourth: 3,
  '4th': 3,
  fifth: 4,
  '5th': 4,
};

function resolveTargetCardIndices(clause: string, drafts: QuickListDraft[]): number[] {
  if (drafts.length === 0) return [];
  const lower = clause.toLowerCase();

  if (/\b(all|every\s+card|both|each\s+card)\b/i.test(lower)) {
    return drafts.map((_, idx) => idx);
  }

  const indices = new Set<number>();
  for (const match of lower.matchAll(/(?:card\s*#?\s*|#)(\d+)/gi)) {
    const n = Number(match[1]);
    if (n >= 1 && n <= drafts.length) indices.add(n - 1);
  }

  for (const [word, idx] of Object.entries(ORDINAL_INDEX)) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(lower) && idx < drafts.length) {
      indices.add(idx);
    }
  }

  if (/\blast\s*(?:card|item|one)?\b/i.test(lower)) {
    indices.add(drafts.length - 1);
  }

  if (indices.size > 0) return Array.from(indices);

  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    const nameTokens = d.name
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    if (
      lower.includes(d.name.toLowerCase()) ||
      nameTokens.some((tok) =>
        new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)
      )
    ) {
      indices.add(i);
    }
  }
  if (indices.size > 0) return Array.from(indices);

  if (/\bgift\b/i.test(lower)) {
    drafts.forEach((d, i) => {
      if (d.intent === 'offer_gift') indices.add(i);
    });
    if (indices.size > 0) return Array.from(indices);
  }

  return [0];
}

function splitRefinementClauses(text: string): string[] {
  return text
    .split(
      /\n+|;\s*|,\s*(?:and\s+)?(?=(?:make|set|change|update|remove|delete|drop|add|also|rename|turn|switch|convert|mark|clear|keep|only|allow|describe|note|mention|give|project|call)\b)|\s+and\s+(?=(?:make|set|change|update|remove|delete|drop|add|also|rename|turn|switch|convert|mark|clear|keep|only|allow|describe|note|mention|give|project|call)\b)/i
    )
    .map((s) => s.trim())
    .filter(Boolean);
}

function isFieldLevelAddClause(clause: string): boolean {
  return /\badd\s+(?:shipping|ship|pickup|pick\s*up|local\s*delivery|meetup|public\s*meetup|digital|return\s*want|want|spec|specification|to\s+description|note)\b/i.test(
    clause
  );
}

function inferDeliveryMethodsInClause(clause: string): DeliveryMethod[] {
  const t = clause.toLowerCase();
  const methods: DeliveryMethod[] = [];
  if (/\b(ship|shipping|mail|courier|postal)\b/i.test(t)) methods.push('ship');
  if (/\b(pickup|pick\s*up|pick-up)\b/i.test(t)) methods.push('pickup');
  if (/\b(local\s*delivery|drop\s*off|dropoff|deliver\s+locally)\b/i.test(t)) {
    methods.push('local_delivery');
  }
  if (/\b(meetup|meet\s*up|public\s*meetup|in\s*person)\b/i.test(t)) {
    methods.push('public_meetup');
  }
  if (/\b(digital|remote|online|download|email\s+delivery)\b/i.test(t)) {
    methods.push('digital');
  }
  return Array.from(new Set(methods));
}

function inferExplicitConditionInClause(clause: string): ItemCondition | undefined {
  const t = clause.toLowerCase();
  if (/\b(brand\s*new|sealed|unused|bnib|nib)\b/i.test(t)) return 'new';
  if (/\b(like[\s_-]*new|mint|barely\s*used|excellent\s+condition)\b/i.test(t)) return 'like_new';
  if (FOR_PARTS_REGEX.test(clause) || /\bfor[\s_-]*parts\b/i.test(t)) return 'for_parts';
  if (/\b(fair|worn|scuffed|cosmetic\s+wear)\b/i.test(t)) return 'fair';
  if (/\b(good\s+condition|condition\s*(?:to|=|:)\s*good|make\s+.*\bgood)\b/i.test(t)) return 'good';
  if (/\bnot[\s_-]*applicable\b/i.test(t)) return 'not_applicable';
  return undefined;
}

const EDIT_COMMAND_VERB_RE =
  /\b(make|set|change|update|remove|delete|drop|clear|rename|turn|switch|convert|mark|only|allow|describe|note|mention|project|ship|shipping|pickup|meetup|digital|delivery|condition|category|flexibility|intent|spec|return[\s-]*want|title)\b/i;

/**
 * Deterministic extractor and conversational refiner used when platform/BYO AI
 * is unavailable or fails.
 */
export function parseOrRefineQuickListHeuristic(
  text: string,
  currentDrafts: QuickListDraft[] = [],
  opts?: {
    projectName?: string;
    projectVisibility?: 'private' | 'shared';
    attachedImages?: QuickListImageAttachment[];
    userDefaults?: QuickListUserDefaults;
  }
): QuickListParseResult {
  const userDefaults = opts?.userDefaults;
  const normalizedCurrent = currentDrafts.map((d) =>
    normalizeQuickListDraft(d as unknown as Record<string, unknown>, '', d)
  );
  const trimmedText = text.trim();
  const attachedImages = opts?.attachedImages;

  if (normalizedCurrent.length === 0) {
    if (!trimmedText && attachedImages?.length) {
      const fromImages = buildDraftsFromImagesHeuristic(attachedImages, userDefaults);
      return {
        assistantReply:
          fromImages.length > 1
            ? `Drafted ${fromImages.length} listings from your photos. Review them, or tell me what you'd take in return to add Want listing(s) for matches.`
            : `Drafted "${fromImages[0].name}" from your photo. Confirm its title and condition, or tell me what you'd like in return to add Want listing(s) for matches.`,
        extractedItems: fromImages,
        mode: 'replace',
        changes: diffQuickListDrafts([], fromImages),
      };
    }

    const initial = parseQuickListHeuristic(text, userDefaults);
    const withImages = attachUploadedImagesToDrafts(
      initial.extractedItems,
      undefined,
      attachedImages
    );
    return {
      ...initial,
      extractedItems: withImages,
      mode: 'replace',
      changes: diffQuickListDrafts([], withImages),
    };
  }

  if (!trimmedText && attachedImages?.length) {
    const addedFromImages = buildDraftsFromImagesHeuristic(attachedImages, userDefaults);
    const nextList = [...normalizedCurrent, ...addedFromImages].slice(0, 10);
    const changes = diffQuickListDrafts(normalizedCurrent, nextList);
    return {
      assistantReply: `Added ${addedFromImages.length} draft card${addedFromImages.length > 1 ? 's' : ''} from your photo${attachedImages.length > 1 ? 's' : ''}.`,
      extractedItems: nextList,
      mode: 'replace',
      changes,
    };
  }

  let working = normalizedCurrent.map((d) => ({
    ...d,
    ...(d.imageUrls ? { imageUrls: [...d.imageUrls] } : {}),
    ...(d.locations ? { locations: d.locations.map((l) => ({ ...l })) } : {}),
    deliveryMethods: [...d.deliveryMethods],
    specifications: { ...d.specifications },
    desiredCategories: [...d.desiredCategories],
    returnWants: d.returnWants.map((w) => ({ ...w })),
  }));
  let suggestedProjectName = opts?.projectName;
  let suggestedProjectVisibility = opts?.projectVisibility;
  let anyMatchedRule = false;

  const clauses = splitRefinementClauses(text);

  for (const clause of clauses) {
    const lower = clause.toLowerCase();

    const projRename = clause.match(
      /^(?:rename\s+project\s+(?:to|as)|project\s+name\s*[:=-]|call\s+(?:the\s+)?project)\s+["']?(.+?)["']?$/i
    );
    if (projRename?.[1]) {
      suggestedProjectName = projRename[1].trim().slice(0, 120);
      anyMatchedRule = true;
      continue;
    }

    if (
      /\b(?:make|set)\s+(?:the\s+)?project\s+shared\b|\bshared\s+(?:community\s+)?project\b/i.test(
        lower
      )
    ) {
      suggestedProjectVisibility = 'shared';
      anyMatchedRule = true;
      continue;
    }
    if (
      /\b(?:make|set)\s+(?:the\s+)?project\s+private\b|\bprivate\s+project\b/i.test(lower)
    ) {
      suggestedProjectVisibility = 'private';
      anyMatchedRule = true;
      continue;
    }

    if (
      /\b(clear\s+all|remove\s+all|delete\s+all|drop\s+all|reset\s+(?:all|cards|drafts))\b/i.test(
        lower
      )
    ) {
      working = [];
      anyMatchedRule = true;
      continue;
    }

    if (
      /^\s*(?:remove|delete|drop|discard)\b/i.test(lower) &&
      !/\b(shipping|ship|pickup|delivery|meetup|digital|return\s*want|want|spec)\b/i.test(lower)
    ) {
      const targets = new Set(resolveTargetCardIndices(clause, working));
      if (targets.size > 0) {
        working = working.filter((_, i) => !targets.has(i));
        anyMatchedRule = true;
        continue;
      }
    }

    const addNewMatch = clause.match(
      /^(?:also\s+add|add\s+another|i\s+also\s+have|also\s+(?:offering|gifting|looking\s+for|want))\s+(.+)$/i
    );
    if (addNewMatch && !isFieldLevelAddClause(clause)) {
      const added = parseQuickListHeuristic(addNewMatch[1]).extractedItems;
      working = [...working, ...added].slice(0, 10);
      anyMatchedRule = true;
      continue;
    }

    const addWantClauseMatch = clause.match(
      /\b(?:add\s+(?:a\s+)?(?:return[\s-]*)?want(?:\s+for)?\s*[:=-]?\s*|want\s+(.+?)\s+in\s+return|looking\s+for\s+(.+?)\s+in\s+return)(.+)?$/i
    );
    if (addWantClauseMatch && !/\bclear\s+return[\s-]*wants\b|\bno\s+return[\s-]*wants\b/i.test(lower)) {
      const wantRaw = (
        addWantClauseMatch[1] ??
        addWantClauseMatch[2] ??
        addWantClauseMatch[3] ??
        ''
      ).trim();
      if (wantRaw.length >= 2 && working.length < 6) {
        const cleanWant = wantRaw.replace(/^(?:a|an|some)\s+/i, '').trim().slice(0, 160);
        const refOffer = working.find((d) => d.intent === 'offer_trade') ?? working[0];
        const newWant = buildStandaloneWantDraft({
          name: cleanWant,
          deliveryMethods: refOffer?.deliveryMethods,
          locations: refOffer?.locations,
          userDefaults,
        });
        if (!working.some((d) => d.intent === 'want' && d.name.toLowerCase() === newWant.name.toLowerCase())) {
          working = [...working, newWant];
        }
        anyMatchedRule = true;
        continue;
      }
    }

    const targets = resolveTargetCardIndices(clause, working);
    if (targets.length === 0) continue;

    for (const idx of targets) {
      const card = working[idx];
      if (!card) continue;
      let next = {
        ...card,
        deliveryMethods: [...card.deliveryMethods],
        specifications: { ...card.specifications },
        desiredCategories: [...card.desiredCategories],
        returnWants: card.returnWants.map((w) => ({ ...w })),
      };
      let touched = false;

      if (
        /\b(turn\s+into\s+(?:a\s+)?gift|make\s+.*\b(?:a\s+)?gift|switch\s+.*\bto\s+(?:a\s+)?gift|offer_gift|gift\s+it\s+forward)\b/i.test(
          lower
        )
      ) {
        next.intent = 'offer_gift';
        touched = true;
      } else if (/\b(make\s+.*\boffer_trade|switch\s+.*\bto\s+(?:trade|swap)|for\s+trade)\b/i.test(lower)) {
        next.intent = 'offer_trade';
        touched = true;
      } else if (
        !/\bin\s+return\b/i.test(lower) &&
        /\b(make\s+.*\bwant|switch\s+.*\bto\s+want|mark\s+as\s+wanted)\b/i.test(lower)
      ) {
        next.intent = 'want';
        touched = true;
      }

      if (/\b(make|switch|set)\s+.*\bgeneral(?:\s+listing)?\b|\bgeneral\s+listing\b/i.test(lower)) {
        next.listingScope = 'general';
        next.parentItemId = null;
        touched = true;
      } else if (/\b(make|switch|set)\s+.*\bspecific(?:\s+listing)?\b/i.test(lower)) {
        next.listingScope = 'specific';
        touched = true;
      }

      const nextCondition = inferExplicitConditionInClause(clause);
      if (nextCondition) {
        next.condition = nextCondition;
        touched = true;
      }

      if (/\b(digital\s+item|item\s*kind\s*(?:to|=|:)?\s*digital|make\s+.*\bdigital)\b/i.test(lower)) {
        next.itemKind = 'digital';
        touched = true;
      } else if (
        /\b(service\s+item|item\s*kind\s*(?:to|=|:)?\s*service|make\s+.*\bservice)\b/i.test(lower)
      ) {
        next.itemKind = 'service';
        touched = true;
      } else if (/\b(physical\s+item|item\s*kind\s*(?:to|=|:)?\s*physical)\b/i.test(lower)) {
        next.itemKind = 'physical';
        touched = true;
      }

      if (/\bflexibility\s*(?:to|=|:)?\s*strict\b|\bstrict\s+match/i.test(lower)) {
        next.flexibility = 'strict';
        touched = true;
      } else if (/\bflexibility\s*(?:to|=|:)?\s*category\b/i.test(lower)) {
        next.flexibility = 'category';
        touched = true;
      } else if (/\bflexibility\s*(?:to|=|:)?\s*any\b/i.test(lower)) {
        next.flexibility = 'any';
        touched = true;
      }

      const catMatch = clause.match(/\bcategory\s*(?:to|as|=|:)\s*["']?([^"'\n,;]+)["']?/i);
      if (catMatch?.[1]) {
        next.category = catMatch[1].trim().slice(0, 80);
        touched = true;
      }

      const renameMatch = clause.match(
        /\b(?:rename(?:\s+[^"':=\n]+?)?\s+(?:to|as)|(?:set\s+)?title\s*(?:to|=|:)|(?:set\s+)?name\s*(?:to|=|:)|call\s+it)\s+["']?(.+?)["']?$/i
      );
      if (renameMatch?.[1]) {
        next.name = cleanTypoPhrase(renameMatch[1]).slice(0, 180);
        touched = true;
      }

      const replaceDescMatch = clause.match(
        /\b(?:set\s+description\s*(?:to|=|:)|description\s*(?:to|=|:)|describe\s+(?:it\s+)?as)\s+["']?(.+?)["']?$/i
      );
      const appendDescMatch = clause.match(
        /\b(?:add\s+to\s+description\s*[:=-]?\s*|note\s+that\s+|mention\s+(?:that\s+)?)(.+)$/i
      );
      if (replaceDescMatch?.[1]) {
        next.description = cleanTypoPhrase(replaceDescMatch[1]).slice(0, 4000);
        touched = true;
      } else if (appendDescMatch?.[1]) {
        const addition = cleanTypoPhrase(appendDescMatch[1]);
        if (addition && !next.description.toLowerCase().includes(addition.toLowerCase())) {
          next.description = `${next.description.replace(/[.\s]+$/, '')}. ${addition}`;
          touched = true;
        }
      }

      const mentionedDelivery = inferDeliveryMethodsInClause(clause);
      if (mentionedDelivery.length > 0) {
        if (/\b(?:no|remove|without|drop)\b/i.test(lower)) {
          const remaining = next.deliveryMethods.filter((m) => !mentionedDelivery.includes(m));
          if (remaining.length > 0) {
            next.deliveryMethods = remaining;
            touched = true;
          }
        } else if (/\bonly\b/i.test(lower)) {
          next.deliveryMethods = mentionedDelivery;
          touched = true;
        } else {
          next.deliveryMethods = Array.from(
            new Set([...next.deliveryMethods, ...mentionedDelivery])
          );
          touched = true;
        }
      }

      const removeSpecMatch = clause.match(/\bremove\s+spec(?:ification)?\s+([A-Za-z0-9 _-]{2,40})/i);
      if (removeSpecMatch?.[1]) {
        const targetKey = removeSpecMatch[1].trim().toLowerCase();
        for (const existingKey of Object.keys(next.specifications)) {
          if (existingKey.toLowerCase() === targetKey) {
            delete next.specifications[existingKey];
            touched = true;
          }
        }
      } else {
        const specMatch = clause.match(
          /\b(?:add\s+|set\s+)?spec(?:ification)?\s+([A-Za-z0-9 _-]{2,40}?)\s*(?::|=|is|to)\s*([^,;.\n]{1,100})/i
        );
        if (specMatch?.[1] && specMatch?.[2]) {
          next.specifications = {
            ...next.specifications,
            [specMatch[1].trim()]: specMatch[2].trim(),
          };
          touched = true;
        }
      }

      if (/\bclear\s+return[\s-]*wants\b|\bno\s+return[\s-]*wants\b/i.test(lower)) {
        next.returnWants = [];
        next.desiredCategories = [];
        next.desiredSummary = undefined;
        touched = true;
      }

      if (touched) {
        next.estimatedValueTier =
          next.intent === 'offer_gift'
            ? 1
            : inferEstimatedValueTier({
                name: next.name,
                description: next.description,
                category: next.category,
                itemKind: next.itemKind,
                condition: next.condition,
                intent: next.intent,
              });
        working[idx] = normalizeQuickListDraft(
          next as unknown as Record<string, unknown>,
          '',
          next
        );
        anyMatchedRule = true;
      }
    }
  }

  if (
    !anyMatchedRule &&
    !EDIT_COMMAND_VERB_RE.test(text) &&
    /\b(offering|trading|gifting|giving\s+away|looking\s+for|i\s+have|want|seeking)\b/i.test(text)
  ) {
    const appended = parseQuickListHeuristic(text, userDefaults).extractedItems;
    working = [...working, ...appended].slice(0, 10);
    anyMatchedRule = true;
  }

  const existingClientIds = new Set(normalizedCurrent.map((d) => d.clientId));
  const targetForImages =
    working.length === normalizedCurrent.length
      ? resolveTargetCardIndices(text, working)
      : undefined;
  const finalWorking = attachedImages?.length
    ? attachUploadedImagesToDrafts(
        working,
        undefined,
        attachedImages,
        targetForImages
          ? new Set(
              working
                .map((d, i) => (targetForImages.includes(i) ? null : d.clientId))
                .filter((id): id is string => Boolean(id))
            )
          : existingClientIds
      )
    : working;

  const changes = diffQuickListDrafts(normalizedCurrent, finalWorking);

  let assistantReply: string;
  if (changes.length > 0) {
    const summaryParts = changes.map((c) =>
      c.kind === 'removed'
        ? `Removed "${c.itemName}"`
        : c.kind === 'added'
          ? `Added "${c.itemName}"`
          : `Updated "${c.itemName}"${c.detail ? ` (${c.detail})` : ''}`
    );
    assistantReply = `${summaryParts.join('; ')}.`;
  } else if (
    suggestedProjectName !== opts?.projectName ||
    suggestedProjectVisibility !== opts?.projectVisibility
  ) {
    assistantReply = `Updated project settings${suggestedProjectName ? ` to "${suggestedProjectName}"` : ''}${suggestedProjectVisibility ? ` (${suggestedProjectVisibility})` : ''}.`;
  } else if (anyMatchedRule) {
    assistantReply = 'Those cards already match what you asked for.';
  } else {
    assistantReply =
      'I kept your current cards unchanged. Try things like "Make card #1 like new", "Add shipping to all", "Remove card #2", or "Also add a spare webcam".';
  }

  return {
    assistantReply: stripForbiddenValueCopy(assistantReply),
    extractedItems: finalWorking,
    mode: 'replace',
    changes,
    ...(suggestedProjectName && suggestedProjectName !== opts?.projectName
      ? { suggestedProjectName }
      : {}),
    ...(suggestedProjectVisibility && suggestedProjectVisibility !== opts?.projectVisibility
      ? { suggestedProjectVisibility }
      : {}),
  };
}
