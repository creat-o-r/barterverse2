import { and, countDistinct, eq, inArray } from 'drizzle-orm';
import {
  items,
  moderationReports,
  projectItems,
  projectMembers,
  projects,
  userLocations,
} from '../../db/schema';
import { buildItemEmbeddingText, embedTextDeterministic } from '../ai/embeddings';
import type { AppPorts, DrizzleDb } from '../ports';
import {
  createItemSchema,
  inferEstimatedValueTier,
  type CreateItemInput,
  type ItemIntent,
  type ItemLocationEntry,
  type ListingScope,
  type NormalizedCreateItemInput,
} from './types';

interface SafetyRule {
  pattern: RegExp;
  reason: string;
  severity: 'low' | 'medium' | 'high';
}

const PROHIBITED_BARTER_RULES: SafetyRule[] = [
  {
    pattern: /\b(firearms?|handguns?|rifles?|shotguns?|ammunition|ammo|gunpowder|silencers?|ghost\s*gun)\b/i,
    reason: 'Prohibited firearm or ammunition keyword detected',
    severity: 'high',
  },
  {
    pattern: /\b(explosives?|dynamite|detonators?|grenades?|pipe\s*bombs?|c4\s*explosive)\b/i,
    reason: 'Prohibited explosive or hazardous material keyword detected',
    severity: 'high',
  },
  {
    pattern: /\b(counterfeit|replica\s*(?:currency|bills|notes)|fake\s*(?:id|passport|designer))\b/i,
    reason: 'Counterfeit or fraudulent goods keyword detected',
    severity: 'high',
  },
  {
    pattern:
      /\b(prescription\s*drugs?|controlled\s*substances?|oxycodone|fentanyl|heroin|cocaine|methamphetamine|adderall|xanax|vicodin)\b/i,
    reason: 'Prohibited prescription drug or controlled substance keyword detected',
    severity: 'high',
  },
  {
    pattern: /\b(stolen\s*goods?|hot\s*merchandise|credit\s*card\s*dump|ransomware|malware)\b/i,
    reason: 'Potentially illegal or stolen property keyword detected',
    severity: 'high',
  },
  {
    pattern: /\b(switchblade|brass\s*knuckles|taser|stun\s*gun|marijuana|cannabis|vape\s*cartridge)\b/i,
    reason: 'Restricted weapon or age-gated substance keyword detected',
    severity: 'medium',
  },
  {
    pattern: /\b(gift\s*card\s*balance|cash\s*equivalent|crypto\s*seed\s*phrase)\b/i,
    reason: 'Cash-equivalent barter risk keyword detected',
    severity: 'low',
  },
];

export function detectSafetyFlag(
  input: CreateItemInput
): { reason: string; severity: 'low' | 'medium' | 'high' } | undefined {
  const specText = Object.entries(input.specifications ?? {})
    .map(([k, v]) => `${k} ${v}`)
    .join(' ');
  const combined = [
    input.name,
    input.category,
    input.description,
    input.desiredSummary ?? '',
    specText,
    ...(input.returnWants ?? []).map((w) => `${w.name} ${w.description ?? ''}`),
    ...(input.subListings ?? []).map((s) => `${s.name} ${s.description ?? ''}`),
  ].join(' ');

  let matched: { reason: string; severity: 'low' | 'medium' | 'high' } | undefined;
  const severityRank: Record<'low' | 'medium' | 'high', number> = { low: 1, medium: 2, high: 3 };

  for (const rule of PROHIBITED_BARTER_RULES) {
    if (rule.pattern.test(combined)) {
      if (!matched || severityRank[rule.severity] > severityRank[matched.severity]) {
        matched = { reason: rule.reason, severity: rule.severity };
      }
    }
  }
  return matched;
}

export function validateAndNormalizeItemInput(input: CreateItemInput): {
  normalized: NormalizedCreateItemInput;
  safetyFlag?: { reason: string; severity: 'low' | 'medium' | 'high' };
} {
  const rawConditionProvided = (input as Partial<CreateItemInput>).condition;
  const rawTierProvided = (input as Partial<CreateItemInput>).estimatedValueTier;
  const parsed = createItemSchema.parse(input);
  const targetStatus: 'draft' | 'available' = parsed.status === 'draft' ? 'draft' : 'available';

  const trimmedName = parsed.name.trim();
  const trimmedCategory = parsed.category.trim();
  const trimmedDescription = parsed.description.trim();

  if (targetStatus === 'available') {
    if (trimmedName.length < 2) {
      throw new Error('Listing title must be at least 2 characters to publish');
    }
    if (trimmedCategory.length < 1) {
      throw new Error('Category is required to publish a listing');
    }
    if (trimmedDescription.length < 3) {
      throw new Error('Description must be at least 3 characters to publish');
    }
  }

  const resolvedName = targetStatus === 'draft' ? trimmedName || 'Untitled Draft' : trimmedName;
  const resolvedCategory = targetStatus === 'draft' ? trimmedCategory || 'General' : trimmedCategory;
  const resolvedDescription = targetStatus === 'draft' ? trimmedDescription : trimmedDescription;

  if (parsed.intent === 'offer_gift' && parsed.returnWants.length > 0) {
    throw new Error('Gift listings (offer_gift) cannot require returnWants');
  }
  if (parsed.intent === 'offer_gift' && (parsed.desiredCategories.length > 0 || Boolean(parsed.desiredSummary?.trim()))) {
    throw new Error('Gift listings (offer_gift) cannot demand desiredCategories or desiredSummary');
  }
  if (parsed.listingScope === 'general' && parsed.parentItemId?.trim()) {
    throw new Error('General listings cannot be nested under a parent listing');
  }
  if (parsed.listingScope === 'specific' && parsed.subListings.length > 0) {
    throw new Error('Only general listings can include inline subListings');
  }

  if (parsed.availableFrom && parsed.availableUntil) {
    const fromMs = Date.parse(parsed.availableFrom);
    const untilMs = Date.parse(parsed.availableUntil);
    if (Number.isFinite(fromMs) && Number.isFinite(untilMs) && fromMs > untilMs) {
      throw new Error('availableFrom must be before or equal to availableUntil');
    }
  }

  const normalizedCondition =
    parsed.itemKind === 'digital' || parsed.itemKind === 'service'
      ? rawConditionProvided && rawConditionProvided !== 'good'
        ? rawConditionProvided
        : 'not_applicable'
      : parsed.condition;

  const normalizedDeliveryMethods =
    parsed.itemKind === 'digital' &&
    parsed.deliveryMethods.length === 1 &&
    parsed.deliveryMethods[0] === 'public_meetup' &&
    !(input as Partial<CreateItemInput>).deliveryMethods
      ? (['digital'] as NormalizedCreateItemInput['deliveryMethods'])
      : parsed.deliveryMethods;

  const resolvedEstimatedValueTier =
    typeof rawTierProvided === 'number' && Number.isFinite(rawTierProvided)
      ? Math.min(5, Math.max(1, Math.round(rawTierProvided)))
      : inferEstimatedValueTier({
          name: resolvedName,
          description: resolvedDescription,
          category: resolvedCategory,
          itemKind: parsed.itemKind,
          condition: normalizedCondition,
          intent: parsed.intent,
        });

  const normalized: NormalizedCreateItemInput = {
    ...parsed,
    status: targetStatus,
    listingScope: parsed.listingScope,
    parentItemId: parsed.parentItemId?.trim() || null,
    name: resolvedName,
    category: resolvedCategory,
    description: resolvedDescription,
    condition: normalizedCondition,
    estimatedValueTier: resolvedEstimatedValueTier,
    deliveryMethods: normalizedDeliveryMethods,
    desiredCategories: parsed.intent === 'offer_gift' ? [] : parsed.desiredCategories.map((c) => c.trim()).filter(Boolean),
    desiredSummary: parsed.intent === 'offer_gift' ? null : parsed.desiredSummary?.trim() || null,
    returnWants: parsed.intent === 'offer_gift' ? [] : parsed.returnWants,
    subListings: parsed.listingScope === 'general' ? parsed.subListings : [],
  };

  const safetyFlag = detectSafetyFlag(normalized);
  return safetyFlag ? { normalized, safetyFlag } : { normalized };
}

async function computeSingleEmbedding(ports: AppPorts, text: string): Promise<number[]> {
  try {
    const vecs = await ports.ai.embed([text]);
    if (Array.isArray(vecs[0]) && vecs[0].length === 384) {
      return vecs[0];
    }
  } catch {
    // Fallback below
  }
  // Clean stray marker above resolveItemLocations if any
  return embedTextDeterministic(text);
}

export interface ResolvedItemLocations {
  locations: ItemLocationEntry[];
  locationId: string | null;
  lat: number | null;
  lng: number | null;
  displayArea: string | null;
}

export async function resolveItemLocations(
  db: DrizzleDb,
  ownerId: string,
  input: {
    locations?: ItemLocationEntry[];
    locationId?: string | null;
    lat?: number | null;
    lng?: number | null;
    displayArea?: string | null;
  }
): Promise<ResolvedItemLocations> {
  if (input.locations !== undefined) {
    const requestedIds = Array.from(
      new Set(
        input.locations
          .map((loc) => loc.locationId?.trim())
          .filter((id): id is string => Boolean(id))
      )
    );
    const savedById = new Map<string, typeof userLocations.$inferSelect>();
    if (requestedIds.length > 0) {
      const rows = await db
        .select()
        .from(userLocations)
        .where(and(eq(userLocations.userId, ownerId), inArray(userLocations.id, requestedIds)));
      for (const row of rows) {
        savedById.set(row.id, row);
      }
    }

    const deduped: ItemLocationEntry[] = [];
    const seenKeys = new Set<string>();
    for (const rawLoc of input.locations) {
      const savedId = rawLoc.locationId?.trim() || null;
      const saved = savedId ? savedById.get(savedId) : undefined;
      const displayArea = (rawLoc.displayArea?.trim() || saved?.displayArea || '').slice(0, 120);
      if (!displayArea) continue;

      const label = rawLoc.label?.trim() || saved?.label || null;
      const lat =
        rawLoc.lat !== undefined && rawLoc.lat !== null && Number.isFinite(rawLoc.lat)
          ? rawLoc.lat
          : saved?.lat ?? null;
      const lng =
        rawLoc.lng !== undefined && rawLoc.lng !== null && Number.isFinite(rawLoc.lng)
          ? rawLoc.lng
          : saved?.lng ?? null;

      const key = saved ? `id:${saved.id}` : `area:${displayArea.toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      deduped.push({
        locationId: saved ? saved.id : null,
        label,
        displayArea,
        lat: lat !== null && lng !== null ? lat : null,
        lng: lat !== null && lng !== null ? lng : null,
      });
      if (deduped.length >= 5) break;
    }

    const primary = deduped[0] ?? null;
    return {
      locations: deduped,
      locationId: primary?.locationId ?? null,
      lat: primary?.lat ?? null,
      lng: primary?.lng ?? null,
      displayArea: primary?.displayArea ?? null,
    };
  }

  let resolvedLocationId = input.locationId?.trim() || null;
  let resolvedLat =
    input.lat !== undefined && input.lat !== null && Number.isFinite(input.lat) ? input.lat : null;
  let resolvedLng =
    input.lng !== undefined && input.lng !== null && Number.isFinite(input.lng) ? input.lng : null;
  let resolvedDisplayArea = input.displayArea?.trim() || null;
  let resolvedLabel: string | null = null;

  if (resolvedLocationId) {
    const [loc] = await db
      .select()
      .from(userLocations)
      .where(and(eq(userLocations.id, resolvedLocationId), eq(userLocations.userId, ownerId)))
      .limit(1);
    if (loc) {
      resolvedLocationId = loc.id;
      resolvedLabel = loc.label;
      if (resolvedLat == null || resolvedLng == null) {
        resolvedLat = loc.lat ?? null;
        resolvedLng = loc.lng ?? null;
      }
      resolvedDisplayArea = resolvedDisplayArea ?? loc.displayArea;
    } else {
      resolvedLocationId = null;
    }
  }

  if (resolvedLat == null || resolvedLng == null) {
    resolvedLat = null;
    resolvedLng = null;
  }

  const locations: ItemLocationEntry[] = resolvedDisplayArea
    ? [
        {
          locationId: resolvedLocationId,
          label: resolvedLabel,
          displayArea: resolvedDisplayArea,
          lat: resolvedLat,
          lng: resolvedLng,
        },
      ]
    : [];

  return {
    locations,
    locationId: resolvedLocationId,
    lat: resolvedLat,
    lng: resolvedLng,
    displayArea: resolvedDisplayArea,
  };
}

export async function validateParentAttachment(
  db: DrizzleDb,
  opts: {
    ownerId: string;
    itemId?: string;
    listingScope: ListingScope;
    intent: ItemIntent;
    parentItemId: string | null | undefined;
  }
): Promise<typeof items.$inferSelect | null> {
  const parentId = opts.parentItemId?.trim() || null;
  if (!parentId) return null;

  if (opts.listingScope === 'general') {
    throw new Error('General listings cannot be nested under a parent listing');
  }
  if (opts.itemId && opts.itemId === parentId) {
    throw new Error('A listing cannot be a sub-listing of itself');
  }

  const [parent] = await db
    .select()
    .from(items)
    .where(eq(items.id, parentId))
    .limit(1);

  if (!parent) {
    throw new Error('Parent general listing not found');
  }
  if (parent.ownerId !== opts.ownerId) {
    throw new Error('You can only attach sub-listings to your own general listing');
  }
  if (parent.listingScope !== 'general') {
    throw new Error('Sub-listings can only be attached to a general listing');
  }
  if (parent.intent !== opts.intent) {
    throw new Error('Sub-listing intent must match the parent general listing intent');
  }
  return parent;
}

export async function createItemWithReturnWants(
  ports: AppPorts,
  ownerId: string,
  input: CreateItemInput
): Promise<{
  item: typeof items.$inferSelect;
  spawnedWants: Array<typeof items.$inferSelect>;
  spawnedSubListings: Array<typeof items.$inferSelect>;
}> {
  const { normalized, safetyFlag } = validateAndNormalizeItemInput(input);
  const db = ports.db.drizzle;

  const parentItem = await validateParentAttachment(db, {
    ownerId,
    listingScope: normalized.listingScope,
    intent: normalized.intent,
    parentItemId: normalized.parentItemId,
  });

  const inheritedParentLocations =
    normalized.locations !== undefined
      ? normalized.locations
      : normalized.locationId || normalized.displayArea
        ? undefined
        : parentItem?.locations;

  const resolvedLocs = await resolveItemLocations(db, ownerId, {
    locations: inheritedParentLocations,
    locationId: normalized.locationId ?? parentItem?.locationId ?? null,
    lat: normalized.lat ?? parentItem?.lat ?? null,
    lng: normalized.lng ?? parentItem?.lng ?? null,
    displayArea: normalized.displayArea ?? parentItem?.displayArea ?? null,
  });

  const itemText = buildItemEmbeddingText({
    name: normalized.name,
    category: normalized.category,
    description: normalized.description,
    specifications: normalized.specifications,
    condition: normalized.condition,
  });
  const embedding = await computeSingleEmbedding(ports, itemText);

  let desiredEmbedding: number[] | null = null;
  if (
    normalized.intent === 'offer_trade' &&
    (normalized.desiredSummary ||
      normalized.desiredCategories.length > 0 ||
      normalized.returnWants.length > 0)
  ) {
    const desiredParts = [
      normalized.desiredSummary ?? '',
      normalized.desiredCategories.join(' '),
      ...normalized.returnWants.map((w) => `${w.name} ${w.category} ${w.description ?? ''}`),
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    if (desiredParts.length > 0) {
      desiredEmbedding = await computeSingleEmbedding(ports, desiredParts.join(' | '));
    }
  }

  const targetStatus = normalized.status === 'draft' ? 'draft' : 'available';

  const [createdItem] = await db
    .insert(items)
    .values({
      ownerId,
      intent: normalized.intent,
      listingScope: normalized.listingScope,
      parentItemId: parentItem?.id ?? null,
      itemKind: normalized.itemKind,
      flexibility: normalized.flexibility,
      condition: normalized.condition,
      status: targetStatus,
      category: normalized.category,
      name: normalized.name,
      description: normalized.description,
      imageUrls: normalized.imageUrls,
      specifications: normalized.specifications,
      estimatedValueTier: normalized.estimatedValueTier,
      locationId: resolvedLocs.locationId,
      lat: resolvedLocs.lat,
      lng: resolvedLocs.lng,
      displayArea: resolvedLocs.displayArea,
      locations: resolvedLocs.locations,
      deliveryMethods: normalized.deliveryMethods,
      availableFrom: normalized.availableFrom ? new Date(normalized.availableFrom) : null,
      availableUntil: normalized.availableUntil ? new Date(normalized.availableUntil) : null,
      fixedDate: normalized.fixedDate ? new Date(normalized.fixedDate) : null,
      logisticsNotes: normalized.logisticsNotes ?? null,
      desiredCategories: normalized.desiredCategories,
      desiredSummary: normalized.desiredSummary ?? null,
      linkedOfferId: null,
      embedding,
      desiredEmbedding,
    })
    .returning();

  const spawnedSubListings: Array<typeof items.$inferSelect> = [];
  if (normalized.listingScope === 'general' && normalized.subListings.length > 0) {
    for (const subDraft of normalized.subListings) {
      const subItemKind = subDraft.itemKind ?? normalized.itemKind;
      const subCondition =
        subItemKind === 'physical' ? (subDraft.condition ?? normalized.condition) : 'not_applicable';
      const subCategory = (subDraft.category ?? normalized.category).trim();
      const subName = subDraft.name.trim();
      const subDesc = (
        subDraft.description?.trim() || `${subName} (specified sub-listing of ${createdItem.name})`
      ).slice(0, 4000);
      const subSpecs = subDraft.specifications ?? {};
      const subTier =
        typeof subDraft.estimatedValueTier === 'number'
          ? Math.min(5, Math.max(1, Math.round(subDraft.estimatedValueTier)))
          : inferEstimatedValueTier({
              name: subName,
              description: subDesc,
              category: subCategory,
              itemKind: subItemKind,
              condition: subCondition,
              intent: normalized.intent,
            });
      const subText = buildItemEmbeddingText({
        name: subName,
        category: subCategory,
        description: subDesc,
        specifications: subSpecs,
        condition: subCondition,
      });
      const subEmbedding = await computeSingleEmbedding(ports, subText);

      const [spawnedSub] = await db
        .insert(items)
        .values({
          ownerId,
          intent: normalized.intent,
          listingScope: 'specific',
          parentItemId: createdItem.id,
          itemKind: subItemKind,
          flexibility: subDraft.flexibility ?? normalized.flexibility,
          condition: subCondition,
          status: targetStatus,
          category: subCategory,
          name: subName,
          description: subDesc,
          imageUrls: [],
          specifications: subSpecs,
          estimatedValueTier: subTier,
          locationId: resolvedLocs.locationId,
          lat: resolvedLocs.lat,
          lng: resolvedLocs.lng,
          displayArea: resolvedLocs.displayArea,
          locations: resolvedLocs.locations,
          deliveryMethods: normalized.deliveryMethods,
          availableFrom: normalized.availableFrom ? new Date(normalized.availableFrom) : null,
          availableUntil: normalized.availableUntil ? new Date(normalized.availableUntil) : null,
          fixedDate: normalized.fixedDate ? new Date(normalized.fixedDate) : null,
          logisticsNotes: normalized.logisticsNotes ?? null,
          desiredCategories: normalized.desiredCategories,
          desiredSummary: normalized.desiredSummary ?? null,
          linkedOfferId: null,
          embedding: subEmbedding,
          desiredEmbedding,
        })
        .returning();
      spawnedSubListings.push(spawnedSub);
    }
  }

  const spawnedWants: Array<typeof items.$inferSelect> = [];
  for (const wantDraft of normalized.returnWants) {
    const wantText = buildItemEmbeddingText({
      name: wantDraft.name,
      category: wantDraft.category,
      description: wantDraft.description ?? wantDraft.name,
    });
    const wantEmbedding = await computeSingleEmbedding(ports, wantText);
    const [spawned] = await db
      .insert(items)
      .values({
        ownerId,
        intent: 'want',
        listingScope: 'specific',
        parentItemId: null,
        itemKind: normalized.itemKind,
        flexibility: wantDraft.flexibility,
        condition: 'not_applicable',
        status: targetStatus,
        category: wantDraft.category,
        name: wantDraft.name.trim(),
        description: (wantDraft.description ?? `Looking for ${wantDraft.name}`).trim(),
        imageUrls: [],
        specifications: {},
        estimatedValueTier: wantDraft.estimatedValueTier ?? normalized.estimatedValueTier,
        locationId: resolvedLocs.locationId,
        lat: resolvedLocs.lat,
        lng: resolvedLocs.lng,
        displayArea: resolvedLocs.displayArea,
        locations: resolvedLocs.locations,
        deliveryMethods: normalized.deliveryMethods,
        availableFrom: normalized.availableFrom ? new Date(normalized.availableFrom) : null,
        availableUntil: normalized.availableUntil ? new Date(normalized.availableUntil) : null,
        fixedDate: normalized.fixedDate ? new Date(normalized.fixedDate) : null,
        logisticsNotes: normalized.logisticsNotes ?? null,
        desiredCategories: [],
        desiredSummary: null,
        linkedOfferId: createdItem.id,
        embedding: wantEmbedding,
        desiredEmbedding: null,
      })
      .returning();
    spawnedWants.push(spawned);
  }

  if (safetyFlag && targetStatus === 'available') {
    await db.insert(moderationReports).values({
      reporterUserId: null,
      targetType: 'item',
      targetId: createdItem.id,
      reason: safetyFlag.reason,
      severity: safetyFlag.severity,
      status: 'open',
    });
  }

  if (normalized.projectId) {
    const check = await canAddProjectItem(db, normalized.projectId, ownerId, createdItem.id);
    if (check.ok) {
      await db
        .insert(projectItems)
        .values({
          projectId: normalized.projectId,
          itemId: createdItem.id,
          addedByUserId: ownerId,
        })
        .onConflictDoNothing();

      const [proj] = await db
        .select({ ownerId: projects.ownerId, visibility: projects.visibility })
        .from(projects)
        .where(eq(projects.id, normalized.projectId))
        .limit(1);
      if (proj && proj.visibility === 'shared') {
        await db
          .insert(projectMembers)
          .values({
            projectId: normalized.projectId,
            userId: ownerId,
            role: proj.ownerId === ownerId ? 'owner' : 'contributor',
          })
          .onConflictDoNothing();
      }
    }
  }

  if (targetStatus === 'available') {
    await ports.jobs.enqueue('materialize_edges', { itemId: createdItem.id });
    for (const sub of spawnedSubListings) {
      await ports.jobs.enqueue('materialize_edges', { itemId: sub.id });
    }
    for (const w of spawnedWants) {
      await ports.jobs.enqueue('materialize_edges', { itemId: w.id });
    }
    ports.jobs.kick();
  }

  return { item: createdItem, spawnedWants, spawnedSubListings };
}

export async function canViewProject(
  db: DrizzleDb,
  projectId: string,
  viewerUserId: string | null
): Promise<boolean> {
  const [project] = await db
    .select({ ownerId: projects.ownerId, visibility: projects.visibility })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project) return false;
  if (project.visibility === 'shared') return true;
  return viewerUserId !== null && project.ownerId === viewerUserId;
}

export async function canAddProjectItem(
  db: DrizzleDb,
  projectId: string,
  userId: string,
  itemId: string
): Promise<{ ok: boolean; reason?: string }> {
  const [[project], [item]] = await Promise.all([
    db
      .select({ id: projects.id, ownerId: projects.ownerId, visibility: projects.visibility })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1),
    db
      .select({ id: items.id, ownerId: items.ownerId, status: items.status })
      .from(items)
      .where(eq(items.id, itemId))
      .limit(1),
  ]);

  if (!project) return { ok: false, reason: 'Project not found' };
  if (!item) return { ok: false, reason: 'Item not found' };

  if (project.visibility === 'private' && project.ownerId !== userId) {
    return { ok: false, reason: 'Only the project owner can add items to a private project' };
  }
  if (item.ownerId !== userId) {
    return { ok: false, reason: 'You can only add your own items to a project' };
  }
  if (project.visibility === 'shared' && item.status === 'draft') {
    return { ok: false, reason: 'Publish draft listings before adding them to a shared project' };
  }
  return { ok: true };
}

export async function canRemoveProjectItem(
  db: DrizzleDb,
  projectId: string,
  userId: string,
  itemId: string
): Promise<{ ok: boolean; reason?: string }> {
  const [[project], [item], [link]] = await Promise.all([
    db
      .select({ id: projects.id, ownerId: projects.ownerId, visibility: projects.visibility })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1),
    db
      .select({ id: items.id, ownerId: items.ownerId })
      .from(items)
      .where(eq(items.id, itemId))
      .limit(1),
    db
      .select({ addedByUserId: projectItems.addedByUserId })
      .from(projectItems)
      .where(and(eq(projectItems.projectId, projectId), eq(projectItems.itemId, itemId)))
      .limit(1),
  ]);

  if (!project) return { ok: false, reason: 'Project not found' };

  if (project.visibility === 'private') {
    if (project.ownerId !== userId) {
      return { ok: false, reason: 'Only the project owner can remove items from a private project' };
    }
    return { ok: true };
  }

  if (
    project.ownerId === userId ||
    item?.ownerId === userId ||
    link?.addedByUserId === userId
  ) {
    return { ok: true };
  }

  return { ok: false, reason: 'Only the project owner or item owner can remove this item' };
}

export async function deleteProjectWithGuard(
  db: DrizzleDb,
  projectId: string,
  userId: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  const [project] = await db
    .select({ id: projects.id, ownerId: projects.ownerId, visibility: projects.visibility })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project) {
    return { ok: false, status: 404, error: 'Project not found' };
  }
  if (project.ownerId !== userId) {
    return { ok: false, status: 403, error: 'Only the project owner can delete this project' };
  }

  if (project.visibility === 'shared') {
    const [row] = await db
      .select({ uniqueOwners: countDistinct(items.ownerId) })
      .from(projectItems)
      .innerJoin(items, eq(projectItems.itemId, items.id))
      .where(eq(projectItems.projectId, projectId));

    const uniqueOwners = Number(row?.uniqueOwners ?? 0);
    if (uniqueOwners > 1) {
      return {
        ok: false,
        status: 409,
        error: 'Cannot delete a shared project containing items from multiple owners',
      };
    }
  }

  await db.delete(projects).where(eq(projects.id, projectId));
  return { ok: true, status: 200 };
}
