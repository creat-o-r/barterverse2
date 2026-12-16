import {
  DELIVERY_METHODS,
  FLEXIBILITIES,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  inferEstimatedValueTier,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
} from './domain/types';

export interface QuickListReturnWant {
  name: string;
  category: string;
  description?: string;
  flexibility?: Flexibility;
  estimatedValueTier?: number;
}

export interface QuickListDraft {
  clientId: string;
  intent: ItemIntent;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  estimatedValueTier: number;
  deliveryMethods: DeliveryMethod[];
  specifications: Record<string, string>;
  desiredCategories: string[];
  desiredSummary?: string;
  returnWants: QuickListReturnWant[];
}

export interface QuickListParseResult {
  assistantReply: string;
  extractedItems: QuickListDraft[];
  suggestedProjectName?: string;
}

export interface RawQuickListAiResponse {
  assistantReply?: string;
  extractedItems?: Array<Record<string, unknown>>;
  suggestedProjectName?: string;
}

export const QUICK_LIST_SYSTEM_PROMPT = `You are BarterVerse's Quick-List listing extractor.
Extract 1 to 6 structured, ready-to-publish barter listings from messy, shorthand, or typo-filled user text.

Rules:
1. Silently correct obvious typos and expand shorthand in "name" and "description" (for example, "xtra large" -> "XL" / "Extra Large", "brokenm" -> "broken").
2. Output exact canonical enums:
   - intent: "offer_trade" | "offer_gift" | "want" (default to "offer_trade" unless the user clearly states giving away / gifting or wanting / looking for)
   - itemKind: "physical" | "service" | "digital"
   - flexibility: "strict" | "category" | "any" (MUST be "any" when intent is "offer_gift")
   - condition: "new" | "like_new" | "good" | "fair" | "for_parts" | "not_applicable" (use "for_parts" for broken/damaged/non-working/needs-repair physical items; use "not_applicable" for service or digital items)
   - deliveryMethods: non-empty array from "pickup" | "ship" | "local_delivery" | "public_meetup" | "digital"
3. Prefer canonical categories: "Sports & Outdoors", "Electronics", "Photography", "Music & Audio", "Home & Furniture", "Tools & DIY", "Services", "Digital", "Clothing & Gear", "General".
4. Populate "specifications" as a flat key-value string map whenever details like brand, model, size, frameSize, mount, capacity, or color appear (for example, {"brand":"Trek","size":"XL"}).
5. Invariant for gifts: when intent is "offer_gift", set flexibility to "any", returnWants to [], desiredCategories to [], and omit desiredSummary.
6. Silently estimate an internal "estimatedValueTier" integer from 1 to 5 (lower for "for_parts" or "fair", 1 for "offer_gift"). NEVER mention dollar amounts, currency, or value tier numbers in "assistantReply", "name", or "description".
7. Keep "assistantReply" concise and ask 1 or 2 helpful follow-up questions when critical info is missing (for example, what specifically is broken for "for_parts" items, or whether they want to trade vs. gift it and what they would like in return when an "offer_trade" has no return wants).`;

export const QUICK_LIST_JSON_SCHEMA = {
  type: 'object',
  properties: {
    assistantReply: { type: 'string' },
    suggestedProjectName: { type: 'string' },
    extractedItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          clientId: { type: 'string' },
          intent: { type: 'string', enum: [...ITEM_INTENTS] },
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
        },
        required: ['intent', 'category', 'name', 'description'],
      },
    },
  },
  required: ['assistantReply', 'extractedItems'],
} as const;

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

  const wheelOrFrameMatch = text.match(/\b(29er|27\.5\s*(?:"|in)?|5[0-9]\s*cm|6[0-2]\s*cm)\b/i);
  if (/\b(?:xx-?large|2xl|xxl)\b/i.test(text)) {
    specs.size = 'XXL';
  } else if (/\b(?:e?xtra[- ]?large|x-?large|xlarge|xl)\b/i.test(text)) {
    specs.size = 'XL';
  } else if (/\b(?:e?xtra[- ]?small|x-?small|xsmall|xs)\b/i.test(text)) {
    specs.size = 'XS';
  } else if (/\b(?:size\s*[:=-]?\s*small|\bsmall\b)\b/i.test(text)) {
    specs.size = 'S';
  } else if (/\b(?:size\s*[:=-]?\s*medium|\bmedium\b)\b/i.test(text)) {
    specs.size = 'M';
  } else if (/\b(?:size\s*[:=-]?\s*large|\blarge\b)\b/i.test(text)) {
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

function normalizeDeliveryMethodsValue(val: unknown, itemKind: ItemKind): DeliveryMethod[] {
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
  return deduped.length > 0 ? deduped : ['public_meetup', 'pickup'];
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
  sourceText = ''
): QuickListDraft {
  const rawName = typeof raw.name === 'string' ? cleanTypoPhrase(raw.name) : '';
  const rawDesc = typeof raw.description === 'string' ? cleanTypoPhrase(raw.description) : '';
  const combinedText = `${rawName} ${rawDesc} ${sourceText}`.trim();

  const itemKind = normalizeItemKindValue(raw.itemKind) ?? 'physical';
  const intent = normalizeIntentValue(raw.intent) ?? 'offer_trade';

  let condition = normalizeConditionValue(raw.condition);
  if (itemKind !== 'physical') {
    condition = 'not_applicable';
  } else if (!condition || condition === 'not_applicable') {
    condition = inferConditionFromText(combinedText, itemKind);
  }

  const flexibility: Flexibility =
    intent === 'offer_gift'
      ? 'any'
      : normalizeFlexibilityValue(raw.flexibility) ?? 'category';

  const rawCategory = typeof raw.category === 'string' ? raw.category.trim() : '';
  const category =
    rawCategory && rawCategory.toLowerCase() !== 'general'
      ? rawCategory.slice(0, 80)
      : inferCategoryFromText(combinedText);

  const name = (rawName.length >= 2 ? rawName : cleanTypoPhrase(sourceText) || 'Barter Item').slice(
    0,
    180
  );

  const specifications: Record<string, string> = {};
  if (raw.specifications && typeof raw.specifications === 'object' && !Array.isArray(raw.specifications)) {
    for (const [k, v] of Object.entries(raw.specifications as Record<string, unknown>)) {
      const key = k.trim();
      if (!key || v === null || v === undefined) continue;
      const val = String(v).trim();
      if (val) specifications[key] = val;
    }
  }
  const inferredSpecs = extractSpecificationsFromText(combinedText);
  for (const [k, v] of Object.entries(inferredSpecs)) {
    if (!specifications[k]) {
      specifications[k] = v;
    }
  }

  const descriptionBase =
    rawDesc.length >= 3
      ? rawDesc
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
  let estimatedValueTier = clampTier(raw.estimatedValueTier) ?? inferredTier;
  if (intent === 'offer_gift') {
    estimatedValueTier = 1;
  } else if (condition === 'for_parts' && estimatedValueTier >= 4) {
    estimatedValueTier = Math.max(1, estimatedValueTier - 1);
  }

  const deliveryMethods = normalizeDeliveryMethodsValue(raw.deliveryMethods, itemKind);

  const desiredCategories =
    intent === 'offer_gift' || !Array.isArray(raw.desiredCategories)
      ? []
      : Array.from(
          new Set(
            raw.desiredCategories
              .map((c) => (typeof c === 'string' ? c.trim() : ''))
              .filter((c) => c.length > 0 && c.length <= 80)
          )
        );

  const desiredSummary =
    intent === 'offer_gift' || typeof raw.desiredSummary !== 'string'
      ? undefined
      : raw.desiredSummary.trim().slice(0, 1000) || undefined;

  const returnWants: QuickListReturnWant[] = [];
  if (intent === 'offer_trade' && Array.isArray(raw.returnWants)) {
    for (const rw of raw.returnWants.slice(0, 5)) {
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

  return {
    clientId:
      typeof raw.clientId === 'string' && raw.clientId.trim()
        ? raw.clientId.trim()
        : generateClientId(),
    intent,
    itemKind,
    flexibility,
    condition,
    category,
    name,
    description,
    estimatedValueTier,
    deliveryMethods,
    specifications,
    desiredCategories,
    ...(desiredSummary ? { desiredSummary } : {}),
    returnWants,
  };
}

function stripForbiddenValueCopy(reply: string): string {
  return reply
    .replace(/\b(?:estimated\s*)?(?:value\s*)?tier\s*[1-5]\b/gi, 'swap band')
    .replace(/\$\s*\d+(?:[.,]\d+)?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a concise assistant reply with targeted follow-up questions when details are sparse.
 */
export function buildFollowUpReply(
  extractedItems: QuickListDraft[],
  existingReply?: string
): string {
  const partsItem = extractedItems.find((it) => it.condition === 'for_parts');
  const openOffer = extractedItems.find(
    (it) =>
      it.intent === 'offer_trade' &&
      it.returnWants.length === 0 &&
      !it.desiredSummary &&
      it.desiredCategories.length === 0
  );

  let followUp = '';
  if (partsItem && openOffer) {
    followUp = `What specifically is broken or missing on "${partsItem.name}", and are you trading it for something specific or gifting it away?`;
  } else if (partsItem) {
    followUp = `What specifically is broken or missing on "${partsItem.name}"? Adding that helps repair traders and parts seekers match accurately.`;
  } else if (openOffer) {
    followUp = `Are you hoping to trade "${openOffer.name}" for something specific, or open to any offers or gifting it?`;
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
  sourceText: string
): QuickListParseResult | null {
  if (!raw || !Array.isArray(raw.extractedItems) || raw.extractedItems.length === 0) {
    return null;
  }

  const extractedItems = raw.extractedItems
    .slice(0, 6)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => normalizeQuickListDraft(item, sourceText));

  if (extractedItems.length === 0) {
    return null;
  }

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
      /^(?:also\s+)?(?:i\s+have|offering|trading|gifting|giving\s+away|donating|looking\s+for|seeking|need|want)\s+/i,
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
export function parseQuickListHeuristic(text: string): QuickListParseResult {
  const segments = text
    .split(/\n|;|(?:\s+and\s+also\s+)|(?:\.\s+also\s+)/i)
    .map((s) => s.trim().replace(/\.+$/, '').trim())
    .filter((s) => s.length >= 3);

  const rawChunks = segments.length > 0 ? segments : [text.trim()];
  const extractedItems: QuickListDraft[] = [];

  for (const chunk of rawChunks.slice(0, 6)) {
    const lower = chunk.toLowerCase();
    let intent: ItemIntent = 'offer_trade';
    if (/\b(giving\s+away|gift|gifting|free\s+to\s+good\s+home|donating|offer_gift)\b/i.test(lower)) {
      intent = 'offer_gift';
    } else if (/^\s*(want|looking\s+for|seeking|need|wtb|iso)\b/i.test(lower)) {
      intent = 'want';
    }

    let itemKind: ItemKind = 'physical';
    if (/\b(figma|ebook|pdf|template|software|license|sample\s+pack|digital|preset)\b/i.test(lower)) {
      itemKind = 'digital';
    } else if (
      /\b(tutoring|lessons|wiring|electrician|carpentry|repair\s+service|photography\s+session|hours\s+of|service)\b/i.test(
        lower
      )
    ) {
      itemKind = 'service';
    }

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
    const specifications = extractSpecificationsFromText(mainPart);
    const category = inferCategoryFromText(mainPart);
    const { name, description } = buildCleanedHeuristicListing(mainPart, specifications, condition);

    const returnWants: QuickListReturnWant[] = [];
    const desiredCategories: string[] = [];

    if (returnPart && intent === 'offer_trade') {
      const wantPieces = returnPart
        .split(/\s*(?:,|or|\/)\s*/i)
        .map((p) => p.replace(/^(?:a|an|some)\s+/i, '').replace(/[.!?]+$/, '').trim())
        .filter((p) => p.length >= 2)
        .slice(0, 3);
      for (const wp of wantPieces) {
        const wCat = inferCategoryFromText(wp);
        if (!desiredCategories.includes(wCat)) desiredCategories.push(wCat);
        returnWants.push({
          name: wp.charAt(0).toUpperCase() + wp.slice(1),
          category: wCat,
          description: `Desired in trade for ${name}`,
          flexibility: 'category',
          estimatedValueTier: inferEstimatedValueTier({
            name: wp,
            category: wCat,
            itemKind: 'physical',
            condition: 'good',
            intent: 'want',
          }),
        });
      }
    }

    const deliveryMethods: DeliveryMethod[] =
      itemKind === 'digital' ? ['digital'] : ['public_meetup', 'pickup'];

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
      itemKind,
      flexibility: intent === 'offer_gift' ? 'any' : 'category',
      condition,
      category,
      name,
      description,
      estimatedValueTier,
      deliveryMethods,
      specifications,
      desiredCategories,
      ...(intent === 'offer_trade' && returnPart ? { desiredSummary: returnPart } : {}),
      returnWants,
    });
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
