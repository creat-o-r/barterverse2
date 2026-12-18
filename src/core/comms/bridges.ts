import { and, desc, eq } from 'drizzle-orm';
import { projectBridges, projects } from '../../db/schema';
import { validateSafePeerOrigin } from '../network/protocol';
import type { AppPorts, DbPort } from '../ports';
import type { ProjectBridgeDTO, ProjectBridgeEvent, ProjectBridgeKind } from './types';

function toBridgeDto(row: typeof projectBridges.$inferSelect): ProjectBridgeDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    kind: row.kind,
    label: row.label,
    webhookUrl: row.webhookUrl,
    events: Array.isArray(row.eventsJson) ? row.eventsJson : ['item_added', 'missing_hop', 'message'],
    enabled: row.enabled,
    lastDeliveredAt: row.lastDeliveredAt ? row.lastDeliveredAt.toISOString() : null,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProjectBridges(
  db: DbPort,
  projectId: string
): Promise<ProjectBridgeDTO[]> {
  const rows = await db.drizzle
    .select()
    .from(projectBridges)
    .where(eq(projectBridges.projectId, projectId))
    .orderBy(desc(projectBridges.createdAt));
  return rows.map(toBridgeDto);
}

export async function createProjectBridge(
  ports: AppPorts,
  projectId: string,
  callerUserId: string,
  input: {
    kind: ProjectBridgeKind;
    label: string;
    webhookUrl: string;
    events: ProjectBridgeEvent[];
  }
): Promise<{ ok: boolean; status: number; error?: string; bridge?: ProjectBridgeDTO }> {
  const [project] = await ports.db.drizzle
    .select({ id: projects.id, ownerId: projects.ownerId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project) {
    return { ok: false, status: 404, error: 'Project not found' };
  }
  if (project.ownerId !== callerUserId) {
    return { ok: false, status: 403, error: 'Only the project owner can configure community bridges' };
  }

  const urlCheck = validateSafePeerOrigin(input.webhookUrl, {
    allowLocalPeers: Boolean(ports.allowLocalPeers),
  });
  if (!urlCheck.ok) {
    return { ok: false, status: 400, error: urlCheck.error };
  }

  const [created] = await ports.db.drizzle
    .insert(projectBridges)
    .values({
      projectId,
      kind: input.kind,
      label: input.label.trim(),
      webhookUrl: input.webhookUrl.trim(),
      eventsJson: input.events,
      enabled: true,
      createdByUserId: callerUserId,
    })
    .returning();

  return { ok: true, status: 201, bridge: toBridgeDto(created) };
}

export async function deleteProjectBridge(
  db: DbPort,
  projectId: string,
  bridgeId: string,
  callerUserId: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  const [project] = await db.drizzle
    .select({ id: projects.id, ownerId: projects.ownerId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) {
    return { ok: false, status: 404, error: 'Project not found' };
  }
  if (project.ownerId !== callerUserId) {
    return { ok: false, status: 403, error: 'Only the project owner can remove community bridges' };
  }

  const deleted = await db.drizzle
    .delete(projectBridges)
    .where(and(eq(projectBridges.id, bridgeId), eq(projectBridges.projectId, projectId)))
    .returning({ id: projectBridges.id });

  if (deleted.length === 0) {
    return { ok: false, status: 404, error: 'Bridge not found' };
  }
  return { ok: true, status: 200 };
}

function formatBridgePayload(
  kind: ProjectBridgeKind,
  projectId: string,
  eventType: ProjectBridgeEvent,
  payload: { title: string; detail: string; actorName?: string; url?: string }
): Record<string, unknown> {
  if (kind === 'discord') {
    return {
      content: `**[${payload.title}]** ${payload.detail}`,
      embeds: [
        {
          title: payload.title,
          description: payload.detail,
          url: payload.url,
        },
      ],
    };
  }
  if (kind === 'telegram') {
    return {
      text: `${payload.title}\n${payload.detail}${payload.url ? `\n${payload.url}` : ''}`,
    };
  }
  return {
    event: eventType,
    projectId,
    title: payload.title,
    detail: payload.detail,
    actorName: payload.actorName ?? null,
    url: payload.url ?? null,
    sentAt: new Date().toISOString(),
  };
}

export async function dispatchProjectBridgeEvent(
  ports: AppPorts,
  projectId: string,
  eventType: ProjectBridgeEvent,
  payload: { title: string; detail: string; actorName?: string; url?: string },
  fetchImpl: typeof fetch = fetch
): Promise<{ delivered: number; failed: number }> {
  const bridges = await ports.db.drizzle
    .select()
    .from(projectBridges)
    .where(and(eq(projectBridges.projectId, projectId), eq(projectBridges.enabled, true)));

  let delivered = 0;
  let failed = 0;

  for (const bridge of bridges) {
    const events = Array.isArray(bridge.eventsJson) ? bridge.eventsJson : [];
    if (!events.includes(eventType)) continue;

    const urlCheck = validateSafePeerOrigin(bridge.webhookUrl, {
      allowLocalPeers: Boolean(ports.allowLocalPeers),
    });
    if (!urlCheck.ok) {
      failed++;
      await ports.db.drizzle
        .update(projectBridges)
        .set({ lastError: urlCheck.error })
        .where(eq(projectBridges.id, bridge.id));
      continue;
    }

    try {
      const body = formatBridgePayload(bridge.kind, projectId, eventType, payload);
      const res = await fetchImpl(bridge.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) {
        throw new Error(`Webhook returned HTTP ${res.status}`);
      }
      delivered++;
      await ports.db.drizzle
        .update(projectBridges)
        .set({ lastDeliveredAt: new Date(), lastError: null })
        .where(eq(projectBridges.id, bridge.id));
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      await ports.db.drizzle
        .update(projectBridges)
        .set({ lastError: msg.slice(0, 300) })
        .where(eq(projectBridges.id, bridge.id));
    }
  }

  return { delivered, failed };
}
